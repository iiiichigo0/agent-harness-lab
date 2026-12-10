# 04 · The duplicate draft

**Question.** What if a tool finishes its work a moment before the worker dies?

```sh
node lab.mjs lab duplicate-draft
```

Both workers do the same local action. They create a Markdown draft for a fictional AI newsletter, then stop before SQLite records that the action finished. The draft lives in a separate directory and survives the stop.

| Evidence | Unkeyed tool | Idempotent tool |
| --- | ---: | ---: |
| Drafts immediately after the kill | 1 | 1 |
| Tool calls on restart | 1 | 1 |
| Drafts after restart | 2 | 1 |

The unkeyed tool assigns a fresh ID on every call. The idempotent tool derives a destination from the stable operation key `weekly-ai-brief`. On replay it finds the existing file, checks that the contents match, and returns it. The worker then records the finished action.

```text
TOOL   create-draft weekly-ai-brief
FOUND  weekly-ai-brief
SAVED  weekly-ai-brief
PASS   draft checkpoint verified
```

[Interrupted trace](../examples/duplicate-draft/idempotent-interrupted.log) · [Unkeyed restart](../examples/duplicate-draft/unkeyed-restart.log) · [Idempotent restart](../examples/duplicate-draft/idempotent-restart.log) · [Report](../examples/duplicate-draft/report.json) · [The actual draft](../examples/duplicate-draft/draft.md)

## Step through it

Run the first command separately. It stops after the tool creates the file. Inspect `.runs/manual-draft/drafts/`, then run the second command with the same settings.

```sh
node lab.mjs draft --mode unkeyed --out .runs/manual-draft --interrupt-after-create
node lab.mjs draft --mode unkeyed --out .runs/manual-draft
```

Repeat with `--mode idempotent` and a fresh output directory. A third invocation after a successful restart prints `REUSE`. At that point SQLite has the checkpoint, so the worker can skip the tool entirely.

## Where to apply the pattern

Keep the key stable for retries of the same intended action and choose a new key for a new action. This lab scopes the key to one local outbox. An API adapter would need the destination service to store and enforce the key. [The two persistence boundaries](../docs/architecture.md#tool-side-effects)
