# Use a live model

The default backend runs the lab fixture offline. For a live run, provide an endpoint that implements [Chat Completions](https://developers.openai.com/api/reference/chat-completions/overview/) and a model ID it serves.

## Local endpoint

Start your model server first, then use its base URL, including the version path if the server uses one. This example assumes a Chat Completions server on port 11434.

```sh
node lab.mjs run --mode checkpoint --recover --out .runs/local --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
```

## Hosted endpoint

Set `HARNESS_API_KEY` in the shell environment when the endpoint requires bearer authentication. Use the provider’s HTTPS base URL. The worker sends the titles and text of the selected sources to the endpoint you select.

## Repeat the crash comparison

The comparison command starts and restarts both workers with the same endpoint and model. It saves the requested ID, model identifiers returned by the endpoint when available, and the Node.js version in `report.json`.

```sh
node lab.mjs demo --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1 --out .runs/live-comparison
```

If you use a live model, both runs still go through the same structural verification. A difference in wording is reported through `digestsMatch` in the report. Read `callsAfterRestart` and `reusedAfterRestart` to compare the effect of the checkpoint.

### Run the workers by hand

Start and resume with the same `--out`, `--base-url`, and `--model`. The first command stops deliberately. Run the second as a separate command.

```sh
node lab.mjs run --mode checkpoint --out .runs/live-crash --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1 --interrupt-after 3
node lab.mjs run --mode checkpoint --out .runs/live-crash --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
node lab.mjs verify .runs/live-crash/digest.json
```

Repeat in a different directory with `--mode baseline` to compare. Live summaries may differ in wording. Compare model calls, reused source IDs, and the final verification result.

## Command reference

| Option | Applies to | Purpose |
| --- | --- | --- |
| `--out DIR` | `run`, `demo`, `lab` | Select the output or run directory. Use a new directory for an independent run. |
| `--interrupt-after N` | `run` | Kill the worker after it completes N additional sources. |
| `--recover` | `run` | Enable the bounded retry and repair path. |
| `--fault rate-limit\|output-repair` | `run` with the offline backend | Inject one controlled failure. |
| `--model ID --base-url URL` | `run`, `demo` | Use a live model service. |
| `--input SOURCES_JSON` | `run`, `demo`, `verify` | Use a [custom source list](custom-sources.md). |
