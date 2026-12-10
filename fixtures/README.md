# Offline dispatches

[`dispatches.json`](dispatches.json) contains six original fictional AI stories. Each entry has a stable `id`, a `title`, an example `url`, a `body` to summarize, and a fixed `demoSummary` used offline.

The second source, `source-evals`, is where the controlled faults occur. Putting the fault after one successful source lets the traces show what was already committed. The crash lab instead interrupts after three completed sources.

After editing the fixture, use a fresh output directory so the checkpoint fingerprint reflects the new input.
