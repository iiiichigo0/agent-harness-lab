import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openCheckpoints, runFingerprint } from './checkpoints.mjs';

export const draftModes = ['unkeyed', 'idempotent'];
export const draftKillMessage = 'KILL   after draft creation, before checkpoint';

const draft = {
  key: 'weekly-ai-brief',
  body: [
    '# Weekly AI Brief',
    '',
    'Draft for editorial review.',
    '',
    'This week’s draft covers on-device speech, citation checks, and local tool traces.',
    '',
  ].join('\n'),
};

async function createDraft(directory, mode) {
  const keyed = mode === 'idempotent';
  const id = keyed ? draft.key : randomUUID();
  const destination = join(directory, id);
  const file = join(id, 'draft.md');
  const pending = await mkdtemp(join(directory, '.pending-'));

  try {
    await writeFile(join(pending, 'draft.md'), draft.body, { encoding: 'utf8', flag: 'wx' });
    // A same-directory rename publishes the complete draft. An existing nonempty draft directory wins.
    try {
      await rename(pending, destination);
      return { file, created: true };
    } catch (error) {
      if (!keyed || !['EEXIST', 'ENOTEMPTY', 'EPERM', 'EACCES'].includes(error.code)) throw error;
      const existing = await readFile(join(directory, file), 'utf8').catch((readError) => {
        if (readError.code === 'ENOENT') throw error;
        throw readError;
      });
      if (existing !== draft.body) {
        throw new Error(`Draft key ${draft.key} already exists with different content.`);
      }
      return { file, created: false };
    }
  } finally {
    await rm(pending, { recursive: true, force: true, maxRetries: 2 });
  }
}

export async function readDrafts(directory) {
  const outbox = join(directory, 'drafts');
  const files = await readdir(outbox, { withFileTypes: true });
  return files.filter((file) => file.isDirectory() && !file.name.startsWith('.'))
    .map((file) => join(outbox, file.name, 'draft.md'))
    .sort();
}

export async function runDraft(directory, { mode, interrupt, log }) {
  const outbox = join(directory, 'drafts');
  await mkdir(outbox, { recursive: true });
  const fingerprint = runFingerprint([draft], { localDraftMode: mode });
  const checkpoints = await openCheckpoints(join(directory, 'progress.sqlite'), fingerprint);
  try {
    const { entry, reused } = await checkpoints.complete(draft.key, async () => {
      log(`TOOL   create-draft ${draft.key}`);
      const { file, created } = await createDraft(outbox, mode);
      log(`${created ? 'CREATE ' : 'FOUND  '}${draft.key}`);
      if (interrupt) {
        if (!created) throw new Error('A draft already exists for this key. Use a fresh --out directory.');
        log(draftKillMessage);
        process.kill(process.pid, 'SIGKILL');
      }
      return { file };
    });
    if (reused && interrupt) {
      throw new Error('This action is already checkpointed. Use a fresh --out directory.');
    }
    if (await readFile(join(outbox, entry.file), 'utf8') !== draft.body) {
      throw new Error(`Stored draft for ${draft.key} no longer matches the operation.`);
    }
    log(`${reused ? 'REUSE  ' : 'SAVED  '}${draft.key}`);
    log('PASS   draft checkpoint verified');
  } finally {
    checkpoints.close();
  }
}
