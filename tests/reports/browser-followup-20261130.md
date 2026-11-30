# Bug.md follow-up — 2026-11-30

Shale0.1.117/code117 source acceptance; delivery is recorded separately below. Changes preserve existing profiles, guest isolation and independent userscript metadata updates. No userscript source is bundled in Markdown or application assets.

## Confirmed repairs

| Feedback | Cause and resulting behavior | Evidence |
| --- | --- | --- |
| Guest Cmd+Shift+Z/X | Reserved native editing signatures always excluded Z, native redo ran before forwarding, and mounted guests did not subscribe to asynchronous hotkey configuration changes. Explicit workspace overrides now win; defaults/editor-only commands retain native editing. | New command regression fails before fix; 13 command +4 hotkey unit cases pass. Signed package changes fixture hotkeys on disk, waits for natural refresh, sends actual guest Z/X, verifies sidebar toggle/restore and binding removal without reload. |
| Missing guest context menu | No guest context-menu handler existed. A native menu now acts on that guest's selection, input history, image or link. | Real right mouse events produce Menu instances. Invoking their enabled native actions reads exact OS text/link/image clipboard and verifies input paste/undo/redo. Popup is suppressed only in the isolated background test; visible popup geometry is not accepted here. Accelerators are explicitly empty. |
| Top + misalignment | Tabs alone had5px top padding; + was centered in the full row. | Before-fix vertical center delta2.5px; shared top inset fixes it. Widths1480/800/480, Chinese/Latin long names, grouped/split tabs and scrolling strip covered by14 passing browser cases, including2 typing baseline cases. Horizontal-gap probes passed the old version; do not invent a horizontal root cause. |

Web and desktop typechecks pass. Production renderer/server and fixed-certificate Mac dir package built successfully. `tests/desktop-webviewer.mjs` complete background regression also covers launcher, side tabs, note drop, guest isolation/navigation, userscript import/update/permission review, workspace restart and clean quit. OS clipboard formats are restored in success/failure cleanup. Physical native focus/fullscreen are excluded in this background run.

## Open reports, not repaired claims

- Typing scroll drift: two browser tests for ordinary/Vim editing pass. `tests/desktop-typing-scroll.mjs` also passes in a signed package at wide/narrow widths with actual Vim Insert,23px text, long math/callout fixture and a temporary copy of the user's current chemistry note. The private copy is deleted at the end and no note text is committed. These checks have not reproduced the intermittent failure. No speculative scroll lock or suppression was added.
- ChatGPT diagram mismatch: screenshot pair shows Chrome rendering an orbital card and Shale reporting the selected option unavailable. The note prose describes the reverse; preserve the original feedback. Actual Chrome DOM exposes `img[data-d-component="svg"]` with a genuine SVG data URI. No causal guest console error or reproducible runtime failure has been established; Chromium version, permissions and userscripts are not declared guilty and were not broadly changed. Native daily-app UI access could not reliably reach the original guest during this run; no live CDP/profile workaround was used.

## Independent diagram-source copy

User clarified that source need not be JS. Independent `AlexbeatsZ/tampermonkey-scripts` Copy Fix3.4.13-local implements “复制 SVG 源码” for the observed URI and component native SVG. It reads the current option, supports UTF-8/Base64, discovers streamed nodes, preserves existing controls and excludes formulas/editors/code/raster/canvas. Output is the current SVG, not the outer component's interactions. Name/namespace/matches/grants/update URLs stay unchanged.

23 copy unit cases and4 existing sync cases pass upstream. `tests/userscript-diagrams.mjs --chrome <Chrome> <external-script>` and `--desktop <signed-Shale> <external-script>` pass real pointer/clipboard actions, current-option changes, forced/default permission denial fallback, stale selection restoration, streaming and valid SVG parsing. The external source is supplied explicitly; the host Markdown DOM contains no source button. Initial acceptance defects (namespace duplication, missing clipboard wait and offscreen synthetic click) were corrected before passing; none was hidden with a skip.

Upstream runtime commit2bd173f; public release `chatgpt-copy-fix-v3.4.13-local` ID463559263, asset40346bytes uploaded and published, original Raw metadata returns3.4.13-local. Actual daily Shale/Tampermonkey installation remains a separate pending step. Local fixtures are not claimed as a logged-in ChatGPT acceptance.

## Notes and delivery

Bug.md annotations were submitted as16 insertion-only MCP candidate hunks, proposal `fb69691e-319a-4775-af8b-35a0cc65acc2`; existing note policy requires local review. Until the user accepts, the saved note has not been marked. Original feedback and screenshots remain intact.

117 release/device delivery pending. Daily116, CopyFix3.4.12-local and Renderer0.3.4 remain the last verified installations; do not infer installation from build or upstream publication. OMEN real sync recovery remains paused.
