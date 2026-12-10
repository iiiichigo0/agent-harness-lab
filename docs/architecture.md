# How the worker runs

The CLI feeds one dispatch at a time to the backend. A small validator accepts or rejects the summary. The checkpoint worker saves the accepted entry before moving to the next dispatch, then verifies the complete collection before writing it out.

```mermaid
flowchart LR
    A[Dispatch] --> B[Backend request]
    B --> C[Validate summary]
    B -->|Temporary HTTP error| R[One recovery attempt]
    C -->|Invalid format| R
    R --> B
    C -->|Accepted| D[Save entry]
    D --> E[Verify complete digest]
    E --> F[Write Markdown and JSON]
```

## Checkpoints

[`checkpoints.mjs`](../checkpoints.mjs) fingerprints the input, contract version, and backend identity. Reopening the same output directory with a different fingerprint fails before a request is sent.

Each source ID has one slot in SQLite. The worker holds a write transaction while checking that slot and obtaining a result. That keeps workers sharing a database from making concurrent duplicate requests for the same source. It also serializes their model calls. This is a compact design for the lab. A production system with independent parallel workers would need to manage work ownership with additional state.

A hard interruption leaves the completed transactions available to the next process. An unfinished transaction can be retried, including a remote call that has already reached the provider. The lab measures reuse of committed entries.

## Tool side effects

The [duplicate-draft lab](../labs/04-duplicate-draft.md) places two persistence boundaries around one operation. The tool publishes a Markdown file in its own local outbox. The worker records completion in SQLite only after the tool returns. A process kill between those steps leaves a draft on disk and an unfinished checkpoint.

[`drafts.mjs`](../drafts.mjs) writes a draft into a staging directory before publishing that directory under the final ID. The idempotent mode uses one stable destination per operation. If that destination already contains the same draft, the tool returns the existing draft. If the body differs, it reports a conflict. The unkeyed mode uses a new ID for each call.

Once the worker commits the checkpoint, it can skip the tool on later runs. Before that commit, repeat calls are possible and the destination determines whether another artifact is created.

## Artifact evidence

The [false-success lab](../labs/05-false-done.md) treats the tool acknowledgment and the file on disk as separate evidence. Its verifier reads `brief.md` and checks the bytes against the expected issue. A missing file and a previous issue both trigger the same single-retry budget.

The worker records completion after the check passes. If neither attempt produces the right file, the SQLite transaction rolls back. A later run with an existing checkpoint rechecks the file before reporting verified completion.

## Recovery

[`recovery.mjs`](../recovery.mjs) shares a single extra attempt per source across two recovery paths.

| Signal | Action |
| --- | --- |
| HTTP 429, 502, 503 or 504 | Wait for the provider’s `Retry-After` value if present and valid. Otherwise wait 250 ms. If the wait exceeds 5 seconds, surface the error. |
| Summary fails the format check | Send one follow-up instruction with the required summary format and validate the second answer. |
| Other errors, or another failure during the extra attempt | Surface the failure. A checkpointed run keeps the entries that already passed. |

The offline labs inject a single predictable failure per worker on the second dispatch. They still call the same recovery and verification code used by the model adapter.

## Verification

[`digest.mjs`](../digest.mjs) checks a summary for length and line count, and rejects URLs or HTML tags in the summary text. The worker takes the title and URL from the source fixture. The final verifier checks coverage, uniqueness, exact title and URL matches, and summary format.

The bundled dispatches are fictional. The citation check compares links against the active source list, including a saved snapshot when you [supply custom sources](custom-sources.md). Generated summaries still need factual review if used with real sources.

## Artifacts

- `report.json` contains counts read from the steps workers actually performed.
- `*.log` preserves model attempts, stops, reused entries, and final validation.
- `digest.json` is the machine-readable output accepted by the verifier. `digest.md` is the readable version.
- `progress.sqlite` holds the committed entries of an individual run.
