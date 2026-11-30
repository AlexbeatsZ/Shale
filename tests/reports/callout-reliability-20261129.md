# Callout reliability — 2026-11-29

Scope: PRD 1.84, Mac renderer, isolated RenderHarness/DocumentSession. No real
Vault writes, application deployment or new semantic-type migration.

## Findings and changes

- Actual STEM Theme.css gives proof/think/tactic independent color/icon rules.
  Actual notes include many proof Callouts titled “推导:…”. The actual note rules
  previously used subcategories for definition/premise/conclusion and proof for
  both proofs and derivations. New standalone types, language and migration need
  user answers through coordination; no invented theorem/lemma list or note rewrite.
  Existing custom titles removed the entire default type label. The token widget
  now always shows `.cm-callout-type[data-callout-type]`; custom title stays native.
- A manually toggled fold was stored only as its title start. Deleting a block
  mapped that start onto the next block. Removing a marker also kept a dormant
  toggle that reappeared when the marker was retyped. Both were reproduced with
  selection + real Backspace, with expected expanded/actual folded assertions
  failing before the fix. Overrides now use MapMode.TrackAfter and retain only
  surviving Callout starts from the existing block model.
- Native quote-prefix coordinates, sourceBlockReplacement and caret expansion
  on quote merging remain. No forced refresh or key interception.

## Validation

- `npm --workspace web run typecheck`: passed.
- Relevant existing suites plus initial four new cases: **38 passed** across
  callout-reliability, callout-styles, quote-origin, source-syntax and render.
- Final callout-reliability suite: **6 passed**, including the earlier four plus
  surviving folds across preceding/title edits, folding with an interior caret,
  and Backspace merging default-folded quotes. This gives **40 unique cases**.
- New cases assert exact source after deletion/Undo/Redo, actual visible body and
  rendered multiline MathJax, keyboard document-end exit from marker source, saved
  writer bytes and reopening that saved source in a fresh DocumentSession. Tests
  use actual keyboard input for destructive actions; harness selection sets a
  deterministic initial selection. Existing geometry tests still pass for title
  icon centering, nested rules and transparent source-prefix origins.
- Two pre-fix failures: `callouts/baseline-arm64` under the task temp directory.
  Final runs: `callouts/verified` (38 cases), `callouts/final` (6 cases).
  First universal-Chrome attempt timed out before harness initialization and is
  excluded from application results. arm64 wrapper restored normal startup.

Commands used `RENDER_TEST_BROWSER=/tmp/.agents/shale-editor-20261129/callouts/chrome-arm64.sh`,
`RENDER_TEST_SKIP_CORE_BUILD=1`, an isolated `RENDER_TEST_OUTPUT_DIR`, and
`npx playwright test --project=render <the above spec paths>`. Core parser was
unchanged; no build ran during browser testing.

## Sources, interface and remaining acceptance

The upstream [CodeMirror decoration example](https://codemirror.net/examples/decoration/)
and [reference manual](https://codemirror.net/docs/ref/) distinguish hidden
decoration ranges from atomic editing behavior. Installed CodeMirror state
MapMode.TrackAfter and native language fold-state implementation were inspected.
No third-party code copied or new dependency added. Native text coordinate
contracts in callout-lists/source-reveal/reference-editor-layout were reviewed
before changes; other projects must review these designs before reusing this code.

The numbering direction should render a separate number beside `.cm-callout-type`
using the existing BlockContainer and content-reference identity. Do not insert
the visible type or number into the real title. New types/migration remain pending.
The formula `>` issue belongs to the formula direction. This batch confirms normal
marker-source restoration; it does not establish the cause of every historical
“stuck source” operation without an event trace. Formal Electron package, Windows,
Android, physical IME and cross-direction controls/number collision acceptance
remain with the coordinating thread. No individual release or device install.

## Continued feedback: empty final title source recovery

After desktop 0.1.115 delivery, a concrete remaining source-exit failure was reproduced:
select and Backspace the final title in `> [!tip] Title`, then Escape. The caret is at
`titleFrom`, so implicit marker reveal stays active. The old sourceControls only closes
explicit `sourceRegion`; the new test failed with `.cm-callout-source` still present.

The existing exit handler now reads the Callout marker from blockModel and sends the
existing renderSourceRegion effect for implicit reveal. Escape and an actual focus change
restore the label without changing source or selection. Ordinary source mode and IME
composition are excluded; later text/selection edits clear temporary forced rendering.

40 related browser cases passed across callout reliability/styles, source syntax,
math transitions and native Vim. The three added recovery cases cover deletion,
root/nested final headers, Escape, leaving the editor, editing again, native two-step
Undo, whole-block deletion/Undo, composition and explicit source-mode boundaries.
A separate native Vim case confirms Escape still leaves Insert mode.

Before-fix trace: Mac `/tmp/.agents/shale-editor-20261129/callouts/final-title-before/`.
Final browser evidence: `callouts/source-recovery-final/` under that same task directory.
The packaged editor acceptance script now includes real title deletion, Escape and
exact disk source verification; its final delivery result will be recorded below.

Packaged acceptance: Mac fixed-certificate 0.1.116 and Windows Session1 0.1.116 both
passed tests/desktop-editor-reliability.mjs, including final-title Backspace -> Escape
-> save with exact source bytes. Web typecheck and production builds passed.
Mac/OMEN/ROG/K70/tablet have been updated; mobile source migration and installation
are recorded separately from locked-device health and physical editing acceptance.
