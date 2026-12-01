# Electron 45 upgrade — 2026-11-30

Shale desktop 0.1.118 (PRD 1.89). Electron 33.4.11 / Chromium 130 → Electron 45.5.0 / Chromium 156.

## Trigger

ChatGPT interactive answers (DIL graphic cards) degraded to plain Markdown in the embedded WebViewer: the "八面体配位场中的 d 轨道方向" card produced no SVG and its selector reported the option unavailable, while Chrome rendered it. The earlier Codex diagnosis confirmed the Markdown fallback but not its trigger; the CSP error came from an appended CDN script and was not the cause.

## Changes

- `desktop/package.json`: electron and electronVersion 45.5.0.
- Guest session User-Agent drops `Shale/<ver>` and `Electron/<ver>` (`browserUserAgent`, unit tested).
- Menu edit actions run on the focused web guest of the window (Electron 45 no longer forwards host edits to a focused `<webview>`).
- Userscript page-error capture uses the `console-message` event object.
- Native tests: shared `tests/support/electron-clipboard.mjs` for the async main-process clipboard (Electron 44+); WebViewer test waits for the uninstall action to settle before re-import; clipboard test waits for select-all to reach CodeMirror; JS widgets test uses the platform primary key.

## Verification (Mac arm64 dir package, fixed certificate, certificate leaf)

| Check | Result |
|---|---|
| desktop typecheck, desktop unit (14) | pass |
| desktop-webviewer | pass |
| desktop-webviewer-lifecycle | pass |
| desktop-clipboard (34 guest checks + host/Vim) | pass after menu-edit fix |
| desktop-editor-reliability, presentations, writing-tools, hotkeys, native-shortcuts | pass |
| desktop-javascript-widgets | fails at the third widget open (Command+O while focus is inside the widget iframe); 0.1.117 fails at the same step — pre-existing |
| packaged-startup | Windows-only (hard-coded Edge path), known Mac baseline failure |

Real page: daily Mac install 0.1.118, logged-in ChatGPT conversation 配位化学系统讲解. `data-dil-response` present (absent in 0.1.117), 30 `img[data-d-component=svg]`, no "当前所选项不可用/当前值不可用", orbital card exposes dₓ²₋ᵧ², d𝓏², dₓᵧ controls and switching changes the SVG. Screenshot `chatgpt-dil-orbital-0.1.118.png`. Read through a temporary loopback-only remote debugging port; the app was restarted normally afterwards and the port confirmed closed.

## Delivery

Release v0.1.118 (ID 464154047, latest, seven assets, target 9128b8d). Mac daily, OMEN and ROG updated in place; both Windows machines kept their stopped state.

## Not verified

Windows packaged native regression; Android is unaffected (WebView, still 0.1.117). Whether the kernel or the UA change alone is sufficient was not isolated.
