// The one stylesheet (SPEC § Routes, style; § Scenario page, Layout). It loads nothing from anywhere else.
// Every colour is one of the custom properties in `:root`, defined for light and for dark mode. `--limit` is
// near the text colour, not red: the limit line is drawn over the bars and has to stand out from them.

export const STYLESHEET = `:root {
  color-scheme: light dark;
  --background: #ffffff;
  --text: #1c1c1c;
  --muted: #666666;
  --line: #bdbdbd;
  --error: #b3261e;
  --baseline: #8a8a8a;
  --scenario: #3d74dc;
  --limit: #1c1c1c;
  --pass: #1b6e3a;
  --unknown: #8a5a00;
}
@media (prefers-color-scheme: dark) {
  :root {
    --background: #161616;
    --text: #ececec;
    --muted: #a6a6a6;
    --line: #555555;
    --error: #ff8a80;
    --baseline: #7d7d7d;
    --scenario: #4f83e6;
    --limit: #ffffff;
    --pass: #7fd49a;
    --unknown: #f0b84a;
  }
}
body, input { background: var(--background); color: var(--text); }
body { font-family: system-ui, sans-serif; line-height: 1.5; margin: 0 auto; max-width: 64rem; overflow-wrap: break-word; padding: 1rem; }
header { align-items: center; display: flex; justify-content: space-between; }
table { border-collapse: collapse; margin-block: 1rem; width: 100%; }
caption { font-weight: bold; text-align: left; }
th, td { border-bottom: 1px solid var(--line); padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }
td.amount { font-variant-numeric: tabular-nums; text-align: right; }
form.inline { display: inline-block; margin-right: 0.5rem; }
label { display: inline-block; }
input, select, button { font: inherit; }
input::placeholder { color: var(--muted); opacity: 1; }
summary { cursor: pointer; }
.table-scroll, [data-preview-body] { overflow-x: auto; }
.figures { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 11rem), 1fr)); }
.figures h3, .figures p { margin: 0; }
.figures .figure-amount { font-size: 1.5rem; }
.errors { border-left: 0.25rem solid var(--error); padding-left: 1rem; }
.note { font-style: italic; }
.preview { border: 1px solid var(--line); margin-block: 1rem; padding: 0 1rem; }
.field-error { color: var(--error); margin-left: 0.5rem; }
.badge { border: 1px solid; border-radius: 0.25rem; display: inline-block; padding: 0 0.375rem; }
.badge-pass { color: var(--pass); }
.badge-fail { color: var(--error); }
.badge-unknown { border-style: dashed; color: var(--unknown); }
.badge-not-applicable { color: var(--muted); }
.comparison h3 { margin-block: 1rem 0.25rem; }
html { scroll-padding-bottom: 6rem; }
.live-bar { background: var(--background); border-top: 1px solid var(--line); bottom: 0; padding: 0.5rem 0; position: sticky; }
.live-mark { font-size: 1rem; font-weight: normal; margin-left: 0.5rem; }
.live-bar .live-mark { margin-left: 0; margin-right: 0.5rem; }
svg { display: block; margin-block: 1rem; max-width: 100%; }
.bar.baseline { fill: var(--baseline); }
.bar.scenario { fill: var(--scenario); }
.bar.share { fill: var(--scenario); }
.limit { stroke: var(--limit); stroke-width: 2; }
.axis { stroke: var(--line); }
[data-bar] svg { height: 1rem; margin-block: 0.25rem 0.5rem; overflow: visible; width: 100%; }
svg text { fill: currentColor; font-size: 18px; }
.deduction strong { margin-right: 0.5ch; }
`;
