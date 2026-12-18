// The two sides of an evaluation next to each other, for the compare page, its bars and the preview.

import type { LendingCheck } from "../planner/index.js";

export type Pair<T> = {
  readonly key: string;
  readonly baseline: T | undefined;
  readonly scenario: T | undefined;
};

/** The items of both sides by key: those of the baseline in order, then those only the scenario has. */
export function pairs<T>(
  baseline: readonly T[],
  scenario: readonly T[],
  keyOf: (item: T) => string,
): readonly Pair<T>[] {
  const before = new Map(baseline.map((item) => [keyOf(item), item]));
  const after = new Map(scenario.map((item) => [keyOf(item), item]));
  return [...new Set([...before.keys(), ...after.keys()])].map((key) => ({
    key,
    baseline: before.get(key),
    scenario: after.get(key),
  }));
}

export const lendingKey = ({ rule, subject }: LendingCheck): string =>
  subject === null ? rule : `${rule}.${subject}`;
