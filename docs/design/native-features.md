# Native menus, attachment cleanup and tags

Desktop webpage browsing and userscripts have dedicated owners described in
[WebViewer](web-viewer.md) and [userscripts](browser-userscripts.md).

## Shared owners

| Workflow | Existing owner and integration |
| --- | --- |
| Configured menus | `ContextMenuItem`, React ContextMenu, Shale Menu and extendFileMenu share one declarative transformation after native/plugin contributions. Stable IDs, contexts and command dispatch retain their existing owner. |
| Unused images and HTML | The shortcut scans the Vault once, validates the batch and moves unused images and HTML to recoverable Vault Trash. PDF and other documents remain excluded. |
| Tags | Shared source/property tools, TagsPanel and the catalog own hierarchy, batches, in-place rename, multi-select merge/delete, Tag Pages and counts. Local source patches and DocumentSession history preserve unrelated YAML and text. |

App initializes/disposes native menu integration. Settings and nativeCommands use
the existing configuration and command owners. Vault changes invalidate old menus
and mutation requests. This does not add a second watcher, index, command registry
or plugin runtime. Plugins follow the Vault enablement list independently of native features.

Attachment cleanup drains HTTP/background Git and file updates, inspects workspace
clients and freezes input during validation and moves. Dirty, conflicting or
saving sessions, pending writes and unknown clients block the operation.
Enabling trusted plugins has no effect on this check or Vault switching.

## Design references

- [Configured menus](configured-menus.md): JSONC, passive examples, context and command limits.
- [Attachment cleanup](attachment-cleanup.md): reference coverage, dynamic/unknown data, preview tokens and partial failures.
- [Native tags](native-tags.md): source ranges, merge confirmation, saved and unsaved catalog state.

Historical 2026-10-22 static evidence is recorded in the project logs. Current
validation and release evidence is recorded in tests/reports/native-only-20261101.md.
Native/device/physical acceptance remains distinct from renderer checks.
