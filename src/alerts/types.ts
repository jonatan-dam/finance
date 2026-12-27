// Types of src/alerts (SPEC.md § Public API › Alert conditions, T098).

/** One alert. `key` names its condition for the app and is never sent. `text` is one fixed line for the message. */
export type Alert = { readonly key: string; readonly text: string };

/** What one rule found. */
export type AlertConditions = {
  /** The alerts whose condition holds now, whether they were sent before or not. */
  readonly due: readonly Alert[];
  /** Keys of conditions that are over: if one of them holds again later, it is a new alert. */
  readonly over: readonly string[];
};

/** The consent of one bank: its random id, which changes at every renewal, and when it ends. */
export type ConsentEnd = { readonly id: string; readonly validUntil: Date };

/** One message to send. It holds fixed texts only: no key, id, day, amount or name. */
export type AlertMessage = { readonly subject: string; readonly lines: readonly string[] };

/** What one run has to do. */
export type AlertPlan = {
  /** One message for all alerts that were not sent before; null when there is none. */
  readonly message: AlertMessage | null;
  /** The keys to remember when the message was sent. */
  readonly keysIfSent: readonly string[];
  /** The keys to remember when there was no message, or when it was not sent. */
  readonly keysIfNotSent: readonly string[];
};
