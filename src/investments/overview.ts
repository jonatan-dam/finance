// The overview of what counts (SPEC.md § Overview, T138). Computed again each time, never stored.
import type { IsoDate, Money } from "../core/index.js";
import { add, allocateByWeights, isZero, ore, subtract, sum, toOre } from "../core/index.js";
import { compareDays } from "./dates.js";
import type {
  Figure,
  FundOverview,
  GroupOverview,
  InvestmentFund,
  InvestmentMovement,
  InvestmentOverview,
  Investments,
  PartialSum,
  Share,
  ValueFigure,
} from "./types.js";

/** The whole of the shares: 100 % in hundredths of a per cent. */
const WHOLE_BASIS_POINTS = ore(10_000);

type FundFigures = Omit<FundOverview, "share">;

// ---- One fund ----

function purchasesIn(movements: readonly InvestmentMovement[]): Money[] {
  return movements.filter(({ type }) => type === "purchase").map(({ amount }) => amount);
}

/** The sum of the sales and payouts. */
function receivedIn(movements: readonly InvestmentMovement[]): Money {
  return sum(movements.filter(({ type }) => type !== "purchase").map(({ amount }) => amount));
}

/** The opening plus the purchases among these counted movements. A sale or a payout never lowers it. */
function paidInWith(
  opening: InvestmentFund["opening"],
  movements: readonly InvestmentMovement[],
): FundOverview["paidIn"] {
  const purchases = purchasesIn(movements);
  if (opening === null) {
    if (purchases.length === 0) return { known: false, reason: "not-entered" };
    return { known: true, amount: sum(purchases) };
  }
  if (opening.paidIn === null) return { known: false, reason: "opening-unknown" };
  return { known: true, amount: add(opening.paidIn, sum(purchases)) };
}

/** The value with the latest day, and the counted movements after that day. */
function valueFigure(
  { opening, values }: InvestmentFund,
  counted: readonly InvestmentMovement[],
): ValueFigure {
  const newest = values.at(-1);
  if (newest === undefined) return { known: false, reason: "no-value" };
  const { day, value } = newest;
  const later = counted.filter((m) => compareDays(m.day, day) > 0);
  return {
    known: true,
    amount: value,
    day,
    later: { count: later.length, paidIn: sum(purchasesIn(later)), received: receivedIn(later) },
    outdated: later.length > 0 || (opening !== null && compareDays(opening.day, day) > 0),
  };
}

/** Value + received − paid in, each up to and including the day of the value. */
function gainFigure(
  { opening }: InvestmentFund,
  counted: readonly InvestmentMovement[],
  value: ValueFigure,
): FundOverview["gain"] {
  if (!value.known) return { known: false, reason: "no-value" };
  if (opening !== null && compareDays(value.day, opening.day) < 0)
    return { known: false, reason: "value-before-opening" };
  const upToValue = counted.filter((m) => compareDays(m.day, value.day) <= 0);
  const paidIn = paidInWith(opening, upToValue);
  if (!paidIn.known) return paidIn;
  const gain = subtract(add(value.amount, receivedIn(upToValue)), paidIn.amount);
  return { known: true, amount: gain };
}

function fundFigures(fund: InvestmentFund): FundFigures {
  const { fundId, name, group, opening, movements } = fund;
  // Movements up to the day of the opening are part of what was entered there.
  const counted =
    opening === null ? movements : movements.filter((m) => compareDays(m.day, opening.day) > 0);
  const value = valueFigure(fund, counted);
  return {
    fundId,
    name,
    group,
    paidIn: paidInWith(opening, counted),
    received: receivedIn(counted),
    coveredByOpening: movements.length - counted.length,
    value,
    gain: gainFigure(fund, counted, value),
  };
}

// ---- Total, shares and groups ----

/** The sum over the funds that have the figure, and the ids of the others. */
function partialSum(
  funds: readonly FundFigures[],
  figureOf: (fund: FundFigures) => Figure<string>,
): PartialSum {
  const amounts: Money[] = [];
  const without: string[] = [];
  for (const fund of funds) {
    const figure = figureOf(fund);
    if (figure.known) amounts.push(figure.amount);
    else without.push(fund.fundId);
  }
  return { amount: amounts.length === 0 ? null : sum(amounts), without };
}

/** The funds with their shares of the total value, rounded by largest remainder. */
function withShares(funds: readonly FundFigures[], total: Money | null): FundOverview[] {
  // Weight 0 for a fund without a value: it gets no hundredth, changes no other share, and is never shown.
  const weights = funds.map(({ value }) => (value.known ? toOre(value.amount) : 0));
  const parts =
    total === null || isZero(total) ? null : allocateByWeights(WHOLE_BASIS_POINTS, weights);
  return funds.map((fund, index) => {
    const part = parts?.[index];
    let share: Share;
    if (!fund.value.known) share = { known: false, reason: "no-value" };
    else if (part === undefined) share = { known: false, reason: "total-zero" };
    else share = { known: true, basisPoints: toOre(part) };
    return { ...fund, share };
  });
}

/** The sum of the known shares of the funds; it is not rounded on its own. */
function groupShare(funds: readonly FundOverview[]): Share {
  const known = funds.flatMap(({ share }) => (share.known ? [share.basisPoints] : []));
  if (known.length > 0) return { known: true, basisPoints: known.reduce((a, b) => a + b, 0) };
  const reason = funds.some(({ value }) => value.known) ? "total-zero" : "no-value";
  return { known: false, reason };
}

function groupsOf(funds: readonly FundOverview[]): GroupOverview[] {
  const byGroup = new Map<string | null, FundOverview[]>();
  for (const fund of funds) {
    const members = byGroup.get(fund.group) ?? [];
    members.push(fund);
    byGroup.set(fund.group, members);
  }
  return [...byGroup].map(([group, members]) => ({
    group,
    fundIds: members.map(({ fundId }) => fundId),
    value: partialSum(members, ({ value }) => value),
    share: groupShare(members),
  }));
}

/** First and last day of the known values that are not 0. */
function valueDaysOf(
  funds: readonly FundFigures[],
): { readonly first: IsoDate; readonly last: IsoDate } | null {
  const days = funds
    .flatMap(({ value }) => (value.known && !isZero(value.amount) ? [value.day] : []))
    .sort(compareDays);
  const first = days[0];
  const last = days.at(-1);
  return first === undefined || last === undefined ? null : { first, last };
}

/** Compute the overview of what counts. */
export function investmentOverview(investments: Investments): InvestmentOverview {
  const figures = investments.funds.map(fundFigures);
  const value = partialSum(figures, (fund) => fund.value);
  const funds = withShares(figures, value.amount);
  return {
    funds,
    groups: groupsOf(funds),
    total: {
      paidIn: partialSum(figures, ({ paidIn }) => paidIn),
      received: sum(figures.map(({ received }) => received)),
      value,
      gain: partialSum(figures, ({ gain }) => gain),
      valueDays: valueDaysOf(figures),
      outdated: figures.flatMap((f) => (f.value.known && f.value.outdated ? [f.fundId] : [])),
    },
  };
}
