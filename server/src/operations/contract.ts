import { z } from 'zod';
const point = z.object({ line: z.number().int().min(1), ch: z.number().int().min(0) });
const notePath = z.string().min(1).max(1024);
const documentPath = z.string().min(1).max(1024);
const documentPages = z.array(z.number().int().min(1)).min(1);
const rect = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const proposalOperation = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('edit'), path: notePath, base_revision: z.string().min(1),
    edits: z.array(z.object({ from: point, to: point, expected_text: z.string().max(1024 * 1024), replacement: z.string().max(1024 * 1024) })).min(1).max(200) }).strict(),
  z.object({ kind: z.literal('create'), path: notePath, content: z.string().max(1024 * 1024) }).strict(),
  z.object({ kind: z.literal('rename'), path: notePath, to: notePath, base_revision: z.string().min(1) }).strict(),
]);
export const operationContract = {
  shale_read_pdf_pages: { description: 'Extract text from selected 1-based pages/slides of PDF, PPT or PPTX in a visible Vault-relative file. Requires an open Shale workspace. Returns per-page text, truncation and reusable source references; images are not OCRed (use shale_render_pdf_pages for vision).',
    schema: z.object({ path: documentPath, pages: documentPages.max(20), max_chars_per_page: z.number().int().min(100).max(10000).default(6000) }).strict() },
  shale_render_pdf_pages: { description: 'Render selected 1-based PDF pages or PPT/PPTX slides as native MCP images. Visible Vault-relative files only; requires an open workspace. For one page use rect=[left,top,width,height] in normalized 0–1 coordinates, or PDF-only object from shale_list_pdf_images. Returns images in requested order with reusable source references, without writing files.',
    schema: z.object({ path: documentPath, pages: documentPages.max(3), width: z.number().int().min(320).max(1600).default(1200), rect: rect.optional(), object: z.string().regex(/^image-[1-9]\d*$/).optional() }).strict() },
  shale_get_pdf_metadata: { description: 'Read PDF/PPT/PPTX page or slide count, format metadata, outline and a paginated window of page dimensions or slide aspect ratios. Visible Vault-relative files only; requires an open workspace. Follow next_page for remaining sizes.',
    schema: z.object({ path: documentPath, start_page: z.number().int().min(1).default(1), page_count: z.number().int().min(1).max(100).default(50) }).strict() },
  shale_search_pdf_text: { description: 'Search extracted PDF/PPT/PPTX text literally and return matching 1-based page or slide numbers, occurrence counts, excerpts and reusable references. Follow next_page until null. Images are not OCRed. Visible Vault-relative files only; requires an open workspace.',
    schema: z.object({ path: documentPath, query: z.string().trim().min(1).max(500), start_page: z.number().int().min(1).default(1), page_count: z.number().int().min(1).max(100).default(50), case_sensitive: z.boolean().default(false) }).strict() },
  shale_list_pdf_images: { description: 'List embedded bitmap objects on one PDF page with stable object IDs and reusable references for shale_render_pdf_pages. PDF only; visible Vault-relative file.',
    schema: z.object({ path: documentPath, pages: documentPages.length(1) }).strict() },
  shale_get_context: { description: 'Read user-queued MCP context first: explicit selections with captured source positions/revisions, or page paths without body text. Successfully delivered unpinned items are removed; pinned items remain. Otherwise read the last local note/selection. Also returns the full text of the notes the user selected as standing instructions (standing_instructions); follow them. Call at the start of each user request and for here/this requests.',
    schema: z.object({ nearby_lines: z.number().int().min(0).max(100).default(12) }) },
  shale_list_files: { description: 'List saved visible VaultCatalog file metadata, paginated; no full Vault body scan.',
    schema: z.object({ path: z.string().default(''), type: z.enum(['all', 'text', 'attachment', 'markdown']).default('all'), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(500).default(100) }) },
  shale_search: { description: 'Use the native indexed Markdown search and its field/tag query syntax. Saved index scope and body limits apply. Read returned files before editing; unsaved drafts are not globally indexed.',
    schema: z.object({ query: z.string().trim().min(1).max(500), path: z.string().default(''), max_results: z.number().int().min(1).max(100).default(20), mode: z.enum(['literal', 'pinyin']).default('literal') }) },
  shale_read_file: { description: 'Read a bounded range with full-content revision. Connected editor buffers take precedence. Conflicting drafts fail. Lines are 1-based, columns UTF-16 0-based. Hidden/config files are excluded.',
    schema: z.object({ path: z.string().min(1).max(1024), start_line: z.number().int().min(1).default(1), line_count: z.number().int().min(1).max(2000).default(200) }) },
  shale_find_targets: { description: 'Find Vault-global reference targets in the saved index: equations (eq-), headings (heading-), fig-, code-, table-, html-, range- and actual Callout type blocks (proof-, tip-, or configured types). Query matches ID, label, numbered-formula TeX and path. Link a result with [[^id]] and embed it with ![[^id]]. Pass id to check one exact ID instead: status missing means the ID is free to define; resolved/ambiguous list where it is used. Unsaved drafts are not indexed.',
    schema: z.object({ query: z.string().trim().max(500).default(''), id: z.string().trim().min(1).max(256).optional(),
      kind: z.enum(['all', 'figure', 'heading', 'equation', 'code', 'callout', 'table', 'html', 'range']).default('all'),
      path: z.string().default(''), limit: z.number().int().min(1).max(100).default(30) }) },
  shale_propose_changes: { description: 'Submit ONE Markdown note operation for local human review, never direct write: edit with path/base_revision/edits, create with a new path/content, or rename with path/to/base_revision from a fresh read. Create never overwrites; rename preserves content and requires saved source. Same request_id is idempotent only for identical input. Delete, folders and multiple-operation groups are unsupported. Never bypass local approval via another tool; do not poll continuously. Content must follow the standing instruction notes returned by shale_get_context.',
    schema: z.object({ request_id: z.string().min(1).max(128), title: z.string().max(200).default('候选修改'), operations: z.array(proposalOperation).length(1) }).strict() },
  shale_get_change_status: { description: 'Read persistent proposal decisions, conflict/recovery state and current expected revision after local review. No remote accept/recover tool exists.',
    schema: z.object({ proposal_id: z.string().uuid() }) },
};
