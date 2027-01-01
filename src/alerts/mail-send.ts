// Sends one message by e-mail (SPEC.md § Sending by e-mail, ADR 0025; T163). The only file of this module that touches the
// connection and the timers. It logs nothing, and never reads an error.
import { checkServerIdentity, rootCertificates } from "node:tls";
import { answerReader } from "./mail-answers.js";
import { conversation, QUIT } from "./mail-conversation.js";
import { type CheckedMail, checkedMail } from "./mail-input.js";
import type { AlertMail, MailConnection, MailFailure, MailIo, MailResult } from "./mail-types.js";

/** From the call of `connect` to the answer to the message, for all steps together. */
const SEND_LIMIT_MS = 60_000;
/** How long the app waits after QUIT. */
const GOODBYE_LIMIT_MS = 5_000;
/** All bytes from the server together, until the message is accepted. */
const MAX_ANSWER_BYTES = 65_536;

const SENT: MailResult = { kind: "sent" };
const failed = (reason: MailFailure): MailResult => ({ kind: "failed", reason });

/** Before `connect`, before `secureConnect`, up to the answer to the message, after QUIT, and when the result is known. */
type State = "connecting" | "securing" | "talking" | "goodbye" | "over";

/** What an error, an end or a close gives while there is no result yet. */
const BROKEN: Readonly<Record<Exclude<State, "over">, MailResult>> = {
  connecting: failed("network"),
  securing: failed("tls"),
  talking: failed("network"),
  goodbye: SENT,
};

/** Every option that the check of the certificate depends on is set here, so that no default or environment can weaken it. */
function open(mail: CheckedMail, io: MailIo): MailConnection {
  return io.connect({
    host: mail.host,
    port: mail.port,
    servername: mail.host,
    rejectUnauthorized: true,
    checkServerIdentity,
    ca: [...rootCertificates],
    minVersion: "TLSv1.2",
  });
}

function exchange(mail: CheckedMail, io: MailIo, resolve: (result: MailResult) => void): void {
  const talk = conversation(mail);
  const readPiece = answerReader();
  let state: State = "connecting";
  let connection: MailConnection | undefined;
  /** The turn whose answer the app waits for. */
  let turn = talk.next();
  let received = 0;
  /** What arrived before the check of the certificate. */
  let early = "";

  const finish = (result: MailResult): void => {
    if (state === "over") return;
    state = "over";
    clearTimeout(timer);
    connection?.destroy();
    resolve(result);
  };
  const broken = (): void => {
    if (state !== "over") finish(BROKEN[state]);
  };

  /** Reads one piece of an answer. Only called after the check of the certificate. */
  const hear = (piece: string): void => {
    if (turn.done === true) return;
    const answer = readPiece(piece);
    if (answer === "incomplete") return;
    const { accepted, reason, last } = turn.value;
    if (answer === "protocol" || (answer.moreFollowed && !last)) {
      finish(failed("protocol"));
      return;
    }
    if (!accepted.includes(answer.code)) {
      finish(failed(reason));
      return;
    }
    turn = talk.next(answer.texts);
    if (turn.done !== true) {
      if (turn.value.write !== null) connection?.write(turn.value.write, "latin1");
    } else if (turn.value === "taken") {
      state = "goodbye";
      clearTimeout(timer);
      timer = setTimeout(() => {
        finish(SENT);
      }, GOODBYE_LIMIT_MS);
      connection?.write(QUIT, "latin1");
    } else finish(failed(turn.value));
  };

  const onData = (bytes: Buffer): void => {
    if (state === "over") return;
    if (state === "goodbye") {
      finish(SENT);
      return;
    }
    received += bytes.length;
    const tooMany = received > MAX_ANSWER_BYTES;
    if (state === "talking") {
      if (tooMany) finish(failed("protocol"));
      else hear(bytes.toString("latin1"));
    } else if (!tooMany) early += bytes.toString("latin1");
  };

  /** The only way into `talking`, and only from there something is written. */
  const onSecure = (): void => {
    if (connection === undefined || (state !== "connecting" && state !== "securing")) return;
    if (!connection.authorized) {
      finish(failed("tls"));
      return;
    }
    state = "talking";
    if (received > MAX_ANSWER_BYTES) finish(failed("protocol"));
    else if (early !== "") hear(early);
  };

  let timer = setTimeout(() => {
    finish(failed("timeout"));
  }, SEND_LIMIT_MS);
  try {
    connection = open(mail, io);
    // These listeners stay, so that a late `error` event never becomes an uncaught error.
    connection.on("error", broken);
    connection.on("end", broken);
    connection.on("close", broken);
    connection.on("connect", () => {
      if (state === "connecting") state = "securing";
    });
    connection.on("secureConnect", onSecure);
    connection.on("data", onData);
  } catch {
    finish(failed("network"));
  }
}

/** Gives one message to the server, in one attempt. Never rejects. `sent` only after the server has accepted the whole message. */
export function sendAlertMail(mail: AlertMail, io: MailIo): Promise<MailResult> {
  const checked = checkedMail(mail, (size) => io.randomBytes(size));
  if (checked === null) return Promise.resolve(failed("invalid-input"));
  return new Promise((resolve) => {
    exchange(checked, io, resolve);
  });
}
