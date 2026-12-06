// pnpm facts:due — list facts and tax files whose next_check date has passed (or is today).
// Exit 0 always; prints "none due" when nothing is due. Used by CI's facts job and the runner.
import { readdirSync, readFileSync } from "node:fs";

const today = process.env.FACTS_TODAY ?? new Date().toISOString().slice(0, 10);
const due = [];
for (const f of JSON.parse(readFileSync("data/facts.json", "utf8")).facts) {
  if (f.next_check && f.next_check <= today)
    due.push(`${f.id} (next_check ${f.next_check}; ${f.trigger ?? "no trigger"})`);
}
for (const name of readdirSync("data/tax").filter((n) => n.endsWith(".json"))) {
  const t = JSON.parse(readFileSync(`data/tax/${name}`, "utf8"));
  if (t.next_check && t.next_check <= today)
    due.push(`data/tax/${name} (next_check ${t.next_check})`);
}
console.log(
  due.length ? `facts due on ${today}:\n- ${due.join("\n- ")}` : `facts:due: none due on ${today}`,
);
