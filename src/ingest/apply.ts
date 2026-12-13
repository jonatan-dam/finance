// applyPlan (SPEC.md § Dedup; D17 plan-mismatch). Pure: never removes a record.
import { byCodeUnits } from "./keys.js";
import type { ImportPlan, IngestRecord, IngestResult } from "./types.js";

/** Applies a plan to records: replaces updated ids, appends inserts; result sorted by id. */
export function applyPlan(
  stored: readonly IngestRecord[],
  plan: ImportPlan,
): IngestResult<IngestRecord[]> {
  const byId = new Map<string, IngestRecord>();
  for (const r of stored) byId.set(r.id, r);
  for (const u of plan.updates) {
    if (!byId.has(u.id)) return { ok: false, error: { kind: "plan-mismatch", id: u.id } };
    byId.set(u.id, u);
  }
  for (const i of plan.inserts) {
    if (byId.has(i.id)) return { ok: false, error: { kind: "plan-mismatch", id: i.id } };
    byId.set(i.id, i);
  }
  const out = [...byId.values()].sort((a, b) => byCodeUnits(a.id, b.id));
  return { ok: true, value: out };
}
