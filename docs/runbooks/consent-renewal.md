# Runbook: PSD2 consent renewal

## Facts

- EU regulation 2022/2360 allows account access for up to 180 days before the customer must
  authenticate again; Finanstilsynet describes this for Norway [V].
- Some banks cap consent at 90 days [L]. The length per bank is recorded in the user's bank profile.

## When

The app alerts before a consent expires (warning days are a config option). Renew before the end date
so that no fetch is missed.

## Never do this on the development machine

Starting the renewal, logging in to a bank, or holding a session id.

## Steps (production machine)

1. From the alert, note which account nickname and route (adapter) it concerns.
2. On the production machine, start the re-authorisation from the app.
3. Complete the bank's login in the browser.
4. Check that the app shows the new consent end date and that the next scheduled fetch succeeds.
5. If a gap occurred, the next fetch requests the missing period; check the balance check passes.

## If it fails

- Check the bank's status page and the aggregator's status.
- Do not retry in a tight loop; the background-fetch limit per day still applies.
