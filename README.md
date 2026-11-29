# kehikko-inbox

**Inbox**, a module a Kehikot host frames: what the modules on this computer need from you, are
doing and have said, in one list — and where you answer, dismiss or go to each thing.

```
./run.sh                # serves on 127.0.0.1:7910 (or the next free port)
bun test && bun run typecheck && bun run check:rows
```

It used to be Notifications (`kehikot.notifications`). That id is on the host's retired list, so
this is a new module, `kehikot.inbox`, from 2.0.0.

## What it is

The host keeps ONE record of what modules report with `activity.set`: what needs the person, what
is working, what finished. Until protocol 2.79.0 only the host drew it, in its bar. This module
draws it on a kehikko instead, under the capability `inbox:person`:

- `inbox.read` — the record of the project the frame stands in, the other projects' live items,
  what the host's Next goes to, how much is in Earlier, and the muted modules.
- `inbox.log` — Earlier, a page at a time.
- `inbox.act` (seen, dismiss, forget, seen-all), `inbox.answer`, `inbox.open`, `inbox.use` — the
  person's acts. A host takes every one but `seen` only on the person's fresh press in the frame,
  so the page calls them straight from click handlers, never from an effect or a timer. A
  `declined` outcome carries the host's sentence, which the page shows.
- `kehikot.inbox` from the host: `changed` (read again) and `next` (the person pressed
  Alt+Shift+N in the host: open that item at once — allowed without a press for a few seconds —
  and highlight its row; `next: null` says "Nothing needs you").

It keeps nothing of its own and has no tools for agents: the record is the host's, and only the
person acts on it. Agents read it with the host's `read_inbox`.

On a host older than 2.79.0 none of these is answered: the page says one sentence — the Inbox is
in Kehikot's bar until Kehikot is updated — and draws nothing else.

## The page

- **Needs you** (one list across projects: urgent first, then the running modules' before those of
  modules that are not, then the longest waiting, this project's first where two press alike), **Working**,
  **Finished** (unseen, newest first; both this project first, then the others), **This project** (in
  "This kehikko", what is about the whole project), and **Earlier** (collapsed; what finished and was
  seen, then the log, paged, each row forgettable, and "Forget what is shown"). A row from another
  project names that project first. Earlier and every act over many are this project's alone, and say
  so when other projects are listed: the protocol's scopes `here` and `everywhere` are both inside one
  project.
- Every item is ONE row: a mark whose shape is its state (named in words), the place (another project's
  name first, once; never the open project's), the icon (a letter without one) and the name of who says it, the message cut to
  the width left, and a short time (the exact one on hover). For its message a row leaves
  out when it was last heard, the kehikko, the space's ancestors, the name, the words "not running", the word urgent and then its button, in that order
  (`src/fit.ts`, measured): as little as draws it whole, else as little as gives it 45% of the line. The space, another
  project's name, the icon and the time stay. The place is the host's `place` (names, never
  ids; `where` from a host before protocol 2.112.0), its kehikko said only when it is not this one. Pressing the row goes there; the
  chevron, or Right and Left, opens and closes its body: the whole text, the question, every act in
  words. One body is open at a time; Next opens the row it goes to. A draft reply is kept by its
  question while the page lives. Urgent has its own shape, and its word where it fits: never colour alone. Attention
  is amber, the same as the host bar's count.
- **A module that is not running** takes nothing back: its work can outlive its server. Its items (`quiet`,
  protocol 2.113.0) stay, with their state and every act, and say "last heard 14:05, not running", or "not
  running, may be out of date" where the host says no time: in words on the row where they fit, else as a mark
  of their own shape, and always in the tooltip, the mark's name and the opened row. A quiet working row stands
  still and can be dismissed. Any other item says when it was last heard in the opened row only.
- Earlier's rows have the place by name and the icon (protocol 2.113.0); one without has the host's words and the
  letter.
- Every string is text: never rendered as markup or a link, and no URL in one is ever opened.
- **Header** (`kehikot.header`): Show — Everything / Needs you only; Where — All projects
  (the default, id `everywhere`) / This project (`project`) / This kehikko (`here`). The module's own
  state, kept per container by the client's kept view (`state:keep`). This project and This kehikko
  leave other projects out; one line says how many things need the person there and switches to them.
- **Footer** (`kehikot.footer`): the count ("2 need you · 1 working") and **Next** beside it. A host
  that draws no footer gets the same row drawn by the page.
- **A small container** (under 96 px high): the count and the most pressing item on one pressable line.

## Files

- `manifest.ts` — id, port, capabilities, help.
- `src/inbox.ts` — the rules, pure: sections, order, folding, words, counts, the small line.
- `src/header.ts`, `src/footer.ts` — what the module declares to the host.
- `src/wire/inbox-api.ts` — the six methods over the frame's `request`, and the old-host check.
- `src/app.tsx` — the page; `src/components/parts.tsx` — rows, dots, the question card.
- `doors.ts` — the health check (no store, no MCP door).
- `kehikot.rows.json` — the header and footer per state, for `kehikot-check-rows` in CI.
