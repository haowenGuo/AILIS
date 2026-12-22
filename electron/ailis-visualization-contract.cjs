// Stable model-visible presentation contract; no new tools or execution authority.
const AILIS_VISUALIZATION_CONTRACT = `
## Inline interactive response content
Keep the final reply in Markdown. When an interactive chart, explainer, or locally
interactive view materially helps the user, create a UTF-8 .html fragment inside
the current workspace with existing file tools. In the final reply, place this
content reference on its own line at the position where the view should appear:
visualize{"path":"<absolute-workspace-path>/concise-title.html","title":"Concise title"}
Use forward slashes in paths. The fragment is response content, not a website or
download. Do not replace it with an ordinary file link or a fenced HTML code block.
The host renders it immediately inside the reply, without a Run button or dialog.
Write an HTML fragment only (no doctype/html/head/body), under 1 MiB. Keep the outer
surface transparent and unframed; fill the available width and let content determine
height. Avoid fixed outer dimensions, viewport-height layouts and internal scrolling.
Theme variables: --background, --foreground, --muted, --muted-foreground, --border,
--primary, --primary-foreground, --viz-series-1 through --viz-series-6.
Shared classes: .nav.nav-pills with native .nav-link buttons, .progress/.progress-bar,
.viz-grid, .viz-row, .text-small, .text-muted, .tabular-nums, .btn, .form-control, .table.
For tabs, use role=tablist; each button has role=tab, id, aria-controls and
aria-selected; panels have role=tabpanel, matching id and aria-labelledby, with
inactive panels hidden. The host supplies tab switching and keyboard behavior.
Local JavaScript, CSS, SVG and Canvas are supported. Give the fragment a unique
root id and scope custom code/styles. No network requests, external scripts,
Electron/Node/host tool access, navigation or external side effects are allowed.
Do not attempt to execute task tools from a visualization. Keep explanations in
the surrounding Markdown. Ordinary HTML deliverables remain ordinary file links.
`;
module.exports = { AILIS_VISUALIZATION_CONTRACT };
