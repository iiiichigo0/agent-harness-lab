import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadSources, verifyDigest } from '../digest.mjs';

const lab = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const sample = new URL('../examples/custom-sources.json', import.meta.url);
const exec = promisify(execFile);
const invoke = (args) => exec(process.execPath, [lab, ...args]);
const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
const writeJson = (path, data) => writeFile(path, JSON.stringify(data), 'utf8');

async function scratch(t) {
  const directory = await mkdtemp(join(tmpdir(), 'harness-custom-input-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));
  return directory;
}

test('a custom comparison saves one input snapshot and uses it for both verified digests', async (t) => {
  const directory = await scratch(t);
  const input = join(directory, 'my sources.json');
  const sources = await readJson(sample);
  await writeJson(input, sources);
  const runs = join(directory, 'runs');
  const { stdout } = await invoke(['demo', '--input', input, '--out', runs]);
  assert.match(stdout, /Killed both runs after 2\/4 sources/);

  const [name] = await readdir(runs);
  const run = join(runs, name);
  const snapshot = join(run, 'sources.json');
  assert.deepEqual(await readJson(snapshot), sources);
  const report = await readJson(join(run, 'report.json'));
  assert.equal(report.sourcesFile, 'sources.json');
  assert.equal(report.sourceCount, 4);
  assert.equal(report.baseline.callsAfterRestart, 4);
  assert.equal(report.checkpoint.callsAfterRestart, 2);
  const baseline = await readJson(join(run, 'baseline', 'digest.json'));
  const digestPath = join(run, 'checkpoint', 'digest.json');
  const digest = await readJson(digestPath);
  assert.deepEqual(digest, baseline);
  assert.deepEqual(verifyDigest(digest, sources), []);
  assert.equal(digest[0].summary, sources[0].body);
  const markdown = await readFile(join(run, 'checkpoint', 'digest.md'), 'utf8');
  assert.match(markdown, /Generated from the supplied sources/);
  assert.match(markdown, /field%28v2%29/);

  await writeJson(input, [{ ...sources[0], title: 'Changed after the comparison' }, ...sources.slice(1)]);
  await assert.rejects(invoke(['verify', digestPath, '--input', input]), /Wrong title/);
  const result = await invoke(['verify', digestPath, '--input', snapshot]);
  assert.match(result.stdout, /4\/4 sources verified/);
});

test('custom sources reject repeated IDs and unsafe URL schemes', async (t) => {
  const directory = await scratch(t);
  const input = join(directory, 'sources.json');
  const [source] = await readJson(sample);
  await writeJson(input, [source, { ...source, id: ` ${source.id} ` }]);
  await assert.rejects(loadSources(input), /Source 2 repeats source id: release-notes/);
  await writeJson(input, [{ ...source, url: 'file:///example.md' }]);
  await assert.rejects(loadSources(input), /needs an absolute HTTP\(S\) URL/);
});

test('a single custom source works with run, but a changed body invalidates its checkpoint', async (t) => {
  const directory = await scratch(t);
  const input = join(directory, 'single.json');
  const [source] = await readJson(sample);
  await writeJson(input, [{ ...source, body: 'See https://example.org/notes' }]);
  await assert.rejects(invoke(['demo', '--input', input]), /needs at least two sources/);

  const path = join(directory, 'checkpoint');
  const args = ['run', '--mode', 'checkpoint', '--input', input, '--out', path, '--fault', 'output-repair', '--recover'];
  const first = await invoke(args);
  assert.match(first.stdout, /FAULT  release-notes  short summary/);
  assert.match(first.stdout, /1\/1 sources verified/);
  const [entry] = await readJson(join(path, 'digest.json'));
  assert.equal(entry.summary, 'Offline excerpt: See');
  assert.match((await invoke(args)).stdout, /^REUSE  release-notes/m);

  await writeJson(input, [{ ...source, body: 'This is a different edition of the notes.' }]);
  await assert.rejects(invoke(args), /checkpoint belongs to a different model or input/);
});

test('a configured model receives the supplied titles and bodies without an offline summary', async (t) => {
  const directory = await scratch(t);
  const [source] = await readJson(sample);
  const input = join(directory, 'model-input.json');
  await writeJson(input, [source]);
  const mock = `
    globalThis.fetch = async (_url, options) => {
      const { messages } = JSON.parse(options.body);
      const source = JSON.parse(messages[1].content);
      if (source.title !== ${JSON.stringify(source.title)} || source.text !== ${JSON.stringify(source.body)}) {
        throw new Error('The endpoint did not receive the custom source.');
      }
      return Response.json({ choices: [{ message: { content: 'A test model summarized the custom source.' } }] });
    };
  `;
  const output = join(directory, 'configured-model');
  const preloader = 'data:text/javascript,' + encodeURIComponent(mock);
  await exec(process.execPath, [
    '--import', preloader, lab, 'run', '--mode', 'baseline', '--input', input, '--out', output,
    '--model', 'fixture-model', '--base-url', 'https://provider.example/v1',
  ], { env: { ...process.env, HARNESS_API_KEY: '' } });
  const [entry] = await readJson(join(output, 'digest.json'));
  assert.equal(entry.id, source.id);
  assert.equal(entry.summary, 'A test model summarized the custom source.');
});
