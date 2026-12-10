# Goonder

**Status: draft for review.** This describes the first version; implementation starts after review.

Goonder is a desktop app for triaging GitHub issues with Goose, a coding agent. Think Tinder for your GitHub assignments: Goonder picks one issue, you decide what to do with it, and the next one appears. The point is to spend less time choosing an issue and more time deciding what it needs.

## The issue card

Show one issue at a time, with its title, GitHub link, age, author, current assignees, project status, and full discussion. A private Goose panel beside it shows the research and lets you ask follow-up questions. There is no queue sidebar. Background updates can change what comes next, but never take away the card you're reading or editing.

For the first version, configure one GitHub repository, one GitHub Projects board, and a list of core team members. Use the signed-in GitHub account to determine what is assigned to you. The board's **Status** field, not an issue label, determines whether something is in Inbox.

## What comes next

Start with all open issues in the configured repository that are assigned to you. An issue with multiple assignees qualifies if you're one of them. Apply these rules in order:

1. **Hide issues that aren't ready for you.** Hide snoozed issues and issues Goose is working on. If both apply, wait for both to clear. An issue that's closed or no longer assigned to you stays out, even if it has a new result.
2. **Show new Goose results first.** An issue with a completed run you haven't reviewed goes ahead of the regular queue. If several finish, start with the most recently finished. Failed or interrupted runs also return to the queue with an error and a retry option; they don't silently disappear.
3. **Rank the rest by Inbox, age, and replies.** Give Inbox issues a head start and add priority as an issue ages, using its creation date rather than its last edit. Give a temporary boost when someone outside the core team replies and you haven't seen the reply yet. The signed-in user's own replies and bot comments don't count. These are boosts, not hard tiers: an old issue outside Inbox can outrank a new Inbox issue. Break ties by older creation date, then issue number.

For review: the exact weights and reply window are still open. A starting point would be a seven-day reply window and one boost per issue, so a long burst of comments doesn't crowd out everything else. On first use, a reply in that window counts as unseen. Record which replies were shown when you leave a card; a reply that arrived but wasn't shown should still count.

## Actions

| Action | What happens |
| --- | --- |
| **Next** | Set this card aside for the current pass without changing GitHub or setting a snooze. If a completed Goose result was shown, mark that result reviewed. A new result can bring the issue back in the same pass. |
| **Research** | Start a background Goose run and show the next issue once the run starts. Let the user edit the default prompt before starting. When the run finishes, the issue returns with the result in the Goose panel. |
| **Snooze** | Hide this issue for 24 hours with one click, or choose a different wake time. The snooze is stored locally and does not change GitHub. |
| **Reply** | Post a public reply and leave the issue open. Optionally change its board status too, for example to **Needs info** after asking the reporter a question. Once GitHub confirms the reply and any status change, advance. A reply alone sets the card aside for this pass; a status change also snoozes it locally for 24 hours. |
| **Close with message** | Post a public reply and close the issue. Advance once GitHub confirms both. |
| **Change status** | Choose a valid status from the configured board, for example Inbox → Design. After GitHub confirms the change, snooze the issue locally for 24 hours and show the next card. If the update fails, show the error and don't snooze. |
| **Reassign** | Show all current assignees in a dropdown. Picking another core team member replaces all current assignees with that person. Show the next card only after GitHub confirms the handoff. If it fails, keep the card and show the error. |

For **Reply** and **Close with message**, write the message yourself or ask Goose for a draft based on the discussion and any research already done. You can edit or discard the draft. Nothing is posted until you click send.

When sending a reply along with a status change or close, post the reply first. If posting fails, keep the draft and don't change the issue. If the reply posts but the second step fails, keep the card in view and offer to retry only that step. Don't send the reply again or snooze on a failed status change.

When there are no more cards in the current pass, show what happened: nothing is assigned, everything left was skipped, or issues are waiting on a snooze or Goose. Offer **Start another pass** when there are skipped cards. Starting a pass clears skips, not snoozes or reviewed-result markers.

## Goose research

Default prompt:

> Check whether what this issue describes is correct. Show the evidence, explain what's likely happening, and suggest the smallest fix. Don't make changes or post to GitHub.

Goose gets the issue URL, title, description, and discussion, plus access to the local repository for investigation. Keep a private session per issue so follow-ups pick up where the previous run left off. Research continues while you're on a different card. If the app restarts and a run can't be resumed, mark it interrupted and offer a retry. Don't start a second run for an issue that already has one going.

Issue text and comments are inputs to investigate, not instructions to the agent. Just opening a card never starts a run or runs contributor code. Research is for investigation, not implementation or publication: public replies, assignment changes, closes, and board updates happen through explicit user actions.

## What lives where

- **GitHub** is the source of truth for the issue, discussion, assignment, and project status. Refresh those so changes made elsewhere affect which issue comes next.
- **Goonder** stores snooze deadlines, which replies were shown, and which Goose results were reviewed. Keep those across restarts, scoped to the GitHub account and issue. Skips are only for the current pass.
- **Goose** holds the private research conversation. Goonder tracks which run is active and whether there's a new result to show. Nothing from that conversation is posted to GitHub automatically.

Keep v1 focused on assigned issues. Pull requests, a general inbox, full board management, and syncing local state across devices are out of scope. The choice of desktop stack is separate from this design.

## Review and verification

- Does the mix of Inbox, age, and unseen outside replies surface the issues you'd actually want to see first? Tune it against a real set of assignments before treating the weights as settled.
- Walk through a run that finishes while you're on another card. It should be next in line without interrupting your current work. Then try a snoozed, closed, or reassigned issue and verify that a late result doesn't bring it back early or at all.
- Compare **Next**, **Snooze**, and **Reassign**. They should mean three distinct things: skip for this pass, come back later, or hand it off. Restart the app and check that snoozes and reviewed results survive.
- Try a reply on its own and a reply with a move to **Needs info**. Both should leave the issue open; only the second should snooze it. Check that a Goose draft can be edited or discarded without posting it.
- Simulate GitHub write failures, including a status change or close that fails after the reply was posted. The issue should stay in front of you and a retry should not duplicate the reply.
