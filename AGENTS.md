<!--
    GENERATED FILE — DO NOT EDIT.

    Source of truth: guidelines/PROJECT.md in the singularity superproject, plus apps/pmd-online/CLAUDE.md
    Regenerate:      pnpm run agents:generate   (from the superproject)
    Staleness gate:  pnpm run agents:check

    This is a SEPARATE REPOSITORY, and AGENTS.md discovery stops at its .git —
    so the superproject's copy never reaches an agent working here. That is why
    the shared rules are duplicated into this file rather than linked.
-->

# Singularity Monorepo

## This file is the agent instructions, for every agent

**`guidelines/PROJECT.md` is the single source of truth.** Two files point at
it, one per coding agent, and only one of them is hand-written:

| File | Read by | What it is |
|---|---|---|
| `CLAUDE.md` | Claude Code | One line: `@guidelines/PROJECT.md` — resolved at load time |
| `AGENTS.md` | Codex | **Generated** full copy — `pnpm run agents:generate` |

Editing `AGENTS.md` is always wrong; the next regeneration discards it. Change
this file, then regenerate. `pnpm run agents:check` fails when the copy is
stale, and runs in both `.githooks/pre-push` and `verify.yml`, so the drift is
caught rather than discovered months later by an agent working from an old rule.

**Codex does not resolve pointers, and it never reads `CLAUDE.md`.** Measured
against `codex-cli 0.154.0` with `codex debug prompt-input`, which renders the
model-visible prompt without calling a model: a root `AGENTS.md` holding the
full text reaches the model; the line `@guidelines/PROJECT.md` is passed through
verbatim, unresolved; a "see `guidelines/PROJECT.md`" pointer likewise; and with
no `AGENTS.md` at all, none of this document reaches Codex even though
`CLAUDE.md` is sitting next to it. Hence a generated copy — a pointer file is
worse than no file, because it looks handled. (A symlink also works, and was
still rejected: Windows checkouts without `core.symlinks` materialise it as a
text file containing the target path, which is the pointer case that fails.)
**Discovery stops at the enclosing git root, and that makes submodules the hard
case.** `AGENTS.md` loads from the working directory and every ancestor — the
same shape as `CLAUDE.md`, and the reason the runner mounts the repository root
rather than the job's subdirectory — but only *until it reaches a `.git`*.
Measured: from `apps/sub/deep` in a plain tree, all four nested `AGENTS.md`
files load; make `apps/sub` its own repository and the two above it vanish, and
with no `AGENTS.md` inside it the agent gets **nothing at all**. Every submodule
here is exactly that case, so a Codex job whose workdir is `apps/api-time`,
`apps/pmd-online` or an apexbio repo sees none of this file, mounted
superproject or not. **Each submodule needs its own `AGENTS.md` carrying the
shared rules, not just its app-specific ones** — those are separate
repositories, so it has to be done there.

**Those copies are meant to regenerate themselves**, once the staged
`deploy/github/sync-submodule-agents-md.yml` is installed with its trigger
moved to `main`; until then, regenerate them by hand in each submodule. When a
push to `main` changes this file or the generator, that workflow regenerates
each
submodule's copy on its `main` and merges it there, and the ordinary pointer
bump records it here. Between the two, every checkout's submodule copy is stale
and that is expected: `agents:check` in `.githooks/pre-push` (and in
`verify.yml`) only *warns* about a stale submodule copy, unless the push itself
changes this file, `AGENTS.md` or the generator. Then it fails, and
`pnpm run agents:generate` is the fix — it rewrites the submodules' working
trees too; there is no need to commit them there by hand. "The push itself"
means its commits that are not already on `origin/main`
(`scripts/agents-md-push-gate.mjs`): a branch that merged or was rebased onto
`main` inherits main's change to this file, and that only warns. (2026-09-28:
stale copies after #552 and #563 refused the fleet runner's publish of two
unrelated agent branches, and were fixed by hand three times. 2026-10-12: jobs
#2743 and #2769 were refused the same way for a change they had merged in.)

**Codex truncates this document at 32 KiB, silently.** Same measurement:
`project_doc_max_bytes` defaults to 32768, `AGENTS.md` is ~41 KiB, and the
instruction block simply ends mid-sentence — no warning, no marker. What gets
cut is everything from the pnpm-workspace isolation rules onward: the lane
boundaries, the fleet pointer, and every prod-access rule. **Any Codex
invocation against this repo must pass `-c project_doc_max_bytes=131072`** (or
set it in `~/.codex/config.toml`; Codex has no per-repo config, so it cannot be
committed here). That number is `CODEX_DOC_BUDGET_BYTES` in
`scripts/generate-agents-md.mjs`, and `pnpm run agents:check` fails if the
generated file ever outgrows it — so the file and the flag cannot drift apart
without something going red. **The fleet runner passes it on every Codex job**
(`apps/fleet-runner/src/drivers/codex.ts`, `PROJECT_DOC_MAX_BYTES`) rather than
relying on that config file, because an agent container's `CODEX_HOME` is a
mounted directory holding one auth file — an operator's `~/.codex/config.toml`
reaches none of those jobs. Until 2026-09-16 it did not, so every fleet Codex
agent had been reading the first 32 KiB of this document and nothing below it.

**When something really is driver-specific, mark it — do not fork the
document.** Two markers are honoured:

```markdown
<!-- claude-only -->
Dropped from AGENTS.md. For things a Codex agent cannot act on at all.
<!-- /claude-only -->

<!-- codex-only -->
Kept in AGENTS.md. Visible to Claude in this file — the marker says to skip it.
<!-- /codex-only -->
```

Each marker must be alone on its line. Markers inside a fenced code block — the
one above, for instance — are text, not markers.

A marked exception survives editing; a second copy of the document with small
differences does not. Mistyped or unbalanced markers fail the generator rather
than silently truncating the output.

## Architecture
- **Type**: Monorepo (Turborepo)
- **Primary Requirement**: WCAG 2.2 AA compliance

## Applications

### apps/tt-budget
Budget management application
- Angular zoneless architecture
- WCAG AA compliant, accessibility-first
- Primary application

### apps/pmd-online
Video game application
- Angular zoneless architecture
- Game-specific patterns

### apps/pmd-world
Zosma, pmd-online's world relay (`@singularity/pmd-world`; pmd-online
`docs/design/50-zosma-world-server.md`)
- **The one server in pmd-online's live loop.** pmd-online's rule is "no
  backend in the live session loop": parties, dungeons, tables, spars and the
  café are peer-to-peer (Trystero), and api-time answers requests but relays
  nothing between players. pmd-world is the exception. It holds the public
  worlds of up to 50 players, so a change here reaches every player in town at
  once. If it is down, the game falls back to P2P parties.
- Plain Node 22 + `ws` + zod: no NestJS, no database, nothing at rest. It
  relays presence, Quick Chat and emotes within a room and simulates nothing;
  the wire is `libs/pmd-contracts/src/world.ts`, shared with the client.
- In-tree, not a submodule, so a protocol change is one pull request with no
  pointer bump. One process owns its worlds (one replica, `Recreate`, region
  `eu`), which is why it is not an api-time module.
- Deploy: `Dockerfile.pmd-world.prod`, the `pmd-world` entry in
  `deploy/registry.yaml` (`world.pmd-online.com`), and the image workflow
  `.github/workflows/build-pmd-world.yml` (installed; its staged copy is
  `deploy/github/build-pmd-world.yml`). It builds an image only when the relay,
  its Dockerfile or the wire it imports from `libs/pmd-contracts` changes,
  because every image is a proposed deploy that restarts every player in town.
  Read `apps/pmd-world/README.md` before changing it.

### apps/mediabot
Local-first video production desk (Electron + Angular + Python GPU sidecar)
- Transcript-driven editing: transcribe narration locally, cut by striking
  words, render with ffmpeg
- Beat-synced assembly for music videos (supersedes the former
  `apps/beat-editor`, whose CLI now ships as `mediabot-ai`)
- **Not a web app.** It runs on the user's machine and owns ffmpeg, the GPU
  and the filesystem; the renderer is sandboxed and reaches all of it through
  one typed IPC contract (`apps/mediabot/shared/bridge.ts`). Read
  `apps/mediabot/CLAUDE.md` before changing anything under it.

### apps/brobot, apps/brobot-admin-ui, apps/brobot-client
The Twitch bot (`bro_____bot`), its admin site and its streamer-side desktop
client — three submodules, all being rebuilt in place from their 2022–2023
code (NestJS 9 + Prisma, Angular 15 + Material, an iohook Node client). The
charter, the target architecture, the Pokémon-transfer rules between brobot
and pmd-online, and the ticket map are in
[`guidelines/brobot/migration-plan.md`](../../guidelines/brobot/migration-plan.md). All three
rewrites have landed and all three are workspace members; the comment in
`pnpm-workspace.yaml` records when each negation came off.
- `apps/brobot` — NestJS API + Twitch chat/EventSub bot. Target: NestJS 11,
  MikroORM + Postgres (no Prisma), Hetzner instead of AWS EC2/RDS.
- `apps/brobot-admin-ui` — the public site and admin controls (Angular 21
  zoneless on `libs/ngx-ui`; a workspace member since ticket U1): commands
  and their switches, the Pokémon leaderboard, team search, the last battles,
  and the OBS stream overlay. Server-side features only. Read
  `apps/brobot-admin-ui/CLAUDE.md` before changing it.
- `apps/brobot-client` — a Windows 11 tray app on the streamer's machine
  (Electron + Angular 21 on `libs/ngx-ui`, the same shape as mediabot; a
  workspace member since ticket C1). Executes `!chatban` / `!voiceban` by
  blocking Enter and muting the microphone through a PowerShell shim. Read
  `apps/brobot-client/CLAUDE.md` before changing it.

## Git Submodules

This repo uses git submodules (`apps/api-time`, `apps/pmd-online`). After cloning, run:

```bash
git submodule update --init --recursive
```

The `postinstall` script (runs on every `pnpm install`) automatically configures
three git settings so submodules stay in sync without you having to think about it,
plus one that tells the fleet which branch work merges into:

```bash
git config push.recurseSubmodules on-demand   # push submodule commits before the parent
git config submodule.recurse true             # auto git submodule update on checkout/switch/pull/reset
git config fetch.recurseSubmodules on-demand  # fetch submodule commits a pulled superproject commit references
git config fleet.integrationBranch main       # fleet agent worktrees are cut from this branch and their PRs target it
```

(If you're not using pnpm, run those manually once per clone.)

Work merges into `main`, the repository's default branch, since the branching
cutover on 2026-09-29. [`workflow/branching-model.md`](../../guidelines/workflow/branching-model.md)
is the as-built record, and the release train it replaced is
[`workflow/release-train.md`](../../guidelines/workflow/release-train.md), superseded.
`fleet.integrationBranch` is set anyway: when it is unset, the runner falls back
to the train's old integration branch whenever that still exists on origin, and
it stays there, frozen, until its deletion, due on 2026-10-13. The fleet runner
resolves the integration branch once per repository
and uses the same answer for cutting an agent's worktree, counting its
commits, and targeting its pull request — a configured branch that is
missing from origin fails the job loudly rather than falling back.
Submodules are left unconfigured on purpose: their integration branch is
their own `main`, which the runner resolves from origin's default.

**What this buys you: you normally do NOT need to run anything after a `git pull`
or branch switch.** `submodule.recurse=true` makes `git checkout`/`switch`/`pull`/
`reset` advance your submodule working trees to whatever pointer the branch
records — so the stale-checkout drift (` M apps/<submodule>` in `git status`
right after a pull) doesn't happen.

Two things to know:

- **These only act on *initialized/active* submodules.** A collaborator who only
  initialized the submodules they have access to (e.g. the apexbio lane) will have
  *their* submodules auto-synced, and git will never try to fetch/update the
  submodules they can't access — so this is safe under partial-access checkouts.
- **The one case still needing a manual command: a *newly added* submodule.**
  `submodule.recurse` updates existing submodules but does not *initialize* new
  ones. When the repo gains a submodule (or on a fresh clone), run once:
  ```bash
  git submodule update --init --recursive
  ```

### Two valid submodule states, and why `git checkout main` surprises you

A submodule has two legitimate states, and they conflict. Knowing which you
want is the whole trick.

**Pinned (detached HEAD)** — `pnpm run submodules:pinned`. The working tree sits
at the exact SHA the parent commit records. Detached HEAD here is *normal, not
an error*: that is how git pins a submodule. This is what you want for repos you
merely consume (the apexbio lane), and it is what CI and a fresh clone get.

**Tracking (`on main`, current)** — `pnpm run submodules:sync`. Every submodule
is fast-forwarded to its real `origin/main`. This is what you want for repos you
actively work on (`api-time`, `pmd-online`).

Two gotchas that cost real time:

1. **`git checkout main` inside a submodule does NOT update it.** It moves to
   your *local* `main` ref, which is whatever it was at your last pull in that
   submodule — often hundreds of commits stale. It neither fetches nor
   fast-forwards. `submodules:sync` does `fetch` + `checkout main` +
   `merge --ff-only`, which is what people mean when they say "switch to main".

2. **Tracking is not a stable state.** `submodule.recurse=true` (set by
   postinstall) means any `git checkout`, `switch`, `pull`, or `reset` in the
   *parent* snaps every submodule back to the recorded pointer. That is the
   reproducibility guarantee doing its job, not a bug — but it does mean
   "I put them all on main" gets silently undone by ordinary work.

After `submodules:sync`, expect ` M apps/<submodule>` in the parent for anything
whose main has moved past the recorded pointer. That drift is expected and, per
the pointer policy below, usually not worth committing.

### Reading `git status` drift on a submodule

If you see ` M apps/<submodule>` after a pull, it's almost always a *stale
checkout* (your working tree is behind the pointer the branch records), NOT a
change to commit. Check the direction — `git diff <submodule>` — and:

- recorded pointer is **newer** → stale checkout: `git submodule update --init --recursive`. **Do not commit.**
- you **deliberately** moved that submodule to a new commit you want recorded →
  then (and only then) `git add <submodule>` + commit the pointer bump.

## Development Standards

1. **Accessibility First**: All UI must be WCAG 2.2 AA compliant
2. **Component Patterns**: Use Angular Aria directives from `guidelines/frontend/a11y/angular-aria/`
3. **Code Standards**: Follow `guidelines/frontend/angular-guides/`
4. **Testing**: Keyboard navigation and screen reader support required
5. **Architecture**: Use zoneless Angular patterns

## Definition of Done (all apps and libs)

Work is not done — and must not be reported as done — until every
applicable check passes. Run them from the app/lib you changed:

1. **Lint**: `pnpm exec eslint .` (or `pnpm run lint` at the repo root via
   turbo). Typecheck and tests do NOT catch unused imports/identifiers —
   lint is the only gate for refactor orphans, and CI runs it.
2. **Typecheck**: `pnpm exec tsc --noEmit -p <tsconfig>` for **every** project
   the app declares, not just the one holding `src/`. A `tsconfig.app.json`
   typically `exclude`s `**/*.spec.ts`, so it checks none of your test code and
   none of the vitest configs — running only that one and calling it green is
   how a broken spec suite reaches `main`. For api-time that is both:
   ```bash
   pnpm exec tsc --noEmit -p apps/api-time/tsconfig.app.json
   pnpm exec tsc --noEmit -p apps/api-time/tsconfig.spec.json
   ```
   Both are gated in `verify.yml`. If a check is red on code you did not
   touch, fix it or say so — do not shim around it. A baseline nobody can get
   to zero is a baseline everybody learns to ignore.

   **No lib build is needed first.** api-time and fleet-runner typecheck
   `@singularity/contracts` (and api-time `@singularity/pmd-contracts`) from
   the libs' `src/`, through `paths` in their `tsconfig.json`. Until
   2026-09-27 they read the compiled `dist/`, which that command never
   rebuilds. So every pull that changed contracts produced dozens of false
   `has no exported member` errors. Emitting (`tsconfig.build.json`) and the
   test runners still load `dist/`, because that is what runs. After changing
   a lib, run `pnpm --filter <lib> run build` before you trust a test result.
3. **Unit tests**: the app's full suite (`pnpm run test`), not just the
   specs you edited.

   **One exception, pmd-online (owner, 2026-09-28).** A pmd-online PR that
   stays inside ONE feature folder may be verified with that folder's specs
   (`ng test --watch=false --include='<folder>/**/*.spec.ts'` — a directory
   glob; a single-file `--include` misleads the compiler, see
   `apps/pmd-online/CLAUDE.md`). Run the full suite when the PR touches
   `src/app/shared`, `src/testing`, configs, a lib, or the lockfile, or spans
   folders. The pointer-bump gate still runs the full suite before anything
   reaches `main`; order-dependent failures (specs share module state) and
   the combat-replay goldens surface there.
4. **Integration tests**, when the change touches DI wiring (a new constructor
   dependency, a module's `imports`/`providers`), an entity, or a migration:
   `pnpm --filter @singularity/api-time run test:integration`. It spins its own
   Postgres via testcontainers and takes ~25s.

   This is **not** in any push-time gate — `verify.yml` deliberately leaves
   integration and Playwright as deploy-time gates, and that trade is documented
   in its header. The consequence is that a break here is invisible until a
   deploy, and it will block that deploy.

   Typecheck and unit tests cannot cover it: **a DI break is a runtime failure.**
   On 2026-09-03 `AdminAuditInterceptor` gained a constructor dependency, and
   the one integration spec that instantiates a controller decorated with it
   was not updated. Lint, both typechecks and 610 unit tests stayed green; the
   backend deploy on 2026-09-04 was the first thing to notice. Production
   wiring was never wrong — only the test module was — which is precisely the
   kind of staleness nothing else looks at.

5. **E2E**: if the app has an e2e suite, run it. Note each app's e2e
   working-directory requirements (see the app's own CLAUDE.md).
   **Fleet agent jobs are exempt and must skip this step.** E2E runs in CI at
   deploy time, where it gates the deploy. An unattended job that runs
   Playwright spends minutes of wall clock and the operator's subscription
   quota to reproduce a result CI produces anyway — job #39 ran the full
   pmd-online suite twice for a one-character copy change. The runner appends
   this exemption as a system prompt; this line exists so the two agree, because
   an agent reading a checklist that contradicts its instructions follows the
   checklist.
6. **Accessibility (UI changes)**: WCAG 2.2 AA — keyboard operability,
   focus visibility, roles/names, contrast. New interactive patterns use
   Angular Aria; verify keyboard + screen-reader paths, not just pointer.
7. **Honest reporting**: if any check fails or was skipped, say so
   explicitly — never describe partially-verified work as done.
8. **Verify what you are pushing, not what is on disk.** See below.

App-specific checklists (extra validators, probe scripts, directory
gotchas) live in each app's own `CLAUDE.md`.

### A green build proves nothing about an untracked file

Every check above reads the **working tree**. CI reads the **commit**. A file
you created and never `git add`ed is in the first and not the second, so it
compiles locally and does not exist in CI — and because `git commit -a` only
stages *tracked* files, it is silently left behind by the very command that
looks like it takes everything.

That is not hypothetical: on 2026-08-14 the board page's rewrite went to `main`
without the five new files it imports. Lint, typecheck, `ng build` and
`pnpm run build:client-time` had all passed locally. `main` was red on arrival
and the first thing to notice was a failed prod deploy.

So before pushing:

```bash
git status --porcelain   # empty means the tree IS the commit
```

If that is empty, the checks you just ran apply to what you are pushing. If it
shows `??` lines under `apps/` or `libs/`, they do not.

Two things enforce this now:

- **`.githooks/pre-push`** refuses a push with untracked `.ts`/`.html`/`.scss`/
  `.json` under `apps/` or `libs/`, then typechecks the frontends whose sources
  the push touches (~3s each). Installed by `postinstall` via
  `core.hooksPath`; run it once by hand on an existing clone:
  ```bash
  git config core.hooksPath .githooks
  ```
  Bypass with `git push --no-verify`, or skip only the typecheck with
  `SKIP_TYPECHECK=1 git push`.
- **`verify.yml`** typechecks every frontend on push to `main`, not just
  pmd-online. Before 2026-08-14 `client-time`, `tt-budget` and `tt-marketing`
  were in no push-time gate at all — `pr-checks.yml` has its trigger disabled
  and `deploy-frontends.yml` is `workflow_dispatch`, so the first automated
  check a client-time change met was the deploy that shipped it.

**Agents**: the same applies inside a worktree. `git add -A` (not `-a`) before
committing, and report `git status --porcelain` output in the handoff.

### CI is metered — verify locally, and mean it when you push

Singularity exhausted its 2,000-minute monthly GitHub Actions allowance on
2026-09-14 and is metered from then on. **Verify locally; do not label a PR
`ci`, and do not merge to `main`, until the work is final.** Every job is
billed rounded *up* to the minute. Every push to `main` starts Verify and the
path-filtered checks, and every submodule merge a gated pointer bump. There is
no release PR to re-check any more: work merges straight to `main` (since
2026-09-29), and the `ci` label is how a work PR asks for its full check. The per-event cost table, and what the 2026-09-14 trigger changes and
the cutover removed, are in
[`guidelines/workflow/actions-minutes.md`](../../guidelines/workflow/actions-minutes.md).

Since 2026-09-23 the spend is **capped at $15/month on top of the free
allowance — about 125 billed minutes a day, deploys included** — and the account
refuses every workflow, deploys too, once it is reached. The plan that fits
under it, and what each lever is worth, is
[`guidelines/workflow/actions-budget-2026-09.md`](../../guidelines/workflow/actions-budget-2026-09.md).

## Flaky tests

A test that fails intermittently gets **fixed, not managed around**. The
order of operations is fixed, and skipping ahead in it is how a real bug gets
laundered as "flaky":

1. **Assume your change caused it.** A test that was green until your diff is
   guilty-until-proven-innocent, however unrelated it looks.
2. **Up to three attempts at a real fix.** A real fix removes the source of
   nondeterminism: an un-awaited promise, a wall-clock dependence, an order
   dependence between tests, sensitivity to host CPU or network. The
   following are NOT fixes and are not acceptable at this stage: widening
   tolerances or timeouts to make the assertion easier, mocking away the
   behavior under test, `skip`, `retry` annotations, or deleting the
   assertion.
3. **Only after those attempts, re-run to confirm flake.** If it passes on
   re-run, say plainly in the report/PR that the test is suspected flaky,
   what was attempted, and why the root cause was not found — a green from a
   re-run is a data point, not an exoneration.
4. **Two inconsistent re-runs in a row means stop and ask.** For a fleet
   agent that is a `FLEET_ASK`; for a person, it is a ticket. Nobody merges
   over a test that is still coin-flipping.

A change that makes a test *deterministic* (removing an environment
dependence while asserting the same behavior) is a real fix under rule 2. A
change that makes a test *forgiving* is rule 2's counterfeit — reviewers
should read any "the test was flaky, not my change" commit with exactly that
distinction in mind.

## Commit messages

No `Co-Authored-By` trailer, no AI attribution, no "generated with" line — in
commit messages or pull request bodies. The history is the repo owner's work
under their name, and the trailer is noise in `log` and `blame`. This applies
to commits made by fleet agents too; the runner appends it as a system prompt.

## Migrations — never hand-write one

`mikro-orm migration:create` does **not** diff your entities against the live
database. It diffs them against
`apps/api-time/src/migrations/.snapshot-<db>.json`, a generated file the ORM
maintains and which only advances when *you* run the migration commands.

That makes a hand-written migration actively harmful, not merely unconventional:

1. You write the SQL by hand and it applies cleanly — the column now exists.
2. The snapshot never learned about it.
3. The next `migration:create` still believes the column is missing and emits
   the same `ALTER` again.
4. `migration:up` dies with `column "x" of relation "y" already exists`, and
   every migration after it in the batch is blocked.

That is a real incident, not a hypothetical — it happened on 2026-08-14 with
`fleet_machine.workspaces`.

So:

- **Change the entity, then ask the operator to run
  `pnpm exec mikro-orm migration:create`.** Nobody else generates migrations,
  and nothing generates them in CI.
- **Commit the generated migration and the updated `.snapshot-*.json`
  together.** The snapshot is what makes the next migration correct; leaving it
  behind reproduces the same bug for the next person.
- **Agents must never create a migration file.** Change the entity, run the
  checks, and say in the handoff that a migration is required. **This is
  enforced, not requested**, at two layers: agent containers hold no GitHub
  push credential (read-only at most, since job #176), so only the fleet
  runner can publish an agent branch — and the runner refuses to push one
  whose diff touches `src/migrations/**` or a `.snapshot-*` file, reporting
  `BLOCKED — OPERATOR FLOW REQUIRED` at the top of the job summary with the
  commits left on the local branch to inspect. Job #105 wrote one anyway on
  2026-08-29 and it happened to be correct; correct-by-luck is not the
  property the rule protects, and a reviewer cannot tell the two apart. Job
  #176 (2026-09-02) then pushed one itself, through the push token containers
  were given at the time, 94 seconds before the runner's refusal ran — which
  is why the credential is gone and why a refusal that finds its branch
  already on `origin` now shouts `THE REFUSAL CAME TOO LATE` instead of
  claiming the commits are local.

### Read every generated `up()` before applying it

`migration:create` sweeps in whatever else it thinks has drifted. Some of that
drift is *phantom* — statements that are already applied and reappear anyway
because the entity metadata and what Postgres reports back disagree. Two such
statements (`llm_chat_message.cost_dollars`, `financial_category_cap.
alert_threshold`) have been regenerated into multiple migrations without ever
settling.

Applying them again is harmless but pointless; the danger is that real,
unwanted changes hide in the same noise. Grep every generated `up()` for tables
your feature does not touch, and delete what does not belong.

### Run `migration:up` BEFORE you commit, not after

The six steps are in that order for a reason that is invisible until you skip
it. `migration:create` writes the snapshot from **entity metadata**;
`migration:up` rewrites it from the **database**. The two disagree about
representation — not about schema:

| after `create` | after `up` |
|---|---|
| `"type": "serial"`, `precision: null` | `"type": "int4"`, `precision: 32` |
| `"timestamptz"` | `"timestamptz(6)"` |

Measured 2026-09-03 on a one-column migration: committing straight after
`create` would have landed a **12,682-line snapshot rewrite** — 177 columns and
155 timestamps re-serialised — on a pull request whose real change was two
`ALTER` statements. Running `up` first reduced it to the 29 lines the new column
actually needs.

The churn is cosmetic, so nothing breaks visibly. What breaks is everything
downstream: the snapshot is the single baseline every future migration diffs
against, and a wholesale rewrite conflicts with any other branch touching it,
which is precisely the failure "One pending migration at a time" exists to
prevent.

So: **create → read the `up()` → up → commit → push.** Never
`create → commit`. And never hand-edit either file to tidy the diff — the
generator's output IS the contract, and a hand-tuned snapshot is a baseline that
matches no tool.

### One pending migration at a time

The snapshot is a single file, so it is also the serialization point. Two
branches that each generate a migration both diff from the same baseline and
then both rewrite that one file. Git will merge the JSON without complaint and
produce a baseline matching neither branch; the second migration to be applied
re-emits an `ALTER` the first already ran, and `migration:up` fails exactly as
above. **A migration cannot be developed concurrently with another migration.**

Three things enforce this, at three different moments:

- **At merge** — `apps/api-time/.github/workflows/migration-guard.yml` fails any
  PR touching `src/migrations/**` whose snapshot was generated from a baseline
  `main` has since moved past, and any PR adding more than one migration. It is
  path-filtered, so it costs a runner only when migrations actually change —
  which is why it survives the standing rule that PRs do not run CI.
  A rebase alone does **not** fix a stale snapshot: the ORM diffs against the
  file, not the database, so the migration has to be deleted and regenerated.
- **At run time** — `migration.create` and `migration.up` are both `danger`
  capabilities, so the fleet gives them the same lease
  (`svc:<machine>:migration`) and a second one queues rather than racing.
  `awaiting_approval` holds leases, so an unapproved migration keeps blocking.
- **By hand** — answer "what is actually applied here, and what is waiting" with
  the read-only `migration.status` capability (`migration:list` +
  `migration:pending` + `schema:update --dump`). That is the question you cannot
  otherwise answer once several tickets have merged.

All three run **inside the `dev-api-time` container**, not on the host:
`apps/api-time/.env.development` is docker `env_file` format and is *not*
shell-sourceable (unquoted values containing `(` and `*&` make `.` fail), and
the ORM config resolves the RDS CA bundle relative to `process.cwd()`. The
container has both already, and `/workspace` is a bind mount of this checkout,
so anything generated lands in the real working tree. They call
`node_modules/.bin/mikro-orm` directly rather than `pnpm exec`, which triggers a
workspace install and prepends ~10s of postinstall noise to every job log.

### Migrations under fleet automation

Schema changes are gated exactly like deploys: **no migration runs without
explicit approval.** The consequences are worth stating, because they shape how
work gets queued.

- **Agents change entities; they never generate or apply migrations.** The
  runner appends this as a system prompt on every agent job. An agent that
  generated one inside its worktree would advance the snapshot on a branch that
  is later squashed, leaving `main` with a stale baseline — the same bug, harder
  to see.
- **Run `migration:create` in your own checkout, not an agent worktree**, for
  the same reason.
- **`migration.create` prints the generated `up()` into the job log.** The log
  lives in the control plane, so the diff is reviewable from a phone before
  `migration.up` is approved — and a log you have to scroll past is a better
  place for a diff than a file you might not open.
- **A chain blocked on a migration stays blocked, and that is correct.**
  Dependents wait for `succeeded`, and if the migration ends in any other
  terminal state they are cascade-cancelled rather than run against a schema
  that never changed. The failure mode is not lost work, it is *silence* — so
  the fleet board surfaces a "Waiting on you" section above everything else,
  with the number of jobs stuck behind each unapproved job.

## Lane Ownership and Multi-Team Architecture

This repo hosts multiple products. To let teams ship independently without
stepping on each other, the repo is split into **lanes**, with enforcement
via **git submodules + repo-level GitHub permissions** rather than path-level
CODEOWNERS gating.

### Why submodules instead of CODEOWNERS

This repo is on a GitHub plan that does not enforce branch protection on
private repos (the Settings → Branches page shows the "not enforced"
warning). That means CODEOWNERS is a hint, not a gate — anyone with Write
access can push anywhere. Submodules sidestep this: each lane lives in its
own GitHub repo, the lane owner has Admin on that repo, and they have only
**Read** on this parent monorepo. They literally cannot push code to
anything outside their submodule.

### Lanes

| Lane | Storage | Owner role on singularity | Owner role on submodules |
|---|---|---|---|
| Tahatime | Some paths in singularity directly + `apps/api-time`, `apps/pmd-online` (submodules) + `infra/tahatime/` (gitignored) | `@brother-bill` (Admin) | `@brother-bill` (Admin) |
| Apexbio | Three submodules: `apps/apexbio`, `apps/apexbio-api`, `libs/apexbio-contracts` + `infra/apexbio/` (gitignored) | `@APEXBIO67` (Read) | `@APEXBIO67` (Admin) |

`@APEXBIO67` having only Read on singularity is the load-bearing
permission. It means:
- They cannot push to `main` or any branch in singularity
- They cannot modify `libs/` (other than their own `libs/apexbio-contracts`
  submodule, which is a separate repo)
- They cannot trigger `workflow_dispatch` directly from the Actions tab
  (the API endpoint requires Write+)
- They cannot read singularity's GitHub Actions secrets (Read role excludes
  secret access)

### Lane storage: submodule-based vs in-repo

The Lanes table above shows two structurally different storage shapes,
and the difference matters for whether the boundary actually enforces.

**Submodule-based lane** (apexbio is the first; the recommended pattern
for all new lanes):
- Code lives in N separate GitHub repos that singularity references via
  `.gitmodules`
- Lane members get **Admin** on those submodule repos + **Read** on singularity
- The Read-on-singularity restriction is the enforcement: they physically
  cannot push to `libs/` or any other lane's paths
- Adding a new lane = create N submodule repos + run the three scripts

**In-repo lane** (tahatime is the only one — historical):
- Code lives directly in singularity's tree (`apps/tt-budget/`,
  `apps/client-time/`, etc.) alongside some submodules (`apps/api-time/`,
  `apps/pmd-online/`)
- Contributors need **Write** on singularity to push to the in-repo paths
- Write on singularity means they can push to `libs/` or any other path too
- **The lane boundary is trust-based, not enforced.** CODEOWNERS auto-
  requests review but doesn't block merges on this repo's plan.

**For any new lane, prefer the submodule-based pattern.** Trust-based is
fine when there's one trusted contributor (the repo owner) but doesn't
scale to onboarding additional people without giving them access to
everything. The bootstrap scripts (`scripts/bootstrap-*.sh`) only support
the submodule-based pattern; an in-repo lane would have to be set up
manually.

If you must add an in-repo lane (e.g., the work is genuinely shared with
the repo owner and "Write to singularity" is acceptable), document the
deviation in this file's Lanes table and remember the boundary is
honor-system only.

### How they deploy without Write access

The deploy path: their submodule CI fires `workflow_dispatch` on singularity
via a fine-grained Personal Access Token scoped to `Actions: write` on
singularity only. That permission allows triggering workflows but **does
not** grant any code-push capability. The PAT is stored as a secret in each
submodule repo. The actual deploy workflow runs in singularity with
singularity's own `GITHUB_TOKEN`, reading from the `apexbio-prod`
Environment.

### Root task scoping

Root `pnpm run build` builds the tahatime lane only — it excludes
`@singularity/apexbio-contracts` and `@singularity/apexbio`, whose builds
require the apexbio lane's codegen bootstrap (`generated/` is gitignored in
their submodules and regenerating needs their toolchain). Use
`pnpm run build:all` to include them after running that lane's
`pnpm run generate` yourself.

**`lint`, `test`, `test:coverage` and `test:e2e` are scoped the same way
(2026-09-03).** They were not, and the asymmetry meant the Definition of
Done's first step ran another lane's suites: root `pnpm run lint` executed
`eslint .` inside `apps/apexbio`, which reports 197 errors under our config.
That is interference in both directions — we cannot get a green root lint
without touching their code, and we should not be enforcing our rules on it.
Each lane runs its own gates in its own repo. `pnpm run lint:all` still
crosses the boundary when you genuinely want to.

(`test:all` predates this and means something else — lint + test + build for
the tahatime lane. It was left alone rather than shadowed.)

### Submodule pointer policy

Singularity records a SHA for each submodule. We deliberately **do not**
auto-sync those pointers to match latest submodule HEAD.

**The consequence differs per lane, and getting this backwards ships the wrong
code.** Check which case you are in before deciding whether a pointer bump
matters:

| Submodule | How the deploy resolves it | Does an unbumped pointer matter? |
|---|---|---|
| `apps/api-time` | `git submodule update --init` in `deploy-backend.yml` and `deploy-frontends.yml` — **the recorded SHA** | **Yes.** The deploy ships what singularity records, not what is on the submodule's `main`. |
| `apps/pmd-online` | `git submodule update --init` in `deploy-sites.yml` (Cloudflare Pages; not `deploy-frontends.yml`) — **the recorded SHA** | **Yes**, same. |
| `apps/apexbio-api` | pulls `main` HEAD at deploy time, ignoring the pointer | No. |

So for the **tahatime lane, singularity's history IS the deployment manifest.**
Merging a PR into `apps/api-time` or `apps/pmd-online` and not bumping the
pointer means the next deploy silently ships the *previous* commit of that
submodule — which is how a frontend goes out ahead of the backend it needs.
Bump the pointer in a follow-up commit as soon as the submodule commit exists;
it cannot be the same commit, because the submodule SHA has to exist first.

Only the **apexbio** lane has genuinely loose pointers, and only because its
deploy re-resolves `main` itself.

### pnpm workspace isolation (lane deps)

The git submodule split isolates a lane's *code*, but it does **not** by
itself isolate its *dependency graph*. The `pnpm-workspace.yaml` `packages`
globs decide that, and they are the load-bearing setting. (The repo uses
pnpm workspaces defined in `pnpm-workspace.yaml`, not a package.json
`workspaces` array.)

Isolation here is **per-app, not per-lane** — you exclude only the apps
whose dependency graph genuinely diverges or churns against the shared
tree. An app that aligns naturally with the workspace (e.g. an Angular
frontend consuming `ngx-*` as siblings) should *stay* a member; pulling it
out only costs you the shared toolchain and turbo graph for no benefit.

- The `pnpm-workspace.yaml` `packages` list globs `apps/*` + `libs/*` but
  **negates `apps/apexbio-api`** (`!apps/apexbio-api`). The plain glob
  silently re-absorbs every checked-out submodule into the root workspace,
  so that app's `pnpm install` rewrites singularity's **root**
  `pnpm-lock.yaml` — which a Read-only lane cannot commit, and which couples
  it to the shared tree. The negation excludes it even when its submodule is
  checked out, while keeping the glob's skip-what-isn't-initialized behavior
  for partial checkouts.
- **`apps/apexbio` (the Angular frontend) is still a member, and the reason
  it was kept has expired.** The original argument was that it "shares the
  workspace Angular version and consumes `ngx-ui` / `ngx-auth` / `ngx-utils`
  as workspace siblings, so it aligns by construction". **Measured
  2026-09-03, none of that is true any more:**

  | claim | reality |
  |---|---|
  | consumes ngx-ui / ngx-auth / ngx-utils | **zero** imports in `apps/apexbio/src` — the three deps are declared in its `package.json` and unused |
  | shares the workspace Angular version | pins its own `~21.0.5`/`~21.0.6`; the catalog is `^21.2.0` |
  | aligns by construction | uses **no** `catalog:` entries at all |

  The cost of that divergence is in the shared install, not in their repo:
  `node_modules/.pnpm` carries **two Angular lines** (`@angular/core` 21.0.9
  *and* 21.2.15; `@angular/cdk` 21.0.6 *and* 21.2.13), and
  `@angular/material@21.0.6` is installed at the root — declared by that app
  alone, in a monorepo whose own lane removed Material entirely. Their dep
  bumps also rewrite the root `pnpm-lock.yaml`, which is the exact problem
  that got `apps/apexbio-api` excluded.

  **Recommendation: negate `apps/apexbio` too**, for the same reasons and by
  the same mechanism as the API. It is not done here because it changes how
  the apexbio lane installs — they would need their own committed
  `pnpm-lock.yaml` and `file:` links for any shared lib they later want — and
  that is a change to coordinate with them rather than to spring on them.

  Only the NestJS **API** is excluded today — it carries divergent backend
  majors (`stripe`, `aws-sdk`, `mikro-orm`) and is where dependency churn
  (e.g. adding `pdfkit`) was forcing root-lockfile commits the apexbio lane
  couldn't make.
- The excluded app is its **own install root**: it has its own
  `pnpm-lock.yaml` (committed to its own repo) and installs with
  `cd apps/apexbio-api && pnpm install --frozen-lockfile`. Its dependency
  churn never touches the root lockfile.
- The excluded app consumes shared libs via **`file:` links**
  (`"@singularity/apexbio-contracts": "file:../../libs/apexbio-contracts"`),
  which resolve inside the assembled singularity tree and keep live-editing
  (pnpm symlinks them). This keeps its dependency graph isolated *without*
  relying on the Read-only permission — so the boundary holds even if the lane is
  later granted Write for convenience.
- Libs stay in the single root workspace (one lockfile) so they remain
  mutually version-aligned by construction.

When onboarding a new lane, add a `!apps/<app>` negation for each lane app
whose dependency graph should stay isolated, and wire its lib consumption
with `file:`. Apps that align with the shared toolchain can stay members.

### Rules

- **`libs/` is read-only to non-maintainers.** Shared library changes
  require a PR to the library maintainer (`@brother-bill`). The apexbio
  lane has its own contracts library at `libs/apexbio-contracts` — that's
  a submodule they own, not a carve-out from this rule.

- **No cross-app imports.** Apexbio code MUST NOT `import` from
  `apps/api-time`, `apps/tt-budget`, or any other tahatime app — and vice
  versa. Shared code goes in `libs/`. This is the runtime expression of
  the lane boundary, not just code-review hygiene.

- **Infra is per-lane.** Each lane has its own `infra/<lane>/` (gitignored)
  with its own docker-compose, nginx, tunnel config, and SSH key. No
  cross-lane key sharing — even on the same Hetzner account, each lane
  uses its own deploy keypair scoped to its own VPS.

- **GitHub Actions secrets are scoped via Environments.** Each lane has a
  GitHub Environment (`tahatime-prod`, `apexbio-prod`) containing only its
  own secrets. Workflows reference `environment: <lane>-prod` so they
  physically cannot read the other lane's secrets.

### Adding a new lane

The repeatable steps live in [`guidelines/onboarding/`](../../guidelines/onboarding/).
Start with [`onboarding/README.md`](../../guidelines/onboarding/README.md) — it's a short
decision tree that routes you to the right doc based on whether you're
adding a new lane, adding a contributor to an existing lane, or hiring
a single-submodule contractor.

For the apexbio-style new-lane case specifically:
[`onboarding/new-lane.md`](../../guidelines/onboarding/new-lane.md). Briefly: create three
submodule repos under your account, add the new dev as Admin collaborator
on those repos and Read on singularity, scaffold initial code, register
the submodules in singularity, set up the deploy PAT + Environment, hand
off the infra bundle.

## Fleet system

The machine control plane — runners, capabilities, agent jobs, approvals,
auto-merge and the deploy loop — is documented in
[`guidelines/fleet/README.md`](../../guidelines/fleet/README.md). Start there before changing
anything under `apps/fleet-runner` or
`apps/api-time/src/app-modules/fleet`; it carries the gotchas that are
expensive to rediscover.

**Plan first, for every app and lib.** A request whose scope is unknown, that
spans more than one system, or that touches a shared lib goes to
`fleet plan <ticket>` (or **Plan first** on the board) before anyone builds it:
an architect run reads the code and files the ticket's pieces as `todo`
children, each with the narrowest real `touches`, so work on separate systems
runs in parallel. Dispatch directly only a known, one-place fix. Details:
[fleet README → Plan first](../../guidelines/fleet/README.md#plan-first--scope-a-ticket-before-anyone-builds-it).

**Owner gates are for four things only** — executing a change against
production/live infrastructure or data, credentials, money, or a product
decision the brief explicitly reserves for the owner. Preparing such a change
(code, Terraform, Helm, capabilities, runbooks) is ordinary work, and a step
already behind an approval-gated capability, a PR merge or a deploy dispatch
is gated by that approval — never restate it as a ticket gate. A gate's first
line is the whole ask (≤120 characters), then `Why you:` and `Recommend:`.
This binds operator sessions setting gates by hand as much as agents. Details:
[fleet README → Owner gates](../../guidelines/fleet/README.md#owner-gates).

**Merging is not an owner step; deploying is** (owner rule, 2026-09-27).
Sessions and agents merge pull requests themselves (`gh pr merge --squash`)
once the Definition of Done checks pass on the PR's head, then bump the
submodule pointers the merge requires. "Agents cannot merge" in older
handoffs is outdated. Only three things hold a merge for the owner: the PR
ships **audio or copy the owner asked to review** and has not seen, it carries
unanswered **Questions for the owner**, or the brief says to check in before
merging. Deploys, and every approval-gated capability that touches production,
remain the owner's.

**Art ships without waiting for the owner** (owner rule, 2026-09-28). New or
changed art merges like any other change once the checks pass; the owner
reviews it in the game and asks for updates if they want them. Say in the
pull request which art it adds or changes, so that review has a list to start
from.

## Which runner CI uses

No workflow hardcodes `ubuntu-latest` any more. Every job reads its runner from
a repository variable, so the heavy jobs can move to a self-hosted box without
touching a file:

```yaml
runs-on: ${{ vars.CI_RUNNER || 'ubuntu-latest' }}          # CI jobs
runs-on: ${{ vars.CI_CONTAINER_RUNNER || 'ubuntu-latest' }} # Docker-dependent CI
runs-on: ${{ vars.CI_DEPLOY_RUNNER || 'ubuntu-latest' }}   # deploy-*.yml
```

An unset variable yields `ubuntu-latest`. Ordinary CI uses `tahatime-ci`;
container CI and deploys stay on GitHub with their variables unset. Never
fall back from `CI_CONTAINER_RUNNER` to `CI_RUNNER`: ordinary CI must not need
privileged Docker access on a shared control-plane host. New Docker/service
container jobs use the container pool; deployment jobs keep their own pool.
Runner labels route work, not enforce a security boundary against malicious
workflow authors. See [the rollout and upgrade path](../../guidelines/workflow/ci-privilege-boundary.md).

When adding a workflow, copy the expression rather than writing a literal —
`grep -rn "runs-on: ubuntu-latest" .github/workflows/` returning nothing is what
makes a hardcoded runner visible.

Registering a runner, its host requirements (Docker for `VRT`, root for the
Playwright `install-deps` steps), the resource picture, the pnpm-store caching
that beats `actions/cache` on a self-hosted box, and the one-command rollback
are in [`guidelines/workflow/self-hosted-runner.md`](../../guidelines/workflow/self-hosted-runner.md).

## Where CI secrets come from

Since 2026-09-28 the tahatime lane's CI credentials live in 1Password and are
read when a job runs, not hand-synced into GitHub secrets. A job calls
`.github/actions/load-ci-secrets` once per tier (`ci`, `ci-release`,
`ci-deploy`), each with its own read-only service-account token
(`OP_SA_TOKEN_CI`, `_RELEASE`, `_DEPLOY`), and gets the items it names as
masked step outputs. Rotating a credential means editing its 1Password item.

When a workflow needs a new credential, add it to that action's catalogue and
load it. Do not add a `secrets.X` for it. Loaded values go into one step's
`with:` or `env:`: never into the job environment, `git config` or a file, on
the self-hosted runner above all. Design, the owner's setup and the rollback:
[`guidelines/workflow/ci-secrets-1password.md`](../../guidelines/workflow/ci-secrets-1password.md).
The apexbio lane's secrets are not part of it.

## Guidelines Structure

```
guidelines/
├── frontend/
│   ├── a11y/           # Accessibility & ARIA patterns
│   └── angular-guides/ # Angular standards
├── backend/            # Backend patterns
├── workflow/           # Development workflow (git worktrees, CI runners, CI cost model, etc.)
├── onboarding/         # Repeatable new-developer / new-lane onboarding
├── marketing/          # Go-to-market per product, measurement, the PMD Online devlog script
└── PROJECT.md          # This file
```

## Prod DB Access (read-only)

When the user launches Claude via `claude-prod` or an interactive Codex session
via `codex-prod` (with no prompt or with `--operator`), the env var
`$PROD_RO_DATABASE_URL` is set. It points at the `tahatime_prod` RDS instance
as the `claude_ro` role — a database-enforced read-only role with a 30s
`statement_timeout` and `default_transaction_read_only = on`. The two Codex
paths are described in [`workflow/codex-prod.md`](../../guidelines/workflow/codex-prod.md).

Rules:
- **Only** use `$PROD_RO_DATABASE_URL` for ad-hoc prod queries.
  Never use `$DATABASE_URL` (the app writer DSN) for investigation.
- If `$PROD_RO_DATABASE_URL` is unset, tell the user — do **not** fall back
  to any other DSN or guess credentials.
- Always `LIMIT` exploratory queries. Inspect schema first
  (`\d table`, `information_schema`) before `SELECT *`.
- Prefer one-shot queries: `psql "$PROD_RO_DATABASE_URL" -c "SELECT ... LIMIT 100;"`
- Writes will fail at the DB layer regardless, but do not attempt them.

## Prod Logs Access (read-only)

Production runs on a Hetzner VPS as Docker Compose containers. A pre-configured
SSH alias `tahatime-prod` (see `~/.ssh/config`) points at the VPS with the
deploy key, so Claude can pull container logs on demand.

Containers:
- `tahatime-backend-1` — NestJS HTTP API (reads `[API]` prefix in logs)
- `tahatime-worker-1` — NestJS BullMQ worker (reads `[Worker]` prefix in logs)
- `tahatime-nginx-1` — TLS termination and reverse proxy
- `tahatime-valkey-1` — Valkey (Redis-compatible) for cache + queue

Rules:
- Always prefer `docker logs` over any code change for investigation.
- Scope queries tightly — use `--since`, `--tail`, and `grep` to keep output
  small. Example patterns:
  ```bash
  ssh tahatime-prod 'docker logs --since 1h --tail 2000 tahatime-backend-1 2>&1'
  ssh tahatime-prod 'docker logs --since 30m tahatime-worker-1 2>&1 | grep -iE "error|warn"'
  ```
- Never run mutating commands over SSH (no `docker restart`, `docker exec`
  writes, `systemctl`, file edits). If a mutation is needed, propose it and
  let the user run it.
- If `ssh tahatime-prod` fails, tell the user — do not try alternative hosts,
  IPs, or credentials.
- **When the API itself is down**, the board and `deploy.api-time` are down
  with it. The owner's runbook is
  [API is down: deploy or roll back without the board](../../guidelines/fleet/README.md#api-is-down-deploy-or-roll-back-without-the-board):
  `deploy-api-time.sh --break-glass <tag>`, `--rollback`, and `stamp` for a
  build the fleet was not told about, all over `ssh tahatime-prod`, plus the
  k3s equivalent. Those commands mutate production: point the user at them,
  never run them.

## Prod Error Monitoring (Sentry, read-only)

A user-scoped Sentry API token is stored at `~/.config/sentry/token` (mode
`0600`) and exported as `$SENTRY_API_TOKEN` by `~/.bashrc`. Org/project
slugs live in `~/.config/sentry/orgproject` and are exported as
`$SENTRY_ORG_SLUG=tahatime-llc` and `$SENTRY_PROJECT_SLUG=tahatime-prod`.

Note: the bashrc hook only runs in **interactive** shells. Inside Bash tool
subshells (non-interactive), read the token directly from the file:
`TOKEN="$(cat ~/.config/sentry/token)"`.

Rules:
- Use Sentry to answer **"is this bug new? how often is it firing? what's
  the stack?"** Do not use it for arbitrary log scraping — that's docker.
- Read-only API patterns:
  ```bash
  TOKEN="$(cat ~/.config/sentry/token)"
  # Recent unresolved issues (window must be '24h' or '14d')
  curl -sS -H "Authorization: Bearer $TOKEN" \
    "https://sentry.io/api/0/projects/tahatime-llc/tahatime-prod/issues/?query=is:unresolved&statsPeriod=24h&limit=20"

  # Latest event for a specific issue (full stack + tags + extras)
  curl -sS -H "Authorization: Bearer $TOKEN" \
    "https://sentry.io/api/0/issues/<ISSUE_ID>/events/latest/"

  # Filter by BullMQ tag added by sentry-job-failure.ts
  curl -sS -H "Authorization: Bearer $TOKEN" \
    "https://sentry.io/api/0/projects/tahatime-llc/tahatime-prod/issues/?query=bullmq.queue:budget&statsPeriod=24h"
  ```
- Never POST/PUT/DELETE — the token has read scope only. If a write feels
  needed (resolving an issue, etc.), do it in the Sentry UI.
- If the token is missing or `/api/0/organizations/` returns 401, tell the
  user. Do **not** prompt them for a new one mid-task.
- Logger wrapper at `apps/api-time/src/logger/logger.service.ts` adds
  message-based fingerprints so distinct error messages stay in distinct
  Sentry issues. BullMQ failures additionally carry `bullmq.queue` and
  `bullmq.job_name` tags from `apps/api-time/src/app-modules/worker/sentry-job-failure.ts`.

## When to reach for which diagnostic source

| Question | Source | Why |
|---|---|---|
| "What's the stack of this error? Is it new since deploy X?" | **Sentry** | Built for grouping, dedup, release-tagging |
| "What did the worker do at 03:14 when user X said it hung?" | **Docker logs** | Sentry only has errors; logs have every request, audit, info line |
| "Show me row state for user X / connection Y / item Z" | **Prod RO DB** | Authoritative, but read-only and statement-timeout-capped |
| "Did the cron run? Did the webhook arrive?" | **Docker logs** then **Sentry** | Logs confirm the call landed; Sentry confirms it didn't error |

Don't duplicate effort: if Sentry answers the question, don't also grep
docker logs for the same incident. If docker logs already show what
happened, don't query the DB to re-confirm.

## Maintenance

Run `guidelines/frontend/update-guidelines.sh` to update Angular docs


---

# apps/pmd-online — this repository's own instructions

<!-- Generated from apps/pmd-online/CLAUDE.md. Edit that file, then regenerate. -->

# pmd-online — app instructions

Multiplayer Pokémon Mystery Dungeon game: Angular 21 zoneless + Phaser 4 (4.2.1),
Trystero P2P multiplayer (**no backend in the live session loop** — there IS
a backend, api-time, for durable cross-player state: `pmd/save` snapshots,
the daily board, `pmd/registry` (the Guild Register), the Post Vault market
and parcels, raid claims, rescues, home layouts. "No server" in this repo's
docs always means "no server in THIS loop"), assets from the R2 CDN
(assets.tahatime.com).

**The one exception is Zosma** (doc 50 §1), the public town world. A signed-in
player who joins it talks to `apps/pmd-world`, a WebSocket relay, through
`WorldRoom` (the `WORLD_ROOM` token in `PartySessionService`). The relay never
simulates the game. It fans presence, Quick Chat, emotes and the targeted
party invite out to one room, under its `WORLD_ACTIONS` allow-list, and every
frame still goes through the same `parse*` validators on receive. Dungeons,
floor sync, tables, spars, the café, home visits and Team Talk stay in the
P2P party room, which is held beside the world room. Zosma launched on
2026-09-30 (#557): the production build sets `environment.worldUrl` to
`wss://world.pmd-online.com`, while the dev and e2e builds leave it empty
(`environment.spec.ts` pins all three), and with it empty no world UI exists
at all — the e2e suite reaches a local relay through `useWorldRelay` instead. Monorepo-wide rules (WCAG 2.2 AA, Definition of
Done) live in `../../guidelines/PROJECT.md` — this file adds the app-specific
parts.

## Verification checklist (run before calling anything done)

From `apps/pmd-online/`:

```bash
pnpm run lint                             # eslint (cached) + eslint-rules tests — catches refactor orphans tsc misses
pnpm run typecheck                        # tsc --noEmit, app AND spec projects (incremental)
pnpm run test:dir <dir>                   # WHILE ITERATING: the specs under <dir>, seconds not minutes
pnpm run test                             # ONCE, at the end: every unit spec, incl. the combat goldens
cd e2e && npx playwright test             # MUST run from e2e/ — from the app root,
                                          # playwright discovers vitest *.spec.ts instead
pnpm run validate:story-keys              # whenever story content / i18n keys changed
```

- **Lint and typecheck are cached** (2026-09-28), both under
  `node_modules/.cache/` (gitignored; a fresh install starts cold). On this
  box: lint 71s cold → 2.5s warm, typecheck 49s → 10s.
  - `lint` is `eslint --cache --cache-strategy content`. CONTENT, not mtime,
    because fleet worktrees and CI checkouts reset every mtime.
  - `typecheck` is `tsc --incremental`, one `.tsbuildinfo` per project. tsc
    tracks its dependency graph, so a changed `.d.ts` (a rebuilt
    `libs/pmd-contracts/dist`, say) re-checks every importer. No caveat there.
  - **The eslint cache can hide a real failure.** It keys each file on that
    file's own content and the config, so two things go stale in silence:
    a typed rule's verdict on an IMPORTER when only the imported types
    changed (measured: a dependency's `Promise<number>` → `number` left a
    cached pass on `await probeDep()`, while `--no-cache` reported
    `await-thenable` — and tsc accepts that code, so typecheck does not
    catch it either), and any edit to a rule in `eslint-rules/` (the config
    hash does not cover plugin code). So when a PR changes exported types in
    `src/app/shared/**`, bumps the lockfile or edits `eslint-rules/`, run
    `pnpm exec eslint . --no-cache` (or delete `node_modules/.cache/eslint`)
    before calling it done.
  - Looks like a cache bug, is not: tsc resolves `@singularity/pmd-contracts`
    through its built `dist/`, so in a worktree whose `dist` predates a
    contracts change, typecheck reports "has no exported member" (cached or
    not) until you run `pnpm run build` in `libs/pmd-contracts/`.

- **Scoped runs while iterating, ONE full suite at the end.** `pnpm run
  test:dir <dir>` is plain vitest on `vitest.dir.config.ts`; `ng test
  --include <dir>` is not a cheap scoped run, because the builder type-checks
  and AOT-compiles the WHOLE spec program before vitest sees a file. Measured
  2026-10-12 on the fleet box (4-CPU quota):

  | scope | `ng test --include` | `test:dir` cold | `test:dir` warm |
  |---|---|---|---|
  | `src/app/shared/lib/kitchen` | 89s | 8s | — |
  | `src/app/shared/components/dialog` | 84s | 21s | 18s |
  | `src/app/core/services/party` | 59s | 17s | 6s |
  | `src/app/features` | 61s | 19s | 7s |
  | `src` (everything) | 154s (`pnpm run test`) | 85s | — |

  Parity was proved the same day: all 805 files and 11,913 tests green under
  both, and a fault planted in each of the three middle folders (an inline
  template, a service, a `templateUrl` `.html`) failed the SAME tests under
  both runners (2, 76 and 1). `<dir>` is a vitest path filter, so one spec
  file works too (`ng test --include <file>` does not, see below), and any
  vitest flag passes through (`-t <name>`, `--reporter verbose`).
  - It is the builder's test run rebuilt by hand: same `globals`,
    `isolate: false`, jsdom, resolve conditions, tsconfig source aliases,
    `useDefineForClassFields: false`, and setup order. `angular.json`'s
    `setupFiles` are read in place, after `src/testing/angular-jit.setup.ts`
    (the TestBed init and `vi.mock` guard the builder generates). A new setup
    file therefore goes in `angular.json` only. The config's header maps each
    part to the builder file it copies; re-check it on an Angular bump.
  - **What it cannot tell you, and why the full suite stays the gate.**
    Components go through Angular's JIT compiler, not AOT. A template type
    error, or an unknown element/property, is a BUILD error in `ng test`
    and only surfaces at render here, if a spec renders it. (`pnpm run
    typecheck` does not check templates either.) Which spec files share a
    worker also differs, so a module-singleton leak (see "Specs share module
    singletons" below) can pass here and fail there.
  - Transformed modules persist in `node_modules/.cache/vitest-dir`
    (vitest's `experimental.fsModuleCache`). The cache is keyed on each
    module's text, the config files and the lockfile, and for a component also
    on the template and styles it inlines, Sass partials included. If a run
    ever looks stale, `rm -rf node_modules/.cache/vitest-dir`.
- `combat-replay.golden.spec.ts` is the multiplayer-determinism guard: any
  combat/RNG refactor must keep it green with identical outputs.
- **There is ONE boot, and a spec does not write its own.** `e2e/helpers/
  boot.ts` owns `openApp` / `bootToHub` / `enterSquare` / `enterRoad` /
  `enterDungeon` / `waitForFloor`, and `e2e/helpers/fixtures.ts` owns a
  **worker-scoped page** that is already standing in the square. A new spec
  takes `{ game }` from `../helpers/fixtures`, calls
  `await game.skipWithoutAssets()`, and starts asserting.
  - Before this, 45 files each carried their own copy of the boot and the
    suite performed ~120 full Phaser boots for 92 tests. It also had no
    `beforeEach` anywhere, so half of those files loaded the page TWICE per
    test.
  - Isolation comes from `__pmdTestApi.resetGame`, which wipes every
    persisted collection in place, spends the entry beats, re-stamps the
    starter and walks home from whatever scene the last test ended on. It
    runs with **Phaser's loop parked**, and that is load-bearing rather than
    clever: one IndexedDB write costs 3ms while the square is staging and
    ~550ms once it is standing, so a reset split across CDP round trips cost
    ten seconds a test — worse than the page load it replaces. Anything you
    add to the reset goes INSIDE that one call.
  - A multi-test file adds `test.describe.configure({ mode: 'serial' })`, or
    `fullyParallel` spreads it over workers and buys a boot per test.
  - The shared page is **recycled every `RECYCLE_AFTER_TESTS` tests** (12).
    That is the one thing a per-test context was quietly buying besides
    isolation — a fresh renderer heap — and without the bound a 95-test run
    at `--workers=2` put 2.5 GB into swap and `chrome-headless-shell` took a
    SIGTRAP, killing eleven unrelated specs with "Target crashed" at once.
  - A spec that needs a genuinely cold page takes Playwright's own
    `{ page }` and **says why in its header** (grep `COLD BOOT` — nine
    files do: `persistence` (the reload), `move-wheel`'s viewports,
    `ui-scale-probe`'s phone and its two fractional DPRs, `dungeon-run`,
    `quiz`, the two first-entry cutscenes, `zosma-party`'s two players,
    `slow-leader-sheet`'s empty HTTP cache).
    Every one of those is a page load back on the bill, so a new one is
    folded into an existing boot where it can be (2026-10-13 merged
    `mission-board` into `persistence` and five `move-wheel` boots into three).
  - **Zosma has one e2e, `zosma-party.spec.ts`**, on a local
    `apps/pmd-world` that `e2e/helpers/world-relay.ts` builds and starts
    (skipped in a checkout without one). The client reaches it through
    `__pmdTestApi.useWorldRelay`, which is `WorldConfigService.useTestRelay`
    (dev or `debugHooks` only): the relay's address, and tickets asked for
    with no session, answered by a `page.route` stub the relay's own mint
    script signs. It closes every other WebSocket, so the P2P party link
    never forms there — the world is what it tests.
  - **A real DPR needs its own BROWSER, not just a context.** In
    chrome-headless-shell, CDP's `Emulation.setDeviceMetricsOverride` and
    Playwright's `deviceScaleFactor` (the same call) change
    `devicePixelRatio` only; the canvas's `device-pixel-content-box` stays at
    CSS px. Only a launch with `--force-device-scale-factor` moves it
    (`ui-scale-probe`'s R22 cases, measured 2026-09-24). A DPR spec asserts
    device box = viewport x DPR, or it is measuring DPR 1.
  - `enterDungeon()` is `HubWorldScene.launchRun` without the gate dialog —
    the SOS refusal, the parked expedition and the rescue seed all still
    happen. Seeds go through its `seed` option (`pinNextRunSeed`), never
    `startRun`, which pins nothing. `dungeon-run.spec.ts` still clicks every
    screen, because that path is its subject — and it is the ONE dungeon
    smoke left (enter Tiny Woods, take three turns).
- **A browser test has to need a browser.** On 2026-09-22 the suite went
  from 98 tests to 52: every spec that only read `__pmdTestApi.dungeonState()`
  or a bag/run-state store, or measured a CSS number `ui-scale.config.spec.ts`
  already derives, became a unit spec, and the PR body maps each deleted
  assertion to where it lives now. Before adding one, ask whether the thing
  asserted is the engine's (unit spec, the same seed) or the seam's (real
  input through Phaser's window listeners, a real reload, real layout, a
  CDN atlas on a real clock). Layout is two probes in `ui-scale-probe.spec.ts`
  — one desktop, one portrait phone — and a new layout fact goes in one of
  them, not a new file. Only `landing-round-trip` walks a route, because
  reachability is its subject; every other spec warps (`enterRoad`,
  `openHubStation`, `openDistrictStation`) and the route it skipped is proved
  standable in `src/testing/station-reach.ts`.
- **The e2e suite runs against a BUILT app, not `ng serve`.** Playwright's
  `webServer` is `pnpm run e2e:serve` — `ng build --configuration e2e` into
  `dist/apps/pmd-online-e2e` (deliberately not the production output the
  deploy workflow publishes), then `http-server` on 4201 with a self-proxy
  as the SPA fallback. A dev build shipped 34.7 MB of JavaScript over 100
  requests per page load; the e2e build ships 7.4 MB over 44, and there are
  ~120 page loads in a run.
  - That build is optimised, so **`isDevMode()` is false inside it** — the
    builder defines `ngDevMode: false` whenever script optimisation is on and
    its own comment forbids defining it back. `environment.debugHooks` (only
    `environment.e2e.ts` sets it) is what re-opens the two gates the suite
    needs: `__pmdTestApi` and the F3 menu. `environment.spec.ts` pins that the
    shipped build never carries it.
  - Do **not** reach for `?debug` to fix a missing hook. It also rebinds
    dungeon ESC to the generator dialog, paints district collider markers and
    opens the fishing debug panel — the suite is supposed to play like a
    player. Add the gate to `environment.debugHooks` instead.
  - Everything still `isDevMode()`-only is therefore OFF for the suite:
    arcade physics debug bodies, district collider outlines and the click
    logger, the hub's dev zoom keys, the F3 damage trace. No spec asserts on
    any of them; if you add one that needs one, the flag is the way in.
- **One timeout, 90s, in `playwright.config.ts` — there are no
  `test.setTimeout()` calls and new ones do not get added.** 66 of them
  (211 minutes of declared budget, against a suite averaging 63s a test)
  were deleted on 2026-09-22; every one had been raised by somebody whose
  spec went red. A spec that cannot finish in 90s is a bug to file. The one
  escape hatch is `test.slow()` (×3) with a comment naming why, and today
  eight tests have it: `garden-breeding` (both), `landing-round-trip`,
  `move-wheel`'s size probe, `restaurant`, `secondary-terrain`,
  `turn-pacing-probe`, `weather-overlay`. Each boots more than once, waits
  on a day roll, or (the restaurant) runs a one-minute shift on the real
  clock.
- No e2e spec asserts wall-clock. `turn-pacing-probe.spec.ts` used to
  (`rounds.max < 2000`) and failed on `main` whenever the box was busy;
  it now asserts the engine's own stall tally (`awaitAnimation` counts the
  awaits its 2s bound cut short → `__pmdTestApi.turnPacing()`), and bounds
  its walk by turns taken rather than presses or seconds. Timings there are
  printed as diagnostics — if you are tempted to assert on one, read that
  spec's header first.
  - **…and a `waitForTimeout` is a wall-clock assertion with the assertion
    left out.** Thirty-four became nine, then SIX when the walks became
    warps (2026-09-22), and every survivor is a COMMAND
    ("hold this key for 220ms") with a comment saying so; nothing waits FOR
    anything on a timer. The replacements are the vocabulary to reuse:
    `takeTurn` (the engine's turn counter), `walkerRested` / `walkerSettled`
    (two equal position reads, which a moving body cannot produce),
    `nextFrame`, `waitForFloor`, `waitForPlayerControl`,
    `__pmdTestApi.chatReady()`. A sleep added back will pass on this box and
    fail on a runner at `simSecondsPerSecond: 0.19`, which is the only box
    whose opinion matters.
- **Specs share module singletons.** `@angular/build:unit-test` runs vitest
  with `isolate: false` by default, and the builder bundles specs over shared
  `chunk-*.js`, so a `static`/module-level singleton in a chunk is ONE object
  for every spec file that lands in the same worker. Which files share a
  worker (and in what order) depends on the host's core count, so a spec that
  depends on such a singleton's initial state passes on a 24-core box and
  fails on a runner. That is how CI run 34655562938 went red (fixed: the
  sprite refcount is now per-registry, see `PokemonSpriteManager.refCounts`).
  Reproduce it with the committed probe — every spec file, one worker, in an
  order you pick:
  `ng test --watch=false --runner-config vitest-order-probe.config.ts`
  (`PROBE_ORDER=reverse`, or `seed:7` for a replayable shuffle; vitest's own
  `VITEST_MAX_THREADS`/`_FORKS` env vars do NOT reach this builder — they
  look like they work and change nothing).
  Two things now hold the line, and new code has to pick one of them:
  - **Scope what can be scoped.** State that describes a specific object
    belongs ON that object, never in a process-wide flag or counter: sprite
    refcounts hang off the game's texture registry, and the corner-snapping
    world-text Transformer off the game's render-node manager. An `installed`
    boolean speaks for the whole worker, which is a lie the moment a second
    game, or a spec file with its own phaser stub, holds a second one.
  - **What is genuinely global is reset per test** by
    `src/testing/worker-state.setup.ts` (in `angular.json`'s `setupFiles`):
    the gameplay RNG stream, `EventBus` listeners, `spriteLoadMeter` and
    `localStorage`. So do NOT hand-roll cleanup for those, and do not rely
    on another spec's cleanup either. Adding to that list means proving the
    leak first with a two-file probe (write in one file, read in the next) —
    `worker-state-is-per-test.spec.ts` is the guard that fails if the setup
    file stops being loaded.
- **The unit suite's worker count is sized to the cgroup, not the host.**
  Vitest's default pool is `availableParallelism() - 1`, and inside a
  container that is the HOST's cores: the fleet box shows 24 while its cgroup
  grants 4 CPUs, so the suite forked 23 workers onto 4 CPUs and a 65ms spec
  took 1–5s under the full run. `vitest.config.ts` (the app root's, wired in
  as `angular.json`'s `runnerConfig`) now takes `maxWorkers` from
  `vitestWorkers()` in the superproject's `config/test-workers.mjs`, which
  reads the tightest cgroup v1/v2 CPU quota and keeps vitest's own `- 1` over
  the CPUs actually granted — with no quota it is exactly vitest's default.
  The helper started here and was moved there on 2026-09-27 so every vitest
  config in the workspace uses it (see the superproject's
  `guidelines/workflow/self-hosted-runner.md`). Every run prints one line:
  `[vitest.config] 3 worker(s): 24 cores visible, cgroup CPU quota 4, 7.2 GiB memory (4.8 GiB free + 2.4 GiB this run's) (cgroup limit 8 GiB) → limited by cpu`
  - **…and to the memory left on the box** (2026-10-05). Fleet jobs #2098
    and #2102 died with exit 134 (V8 out of memory) in this suite, on a box
    with no CPU quota: 23 workers. `vitest.config.ts` passes the suite's
    measured cost (`SUITE_MEMORY`: 4 GiB for `ng test` + esbuild, 512 MiB a
    worker, how it was measured beside it), and the helper caps the workers
    to what fits in the tighter of the host's free memory and the cgroup's
    (`memory.max` / `memory.limit_in_bytes`) plus what `ng test` already
    holds when it reads the config, keeping 1 GiB spare. An 8 GiB container
    gets 4–5; an idle 32 GB box still gets its 23. **Exit 134 or a "Fatal process out of
    memory" → read the line's memory figure first**, and re-measure
    `SUITE_MEMORY` if the suite has grown. `VITEST_MAX_WORKERS=N` overrides
    the lot (vitest 4 honours it itself; the line says so).
  - **Specs "fast alone, slow in the full run" → read that line first.**
    Workers above the quota is the regression (look for test durations in
    whole multiples of the 100ms CFS period); NO line at all means the config
    never loaded, because a wrong `runnerConfig` path is accepted in silence.
    Raising a spec's timeout hides this; it does not fix it.
  - `--runner-config vitest-order-probe.config.ts` REPLACES this config
    rather than adding to it, so a probe run prints `[order-probe]` instead
    and runs one worker by design.
  - Both configs sit at the app root and both are in `tsconfig.spec.json`'s
    `include` — a root file outside every tsconfig is one the typed lint
    refuses to parse and `tsc` never checks. A third config goes there too.
- **A backtick inside a `template:` or `styles:` template literal ends it.**
  The rest of the file then parses as code and you get `TS1005: ',' expected`
  / `TS1135` pointing at a line that looks innocent. The usual culprit is a
  CSS or HTML COMMENT quoting a property or directive in backticks — which is
  the house style for comments everywhere else in this repo, so it is easy to
  write and hard to see. Three agents hit it in one day (2026-09-20), most
  recently `daily-dig.component.ts` quoting `--pmd-ring-clearance`.
  **`pnpm exec tsc --noEmit` names the real file and line in seconds. The
  BUILD is the one that misleads** — a syntax error poisons the whole Angular
  program, so `ng build`/`ng serve` report a secondary "Failed to resolve
  styles at position 0 to a string" in some innocent, unmodified component
  instead. On 2026-09-20 that sent an agent chasing a two-day-old file while
  the real fault was a comment in a different lane. If the build names a file
  you have not touched, run `tsc` before believing it. Use a quoted string or
  plain words in comments inside a decorator's template literals.

  Related: `ng test --include <single-spec-path>` is NOT a safe scoped run — it
  changes what the AOT compiler sees and produces that same misleading `styles`
  error. A directory-scoped `--include` is fine, but slow; `pnpm run test:dir`
  takes a directory or a single file.
- Deeper visual/behavioral verification: Playwright probe scripts against
  `ng serve --port 4201` using the `window.__pmdTestApi` hooks
  (`completeQuiz`, `recruitPartner`, `markStoryBeat`, `openHubStation`,
  `dungeonState`, `currentScene`, …).

## Canonical helpers — never re-inline these

- Dialog chrome: `PmdDialogFrameComponent` (+ global `.pmd-button`,
  `DialogService.confirm()`). Never hard-code panel borders/backgrounds in
  a dialog. Content inside `@if` blocks cannot reach projection slots.
  `DialogService.open<T, D, R>` types what `closed` emits — pass `R`,
  never cast `closed`.
- Grid math: `shared/lib/dungeon/grid-util.ts` (direction tables,
  chebyshev/manhattan, deltaToDir). The pathfinder heuristic is octile —
  not chebyshev — leave it.
- Phaser is a module, never a global: `import Phaser from 'phaser'` for any
  runtime use (`Phaser.Math.Clamp`, `Phaser.Scenes.Events.*`), `import type`
  when every use is a type. The global only exists because the v3 UMD build
  sets it; Phaser 4's ESM build does not (doc 47, P4-0). `pmd/no-global-phaser`
  (`eslint-rules/`) fails a bare value use, `window.Phaser` and
  `vi.stubGlobal('Phaser', …)` — a spec's Phaser comes from
  `phaserModuleMock()`, so add what a subject reads THERE.
- RNG: `chance()/randInt()/pick()/weightedIndex()` in
  `shared/lib/dungeon/rng.ts`; each consumes exactly one seeded draw
  (determinism). A seed hash or a fresh stream is `hashString`/`mulberry32`
  from `@singularity/pmd-contracts`, and a (seed, n) sub-seed — a floor, a
  round — is `rng.ts`'s `mixSeed` — never a new private copy. The copies
  left are different shapes on purpose (`kitchen-rng.ts`'s serialisable
  state, `floor-state.ts`'s numeric hash, `yard-games.ts`'s stream seed,
  `save-content.ts`, `schema-fingerprint.ts`, which may not import);
  `rng-dedup.equivalence.spec.ts` pins the swapped ones bit-identical.
- Tuning numbers: ALL of them go in `shared/config/balance.config.ts` —
  multiplayer timings too (`partyPresenceIntervalMs`, `floorHashIntervalMs`,
  `yard*`, `homeVisitHostTickMs`); `multiplayer/protocol.ts` keeps only
  wire-semantic constants. `BALANCE.starterLevel` is THE starting level.
- Multiplayer: `electHost()` (`shared/lib/multiplayer/host-election.ts`) is
  the one election — the channel owns only its candidate set. Every party
  channel's payload goes through a `parse*` validator in
  `shared/lib/multiplayer/parse.ts` before it touches state; a new channel
  without one is a bug.
- Errors: a write nobody awaits ends in
  `.catch(crashReports.reportRejection('<where>'))`
  (`CrashReportService`); anything else uncaught already reaches it through
  `CrashReportingErrorHandler`. In the production build it goes to the
  `pmd-online` Sentry project, ERRORS ONLY for the free tier. The SDK is
  `@sentry/browser`, bundled as a lazy chunk (`sentry-sdk.ts`, fetched
  from the game's own origin on the first report). It uploads through
  api-time's `/api/pmd/issues` tunnel (`environment.sentryTunnel`), not
  Sentry's ingest host, so an ad blocker stops neither (cea3cee5, #1569).
  `sentryInitOptions` keeps tracing and replay at an explicit 0 and drops
  the SDK's own window/timer capture, so the dedupe and per-session cap
  stay the only gate. Never install `@sentry/angular`; never `setUser`.
- Town features: `FeatureGateService.isRemembered(id)` is THE door read for a
  Charter feature (`TOWN_FEATURES`: chat, pond, yard, dojo, restaurant …),
  so a door and its Charter row cannot disagree. Story beats in a scene are
  raised through `StoryDirectorService.moment()`.
- Home tiers: `clampHomeTier()` / `HOME_TIER_COUNT` (`shared/config/home.config.ts`)
  before indexing any `*ByTier` table.
- Unlock ledger: `prizeSource` is passed explicitly by the call site that
  grants a prize — never derived from the roster entry's origin.
- Save schemas (`database.schema.ts`): a version bump needs exactly one
  strategy per version in `saveCollections()` — a missing one is DM4 on every
  returning player's boot (#436), an extra one is COL12 under RxDB dev-mode —
  AND `pnpm run generate:save-schema-fixture`. That records today's
  fingerprints and the PREVIOUS version of each schema from git, and refuses
  a schema edited without a bump (RxDB hashes the whole schema, descriptions
  too: same version + different hash = DB6 for every existing save).
  `database.migration-round-trip.spec.ts` fails until you regenerate, then
  opens a previous-version save with today's build — so the new migration is
  tested with no further work. Only the latest step per collection is kept,
  by the owner's call (2026-09-28). The database is opened only through
  `openSaveDatabase` (Web Lock, stale-ERROR reset, bounded per-collection
  migration); a failed open is `DatabaseService.openFailure`, which the
  recovery dialog shows — never a bare `logger.error` behind a `ready` that
  never resolves.
- Tile→pixel: `tileToWorld()/worldToTile()` next to DungeonConfig.
- Keyboard defaults: Phaser's `KeyboardManager` listens on **window** and
  `preventDefault()`s every captured key — and `createCursorKeys()` /
  `addKey()` capture by default, so the walker's SPACE/arrows/WASD are
  captured process-wide from the moment a scene builds its player. That
  cancelled the browser's own behaviour for whatever had focus elsewhere
  (SPACE on a checkbox, a typed space, arrows on a volume slider —
  playtest 2026-09-12). `shared/lib/input/scope-phaser-keyboard.ts` scopes
  the preventDefault to keys the focused control is NOT going to act on;
  it is installed once, right after the `Phaser.Game` is constructed. If a key
  "does nothing" in a dialog, check that file before patching a control —
  and never widen the capture instead. Scoping only the default action,
  never the dispatch, is deliberate: swallowing the event desynchronises
  `Key.isDown` when a keyup lands after focus moved.
- Sprite loads: never ask for a FULL variant. Every `loadPokemon` /
  `PokemonSpriteManager` call passes a set from
  `shared/config/sprite-animation-sets.ts` — `animationsForMoves(moves)`
  for anything that fights, the named role sets otherwise, and the wide
  role set (never a guessed narrow one) when the moveset isn't knowable,
  e.g. a peer's ghost. Cutscenes declare via `CutsceneStage.ensureLoaded`.
  A missing animation still self-repairs (`PMDAnimationDriver`), so a
  wrong set is a cost bug, not a blank sprite.
  Eviction runs on scene ENTRY (`unloadAllExcept`), never on shutdown — a
  Phaser transition starts the next scene first, so an exit-side sweep
  destroys managers the incoming scene is already loading.
  `destroy()` frees a key only when its LAST holder goes, and those holder
  counts are scoped to the game's registry (a WeakMap on `scene.textures`),
  never to the process: the same keys name different registries in a second
  game or another spec's fake scene, and a process-wide count let a foreign
  live manager veto eviction here and pin the atlas forever.
  A sprite's COAT (shiny, mega) is `shared/lib/dungeon/dungeon-player/
  sprite-variant.ts`: `spriteVariantFor(entry, rule)` for anything the
  player owns, `peerSpriteVariant(peer, 'dungeon' | 'town')` for a peer,
  spread into `loadPokemon`'s opts (or `HubWorldPlayer`'s / a cutscene
  `spawn`'s `variant`). Mega shows only in a dungeon (`MegaRule`). A
  manifest variant is read by NAME (`variantTraits`) — the CDN's flags are
  snake_case and wrong (a plain Mega flagged `is_shiny`), which is why no
  coat ever switched before 2026-09-30.
  Re-measure with `pnpm run measure:sprite-load` (offline, live CDN) or
  `__pmdTestApi.spriteLoadStats()` behind `?debug`; `sprite-load-meter.spec.ts`
  locks the per-set numbers against a committed real-byte fixture.
- Scenes: `BaseScene.onBus()` for EventBus listeners (auto-cleaned;
  raw `EventBus.on` in a scene is a leak) and
  `BaseScene.transitionTo()/transitionToKey()` for scene handoffs.
- Outdoor maps: `DistrictScene` (core/scenes/district, doc 32 §6). A new
  map is a `DistrictDescriptor` plus the hooks — never a new copy of
  anchors / object-layer colliders / fixed-zoom lerp camera / crisp world
  text / nearest-within-radius `[E]` prompt / exit zone with walk-into
  intent / presence + ghosts / click logger. The hub still has its own
  `onCreate` (H4 rebases it) but calls the same helpers from
  `district-map.ts` + `district-plumbing.ts`; if you are about to write a
  second one of those, you are writing a third. One prompt radius for all
  maps: `BALANCE.walkUpPromptRadiusPx`. Map collision fixtures come from
  `pnpm run emit:map-obstacles <map>`, and `src/testing/station-reach.ts`
  is what proves a station can actually be walked to.
- UI tokens: `--pmd-gold`, `--hud-panel-*`, `--pmd-info` / `--pmd-ok` /
  `--pmd-warn` (Phaser text: `PMD_INFO` in `ui-colours.config.ts`) instead of
  literals; `--pmd-menu-border` is a border-IMAGE value, never a colour
  (`ui-colours.config.spec.ts`). `UI_SFX_VOLUME` (ui-sfx.config.ts),
  `LibGamepadButton` for pad indices.
- UI magnification: one model, `shared/config/ui-scale.config.ts` — read it
  before touching any scaling. `--ui-magnification` is the source of truth
  and there is exactly one legibility floor (`MIN_UI_MAGNIFICATION`). Two
  mount points reach it two ways, and which one a component is in decides
  how it authors lengths:
  - *design space* — inside `.overlay-wrapper`: author raw 1920×1080 px,
    multiply **font sizes only** by `--ui-font-scale`. Never reference
    `--ui-scale` (the wrapper transform already applied it — you'd square
    it) and never use `vh`/`vw` (measure `--ui-box-w/h` instead).
  - *screen space* — CDK panes and the overlay's siblings in
    `phaser-game.component.html`: author real px, `--ui-font-scale` is 1,
    and viewport units inside a pane multiply by `--ui-dialog-zoom-inv`.
  `ui-scale.config.spec.ts` locks HUD/dialog parity; don't add a second
  scale, multiplier or floor without it going red.
- Line boxes in screen space: `zoom` multiplies the *used* font size, and
  `line-height: normal` is re-resolved — and re-rounded to whole **device**
  pixels — at every used size, so pane text stops tracking the viewport.
  Author an explicit unitless `line-height` for screen-space text; never
  leave `normal` to a font size that varies. Design space is immune
  (constant font size + `transform`), so this is not a rule there.
  `UI_FONT_LINE_HEIGHT` (0.625 — the shipped font's own `(576+64)/1024`) is
  the value for game-font text, and styles.scss applies it to `h2.title`,
  the dialog-heading idiom every dialog shares (`pmdDialogHeader`; the "23
  dialogs" in `styles.scss:114` was a count taken on 2026-09-17 and is 29
  files today — don't trust either number, grep the directive). Read that
  constant's doc
  before widening it: a line whose text contains a glyph Pokemon-MD lacks
  (`💰 × · 🎟 ✨`) is currently sized by the *fallback* face and needs a
  bigger box, which is why this is not declared pane-wide.
  For a dialog TITLE that bigger box is `UI_FALLBACK_LINE_HEIGHT` (1.2),
  and it is declared ONCE, in styles.scss next to the 0.625 rule: keyed on
  `:lang(es)`/`:lang(ja)` (`<html lang>` follows the active pack via
  `provideDocumentLanguage`), plus `class="title fallback-face"` on an
  ENGLISH title that carries such a glyph. A translation pass adds nothing
  to a dialog's styles; `ui-scale.config.spec.ts` fails on a component that
  re-declares a heading line-height, on an unmarked English fallback title,
  and on a new language pack the rule does not list.

## Content rules

- All story/dialog text is i18n-keyed (`story.*` in `public/i18n/*.json`,
  en/es/ja) — never inline English in story flows.
- The dungeon combat log is keyed too, under its own `dungeon.log.*`
  namespace (doc 30 §1.7). The store carries `{ key, params }` and the HUD
  resolves it at RENDER time, which is what makes a language switch
  re-translate scrollback instead of freezing it. So: `addMessage` takes a
  KEY, never a sentence, and a param whose value is itself translated (a
  stat name, a tactic label) is a NESTED `LogLine`, not a pre-resolved
  string. `log-i18n.spec.ts` greps `turn-system/` for a sentence and
  asserts every key has a row in all three packs;
  `validate:story-keys` scans `dungeon.log.*` alongside `story.*`.
  Still English inside those sentences, by design for now: the PARAM
  values — species, move, item and trap names come from the registries.
- **A key with no English row fails `src/app/i18n-keys.spec.ts`** — the
  unit suite's gate (CI never runs `validate:story-keys`). It reads every
  en.json namespace, not just `story.*`. A key BUILT by a template literal
  (`story.x.${id}`) must be registered in its `FAMILIES` with the values
  the hole takes: the registry's own list when there is one, otherwise a
  `members<Union>()` list, which `tsc -p tsconfig.spec.json` holds to the
  union. An unregistered template fails the spec.
- The packs load as `i18n/<lang>.json?v=<version.json version>`
  (`build-stamped-translate-loader.ts`, listed after `provideTranslation`
  in `app.config.ts`). The host sends no Cache-Control for them, and a pack
  cached from the previous deploy showed new keys raw (playtest
  2026-09-27). That is the first suspect when a key that IS in en.json
  shows up raw in prod.
- UI must be WCAG 2.2 AA: keyboard + gamepad + touch all first-class
  (two input worlds: LibGamepadService for Angular UI, gamepad-poll for
  Phaser gameplay).

## Workflow

- **Human sessions:** the user commits and pushes themselves — do not commit
  unless asked.
- **Fleet agent jobs: you MUST commit.** The runner publishes *commits*; it
  does not commit for you, so an uncommitted worktree publishes nothing and
  the job reports success with the work stranded. This happened to seven jobs
  on 2026-09-08 (#344, #345, #347, #348, #349, #351, #352), every one of them
  green, every one of them lost until retried, because they read the line
  above and obeyed it. `git add -A` (not `-a`, which stages only tracked
  files) and commit before you finish, and report `git status --porcelain` in
  the handoff.
- Dev server: `ng serve --port 4201`; debug hotkeys and generators are
  gated behind `?debug`.
