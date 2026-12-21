# Inbox use cases

Bindings in test/screen.test.tsx, notices.test.tsx, turns.test.tsx, dismiss.test.tsx and adopt.test.tsx drive the rendered Inbox against a simulated host. The replies feature also covers Write to… and addressing. Component tests cover sorting, filters, unavailable hosts and declined actions.

Run `bun test` as in module CI. Each feature carries its stable use case ID as a tag. All scenarios listed under it inherit that ID.

## UC-INBOX-001 [Read and act on activity](../behaviour/activity.feature)

- See only activity in Auth
- Go to two different projects
- Dismiss a request while work continues
- Manage muted modules
- Mark local work as seen
- Forget earlier activity
- Follow the host shortcut
- Read before navigating in a compact Inbox

## UC-INBOX-002 [Choose what needs attention](../behaviour/attention.feature)

- Check a quiet module before acting
- Follow an offer without marking unrelated work seen
- Unfold finished work

## UC-INBOX-003 [Undo a section dismissal](../behaviour/dismiss.feature)

- Undo in the original project

## UC-INBOX-004 [Manage project notices](../behaviour/notices.feature)

- Decide whether notices should stay
- Send a draft to the author
- Restore notices from a module
- Post a notice about project files

## UC-INBOX-005 [Keep a proposal in another project](../behaviour/proposal.feature)

- Read the board only when opening its proposal

## UC-INBOX-006 [Answering a conversation from the Inbox](../behaviour/replies.feature)

- Press a suggestion in a narrow Inbox
- Keep a declined reply until the question changes
- Write without answering
- Pick an answer with a number key
- Typing and going back never send a choice
- Composition and modified keys leave the question alone
- Two questions need an unambiguous target
- Write directly from an ordinary item

## UC-INBOX-007 [Catch up on work today](../behaviour/today.feature)

- Read the daily log on demand

## UC-INBOX-008 [Undo tracker adoption](../behaviour/tracker.feature)

- Reverse a tracker placement

## UC-INBOX-009 [Act on a request without a conversation](../behaviour/requests.feature)

- Open a review after nested adoption
- Answer a step while no agent is available
- Open an external task on a fresh press
