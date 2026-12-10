![Agent Harness Lab. Three runnable labs for AI workflows. A trace shows three completed steps being reused after a process restart.](assets/hero.png)

[Quickstart](#quickstart) · [Lab catalog](#lab-catalog) · [Results](#results) · [Bring a model](docs/model-endpoints.md) · [How it works](docs/architecture.md)

**Kill the worker. Rate-limit the backend. Return a malformed model reply.** Each lab runs the same six-source AI digest under two conditions and saves the traces, a machine-readable report, and the verified output.

## Quickstart

Run this from the repository root with **Node.js 24 or later**.

```sh
node lab.mjs lab all
```

The bundled offline backend uses fictional news dispatches, so everyone can reproduce the same comparison without an API key. Each run prints its output directory under `.runs/labs/`.

## Lab catalog

| If you want to see… | Run | Open the lab |
| --- | --- | --- |
| What the next process remembers after a hard kill | `node lab.mjs lab checkpoint` | [01 · Crash and resume](labs/01-crash-and-resume.md) |
| How a worker recovers from a temporary 429 | `node lab.mjs lab rate-limit` | [02 · Honor Retry-After](labs/02-rate-limit.md) |
| Whether malformed output can reach the final file | `node lab.mjs lab output-repair` | [03 · Repair invalid output](labs/03-output-repair.md) |

Every lab has a manual walkthrough, an expected trace, and a way to change the experiment. Start with [the finished digest](examples/digest.md) if you want to see what the worker produces.

## Results

![The baseline repeats the three completed sources and then processes three more. The checkpointed worker reuses the first three and calls the backend only for the last three. Both digests match.](assets/recovery.png)

| Lab | First condition | Second condition | Evidence |
| --- | --- | --- | --- |
| Crash and resume | In-memory worker makes **6 calls** after restart | SQLite worker makes **3 calls** and reuses 3 entries | [Report](examples/report.json) · [Trace](examples/checkpoint-restart.log) |
| Rate limit | Strict worker stops after **1/6** sources | Worker waits **1 second**, retries once, and publishes **6/6** sources | [Report](examples/rate-limit/report.json) · [Trace](examples/rate-limit/recover.log) |
| Output repair | Strict worker rejects a short answer and stops after **1/6** sources | Worker requests one correction and publishes **6/6** sources | [Report](examples/output-repair/report.json) · [Trace](examples/output-repair/recover.log) |

These are backend call counts from the included fixture, with failures injected by the lab. The matching digests in the crash experiment demonstrate recovery of completed work. With a live model, you can repeat the experiment and compare calls, saved steps, and verification results.

## What the harness does

1. **Validate each response.** Check the summary format and attach the title and source URL from the input.
2. **Commit completed work.** The checkpoint worker saves each accepted entry in SQLite before moving on.
3. **Recover within a limit.** With recovery enabled, the worker can retry one temporary HTTP error or request one correction after a format error.
4. **Verify the final digest.** Check all required sources, duplicates, exact links, and summary format before publishing Markdown and JSON.

See [checkpoint boundaries, retry policy, and verification](docs/architecture.md) for what those guarantees cover.

## Use your own model

The same worker accepts a local or hosted Chat Completions endpoint. Keep the endpoint, model ID, and run directory the same when resuming a checkpoint.

```sh
node lab.mjs run --mode checkpoint --recover --out .runs/live --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
```

[Model setup and command reference](docs/model-endpoints.md) · [Contributing a new lab](CONTRIBUTING.md)

## Verify it yourself

```sh
node lab.mjs verify examples/digest.json
node --test
node scripts/verify-evidence.mjs
```

The tests cover hard interruption, workers sharing a checkpoint, a simulated upstream failure, retry limits, output repair, and final digest validation. The evidence check reruns the labs and compares their reports, traces, and digests to the examples in the repo.
