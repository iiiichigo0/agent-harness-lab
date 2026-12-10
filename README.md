# Agent Harness Lab

Kill a digest agent halfway through its work. Restart it and see which steps it has to repeat.

```sh
node lab.mjs demo
```

Requires Node.js 24+. The demo runs locally with a scripted backend, six fictional AI news dispatches, and no dependencies or API key. It kills both worker processes after their third source and restarts each in a new process.

![The two interrupted runs side by side, followed by checkpoint recovery and verified output](examples/demo.gif)

| Run | Calls before interruption | Calls after restart | Total |
|---|---:|---:|---:|
| In-memory baseline | 3 | 6 | 9 |
| SQLite checkpoints | 3 | 3 | 6 |

Both runs produced identical digests. See the [run report](examples/report.json), the baseline [interruption](examples/baseline-interrupted.log) and [restart](examples/baseline-restart.log), the checkpoint [interruption](examples/checkpoint-interrupted.log) and [restart](examples/checkpoint-restart.log), and the finished digest in [Markdown](examples/digest.md) or [JSON](examples/digest.json).

## Run each step

Use a fresh output directory for a new experiment. Use the same directory to restart it.

```sh
node lab.mjs run --mode checkpoint --out .runs/manual --interrupt-after 3
node lab.mjs run --mode checkpoint --out .runs/manual
node lab.mjs verify .runs/manual/digest.json
```

The first command ends with a deliberate process kill. Run the second command as a separate invocation. It should print three `REUSE` lines before it asks the backend to summarize the remaining sources. To try the baseline, run the same sequence with `--mode baseline` and a separate output directory.

## Bring a model

Pass a model ID and the base URL of a running endpoint that implements [Chat Completions](https://developers.openai.com/api/reference/chat-completions/overview/). The example assumes a compatible local endpoint on port 11434. Set `HARNESS_API_KEY` in your environment if your endpoint requires a key.

```sh
node lab.mjs run --mode checkpoint --out .runs/local --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1 --interrupt-after 3
node lab.mjs run --mode checkpoint --out .runs/local --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
```

The endpoint receives the bundled dispatch titles and text. To compare modes with a live model, pass the same endpoint and model to both and compare call counts and validation results. Wording can vary across live runs.

## What survives a crash

1. The worker asks the backend for one summary per source. It checks the response format and attaches the original title and URL from the input.
2. The checkpoint mode commits each validated entry to SQLite before moving on. On restart it reuses committed entries from the same model and input. Uncommitted work is retried, which can include a request an upstream provider already processed.
3. Before writing the JSON and Markdown, the verifier checks source coverage, uniqueness, title and URL matches, and summary format. Its citation checks compare entries to the local input fixture. The summary text remains the model's output.

The `demo` command saves both logs and digests along with the comparison report under `.runs/demo/`. Run `node --test` for the process interruption, validation, and simulated API error checks.
