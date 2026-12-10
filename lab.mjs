import { writeSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { openCheckpoints, runFingerprint } from './checkpoints.mjs';
import { createBackend, publishDigest, sources, verifyDigest } from './digest.mjs';
import { faultCases, injectFault, summarizeSource } from './recovery.mjs';
import { captureWorker, runFaultLab } from './experiments.mjs';

const script = fileURLToPath(import.meta.url);
const log = (line) => writeSync(1, line + '\n');
const usage = `Agent Harness Lab

  node lab.mjs demo [--out .runs/demo]
  node lab.mjs lab checkpoint|rate-limit|output-repair|all [--out .runs/labs]
  node lab.mjs run --mode baseline|checkpoint --out DIR [--interrupt-after N]
                   [--recover] [--fault rate-limit|output-repair] [--model ID --base-url URL]
  node lab.mjs verify PATH_TO_DIGEST_JSON

The default backend is an offline stub. A model endpoint is used only when requested.`;

async function run(args) {
  const { values } = parseArgs({
    args,
    options: {
      mode: { type: 'string' },
      out: { type: 'string' },
      'interrupt-after': { type: 'string' },
      recover: { type: 'boolean' },
      fault: { type: 'string' },
      model: { type: 'string' },
      'base-url': { type: 'string' },
    },
  });
  if (!['baseline', 'checkpoint'].includes(values.mode) || !values.out) {
    throw new Error('run requires --mode baseline|checkpoint and --out DIR.');
  }
  const limit = values['interrupt-after'] === undefined ? null : Number(values['interrupt-after']);
  if (limit !== null && (!Number.isInteger(limit) || limit < 1 || limit >= sources.length)) {
    throw new Error(`--interrupt-after must be an integer from 1 to ${sources.length - 1}.`);
  }

  const selected = createBackend({
    model: values.model,
    baseUrl: values['base-url'],
    apiKey: process.env.HARNESS_API_KEY,
  });
  const backend = values.fault ? injectFault(selected, values.fault, log) : selected;
  const directory = resolve(values.out);
  await mkdir(directory, { recursive: true });

  const checkpoints = values.mode === 'checkpoint'
    ? await openCheckpoints(join(directory, 'progress.sqlite'), runFingerprint(sources, backend.identity))
    : null;
  const entries = [];
  let completedThisAttempt = 0;
  try {
    for (const source of sources) {
      const summarize = () => summarizeSource(source, backend, { recover: values.recover, log });
      const { entry, reused } = checkpoints
        ? await checkpoints.complete(source.id, summarize)
        : { entry: await summarize(), reused: false };

      entries.push(entry);
      if (reused) {
        log(`REUSE  ${source.id}`);
        continue;
      }
      completedThisAttempt += 1;
      log(`${checkpoints ? 'SAVED' : 'DONE '}  ${source.id}`);
      if (completedThisAttempt === limit) {
        log(`KILL   after ${limit} completed sources`);
        process.kill(process.pid, 'SIGKILL');
      }
    }
    if (limit !== null) throw new Error('Too few unfinished sources to trigger this interruption. Use a fresh run directory.');
    await publishDigest(directory, entries);
    log(`PASS   ${entries.length}/${sources.length} sources verified`);
  } finally {
    checkpoints?.close();
  }
}

async function demo(args) {
  const { values } = parseArgs({
    args,
    options: { out: { type: 'string', default: '.runs/demo' } },
  });
  const root = resolve(values.out);
  await mkdir(root, { recursive: true });
  const directory = await mkdtemp(root + sep + 'run-');
  const comparison = {};
  const outputs = [];
  const interruptAfter = Math.floor(sources.length / 2);

  for (const mode of ['baseline', 'checkpoint']) {
    const output = join(directory, mode);
    const attempt = async (interrupted) => {
      const options = ['--mode', mode, '--out', output];
      if (interrupted) options.push('--interrupt-after', String(interruptAfter));
      const label = interrupted ? 'interrupted' : 'restart';
      const child = await captureWorker(script, options, join(directory, `${mode}-${label}.log`));

      // Windows reports a self-inflicted SIGKILL as exit status 1.
      const windowsKill = process.platform === 'win32' && child.status === 1
        && !child.stderr.includes('kill ');
      const reachedKill = child.stdout.trimEnd().endsWith(`KILL   after ${interruptAfter} completed sources`);
      const expected = interrupted
        ? reachedKill && (child.signal === 'SIGKILL' || windowsKill)
        : child.status === 0;
      if (!expected) {
        throw new Error(`${mode} ${label} failed (status ${child.status}, signal ${child.signal}).\n${child.stderr || child.stdout}`);
      }
      const lines = child.stdout.split('\n');
      return {
        calls: lines.filter((line) => line.startsWith('MODEL  ')).length,
        reused: lines.filter((line) => line.startsWith('REUSE  ')).length,
      };
    };

    const first = await attempt(true);
    const restart = await attempt(false);
    comparison[mode] = {
      callsBeforeKill: first.calls,
      callsAfterRestart: restart.calls,
      reusedAfterRestart: restart.reused,
      totalCalls: first.calls + restart.calls,
    };
    outputs.push(await readFile(join(output, 'digest.json')));
  }

  const report = {
    backend: 'offline-stub',
    sourceCount: sources.length,
    sourcesBeforeKill: interruptAfter,
    ...comparison,
    digestsMatch: outputs[0].equals(outputs[1]),
  };
  await writeFile(join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  if (!report.digestsMatch) throw new Error('The offline demo produced different digests.');

  log(`Killed both runs after ${interruptAfter}/${sources.length} sources.`);
  log('');
  log('                  BEFORE KILL   AFTER RESTART   TOTAL CALLS');
  for (const [mode, stats] of Object.entries(comparison)) {
    log(`${mode.padEnd(18)}${String(stats.callsBeforeKill).padEnd(14)}${String(stats.callsAfterRestart).padEnd(16)}${stats.totalCalls}`);
  }
  log('');
  log(`Checkpoint reused ${report.checkpoint.reusedAfterRestart} completed sources.`);
  log(`PASS  Both digests match. All ${sources.length} sources verified.`);
  log(`Logs and digests: ${directory}`);
}

async function verify(args) {
  if (args.length !== 1) throw new Error('verify requires one path to digest.json.');
  const digest = JSON.parse(await readFile(resolve(args[0]), 'utf8'));
  const errors = verifyDigest(digest);
  if (errors.length) throw new Error(errors.join('\n'));
  log(`PASS   ${digest.length}/${sources.length} sources verified`);
}

async function lab(args) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { out: { type: 'string', default: '.runs/labs' } },
  });
  const [name] = positionals;
  const available = ['checkpoint', ...faultCases.keys()];
  if (positionals.length !== 1 || (name !== 'all' && !available.includes(name))) {
    throw new Error(`Choose one lab: ${available.join(', ')}, or all.`);
  }
  const selected = name === 'all' ? available : [name];
  for (const scenario of selected) {
    const directory = join(values.out, scenario);
    if (name === 'all') log(`\n== ${scenario} ==`);
    if (scenario === 'checkpoint') {
      await demo(['--out', directory]);
    } else {
      await runFaultLab(scenario, directory, script, log);
    }
  }
}

const [command, ...args] = process.argv.slice(2);
try {
  if (!command || command === '--help' || command === '-h') log(usage);
  else if (command === 'demo') await demo(args);
  else if (command === 'lab') await lab(args);
  else if (command === 'run') await run(args);
  else if (command === 'verify') await verify(args);
  else throw new Error(`Unknown command: ${command}\n\n${usage}`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
