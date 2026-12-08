# kehikko-inbox

**Inbox**, a module a Kehikot host frames: what the modules on this computer need from you, are
doing and have said, in one list — and where you go to each thing, or dismiss it. A question from an
agent or a module is answered in its conversation: the row's **Go to it** takes you there.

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
- Questions (protocol 2.120.0): a module's question is `asks` — text, never a control. The row says what · who ·
  where with a filled **Go to it** (`inbox.open`) on the line; the body holds the whole question and Dismiss.
  Items sharing `asks.thread` (one conversation) are ONE row, "3 questions", all readable inside, with one Go to
  it and one Dismiss, and count once. Only the host's own questions keep `question` and are answered here
  (`inbox.answer`): `kehikko.modules`/`retired-installed`, `kehikko.trackers`, `kehikko.notices`/`notice:<id>:<rev>`,
  by exact list and id (`answerable` in `src/inbox.ts`). On a host before 2.120.0 a module's item still carries
  `question`: it is shown as text with Go to it, never answered from here.
- `kehikot.inbox` from the host: `changed` (read again) and `next` (the person pressed
  Alt+Shift+N in the host: open that item at once — allowed without a press for a few seconds —
  and highlight its row; `next: null` says "Nothing needs you").

- `inbox.notices` and its acts (protocol 2.114.0) — the project's notice board, below. A host before it
  answers none, and the page shows no Notices section.

It keeps nothing of its own and has no tools for agents: the record is the host's, and only the
person acts on it. Agents read it with the host's `read_inbox`.

On a host older than 2.79.0 none of these is answered: the page says one sentence — the Inbox is
in Kehikot's bar until Kehikot is updated — and draws nothing else.

## The page

- **Now, by whose turn** (protocol 2.119.0, on a host that says it answers `steps.status`): **Needs you**
  (always drawn; "Nothing needs you." when empty) and **With an agent**. The record's items go in by their
  state (needs you, working); the open project's steps by the turn the host reads for each (`turnOf`: `you`,
  `agent`), with their title, whose turn by name ("waiting for you", "<agent> is on it", by the agent module's
  name as the host read it) and why. A step nobody is moving — `blocked` (an open gate, or a step before it
  not done), `idle`, `aside`, `done` — is in no group: it needs nothing from the person and nobody is doing it,
  and what it waits for is drawn by its own turn. An open decision (protocol 2.140.0: the host reads it as the
  person's turn, or as the agent its owner names) is ONE row however many steps it holds, titled by the
  decision: "decision waiting for you", or "decision for <agent>". A step whose conversation is an item already (the same agent module, the item's id or thread its
  session) is drawn as the item, once. Nothing of it is stored: it is read on the greeting, when the page is
  shown again and when the host moves `step-status` in `context.content`. "This kehikko" reads the epic it
  shows. A host that does not say it answers `steps.status`, or refuses it, gets the list below as it was.
- **Today**, folded into one line under Finished: what closed, merged and was said today — the step records'
  `said`, `state` and `link` rows since midnight (`record.read`, protocol 2.124.0) and the Inbox's own log
  entries of today — newest first, read only while it is open. "Nothing yet today." when empty. Sections
  contributed by other modules (protocol `sections`) have only the place `step` so far; the Inbox draws none
  until the protocol names a place for it.

- **Needs you** (one list across projects: urgent first, then the running modules' before those of
  modules that are not, then the longest waiting, this project's first where two press alike), **Working**,
  **This project** (in "This kehikko", what about the whole project needs you or is going on), then
  **Finished** folded into one line under all of it ("4 finished": unseen, newest first, this project
  first, the project's own among them; an agent's offer to take you somewhere stays drawn above the line),
  and **Earlier** (collapsed; what finished and was seen, then the log, paged, each row forgettable, and
  "Forget what is shown"). Unfolding Finished marks what it holds seen, and its rows stay until it is folded
  again. What finished a day ago and nobody went to leaves for Earlier on its own (`finishedLongAgo`,
  derived on read; nothing stored but the seen state). A row from another
  project names that project first. Earlier and every act over many are this project's alone, and say
  so when other projects are listed: the protocol's scopes `here` and `everywhere` are both inside one
  project.
- Every item is ONE row: a mark whose shape is its state (named in words), the place (another project's
  name first, once; never the open project's), the icon (a letter without one) and the name of who says it, the message cut to
  the width left, and a short time (the exact one on hover). For its message a row leaves
  out when it was last heard, the kehikko, the space's ancestors, the name, the words "not running", the word urgent and then its button, in that order
  (`src/fit.ts`, measured): as little as draws it whole, else as little as gives it 45% of the line. The space, another
  project's name, the icon and the time stay. The place is the host's `place` (names, never
  ids; `where` from a host before protocol 2.112.0), its kehikko said only when it is not this one. Pressing the row (or its
  chevron, or Right) opens its body, and again (or Left) closes it: the whole text, the question, every act in
  words. Nothing else: no press on a row moves the person or marks it seen. One body is open at a time; Next opens
  the row it goes to. Opening one scrolls its text into view, but never its controls to where the press was
  (`src/reveal.ts`). A draft reply is kept by its
  question while the page lives. Urgent has its own shape, and its word where it fits: never colour alone. Attention
  is amber, the same as the host bar's count.
- **Going there** (`inbox.open`) is a button in the body that says where it goes (`goingOf`): "Go to Errors on Wide
  in Portal", or "Open its page" for a change no space names, which the host opens in a module that shows pages, else
  the person's browser. An offer (`go`) keeps its own on the line. What finished is marked seen by the host on going
  there, on arriving at its place, on unfolding Finished, and by Mark as seen in the body; opening a row changes
  nothing, and the body says "not seen yet".
- **A module that is not running** takes nothing back: its work can outlive its server. Its items (`quiet`,
  protocol 2.113.0) stay, with their state and every act, and say "last heard 14:05, not running", or "not
  running, may be out of date" where the host says no time: in words on the row where they fit, else as a mark
  of their own shape, and always in the tooltip, the mark's name and the opened row. A quiet working row stands
  still and can be dismissed. Any other item says when it was last heard in the opened row only.
- **Notices**: the open project's notice board, whatever Where says ("Notices in this project" under All projects;
  This kehikko lists what is for it, and counts the rest in a line). One row a notice, as every row: its mark (stands,
  asks to be kept, kept, yours: a shape each), its author's place, the host's stamp of who, the text and how long it
  stands; opened, the whole text, what it is about, whom it is for, when it ends and what ends it earlier. A
  stale one says in words that it may be out of date. The section is open as it is first drawn only when the board
  holds a notice; after that only the person opens or closes it. Overlaps stand apart under "Seen by Kehikot now", read-only.
  Keep, Decline, End now, Reply, Write one and turning a module's notices off are each a button's press. Keep and Decline
  name the `rev` of the words drawn; a notice that reads otherwise meanwhile says "It changed, look again."
- **A proposal** (an item with `notice`) is an ordinary row of Needs you, counted as any; its body has the whole text
  from the board with Keep and Decline. Another project's board is read as such a row opens. Notices themselves are counted
  apart: "· 3 notices" in the footer, and a mark with the number on the one line of a small container.
- A space a notice names by ids is said by the names the host gave of places; by its id when none is known.
- Earlier's rows have the place by name and the icon (protocol 2.113.0); one without has the host's words and the
  letter.
- Every string is text: never rendered as markup or a link, and no URL in one is ever opened.
- **Header** (`kehikot.header`): Show — Everything / Needs you only; Where — All projects
  (the default, id `everywhere`) / This project (`project`) / This kehikko (`here`). The module's own
  state, kept per container by the client's kept view (`state:keep`). This project and This kehikko
  leave other projects out; one line says how many things need the person there and switches to them.
- **Footer** (`kehikot.footer`): the count ("2 need you · 1 working") and **Go to next** beside it, its tooltip saying where. A host
  that draws no footer gets the same row drawn by the page.
- **A small container** (under 96 px high): the count and the most pressing item on one line; a press
  reads it under the line, its question and its way there with it, and it stays the one shown until pressed again.

## Files

- `manifest.ts` — id, port, capabilities, help.
- `src/inbox.ts` — the rules, pure: sections, order, folding, words, counts, the small line.
- `src/notices.ts`, `src/components/notices.tsx` — the notice board: its words and rules, and its section.
- `src/header.ts`, `src/footer.ts` — what the module declares to the host.
- `src/wire/inbox-api.ts` — the host's methods over the frame's `request`, and the old-host check.
- `src/reveal.ts` — how far an opened row scrolls.
- `src/app.tsx` — the page; `src/components/parts.tsx` — rows, dots, the question card.
- `doors.ts` — the health check (no store, no MCP door).
- `kehikot.rows.json` — the header and footer per state, for `kehikot-check-rows` in CI.
