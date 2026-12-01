# TeX differentials, named operators, and transition state — 2026-11-30

## Upstream behavior

| Command | Source and contract |
| --- | --- |
| `\dd` | TeX Live `ou-tma.sty` v1.21. The zero-argument upright differential matches the former STEM math-mode definition. |
| `\sech`, `\csch`, `\arccot` | TeX Live `physics.sty`, `notrig` declarations. Shale uses the equivalent native AMS operator expansion and defers to Physics when explicitly enabled. |
| `\transitionstatesymbol` | TeX Live `chemmacros.sty`, symbols module. Preserve the rule sizes, zero-width overlaps, baselines and side bearings. The symbol inherits the foreground and scales with math style. |
| Former Vault command `\TS` | Expands to the double dagger in the saved STEM profile. One occurrence in the STEM Markdown source is eligible for review as `\transitionstatesymbol`. |

## Verification

- pdfTeX and LuaTeX compared width, height and depth for the differential in
  integrals, chemical-concentration brackets, fractions with powers and
  scripts, and for the three named operators. All seven equal-layout checks
  passed. The double dagger and chemmacros symbol have different metrics.
- Shale browser tests compare the SVG view box, outline paths and transforms
  for six formulas in live preview and reading before and after removing the
  four equal-layout definitions. Physics opt-in still interprets the optional
  differential order.
- The canonical transition-state fixture checks three proportional rules,
  their offsets, inline and display widths, script scaling and inherited ink.

## Release and migration

- Production build, 839 unit tests and 40 Chromium math tests passed. Signed macOS and Windows packaged builds preserved SVG geometry across four preamble-definition removals. The macOS packaged WebViewer regression passed.
- Desktop v0.1.121 seven assets and Android `android-v0.1.121` single signed Arm64 APK were published. The installed Mac verified its signing requirement, workspace, Vault and running service health. OMEN and ROG retained their Windows configurations, workspaces and closed state.
- Mac and OMEN STEM each removed the exact `\dd`, `\sech`, `\csch`, and `\arccot` definitions with backups. Mac's running writing settings confirmed only the personal `\TS` definition remains. Shale review proposal `0350f09d-7415-4079-a8e9-16cc4fa2503e` awaits local review for the sole note occurrence. The alias remains in both Vault copies while applicable.
- The Xiaomi Pad 6 Pro reported 0.1.121 and retained its first installation time. Its process and local listener were observed; service health timed out with the device locked. K70 had no ADB connection.
