// T002 config: everything in the SPEC's public API is exported from src/config/index.ts
// (src/config/SPEC.md § Instance config › Acceptance criterion 21).
import { describe, expect, it } from "vitest";
import * as config from "./index.js";
// Type-only imports: these fail `pnpm typecheck` if a SPEC type is not exported from index.ts.
import type {
  AccountConfig,
  ActualConfig,
  AlertsConfig,
  BankConfig,
  BankProfile,
  ConfigIssue,
  ConfigLoadError,
  ConfigResult,
  HostingConfig,
  InstanceConfig,
  IsoDate,
  LoanConfig,
  LoanDetection,
  LoanRate,
  SecretRef,
  StoreConfig,
  SyncConfig,
  TaxConfig,
} from "./index.js";

describe("AC21: everything is exported from src/config/index.ts", () => {
  it("exports the SPEC functions", () => {
    for (const name of ["configPathFromEnv", "loadConfig", "parseConfig", "formatConfigIssues"]) {
      expect(typeof (config as Record<string, unknown>)[name], name).toBe("function");
    }
  });

  it('exports CONFIG_PATH_ENV = "FINANCE_CONFIG"', () => {
    expect(config.CONFIG_PATH_ENV).toBe("FINANCE_CONFIG");
  });

  it("exports the SPEC types (checked by the type checker)", () => {
    type All = [
      AccountConfig,
      ActualConfig,
      AlertsConfig,
      BankConfig,
      BankProfile,
      ConfigIssue,
      ConfigLoadError,
      ConfigResult<string>,
      HostingConfig,
      InstanceConfig,
      IsoDate,
      LoanConfig,
      LoanDetection,
      LoanRate,
      SecretRef,
      StoreConfig,
      SyncConfig,
      TaxConfig,
    ];
    const count: All["length"] = 18;
    expect(count).toBe(18);
  });

  it("ConfigIssue kinds are exactly the SPEC's six (checked by the type checker)", () => {
    const kinds: Record<ConfigIssue["kind"], true> = {
      "not-configured": true,
      "not-found": true,
      unreadable: true,
      "invalid-json": true,
      "invalid-schema": true,
      "invalid-reference": true,
    };
    expect(Object.keys(kinds)).toHaveLength(6);
  });
});
