import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ModelHttpError, sources, SummaryFormatError } from '../digest.mjs';
import { summarizeSource } from '../recovery.mjs';

const [source] = sources;
const script = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const invoke = (args) => promisify(execFile)(process.execPath, [script, ...args]);

test('a rate-limited request waits for Retry-After before reissuing the same request', async () => {
  const events = [];
  const delays = [];
  let attempts = 0;
  const backend = {
    summarize(_source, feedback) {
      assert.equal(feedback, undefined);
      attempts += 1;
      if (attempts === 1) throw new ModelHttpError(429, source.id, '2');
      return source.demoSummary;
    },
  };
  const entry = await summarizeSource(source, backend, {
    recover: true,
    log: (line) => events.push(line),
    wait: async (delay) => delays.push(delay),
  });
  assert.equal(entry.summary, source.demoSummary);
  assert.deepEqual(delays, [2000]);
  assert.deepEqual(events, [
    `MODEL  ${source.id}`,
    `WAIT   ${source.id}  HTTP 429 for 2000 ms`,
    `MODEL  ${source.id}`,
  ]);
});

test('a Retry-After beyond the budget stops without waiting or issuing a new request', async () => {
  const now = Date.parse('2026-12-01T13:00:00Z');
  let attempts = 0;
  const backend = {
    summarize() {
      attempts += 1;
      throw new ModelHttpError(503, source.id, 'Tue, 01 Dec 2026 13:00:20 GMT');
    },
  };
  await assert.rejects(summarizeSource(source, backend, {
    recover: true, log() {}, now: () => now, wait: () => assert.fail('unexpected wait'),
  }), /Retry-After exceeds the 5000 ms wait budget/);
  assert.equal(attempts, 1);
});

test('a second invalid summary stops after one correction and produces no entry', async () => {
  const feedback = [];
  const backend = {
    summarize(_source, instruction) {
      feedback.push(instruction);
      return 'TBD';
    },
  };
  await assert.rejects(
    summarizeSource(source, backend, { recover: true, log() {} }),
    SummaryFormatError,
  );
  assert.deepEqual(feedback, [
    undefined, 'The previous response failed format validation. Return one line of 15 to 280 characters without a URL or HTML.',
  ]);
});

test('the fault labs capture a strict failure and a verified recovery on the same inputs', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'harness-lab-faults-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));

  for (const scenario of ['rate-limit', 'output-repair']) {
    const { stdout } = await invoke(['lab', scenario, '--out', directory]);
    assert.match(stdout, /strict   stopped after 1\/6 sources/);
    assert.match(stdout, /recover  verified 6\/6 sources after one/);
    const [run] = await readdir(join(directory, scenario));
    const folder = join(directory, scenario, run);
    const report = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
    assert.deepEqual(report.strict, { backendCalls: 2, savedEntries: 1, recoveries: 0, published: false });
    assert.deepEqual(report.recover, { backendCalls: 7, savedEntries: 6, recoveries: 1, published: true });
    const trace = await readFile(join(folder, 'recover.log'), 'utf8');
    assert.match(trace, scenario === 'rate-limit' ? /WAIT .*1000 ms/ : /REPAIR .*invalid summary/);
    assert.equal((trace.match(/^SAVED .*source-evals/gm) ?? []).length, 1);
  }
});
