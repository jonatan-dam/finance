# Security policy

## Reporting a vulnerability

Report vulnerabilities only through GitHub's private vulnerability reporting: open the repository's
**Security** tab and choose **Report a vulnerability**.

Never report a vulnerability in a public issue, discussion or pull request.

Please include what is affected, how to reproduce it with synthetic data, and the impact you expect.

## Scope

In scope:

- Code in this repository: the ingestion service, adapters, store, loan and tax modules, sync and
  alerts.
- The development tooling in this repository: guards, hooks, runner and CI configuration.
- Anything that could leak tokens, keys or financial data, weaken read-only bank access, or let
  personal data reach this public repository.

Out of scope:

- Actual Budget, banks, aggregators, Skatteetaten and other third-party services. Report those to
  their owners.
- Individual installations; each one is run by its own owner.

## No real data here

This repository never contains real financial data, credentials, tokens, keys or personal details.
Test data is synthetic and marked `"_synthetic": true`. If you find something that looks real,
report it privately as above.
