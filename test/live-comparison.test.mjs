import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { verifyDigest } from '../digest.mjs';

const script = fileURLToPath(new URL('../lab.mjs', import.meta.url));
const exec = promisify(execFile);

test('live comparison records the model reported by the endpoint and accepts different valid summaries', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'harness-live-comparison-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 2 }));
  const module = `
    import { randomUUID } from 'node:crypto';
    globalThis.fetch = async (url, options) => {
      if (url.pathname !== '/v1/chat/completions' || options.headers.Authorization !== 'Bearer fake-auth') {
        throw new Error('The comparison must forward its endpoint and credentials to every worker.');
      }
      const request = JSON.parse(options.body);
      if (request.model !== 'fixture-model') throw new Error('The requested model changed between runs.');
      return Response.json({
        model: 'fixture-model-r1',
        choices: [{ message: { content: 'Test summary for request ' + randomUUID() + '.' } }],
      });
    };
  `;
  const preloader = 'data:text/javascript,' + encodeURIComponent(module);
  const { stdout } = await exec(process.execPath, [
    script, 'demo', '--out', directory, '--model', 'fixture-model', '--base-url', 'https://provider.example/v1',
  ], { env: { ...process.env, NODE_OPTIONS: `--import=${preloader}`, HARNESS_API_KEY: 'fake-auth' } });
  assert.match(stdout, /Byte-for-byte match: no\./);

  const [name] = await readdir(directory);
  const path = join(directory, name);
  const raw = await readFile(join(path, 'report.json'), 'utf8');
  const report = JSON.parse(raw);
  assert.equal(report.backend, 'chat-completions');
  assert.equal(report.requestedModel, 'fixture-model');
  assert.deepEqual(report.reportedModels, ['fixture-model-r1']);
  assert.equal(report.nodeVersion, process.version);
  assert.equal(report.baseline.callsAfterRestart, 6);
  assert.equal(report.checkpoint.callsAfterRestart, 3);
  assert.equal(report.digestsMatch, false);
  assert(!raw.includes('fake-auth'));

  for (const mode of ['baseline', 'checkpoint']) {
    const digest = JSON.parse(await readFile(join(path, mode, 'digest.json'), 'utf8'));
    assert.deepEqual(verifyDigest(digest), []);
  }
});
