// Effective dedup and matching rules (SPEC.md § Dedup, D1).
import type { BankProfile, IngestConfig } from "../config/index.js";
import type { IngestRules } from "./types.js";

/** Merges a bank profile (or the adapter's default profile) with the `ingest` config section. */
export function ingestRules(profile: BankProfile, ingest: IngestConfig): IngestRules {
  return {
    dedupFields: [...profile.dedup_fields],
    pendingHasStableId: profile.pending_has_stable_id,
    stableIdField: profile.stable_id_field ?? null,
    matchWindowDays: profile.pending_match?.window_days ?? ingest.pending_match_window_days,
    amountToleranceOre:
      profile.pending_match?.amount_tolerance_ore ?? ingest.pending_amount_tolerance_ore,
    staleAfterDays: ingest.pending_stale_after_days,
  };
}
