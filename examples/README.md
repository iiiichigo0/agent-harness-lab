# Example evidence

These reports, traces, and digest files were captured from `node lab.mjs lab all` with the offline backend.

| Lab | Raw report | First worker | Second worker |
| --- | --- | --- | --- |
| Crash and resume | [Report](report.json) | In-memory [interruption](baseline-interrupted.log) and [restart](baseline-restart.log) | Checkpoint [interruption](checkpoint-interrupted.log) and [restart](checkpoint-restart.log) |
| Rate limit | [Report](rate-limit/report.json) | [Strict log](rate-limit/strict.log) | [Recovered log](rate-limit/recover.log) |
| Output repair | [Report](output-repair/report.json) | [Strict log](output-repair/strict.log) | [Recovered log](output-repair/recover.log) |
| Duplicate draft | [Report](duplicate-draft/report.json) | Unkeyed [interruption](duplicate-draft/unkeyed-interrupted.log) and [restart](duplicate-draft/unkeyed-restart.log) | Idempotent [interruption](duplicate-draft/idempotent-interrupted.log) and [restart](duplicate-draft/idempotent-restart.log) |
| False success | [Report](artifact-proof/report.json) | Trust [missing file](artifact-proof/missing-trust.log) and [stale file](artifact-proof/stale-trust.log) | Verify [missing file](artifact-proof/missing-verify.log) and [stale file](artifact-proof/stale-verify.log) |

The digest runs publish the same [Markdown](digest.md) and [JSON](digest.json). The draft run saves a real [sample draft](duplicate-draft/draft.md) from the replay. The false-success lab saves the [stale brief](artifact-proof/stale-brief.md) and the [verified brief](artifact-proof/verified-brief.md). To compare the checked-in evidence to a fresh run, run `node scripts/verify-evidence.mjs` from the repository root.

The [custom-source example](custom-sources.json) also has a [measured report](custom-input-report.json). Run it with `node lab.mjs demo --input examples/custom-sources.json`.
