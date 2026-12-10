import { spawnSync } from 'node:child_process';
import { access, copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { sources, verifyDigest } from './digest.mjs';
import { faultCases } from './recovery.mjs';
import { draftKillMessage, draftModes, readDrafts } from './drafts.mjs';
import { artifactFile, artifactModes, inspectArtifact } from './artifact.mjs';

export async function captureWorker(script, args, logPath) {
  const child = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  if (child.error) throw child.error;
  await writeFile(logPath, child.stdout + child.stderr, 'utf8');
  return child;
}

export function wasKilledAt(child, marker) {
  // Windows reports a self-inflicted SIGKILL as exit status 1.
  const windowsKill = process.platform === 'win32' && child.status === 1
    && !child.stderr.includes('kill ');
  return child.stdout.trimEnd().endsWith(marker) && (child.signal === 'SIGKILL' || windowsKill);
}

export async function runFaultLab(name, root, script, log) {
  const fault = faultCases.get(name);
  const parent = resolve(root);
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(parent + sep + 'run-');
  const report = { lab: name, backend: 'offline-stub', sourceCount: sources.length };

  for (const policy of ['strict', 'recover']) {
    const output = join(directory, policy);
    const args = ['run', '--mode', 'checkpoint', '--out', output, '--fault', name];
    if (policy === 'recover') args.push('--recover');
    const child = await captureWorker(script, args, join(directory, `${policy}.log`));
    const events = child.stdout.split('\n');
    const digestPath = join(output, 'digest.json');
    const failedAsExpected = child.status === 1 && fault.error.test(child.stderr);
    const successes = events.filter((line) => line.startsWith('SAVED ')).length;
    const recoveries = events.filter((line) => line.startsWith(fault.recoveryEvent)).length;
    const attempts = events.filter((line) => line.startsWith('MODEL ')).length;
    const published = await access(digestPath).then(() => true, (error) => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });

    report[policy] = {
      backendCalls: attempts,
      savedEntries: successes,
      recoveries,
      published,
    };
    if (policy === 'strict') {
      if (!failedAsExpected || published) throw new Error(`Unexpected strict run outcome.\n${child.stderr || child.stdout}`);
    } else {
      if (child.status !== 0 || !published || recoveries !== 1) {
        throw new Error(`Unexpected recovery outcome.\n${child.stderr || child.stdout}`);
      }
      const entries = JSON.parse(await readFile(digestPath, 'utf8'));
      const issues = verifyDigest(entries);
      if (issues.length) throw new Error(issues.join('\n'));
    }
  }
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  log(`Injected ${fault.marker} at ${fault.sourceId}.`);
  log(`strict   stopped after ${report.strict.savedEntries}/${sources.length} sources`);
  log(`recover  verified ${report.recover.savedEntries}/${sources.length} sources after one ${fault.recoveryEvent === 'WAIT' ? 'retry' : 'repair'}`);
  log(`Logs and digests: ${directory}`);
}

export async function runDuplicateDraftLab(root, script, log) {
  const parent = resolve(root);
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(parent + sep + 'run-');
  const report = { lab: 'duplicate-draft', destination: 'local-markdown-files' };
  let canonicalDraft;

  for (const mode of draftModes) {
    const output = join(directory, mode);
    const args = ['draft', '--mode', mode, '--out', output];
    const interrupted = await captureWorker(
      script, [...args, '--interrupt-after-create'], join(directory, `${mode}-interrupted.log`),
    );
    if (!wasKilledAt(interrupted, draftKillMessage)) {
      throw new Error(`${mode} draft worker missed the interruption.\n${interrupted.stderr || interrupted.stdout}`);
    }
    const before = await readDrafts(output);
    const restart = await captureWorker(script, args, join(directory, `${mode}-restart.log`));
    if (restart.status !== 0 || !restart.stdout.startsWith('TOOL   create-draft ')) {
      throw new Error(`${mode} draft worker did not retry the action.\n${restart.stderr || restart.stdout}`);
    }
    const after = await readDrafts(output);
    const reusedDraft = /^FOUND  /mu.test(restart.stdout);
    const keyed = mode === 'idempotent';
    if (before.length !== 1 || after.length !== (keyed ? 1 : 2)
        || !after.includes(before[0]) || reusedDraft !== keyed) {
      throw new Error(`Unexpected draft counts after restarting in ${mode} mode.`);
    }
    canonicalDraft ??= await readFile(before[0], 'utf8');
    for (const file of after) {
      if (await readFile(file, 'utf8') !== canonicalDraft) throw new Error('Drafts contain different payloads.');
    }
    if (keyed) await copyFile(after[0], join(directory, 'draft.md'));
    report[mode] = {
      draftsAfterKill: before.length,
      draftsAfterRestart: after.length,
      replayReusedDraft: reusedDraft,
    };
  }

  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  log('Killed both workers after the draft existed and before its checkpoint.');
  log(`unkeyed     ${report.unkeyed.draftsAfterKill} -> ${report.unkeyed.draftsAfterRestart} drafts`);
  log(`idempotent  ${report.idempotent.draftsAfterKill} -> ${report.idempotent.draftsAfterRestart} draft`);
  log('PASS  Both workers retried the tool. Only the unkeyed run created a duplicate.');
  log(`Drafts and traces: ${directory}`);
}

export async function runArtifactProofLab(root, script, log) {
  const parent = resolve(root);
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(parent + sep + 'run-');
  const report = { lab: 'artifact-proof', expectedFile: artifactFile, cases: {} };

  for (const fault of ['missing', 'stale']) {
    const comparison = {};
    for (const mode of artifactModes) {
      const output = join(directory, `${fault}-${mode}`);
      const child = await captureWorker(script, ['artifact', '--mode', mode, '--fault', fault, '--out', output],
        join(directory, `${fault}-${mode}.log`));
      if (child.status !== 0) {
        throw new Error(`${fault} ${mode} worker failed.\n${child.stderr || child.stdout}`);
      }

      const path = join(output, artifactFile);
      const state = await inspectArtifact(path);
      const toolCalls = child.stdout.split('\n').filter((line) => line.startsWith('TOOL ')).length;
      const reportedDone = /^DONE /mu.test(child.stdout);
      const checkpointCommitted = /^SAVED /mu.test(child.stdout);
      const checked = mode === 'verify';
      if (!reportedDone || !checkpointCommitted || state !== (checked ? 'current' : fault)
          || toolCalls !== (checked ? 2 : 1)) {
        throw new Error(`Unexpected artifact evidence in the ${fault} ${mode} run.`);
      }
      comparison[mode] = { toolCalls, reportedDone, checkpointCommitted, artifact: state };
      if (fault === 'stale') {
        await copyFile(path, join(directory, checked ? 'verified-brief.md' : 'stale-brief.md'));
      }
    }
    report.cases[fault] = comparison;
    log(`${fault.padEnd(8)} trust: DONE with ${comparison.trust.artifact} file · verify: DONE with ${comparison.verify.artifact} file after one retry`);
  }
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  log('PASS  The evidence check caught both false acknowledgments.');
  log(`Reports and artifacts: ${directory}`);
}
