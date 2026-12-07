# Native unused image and HTML cleanup

## PRD1.114 confirmed extension (2026-12-04)

The owner explicitly extends the existing shortcut/action to HTML and HTM, with the same full-Vault recheck and recoverable Trash. No format/save/startup trigger is added. IMAGE_EXTENSIONS remains the image classification; CLEANUP_EXTENSIONS is images plus html/htm and is checked in discovery, selection validation and immediately before moving. All other file types retain their existing protection.

HTML remains a dependency source. HTML reachable from retained source documents protects linked HTML recursively. Orphan cycles and self-links do not make orphan HTML permanent. Literal resource dependencies are conservatively protected even by orphan HTML; an orphan HTML script alone does not block its own removal, while unreadable/invalid sources still block the operation. The historical image-only boundary below is superseded only for these two explicit extensions. Re-review docs/design before reusing another project's implementation.

## User-facing behavior and scope

The original user request and referenced Shale Plus 1.3.1 module `src/unused-images/{core,module}.ts` both concern **unused images only**. An earlier native implementation incorrectly broadened the candidate allowlist to PDF/Office documents, video, fonts and archives and introduced an exclusion/configuration modal without the user's request. Those extensions and the modal were removed.

The existing native command ID `attachments:cleanup` (including existing shortcut bindings and migrated plugin command aliases) triggers the operation immediately. There is no selection dialog, separate confirmation or folder/extension filter. The application reports progress and final count in its existing toast system, and the built-in Trash can restore moved images. It does not run on startup or automatically in the background.

Implementation: `server/src/services/attachment-cleanup/{types,references,pluginReaders,service}.ts`, `server/src/routes/attachments.ts`, `web/src/lib/attachments/{types,commands}.ts`. The former `AttachmentCleanupDialog` is removed.

## Syntax and execution-state correction (2026-12-07)

The reported electrochemical-kinetics note embeds a portable player as a JavaScript
string inside `js-widget`. Whole-file regular expressions confused its `image(t)`
method, `<script>` strings and `onmessage=` assignments with live HTML/CSS. Use
the shared Markdown block/HTML ranges, parse5 HTML parsing, postcss-value-parser
CSS tokens and Babel JavaScript syntax. Never execute scripts during discovery.
TeX comparisons such as `t_r<t` must not be fed to an HTML parser as markup.

The opaque chart sandbox has no Vault/network resource access; its host
`renderMarkdown` bridge can generate attachment references. Collect direct literal
Markdown arguments, substitution-free templates and immutable, non-escaping
literal label tables consumed by `for (const label of labels)`. Resolve only this
bounded syntax: changed/escaping tables, dynamic values, aliases of the bridge,
lexical `eval`/outer `arguments` and parse failures still block. The supported
label-table form excludes property mutation, destructuring writes, methods,
getters, computed properties and out-of-scope loop variables. All collected
Markdown goes through the same reference collector and resolver.

For HTML files, an effective restrictive offline CSP preceding scripts/base can
prove scripts cannot load local resources. Interpret parsed meta attributes and
CSP directives, not a particular exporter ID or exact attribute spelling/order.
Absent/weaker policies and scripts preceding the policy retain dynamic-reference
protection. Literal HTML/CSS resources remain protected even when an offline
policy would refuse loading them. Parse nested `srcdoc`, SVG paint attributes,
CSS escapes, `url()`, `@import` and static `image-set()` candidates. Unknown CSS
resource expressions and incomplete resource markup still block cleanup.

Maintenance acknowledgments wait at most 750 ms for existing requests to finish,
then inspect the current documents/writes again. A timeout, dirty/conflicting
document or unknown client remains a blocker. Claim the command's concurrency
guard before waiting for autosave, so repeated shortcuts cannot race the scan.
This does not exclude real writes from the existing mutation counter.

Before execution is requested, all failures say **未清理**. The service certifies
`CLEANUP_NOT_STARTED` only when an execute rejection occurred before any trash
attempt. An execute transport failure without that certification retains the
unknown-outcome/inspect-Trash guidance. Once a result arrives, a tree-refresh
failure preserves its moved count and partial status. Re-review this design and
the native-JavaScript sandbox design before reusing another project's code.

## Safety and reference detection

Scanning the Vault is read-only. Every Markdown, Canvas, reference-supporting configuration and relevant plugin source is analyzed conservatively; ambiguous links protect all possible image targets. Unknown or dynamic references can block deletion rather than treating unresolved images as unused. The server enforces the image extension allowlist when assembling candidates, before accepting execution paths, and again before moving each image. A successful preview is not enough: execution acquires the existing Vault maintenance lease and repeats reference and file-state checks. Any source edit, open dirty document, failed parser or unexpected filesystem change aborts.

The command submits the current scanner's complete image candidate set for execution. Even when the Vault is configured for permanent deletion, the operation uses the existing Vault Trash only. The user is not asked for per-run approval because the explicit shortcut action is the authorization.

**External-reference limitation:** files moved outside the Vault stop contributing links. In particular, OCR Markdown files temporarily moved to the desktop during review no longer protect their referenced images. Avoid running unused-image cleanup until those Markdown files have been reviewed/restored if their images must remain accessible.

## Legacy integration

The old `oz-clear-unused-images` command and Shale Plus `unusedImages` module map to the native command ID. The module's narrower scope is preserved; no alternate cleanup registry or modal is maintained. Earlier stored directory/extension exclusions were retired with settings migration.

## Candidate and reference coverage

Candidate leaf types are an explicit **image-only** allowlist: AVIF, BMP, GIF, JPEG/JPG, PNG, SVG, WEBP, ICO, TIF/TIFF and HEIC. SVG is both a candidate and a reference source. PDF, Office documents, audio/video, archives and fonts are never candidates. Markdown/Markdown aliases, Canvas, JSON/YAML/Base, HTML/CSS and plain text
are reference sources and protected documents/configuration. TeX/STY/CLS/Bib
files are also protected sources, with literal TeX media collection. Unknown
extensions are protected non-candidates with an explicit coverage notice; their
presence alone is not evidence that every attachment has a hidden dependency.
The catalog's existing ignored Git/dependency directories and configured trash
are outside cleanup. Symlinks and unindexed visible files block cleanup. Unknown
private hidden data is protected/reported rather than inferred to be an attachment.

There are no user-defined directory or extension exclusions. All reference sources are scanned, and there is no "ignore discovery errors" or "force delete" option.

| Reference source | Handling |
| --- | --- |
| Markdown wiki links/embeds | Shared source analysis plus conservative raw positive-evidence scan; aliases, heading fragments, escaped punctuation and percent encoding are normalized before the shared resolver. |
| Markdown ordinary links/images | Shared Lezer URL nodes include balanced/escaped destinations and reference definitions. Shared metadata and raw syntax evidence add conservative protection. |
| Relative ordinary URLs | Protect the union of shared normal resolution and explicit `./` source-relative resolution. Absolute Vault paths retain shared behavior. |
| Duplicate basenames | An ambiguous shared result protects every returned candidate; there is no first-result deletion decision. |
| Frontmatter/YAML | Shared `parseYamlSource`, bounded YAML alias expansion, recursively collect keys/string values and embedded link syntax; malformed/unknown-tag data blocks execution. No source is serialized or modified. |
| HTML | Parsed quoted/unquoted `src`, `href`, `poster`, object `data`, `xlink:href`, `data-src`, `data-href`, simple `srcset`, inline styles, SVG paint references and nested `srcdoc`; HTML entity decoding. Complex srcset/incomplete resource markup blocks execution. |
| CSS | Tokenized `url(...)`, quoted `@import`, hexadecimal/punctuation/continuation escapes and static `image-set()` targets. Strings/comments are not live resource functions. Unknown/dynamic resource expressions and malformed URLs block execution. |
| Canvas | Strict JSON root with nodes/edges arrays; standard text/file/link/group nodes. File nodes, text-node Markdown and nested strings participate. Unknown/malformed nodes block execution. |
| Core `.shale` config | Explicit on-demand read because the catalog omits hidden config. JSON/YAML/CSS/text strings contribute positive evidence. Unknown opaque config formats are protected/reported; parse/read failures in supported formats block execution. |
| Plugin resources | All plugin files are protected. Standard `main.js` and `manifest.json` are implementation assets, not candidates; `styles.css` contributes CSS references. Plugin presence alone does not forbid cleanup. |
| Plugin data | Protect every plugin file; collect explicit text/JSON evidence. Built-in schema readers cover ten current configurations. Unknown/opaque data is protected/reported without inventing dependencies on all candidates. Actual unbounded dynamic expressions still block execution. Optional host readers supplement supported formats. |
| Dynamic resource targets | A target with a fixed suffix protects all candidates of that extension. An unbounded target blocks execution. TeX image macros/search directories protect image/PDF extensions. |
| Scripts/dynamic queries | Local custom URL protocols, HTML scripts/base/events without a proven offline policy, unbounded host-Markdown generation, known Dataview/Dataviewjs/Templater fences, Base query files and unsupported expressions block execution. The native `query` fence does not: it only lists other notes' text, and any image it shows is referenced by those notes already. SVG/HTML use parsed attributes/CSS, so prefixed element names such as `<ns0:defs>` are not custom-protocol links. Hidden readable configuration sources (`.virtual-document.json`) are scanned as sources and are never candidates. |

False positives are intentional: a link appearing in examples, comments, code or
an unreferenced reference definition can protect an attachment. Broken ordinary
targets are reported; they do not turn an ambiguous target into an unused file.
Percent-decoding failures and denied local targets block execution. A reference
reader must not catch a parse/read error and return an empty set.

This coverage does not promise arbitrary opaque-format/plugin-code dependency
analysis. Unknown files remain protected; an internal scan records that their private dependencies were not parsed. Unknown-file presence alone does not create
a whole-Vault ban. An observed dynamic resource expression with no bounded target
scope does block cleanup until that expression is supported. There is no option to
ignore such a discovered error or bypass it.

Built-in readers cover the actual configuration shapes for `any-block`,
`fuzzy-chinese-pinyin`, `local-latex-renderer`, `obsidian-latex`,
`obsidian-latex-suite`, `obsidian-linter`, `obsidian-menu-manager`, `obsidian-plus`,
`templater-obsidian` and `webviewer-userscripts`. They validate the known top-level
shape, parse JSON strictly and collect literal configuration/generated-text
references. They do not evaluate replacement scripts. Webviewer script source is
isolated-guest code, not Vault Markdown; metadata and storage still contribute
literal evidence. The copied LaTeX Suite data is from 1.9.8, while the native
implementation migration targets 1.14.0; the supported data shape is explicit.

## Scan consistency and memory

The scan captures the Vault root, catalog object identity and host mutation epoch.
It checks current membership against existing catalog directories, scans hidden
configuration separately, and reads sources sequentially. This is a temporary
consistency snapshot of the existing catalog, not another persistent Vault index.
Each source is capped at 16 MiB; oversized/unreadable/non-lossless UTF-8 sources
block execution. Parsing keeps only the current source body. Preview tickets
retain paths, directory member names, stat stamps and concurrency tokens, never
a full Vault body mirror.

Candidate bytes are streamed to compute a binary concurrency revision together
with device/inode/size/mtime/ctime. This is needed because binary attachments have
no `textFile` revision. It is a change token, not an integrity audit. Source reads
reuse `readFileSnapshot` and its existing lossless UTF-8/revision handling. Stat
stamps before and after reads and a final directory/source check detect mutation
during discovery. Any state/root/catalog change makes the preview non-executable.

All work is explicit and sequential rather than an unbounded `Promise.all` over
the Vault. Large scans and repeated conservative pre-move stat checks can take
time; no performance measurement or background maintenance claim is made.

## Unsaved state, execution and failure semantics

Client safety must include all existing DocumentRegistry sessions, unsaved Canvas
buffers, conflicts and pending requests/writes, not just the active file. The shortcut checks local blockers before scanning, and the service revalidates workspace state and catalog revisions before execution. A server-side maintenance lease then drains in-flight
mutations, freezes connected clients and checks authoritative clean acknowledgments.
Unknown/unsafe clients block execution; an execute-body boolean cannot replace
this check. Root/index/config changes and external watcher events must feed the
host's epoch/lease guard.

1. An internal read-only scan returns a random session-bound token, expiring after ten minutes. The shortcut does not display a preview or ask for another confirmation.
2. Execution consumes the token once, validates the entire image candidate set against the server-retained set, acquires the host lease and rechecks root,
   catalog identity, epoch and all workspace blockers.
3. A fresh complete source scan repeats reference discovery. Every selected
   image must still be a candidate with the original stat/content revision.
   Failure before this point moves nothing.
4. Before each move, recheck workspace lease safety, root/catalog/trash config,
   directory membership and source stamps, then stream the candidate revision.
   Validate the destination through the existing realpath guard, then use only
   `vault.trash`, which already feeds the canonical update queue. A trash path
   cannot enter Git metadata or escape the Vault through a symlink.
5. Own trash events can advance the shared epoch. Do not compare the initial
   preview epoch after own moves. Remove only the known moved name from the
   expected parent member set, verify membership, and rebase the affected parent
   and root stat. A newly created nested trash ancestor chain is the only allowed
   new directory structure; any extra member still stops execution. External lease
   violations/root replacement still stop the job.
6. A move or later safety-check failure stops remaining work. Return moved
   source/trash paths, failure details and a stopped message. This is a partial
   operation with recoverable trash contents, not an all-or-nothing filesystem
   transaction. Retry requires a new preview.

Cooperative writers are excluded by the maintenance lease. External tools cannot
be atomically locked across all operating-system files; watcher guards plus
directory/stat/content checks reduce that race and stop observed changes. A write
at the final OS rename boundary cannot be universally excluded by this service.
Keep sync/external editors quiescent during user acceptance of cleanup.

The shortcut command prevents concurrent invocations, checks local unsaved-workspace blockers, and reports progress/results via a transient notification. It neither opens nor mounts a modal. A scan failure moves nothing. An execute transport failure does not imply no movement: without a service certification the notification directs users to inspect the Vault Trash before retrying.

## HTTP and recovery

The local-only router uses the server-wide local access check, `asyncHandler`, error
middleware and strict zod validation:

- `POST /api/attachments/scan`: `{}` (internal scan, images only, no exclusions).
- `POST /api/attachments/execute`: `{token, paths, confirm: true}`.

Restore through the existing Trash modal (`setTrash(true)`),
`GET /api/files/trash` and `POST /api/files/trash/restore`. Restore already avoids
overwriting recreated same-name files. The cleanup service adds no permanent
delete, empty-trash or automatic rollback path. It does not rewrite notes.

## Validation boundary

The 2026-11-28 correction adds a dedicated image-only service test with an unreferenced uppercase PDF, additional PDF/Office/archive/media samples, and a forged PDF execute request. The complete unit suite passes; the packaged-startup fixture also asserts that PDF does not appear in the candidate list. Packaging/actual installed runtime must be tested separately. No live user Vault cleanup is authorized as part of this correction.
