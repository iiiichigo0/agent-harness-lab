import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeAtomically } from './files.mjs';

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
    && !/[\r\n\u2028\u2029<>]/u.test(value) && !/https?:\/\//iu.test(value);
}

export async function loadSources(path) {
  if (path === undefined) return sources;
  const contents = (await readFile(path, 'utf8')).replace(/^\uFEFF/u, '');
  let input;
  try {
    input = JSON.parse(contents);
  } catch {
    throw new Error('The --input file must contain valid JSON.');
  }
  if (!Array.isArray(input) || input.length === 0) {
    throw new Error('The --input file must contain a nonempty array of sources.');
  }

  const ids = new Set();
  const singleLine = (value) => typeof value === 'string' && value.trim().length > 0
    && !/[\u0000-\u001F\u007F\u2028\u2029]/u.test(value);
  return input.map((record, index) => {
    const location = `Source ${index + 1}`;
    if (!singleLine(record?.id) || !singleLine(record?.title)) {
      throw new Error(`${location} needs a nonempty, single-line id and title.`);
    }
    const id = record.id.trim();
    if (ids.has(id)) throw new Error(`${location} repeats source id: ${id}.`);
    ids.add(id);

    const url = typeof record.url === 'string' && singleLine(record.url) && URL.canParse(record.url)
      ? new URL(record.url)
      : null;
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
      throw new Error(`${location} needs an absolute HTTP(S) URL without credentials.`);
    }
    if (typeof record.body !== 'string' || !record.body.trim()) {
      throw new Error(`${location} needs a nonempty text body.`);
    }
    if (record.demoSummary !== undefined && !isSummary(record.demoSummary)) {
      throw new Error(`${location} has an invalid demoSummary. Use 15–280 characters on one line without URLs or HTML.`);
    }

    return {
      id,
      title: record.title.trim(),
      url: record.url.trim(),
      body: record.body,
      ...(record.demoSummary !== undefined && { demoSummary: record.demoSummary }),
    };
  });
}

export function digestEntry(source, summary) {
  if (!isSummary(summary)) {
    throw new SummaryFormatError(source.id);
  }
  return { id: source.id, title: source.title, url: source.url, summary };
}

export function verifyDigest(entries, sourceList = sources) {
  if (!Array.isArray(entries)) return ['The digest must be a JSON array.'];

  const expected = new Map(sourceList.map((source) => [source.id, source]));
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

function renderDigest(entries, bundled) {
  const lines = [
    '# AI Dispatch',
    '',
    bundled ? 'This sample digest uses fictional stories for the lab.' : 'Generated from the supplied sources.',
    '',
  ];
  const asText = (value) => value.replace(/[\\`*_{}\[\]~#<>]/gu, '\\$&');
  for (const { title, url, summary } of entries) {
    const destination = new URL(url).href.replace(/\(/g, '%28').replace(/\)/g, '%29');
    lines.push(`## ${asText(title)}`, '', asText(summary), '', `[Source](${destination})`, '');
  }
  return lines.join('\n');
}

export async function publishDigest(directory, entries, sourceList = sources) {
  const errors = verifyDigest(entries, sourceList);
  if (errors.length) throw new Error(errors.join('\n'));
  await writeAtomically(join(directory, 'digest.md'), renderDigest(entries, sourceList === sources));
  await writeAtomically(join(directory, 'digest.json'), JSON.stringify(entries, null, 2) + '\n');
}

function offlineSummary(source) {
  if (source.demoSummary !== undefined) return source.demoSummary;
  const text = source.body.replace(/https?:\/\/\S*/giu, ' ').replace(/[<>]/gu, ' ')
    .replace(/\s+/gu, ' ').trim();
  if (!text) return 'Offline excerpt unavailable.';
  if (text.length < 15) return `Offline excerpt: ${text}`;
  if (text.length <= 280) return text;
  return text.slice(0, 279).replace(/[\uD800-\uDBFF]$/u, '').trimEnd() + '…';
}

export function createBackend({ model, baseUrl, apiKey, onResponse }) {
  if (model === undefined && baseUrl === undefined) {
    return {
      identity: 'offline-stub',
      summarize: offlineSummary,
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
