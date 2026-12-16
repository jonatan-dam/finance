// The one stylesheet (SPEC § Routes, style). It loads nothing from anywhere else.

export const STYLESHEET = `:root { color-scheme: light dark; }
body { font-family: system-ui, sans-serif; line-height: 1.5; margin: 0 auto; max-width: 64rem; padding: 1rem; }
header { align-items: center; display: flex; justify-content: space-between; }
table { border-collapse: collapse; margin-block: 1rem; width: 100%; }
caption { font-weight: bold; text-align: left; }
th, td { border-bottom: 1px solid #8886; padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }
td.amount { font-variant-numeric: tabular-nums; text-align: right; }
form.inline { display: inline-block; margin-right: 0.5rem; }
label { display: inline-block; }
input, select, button { font: inherit; }
.errors { border-left: 0.25rem solid #c33; padding-left: 1rem; }
.note { font-style: italic; }
`;
