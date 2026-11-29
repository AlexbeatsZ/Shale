# Native menus, attachment cleanup and tags

Desktop webpage browsing and userscripts have dedicated owners described in
[WebViewer](web-viewer.md) and [userscripts](browser-userscripts.md).

## Shared owners

| Workflow | Existing owner and integration |
| --- | --- |
| Configured menus | `ContextMenuItem`, React ContextMenu, Shale Menu and extendFileMenu share one declarative transformation after native/plugin contributions. Stable IDs, contexts and command dispatch retain their existing owner. |
| Unused images | VaultCatalog, TargetIndex, link graph and the file-update queue provide reference evidence. Shortcut starts a complete image-only scan and revalidation, then moves verified unused images to existing Vault trash. No modal or exclusions; PDF and other documents are never candidates. Unknown/dynamic reference data never authorizes deletion. |
| Tags | Shared source/property tools, TagsPanel and the catalog own hierarchy, batches, in-place rename, multi-select merge/delete, Tag Pages and counts. Local source patches and DocumentSession history preserve unrelated YAML and text. |

App initializes/disposes native menu integration. Settings and nativeCommands use
the existing configuration and command owners. Vault changes invalidate old menus
and mutation requests. This does not add a second watcher, index, command registry
or plugin runtime. Original plugin/configuration files remain intact. Migrated
legacy modules are suppressed by the existing nativePluginPolicy boundary.

Attachment cleanup drains HTTP/background Git and file updates, inspects native
workspace clients and freezes input during revalidation/trash. Dirty/conflict/
saving sessions, pending Canvas edits, trusted direct-filesystem plugins and
unknown/disconnected clients block the operation. These checks retain their
existing owners after browser-product removal.

## Design references

- [Configured menus](configured-menus.md): JSONC, passive examples, context and command limits.
- [Attachment cleanup](attachment-cleanup.md): reference coverage, dynamic/unknown data, preview tokens and partial failures.
- [Native tags](native-tags.md): source ranges, merge confirmation, saved and unsaved catalog state.

Historical 2026-10-22 static evidence is recorded in the project logs. Current
validation and release evidence is recorded in tests/reports/native-only-20261101.md.
Native/device/physical acceptance remains distinct from renderer checks.
