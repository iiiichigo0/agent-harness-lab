import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const repo = fileURLToPath(new URL('..', import.meta.url));
const directory = await mkdtemp(join(tmpdir(), 'harness-lab-evidence-'));
const expected = (name) => join(repo, 'examples', name);
const readText = async (name) => (await readFile(name, 'utf8')).replaceAll('\r\n', '\n');
const logEvents = (text) => text.split('\n').filter((line) => /^(MODEL |SAVED |DONE |KILL |REUSE |PASS |FAULT |WAIT |REPAIR |TOOL |CREATE |FOUND |ACK |REJECT |RETRY |Model endpoint returned |Invalid summary for )/.test(line));

async function compare(actual, reference) {
  const content = await readText(actual);
  const sample = await readText(expected(reference));
  if (reference.endsWith('.log')) {
    assert.deepEqual(logEvents(content), logEvents(sample), reference);
  } else {
    assert.equal(content, sample, reference);
  }
}

try {
  const invoke = promisify(execFile);
  await invoke(process.execPath, [
    join(repo, 'lab.mjs'), 'lab', 'all', '--out', directory,
  ]);

  const cases = [
    ['checkpoint', '', ['baseline-interrupted.log', 'baseline-restart.log', 'checkpoint-interrupted.log', 'checkpoint-restart.log'], ['baseline', 'checkpoint']],
    ['rate-limit', 'rate-limit', ['strict.log', 'recover.log'], ['recover']],
    ['output-repair', 'output-repair', ['strict.log', 'recover.log'], ['recover']],
    ['duplicate-draft', 'duplicate-draft', ['unkeyed-interrupted.log', 'unkeyed-restart.log', 'idempotent-interrupted.log', 'idempotent-restart.log', 'draft.md'], []],
    ['artifact-proof', 'artifact-proof', ['missing-trust.log', 'missing-verify.log', 'stale-trust.log', 'stale-verify.log', 'stale-brief.md', 'verified-brief.md'], []],
  ];
  for (const [name, exampleDirectory, evidence, outputs] of cases) {
    const root = join(directory, name);
    const [run] = await readdir(root);
    const path = join(root, run);
    for (const file of [...evidence, 'report.json']) {
      await compare(join(path, file), join(exampleDirectory, file));
    }
    for (const output of outputs) {
      await compare(join(path, output, 'digest.json'), 'digest.json');
      await compare(join(path, output, 'digest.md'), 'digest.md');
    }
    console.log(`PASS  ${name}: reports, traces, and output files match a fresh run.`);
  }

  const customRoot = join(directory, 'custom-input');
  await invoke(process.execPath, [
    join(repo, 'lab.mjs'), 'demo', '--input', expected('custom-sources.json'), '--out', customRoot,
  ]);
  const [name] = await readdir(customRoot);
  const custom = join(customRoot, name);
  await compare(join(custom, 'report.json'), 'custom-input-report.json');
  await compare(join(custom, 'sources.json'), 'custom-sources.json');
  console.log('PASS  custom-input: the report and source snapshot match a fresh run.');
} finally {
  await rm(directory, { recursive: true, force: true, maxRetries: 2 });
}
