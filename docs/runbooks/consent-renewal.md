# Runbook: PSD2 consent renewal

## Facts

- EU regulation 2022/2360 allows account access for up to 180 days before the customer must
  authenticate again; Finanstilsynet describes this for Norway [V].
- Some banks cap consent at 90 days [L]. The length per bank is recorded in the user's bank profile.

## When

A consent ends soon or has ended. Renew before the end, so that no fetch is missed. An alert before the
end comes only when the mail settings are made and `pnpm finance:alert` is started ([alert-mail.md](alert-mail.md));
the end is always shown by `pnpm finance:consent status`.
For a bank with the adapter `sb1`, follow [sb1-personal-client.md](sb1-personal-client.md) § A new login instead.

## Never do this on the development machine

Starting the renewal, logging in to a bank, or holding a session id.

## Steps (production machine)

1. Run `pnpm finance:consent status`. It shows for each bank until when its consent is usable
   (`usable until …`, `expired on …` or `no consent`).
2. In a terminal, run `pnpm finance:consent give <bank>`, with the bank's id from the config. Finish
   the renewal once it has started: at some banks the approval ends the earlier consent at once.
3. Open the shown address in a browser and approve at the bank.
4. Paste the address of the page that the bank sends the user back to. The paste is not shown. Paste
   it nowhere else.
5. Answer which account of the bank belongs to which configured account, read the overview and
   confirm. When a link has changed, the command asks for the word `yes`: give it only when the change
   is meant.
6. Run `pnpm finance:consent status`: it shows the new end.
7. The next `pnpm finance:import` succeeds. An account that is not due yet says `skipped, not-due`;
   look again after the next run that fetches. After a gap, that run also asks for the days that were
   missed.
8. Run `pnpm finance:check`: it shows no new difference, so no account is `mismatch` that was not
   before.

## If it fails

- Check the bank's status page and the aggregator's status.
- Do not retry in a tight loop; the background-fetch limit per day still applies.
