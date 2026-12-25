// The forms of the arguments (SPEC.md § Arguments, T074, T077). A refusal never repeats an argument, because it could
// be a pasted secret.

export type ParsedArguments =
  | { readonly kind: "usage" }
  | { readonly kind: "give"; readonly bankId: string }
  | { readonly kind: "status"; readonly check: boolean }
  | { readonly kind: "revoke"; readonly bankId: string }
  | { readonly kind: "forget"; readonly bankId: string };

const USAGE: ParsedArguments = { kind: "usage" };

const isBank = (text: string | undefined): text is string =>
  text !== undefined && text !== "" && !text.startsWith("-");

export function parseArguments(args: readonly string[]): ParsedArguments {
  const [command, first, second] = args;
  switch (command) {
    case "give":
      return args.length === 2 && isBank(first) ? { kind: "give", bankId: first } : USAGE;
    case "status":
      if (args.length === 1) return { kind: "status", check: false };
      return args.length === 2 && first === "--check" ? { kind: "status", check: true } : USAGE;
    case "revoke":
      if (args.length === 2 && isBank(first)) return { kind: "revoke", bankId: first };
      return args.length === 3 && first === "--forget" && isBank(second)
        ? { kind: "forget", bankId: second }
        : USAGE;
    default:
      return USAGE;
  }
}
