# L-TRACE-QA2 audit-only tests

Run from this source tree. Use an evidence directory outside the source tree. `MAIN` and `TRACE3` are absolute paths to verified source trees. The delivery includes the reconstruction patches. These are audit assets. The application does not load them.

```sh
node trace-final-audit/generated.cjs "$EVIDENCE/generated"
node trace-final-audit/native.cjs "$EVIDENCE/native"
node trace-final-audit/integrity.cjs "$EVIDENCE/integrity"
node --expose-gc --max-old-space-size=128 trace-final-audit/durability.cjs "$EVIDENCE/durability"
node --expose-gc --max-old-space-size=256 trace-final-audit/performance.cjs "$MAIN" "$TRACE3" "$EVIDENCE/performance"
node trace-final-audit/examples.cjs "$EVIDENCE/examples"
```

With the existing Playwright module and Chromium binary, run the following after sourcing the delivery's `reproduce/browser_env.sh`. Set `TRACE_ENABLE=0 TRACE_FUNCTION_ENABLE=0` for both. The browser audit enables observation in selected cases through the existing test settings only.

```sh
node trace-final-audit/browser.cjs "$EVIDENCE/browser"
node trace-final-audit/mobile-load.cjs "$TRACE3" "$EVIDENCE/mobile-load"
```

The generated fixtures exclude duplicate C source and checked-in L-TRACE3 generated sources. C17 is a stratified subset of the new generated fixtures. The fixed-seed fixture model compares expected facts (typed values, loop conditions, writes, bindings, assignment and stdout) separately from range projection comparisons. Structural attacks are applied to copies of valid records and have their byte charge recomputed. The cut-point suite checks the same product result against an uncut execution and independently checks projected cells.

Render negatives and diagnostics use the separate delivery-level reproductions. Keep those controls outside this source tree.
