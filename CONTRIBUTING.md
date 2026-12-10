# Contribute a lab

A lab starts with one concrete failure and ends with an artifact a reader can check. Keep the baseline and changed run on the same fixture and backend.

1. Choose one outcome to observe, such as duplicated work, an invalid answer reaching an artifact, or a stopped run.
2. Add a deterministic fixture or inject a single explicit failure into the offline worker. Record the event in the trace.
3. Compare the two runs and keep the smallest report and traces that demonstrate the result. Put the trace and expected outcome in a walkthrough under [`labs/`](labs/).
4. Add a test for the failure path and run the whole suite.

```sh
node --test
node scripts/verify-evidence.mjs
```

See [the report and artifact boundaries](docs/architecture.md#artifacts) and the [fixture descriptions](fixtures/README.md).

## Rebuild the replay

Edit [the viewer template](replay/viewer.html) for layout or interaction changes. Run `node scripts/build-replay.mjs` to bundle the checked-in evidence into the standalone [player](replay/index.html).

## Refresh the figures

The header and crash diagram use the fixture counts and sample trace. Rebuild them on Windows with `pwsh -File scripts/render-assets.ps1` after updating the example artifacts.
