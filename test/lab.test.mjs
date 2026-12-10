import { execFile } from 'node:child_process';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { digestEntry, sources, verifyDigest } from '../digest.mjs';

const script = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const run = promisify(execFile);
const invoke = (args, options) => run(process.execPath, [script, ...args], options);
const load = async (path) => JSON.parse(await readFile(path, 'utf8'));

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'harness-lab-test-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));
  return directory;
}

test('the offline demo kills both processes and resumes only the checkpointed work', async (t) => {
  const directory = await scratch(t);
  const { stdout } = await invoke(['demo', '--out', directory]);
  assert.match(stdout, /Killed both runs after 3\/6 sources/);

  const [name] = await readdir(directory);
  const output = join(directory, name);
  const report = await load(join(output, 'report.json'));
  assert.deepEqual(report.baseline, {
    callsBeforeKill: 3, callsAfterRestart: 6, reusedAfterRestart: 0, totalCalls: 9,
  });
  assert.deepEqual(report.checkpoint, {
    callsBeforeKill: 3, callsAfterRestart: 3, reusedAfterRestart: 3, totalCalls: 6,
  });
  assert.equal(report.digestsMatch, true);
  const interrupted = await readFile(join(output, 'checkpoint-interrupted.log'), 'utf8');
  assert.match(interrupted, /KILL   after 3 completed sources/);
  assert.doesNotMatch(interrupted, /PASS/);
  const checkpoint = join(output, 'checkpoint', 'digest.json');
  assert.deepEqual(await load(checkpoint), await load(join(output, 'baseline', 'digest.json')));
  const result = await invoke(['verify', checkpoint]);
  assert.match(result.stdout, /PASS   6\/6 sources verified/);
});

test('verification detects duplicate, missing, unknown, and mismatched sources', () => {
  const entries = sources.map((source) => digestEntry(source, source.demoSummary));
  const [first, second] = entries;
  assert.deepEqual(verifyDigest(entries), []);
  const tampered = [
    { ...first, url: 'https://example.org/incorrect', summary: 'bad' },
    first,
    { ...second, id: 'unlisted' },
    ...entries.slice(2),
  ];
  assert.deepEqual(verifyDigest(tampered), [
    `Wrong source URL for ${first.id}.`,
    `Invalid summary for ${first.id}.`,
    `Duplicate source: ${first.id}.`,
    'Unknown source at entry 3.',
    `Missing source: ${second.id}.`,
  ]);
});

test('two workers sharing a checkpoint summarize each source only once', async (t) => {
  const directory = await scratch(t);
  const args = ['run', '--mode', 'checkpoint', '--out', directory];
  const attempts = await Promise.all([invoke(args), invoke(args)]);
  const calls = attempts.flatMap(({ stdout }) => stdout.split('\n'))
    .filter((line) => line.startsWith('MODEL  '));
  assert.deepEqual(calls.sort(), sources.map(({ id }) => `MODEL  ${id}`).sort());
  assert.deepEqual(verifyDigest(await load(join(directory, 'digest.json'))), []);
});

test('an HTTP failure rolls back only the unfinished source and a restart uses the cache', async (t) => {
  const directory = await scratch(t);
  const requestLog = join(directory, 'http-requests.jsonl');
  const mockFetch = `
    import { appendFileSync } from 'node:fs';
    const sources = ${JSON.stringify(sources)};
    globalThis.fetch = async (url, options) => {
      const payload = JSON.parse(options.body);
      const input = JSON.parse(payload.messages[1].content);
      const source = sources.find((candidate) => candidate.title === input.title);
      appendFileSync(${JSON.stringify(requestLog)}, JSON.stringify({
        path: url.pathname, model: payload.model, key: options.headers.Authorization, id: source.id,
      }) + '\\n');
      if (process.env.LAB_TEST_OUTAGE === '1' && source === sources[1]) {
        return new Response(null, { status: 503 });
      }
      return Response.json({ choices: [{ message: { content: source.demoSummary } }] });
    };
  `;
  const baseArgs = [
    'run', '--mode', 'checkpoint', '--out', directory,
    '--base-url', 'https://provider.example/v1/',
  ];
  const preloader = 'data:text/javascript,' + encodeURIComponent(mockFetch);
  const runWithBackend = (model, outage) => run(
    process.execPath,
    ['--import', preloader, script, ...baseArgs, '--model', model],
    { env: { ...process.env, HARNESS_API_KEY: 'test-key', LAB_TEST_OUTAGE: outage ? '1' : '0' } },
  );
  await assert.rejects(runWithBackend('test-model', true), /HTTP 503/);
  assert.equal((await readdir(directory)).includes('digest.json'), false);

  const { stdout } = await runWithBackend('test-model', false);
  assert.match(stdout, /REUSE  local-inference/);
  await assert.rejects(runWithBackend('another-model', false), /different model or input/);
  const requests = (await readFile(requestLog, 'utf8')).trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(requests.map(({ id }) => id), [
    sources[0].id, sources[1].id, ...sources.slice(1).map(({ id }) => id),
  ]);
  for (const request of requests) {
    assert.equal(request.path, '/v1/chat/completions');
    assert.equal(request.model, 'test-model');
    assert.equal(request.key, 'Bearer test-key');
  }
  assert.deepEqual(verifyDigest(await load(join(directory, 'digest.json'))), []);
  assert.equal(requests.length, 7);
});
