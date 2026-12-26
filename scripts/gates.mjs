// The fixed checklists of the unattended runner: reading them, the text the gate reviewer gets, and
// judging its answers. Pure functions. The reviewer only answers questions; whether a gate passes
// follows from the answers, by the rules here.

import { readFileSync } from "node:fs";
import { join } from "node:path";

export const CHECKLISTS = ".claude/skills/gate-check/checklists.json";
/** Every list the runner needs. */
export const LISTS = ["spec", "tests", "plan", "merge", "dispute", "fact"];
const TARGETS = ["spec", "tests", "plan", "implement", "status", "owner"];

/** Why the checklists cannot be used, or null. max: the most items a list may have. */
export function checklistProblem(lists, max) {
  const ids = new Set();
  for (const name of LISTS) {
    const items = lists?.[name];
    if (!Array.isArray(items) || !items.length) return `the ${name} checklist is missing or empty`;
    if (items.length > max)
      return `the ${name} checklist has ${items.length} items (at most ${max})`;
    for (const i of items) {
      const at = `${name} checklist, item ${i?.id ?? "?"}`;
      if (!/^[A-Z]\d+$/.test(i?.id ?? "")) return `${at}: the id must be a letter and a number`;
      if (ids.has(i.id)) return `${at}: the id is used twice`;
      ids.add(i.id);
      if (typeof i.question !== "string" || !i.question.includes("?")) return `${at}: no question`;
      if (typeof i.evidence !== "string" || !i.evidence) return `${at}: no evidence to ask for`;
      if (i.weight !== "blocking" && i.weight !== "minor")
        return `${at}: the weight must be blocking or minor`;
      if (!Array.isArray(i.to) || !i.to.length || i.to.some((t) => !TARGETS.includes(t)))
        return `${at}: "to" must name one or more of ${TARGETS.join(", ")}`;
    }
  }
  return null;
}

/** The checklists of a repository; throws with the reason when they cannot be used. */
export function loadChecklists(root, max) {
  let lists;
  try {
    lists = JSON.parse(readFileSync(join(root, CHECKLISTS), "utf8"));
  } catch (e) {
    throw new Error(`${CHECKLISTS} cannot be read: ${e.code ?? "not valid JSON"}`, { cause: e });
  }
  const why = checklistProblem(lists, max);
  if (why) throw new Error(`${CHECKLISTS}: ${why}`);
  return lists;
}

/** The checklist as the reviewer sees it (FINANCE_CHECKLIST). */
export const checklistText = (items) =>
  items
    .map(
      (i) =>
        `${i.id} (${i.weight}; a no goes to: ${i.to.join(" or ")}) ${i.question}\n` +
        `   Evidence to give: ${i.evidence}`,
    )
    .join("\n");

/** Words that stand for "nothing" are not evidence. */
const NO_EVIDENCE =
  /^(?:none|no|yes|ok|n\/?a|nothing|unknown|no evidence|see above|[-\u2013\u2014.?\u2026]*)\.?$/i;

/**
 * The answers in a reply, one entry per item: {item, yes, to, evidence}. An answer line is
 * "<id> | yes | <evidence>" or "<id> | no[:<target>] | <evidence>". No line, or a yes without
 * evidence, is a no; with two lines for one item, a no wins.
 */
export function readAnswers(items, reply) {
  const line =
    /^[ \t]*(?:[-*][ \t]+)?`?([A-Z]\d+)[ \t]*\|[ \t]*(yes|no)(?::([a-z]+))?[ \t]*\|(.*)$/gim;
  const lines = [...String(reply ?? "").matchAll(line)];
  return items.map((item) => {
    const mine = lines.filter((m) => m[1].toUpperCase() === item.id);
    const m = mine.find((l) => l[2].toLowerCase() === "no") ?? mine[0];
    const no = (evidence, extra) => ({ item, yes: false, to: item.to[0], evidence, ...extra });
    if (!m) return no("no answer", { missing: true });
    const evidence = m[4].replace(/`\s*$/, "").trim();
    if (m[2].toLowerCase() === "yes")
      return NO_EVIDENCE.test(evidence)
        ? no("answered yes without evidence")
        : { item, yes: true, to: null, evidence };
    const asked = m[3]?.toLowerCase();
    return no(evidence || "no reason given", item.to.includes(asked) ? { to: asked } : {});
  });
}

/** The questions in a text's "OWNER: <question>" lines (an optional list bullet before the tag). */
export const ownerLines = (text) =>
  [...String(text ?? "").matchAll(/^[ \t]*(?:[-*][ \t]+)?OWNER:[ \t]*(\S.*)$/gm)].map((m) =>
    m[1].trim(),
  );

const reason = (a) => `${a.item.id} (${a.item.question}) No: ${a.evidence}`;

/**
 * What the answers mean: {pass, unusable, to, reasons, minor, owner}.
 * unusable: the reply does not answer the list, or says BLOCK without a blocking no; ask again.
 * to: the targets of the blocking noes, except owner; reasons: their text; minor: follow-ups for
 * the inbox; owner: questions that only the owner can answer.
 */
export function judge(items, reply, verdict) {
  const no = readAnswers(items, reply).filter((a) => !a.yes);
  const blocking = no.filter((a) => a.item.weight === "blocking");
  const asked = ownerLines(reply);
  const forOwner = blocking.filter((a) => a.to === "owner");
  const owner = asked.length ? asked : forOwner.map(reason);
  return {
    pass: !blocking.length && !owner.length,
    unusable:
      (no.length === items.length && no.every((a) => a.missing)) ||
      (verdict !== "PASS" && !blocking.length && !owner.length),
    to: [...new Set(blocking.map((a) => a.to))].filter((t) => t !== "owner"),
    reasons: blocking.map(reason),
    minor: no.filter((a) => a.item.weight === "minor").map(reason),
    owner,
  };
}
