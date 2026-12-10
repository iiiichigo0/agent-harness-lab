![Agent Harness Lab. Four failure drills for AI workflows, with traces and verified output.](assets/hero.png)

<p align="center">
  <a href="#quickstart"><strong>Run a lab</strong></a> &nbsp;·&nbsp;
  <a href="#lab-catalog"><strong>Explore the lab map</strong></a> &nbsp;·&nbsp;
  <a href="#run-replay"><strong>Open the replay</strong></a> &nbsp;·&nbsp;
  <a href="#bring-a-model"><strong>Bring a model</strong></a>
</p>

## What is this?

**Agent Harness Lab is a set of runnable experiments for AI workflows that can crash, get rate-limited, or produce bad output.** Each lab runs the same task under two conditions so you can see which part of the harness changes the outcome.

- **A failure you can trigger.** Kill a real worker process or inject a specific reply from the offline backend.
- **A comparison you can inspect.** See which requests repeat, which entries survive, and whether a second tool call creates a second file.
- **Evidence you can rerun.** Open the raw traces, JSON reports, and output files. Then regenerate them with the same fixture.
- **Code you can follow.** Walk from the CLI to the actual [checkpoint](checkpoints.mjs), [retry](recovery.mjs), or [tool replay](drafts.mjs) implementation.

**Four labs · Node.js 24+ · Zero package dependencies · No API key for offline runs.**

## Quickstart

From the repository root, run the experiment where a tool writes a draft just before the worker dies.

```sh
node lab.mjs lab duplicate-draft
```

```text
Killed both workers after the draft existed and before its checkpoint.
unkeyed     1 -> 2 drafts
idempotent  1 -> 1 draft
```

Both workers call the tool again on restart. The run with a stable operation key returns the file that already exists. The other writes a duplicate. Both actions happen in local folders of Markdown drafts.

![After restart, the unkeyed worker has two drafts and the stable-key worker has one.](assets/drafts.png)

Run the full set with `node lab.mjs lab all`. Each lab prints its run directory under `.runs/labs/`. Open the [full duplicate-draft report](examples/duplicate-draft/report.json) and the [draft written during the lab](examples/duplicate-draft/draft.md).

## Lab catalog

![Lab map. Crash recovery goes from six calls to three. Rate-limit recovery waits one second. Output repair accepts one corrected reply. A stable key prevents a second draft.](assets/lab-map.png)

| Lab | What breaks | What the run proves | Implementation |
| --- | --- | --- | --- |
| [01 · Crash and resume](labs/01-crash-and-resume.md) | Process dies after source three | SQLite reuses three completed entries | [`checkpoints.mjs`](checkpoints.mjs) |
| [02 · Honor Retry-After](labs/02-rate-limit.md) | Backend returns HTTP 429 | Worker waits the requested second and retries once | [`recovery.mjs`](recovery.mjs) |
| [03 · Repair invalid output](labs/03-output-repair.md) | Backend returns `TBD` as a summary | Only the validated correction reaches the checkpoint | [`digest.mjs`](digest.mjs) · [`recovery.mjs`](recovery.mjs) |
| [04 · The duplicate draft](labs/04-duplicate-draft.md) | Process dies after a file is written | Both workers replay the call. Only one creates a second file | [`drafts.mjs`](drafts.mjs) |

### Crash and resume

```sh
node lab.mjs lab checkpoint
```

The two workers get the same six dispatches and stop after source three. The in-memory worker restarts at the first source. The checkpointed worker reads three committed entries from disk and calls the backend for the remaining three.

![Six backend calls for the in-memory restart, three for the checkpointed restart, and the same verified digest.](assets/recovery.png)

| Backend calls | In-memory baseline | SQLite checkpoint |
| --- | ---: | ---: |
| Before the process stops | 3 | 3 |
| After restart | 6 | 3 |
| Total | 9 | 6 |

The offline digests match byte for byte. [Baseline trace](examples/baseline-restart.log) · [Checkpoint trace](examples/checkpoint-restart.log) · [Report](examples/report.json)

<details>
<summary>Move the crash to source five</summary>

Run the first command in a fresh directory. Once it stops the worker, run the second command in that same directory.

```sh
node lab.mjs run --mode checkpoint --out .runs/stop-after-five --interrupt-after 5
node lab.mjs run --mode checkpoint --out .runs/stop-after-five
node lab.mjs verify .runs/stop-after-five/digest.json
```

Look for five `REUSE` events and one new `MODEL` call.

</details>

### Honor Retry-After

```sh
node lab.mjs lab rate-limit
```

The strict worker stops after saving one source. The recovery worker honors `Retry-After: 1`, retries the failed source, and publishes all six.

```text
FAULT  source-evals  HTTP 429
WAIT   source-evals  HTTP 429 for 1000 ms
MODEL  source-evals
SAVED  source-evals
```

A wait above the five-second budget surfaces the error and preserves completed checkpoints. [Strict trace](examples/rate-limit/strict.log) · [Recovery trace](examples/rate-limit/recover.log) · [Report](examples/rate-limit/report.json)

### Repair invalid output

```sh
node lab.mjs lab output-repair
```

The format check rejects `TBD`. The recovery worker asks for one line of 15–280 characters without a URL or HTML, then validates that answer before saving it.

```text
FAULT  source-evals  short summary
REPAIR source-evals  invalid summary
MODEL  source-evals
SAVED  source-evals
```

If the second reply still fails validation, the attempt ends. [Strict trace](examples/output-repair/strict.log) · [Recovery trace](examples/output-repair/recover.log) · [Report](examples/output-repair/report.json)

### The duplicate draft

This failure happens after the tool has written its file and before SQLite has recorded the action. Compare the two restart traces. `CREATE` means the tool wrote a second file. `FOUND` means it returned the already-created draft.

```diff
  TOOL   create-draft weekly-ai-brief
- CREATE weekly-ai-brief
+ FOUND  weekly-ai-brief
  SAVED  weekly-ai-brief
```

The key stays the same for retries of this operation. A new action gets a new key. [Unkeyed restart](examples/duplicate-draft/unkeyed-restart.log) · [Idempotent restart](examples/duplicate-draft/idempotent-restart.log) · [How the two writes are separated](docs/architecture.md#tool-side-effects)

## Choose your path

| I want to… | Start here | Then |
| --- | --- | --- |
| See a failure play out | [Watch two recorded runs](#run-replay) | [Open their evidence](examples/README.md) |
| Stop a job and restart it myself | [Crash and resume](#crash-and-resume) | Change the interruption point |
| Handle an unreliable model endpoint | [Rate-limit recovery](#honor-retry-after) | Add [output repair](#repair-invalid-output) |
| Keep repeated tool calls from duplicating an action | [The duplicate draft](#the-duplicate-draft) | [Read the tool implementation](drafts.mjs) |
| Run the same comparison with my model | [Bring a model](#bring-a-model) | [Read the resulting report](#read-the-evidence) |

## Run replay

Download the repo and open [`replay/index.html`](replay/index.html) in a browser. Choose **Duplicate draft** or **Checkpoint recovery**, then press **Kill both workers → Restart both workers**. The two counters and consoles advance through the bundled run traces. **Play sequence** plays the same phases automatically.

<details>
<summary>A prompt for your coding agent</summary>

```text
Run node lab.mjs lab duplicate-draft from this repository.
Open both restart logs and the JSON report from the printed run directory.
Show where the tool writes the draft and where SQLite records the action.
Use the traces to explain why one replay leaves two files and the other leaves one.
```

</details>

## Inside a run

![Request, validation, and SQLite commit are separate steps. A committed entry is available when the next process starts.](assets/workflow.png)

**The commit marks the work the next process can reuse.** A worker killed during an in-flight request can call the provider again for that source. A tool may already have written an artifact by that point, which is why the duplicate-draft lab tracks the tool output separately.

The final digest verifier checks coverage, duplicates, exact links and titles, and summary format. It uses the bundled source records for the comparison. Generated claims from a live model still need factual review. [Checkpoint mechanics](docs/architecture.md#checkpoints) · [Retry rules](docs/architecture.md#recovery) · [Verification](docs/architecture.md#verification)

## Bring a model

Run the same crash comparison against a local or hosted endpoint that speaks Chat Completions. This example assumes a local server on port `11434`.

```sh
node lab.mjs demo --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
```

Set `HARNESS_API_KEY` in your shell if the endpoint requires bearer authentication. The report records the requested model, model IDs returned by the endpoint when available, and the call counts for both workers. Both digests must pass verification. Differences in live wording are reported separately. [Endpoint setup and manual commands](docs/model-endpoints.md)

## Read the evidence

Start with the [evidence index](examples/README.md) or open the files in the directory printed by your run.

| File | What you can check |
| --- | --- |
| [`report.json`](examples/duplicate-draft/report.json) | Draft counts after the crash and after replay |
| [`*-restart.log`](examples/checkpoint-restart.log) | Which sources or actions the restarted worker repeated |
| [`digest.json`](examples/digest.json) · [`digest.md`](examples/digest.md) | The generated digest as data and readable text |
| `progress.sqlite` | The worker’s committed entries in a fresh run |
| [`draft.md`](examples/duplicate-draft/draft.md) | The draft returned by the idempotent tool |

<details>
<summary>Read the draft-comparison report in JavaScript</summary>

Save this as `inspect-report.mjs` in the repository root and run `node inspect-report.mjs`.

```js
import { readFile } from 'node:fs/promises';

const text = await readFile('examples/duplicate-draft/report.json', 'utf8');
const { unkeyed, idempotent } = JSON.parse(text);

console.table({
  unkeyed: unkeyed.draftsAfterRestart,
  idempotent: idempotent.draftsAfterRestart,
});
```

</details>

## Reproduce the results

```sh
node --test
node scripts/verify-evidence.mjs
node scripts/build-replay.mjs --check
```

The evidence check reruns the four offline experiments and compares the reports, trace events, and output files. The replay check compares the standalone HTML with the reports and traces it embeds.

[Project structure and design](docs/architecture.md) · [How to contribute a lab](CONTRIBUTING.md)
