# Bring your own sources

Run the crash-and-resume comparison against a JSON array of your own source records.

```sh
node lab.mjs demo --input examples/custom-sources.json --out .runs/custom
```

The [example input](../examples/custom-sources.json) uses four fictional documents. The workers stop after two. On restart the in-memory worker makes four calls and the checkpointed worker makes two. [Measured report](../examples/custom-input-report.json)

## Input format

| Field | What to put in it |
| --- | --- |
| `id` | A unique, nonempty identifier on one line |
| `title` | A nonempty title on one line |
| `url` | An absolute HTTP(S) source link without embedded credentials |
| `body` | The passage to summarize |
| `demoSummary` | Optional offline reply of 15–280 characters on one line, without URLs or HTML |

Without a configured model, the worker uses the supplied `demoSummary` or a deterministic excerpt from `body`. The comparison needs at least two records so it can interrupt between sources. A single worker accepts one record.

## Read or verify the output

Each comparison prints its output directory. That directory contains `sources.json`, `report.json`, worker logs, and a digest for each mode. The snapshot includes the source text for later verification.

Run this from the printed directory. Substitute the path to `lab.mjs` from your checkout.

```sh
node PATH_TO_LAB_MJS verify checkpoint/digest.json --input sources.json
```

The verifier checks the result against the snapshot, so later edits to your original JSON file have no effect on the comparison.

## Run a worker by hand

```sh
node lab.mjs run --mode checkpoint --input examples/custom-sources.json --out .runs/worker --interrupt-after 2
node lab.mjs run --mode checkpoint --input examples/custom-sources.json --out .runs/worker
```

Run the second command after the deliberate stop. Use a fresh output directory if the sources change. The checkpoint fingerprints the source records and model configuration.

## Use a configured model

```sh
node lab.mjs demo --input examples/custom-sources.json --model YOUR_MODEL_ID --base-url http://127.0.0.1:11434/v1
```

The selected endpoint receives the source title and body. The report records model identifiers when the endpoint returns them. Both digests must pass coverage and format checks. Their wording may differ. [Endpoint setup](model-endpoints.md)
