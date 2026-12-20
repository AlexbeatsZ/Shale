# Agent answer content boundaries

更新时间：2026-12-20

Agent answers are stored verbatim. Streaming and final answer parsing do not classify HTML, images, Mermaid, SVG, JavaScript, or external links as unsafe prose. The Markdown core only separates an unfinished final suffix when the next message header cannot be parsed. Existing answers that were written inside an exact `text` fence remain readable through the legacy equal-length recovery path.

The answer HTML preview runs in an opaque `iframe` with `sandbox="allow-scripts"`. It has no host bridge, no parent-page access, no nested browsing contexts, and no form or object embedding. Answer previews may load resources declared by the document, including chart libraries, images, fonts, data connections, and Workers. The preview policy is applied to the child document and the outer answer wrapper. Ordinary note HTML keeps the existing offline policy and click-to-render behavior.

Resource access inside the opaque answer frame is isolated from the Shale host. A page can use network APIs available to its own frame, but it cannot address the parent document or native APIs. This preserves the separation between trusted generated content and the application shell while allowing normal interactive charts and data-backed figures.
