# Native host lifecycle

## Owners and shared contracts

Server owns settings schema, Vault validation, indexing, HTTP/WS and operations endpoint publication. Desktop ServerProcess owns its child and bounded shutdown. Android RuntimeHost owns one embedded Node invocation per application process. Renderer platform.ts is the one native identity adapter. host.ts supplies export, clipboard, close and Back capabilities. DesktopBridge defines preload and renderer types once. Plugin requestUrl always uses the existing server plugin-request route.

Responsive layout remains useIsMobile. Package metadata retains independent desktop and Android versions. Diagnostics read the actual host version, supplied through Electron arguments or the Android host UA token. Library workspace versions retain their existing package semantics.

## Startup and shutdown

On initial launch native hosts pass PORT=0 and JSON-encoded allowed roots. Server atomically publishes its bound URL/PID to operations-endpoint.starting.json during startup, then renames that same file to operations-endpoint.json only when ready. Existing endpoint consumers retain their readiness contract. Native hosts check either publication path. HTTP binds before indexing. healthz returns 503 and its PID while initializing, then 200 once the ordinary full index and watchers are ready. Other requests receive 503 during initialization. Hosts tolerate a responsive cold index and fail after two minutes without a response. A child exit fails promptly. External endpoint consumers validate local URL and PID, then confirm the same live health identity.

Desktop registers chrome handlers before loading and command/close handlers before any workspace navigation, even when the first loading window closed. macOS activation during initialization reopens the loading view. Native menus dispatch typed registered commands without claiming configurable editing accelerators. Renderer explicitly reports chrome state and close-handler readiness. Closing a crashed or unresponsive page still requires an explicit discard decision. Responsive pages retain the save barrier. After an unexpected desktop server exit, close the failed log and restart on the same loopback port, with the persisted Vault and without replaying the one-shot Vault selection. Allow two attempts per rolling five minutes, delayed by 750 and 1500 ms. Check both endpoint and health PID against the new child. Only a new loading window may navigate. Existing editors keep their origin and drafts, reconnect via WebSocket and retry writes using the existing conflict checks. Do not resend Agent messages. Stop recovery on committed shutdown. If recovery fails, the terminal alert tells users to copy unsaved text before restarting. Test this with `node tests/desktop-server-recovery.mjs <exe>` on an isolated profile.

Quit stops Tunnel with TERM then KILL escalation, then sends the server an IPC shutdown message. SIGTERM, SIGINT and IPC disconnect share server shutdown. It stops accepting requests and watcher activity, drains file updates, waits for running auto-sync, flushes pending file sync and derived cache saves, removes its own endpoint and exits. A bounded host deadline prevents a hung child from trapping application exit. Interrupted sync already uses the existing persisted recovery/checkpoint scheme. OS process termination on Android can interrupt in-flight saves. DocumentSession autosave and background-save events remain the persistence owners.

## Android recovery and capabilities

Java no longer parses settings.json. The server validates the selected/persisted Vault before creating directories when SHALE_REQUIRE_VAULT=1. The selection UI remains reachable on startup failure. Embedded startup failures publish a PID-scoped failure in the startup endpoint and retain the process for recovery, avoiding process.exit terminating the Android Activity. Failures before entering Node can retry in-process. Once Node has run, explicit retry/selection launches an unexported RecoveryActivity in a temporary recovery process, which records a one-shot private choice, ends the old process and relaunches MainActivity. No app data clearing or application identity change occurs. WebView renderer loss exposes reload and selection actions. Runtime exit while editing offers restart with an unsaved-edit warning and an option to keep the page.

Each packaging invocation generates runtime-id.txt. A complete private runtime directory is selected by that ID, refreshing same-version rebuilds. Incomplete copies are retried and obsolete runtime-* directories removed. Vault/server-data/log directories are outside extraction. JNI converts UTF-16 to standard UTF-8 including supplementary characters. Desktop writes and the Android native pipe reader rotate live logs at 4 MiB, retaining one previous log.

A WebMessagePort is transferred to the exact local top-level origin after page load. It supports foreground clipboard reads and exports through ACTION_CREATE_DOCUMENT. Export bytes remain in memory only until the picker completes, with a 24 MiB limit and one active picker. It exposes no arbitrary path writer. Graph PNG, debug JSONL and menu JSON exports use host.download. Android Back sends a cancelable renderer event. Existing dialog/image/plugin-modal lifetimes register a dismiss action, palette/move picker and drawers use their owning state. Busy dialogs keep their existing cancellation rules. Android 13+ uses OnBackInvokedDispatcher and older versions retain onBackPressed.

## Review dispositions

The original review item about duplicate background save writes is guarded by DocumentSession's existing coalesced writer and raw-content equality check. Renderer also coalesces simultaneous lifecycle saves. Linux remains a supported desktop target. The lack of an online Linux deployment target does not authorize removing its packages. Build-time hash tables remain compatibility/download verification data.

## Verification

Regression tests must cover real server PORT=0 discovery, pre-index readiness, graceful IPC/signal exit, endpoint removal, missing Vault preservation, supplementary/comma paths, desktop splash close/reopen, failed renderer close and shared Back/export behavior. Builds and device acceptance are recorded separately in tests/reports/host-lifecycle-20261113.md.


## Cancelled close retains HTTP (2026-12-06, PRD1.119)

A renderer save acknowledgement is not an Electron window-close acknowledgement. beforeunload can still veto closing. Stop ServerProcess, userscript IPC/updater and MCP helpers only after the native window emits closed; will-prevent-unload cancels this close attempt and releases renderer inert state while HTTP/WS remain available. A retry obtains a fresh save acknowledgement. Test both veto and delayed native closure. The 0.2.10 daily incident had no listener at its original port while the renderer and drafts survived; temporarily restarting the same installed server at that port allowed autosave to persist the current content without reloading it. This recovers that incident; it is not evidence every unexpected server exit has been fixed.

Review this project's docs/design contracts before reusing another project's shutdown code.

After an accepted close there is no live draft window to preserve. A helper shutdown error is logged while other helpers and HTTP still drain; it must not trap a zero-window process. Native regression also checks that userscript management IPC remains registered after veto. The later daily webpage stall had healthy HTTP but a new guest that did not answer executeJavaScript within five seconds; this is observed evidence, not a proven network or proxy cause.

## PRD 1.128 Startup recovery

Before loading the workspace, drain a failed desktop service and try once more
with a fresh child and endpoint. A responsive 503 during indexing still waits.
Persistent errors remain visible. Never replace a loaded editor's origin or
reload its drafts after a runtime exit. Only after service readiness may the
MCP launcher start. Recheck these contracts before reusing external code.

## Desktop renderer recovery (2027-01-01, PRD 1.219)

A healthy local server can outlive a failed editor process. The native window owns recovery. Only a lost host renderer or a failed main document load may automatically reopen the application at its own loopback origin. Ignore guest frames, same-document navigation and cancelled loads. Wait for service readiness when necessary. A service restart by itself must never navigate a live editor. Cancel pending retries after a successful mount or native close. Wait for a pending discard decision before navigating.

Allow two automatic attempts per window in five minutes, after 750 and 1500 ms. Further failures offer a native retry and leave the Reload menu usable. A page that fails to mount or stays unmounted for 30 seconds gets a choice, with waiting as the default. The host records only the failure category, code and successful remount. A recovered workspace warns that changes since the last save may be missing. Stop requests tied to the lost renderer and never replay tool actions. Test the signed app with `node tests/desktop-renderer-recovery.mjs <exe>` in both default and trusted mode (`SHALE_TEST_TRUSTED=1`).

Review these lifecycle and save contracts against the destination project before reusing this design.
