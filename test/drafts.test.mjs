import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const script = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const run = promisify(execFile);
const invoke = (args) => run(process.execPath, [script, ...args]);

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'harness-lab-drafts-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));
  return directory;
}

test('both workers repeat the uncheckpointed tool call, but only the unkeyed tool duplicates the draft', async (t) => {
  const directory = await scratch(t);
  const { stdout } = await invoke(['lab', 'duplicate-draft', '--out', directory]);
  assert.match(stdout, /unkeyed +1 -> 2 drafts/);
  assert.match(stdout, /idempotent +1 -> 1 draft/);
  const lab = join(directory, 'duplicate-draft');
  const [name] = await readdir(lab);
  const output = join(lab, name);
  const report = JSON.parse(await readFile(join(output, 'report.json'), 'utf8'));
  assert.deepEqual(report.unkeyed, {
    draftsAfterKill: 1, draftsAfterRestart: 2, replayReusedDraft: false,
  });
  assert.deepEqual(report.idempotent, {
    draftsAfterKill: 1, draftsAfterRestart: 1, replayReusedDraft: true,
  });

  const draft = await readFile(join(output, 'draft.md'), 'utf8');
  for (const [mode, decision] of [['unkeyed', 'CREATE '], ['idempotent', 'FOUND  ']]) {
    const interrupted = await readFile(join(output, `${mode}-interrupted.log`), 'utf8');
    assert.match(interrupted, /^CREATE weekly-ai-brief\nKILL   after draft creation, before checkpoint/m);
    assert.doesNotMatch(interrupted, /SAVED|PASS/);
    const restarted = await readFile(join(output, `${mode}-restart.log`), 'utf8');
    assert(restarted.startsWith(`TOOL   create-draft weekly-ai-brief\n${decision}weekly-ai-brief\nSAVED  weekly-ai-brief\n`));
    const modeDirectory = join(output, mode);
    const outbox = join(modeDirectory, 'drafts');
    const files = await readdir(outbox);
    assert.equal(files.length, report[mode].draftsAfterRestart);
    for (const file of files) assert.equal(await readFile(join(outbox, file, 'draft.md'), 'utf8'), draft);

    const thirdAttempt = await invoke(['draft', '--mode', mode, '--out', modeDirectory]);
    assert.match(thirdAttempt.stdout, /^REUSE  weekly-ai-brief/m);
    assert.doesNotMatch(thirdAttempt.stdout, /^TOOL /m);
    assert.deepEqual(await readdir(outbox), files);
  }
});

test('an idempotency key cannot silently overwrite a draft with different content', async (t) => {
  const directory = await scratch(t);
  const outbox = join(directory, 'drafts');
  const target = join(outbox, 'weekly-ai-brief');
  await mkdir(target, { recursive: true });
  const file = join(target, 'draft.md');
  await writeFile(file, 'A different draft already used this key.\n');
  await assert.rejects(
    invoke(['draft', '--mode', 'idempotent', '--out', directory]),
    /already exists with different content/,
  );
  assert.equal(await readFile(file, 'utf8'), 'A different draft already used this key.\n');
  assert.deepEqual(await readdir(outbox), ['weekly-ai-brief']);
});
