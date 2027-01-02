// The handler of the two investment routes (SPEC § Investments, Investment routes; T214). It gets the entries and
// nothing else of the page's dependencies, so it cannot reach the baseline or the scenarios.

import {
  type InvestmentOverview,
  investmentOverview,
  type Investments,
  readInvestments,
} from "../investments/index.js";
import { fundPage, overviewPage } from "./investment-pages.js";
import { messagePage, notFound, type Reply } from "./pages.js";
import type { InvestmentEntryRepository, RouteName } from "./types.js";

const INVESTMENT_ROUTES = [
  "investments",
  "investment-fund",
] as const satisfies readonly RouteName[];
type InvestmentRoute = (typeof INVESTMENT_ROUTES)[number];

export function isInvestmentRoute(name: RouteName): name is InvestmentRoute {
  return INVESTMENT_ROUTES.some((route) => route === name);
}

/** The overview, or null when the amounts are too large. Only this one call may have its RangeError caught. */
function overviewOf(investments: Investments): InvestmentOverview | null {
  try {
    return investmentOverview(investments);
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** Answers one request that is past every check of the pipeline. `id` is the fund id in the path. */
export async function investmentReply(
  entries: Pick<InvestmentEntryRepository, "list">,
  route: InvestmentRoute,
  csrf: string,
  id: string,
): Promise<Reply> {
  const listed = await entries.list();
  if (!listed.ok) {
    const message = "The investments are not available.";
    return messagePage(500, "Error", message, csrf, "storage-error");
  }
  const read = readInvestments(listed.value);
  if (!read.ok) {
    const message =
      "The stored investment entries cannot be used, so no figure is shown. Nothing was changed.";
    return messagePage(500, "Error", message, csrf, "investments-error");
  }
  const investments = read.value;
  if (route === "investments") return overviewPage(csrf, investments, overviewOf(investments));
  const fund = investments.funds.find(({ fundId }) => fundId === id);
  return fund === undefined ? notFound(csrf) : fundPage(csrf, fund, overviewOf(investments));
}
