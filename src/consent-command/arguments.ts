// The forms of the arguments (SPEC.md § Arguments, T074). A refusal never repeats an argument, because it could
// be a pasted secret.

export type ParsedArguments =
  | { readonly kind: "usage" }
  /** A valid form of `status` or `revoke`; refused until those are built. */
  | { readonly kind: "not-built" }
  | { readonly kind: "give"; readonly bankId: string };

const USAGE: ParsedArguments = { kind: "usage" };
const NOT_BUILT: ParsedArguments = { kind: "not-built" };

const isBank = (text: string | undefined): text is string =>
  text !== undefined && text !== "" && !text.startsWith("-");

export function parseArguments(args: readonly string[]): ParsedArguments {
  const [command, first, second] = args;
  switch (command) {
    case "give":
      return args.length === 2 && isBank(first) ? { kind: "give", bankId: first } : USAGE;
    case "status":
      return args.length === 1 || (args.length === 2 && first === "--check") ? NOT_BUILT : USAGE;
    case "revoke": {
      const plain = args.length === 2 && isBank(first);
      const forget = args.length === 3 && first === "--forget" && isBank(second);
      return plain || forget ? NOT_BUILT : USAGE;
    }
    default:
      return USAGE;
  }
}
