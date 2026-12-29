// The forms of the arguments (SPEC.md § Arguments). A day or an amount is never one of them, and a refusal never
// repeats an argument.

export type ParsedArguments =
  | { readonly kind: "usage" }
  | { readonly kind: "show" | "payments"; readonly amounts: boolean }
  | { readonly kind: "enter"; readonly loanId: string }
  | { readonly kind: "withdraw"; readonly loanId: string };

const USAGE: ParsedArguments = { kind: "usage" };

const isLoan = (text: string | undefined): text is string =>
  text !== undefined && text !== "" && !text.startsWith("-");

export function parseArguments(args: readonly string[]): ParsedArguments {
  const [command, first] = args;
  switch (command) {
    case "show":
    case "payments":
      if (args.length === 1) return { kind: command, amounts: false };
      return args.length === 2 && first === "--show-amounts"
        ? { kind: command, amounts: true }
        : USAGE;
    case "enter":
    case "withdraw":
      return args.length === 2 && isLoan(first) ? { kind: command, loanId: first } : USAGE;
    default:
      return USAGE;
  }
}
