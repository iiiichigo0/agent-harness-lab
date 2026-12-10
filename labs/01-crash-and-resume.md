# 01 · Crash and resume

**Question.** How much work does a fresh process have to repeat after an interruption?

```sh
node lab.mjs lab checkpoint
```

The lab runs the same offline backend and six dispatches twice. Each worker is killed immediately after completing its third source. Both are started again in their own output directory. The baseline keeps entries in memory. The checkpoint worker stores them in SQLite.

| Mode | Before kill | After restart | Total |
| --- | ---: | ---: | ---: |
| Baseline | 3 calls | 6 calls | 9 calls |
| Checkpoint | 3 calls | 3 calls | 6 calls |

The final JSON digests match byte for byte. The proof comes from the worker output and files written by that run. [Run report](../examples/report.json) · [Baseline trace](../examples/baseline-restart.log) · [Checkpoint trace](../examples/checkpoint-restart.log)

## Step through it

Run the first command separately. It ends when the worker kills itself.

```sh
node lab.mjs run --mode checkpoint --out .runs/manual-crash --interrupt-after 3
node lab.mjs run --mode checkpoint --out .runs/manual-crash
node lab.mjs verify .runs/manual-crash/digest.json
```

The restarted process prints `REUSE` for the three committed source IDs, then processes the remaining sources. Change `--interrupt-after` to `1` or `5` and use a fresh output directory to observe a different boundary.

The kill happens after a commit. A kill during a model call can cause that unfinished request to be made again. [Checkpoint semantics](../docs/architecture.md#checkpoints)
