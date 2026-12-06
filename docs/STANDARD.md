<!-- Shared engineering standard, from https://github.com/dylannlaw/engineering-standard. Don't edit a copy of this file: change it there, then update copies with `node scripts/check-standard.mjs <repo> --sync`. -->

# The engineering standard

This is the working agreement every repository that follows the standard shares, for any person or AI agent making a change. It needs no particular tool or agent.

A repository's own `AGENTS.md` adds what is specific to it: what the project is, its source-of-truth docs, its stack rules, its verify command, the docs it keeps and anything unusual about its releases. **Where the two differ, the repository's `AGENTS.md` wins.** `standard.json` at the repository root names its commands and sensitive paths.

## The flow

```
request
  │
  ▼
1. Read      docs/README.md → the source-of-truth docs AGENTS.md names → the code and its tests
2. Triage    trivial · routine · planned
3. Plan      docs/plans/<name>.md                  (planned lane only)
4. Build     the smallest change that meets the plan
5. Verify    commands.verify in standard.json + look at what you changed
6. Document  README.md and every doc whose subject changed
7. Record    docs/changes/YYYY-MM-DD-<name>.md + one line in docs/README.md
8. PR        template checklist · CI green · review · merge
```

## 1. Read the history first

Before you design or write anything, in this order:

1. `docs/README.md`: the index of plans, change notes and research. They record what was tried, what was decided and why, and the known limits.
2. The product or design docs that the repository's `AGENTS.md` names as the source of truth.
3. The code you will change, and its tests.

If an idea was rejected before, don't bring it back without a new reason, and write that reason down. If the request conflicts with an earlier decision, stop and raise it; don't silently pick a side.

## 2. Triage

Decide how much process the change needs:

| Lane | When | What it needs |
|---|---|---|
| **Trivial** | A typo or copy edit, one file, no logic change, a dependency bump with green CI | Do it and verify. No plan, no change note. |
| **Routine** | Code that follows an existing pattern, a few files, nothing sensitive | Build, verify, change note. |
| **Planned** | What the repository's `AGENTS.md` lists as "more than a small fix", **or** anything under `sensitivePaths` in `standard.json`, **or** CI, release, signing, security or schema changes, **or** a new framework, language, database or host | A plan first, then build, verify, a review of the whole diff, change note. |

When in doubt, pick the heavier lane. A change never moves to a lighter lane once it touches a sensitive path.

## 3. Plan it in `docs/` before you build

In the planned lane, copy `docs/plans/TEMPLATE.md` to `docs/plans/<short-name>.md` (no date: a plan is a living file). State the goal, the options considered and the one picked, the files you expect to change, and how you will verify it. Get it approved if a person is available, then build.

When the work ships, mark the plan **approved and implemented**, link its change note, and say where the implementation differs.

## 4. Make the change

- **Smallest change that meets the plan.** One logical change; don't refactor or "improve" unrelated code in the same change.
- **Reuse before you write.** Look for an existing function, component, type or helper first, and follow the patterns of the code around you. Don't copy blocks: extract shared code once it repeats.
- **Follow the repository's rules** in its `AGENTS.md`: where content, tokens, translations, settings and schemas live.
- **Treat all external input as untrusted** (requests, deep links, files, API responses, environment variables), and validate it at the edge.
- **Secrets never go in code, logs, tests, docs or the client.** Use obvious fakes in tests.
- **Migrations:** never edit one that already exists; add a new one.
- **New settings or environment variables** are documented before they are used.
- **Keep dependencies few.** Adding one needs a line in the change note saying why nothing existing would do.
- **Install the latest version.** When you add or upgrade a package, library, tool, runtime or GitHub Action, use the latest stable release, not a version remembered from training data or copied from an old example. Look it up in the registry first (for example `npm view <package> version`, `pip index versions <package>`, or the project's releases page) and install it explicitly (`pnpm add <package>@latest`). No pre-releases (alpha, beta, rc, canary) unless the plan says why.
  - **Runtimes and toolchains** (Node.js, Python, Go, Java, Xcode, ...): use the newest long-term-support line when the runtime has one, otherwise the newest stable release. For example Node 26, the active LTS in December 2026, not Node 20 or 22. Check the runtime's release schedule rather than assuming. Set the version in one place the tools read (`engines` in `package.json`, `.nvmrc`, `.python-version`, `.tool-versions`) and have CI read it from there, instead of repeating it in each workflow. A new project starts on the newest line; an existing one moves up as its own change.
  - If the latest version doesn't work with the rest of the stack (a peer dependency, the runtime version, a breaking change you can't take now), use the newest version that does, and say in the change note which version you picked and why.
  - For a new major version, read its changelog or migration guide before upgrading, and treat it as its own change.
  - Commit the lockfile, so everyone and CI install exactly what was tested.

## 5. Verify

Run the repository's verify command (`commands.verify` in `standard.json`; it runs what CI runs) and fix everything it reports. Then check what you changed:

- **Logic:** add or update tests next to the code, including the failure paths. Tests never need the network, a real account, a device or production data.
- **UI:** look at it (`commands.uiCheck` or the steps in `AGENTS.md`). Type checks and tests don't prove a screen looks right.
- **What you couldn't check** (a real device, production data, a deploy preview) goes in the change note. Never claim something was verified if it wasn't.

## 6. Update the docs in the same change

Documentation is part of the change, not a follow-up.

- **`README.md`: always check it**, and update it when anything it describes changes. It describes how things are now; it isn't a changelog.
- **The other docs the repository's `AGENTS.md` lists**, when their subject changes.
- **Plans** in `docs/plans/`: mark them implemented, or note where the build departed from them.

## 7. Write a change note in `docs/changes/`

Every change that isn't trivial gets `docs/changes/YYYY-MM-DD-<short-name>.md`, from `docs/changes/TEMPLATE.md`:

- **Summary**: what changed, in a sentence or two.
- **Why**: the problem or request, and the plan if there is one.
- **Design**: how it works, and the options you considered but didn't pick, with the reason.
- **Files**: what was added or changed.
- **Docs updated**: which docs changed, or why none applied.
- **Verified / not verified**: what you tested and what's still open.
- **Follow-ups**: known gaps or ideas for later.

Then add a line to the index in `docs/README.md`, newest first. History is append-only: if a later change replaces an earlier decision, say so in the new note and add a "Superseded by" line to the old one. Don't delete the old note.

Research, audits and comparisons also live in `docs/` (for example `docs/research/`). Nothing about how or why something was built should exist only in a chat, a PR comment or someone's head.

## 8. Open the pull request

- One logical change per PR, on a branch, never straight to the default branch.
- Fill in the checklist in `.github/pull_request_template.md`.
- Commit messages: `type(scope): summary` (`feat`, `fix`, `docs`, `test`, `chore`, `refactor`).
- Never commit secrets, `.env` files, signing keys, database dumps or real user data.

## Rules of thumb

- If it isn't in `docs/`, it didn't happen. A decision made in a chat is copied into a note in the same change.
- Run deterministic tools (formatters, linters, tests) as commands. Read their output only when they fail.
- The README describes now; change notes describe then.
