# ADR 0025: Alerts go by e-mail through one submission server, over TLS only

- Status: accepted (2027-01-02, owner)
- Date: 2026-12-29

## Context

The app finds out which alerts are due, but does not send them yet. Sending needs an outside host and a secret, and a message that leaves the
machine. ADR 0003 allows `src/alerts` to use the network for the alert channel, and ADR 0012 says how secrets are kept. A compromised
dependency is the most likely risk in the threat model [L] (ADR 0012). Many mail servers also offer a connection that starts without
encryption and changes to TLS later (STARTTLS); someone on the network can interfere with that first part [L].

## Decision

The owner chose the first five points on 2026-12-29. The last two were added while the spec was written [U].

- E-mail is the only channel. The app gives its message to one mail submission server, which the private instance config names.
- The connection uses TLS from the first byte, and the certificate and the host name are always checked. No setting changes that.
- There is no fallback: not to STARTTLS, plain text, another port or another server.
- The app speaks to the server with `node:tls` alone. There is no new dependency.
- The password is a secret file as in ADR 0012. The config holds only its reference.
- Every option on which the check depends is set in the code, so that no default or environment variable can turn it off. That includes the list
  of authorities, which is the one that comes with Node.js.
- An alert counts as sent only after the server has accepted the whole message. When that is not certain, it counts as not sent.

## Consequences

- The app has its own small client for the mail protocol, which must be tested without a real server.
- A server that offers only STARTTLS, uses its own certificate authority, or allows only login with OAuth cannot be used.
- An alert can come twice, when the answer of the server is lost.
- The mail provider can read the messages. They hold fixed texts only (`src/alerts/SPEC.md` § Texts).
- The list of authorities is as new as the installed Node.js.

## Sources

- `src/alerts/SPEC.md` § Sending by e-mail (T161). ADR 0003 and ADR 0012 (this repository); they stay as they are.
- Tried with Node.js 26 on 2026-12-29, with certificates made for the trial: `NODE_TLS_REJECT_UNAUTHORIZED` turns the check off when the
  option is left to its default, and not when it is set in the code [V].
- How mail servers behave: general knowledge, not looked up [L].
