# Example evidence

These reports, traces, and digest files were captured from `node lab.mjs lab all` with the offline backend.

| Lab | Raw report | First worker | Second worker |
| --- | --- | --- | --- |
| Crash and resume | [Report](report.json) | In-memory [interruption](baseline-interrupted.log) and [restart](baseline-restart.log) | Checkpoint [interruption](checkpoint-interrupted.log) and [restart](checkpoint-restart.log) |
| Rate limit | [Report](rate-limit/report.json) | [Strict log](rate-limit/strict.log) | [Recovered log](rate-limit/recover.log) |
| Output repair | [Report](output-repair/report.json) | [Strict log](output-repair/strict.log) | [Recovered log](output-repair/recover.log) |

All successful runs publish the same [digest in Markdown](digest.md) and [digest in JSON](digest.json). To compare the checked-in evidence to a fresh run, run `node scripts/verify-evidence.mjs` from the repository root.
