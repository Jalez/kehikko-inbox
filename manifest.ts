import { MANIFEST_KIND, PROTOCOL, manifestSchema, type Manifest } from 'kehikot-module-protocol'
import pkg from './package.json'

/**
 * A new id, not `kehikot.notifications`: that one is on the host's retired list, so every app
 * already took its containers away and an older app would retire anything with it again.
 */
export const ID = 'kehikot.inbox'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * Where this module would like to answer: the port Notifications had, which no module on the
 * host's list uses. A preference, not a promise: `serves()` moves to the next free port when
 * something else has it, and rewrites the registration to match.
 */
export const PREFERRED_PORT = 7910

/**
 * What this module says about itself when a host asks.
 *
 * The record is the HOST's: what modules report with `activity.set`, kept per project. This
 * module keeps nothing of its own. It reads that record (`inbox.read`, `inbox.log`) and, on the
 * person's press, acts on it for them (`inbox.act`, `inbox.answer` for the host's own questions only since
 * protocol 2.120.0, `inbox.open`, `inbox.use`) and the
 * project's notice board (`inbox.notices` and its acts, protocol 2.114.0) — all under `inbox:person` (protocol 2.79.0). `state:keep` is for the kept view: the header's
 * two switches and the scroll position, per container.
 */
export const MANIFEST: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  protocol: PROTOCOL,
  id: ID,
  name: 'Inbox',
  /* A key of the protocol's module icons, never a path or a URL. */
  icon: 'lucide:inbox',
  version: VERSION,
  tags: ['agents'],
  summary: 'What the modules need from you, are doing and have said — go to each one, or dismiss it.',
  guidance:
    'The Inbox on this kehikko shows the person what modules reported with activity.set: what needs them, ' +
    'what is working and what finished. Only the person acts on it. To put something in it, report it ' +
    'from your module; to read it, use the host’s own read_inbox tool.',
  entry: '/app',
  /* The container's scope says what it shows, by the one rule every module goes by: This computer is every
     project, Project is this one, Space is the open space and every space under it, at any depth. */
  modes: [
    { id: 'inbox', label: 'Inbox', scope: 'machine', scopeSays: 'what needs you, is working and finished in every project on this computer' },
    { id: 'inbox-project', label: 'Inbox', scope: 'project', scopeSays: 'what needs you, is working and finished in this project' },
    { id: 'inbox-space', label: 'Inbox', scope: 'epic', scopeSays: 'what needs you, is working and finished in the open space and every space under it' },
  ],
  extensions: { emits: [], consumes: [] },
  reacts: [],
  partless: 'The Inbox shows a space and everything under it, at any depth, as its container’s scope says; it is not about one space’s parts.',
  help: {
    summary: 'What the modules need from you, are doing and have said, in one list.',
    sections: [
      {
        title: 'Reading it',
        points: [
          'Needs you comes first, across all your projects, urgent before the longest waiting; it says so when nothing needs you. Then what is with an agent, each row naming the agent that is on it. A decision your plan waits on is one row under Needs you.',
          'The steps of this project are in the same groups, by whose turn Kehikot says each is. A step nobody is moving — not started, waiting for another step or a gate, set aside or done — is not among them.',
          'Finished is one folded line under them, and Today another: what closed, merged and was said today. Press it to read it.',
          'Each item is one row: its state, where, who, what and when. One from another project names that project first. Press a row to read all of it there, and again to close it.',
          'An item stays when its module is not running: the row says so and when it was last heard, as it may be out of date. It goes when the module says so, or when you dismiss it.',
          'Earlier holds what closed. Open it to see the log, and forget what you no longer want there.',
        ],
      },
      {
        title: 'Acting on it',
        points: [
          'Reading a row moves you nowhere and leaves it as it is. Its Go to button goes to where it happened and says where that is; a finished one is then seen, as with Mark as seen.',
          'A question from an agent or a module is answered in its conversation: Go to it takes you there, to the question where its program allows. One conversation’s questions are one row, all readable inside. Kehikot’s own questions (uninstall a retired module, keep a notice) are still answered here.',
          'The X dismisses a row; it comes back only if it changes. An opened row can dismiss all its module has in the list. Undo stands at the top until the next one.',
          'Go to next in the footer goes to the next thing that needs you, and says where when you point at it. Alt+Shift+N goes to the next from anywhere.',
        ],
      },
      {
        title: 'Notices',
        points: [
          'Notices is this project’s notice board: what agent sessions, modules and you say is true there now. They warn and block nothing, make no sound and are not counted as needing you.',
          'Press one to read all of it: what it is about, whom it is for, until when, and whether it may be out of date. End it, keep it, or reply to the session that posted it.',
          'An agent may ask you to keep one. That is an item in Needs you, with Keep and Decline; if it changed since you read it, nothing is kept until you look again.',
          'Write one posts your own, after showing what the sessions are told. Turn off a module’s notices from one of them; the foot of Notices turns them on again.',
        ],
      },
      {
        title: 'Choosing what it shows',
        points: [
          'The header switches between everything and only what needs you, and between all projects, this project and this kehikko.',
          'Stop showing a module from its row; the foot of the list shows it again.',
        ],
      },
    ],
  },
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    /* `epics:read` and `steps:read` (protocol 2.119.0, 2.124.0): whose turn the open project's steps are
       (`steps.status`) and today's rows of their records (`record.read`), read and never kept. */
    uses: ['inbox:person', 'state:keep', 'epics:read', 'steps:read'],
    /* Framed with `allow-same-origin`, so the page's own calls to its server are same-origin and
       need no permissive CORS header. It keeps nothing. */
    storage: true,
  },
  health: '/healthz',
})
