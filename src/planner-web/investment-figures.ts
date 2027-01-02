// The texts of the investment pages (SPEC § Investments, Texts for figures and Shares and bars; T214). Every number
// comes from src/investments and is only formatted here. A figure that is not known always has its reason as text.

import { type Money, ZERO } from "../core/index.js";
import type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentOverview,
  PartialSum,
  Share,
} from "../investments/index.js";
import { formatGain, formatMoney, formatShare, NBSP, shareDigits } from "./format.js";

/** A figure as the page shows it. `path` is the last part of its `data-figure`. */
export type ShownFigure = {
  readonly path: string;
  readonly heading: string;
  readonly text: string;
  /** True for a known amount; false for a day, a share and a reason. */
  readonly isAmount: boolean;
};

/** A mark as the page shows it. `path` is the last part of its `data-mark`. */
export type ShownMark = { readonly path: string; readonly text: string };

/** A share as the page shows it. `path` is its `data-bar`; `width` is null when the share is not known. */
export type ShownShare = {
  readonly path: string;
  readonly text: string;
  readonly width: string | null;
};

// ---- Reasons ----

/** Every reason for which a figure of the type `F` is not known, each with its text. */
type Reasons<F> = Readonly<
  Record<Extract<F, { readonly known: false; readonly reason: string }>["reason"], string>
>;

const OPENING_UNKNOWN = "Unknown: what was paid in for the opening holding is not entered";
const NO_VALUE = "Unknown: no value is entered";
const UNKNOWN_FOR_ALL = "Unknown for every fund";

const PAID_IN_REASONS: Reasons<FundOverview["paidIn"]> = {
  "opening-unknown": OPENING_UNKNOWN,
  "not-entered": "Unknown: no purchase and no opening holding is entered",
};
const GAIN_REASONS: Reasons<FundOverview["gain"]> = {
  "opening-unknown": OPENING_UNKNOWN,
  "not-entered": "Unknown: no purchase or opening holding up to the day of the value is entered",
  "no-value": NO_VALUE,
  "value-before-opening": "Unknown: the newest value is from before the day of the opening holding",
};
const VALUE_REASONS: Reasons<FundOverview["value"]> = { "no-value": NO_VALUE };
const SHARE_REASONS: Reasons<Share> = {
  "no-value": NO_VALUE,
  "total-zero": "No share: the total value is zero",
};

// ---- Figures ----

type Format = (amount: Money) => string;

function amountFigure<Reason extends string>(
  path: string,
  heading: string,
  figure: Figure<Reason>,
  reasons: Readonly<Record<Reason, string>>,
  format: Format = formatMoney,
): ShownFigure {
  const text = figure.known ? format(figure.amount) : reasons[figure.reason];
  return { path, heading, text, isAmount: figure.known };
}

/** `value` is the value of the fund or group that has the share; null when it is not known. */
function shareText(share: Share, value: Money | null): string {
  if (!share.known) return SHARE_REASONS[share.reason];
  // A share that was rounded down to 0 must not look like no value at all. No value is below 0.
  if (share.basisPoints === 0 && value !== null && value !== ZERO)
    return `less than ${formatShare(1)}`;
  return formatShare(share.basisPoints);
}

const fundShareText = ({ share, value }: FundOverview): string =>
  shareText(share, value.known ? value.amount : null);

/** The six figures of a fund, in the order of both pages. */
export function fundFigures(fund: FundOverview): readonly ShownFigure[] {
  const { paidIn, received, value, gain } = fund;
  return [
    amountFigure("paidIn", "Paid in", paidIn, PAID_IN_REASONS),
    { path: "received", heading: "Received", text: formatMoney(received), isAmount: true },
    amountFigure("value", "Value", value, VALUE_REASONS),
    {
      path: "day",
      heading: "Day of the value",
      text: value.known ? value.day : VALUE_REASONS[value.reason],
      isAmount: false,
    },
    amountFigure("gain", "Gain or loss", gain, GAIN_REASONS, formatGain),
    {
      path: "share",
      heading: "Share of the total value",
      text: fundShareText(fund),
      isAmount: false,
    },
  ];
}

// ---- Marks ----

const movements = (count: number): string =>
  `${String(count)} ${count === 1 ? "movement" : "movements"}`;

/** The marks of a fund, in the order of the SPEC. */
export function fundMarks({ gain, value, coveredByOpening }: FundOverview): readonly ShownMark[] {
  const marks: ShownMark[] = [];
  if (!gain.known && gain.reason === "value-before-opening")
    marks.push({
      path: "before-opening",
      text: "Outdated value. It is from before the day of the opening holding.",
    });
  if (value.known && value.later.count > 0) {
    const { count, paidIn, received } = value.later;
    marks.push({
      path: "later",
      text: `Outdated value. ${movements(count)} after its day: paid in ${formatMoney(paidIn)}, received ${formatMoney(received)}. The value and the gain or loss do not include this.`,
    });
  }
  if (coveredByOpening > 0)
    marks.push({
      path: "covered",
      text: `${movements(coveredByOpening)} on or before the day of the opening holding: part of it, and not counted again.`,
    });
  return marks;
}

/** Gives the names of the funds with some ids, in the order of the ids. */
function namesIn({ funds }: InvestmentOverview): (ids: readonly string[]) => string {
  const names = new Map(funds.map(({ fundId, name }) => [fundId, name]));
  return (ids) =>
    ids
      .map((id) => {
        const name = names.get(id);
        if (name === undefined) throw new Error("a fund of a sum is not in the overview");
        return name;
      })
      .join(", ");
}

/** A figure of the total with its own marks. */
export type TotalFigure = { readonly figure: ShownFigure; readonly marks: readonly ShownMark[] };

/** The four figures of the total, each with its marks. */
export function totalFigures(overview: InvestmentOverview): readonly TotalFigure[] {
  const { paidIn, received, value, gain, valueDays, outdated } = overview.total;
  const names = namesIn(overview);
  const sumFigure = (
    path: string,
    heading: string,
    { amount, without }: PartialSum,
    format: Format = formatMoney,
  ): TotalFigure => ({
    figure: {
      path,
      heading,
      text: amount === null ? UNKNOWN_FOR_ALL : format(amount),
      isAmount: amount !== null,
    },
    marks:
      amount === null || without.length === 0
        ? []
        : [{ path: `${path}.without`, text: `Without: ${names(without)}.` }],
  });

  const valueMarks: ShownMark[] = [];
  if (valueDays !== null) {
    const { first, last } = valueDays;
    const text =
      first === last
        ? `Value on ${first}.`
        : `Values from ${first} to ${last}, added up as they are.`;
    valueMarks.push({ path: "value.days", text });
  }
  if (outdated.length > 0)
    valueMarks.push({ path: "value.outdated", text: `Outdated: ${names(outdated)}.` });
  const worth = sumFigure("value", "Value", value);

  return [
    sumFigure("paidIn", "Paid in", paidIn),
    {
      figure: {
        path: "received",
        heading: "Received",
        text: formatMoney(received),
        isAmount: true,
      },
      marks: [],
    },
    { ...worth, marks: [...worth.marks, ...valueMarks] },
    sumFigure("gain", "Gain or loss", gain, formatGain),
  ];
}

// ---- Shares ----

export const SHARES_NOTE = `Shares of the total value. A full bar is 100${NBSP}%.`;

/** The share as the width of its bar, without zeros at the end: `85.53%`, `100%`, `0%`. */
function shareWidth(share: Share): string | null {
  if (!share.known) return null;
  const { whole, decimals } = shareDigits(share.basisPoints);
  const shown = decimals.replace(/0+$/, "");
  return shown === "" ? `${whole}%` : `${whole}.${shown}%`;
}

/** The share of each fund, in the order of the overview. */
export function fundShares({ funds }: InvestmentOverview): readonly ShownShare[] {
  return funds.map((fund) => ({
    path: `funds.${fund.fundId}`,
    text: `${fund.name}: ${fundShareText(fund)}`,
    width: shareWidth(fund.share),
  }));
}

/** The share of each group; none when no fund has a group, since that would repeat the total. */
export function groupShares(overview: InvestmentOverview): readonly ShownShare[] {
  const { groups } = overview;
  if (groups.every(({ group }) => group === null)) return [];
  const names = namesIn(overview);
  const text = ({ group, share, value: { amount, without } }: GroupOverview): string => {
    const shown = `${group ?? "Funds without a group"}: ${shareText(share, amount)}`;
    if (!share.known || amount === null) return shown;
    const left = without.length === 0 ? "" : `, without ${names(without)}`;
    return `${shown}, value ${formatMoney(amount)}${left}`;
  };
  return groups.map((group, n) => ({
    path: `groups.${String(n)}`,
    text: text(group),
    width: shareWidth(group.share),
  }));
}
