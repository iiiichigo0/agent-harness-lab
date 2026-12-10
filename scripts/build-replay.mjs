import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { check: { type: 'boolean' } } });
const read = (relative) => readFile(new URL(relative, import.meta.url), 'utf8');
const reports = await Promise.all([
  read('../examples/duplicate-draft/report.json').then(JSON.parse),
  read('../examples/report.json').then(JSON.parse),
]);
const [drafts, checkpoints] = reports;
const tags = new Set(['TOOL', 'CREATE', 'FOUND', 'SAVED', 'KILL', 'PASS', 'MODEL', 'DONE', 'REUSE']);

async function events(name) {
  const log = await read(`../examples/${name}.log`);
  return log.split(/\r?\n/).flatMap((line) => {
    const match = /^([A-Z]+)\s+(.+)$/u.exec(line);
    return match && tags.has(match[1]) ? [{ tag: match[1], detail: match[2] }] : [];
  });
}

async function track(label, prefix, before, after, result) {
  const [interrupted, restarted] = await Promise.all([
    events(prefix + '-interrupted'), events(prefix + '-restart'),
  ]);
  if (interrupted.at(-1)?.tag !== 'KILL' || restarted.at(-1)?.tag !== 'PASS') {
    throw new Error(`Incomplete worker trace: ${prefix}`);
  }
  return { label, before, after, result, interrupted, restarted };
}

const comparisons = [
  {
    label: 'Duplicate draft',
    headline: 'One restart.\nTwo drafts.',
    description: 'Both workers create a draft. Stop them before SQLite records the action, then see what each tool does on replay.',
    metric: 'Drafts on disk',
    status: [
      'Each worker just created one draft.',
      'Both drafts survive. The worker checkpoints are still empty.',
      'Both tools were called again. The stable key kept one draft on disk.',
    ],
    tracks: await Promise.all([
      track('Unkeyed tool', 'duplicate-draft/unkeyed', drafts.unkeyed.draftsAfterKill,
        drafts.unkeyed.draftsAfterRestart, 'Created another draft'),
      track('Stable key', 'duplicate-draft/idempotent', drafts.idempotent.draftsAfterKill,
        drafts.idempotent.draftsAfterRestart, 'Returned the original draft'),
    ]),
  },
  {
    label: 'Checkpoint recovery',
    headline: 'Same digest.\nFewer calls.',
    description: 'Stop two workers halfway through the same AI digest. Restart them and see which entries survive.',
    metric: 'Calls in this process',
    status: [
      'Each worker has processed three of six sources.',
      'Both workers stopped. The checkpointed run has three entries on disk.',
      'Both digests match. The checkpointed worker reused three entries.',
    ],
    tracks: await Promise.all([
      track('In-memory worker', 'baseline', checkpoints.baseline.callsBeforeKill,
        checkpoints.baseline.callsAfterRestart, 'Called the backend for all six sources'),
      track('SQLite checkpoint', 'checkpoint', checkpoints.checkpoint.callsBeforeKill,
        checkpoints.checkpoint.callsAfterRestart, 'Reused three committed entries'),
    ]),
  },
];

const source = await read('../replay/viewer.html');
const token = '<!-- REPLAY_DATA -->';
if (source.split(token).length !== 2) throw new Error('Expected one replay data marker.');
const data = JSON.stringify(comparisons).replaceAll('<', '\\u003c');
const html = source.replace(token, () => `<script id="replay-data" type="application/json">${data}</script>`);
const output = new URL('../replay/index.html', import.meta.url);
if (values.check) {
  if (await readFile(output, 'utf8') !== html) {
    throw new Error('Replay bundle is out of date. Run node scripts/build-replay.mjs.');
  }
  console.log('PASS  Replay bundle matches the checked-in traces and reports.');
} else {
  await writeFile(output, html, 'utf8');
  console.log('Built replay/index.html.');
}
