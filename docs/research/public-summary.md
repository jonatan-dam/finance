# Research summary (public)

Background research for a self-hosted personal-finance overview for Norway. Sources were checked on
2026-12-05 unless marked. Labels: [V] primary source, [L] likely, [U] unverified, [?] unknown.
Labels are copied from the research and are never upgraded without a dated primary source.
Machine-readable values live in `data/facts.json` and `data/tax/<year>.json`. Not financial advice.

## 1. Architecture

- A small ingestion service pulls transactions and balances from banks, stores raw responses,
  deduplicates, turns pending items into booked ones, matches transfers between the user's own
  accounts and checks computed balances against bank balances daily. It pushes clean transactions to
  a self-hosted **Actual Budget** through `@actual-app/api`. It runs at most about 4 times a day.
- Loan and tax modules live inside the service. Budget income is the net salary actually received;
  the tax model is a forecast and a check, not a source of budget money.
- Alternatives considered: Actual alone with its built-in bank sync (manual sync, no reconciliation);
  a fully custom budget app (months of work). Effort estimates are guesses [U].

## 2. Bank access

- **SpareBank 1 "Personlig klient"**: customers register a personal client on SpareBank 1's developer
  portal and log in with OAuth plus BankID [V]. Access token 10 minutes, refresh token 365 days [V,
  read 2026-12-29; tutorials of 2024 said 30]; whether refresh rolls forward indefinitely [?].
  Documented APIs: Accounts, Transactions, Transfer [V]. The tokens can also transfer money, and no
  read-only scope is documented [L]. Normally 60 requests an hour for each API [L]. Loans [?].
  Sandbox [?]. Developer terms on automatic calls, history depth [?].
- **Enable Banking** (PSD2 aggregator): free "restricted mode" for accounts you link yourself; terms
  limit production use to evaluation or personal use of private individuals [V, terms updated
  2026-01-09]. Registered AISP supervised by FIN-FSA [V]. Tokens are signed with the app owner's own
  RSA key [V]. Most banks allow about 4 background fetches a day [V]. Transaction fields vary by bank
  [V]. A "Mock ASPSP" test bank with synthetic data exists [V]. Coverage and consent length per bank [?].
- **Consent**: EU regulation 2022/2360 gives 180-day access, described for Norway by Finanstilsynet [V];
  some banks cap it at 90 days [L].
- Banks' own PSD2 portals are open only to licensed providers with QSealC certificates [V], so a private
  person goes through an aggregator or a bank's personal-client API.
- **Scraping is excluded**: BankID is personal under the banks' terms (HR-2022-1752-A) [V].
- PSD3/PSR: published April 2026; applies around 2028 in the EU, later in Norway [L].

## 3. Debt data

- **Lånekassen** (student loans): its account-information API is restricted [V]; a private person cannot
  call it [L]. Monthly bills due on the 5th, 15th or 25th, paid to account 7694.05.20300 with a constant
  KID [V]. Floating rate 4.707 % (Nov–Dec 2026) and 4.784 % (Jan–Feb 2027) [V, volatile], set six times
  a year (five cheapest mortgages minus 0.15 points). Interest accrues daily on the actual balance [L].
- **Mortgages**: usually no API route; balance, rate and interest are entered by hand [L].
- **Gjeldsregisteret** covers unsecured debt only, not mortgages or student loans [V].
- The pre-filled tax return carries year-end debt and the year's interest per lender [L]: use it for the
  yearly reconciliation.

## 4. Tax (resident employee)

- 2026 rules are adopted [V]; 2027 values are a proposal [V] with budget-deal changes [L], vote reported
  for 2026-12-14 [U]. See `data/tax/`.
- Withholding is spread over 10.5 months [V]. Table withholding adjusts to pay; percentage withholding is
  fixed [V]. The tax card estimates interest from two years earlier times a factor (×1.23 for 2025,
  ×0.91 for 2026) [V].
- Interest is deducted from ordinary income only, at 22 % (18.5 % in the Finnmark/Nord-Troms zone) [V].
- Skatteetaten's APIs are closed to private people [V]. Its `trekktabell` Java library is the best local
  reference [V] but has no licence file [V]: never vendor it. Its withholding tables in text format are
  for testing payroll systems [V]; reuse terms [?], so they are fetched with a checksum, not committed.
- Many third-party calculators use stale rates [V by observation].

## 5. Budget engine

- YNAB-style envelope budgeting with rollover is supported by Actual [V]. Actual has no automatic credit
  card payment category [V]. End-to-end encryption does not cover bank-sync secrets on the server [V].
  API keys can be scoped to one budget [V]. Enable Banking sync merged 2026-05-11, experimental [V].
- Firefly III's author says YNAB-style zero-based budgeting is not possible there [V].

## 6. Hosting and security

- Options: a small cloud VM (e.g. an ARM instance in an EU region), a home mini PC, an EU VPS, or the
  user's own machine (syncs only while it is on). Example list prices are in `data/facts.json`.
- Threat model: the most likely risk is a compromised dependency. Mitigations: no public exposure (VPN
  only), read-only scopes, encrypted tokens and keys, no financial data in logs, encrypted off-site
  backups, pinned dependencies, automatic OS security updates.

## 7. Legal (not legal advice)

- Providing account-information services needs a licence in Norway [V]; using a licensed provider or a
  bank's own customer API for yourself should not [L].
- GDPR's household exemption covers purely personal processing [V].
