# Goonder

**Status: draft for review.** This describes the first version; implementation starts after review.

Goonder is a desktop app for triaging GitHub issues with Goose, a coding agent. Think Tinder for your GitHub assignments: Goonder picks one issue, you decide what to do with it, and the next one appears. The point is to spend less time choosing an issue and more time deciding what it needs.

## The issue card

Show one issue at a time, with its title, GitHub link, age, author, current assignees, project status, and full discussion. A private Goose panel beside it shows the research and lets you ask follow-up questions. There is no queue sidebar. Background updates can change what comes next, but never take away the card you're reading or editing.

For the first version, configure one GitHub repository, one GitHub Projects board, and a list of core team members. Use the signed-in GitHub account to determine what is assigned to you. The board's **Status** field, not an issue label, determines whether something is in Inbox.

## What comes next

Start with all open issues in the configured repository that are assigned to you. An issue with multiple assignees qualifies if you're one of them. **Ready** and **In Progress** still qualify: the next step may be as simple as looking at a PR that's ready to go. Apply these rules in order:

1. **Honor snoozes and running Goose sessions.** Hide snoozed issues and issues Goose is working on. If both apply, wait for both to clear. A new reply can end a **Needs info** snooze early, as described below. A Goose result never ends a snooze. An issue that's closed or no longer assigned to you stays out, even if it has a new result.
2. **Show new Goose results first.** An issue with a completed run you haven't reviewed goes ahead of the regular queue. If several finish, start with the most recently finished. Failed or interrupted runs also return to the queue with an error and a retry option; they don't silently disappear.
3. **Rank the rest by Inbox, time since triage, and replies.** Give Inbox issues a head start and add priority the longer it's been since your last triage action. Use the creation date if you haven't acted on the issue in Goonder yet. A reply, status change, reassignment, snooze, or starting research resets that clock; viewing, **Next**, and background updates don't. Give a temporary boost for an unseen reply from outside the core team. Your own replies and bot comments don't count. These are boosts, not hard tiers: a long-untouched issue outside Inbox can outrank a new Inbox issue. Break ties by longest time since triage, then issue number.

For review: the exact weights and reply window are still open. A starting point would be a seven-day reply window and one boost per issue, so a long burst of comments doesn't crowd out everything else. On first use, a reply in that window counts as unseen. Record which replies were shown when you leave a card; a reply that arrived but wasn't shown should still count.

## Actions

| Action | What happens |
| --- | --- |
| **Next** | Set this card aside for the current pass without changing GitHub or setting a snooze. If a completed Goose result was shown, mark that result reviewed. A new result can bring the issue back in the same pass. |
| **Research** | Start a background Goose run and show the next issue once the run starts. Let the user edit the default prompt before starting. When the run finishes, the issue returns with the result in the Goose panel. |
| **Snooze** | Hide this issue for 24 hours with one click, or choose a different wake time. The snooze is stored locally and does not change GitHub. |
| **Reply** | Write a public reply and pick an outcome: **Keep open**, **Needs info**, or **Close**. Keep open posts the reply and sets the card aside for this pass. Needs info posts the reply, sets the board status, and starts the Needs info snooze. Close posts the reply and closes the issue. Advance once GitHub confirms the chosen outcome. |
| **Change status** | Move the issue to a valid status on the configured board without posting a reply. Once GitHub confirms the move, apply that status's snooze and show the next card. If the update fails, show the error and don't snooze. |
| **Reassign** | Show all current assignees in a dropdown. Picking another core team member replaces all current assignees with that person. Show the next card only after GitHub confirms the handoff. If it fails, keep the card and show the error. |

Write the reply yourself or ask Goose for a draft based on the discussion and any research already done. You can edit or discard the draft. Nothing is posted until you click send.

When sending a reply along with a status change or close, post the reply first. If posting fails, keep the draft and don't change the issue. If the reply posts but the second step fails, keep the card in view and offer to retry only that step. Don't send the reply again or snooze on a failed status change.

When there are no more cards in the current pass, show what happened: nothing is assigned, everything left was skipped, or issues are waiting on a snooze or Goose. Offer **Start another pass** when there are skipped cards. Starting a pass clears skips, not snoozes or reviewed-result markers.

## Status snoozes

Both **Reply → Needs info** and **Change status** use these local snoozes after GitHub confirms the status update:

| Status | When it comes back |
| --- | --- |
| **Needs info** | On a new reply from outside the core team or after five days, whichever comes first. Only replies after the request count; your own replies and bot comments don't. |
| **Design** | After 24 hours if it's still assigned to you. This gives the handoff time to happen without losing the issue if it doesn't. |
| **Ready / In Progress** | After 24 hours if it's still assigned to you. If the work needs more time, use **Snooze** to pick a later date. |
| **Other statuses** | After 24 hours if it's still assigned to you. |

If **Needs info** wakes after five days without a reply, say so on the card and offer an editable stock message with **Close** already selected in the reply composer. Sending that message and closing still requires an explicit click. If an outside reply arrives before you act, show it instead of offering the no-reply close by default. A normal snooze set with **Snooze** lasts until its chosen time; replies only break the **Needs info** wait.

## Goose research

Default prompt:

> Check whether what this issue describes is correct. Show the evidence, explain what's likely happening, and suggest the smallest fix. Don't make changes or post to GitHub.

Goose gets the issue URL, title, description, and discussion, plus access to the local repository for investigation. Keep a private session per issue so follow-ups pick up where the previous run left off. Research continues while you're on a different card. If the app restarts and a run can't be resumed, mark it interrupted and offer a retry. Don't start a second run for an issue that already has one going.

Issue text and comments are inputs to investigate, not instructions to the agent. Just opening a card never starts a run or runs contributor code. Research is for investigation, not implementation or publication: public replies, assignment changes, closes, and board updates happen through explicit user actions.

## What lives where

- **GitHub** is the source of truth for the issue, discussion, assignment, and project status. Refresh those so changes made elsewhere affect which issue comes next.
- **Goonder** stores snooze deadlines and whether they're waiting for a reply, the last triage action time, which replies were shown, and which Goose results were reviewed. Keep those across restarts, scoped to the GitHub account and issue. Skips are only for the current pass.
- **Goose** holds the private research conversation. Goonder tracks which run is active and whether there's a new result to show. Nothing from that conversation is posted to GitHub automatically.

Keep v1 focused on assigned issues. Pull requests, a general inbox, full board management, and syncing local state across devices are out of scope. The choice of desktop stack is separate from this design.

## Review and verification

- Does the mix of Inbox, time since triage, and unseen outside replies surface the issues you'd actually want to see first? Check that acting on an old issue resets its wait time, while **Next** doesn't. Tune the weights against real assignments.
- Walk through a run that finishes while you're on another card. It should be next in line without interrupting your current work. Then try a snoozed, closed, or reassigned issue and verify that a late result doesn't bring it back early or at all.
- Compare **Next**, **Snooze**, and **Reassign**. They should mean three distinct things: skip for this pass, come back later, or hand it off. Restart the app and check that snoozes and reviewed results survive.
- Try all three reply outcomes. **Keep open** doesn't snooze, **Needs info** waits for a qualifying reply or five days, and **Close** leaves the queue. Check that an outside reply wakes Needs info early, a core-team reply doesn't, and a timeout offers a close message without sending it. Check that a Goose draft can be edited or discarded without posting it.
- Move an issue to **Design**, **Ready**, or **In Progress**. It should come back after 24 hours if still assigned to you, and stay out if it was reassigned.
- Simulate GitHub write failures, including a status change or close that fails after the reply was posted. The issue should stay in front of you and a retry should not duplicate the reply.
