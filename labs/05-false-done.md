# 05 · False success

**Question.** What does a successful tool reply prove about the file the tool was supposed to produce?

```sh
node lab.mjs lab artifact-proof
```

The tool’s first call returns `success` in both runs. In one fixture the brief is missing. In the other, a previous issue still sits at the destination. Both workers use SQLite to record completion.

| First reply | Trust the acknowledgment | Inspect the file |
| --- | --- | --- |
| Success, missing file | One call. Checkpoint recorded with no brief | Reject the result, retry once, verify Issue 02 |
| Success, stale file | One call. Checkpoint recorded with Issue 01 | Reject the stale bytes, retry once, verify Issue 02 |

```text
TOOL   publish-brief attempt 1
ACK    tool returned success
REJECT brief.md is missing
RETRY  request the brief again
TOOL   publish-brief attempt 2
ACK    tool returned success
PASS   brief.md matches the current brief
SAVED  publish-brief
DONE   publish-brief
```

[Missing-file trace](../examples/artifact-proof/missing-verify.log) · [Stale-file trace](../examples/artifact-proof/stale-verify.log) · [Run report](../examples/artifact-proof/report.json) · [Verified brief](../examples/artifact-proof/verified-brief.md)

## Step through it

Run the workers with separate output directories. Open `brief.md` in both directories after the run and compare the issue numbers.

```sh
node lab.mjs artifact --mode trust --fault stale --out .runs/stale-trust
node lab.mjs artifact --mode verify --fault stale --out .runs/stale-verify
```

To make both attempts acknowledge a missing file, use `--fault persistent` with `--mode verify` and a fresh output directory. The worker exits after two calls and leaves the completion table empty.

The fixture has a known expected file, so the verifier compares the bytes directly. For an open-ended output, choose a verifiable contract such as an expected revision, required fields, or an independent test. [Where verification happens](../docs/architecture.md#artifact-evidence)
