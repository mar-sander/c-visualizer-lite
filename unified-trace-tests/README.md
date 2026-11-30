# L-TRACE3 reproductions

Run the commands from this checkout. The test outputs go to a directory outside the source tree. See the delivery-level `README.md` for recreating all reference trees from verified patches.

```sh
node unified-trace-tests/boundaries.cjs "$EVIDENCE/boundaries"
node unified-trace-tests/rejection.cjs "$EVIDENCE/rejection"
node unified-trace-tests/generated.cjs "$TRACE2" "$EVIDENCE/generated"
node unified-trace-tests/native.cjs "$EVIDENCE/native"
node --expose-gc unified-trace-tests/durability.cjs "$EVIDENCE/durability"
node --expose-gc --max-old-space-size=448 unified-trace-tests/performance.cjs "$TRACE2" "$EVIDENCE/performance"
node unified-trace-tests/examples.cjs "$EVIDENCE/examples"
```

The native runner invokes GCC in a resource-bounded subprocess. It only builds checked-in fixture generator output. Its selected programs are a subset of the fixed-seed generated comparison. `oracle.cjs` compares independent state snapshots and selection; the legacy project comparison covers all original table fields.

For Chromium runs, set `TRACE_PLAYWRIGHT` to the installed Playwright module and `TRACE_CHROME` to the browser executable. A committed, clean checkout is needed only for the preview builder.

```sh
node trace-tests/build-preview.cjs "$PREVIEW"
node unified-trace-tests/browser.cjs "$TRACE2" "$EVIDENCE/browser" "$PREVIEW" "$CANDIDATE_HEAD"
node unified-trace-tests/browser-performance.cjs "$TRACE2" "$EVIDENCE/browser-performance"
```

For the official runner, set `PLAYWRIGHT_MODULE` to the absolute path of `function-trace-tests/playwright-shim.cjs`. Set the containing directory's sibling dependency `pngjs` to the installed module if required (the existing tests resolve pngjs relative to the shim). Alternatively use the ENV helper in the delivered `reproduce/` directory. For the two candidate runs set `TRACE_ENABLE` and `TRACE_FUNCTION_ENABLE` to 0/0 and 1/1 respectively. The reference run uses 0/0. Compare per-entry counts and failed rows using the delivered comparison helper. The five known failures make the unmodified official runner exit nonzero.
