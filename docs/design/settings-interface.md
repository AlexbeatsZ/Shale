# Settings interface

## 随笔记库同步的外观（PRD 1.238）

同一笔记库的主题、配色、字号、行宽、默认视图、编辑偏好、白板工具和停靠位置由 `.shale/ui.jsonc` 共享。没有共享值的字段回退到本机设置。第一次修改共享项时以本机有效值补全，之后只覆盖提交的字段。调试选项与系统输入源 ID 始终留在本机，标签、分屏和窗口布局仍属设备工作区。

写入走设置队列、配置校验和版本检查，避免覆盖同步到达的文件。文件变动后重新读取，丢弃旧请求和失效会话的响应。默认视图影响随后打开的页面。首次指定某台设备为基准时，先在该端建立共享配置，再让其他端接收。

## Current settings contract (2026-12-10, PRD1.121)

Use this section and [Material 3 Expressive](material-expressive.md) for current
navigation, layout and styling. Reusing this module in another project requires
a fresh review of its host, density and storage ownership.

Navigation groups follow user tasks: 常规 (Appearance, Interface, Editor,
Hotkeys), 文件与内容 (Files and Links, Search, Tags, Writing, Formatting),
自动化与扩展 (Automation, Menus, Userscripts, Plugins, MCP), 同步与备份
(File Sync, Git), and 系统 (Debug, About). Plugin-owned tabs use the same icon,
summary and chevron rows in a separate 插件选项 group before 系统. About stays
last. The first page is Appearance; the last page remains selected for this
renderer session. Phones first show the category list and open one full-screen
detail page, with a directional shared-axis transition; Back returns to the list
before closing Settings. Desktop keeps its compact two-column dialog.

Search indexes individual row names, descriptions and keywords, plus formatter
rules and MathJax packages. Results identify the page and row; choosing a result
opens that page and locates the row once its data has rendered. Search never
mounts every page to discover controls. The static catalog's source-drift tests
check literal row names and descriptions. Dynamic plugin-owned contents remain
owned by the plugin; its tab name is searchable.

Ordinary preferences apply on change. Choices and switches save immediately;
text, password and number fields wait 600ms after typing. Page navigation or
closing Settings flushes valid pending edits, including a password field that
never blurred. The existing native close/reload barrier also flushes all page
queues before acknowledging a close; failure cancels closing. Existing Android
background/pagehide events trigger the same flush. Before-unload treats pending
settings as unsaved. Invalid or failed drafts expose an explicit discard action
to restore the saved values and allow closing without a trapped settings page. Switching the Vault remains explicit because it saves the current
workspace and reloads into another Vault. Actions such as Git sync and native
sync flush preferences first and stop if validation or persistence failed.

`SettingsAutosave` serializes each page's writes and associates responses with
field edit generations. An old response cannot erase a newer draft/error.
Invalid values are never sent. Failed valid patches stay available for retry,
and page drafts/errors survive navigation in memory until they are saved. No
second preference store, localStorage copy or secret persistence is added.
Retry uses the retained patch; it does not reconstruct values from an older
server response. A page that has closed reports a persistence error through the
existing notification owner. Successful saves are silent; failures use the
shared inline supporting text and a retry action. File sync fetches its current
authoritative preferences before merging a partial draft because its endpoint
accepts a complete preferences object.

Settings titles, entries and explanation text use the application's shared type
roles. Desktop rows and controls keep a compact density. Busy states use the
shared geometric indicator. Closing surfaces become inert while the exit
animation finishes.

Base appearance supports light, dark and live follow-system modes. Custom color
controls (picker, presets and image extraction) appear only for a custom source;
system refresh and fallback color appear only for a system source. The preview
contains only descriptive sample content. Phone category pages contain no
welcome slogan.

Git status does not equate a missing repository or failed status request with
an off preference. Desktop distinguishes disabled Git, an uninitialized
repository, a missing runtime, and status-read errors. Android's production
runtime has no Git executable: its status entry remains available and explicitly
says the device does not support Git; tapping it opens Git settings. Native file
sync remains a separate status entry. No preference is enabled implicitly and
this UI correction does not provide an Android Git runtime. The current Android
limitation is documented in `android-runtime.md`; device acceptance still
requires a connected device.

## File destinations and inline title (2026-11-01)

Files and Links exposes one Default Location group. New files choose Vault root,
the current file's folder, or a specified Vault-relative folder. Attachments also
offer a subfolder of the current file's folder. Existing defaults remain root for
new files and `attachments` for uploads; the existing `vault.attachmentDir` stays
authoritative. Settings saves all placement fields together through the existing
settings API. The shared `contracts/filePlacement` schema rejects invalid or
escaping folder paths before persistence. Empty folders denote the Vault root.

The pure directory rule is shared by settings validation and server upload
selection. Native note/Canvas creation, file-search creation and unresolved bare
links use the browser placement entry. Explicit folder actions and paths keep
their destination. Missing folders are created by the existing Vault writer only
when a file is actually written. There is no bulk move of existing files. Uploads
send the receiving note's path; the server selects the destination when `dir` is
absent and retains explicit upload destinations and case-insensitive folder reuse.
Workspace image insertion reads the receiving DocumentSession after each upload,
so multiple images and changes made during upload do not replace previous edits.

The existing inlineTitle owns the filename title DOM. In native Markdown pages it
becomes a single-line plaintext textbox in live, reading and source modes, even
when the first H1 matches the filename. Enter or blur submits; Escape restores.
Editor supplies only a filename-validation/rename callback into RenderContext;
the callback calls store.renamePath and preserves the existing extension/folder.
DocumentRegistry remains responsible for save, relocation, undo and workspace
path mapping. Rejected names/collisions restore the authoritative title and use
the existing notification UI. Locked documents and embedded fragments have no
rename capability. No title text enters the Markdown body or source history.

## macOS modal close control (2026-10-30)

The settings surface is an in-app modal, not another BrowserWindow. On macOS its
close action uses a 12px red traffic-light circle on the left. Hover/focus reveals
the close mark. It keeps the same Escape/backdrop/close action and modal dragging;
there are no inactive pretend minimize or zoom controls. The main window retains
its existing native macOS traffic lights. Windows and other platforms retain their
existing close button.

## Shale visual reference (2026-10-23)

The supplied Shale references show a compact title strip, searchable left
navigation grouped into options and native features, and ordinary rows with names
and descriptions at left and controls at right. Search and Hotkeys are separate
pages. About identifies AlexbeatsZ/shale, AlexbeatsZ and the upstream fork.
Account, API-key, public-sharing and plugin-install pages and their internal
implementations are removed. Installed plugins retain the existing enable API;
plugin-owned settings tabs retain their display/hide/container lifecycle.

SettingRow and SettingGroup own visual structure only; pages keep their existing
state and saving services. Settings uses the existing theme tokens, UI typography,
small catalog icons, quiet groups and dividers. The original CSS is updated in
place. Formatter categories contain flat setting rows, including normal suboption
rows; no nested rule details/cards or embedded JSON/code editors remain.

The backdrop centers Settings on every open. The title strip drags the existing
modal with pointer capture and viewport bounds; no other modal drag mechanism was
present. Closing drops its DOM/position; reopening centers it. Small windows use the full-screen category/detail layout described above and
disable title dragging.
No editor selection/input subscriptions are added.

### Shared buttons before Material (2026-10-28)

This section records the prior stylesheet and dimensions. The durable behavior
is shared action styling, clear disabled and focus states, and preservation of
the native file picker's filename and keyboard behavior.

The existing shale.css button block owns ordinary native settings controls,
the plugin ButtonComponent adapter (.btn) and the native file picker's
::file-selector-button. They share UI typography, 28px minimum height, padding,
border and radius; file inputs retain the real browser picker, filename, keyboard
access and disabled semantics. File selection is not replaced by a hidden input
and a second JavaScript-triggered button. Submit/reset/button inputs in settings
use this same block, not the text-input presentation.

.btn keeps the primary action, .secondary keeps neutral actions and .danger keeps
warning actions. Hover applies only to enabled controls, including file pickers
and fieldset-disabled controls; focus-visible uses the shared accent outline.
Tag and prompt dialogs and formula retry actions reuse these classes rather than
leaving ordinary buttons to the platform appearance.

### Shared chrome before Material (2026-11-01)

These selectors and widths describe the original implementation. See the
current settings contract for navigation, layout and styling.

Status colors come from theme tokens: --text-error / --text-success /
--text-warning are defined per theme from --color-red/green/orange; components
do not carry their own hex fallbacks. Settings fields keep one look: inside
.settings-content a .text-input follows the settings field style, direct row
text/select controls are 260px and number fields 90px, so pages do not set inline
widths. Sidebar loading/empty/error text uses .panel-empty (never the clickable
.panel-item); errors add role="alert". Small sidebar icon actions use .nav-action,
which also owns disabled, pressed and focus-visible states. Modal dialogs declare
role="dialog" with aria-modal and a label, and close on Escape through
lib/useDialogEscape.ts unless an inner control already handled the key.
Every icon name used by native UI must exist in lib/icons.ts; an unknown name
silently falls back to the file glyph.

Toolbar/icon actions keep the existing .tool-btn family, including plugin search
clear and ItemView actions. Ordinary settings rules exclude that family. Ribbon,
tab, navigation, menu, table-handle, source-control and content-tree buttons keep
their contextual styles; there is no global reset of every button.

## Configuration ownership

### Document typography (2026-10-25)

Appearance exposes document font size (integer12–36px, default18) and readable
column width (integer320–2000px, default700). Width includes the existing32px
padding on each side; the default net text area is636px. Narrow panes still
shrink to their available width. Defaults preserve existing layout rather than
silently widening every Vault. Restore defaults changes only these two fields.

The existing server settings `ui` object owns persistence. The shared pure
`contracts/uiSettings` schema supplies defaults/ranges to storage, route validation
and the Appearance controls. Invalid partial updates fail before persistence.
Successful UI saves notify the mounted App through the existing API facade;
App projects values into `--font-text-size` and `--file-line-width` on the body.
There is no extra storage/index, editor recreation or page reload. Failed saves
leave the last applied appearance and expose a retryable error.

UI-only writes are ordered to prevent old responses restoring obsolete sizes.
Vault switches retain their separate maintenance behavior and must not be
queued behind ordinary UI writes in a way that deadlocks pending-mutation drain.
Existing document sessions, undo and selection remain untouched. Main title,
content and both view modes consume the same typography; UI control font sizes
remain separate. Existing CodeMirror geometry updates and MathJax measurement
own formula invalidation; no additional resize observer or renderer is introduced.

User CSS remains possible, but an explicitly scoped custom override can still
supersede inherited document variables. These preferences do not promise exact
visual parity with every Shale theme or change monospace font glyph metrics.

Settings exposes ordinary toggles, file paths, external open, copy-path and reload.
ConfigurationFile is the shared visual row, consuming desktop.openVaultPath. It
owns no configuration store or editor. Browser clients can copy paths; desktop
opens existing paths through the single main-process API. Missing files report
an error. Explicit create actions use the existing feature save services and
exclusive-create/revision semantics; opening never creates or replaces a file.

- WritingSettings calls updateWriting/refreshWriting. Advanced LaTeX, snippets,
  custom regexes and formatter arrays live in .shale/writing.jsonc.
  Formula/snippet and formatter pages use the shared autosave queues and show
  drafts over the current saved settings. Formatter edits are scoped to the
  edited option inside each rule. The same updateWriting service serializes,
  validates, compiles and persists those changes. Autosave owns field save errors
  and draft recovery. The writing service still reports configuration-read and
  direct-write errors. Create actions require a successful flush. Explicit
  reload can refresh the saved configuration while a failed draft awaits retry.
  Formatter help supplied by the bundled Linter locale preserves line breaks,
  emphasis, inline code and HTTPS references in detail rows. Search displays
  the same wording as text so each result remains a single navigation button.
  Missing native configuration uses native defaults, without reading old app or
  plugin settings. Snippets default to .shale/snippets; an absent
  directory is empty and is not created on read. Existing explicit source paths
  and inline definitions in writing.jsonc remain authoritative.
- MathSettings keeps package toggles through updateWriting. Macros, preamble and
  package options are edited externally in math.jsonc or its preamble file; the
  MathJax candidate validation and queue/cache remain unchanged.
- AutomationSettings lists command enable toggles and template folder/counts,
  opens automation.jsonc, and uses the same automation.save/reload/import APIs.
  Settings no longer holds JS or JSON drafts, add/remove/edit command code, or
  a second template-rule editor.
- ConfiguredMenuSettings lists root/include paths and reload diagnostics through
  the existing MenuConfigurationController. Source drafts, inline example editing,
  save/discard and settings-local export UI are removed. Existing export commands
  and the menu engine remain available.
- UserscriptSettings removes source/GM/import/pending-code editors. The desktop
  store remains authoritative. External source copies are for review; edited
  scripts re-enter existing file-import/prepare/approval. It displays the real
  store path and uses the existing management boundary for open and settings.

No new watcher, parser, settings registry or note-content path is introduced.

## Shortcuts

HotkeySettings is owned by the existing palette/command implementation. Settings
only selects its independent page; SearchSettingsPanel retains search preferences
and history selection keys and no longer reads or edits command bindings.

## Original review boundary (2026-10-23, historical)

That review used source/Git diff inspection only. No tests, typechecks, builds, probes, app/server/
browser launches, acceptance or new tests/package. Runtime appearance, dragging,
accessibility, saving/hot reload and desktop external open remain unverified.

## Native categories and CSS snippets

The older Options/native-features navigation has been replaced by the task
groups listed in the current contract above. Interface uses the existing sidebar/auto-reveal
store actions; Editor uses the existing workspace view mode. Search remains its
own native feature page. No placeholder page or parallel preference store exists.

Appearance includes the actual Vault CSS list, filter, toggles, external folder
open and refresh. It uses the one original enabledCssSnippets list in
.shale/appearance.json, the existing Vault IO revision protection and the
Plugins/runtime stylesheet lifetime. See css-snippets.md. Settings has no embedded
CSS editor, and does not rewrite snippet source files.

The 2026-10-23 follow-up removes standalone engineering/migration explanations
outside setting cards, including Plus migration flags and CSS storage details.
Names, short actionable row descriptions, file-open controls and real errors or
operation results remain. No replacement tooltip/help UI is added.

The 2026-10-24 debug page reuses SettingGroup/SettingRow and the existing UI settings
service. It exposes recording/source inclusion, explicit capture, local export and
clear-after-stop controls. The shared recorder also serves three existing-registry
commands; Settings owns no log buffer, input handler or alternate diagnostic state.
See editor-debugging.md for lifecycle, retention and evidence boundaries.
