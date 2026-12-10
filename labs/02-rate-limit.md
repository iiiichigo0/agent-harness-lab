# 02 · Honor Retry-After

**Question.** Can the worker get past a rate limit without repeating progress or immediately calling the backend again?

```sh
node lab.mjs lab rate-limit
```

The offline backend returns one simulated HTTP 429 for `source-evals`, the second dispatch. It carries `Retry-After: 1`. The strict worker stops with one committed source. The recovery worker waits a second, retries the second source, and verifies all six before publishing.

```text
MODEL  source-evals
FAULT  source-evals  HTTP 429
WAIT   source-evals  HTTP 429 for 1000 ms
MODEL  source-evals
SAVED  source-evals
```

[Strict trace](../examples/rate-limit/strict.log) · [Recovered trace](../examples/rate-limit/recover.log) · [Run report](../examples/rate-limit/report.json)

## Step through it

Use separate output directories to inject the same fault into two fresh runs.

```sh
node lab.mjs run --mode checkpoint --fault rate-limit --out .runs/manual-rate-strict
node lab.mjs run --mode checkpoint --fault rate-limit --recover --out .runs/manual-rate-recover
```

The first command exits with the simulated provider error. The second spends its one retry on the failed source. To see what happens when the provider requests a longer delay, run the wait-budget test with `node --test --test-name-pattern="beyond the budget" test/recovery.test.mjs`. [Retry policy](../docs/architecture.md#recovery)
