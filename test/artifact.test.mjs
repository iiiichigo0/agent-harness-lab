import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const script = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const exec = promisify(execFile);
const invoke = (args) => exec(process.execPath, [script, ...args]);

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'harness-lab-artifact-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));
  return directory;
}

function checkpointCount(directory) {
  const database = new DatabaseSync(join(directory, 'progress.sqlite'), { readOnly: true });
  try {
    return database.prepare('SELECT COUNT(*) AS total FROM entries').get().total;
  } finally {
    database.close();
  }
}

test('acknowledgments alone can checkpoint a missing or stale file, while verification retries', async (t) => {
  const directory = await scratch(t);
  await invoke(['lab', 'artifact-proof', '--out', directory]);
  const lab = join(directory, 'artifact-proof');
  const [name] = await readdir(lab);
  const output = join(lab, name);
  const report = JSON.parse(await readFile(join(output, 'report.json'), 'utf8'));

  for (const fault of ['missing', 'stale']) {
    assert.deepEqual(report.cases[fault].trust, {
      toolCalls: 1, reportedDone: true, checkpointCommitted: true, artifact: fault,
    });
    assert.deepEqual(report.cases[fault].verify, {
      toolCalls: 2, reportedDone: true, checkpointCommitted: true, artifact: 'current',
    });
    const trusted = join(output, `${fault}-trust`);
    const verified = join(output, `${fault}-verify`);
    assert.equal(checkpointCount(trusted), 1);
    assert.equal(checkpointCount(verified), 1);
    assert.match(await readFile(join(verified, 'brief.md'), 'utf8'), /^Issue 02$/m);
    const trace = await readFile(join(output, `${fault}-verify.log`), 'utf8');
    assert(trace.includes(`REJECT brief.md is ${fault}\nRETRY`));
    assert.match(trace, /PASS   brief\.md matches the current brief\nSAVED  publish-brief\nDONE/);
    assert.doesNotMatch(await readFile(join(output, `${fault}-trust.log`), 'utf8'), /PASS|RETRY/);
  }
  await assert.rejects(readFile(join(output, 'missing-trust', 'brief.md')), { code: 'ENOENT' });
  assert.match(await readFile(join(output, 'stale-trust', 'brief.md'), 'utf8'), /^Issue 01$/m);
});

test('the evidence gate leaves no checkpoint when the retry also produces no file', async (t) => {
  const directory = await scratch(t);
  await assert.rejects(
    invoke(['artifact', '--mode', 'verify', '--fault', 'persistent', '--out', directory]),
    (error) => {
      assert.match(error.stderr, /Artifact verification failed after 2 tool calls/);
      assert.equal(error.stdout.match(/^TOOL /gm)?.length, 2);
      assert.doesNotMatch(error.stdout, /^(SAVED|DONE) /m);
      return true;
    },
  );
  assert.equal(checkpointCount(directory), 0);
});

test('a checkpointed job cannot report verified completion if its file changes', async (t) => {
  const directory = await scratch(t);
  const args = ['artifact', '--mode', 'verify', '--fault', 'missing', '--out', directory];
  await invoke(args);
  await writeFile(join(directory, 'brief.md'), '# Unrelated output\n');
  await assert.rejects(invoke(args), (error) => {
    assert.match(error.stderr, /Previously verified brief\.md has changed/);
    assert.doesNotMatch(error.stdout, /^(REUSE|DONE) /m);
    return true;
  });
});
