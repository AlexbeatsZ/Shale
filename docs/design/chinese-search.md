# Built-in Chinese search and Vault catalog

## Contract

Chinese search is a core feature. Full spelling, initials, mixed Chinese/Latin
queries and polyphonic characters use `packages/search-core`; names permit gaps,
body matches are continuous. Name matching and ranking follow fuzzy-chinese
(see [palette-search.md](palette-search.md#name-matching-and-ranking-2026-11-01-prd-120)). Only the simplified reading table ships; the
traditional table and its setting were removed on 2026-11-01. Explicit
fuzzy-sound rules are a setting. Russian transliteration, shuangpin, Hover Editor and `linkText`
are excluded. There is no extra ribbon button or plugin search modal.

## Ownership

`VaultCatalog` owns saved file membership and note metadata (title, aliases, tags,
headings, raw links, property summary, snippet). It does not retain full bodies.
One `TargetIndex` resolves exact paths, with scope filtering before precedence and
ambiguity decisions. Graph resolution retains Markdown-only scope and its existing
attachment-node representation. No link resolution uses pinyin.

One MiniSearch instance owns original and phonetic fields. In search schema
`pinyin-3-simplified`, each pronunciation contributes individual code points.
Adjacent Latin letters also contribute pairs, including across readings and initials.
At other boundaries the query requires both individual symbols, which avoids
materializing every pair of Han characters and mixed alternatives. Candidate documents are
verified with the shared matcher before becoming results. UTF-16 source ranges
drive body contexts. Arbitrary custom fuzzy-sound rules use the Han candidate
token as a conservative fallback; these queries can inspect many Chinese notes.
No second search library, persistent phonetic database or watcher is introduced.

For shale-board v1, extract only the header and Markdown blocks before parsing.
Keep a per-block offset delta to convert targets, equations and search ranges
to normalized editor positions. Never include encoded ink in snippets or terms.
Clone the final catalog record to detach V8 slices from full parser buffers.

Parse notes with explicit options to bypass gray-matter's global cache of
source strings and original buffers. Retain the exact indexed fields of at
most 32 recently edited paths and 2,000,000 UTF-16 units in total, excluding
bulk indexing. Ignore identical fields and remove a previous hot revision
synchronously before adding its replacement. Cold edits discard postings.
Vacuum after 1,000 discarded documents or 4,000,000 estimated field units,
charging MAX_BODY for a cache entry of unknown size. Keep autoVacuum off and
use one unbatched pass. Yielding during radix-tree iteration previously let
a concurrent edit invalidate `TreeIterator.dive`. Small vaults can restore
the parsed cache with `MiniSearch.loadJSAsync`.

On Android above 16 MiB of visible Markdown, keep a content digest for each
indexed document. Store term frequencies and pre-normalization field lengths
in 128 path buckets in private app storage. After publishing the catalog, check
bucket headers and prepare any changed entries. A warm start leaves unchanged
bucket bodies on disk. Edits update the digest immediately. A query scans one
bucket at a time, validates the cache, recomputes missing or changed entries,
and hydrates MiniSearch with candidate terms and global field statistics for
that query. Exact, prefix and phonetic terms are selected directly. The fuzzy
prefilter accepts words preserving at least one of d+1 disjoint fragments for
edit distance d. MiniSearch checks actual distances and ranks results. Stop
scanning and checking candidate notes when the search client disconnects.
Bump search-pages-v1 when packing, normalization or field order changes.
The cache is disposable and never part of Vault sync.

On desktop above 16 MiB of visible Markdown, publish the catalog and graph before building
full-text and phonetic postings. Keep the latest change per path, including
deletions. Yield between documents after about 20 ms of work. Full-text search
waits for completion. These vaults skip cache hydration and export. Skip reading
cache files over 96 MiB. Also skip export above 250,000 terms or 768 MiB of used
heap because serializing the postings can exhaust the Electron server heap.

`vaultindex` is the full-build owner: one file enumeration, one read/parse per
Markdown file, then synchronous publication of catalog/search/graph. The existing
file-update queue handles incremental mutations. Cache restore checks schema,
dictionary revision, root and file stamps; incompatible caches rebuild. Both
original and phonetic body indexing retain the existing 100,000 UTF-16-unit cap.

Frontend directory summaries are fetched once per index refresh and shared by
pickers and completion. Commands remain client registrations; heading search uses
the current DocumentSession. Workspace recent-file history is reused rather than
copied into search settings. Plugin MetadataCache remains a separate compatibility
adapter for source locations, unsaved state, event ordering and legacy resolution.

## Interfaces and compatibility

File and command palette layout and the shared `#tag`/`-#tag` grammar are
specified in [palette-search.md](palette-search.md). Both file and body search
consume the same search-core query parser; existing `tag:` forms remain aliases.

`GET /api/catalog` returns public file/folder summaries. Search and match-context
requests accept `mode=pinyin`; omitted mode remains literal for agent clients and
unlinked mentions. The main search panel explicitly opts in. Match results may
include `matchedField`/`matchKind`. Existing links, sharing and resource access
checks are unchanged.

Native Search settings own supported preferences. 2026-11-26 (PRD 1.71) removed the
startup import of Fuzzy Chinese Pinyin/template/shortcut JSON and the `templateFolder`,
`shortcuts` and `migration` settings fields.
The Vault can enable `fuzzy-chinese-pinyin` independently.

Templates insert raw source at the captured editor selection; a changed editor
state during fetch cancels insertion. No Templater script evaluation is added.
Completion uses CM transactions and ignores composition; YAML tags and link
aliases/headings use the same matcher. Heading search includes unsaved changes.

## Validation boundary

### 2026-10-25 thumbnail consumers

The existing matchesFor occurrence pass also returns optional sourceRanges for
the complete matched body, independent of the context-preview limit. Coordinates
are normalized SourceDocument UTF-16 offsets and retain exact matched text.
SearchPanel publishes its existing per-note results through the search module;
the minimap subscribes without a second request or matcher. Query changes and
panel disposal clear that snapshot. Consumers reject ranges whose text no longer
matches an unsaved editor document rather than highlighting stale positions.
Focused source-range and subscription tests were executed for this extension;
the older validation restrictions below describe the original implementation.

Current work is static only: type checks and isolated production/bundle checks.
Regression cases cover mixed queries, polyphony, UTF-16 ranges, repeat matches,
literal isolation and name/body strategy. These cases are not executed under the
current restriction. UI, IME, actual Vault correctness, startup and performance
remain user acceptance; no measured speedup is claimed.

Manual acceptance must include rename/delete/rebuild parity, same-name ambiguity,
attachments/Canvas/shares, graph edges, tags/properties, unsaved headings, YAML
source preservation, old hotkeys and plugin-disabled operation.
