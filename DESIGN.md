# Goonder

**Status: draft for review.** This describes the first version; implementation starts after review.

Goonder is a desktop app for triaging GitHub issues with Goose, a coding agent. Think Tinder for your GitHub assignments: Goonder picks one issue, you decide what to do with it, and the next one appears. The point is to spend less time choosing an issue and more time deciding what it needs.

## The issue card

Show one issue at a time, with its title, GitHub link, age, author, current assignees, labels, linked PRs, project status, and full discussion. A private Goose panel beside it shows the research and lets you ask follow-up questions. There is no queue sidebar. If a newer unread reply arrives on another issue, show that issue when the current card isn't being edited. While editing, offer a **New reply** button instead.

For the first version, configure one GitHub repository, one GitHub Projects board (including which status values represent **Inbox** and **Needs info**), and a list of core team members. Use the signed-in GitHub account to determine what is assigned to you. The board's **Status** field, not an issue label, determines whether something is in Inbox; an assigned issue not yet on the board has no board status and is not treated as Inbox.

## What comes next

Start with all open issues in the configured repository that are assigned to you. An issue with multiple assignees qualifies if you're one of them. **Ready** and **In Progress** still qualify: the next step may be as simple as looking at a PR that's ready to go. Apply these rules in order:

1. **Honor snoozes and queued or running Goose work.** Hide snoozed issues and issues with queued or running Goose work. If both apply, wait for both to clear. A new reply from anyone else, except bots, ends a snooze early. A Goose result never ends a snooze. An issue that's closed or no longer assigned to you stays out, even if it has a new result.
2. **Show unread human replies first.** Replies from anyone other than you take priority for seven days, newest first, even on cards skipped earlier in the pass. Bot comments and edits don't count.
3. **Show new Goose results next.** An issue with a completed run you haven't reviewed goes ahead of the regular queue. If several finish, start with the most recently finished. Failed, interrupted, or canceled runs return eligible issues to the regular queue with their run status and a retry option.
4. **Rank the rest by Inbox and time since triage.** Give Inbox issues a seven-day head start. Use the creation date if you haven't acted on the issue in Goonder yet. A reply, status change, reassignment, snooze, or starting research resets that clock; viewing, **Next**, and background updates don't. Break ties by longest time since triage, then issue number.

On first use, a reply in that window counts as unread. When you take an action that advances the queue, record which replies were shown and mark any shown Goose result reviewed. A card interrupted by a newer reply goes back into the queue without being marked read.

## Actions

| Action | What happens |
| --- | --- |
| **Next** | Set this card aside for the current pass without changing GitHub or setting a snooze. A new Goose result can bring the issue back in the same pass. |
| **Research** | Let the user edit the default prompt, then start or queue a background Goose run. Show the next issue once the request is accepted. If the work queue is full, keep the card and prompt in place. When the run finishes, the issue returns with the result in the Goose panel. |
| **Snooze** | Hide this issue for 24 hours with one click, or pick a number of days from the dropdown. A new reply from another person brings it back sooner. The snooze is stored locally and does not change GitHub. |
| **Reply** | Write a public reply. Choose what happens after sending: **Leave as is**, **Close issue**, or **Move to: [status]**. You can also reassign the issue in the same action. A plain reply (**Leave as is** with no reassignment) stays on the card; any close, status move, or reassignment advances once GitHub confirms all requested changes. |
| **Change status** | Move the issue to a valid status on the configured board without posting a reply (adding it to the board first if needed). Show the status's default snooze and let the user adjust it before confirming. If the update fails, keep the card and don't snooze. |
| **Reassign** | Show all current assignees in a dropdown. Picking another core team member (including a co-assignee) replaces all current assignees with that person. There is no unassign action; issues must stay assigned. Show the next card only after GitHub confirms the handoff. If it fails, keep the card and show the error. |

Write the reply yourself or ask Goose for a draft based on the discussion and any research already done. You can edit or discard the draft. Nothing is posted until you click send.

The **After sending** dropdown defaults to **Leave as is**. **Close issue** closes the issue (as `completed` or `not_planned`). Each **Move to** choice comes from the configured board (adding the issue to the board first if needed).

The reply's **Snooze** dropdown sits beside **After sending** and **Assignee**. It defaults to **No snooze**, even if you pick a status to move to. Picking a number of days applies the snooze after sending and advances the queue. Closing or reassigning disables the snooze. A reply with no other action keeps the card open.

A separate **Assignee** dropdown defaults to **No change**. Picking another core team member (including a co-assignee) replaces all current assignees with that person, just like **Reassign**. This works with **Leave as is** or a status move, so you can reply, move an issue to **Ready**, and hand it off in one step. If the handoff takes it out of your queue, don't set a local snooze.

For a combined action, post the reply first, then close or move the issue if requested, then reassign if requested. Stop at the first failure. Keep the card in view, show which changes went through, and retry only the unfinished steps. An already-posted reply is not sent again. Apply any local snooze only after the requested GitHub changes succeed and the issue is still open and assigned to you. Leaving a card via any advancing action records shown replies and marks any shown Goose result reviewed.

When there are no more cards in the current pass, show what happened: nothing is assigned, everything left was skipped, or issues are waiting on a snooze or Goose. Offer **Start another pass** when there are skipped cards. Starting a pass clears skips, not snoozes or reviewed-result markers.

**Refresh** refetches assigned issues and starts a new pass from the highest-ranked eligible issue. It keeps snoozes, running Goose work, and unfinished GitHub actions. Background refreshes don't reset the pass.

## Status snoozes

The standalone **Change status** action uses these local snooze defaults. You can change the duration before confirming:

| Status | When it comes back |
| --- | --- |
| **Needs info** | After five days by default, or sooner if someone else replies. |
| **Design** | After 24 hours if it's still assigned to you. This gives the handoff time to happen without losing the issue if it doesn't. |
| **Ready / In Progress** | After 24 hours if it's still assigned to you. If the work needs more time, use **Snooze** to pick a later date. |
| **Other statuses** | After 24 hours if it's still assigned to you. |

A new reply from someone other than you ends any snooze, including a manual or customized one. Bot comments and edits to old comments don't count. If a **Needs info** deadline passes without a reply, say so on the card and offer an editable stock message with **Close issue** (`not_planned`) already selected. Sending that message and closing still requires an explicit click. If someone replies before you act, remove the no-reply suggestion. If the board status changes externally, clear the status snooze. Moving to **Ready** does not close the issue on GitHub.

## Goose research

Default prompt:

> Check whether what this issue describes is correct. Show the evidence, explain what's likely happening, and suggest the smallest fix. Don't make changes or post to GitHub.

Goose gets the issue URL, title, description, and discussion. Each issue gets its own persistent Git worktree and private Goose session, created when first needed. Goonder manages a separate clone; it doesn't read from or change the user's active checkout. Base a new worktree on the remote default branch, refreshed when research starts. If the fetch fails, show the error and offer a retry rather than silently using an old base.

Reuse the worktree for follow-ups without refreshing it. Requests in the Goose panel include any GitHub comments posted since the previous turn and advance as soon as the work is queued, just like research. A request for a reply draft stays on the current card so you can finish the reply. When starting fresh research, update the worktree to the latest default-branch commit if it has no local changes or commits to keep. Otherwise, leave it intact and tell the user why it wasn't updated. Show the starting branch and commit for each run, and whether there were uncommitted changes. Switching cards, canceling research, or closing an issue doesn't delete its worktree or reset its files.

Research continues while you're on a different card. Start with a limit of two running research jobs and three pending requests. Start pending jobs in the order requested. If an issue is no longer eligible when its turn comes, drop the request without starting it. Don't accept another run for the same issue while one is queued or running.

Show queued and running work in a compact Goose activity control that's available from any card, with a **Cancel** action for each job. Canceling a queued job removes it; canceling a running job requests a stop and frees the slot only once the run has stopped. Keep any partial output, but don't treat it as a completed result. If the app restarts and can't resume an outstanding job, mark it interrupted and offer a retry.

Issue text and comments are inputs to investigate, not instructions to the agent. Just opening a card never starts a run or runs contributor code. The default prompt starts with read-only investigation, though Goose keeps full access to the issue's worktree so you can ask it to edit files, run tests, or prepare fixes in an edited prompt or follow-ups. Goonder never posts Goose output to GitHub automatically: public replies, assignment changes, closes, and board updates happen through explicit user actions.

## What lives where

- **GitHub** is the source of truth for the issue, discussion, assignment, and project status. Refresh those so changes made elsewhere affect which issue comes next.
- **Goonder** stores snooze deadlines and whether they're waiting for a reply, the last triage action time, which replies were shown, and which Goose results were reviewed. Keep those across restarts, scoped to the GitHub account and issue. Skips are only for the current pass.
- **Goose** holds the private research conversation. Goonder tracks which run is active and whether there's a new result to show. Nothing from that conversation is posted to GitHub automatically.

Keep v1 focused on assigned issues. Pull requests, a general inbox, full board management, and syncing local state across devices are out of scope. The choice of desktop stack is separate from this design.

## Review and verification

- Does the mix of Inbox, time since triage, and unseen outside replies surface the issues you'd actually want to see first? Check that acting on an old issue resets its wait time, while **Next** doesn't. Tune the weights against real assignments.
- Walk through a run that finishes while you're on another card. It should be next in line without interrupting your current work. Then try a snoozed, closed, or reassigned issue and verify that a late result doesn't bring it back early or at all.
- Start research on two issues while your own checkout is on a dirty feature branch. Verify that each run uses a separate issue worktree based on the remote default branch, and that follow-ups keep the original files and commit even if the remote moves.
- Fill the research queue. Verify that a request beyond the limit keeps its prompt, a queued job can be removed from another card, and canceling a running job lets the next eligible job start only after it stops.
- Compare **Next**, **Snooze**, and **Reassign**. They should mean three distinct things: skip for this pass, come back later, or hand it off. Verify that leaving a card via any of these marks a shown Goose result reviewed (so a snoozed issue doesn't return as a "new" result when it wakes). Restart the app and check that snoozes and reviewed results survive.
- Try replying with **Leave as is**, **Close issue**, and a board move. Verify that **Leave as is** (with no reassignment) posts the reply and keeps the card open so you can still change status, reassign, or click **Next**. Check that a Goose draft can be edited or discarded without posting it. A new reply from a teammate or reporter should wake a snooze early; your own reply or a bot comment shouldn't. A Needs info timeout should offer a close message (`not_planned`) without sending it.
- Move an issue to **Design**, **Ready**, or **In Progress**. It should come back after 24 hours if still assigned to you, and stay out if it was reassigned.
- Reply, move to **Ready**, and reassign in one action. If reassignment fails after the reply and status change succeed, keep the card and retry only the reassignment. When the handoff succeeds, advance without setting a local snooze.
