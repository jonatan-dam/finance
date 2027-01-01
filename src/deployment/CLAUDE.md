# src/deployment

Purpose: The systemd service and timer files that start the import, the push, the check and the alert command in that order, and a backup at a time of its own.
Read SPEC.md first. There is no public API and no `index.ts`: the module holds text files in `systemd/` and their tests, and no program.

## Invariants
- What a command needs for a start belongs to § Starting the command of its SPEC. The files meet it and never change it.
- Each service runs `node --disable-sigusr1` with the entry file itself: no argument, no `pnpm`, no shell.
- A command that fails never keeps a later one from running: `Wants=` and `After=`, never `Requires=`. No new try before the next planned time.
- The exit code of a command is never hidden: no `SuccessExitStatus=`, no `-` before the program.
- No file starts a restore: only a person does.
- The backup has a timer of its own, and `finance.target` never asks for it. It is `After=` every service of the sequence, and none of them is `After=` it.
- The alert command is the last one of the sequence and has no timer of its own. Without `alerts.mail_server` it gives exit code 1 at every start: that is
  meant to be seen, and no file hides it or looks at the config.
- `TimeoutStopSec=` of the import is longer than the longest time of each of its routes (DP9). A new route is added there.
- No secret in a file, an argument or the environment. The secrets stay files (ADR 0012); another way is a decision of the owner.
- A service writes only the directories that the SPEC names for it. The check and the backup have no network. No file opens a port.
- A limit is removed only when it was seen to break a command, and the SPEC then says why.
- Placeholders of the SPEC and generic names only: never a real path, user, host, address, bank or time of an installation.
- What systemd does is [V] only with the version and date of the manual that was read; else [L].

## Imports
- Nothing imports this module, and it imports no other. A test may read `package.json`, `config/example.json` and the names of the entry files.
- The tests read the files as text. They need no systemd, start no service and install nothing.
- The check by hand (SPEC § Check by hand) is done by the user of the app, never by an AI session.

Test only this module: `pnpm test -- src/deployment`
