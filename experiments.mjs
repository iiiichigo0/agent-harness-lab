import { spawnSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { sources, verifyDigest } from './digest.mjs';
import { faultCases } from './recovery.mjs';

export async function captureWorker(script, args, logPath) {
  const child = spawnSync(process.execPath, [script, 'run', ...args], { encoding: 'utf8' });
  if (child.error) throw child.error;
  await writeFile(logPath, child.stdout + child.stderr, 'utf8');
  return child;
}

export async function runFaultLab(name, root, script, log) {
  const fault = faultCases.get(name);
  const parent = resolve(root);
  await mkdir(parent, { recursive: true });
  const directory = await mkdtemp(parent + sep + 'run-');
  const report = { lab: name, backend: 'offline-stub', sourceCount: sources.length };

  for (const policy of ['strict', 'recover']) {
    const output = join(directory, policy);
    const args = ['--mode', 'checkpoint', '--out', output, '--fault', name];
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
