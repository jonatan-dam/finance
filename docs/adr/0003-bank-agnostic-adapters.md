# ADR 0003: Bank-agnostic adapters with instance-config profiles

- Status: accepted
- Date: 2026-12-06

## Context

A private person in Norway can reach bank data through a bank's own personal-client API (for example
SpareBank 1's Personlig klient API [V]) or through a licensed PSD2 aggregator (for example Enable Banking
in restricted mode [V]). Banks' own PSD2 portals need licences and QSealC certificates [V]. Scraping is
excluded [V]. Transaction fields differ between banks behind the same aggregator [V]. The repository is
public and must not reveal which banks any user has.

## Decision

- One adapter per access route, not per bank: `src/adapters/sb1` and `src/adapters/enable-banking`.
- Both return the same normalised types from `src/core`; nothing outside an adapter knows its route.
- Bank-specific behaviour (field choice for dedup, amount sign, booking-date field, pending handling,
  consent length) is a named "profile" in the user's instance config, validated by `src/config`.
- No bank name and no bank-specific branch appears in code. Adapters never import each other.
- Adapters are read-only.
- I/O boundary: network I/O only in `src/adapters/*`, `src/actual-sync` (Actual server) and
  `src/alerts` (alert channel). Only `src/store` writes to disk; `src/config` and `src/facts` read
  their own files. Every other module is pure.

## Consequences

- Adding a bank behind an existing route is a config change, not a code change.
- Profiles need a schema and tests with synthetic data for each supported quirk.
- A new route (another aggregator or personal API) is a new adapter and a new ADR.

## Sources

- `docs/research/public-summary.md` §2 and `data/facts.json` ids `sb1.*`, `enable_banking.*`, `psd2.*`
  (checked 2026-12-05).
