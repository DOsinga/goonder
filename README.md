# Goonder

Triage one GitHub issue at a time, with a private Goose conversation beside it. See [DESIGN.md](DESIGN.md) for the queue and actions.

## Run from source on macOS

You need Node.js 22.12+ or 24+, Git, the GitHub CLI, and a configured Goose installation with ACP v1 and session loading (Goose Desktop 1.51 tested).

```sh
gh auth login
gh auth refresh -s project
goose configure
npm ci
npm run dev
```

Skip the sign-in and configuration commands if they're already set up. The GitHub account needs access to the repository and project, and write access to use the triage actions. The defaults are `aaif-goose/goose` and the Goose Issues board. Change the repository, project, status names, core team, or Goose executable in **Settings**. By default Goonder uses `GOOSE_BIN` if set, then the installed Goose Desktop binary, then `goose` on PATH. Goonder uses the login shell's PATH so Goose can find tools such as `gh`.

For a built run from source, use `npm run build && npm start`. There’s no signed installer yet.

Local state and the app-managed clone/worktrees live under `~/Library/Application Support/Goonder`. Goose keeps its own session data. Goonder does not use your active checkout. It sets its own Goose sessions to Auto over ACP without changing the global Goose setting. Tools run on your machine without routine approval prompts; a worktree separates files but is not a security sandbox.

On a card with a matching local Top Goose issue session, expand **Top Goose history** in the Goose pane to read it. Goonder matches by GitHub account, repository, and issue ID. It doesn't change the original session, copy its worktree, or include that history in new prompts automatically.

## Check changes

```sh
npm run typecheck
npm test
npm run build
```

To check your installed Goose and model connection without touching GitHub, run `node tests/live-acp.mjs /Applications/Goose.app/Contents/Resources/bin/goose`.
