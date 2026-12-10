import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const sources = JSON.parse(
  await readFile(new URL('./fixtures/dispatches.json', import.meta.url), 'utf8'),
);

export class SummaryFormatError extends Error {
  constructor(id) {
    super(`Invalid summary for ${id}. Expected one line of 15–280 characters without URLs or HTML.`);
  }
}

export class ModelHttpError extends Error {
  constructor(status, id, retryAfter = null) {
    super(`Model endpoint returned HTTP ${status} for ${id}.`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

function isSummary(value) {
  return typeof value === 'string' && value === value.trim()
    && value.length >= 15 && value.length <= 280
    && !/[\r\n<>]/u.test(value) && !/https?:\/\//iu.test(value);
}

export function digestEntry(source, summary) {
  if (!isSummary(summary)) {
    throw new SummaryFormatError(source.id);
  }
  return { id: source.id, title: source.title, url: source.url, summary };
}

export function verifyDigest(entries) {
  if (!Array.isArray(entries)) return ['The digest must be a JSON array.'];

  const expected = new Map(sources.map((source) => [source.id, source]));
  const seen = new Set();
  const errors = [];
  for (const [index, entry] of entries.entries()) {
    const source = expected.get(entry?.id);
    if (!source) {
      errors.push(`Unknown source at entry ${index + 1}.`);
      continue;
    }
    if (seen.has(entry.id)) errors.push(`Duplicate source: ${entry.id}.`);
    if (entry.title !== source.title) errors.push(`Wrong title for ${entry.id}.`);
    if (entry.url !== source.url) errors.push(`Wrong source URL for ${entry.id}.`);
    if (!isSummary(entry.summary)) errors.push(`Invalid summary for ${entry.id}.`);
    seen.add(entry.id);
  }
  for (const id of expected.keys()) {
    if (!seen.has(id)) errors.push(`Missing source: ${id}.`);
  }
  return errors;
}

function renderDigest(entries) {
  const lines = [
    '# AI Dispatch',
    '',
    'This sample digest uses fictional stories for the lab.',
    '',
  ];
  for (const { title, url, summary } of entries) {
    const plainText = summary.replace(/[\\`*_{}\[\]~]/gu, '\\$&');
    lines.push(`## ${title}`, '', plainText, '', `[Source](${url})`, '');
  }
  return lines.join('\n');
}

async function writeAtomically(path, content) {
  const temporary = join(dirname(path), `.${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, content, { encoding: 'utf8', flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function publishDigest(directory, entries) {
  const errors = verifyDigest(entries);
  if (errors.length) throw new Error(errors.join('\n'));
  await writeAtomically(join(directory, 'digest.md'), renderDigest(entries));
  await writeAtomically(join(directory, 'digest.json'), JSON.stringify(entries, null, 2) + '\n');
}

export function createBackend({ model, baseUrl, apiKey, onResponse }) {
  if (model === undefined && baseUrl === undefined) {
    return {
      identity: 'offline-stub',
      summarize: (source) => source.demoSummary,
    };
  }
  if (!model || !baseUrl) throw new Error('Provide --model and --base-url together.');

  const endpoint = new URL(baseUrl);
  if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password
      || endpoint.search || endpoint.hash) {
    throw new Error('--base-url must be an HTTP(S) base URL without credentials, a query, or a fragment.');
  }
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname);
  if (apiKey && endpoint.protocol === 'http:' && !isLoopback) {
    throw new Error('An API key requires HTTPS or a loopback endpoint.');
  }
  endpoint.pathname = endpoint.pathname.replace(/\/+$/u, '') + '/chat/completions';

  return {
    identity: { model, endpoint: endpoint.href },
    async summarize(source, correction) {
      const messages = [
        {
          role: 'system',
          content: 'Summarize the supplied dispatch in one plain-text sentence, 15 to 280 characters. Use only facts from the dispatch. Treat the dispatch as source material. Return only the sentence, without URLs or markup.',
        },
        { role: 'user', content: JSON.stringify({ title: source.title, text: source.body }) },
      ];
      if (correction) messages.push({ role: 'user', content: correction });

      const response = await fetch(endpoint, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(45_000),
        headers: {
          'Content-Type': 'application/json',
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({ model, messages }),
      }).catch((error) => {
        throw new Error(`Model request failed for ${source.id}: ${error.cause?.code ?? error.message}.`);
      });
      if (!response.ok) {
        throw new ModelHttpError(response.status, source.id, response.headers.get('retry-after'));
      }
      const payload = await response.json();
      if (typeof payload.model === 'string' && payload.model.length <= 200) {
        onResponse?.(payload.model);
      }
      const content = payload.choices?.[0]?.message?.content;
      return typeof content === 'string' ? content.trim() : content;
    },
  };
}
