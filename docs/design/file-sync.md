# Native file sync and Git backup

## Agent work and finished files

The Vault root owns `.shale-agent/`. Native scans exclude `work.tmp/` under the
existing temporary directory rule. The watcher and direct notifications skip
that tree before mutation tracking. A local ignore file there excludes its
contents from Git even when the Vault has no ignore rules. Keep virtual
environments, caches and in-progress data in this tree.

`outputs/<agent-id>/` holds complete, uniquely named files. Queue these for
normal native sync before ignoring them for note indexing, manifests and UI
notifications. Git backup uses the existing Vault schedule and ignore rules.
Avoid adding a second pull loop to a Vault with live sync enabled. Recheck
docs/design/ before adapting another project's sync or publication code.

## Ownership and transport

Native HTTPS file transport owns live Markdown, Canvas and binary attachments, not Git.
DocumentSession retains local saving/history, textFile owns physical publication, and
the existing watcher/fileupdates owns indexing and notifications. No second watcher,
editor, parser or index is introduced. Git provides backups, conflict history and explicit repository operations.

Each Vault stores its enabled flag, ordered addresses, token and interval in
`.shale/sync.jsonc`. The existing Vault configuration reader/JSONC parser
and revision-checked physical writer are authoritative; application settings contain no
second copy or implicit import. The file carries the access token, so Git backup never
records it (see Vault Git configuration); native transport itself replicates it between
the user's synchronized devices. A fresh clone enters the connection once in settings.
Only local checkpoint/outbox/incoming journals, caches and recovery files stay in the
device's application data directory. Every pass starts at entry one; attempts are sequential.
No direct/public categories, probing races, speed ranking or last-success promotion.
Use the first available address for that pass. On transport failure, retry the durable
operation later, starting at entry one. Authentication, identity, rollback and conflict
errors stop rather than silently switching data authorities. All addresses must expose
the same immutable workspace identity. HTTP is allowed only for private/loopback IPs;
public connections require certificate-verified HTTPS. Redirects are not followed.

The optional Sakura Web route is /shale-sync/v1/, separate from Dayweave,
Mojian and subscriptions. No extra tunnel is required. Backend credentials/data are
independent. Existing services/tasks and live Vaults are never implicitly changed.

The standalone server is versioned and released independently with `sync-server-v*`
tags. Its thin `createSyncServer` adapter delegates durable storage, streaming blobs,
CAS, receipts and draining close to an exact-release-pinned `@alexbeatsz/file-sync-core`.
`protocol.mjs` remains the Shale path/manifest authority and the adapter retains
printable ASCII 32–512 token policy plus Origin/query/fragment rejection. Existing
gateway exports, 18744 port, v1 route, receipt fingerprints and storage layout remain
compatible. No second storage kernel is maintained in this repository. The tested core
and license/notices ship inside each server package; Node 22+ needs no runtime install
or sibling source checkout. `core-source.json` and `BUILD-INFO.json` record provenance.
Server releases never change desktop/mobile versions or the client's latest Release.

## Scheduling and active whiteboards

The watcher and direct writes share a 350 ms trailing delay, capped at 1.2 s from the
first pending change. An event during a running pass schedules one successor. Further
requests join that successor, with a manual full scan taking priority. A conflict review
also holds the engine busy. Shutdown cancels timers and never starts queued transfers.
Only the publication notification itself is suppressed. A local edit immediately after
a download must still be scanned, even if it arrives alongside a delayed watcher echo.

A visible active whiteboard sends `shale-board-active` over the existing window socket
every five seconds. All windows renew one seven-second lease. During the lease the
same scheduler checks for changes at two-second intervals, subject to work already
in flight. No pulse enables sync, changes the configured interval or requests a Vault
walk. The normal configured checks continue independently and a lost connection
naturally expires the lease. Vault recovery and shutdown clear it.

When caught up with no local or journal work, an extra check asks for a delta against
the known snapshot with the usual address order, workspace and rollback checks.
An empty delta at the same revision leaves the checkpoint and completion timestamps
untouched. This read-only observation never authorizes a write. Work goes through
the normal lock, checkpoint reload, discovery, conflict handling and editor gate.

## Discovery and interrupted transfers

With file-sync-core 0.2.0, the server exposes paged snapshots, changes and
resumable blobs. Clients probe these endpoints on their selected address. Shale binds discovery to the workspace identity and checks
high-water revisions before accepting data. The first snapshot stays pinned across
pages. Later syncs read changes against the previous remote snapshot and persist
each continuation. An expired cursor allows one fresh snapshot per pass. Servers
without these capabilities still use the original v1 manifest and blob endpoints.

The incoming journal records hashes before fetching. The client first verifies
cached blobs locally, then streams remaining distinct digests through up to four
workers. A slow remote stream cannot hold cached files or independent files
completed by other workers. Dependencies are fixed for the pass. Each complete
group can publish through the existing edit gate once its ready flags are durable.
The first complete group and worker drain points handle a short queue, while
larger queues batch readiness in checkpoints. Each publish updates baselines and
retires applied journal entries together. Unfinished streams retain partial bytes. Resumed downloads verify the complete
digest. Uploads deduplicate digests per operation and use at most four workers.
Each digest retains sequential 8 MiB chunks with server offsets. On failure, dispatch
stops and active uploads drain before releasing the lock. The durable outbox remains
available for retry. Only a successful batch proceeds to commit and receipt validation. Held paths and their ancestors are
indexed once per pass. The status bar shows completion only after the first full
pass, with no pending items and a caught-up discovery watermark. A folder/file shape change remains grouped across case
aliases without blocking unrelated siblings.

## Personal deployment

The user's deployment requires only
`http://100.106.169.46:18744/shale-sync/v1/` in each device's connection
list as of 2026-11-14. The ROG service binds its Tailscale IPv4 address through its
existing `server.json` and `ShaleNativeSync` task. The production workspace is
`76fcca29-885b-4dd1-832e-cfac4f07cc09`. This deployment uses the existing
endpoint model.

## Files and safety

Reuse Mojian's immutable SHA-256 blobs, exact-version CAS, retained tombstones and
idempotent operation receipts. Uploads/downloads stream to disk, never decode attachments
as text. Local metadata signatures reuse staged blobs on restart; existing watcher
events identify dirty paths, which are rehashed even if timestamps are unchanged.
Renames are an atomic manifest addition/deletion; identical blob content is reused. Folders are
synchronized items (protocol v2, see below). Per-file limit is 1 GiB. Server history/blobs/receipts follow the bounded lifecycle in server-data-lifecycle.md.

Only .shale is included from .shale; plugin state, workspace layouts,
.git, .trash, Syncthing metadata and temporary files are excluded. Application sync
credentials intentionally travel with the Vault configuration: use a private Vault
repository and grant access only to trusted devices. General settings and connection
responses never expose the plaintext token; the dedicated password field returns a mask.
User-authored files are not scanned for secrets. The Vault's sync configuration determines whether
to sync. Syncthing markers in the Vault, an ancestor or a subfolder say nothing about whether another
writer is active. Exclude the metadata itself and process ordinary files in those folders. A symlink
root is refused and links inside the Vault are failed items (see v2).
No automatic live-Vault selection, migration or seed choice. Configured Vault files
propagate through the same native file transport; no separate configuration channel.

Three-way comparison uses local bytes, acknowledged baseline and remote manifest.
Persist staged outgoing blobs and one stable operation before submission; uncertain
commits retry the same ID. Incoming blobs are verified before an on-disk apply journal
is written. The server defers incoming changes related to dirty editor or Canvas sessions.
The shared physical writer checks the on-disk revision before replacing a file.
Notifications produced during maintenance are released only after the existing client
lease is released, so refreshed documents never read a partially published pass.
Read-only plugin adapter operations share one operation predicate with the server
gate and browser request accounting; an adapter read arriving during maintenance waits
for release and then checks Vault identity. Adapter writes remain rejected, and unrelated
request/identity guards retain their existing behavior.
Restart recovery replays
the local journal before opening an editable library when enabled. Disabling sync keeps
the journal but does not replay it. Recovery errors remain visible without preventing
the application from opening. Crash recovery works per file. Whiteboard reconciliation runs when the client finds two versions with a shared base.

On Android, the sole embedded runtime owns its private sync-state directory.
A process-local lock keyed by that directory serializes recovery, sync and
conflict resolution across engine instances. Android may terminate the process
without cleanup or reassign its PID to another app, so legacy PID lock files
are ignored in the embedded runtime. Android shared storage (FUSE) rejects hard
links, so creating a file that does not exist yet uses `createWithoutReplace`: link
first, then an existence check plus rename inside the per-path write queue. Desktop and standalone hosts continue to
coordinate through the disk lock.

Conflicts never choose newest timestamp or insert markers into working notes. Retain
both exact binary/text versions plus deletion metadata in local recovery storage. When
Git backup is enabled, additionally record local/remote snapshots on separate branches
without switching the working branch or changing its index. Binary conflicts need an
explicit version choice. With native file sync enabled, scheduled backups and the optional
commit-on-save action use the same backup path. It commits locally and can push
to per-device shale-backups branches together with retained conflict branches.
It also attempts a normal non-forced push to the configured repository branch.
A rejected push leaves the device backup intact. Automatic backups never pull or
merge. Manual pull and clone remain available. A fresh clone requires separate
connection settings because Git backup excludes both connection files.

When Git owns transport, Shale serializes its operations and reads status with
Git's optional locks disabled. Git owns the repository's locks. A write blocked
by an external Git process reports Git's error and can be retried after that
process releases its lock. Recovery of an abandoned lock belongs to the
repository operator.

Clone downloads the configured branch to a temporary directory outside the Vault
and checks its Git tree before publication. The target may be empty or contain only
a real `.shale/` directory with regular `git.jsonc`, `sync.jsonc`, `workspace.json`,
or `workspace-mobile.json` files. These files keep their local bytes. Paths with
ambiguous case or Unicode names, links, submodules, a `.shale` file, or tracked
connection configurations cause the clone to stop. An existing note, repository,
or any other local entry also stops the clone. Downloading holds neither the Git
queue nor the Vault maintenance lease. Publication acquires the lease, checks the
Vault identity and the allowed local files again, and creates files exclusively
without replacing any destination. A failed publication rolls back only unchanged
entries created by that attempt. Files that appeared or changed concurrently stay.

Initialization, pull, push and periodic device backup use the same origin setup.
When a Vault has no `origin`, the configured remote is added to its own repository.
A Vault nested under another Git working tree has independent Git state. An explicit
remote change updates an existing single `origin` URL, with the previous local
branch and commits retained. Multiple URLs or a different explicit push URL require
operator correction before publishing. With the remote setting empty, manual Git
operations can still use an existing `origin`, while periodic backup stays local.

Commit, pull and push failures report their stage. Push follows a successful
pull. For an empty remote, use the separate commit and push actions to publish
the initial branch. When a pull started by one-click sync leaves a merge with
conflicts confined to `.shale/workspace.json` and
`.shale/workspace-mobile.json`, keep the local device layouts and finish the
merge. Git keeps all conflict stages when any conflicted path holds user
content such as snippet sources, JSONC configuration or `.gitattributes`. An unfinished
merge remains available to finish or abort with Git. Shale's sync and commit
actions return the existing conflict or merge error until then.

## Automatic resolution and conflict review (2026-11-22)

A two-sided difference is resolved without asking only when no edit can be lost, and the local
version is first copied to `<state>/recovery/<date>/<path>` and logged in `resolutions.json`:
- On first connection, identical local and remote bytes acknowledge the path directly. Differing
  local content, including content for a remotely deleted path, enters review when the client has
  no acknowledged ancestor for that path. V1's global blob inventory cannot establish lineage.
- A Shale whiteboard uses the stable-ID three-way merge from Mojian's NativeSyncMerge
  design. The client compares the raw record of each stroke or Markdown block against
  the last acknowledged version. Independent additions and changes survive. A deletion
  wins over an unchanged object. A deletion versus an edit or incompatible edits to
  one ID require review. Remote stacking order is retained, with local additions after
  their nearest surviving predecessor. Ambiguous boundaries, duplicate IDs and format
  changes require review. A board bypasses the ordinary line-diff size threshold.
  Transfers still use the existing file blobs and revision journal.
- Both sides edited an ordinary text file (`syncMerge.textExtension`, UTF-8, ≤ 8 MiB) and the line-hunk
  three-way merge `mergeReview` from `markdown-core/review.ts` (the same core MCP review recovery
  uses) finds no touching hunks. The merge result is published locally on top of the remote base
  (incoming `content`), and the follow-up pass uploads it.

Remaining conflicts are reviewed where the files are, VS Code style, not in settings:
the file tree shows a 同步冲突 group plus A/M/D decorations (server-only files appear as virtual
rows), the status bar has one-click sync with the conflict count, and an open text conflict uses
the MCP review presentation (`lib/review/view.ts` `reviewExtension` with `lib/review/sync.ts` as
source): local lines red, server hunks green with per-hunk accept/reject. When no hunk is pending
the note is saved and the path resolves as `local` (unchanged) or `merged` (current file kept on
the remote base, uploaded next pass). Added/deleted/binary files use the file-level panel.
Independent paths can be resolved separately; the rest stay in the same conflict.
A related group, such as a file/folder shape change, is resolved as a unit through
the group decision or a batch decision covering the group. A text member can be
inspected on its own, with completion routed to the group so that text review
and file-level conflict review cannot try to resolve different subsets.
Text review keeps decisions until the final save and resolve request are acknowledged.
A failure displays the affected file's error and offers to retry completion without replaying
accepted hunks. A different retained conflict starts its own review. Disk and sync review use
the same completion controls and keep their underlying save and resolution protocols.


## Liveness: one problem never stops the whole Vault (2026-11-25)

Failure that triggered this: the tablet's renderer WebSocket dropped (Android WebView) and the renderer
never reconnected. With zero connected windows the maintenance gate refused every publication
("没有可确认编辑状态的应用连接"), the journaled incoming files were retried first on every pass, and the
pass aborted before scanning or uploading. Mac edits reached the server but the tablet stayed stale until
the app restarted. Mojian has the same shape: one retained conflict blocked unrelated incoming changes.
Mature tools (Syncthing, Dropbox, Obsidian Sync, Dayweave's own hub) isolate problems per file. Rules now:
- The renderer socket reconnects with backoff (0.5 s doubling to 10 s, immediately on
  visibilitychange/online/pageshow). On every reconnect it reloads the tree, refreshes every open
  document and conflict list, because file events sent while disconnected are lost. Sleep and wake
  leave the existing interval and watcher debounce intact.
- The server pings sockets every 30 s and terminates those that miss a pong, so a vanished window
  cannot stall each gate check for its 5 s acknowledgement timeout.
- Sync can publish without an attached window. Connected windows immediately report dirty, saving,
  locked and conflicted paths without waiting for a frame or freezing input. The server drains existing
  writes before asking. New saves carrying a base revision wait for publication, then check the Vault
  identity and disk revision. An edit made after the window answered is thus still checked. Diverged
  versions go to diff review (see editor-disk-conflict.md). Exclusive maintenance such as attachment
  cleanup still requires a connected window and a settled workspace.
- A gate refusal (HTTP 409) of the journaled downloads at the start of a pass is not fatal: the pass still
  scans and uploads, then retries the journal at the end. Uploads and downloads cover disjoint paths, so
  the outbox is submitted before the journal is applied.
- A retained conflict holds back only its own paths (and paths still journaled). Every other path keeps
  synchronizing in both directions; status stays `conflict` with "其他文件已同步；N 个冲突文件待处理".
- A stale Vault session still blocks publication. Enabling trusted native plugins does not block
  file sync. A plugin writing outside Shale is an external writer like any other editor. Notifications
  are held until publication finishes. If maintenance prevents a scheduled Git backup from starting,
  it remains due on the next 30-second tick.
- A group joins affected parent/child names and unambiguous same-revision moves with identical bytes.
  A dirty path defers its whole group. A local edit after planning retains both sides of the group
  in the same checkpoint transition that retires its journal entries. Unrelated groups can continue.
  Replacing a directory with a file checks that the journal accounts for every child before removing
  empty directories. Case-only renames are applied as renames (v2).
- Reviewing one conflict appends its incoming choice to existing journal work. The incoming path's
  acknowledged base is set after application. The checkpoint keeps the seen revision separately
  from the revision of fully queued work. Partial progress is distinct from last complete sync.

## Visible failures (2026-11-27)

Failure that triggered this: the tablet showed a file tree very different from the Mac. Every file
matched the server, but 154 folders deleted or renamed on the Mac stayed as empty folders on the
tablet. Four incoming configuration files stayed pending for two days with
"文件仍在写入，稍后重试同步", but the reason only existed in the sync button's hover `title`, and the
mobile layout hid every status bar item except the view selector. Rules now:
- A file whose signature changes while it is hashed (scan) or applied (conflict capture) is deferred
  on its own: it keeps its last known identity, stays dirty and is listed in `deferredPaths`. The rest
  of the pass continues; `lastSuccess` is not advanced while any path is deferred.
- Errors name the Vault path that failed. Status carries the first 20 `pendingPaths` and `deferredPaths`.
- The sync button shows error, recovery and deferral details as text. The application announces
  new problems once. Ordinary updates, temporary editor waits and the first automated deferral stay
  quiet. Settings retain recent automatic resolutions. Mobile keeps the status bar scrollable.

## Protocol v2: folders and per-item failures (2026-11-27)

Design reference: Syncthing. The single-file model was copied from Mojian on 2026-10-29 without a user
requirement; Mojian keeps structure in `library.json`, Shale's folders are the user-visible structure.
- Folders are versioned items `{hash:null, directory:true}` (file-sync-core 0.4.0, server 0.6.0). Empty
  folders, folder creation, deletion and renames replicate. Planning compares identities: a digest,
  `directory`, or absent. A folder has no content to lose, so it wins over a deletion on the other side;
  a file on one side and a folder on the other is a failed item, never guessed.
- Application order: folder creations, files, then folder deletions deepest first. A remotely deleted
  folder that gained local content is kept and uploaded again; content still journaled for deletion
  defers it. Only a file/folder shape change binds descendants into one group.
- Case-insensitive uniqueness applies to live items only, so a case-only rename is a tombstone plus a
  live item in one batch. Scans and application check the exact on-disk spelling of every component;
  the receiver renames through a temporary name instead of delete-then-create, which would lose the
  file on a case-insensitive disk. Two live local names differing only by case are failed items.
- Symlinks, non-regular files and names other devices cannot store are failed
  items: they keep their last known identity, are held in both directions and are listed in
  `failedPaths`. Every other item keeps synchronizing; `lastSuccess` waits until none remain.
- More than 20,000 changes upload in server-sized batches (deletions first); the follow-up pass continues.
- Shale is not resident like Syncthing: it syncs only while open. The whole Vault is walked once when
  the app opens (catching edits made while closed) and when the user presses sync. Returning to the
  foreground, unlocking or switching apps starts no walk and no extra pass; the regular interval
  continues (measured: a full walk of the tablet's 6,634 items over FUSE takes about 2 s of I/O).
- Format change without compatibility code: existing checkpoints simply gain folder items on the
  first v2 scan. Upgrade the server first; v1 clients reject manifests containing a case-only rename,
  so every active device moves to v2 together. Stale empty folders on peers are removed before their
  first v2 scan, otherwise they would be uploaded as folders.

## Server-side Git backup (sync-server)

Direction (user, 2026-11-02): the always-on sync server is the single Git backup writer;
client Git is removed in a later step after the server backup is live. The server's
manifest is the merged authoritative state and each revision is an atomic snapshot, so
history is linear and never captures a half-edited working tree.

`sync-server/backup.mjs` runs inside the server process (opt-in `backup` config object)
and as `--backup-once` / `--backup-dry-run` CLI modes. It never changes sync data: it reads
`state.json` (renamed atomically by the core) and immutable `blobs/<sha256>` files.
The backup repository is a separate non-bare Git directory whose work tree holds only the
snapshot's `.gitignore`/`.gitattributes` files. Git itself decides ignore and LFS rules
(`check-ignore --no-index`, `check-attr filter`, `core.ignorecase=true` like the Windows
clients), so no gitignore/attribute matcher is reimplemented. Connection files
(`sync.jsonc`, `git.jsonc`) are always excluded. LFS entries become standard spec-v1
pointers; the sync hash is already the LFS SHA-256 oid, so the blob is hard-linked (copy
fallback) into `.git/lfs/objects` and nothing is re-hashed. Regular files are written
with `hash-object -w` under `core.autocrlf=true`: the existing history was committed by
Windows clients with that system default, so CRLF text is stored as LF (sync keeps the raw
bytes). With raw bytes, a real STEM dry run reported hundreds of modified SVGs; with
normalization it matched `3b3f1cc` exactly (6445 files, 5573 LFS, 0 changes). A
temporary index builds the tree; an unchanged tree
creates no commit. The first run fetches the remote branch and continues its history;
later runs commit on the local branch, `git lfs push`, then a normal non-forced push.
A rejected push stops with an error and is retried next interval; never force, pull into
data or merge. One lock file serializes runs. Credentials come from the host's Git
credential helper (`GIT_TERMINAL_PROMPT=0`), never from configuration.

## Vault Git configuration

Git backup settings now belong to `.shale/git.jsonc`: enabled,
remote, branch, optional token, authorName, authorEmail, autoSync,
autoCommitOnSave, intervalSec and lfsPatterns. The existing settings UI/API reads
and writes this file through the same Vault configuration reader and
revision-checked writer as sync.jsonc. Git operations, the periodic timer and
conflict history read this one authority; application-global `settings.json.git`
is no longer used. A fresh Vault defaults to Git disabled. Existing legacy
settings bytes are not silently imported or assigned to a different Vault.

Both connection files can hold tokens, so Git backup excludes them: each commit
writes `/.shale/sync.jsonc` and `/.shale/git.jsonc`
to the repository's `.git/info/exclude` and untracks copies committed by earlier
versions (`git rm --cached`, working files stay). Commit staging uses the same
exclusions even when a Vault's .gitignore explicitly includes the files.
Conflict branch trees omit both paths, including copies inherited from an old HEAD.
New Shale backups omit these files. Earlier Git history can retain copies and
is not rewritten. The files stay plain device/Vault data. Tokens are masked
in API responses. Leave the Git token empty to use
the device's existing Git credential helper. Git configuration is read by Git/API operations, not every editor
input or ordinary application-settings read.

Git LFS progress is explicitly enabled for the existing child process. The
120-second no-output timeout still detects a stalled command without aborting a
healthy first backup simply because LFS suppressed progress on piped stdout.

The 2026-12-12 Windows package returned `VAULT_BUSY` when cloning from Settings
with a connected renderer and no unsaved documents. The server waited for the
renderer to confirm the workspace was settled, while the renderer counted the
clone that requested the lease as an unfinished write. Both sides now use the
same maintenance request classification. Ordinary writes still count and can
block the lease. Exercise clone through the real Settings entry and a connected
window to catch this cycle. A service-only clone does not exercise the renderer's
acknowledgment.

## Validation boundary

Use temporary Vaults for all protocol, binary, failover, offline, retry, conflict and
recovery tests. Source/build checks are not live Sakura, physical device or deployed
client acceptance. Installing a ROG startup task or changing its shared gateway requires
explicit approval; preserve the existing task XML and do not restart SakuraFrpService.


## Bounded server history and client transfer cache (2026-11-26)

Server history is independent of current CAS versions/tombstones and DR backups. An expired delta base resnapshots. A queued, not-yet-applied dependency group whose remote entries have been superseded is removed from the incoming queue and replanned from the latest manifest; its local files/base are unchanged. This prevents an old queued digest collected by server GC from stalling indefinitely. A missing old merge ancestor returns to explicit conflict review, preserving both current versions.

Client blob/partial cache is swept at most daily with a 24-hour grace. Keep hashes used by acknowledged bases, current local signatures, outgoing operations, incoming/review groups and partial discovery. Do not delete formal files, recovery copies, conflict snapshots or journals. Persist the current checkpoint before cache cleanup.

The server's Git archival config is `gitBackup`; `backup` now owns independent compressed disaster recovery. Git archive work is routed through the same storage lease as GC. It stays non-forcing and is not rewritten or expired implicitly by the DR rotation.
