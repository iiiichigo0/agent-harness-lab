# 03 · Repair invalid output

**Question.** What happens when an apparently successful model call returns an unusable answer?

```sh
node lab.mjs lab output-repair
```

The stub returns `TBD` on its first attempt at the second dispatch. The validator rejects it before it enters the checkpoint database. With recovery enabled the worker makes one more request with a targeted format instruction, validates the response, and commits it.

```text
MODEL  source-evals
FAULT  source-evals  short summary
REPAIR source-evals  invalid summary
MODEL  source-evals
SAVED  source-evals
```

[Strict trace](../examples/output-repair/strict.log) · [Recovered trace](../examples/output-repair/recover.log) · [Run report](../examples/output-repair/report.json)

## Step through it

```sh
node lab.mjs run --mode checkpoint --fault output-repair --out .runs/manual-format-strict
node lab.mjs run --mode checkpoint --fault output-repair --recover --out .runs/manual-format-recover
```

The strict worker fails the format check. The recovery worker publishes a digest that covers all six sources. Run `node --test --test-name-pattern="second invalid" test/recovery.test.mjs` to confirm that a second malformed response ends the attempt. [What validation covers](../docs/architecture.md#verification)
