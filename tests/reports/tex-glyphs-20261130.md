# TeX contour integrals and diagonal dots — 2026-11-30

Shale 0.1.119, PRD 1.90.

## Source and behavior

TeX Live's `esint.sty` assigns the double contour integral to a dedicated
font slot. The `unicode-math-table.tex` implementation uses U+222F and U+2230
for the integrals and U+22F0 and U+22F1 for the diagonal dots. Shale keeps
the existing MathJax parser and imports the official SVG outlines, dimensions
and italic corrections from the pinned MathJax-Newcm font tables. The
regular TeX family remains the main family. Each integral has a text variant
and a display variant. The two diagonal glyphs share matched metrics.

The STEM Vault's `.shale/math.jsonc` is the per-Vault profile for optional
packages, options, inline preamble, and a Vault-relative preamble file.
On Mac and OMEN the exact-match migration removed three inherited
approximations of `\oiint`, `\oiiint`, and `\iddots`. The migration saved
the original configuration, preserved its other options and macros, and
left existing Markdown formulas intact.

## Verification

| Check | Result |
| --- | --- |
| Unit suite and production build | 837 tests pass, TypeScript and Vite build pass |
| Browser fixture | 37 cases pass after correcting the new fixture's display-source selector. Native paths in live preview, reading, and print. Matrix and script styles, separate inline/display paths, explicit limits above/below and side limits checked. |
| Mac and Windows packaged runtime | Real production renderer opens a note with old and personal macros. Editing the isolated profile refreshes to native glyphs via the normal watcher, preserves the personal macro, and leaves the note bytes intact. |
| Mac WebViewer | Full background regression passes with a fixture wait for pending script settings before the first file import. The unmodified 0.1.119 fixture timed out at that import. The 0.1.118 baseline passed. No WebViewer runtime change was made. |
| Mac install | Fixed certificate, bundle identifier and certificate-leaf requirement verified. Daily install is 0.1.119 and healthy. Vault and workspace identifiers match the state saved at normal shutdown. The writing endpoint returns the migrated profile. |
| Windows OMEN install | 0.1.119 installed in place. Config, workspace and stopped state retained. Only the three exact legacy math definitions were removed. Existing sync pause retained. |
| Windows ROG install | Updated in place from 0.1.118 to 0.1.119. Config, workspace and stopped state retained. |
| Android package | Signed, arm64-v8a, package `io.github.alexbeatsz.shale`, versionCode 119, nondebug. Contains production frontend and NewCM notices. No device ADB connection available, so no device install or mobile UI acceptance. |

Desktop `v0.1.119` is the latest stable release with seven assets. Android
`android-v0.1.119` is the signed arm64 prerelease. Both published tags resolve
to the source used for the builds, and GitHub reports all assets as uploaded
with their build sizes.

The Mac screenshot and local verification receipts are under
`/tmp/.agents/shale-tex-glyphs`. The OMEN rollback config and Windows install
receipts are under `%LOCALAPPDATA%\Temp\.agents`.
