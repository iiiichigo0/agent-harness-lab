import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openCheckpoints, runFingerprint } from './checkpoints.mjs';
import { writeAtomically } from './files.mjs';

export const artifactFile = 'brief.md';
export const artifactModes = ['trust', 'verify'];
export const artifactFaults = ['missing', 'stale', 'persistent'];

const job = 'publish-brief';
const current = Buffer.from('# Weekly AI Brief\n\nIssue 02\n\nThis issue covers on-device speech and citation checks.\n');
const previous = '# Weekly AI Brief\n\nIssue 01\n\nThis issue covered archive housekeeping.\n';

export async function inspectArtifact(path) {
  try {
    return (await readFile(path)).equals(current) ? 'current' : 'stale';
  } catch (error) {
    if (error.code === 'ENOENT') return 'missing';
    throw error;
  }
}

async function publishBrief(path, acknowledgmentOnly) {
  if (!acknowledgmentOnly) await writeAtomically(path, current);
  return 'success';
}

export async function runArtifact(directory, { mode, fault, log }) {
  await mkdir(directory, { recursive: true });
  const path = join(directory, artifactFile);
  const fingerprint = runFingerprint([{ job, artifactFile, content: current.toString('utf8') }],
    { artifactMode: mode, fault });
  const checkpoints = await openCheckpoints(join(directory, 'progress.sqlite'), fingerprint);
  const verify = mode === 'verify';

  try {
    const { reused } = await checkpoints.complete(job, async () => {
      if (fault === 'stale' && await inspectArtifact(path) === 'missing') {
        await writeAtomically(path, previous);
      }
      const maxAttempts = verify ? 2 : 1;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        log(`TOOL   ${job} attempt ${attempt}`);
        const reply = await publishBrief(path, attempt === 1 || fault === 'persistent');
        log(`ACK    tool returned ${reply}`);

        if (!verify) return { file: artifactFile, evidence: 'tool-acknowledgment' };
        const state = await inspectArtifact(path);
        if (state === 'current') {
          log(`PASS   ${artifactFile} matches the current brief`);
          return { file: artifactFile, evidence: 'file-content' };
        }
        log(`REJECT ${artifactFile} is ${state}`);
        if (attempt < maxAttempts) log('RETRY  request the brief again');
      }
      throw new Error(`Artifact verification failed after ${maxAttempts} tool calls.`);
    });

    if (reused && verify && await inspectArtifact(path) !== 'current') {
      throw new Error(`Previously verified ${artifactFile} has changed. Use a fresh --out directory.`);
    }
    log(`${reused ? 'REUSE' : 'SAVED'}  ${job}`);
    log(`DONE   ${job}`);
  } finally {
    checkpoints.close();
  }
}
