# 2026-12-20 Agent answer content boundaries

## Scope

Adjusted Shale S01–07 answer storage and HTML preview behavior. Existing unrelated editor and layout changes in the working tree were left untouched.

## Changes

- Removed obsolete Markdown-core answer safety scanners that no longer changed stored answer text.
- Kept message-boundary validation in `appendAgentMessage`. If an unfinished block would swallow the next header, only the final paragraph is literalized, with a whole-answer literal fallback for malformed legacy content.
- Kept legacy equal-length recovery for old image and PDF wrappers.
- Moved malformed example filtering needed by reference renumbering into `answerReferencePlan`.
- Allowed answer HTML to retain declared external scripts and resource elements while preserving opaque sandbox execution, no host bridge, no parent access, no nested frames, and blocked forms and object embedding.
- Updated agent instructions to describe resource-capable isolated HTML previews and Worker support.

## Verification

- `npm run build:core`
- `npm run test:unit -- --run packages/markdown-core/src/agentPage.test.ts packages/markdown-core/src/liveAnswer.test.ts packages/markdown-core/src/answerReferences.test.ts`
- 38 targeted unit tests passed.
- Render suite was attempted, but the local Playwright Chromium headless executable was unavailable. No browser download or system installation was performed.
