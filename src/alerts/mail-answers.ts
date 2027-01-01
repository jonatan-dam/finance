// Reads the answers of the mail server (SPEC.md § Sending by e-mail › Conversation, Form of an answer, T163). Pure.

/** One complete answer. */
export type Answer = {
  readonly code: string;
  /** What each line holds after the code and the `-` or space. */
  readonly texts: readonly string[];
  /** Whether the piece that completed the answer held more bytes after it. */
  readonly moreFollowed: boolean;
};

/** A line without its LF. The text can hold any byte, also a CR. */
const LINE_PATTERN = /^([2-5][0-9]{2})(?:([ -])([\s\S]*))?\r$/;

/** Returns a function that takes the next piece, as latin1 text, and gives the answer that it completes. */
export function answerReader(): (piece: string) => Answer | "incomplete" | "protocol" {
  /** The start of a line whose LF has not arrived. */
  let partial = "";
  /** The lines so far of an answer that is not complete. */
  let texts: string[] = [];
  let answerCode: string | undefined;

  return (piece) => {
    let start = 0;
    for (;;) {
      const lineFeed = piece.indexOf("\n", start);
      if (lineFeed === -1) {
        partial += piece.slice(start);
        return "incomplete";
      }
      const match = LINE_PATTERN.exec(partial + piece.slice(start, lineFeed));
      partial = "";
      start = lineFeed + 1;
      if (match === null) return "protocol";
      const [, code = "", separator, text = ""] = match;
      if (answerCode !== undefined && code !== answerCode) return "protocol";
      answerCode = code;
      texts.push(text);
      if (separator === "-") continue;

      const answer = { code, texts, moreFollowed: start < piece.length };
      texts = [];
      answerCode = undefined;
      return answer;
    }
  };
}
