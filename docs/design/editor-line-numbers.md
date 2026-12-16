# Editor line numbers

PRD 1.129, 2026-12-15. Settings › 编辑器 › 文档视图 exposes `ui.lineNumbers`
with `off` (default), `absolute` and `relative`. Absolute numbering is the
source document's logical line number starting at 1. Relative numbering is
the signed offset from the primary selection head's logical line. Display
−2, −1, 0, +1, +2 from top to bottom. Right-align both styles next to the
body text, including centered pages and narrow panes. Keep all digits in
one column left of the heading labels and fold buttons. Keep the buttons
next to their heading or list text, with the same body edge on other lines. Reserve space for
the sign so moving the cursor does not reflow the document. Wrapped visual
rows do not add source lines. Relative numbers skip closed fold bodies and
source hidden by interactive tables and properties, just like counted Vim
line motions. Absolute numbers always use the original source lines. Each split computes from its own cursor.

Reuse CodeMirror's native `lineNumbers` and `gutter` APIs. The relative gutter
invalidates on primary-line changes, document and viewport updates, with a
width spacer sized for the whole document. No DOM overlay or second text model.
The existing UI settings contract/API persists the preference. settings-changed
updates a small subscription and reconfigures only one gutter Compartment,
leaving document/selection/Vim/history intact. No line numbers in reading,
locked documents or embedded fragments. Inline titles and footers stay full-width
rows outside the source gutter/content pair.
