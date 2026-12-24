<!--
    GENERATED FILE — DO NOT EDIT.

    Source of truth: guidelines/PROJECT.md in the singularity superproject, plus apps/pmd-online/CLAUDE.md
    Regenerate:      pnpm run agents:generate   (from the superproject)
    Staleness gate:  pnpm run agents:check

    This is a SEPARATE REPOSITORY, and AGENTS.md discovery stops at its .git —
    so the superproject's copy never reaches an agent working here. That is why
    the shared rules are duplicated into this file rather than linked.

    This repository is public, so the source's internal-only sections (the
    superproject's operations: hosts, secrets, CI and the fleet) are omitted.
-->

# Singularity Monorepo

## This file is the agent instructions, for every agent

**`guidelines/PROJECT.md` is the single source of truth.** `CLAUDE.md` (read
by Claude Code) is one line, `@guidelines/PROJECT.md`. `AGENTS.md` (read by
Codex) is a **generated** full copy: `pnpm run agents:generate`.

- **Never edit `AGENTS.md`.** Edit this file, then regenerate.
  `pnpm run agents:check` fails on a stale copy, in `.githooks/pre-push` and
  `verify.yml`.
- **A full copy, never a pointer or symlink**: Codex does not read
  `CLAUDE.md` or resolve pointers, and Windows turns a symlink into one.
  ([why](../../guidelines/history/project-incidents.md#codex-measurements))
- **Each submodule needs its own `AGENTS.md` carrying the shared rules**, not
  just its app's: Codex discovery stops at the enclosing `.git` (why the runner
  mounts the repository root, not the job's subdirectory), so a job in
  `apps/api-time`, `apps/pmd-online` or a brobot repo otherwise sees none of
  this file, mounted superproject or not. Those are separate repositories, so
  it is done there.
- **Submodule copies regenerate themselves** (`sync-submodule-agents-md.yml`):
  on a push to `main` changing this file or the generator, it regenerates and
  merges each submodule's copy on its `main`, and the next pointer bump records
  it.
  Stale submodule copies in between are expected: `agents:check` only
  *warns*, unless the push itself changes this file, `AGENTS.md` or the
  generator. Then it fails; run `pnpm run agents:generate` (it rewrites the
  submodules' working trees; no need to commit them there by hand). "The push
  itself" means its commits not already on `origin/main`
  (`scripts/agents-md-push-gate.mjs`), so a change merged or rebased in from
  `main` only warns.
  ([why](../../guidelines/history/project-incidents.md#2026-09-28-stale-agentsmd-copies))
- **Codex silently truncates a project doc past 32 KiB**
  (`project_doc_max_bytes`). **Every Codex invocation against this repo must
  pass `-c project_doc_max_bytes=131072`** (or set it in
  `~/.codex/config.toml`; Codex has no per-repo config). That is
  `CODEX_DOC_BUDGET_BYTES` in `scripts/generate-agents-md.mjs`; `agents:check`
  fails past it. The fleet runner passes it on every Codex job
  (`PROJECT_DOC_MAX_BYTES` in `apps/fleet-runner/src/drivers/codex.ts`), since
  an operator's `config.toml` reaches no fleet job.

**Mark driver-specific or internal blocks — do not fork the document.**
Three markers are honoured:

```markdown
<!-- claude-only -->
Dropped from AGENTS.md: things a Codex agent cannot act on.
<!-- /claude-only -->

<!-- codex-only -->
Kept in AGENTS.md; Claude, reading it here, skips it.
<!-- /codex-only -->

<!-- internal-only -->
Ops (hosts, secrets, runners, fleet), never code/DoD/test/commit/migration
rules. Dropped from public submodules' copies (pmd-online: `public: true`).
<!-- /internal-only -->
```

Markers stand alone on a line, are text in a fence, and must balance.

## Architecture
- **Type**: Monorepo (Turborepo)
- **Primary Requirement**: WCAG 2.2 AA compliance

## Applications

### apps/tt-budget
The primary application, budget management: Angular zoneless, WCAG AA,
accessibility-first.

### apps/pmd-online
Video game application. Angular zoneless, game-specific patterns.

### apps/pmd-world
Zosma, pmd-online's world relay (`@singularity/pmd-world`; pmd-online
`docs/design/50-zosma-world-server.md`). pmd-online's rule is "no backend in
the live session loop" (parties, dungeons, tables, spars and the café are P2P
via Trystero; api-time answers requests but relays nothing between players),
and **pmd-world is the one exception**: it holds public worlds of up to 50
players, so a change reaches everyone in town at once; if it is down, the game
falls back to P2P parties. Plain Node 22 + `ws` + zod: no
NestJS, no database, nothing at rest. It relays presence, Quick Chat and
emotes within a room and simulates nothing. The wire is
`libs/pmd-contracts/src/world.ts`, shared with the client. In-tree (a protocol
change is one PR, no pointer bump); one process owns its worlds (one replica,
`Recreate`, region `eu`), so it is not an api-time module. Deploy:
`Dockerfile.pmd-world.prod`, `pmd-world` in `deploy/registry.yaml`
(`world.pmd-online.com`), image `.github/workflows/build-pmd-world.yml`
(staged copy in `deploy/github/`), built only when the relay, its Dockerfile or
its wire changes: every image is a proposed deploy restarting every player. Read
`apps/pmd-world/README.md` before changing it.

### apps/mediabot
Local-first video production desk (Electron + Angular + Python GPU sidecar):
transcript-driven editing and beat-synced assembly.
**Not a web app**: it owns ffmpeg, the GPU and the filesystem, and the
sandboxed renderer reaches them through one typed IPC contract
(`apps/mediabot/shared/bridge.ts`). Read `apps/mediabot/CLAUDE.md` before
changing anything under it.

### apps/brobot, apps/brobot-admin-ui, apps/brobot-client
The Twitch bot (`bro_____bot`), its admin site and its streamer-side client:
three submodules, all workspace members.
Charter, architecture, Pokémon-transfer rules and tickets:
[`brobot/migration-plan.md`](../../guidelines/brobot/migration-plan.md).
- `apps/brobot`: NestJS 11 API + Twitch chat/EventSub bot, MikroORM +
  Postgres (no Prisma).
- `apps/brobot-admin-ui`: public site and admin controls (Angular 21 zoneless,
  `libs/ngx-ui`): commands, leaderboard, team search, battles, OBS overlay.
  Server-side features only.
- `apps/brobot-client`: Windows 11 tray app (Electron + Angular 21) that runs
  `!chatban` / `!voiceban` by blocking Enter and muting the microphone through
  a PowerShell shim.

Read `apps/brobot-admin-ui/CLAUDE.md` and `apps/brobot-client/CLAUDE.md`
before changing those.

### apps/discord-bot
The one Discord bot for every server the owner runs (`@singularity/discord-bot`,
in-tree, not a submodule): a discord.js v14 gateway client in NestJS 11, no
database. Each server is a `servers/<slug>.yaml` naming its `guild_id` and
`modules`; a module receives events and registers slash commands only in the
guilds that enable it, and a guild with no file is ignored. The same file can
carry the server's whole structure (roles, channels, overwrites, AutoMod,
onboarding): `pnpm discord export|plan|apply <slug>` copies, diffs and applies
it over REST, matching by id through `servers/<slug>.lock.json`. **Another
service posts to Discord only through its `POST /api/internal/announce`**
(an internal bearer token, server + project + kind, the channel from the
server file; `postDiscordAnnouncement` in `@singularity/contracts`), never with
a bot token or a webhook URL of its own. It is in-cluster only: CI reports to
api-time's fleet module, which posts for it. **Announcements never ping by
default** (owner, 2026-10-19): `ping: role` is a per-message opt-in, for an
emergency only (an outage, a security notice). Read
[`discord/README.md`](../../guidelines/discord/README.md) (config, adding a server or module,
server as code, the announce endpoint, the owner's setup runbook) before
changing it.

## Git Submodules

After cloning, and whenever the repo gains a submodule (nothing else
initializes a new one):

```bash
git submodule update --init --recursive
```

`postinstall` sets the following on every `pnpm install`, plus
`core.hooksPath .githooks` (on GitHub Actions only the last line: a
self-hosted runner's checkout outlives the job); without pnpm, run them once
per clone. They act only on initialized submodules, so a
partial-access checkout is safe, and you normally run nothing after a pull or
branch switch.

```bash
git config push.recurseSubmodules on-demand   # push submodule commits before the parent
git config submodule.recurse true             # checkout/switch/pull/reset update submodules
git config fetch.recurseSubmodules on-demand  # fetch submodule commits a pulled commit references
git config fleet.integrationBranch main       # fleet worktrees are cut from, and PRs target, this
```

Work merges into `main`
([`workflow/branching-model.md`](../../guidelines/workflow/branching-model.md)).
`fleet.integrationBranch` is set anyway: unset, the runner falls back to the old
integration branch (`develop`) while it exists on origin. The
runner resolves the branch once per repository for the worktree, commit count
and PR target; a configured branch missing from origin fails the job.
Submodules stay unconfigured: theirs is origin's default, their own `main`.


### Two valid submodule states, and why `git checkout main` surprises you

- **Pinned** (`pnpm run submodules:pinned`): detached HEAD at the recorded
  SHA, which is normal. For repos you only consume; CI and fresh clones get it.
- **Tracking** (`pnpm run submodules:sync`): fetch + `checkout main` +
  `merge --ff-only`. For repos you work on (`api-time`, `pmd-online`).

`git checkout main` in a submodule moves to your stale local `main` and
fetches nothing; use `submodules:sync`. Tracking is not stable: a `checkout`,
`switch`, `pull` or `reset` in the parent snaps submodules back to the
pointer. ` M apps/<submodule>` after `submodules:sync` is expected and usually
not worth committing.

### Reading `git status` drift on a submodule

` M apps/<submodule>` after a pull is almost always a stale checkout. Check
`git diff <submodule>`: if the recorded pointer is **newer**, run
`git submodule update --init --recursive` and **do not commit**. If your
checkout is newer (after `submodules:sync`, say), the recorded pointer is
behind the submodule's `main`, which is normal between deploys: **do not
commit that either**: the deploy records what it ships
([policy](#submodule-pointer-policy)). Commit a pointer move
(`git add <submodule>`, then commit) only when you **deliberately** moved the
submodule.

## Development Standards

1. **Accessibility First**: All UI must be WCAG 2.2 AA compliant
2. **Component Patterns**: Use Angular Aria directives from `guidelines/frontend/a11y/angular-aria/`
3. **Code Standards**: Follow `guidelines/frontend/angular-guides/`
4. **Testing**: Keyboard navigation and screen reader support required
5. **Architecture**: Use zoneless Angular patterns

## Definition of Done (all apps and libs)

Work is not done, and must not be reported as done, until every applicable
check passes. Run them from the app or lib you changed.

**Scope the checks to the change; the pointer-bump gate runs everything**
(owner, 2026-12-06, epic #82). Every pmd-online, api-time and library change
gets the full lint, every typecheck and the full unit suite in the
pointer-bump gate before `main` records it, and the deploy runs integration
and e2e. Re-running those suites from a branch repeats work the gate does
anyway: in the 3 days before this rule, pmd-online agent jobs spent ~54% of
their active time on it (whole suite 3–10 min and ~7.8 GiB each run). So a
branch runs the checks below **scoped to what it changed**, and widens one
only where the list says. The bump gate is the safety net; it holds a red
pointer off `main`, so a miss costs a held bump, never a broken deploy.
**Amended 2026-12-08, once #5968 and #5966 land**: a library-only bump runs
the library's own checks plus its consumers' typecheck; each app runs its own
lint and unit tests when it ships. Libraries stay unversioned. Why, and the
conditions: [`workflow/test-once-decisions.md`](../../guidelines/workflow/test-once-decisions.md).

1. **Lint**: `pnpm exec eslint <changed files>` in their package, plus the
   app's own text checks when it has them (pmd-online: `pnpm run
   lint:spelling`). The whole-app `pnpm run lint` only when the change touches
   lint config, `eslint-rules/`, or renames/removes an export other files
   import. The gate lints the whole app.
2. **Typecheck**: `pnpm exec tsc --noEmit -p <tsconfig>` for **every** project
   the app declares, not just the one holding `src/`: a `tsconfig.app.json`
   typically excludes `**/*.spec.ts`, so it checks no test code and no vitest
   config. For api-time (both gated in `verify.yml`):
   ```bash
   pnpm exec tsc --noEmit -p apps/api-time/tsconfig.app.json
   pnpm exec tsc --noEmit -p apps/api-time/tsconfig.spec.json
   ```
   If a check is red on code you did not touch, fix it or say so; do not shim
   around it.
   **One rule for in-repo libraries: typechecking and application
   compilation resolve them from source** (`paths` to `libs/*/src`, never a
   `dist/`), so neither needs a lib build first: in `turbo.json`, `lint` and
   `typecheck` depend on the no-op `transit` task (`^transit`), which puts
   every upstream library's files in their hash without building any;
   `^build` stays only on a task that loads compiled output (audit LIB-42).
   **Generated source must
   match its inputs** (`check-library-freshness.mjs --generated-only` checks
   contracts' provenance; regenerate, never hand-edit). **Anything that loads
   compiled output** (a Node runtime, a Nest or `tsc` emit config, ng-packagr
   packaging) **is an exception and needs all three**: the workspace
   dependency declared (so Turbo's `^build` orders it), the dependency built,
   and the freshness guard run before consuming it. **The guard trusts
   content, never timestamps**: each library's `build` script seals its
   output with a build receipt (`scripts/library-build-receipt.mjs`: hashes
   of its compiler inputs, output files, upstream receipts and toolchain
   pins), and output that no longer matches its receipt, or has none, fails.
   A fresh clone or a Turbo cache replay passes. A failing guard prints the
   recovery: a plain `turbo run build`, never `--force`. Audit with
   `scripts/clean-checkout-resolution.mjs` in a scratch clone.
   ([why](../../guidelines/history/project-incidents.md#2026-09-27-libs-typechecked-from-dist),
   [receipts](../../guidelines/history/project-incidents.md#2026-10-16-restored-dist-rejected-by-mtime))
3. **Unit tests**: the specs the change can affect, not the app's full suite.
   `pnpm exec vitest related --run <changed files>` (api-time, the libs and
   the other vitest packages); pmd-online: `pnpm run test:dir <each folder you
   changed>` (see `apps/pmd-online/CLAUDE.md`). Add the specs you wrote.
   **Widen to the full suite (`pnpm run test`) only when the change touches**
   test infrastructure (`src/testing`, vitest/angular configs, setup files),
   the lockfile or a library's public API used across the app; say in the
   handoff which you ran. The pointer-bump gate runs the full suite before
   `main` (2,245 pmd-online spec files on 2026-12-06; 866 when the old
   "full suite at the end" rule was written on 2026-10-12).
4. **Integration tests**, when the change touches DI wiring (a constructor
   dependency, a module's `imports`/`providers`), an entity or a migration:
   the integration specs for the modules you touched,
   `pnpm --filter @singularity/api-time exec vitest run --config
   vitest.config.integration.ts <spec files>` (testcontainers). The whole
   integration suite runs at deploy; typecheck and unit tests cannot see a DI
   break, so skipping this surfaces as a blocked deploy.
   ([why](../../guidelines/history/project-incidents.md#2026-09-03-di-break))
5. **E2E**: if the app has an e2e suite, run it, minding the app `CLAUDE.md`'s
   working-directory rules. **Fleet agent jobs are exempt and must skip this
   step**: CI runs e2e at deploy time, where it gates the deploy. The runner
   appends this exemption as a system prompt; this line makes the two agree.
   ([why](../../guidelines/history/project-incidents.md#job-39-ran-e2e))
6. **Accessibility (UI changes)**: WCAG 2.2 AA — keyboard operability, focus
   visibility, roles/names, contrast. New interactive patterns use Angular
   Aria; verify keyboard + screen-reader paths, not just pointer.
7. **Honest reporting**: if any check fails or was skipped, say so
   explicitly — never describe partially-verified work as done.
8. **Verify what you are pushing, not what is on disk.** See below.

App-specific checklists live in each app's own `CLAUDE.md`.

### A green build proves nothing about an untracked file

Checks read the working tree; CI reads the commit, and `git commit -a` skips
untracked files. Before pushing, run `git status --porcelain`: empty means
the tree is the commit; `??` under `apps/` or `libs/` means your checks do not
cover the push.
([why](../../guidelines/history/project-incidents.md#2026-08-14-untracked-files))
`.githooks/pre-push` (installed by `postinstall`; on an old clone,
`git config core.hooksPath .githooks`) refuses untracked `.ts`/`.html`/
`.scss`/`.json` under `apps/` or `libs/` and typechecks the frontends the push
touches. Bypass: `git push --no-verify`; skip only the typecheck:
`SKIP_TYPECHECK=1 git push`. `verify.yml` typechecks every frontend on push to
`main`. **Agents**: `git add -A` (not `-a`) before committing, and report
`git status --porcelain` in the handoff.

### CI is metered — verify locally, and mean it when you push

Actions spend is **capped at $15/month over the free allowance, about 125
billed minutes a day, deploys included**; past it, every workflow is refused.
([why](../../guidelines/history/project-incidents.md#2026-09-14-minutes-exhausted))
**Verify locally; do not label a PR `ci` or merge to `main` until the work is
final.** Jobs bill rounded up to the minute; every push to `main` starts Verify
and path-filtered checks, and every deploy from `main` a gated pointer bump. The
`ci` label is how a work PR asks for its full check. Costs:
[`workflow/actions-minutes.md`](../../guidelines/workflow/actions-minutes.md); the plan:
[`workflow/actions-budget-2026-09.md`](../../guidelines/workflow/actions-budget-2026-09.md).

## Flaky tests

A test that fails intermittently gets **fixed, not managed around**, in this
order:

1. **Assume your change caused it**, however unrelated it looks.
2. **Up to three attempts at a real fix**: remove the nondeterminism (an
   un-awaited promise, wall-clock or test-order dependence, host CPU or network
   sensitivity). NOT fixes: widening tolerances or timeouts, mocking away the
   behavior under test, `skip`, `retry` annotations, deleting the
   assertion.
3. **Only then re-run to confirm flake.** If it passes, say in the report/PR
   that it is suspected flaky, what was tried, and why the cause was not found.
   A green re-run is a data point, not an exoneration.
4. **Two inconsistent re-runs in a row: stop and ask** (`FLEET_ASK` for an
   agent, a ticket for a person). Nobody merges over a coin-flipping test.

Making a test *deterministic* while asserting the same behavior is a real fix;
making it *forgiving* is the counterfeit. Review "it was flaky" commits for it.

## Commit messages

No `Co-Authored-By` trailer, no AI attribution, no "generated with" line — in
commit messages or pull request bodies. The history is the repo owner's work
under their name, and the trailer is noise in `log` and `blame`. This applies
to commits made by fleet agents too; the runner appends it as a system prompt.

## Secret scanning: gitleaks

**gitleaks is the standard secret check** (owner, 2026-11-19) in singularity,
every submodule we own and the infrastructure repository, with its **default rules**: none
disabled or loosened, generic-api-key included. Everything calls one wrapper,
`bash scripts/gitleaks/scan.sh <staged|range <rev-range>|history|baseline>`,
pinned to one version (`scripts/gitleaks/pin.env`;
`bash scripts/gitleaks/install.sh` installs it); `.githooks/pre-commit` runs
`scan.sh staged`.

- **A one-off false positive gets a `gitleaks:allow` comment on that line**,
  where review sees it. Never a `.gitleaksignore` (the wrapper refuses one).
- **Nothing else is excluded.** `.gitleaks.toml` carries the one
  owner-approved path allowlist (singularity's generated contracts provenance
  files). A baseline addition needs a stated reason in the PR.
- The baseline (`.gitleaks-baseline.json`, redacted, generated by
  `scan.sh baseline`, never by hand) hides only already-committed history: a
  new commit never matches it, so re-touching a known line needs
  `gitleaks:allow`.

[What runs where, baselines, bumping the version](../../guidelines/workflow/secret-scanning.md).

## Migrations — never hand-write one

`mikro-orm migration:create` diffs entities against the generated
`apps/api-time/src/migrations/.snapshot-<db>.json`, **not the database**, and
the snapshot advances only when migration commands run. A hand-written
migration leaves it behind, so the next one re-emits the `ALTER` and
`migration:up` fails, blocking the batch.
([why](../../guidelines/history/project-incidents.md#2026-08-14-hand-written-migration))

- **Change the entity, then ask an operator session to run
  `mikro-orm migration:create`** (the `migration.create` capability; no owner
  step). Nobody else generates migrations; nothing does in CI. Order:
  **create → read the `up()` → up → commit → push**
  ([steps](../../guidelines/workflow/running-a-migration.md)).
- **Commit the migration and the updated `.snapshot-*.json` together.**
- **Agents must never create a migration file.** Change the entity, run the
  checks, and say in the handoff that a migration is required. Enforced:
  containers hold no push credential, and the runner refuses to publish a diff
  touching `src/migrations/**` or a `.snapshot-*` file
  (`BLOCKED — OPERATOR FLOW REQUIRED` at the top of the job summary, commits
  left on the local branch; `THE REFUSAL CAME TOO LATE` if the branch already
  reached `origin`).

### Read every generated `up()` before applying it

`migration:create` sweeps in other drift, including phantom statements already
applied ([why](../../guidelines/history/project-incidents.md#phantom-migration-statements)).
Grep each `up()` for tables your feature does not touch; delete what does not
belong.

### Run `migration:up` BEFORE you commit, not after

`create` writes the snapshot from entity metadata, `up` rewrites it from the
database, and they serialise differently: committing after `create` lands a
huge snapshot rewrite that conflicts with every branch
([why](../../guidelines/history/project-incidents.md#2026-09-03-snapshot-churn)). Never
`create → commit`; never hand-edit the migration or snapshot to tidy the diff.
The generator's output is the contract.

### One pending migration at a time

The snapshot is one file, so two branches' migrations share a baseline and git
merges the JSON into one matching neither. **A migration cannot be developed
concurrently with another.** Enforced:

- **At merge**: `apps/api-time/.github/workflows/migration-guard.yml`
  (path-filtered, so it runs despite PRs not running CI) fails any PR touching
  `src/migrations/**` whose snapshot is from a baseline `main` has moved past,
  and any PR adding more than one migration. A rebase does not fix it: delete
  and regenerate.
- **At run time**: `migration.create` and `migration.up` are `danger`
  capabilities on one lease, `svc:<machine>:migration`, so a second one
  queues rather than racing; `awaiting_approval` holds it, so an unapproved
  migration keeps blocking.
- **By hand**: read-only `migration.status` (`migration:list`,
  `migration:pending`, `schema:update --dump`) shows applied and pending.

These run **inside the `dev-api-time` container**, not on the host:
`.env.development` is not shell-sourceable, and the container's `DB_*` point
at the dev stack's own Postgres (`dev-postgres`); `/workspace` there is a bind mount of the
checkout the dev stack runs from, the operator's clone on the dev machine, and the migration capabilities refuse any other. They call `node_modules/.bin/mikro-orm`, not `pnpm exec` (which
triggers an install).

## Fleet system

**Plan first, for every app and lib.** A request of unknown scope, spanning
systems, or touching a shared lib goes to `fleet plan <ticket>` (**Plan first**
on the board): an architect files its pieces as `todo` children with the
narrowest real `touches`. Dispatch directly only a known, one-place fix.
[Details](../../guidelines/fleet/README.md#plan-first--scope-a-ticket-before-anyone-builds-it).

**Owner gates are for four things only**: executing a change against
production/live infrastructure or data, credentials, money, or a product
decision the brief explicitly reserves for the owner. Preparing such a change
(code, Terraform, Helm, capabilities, runbooks) is ordinary work, and a step
behind an approval-gated capability, a PR merge or a deploy dispatch is gated
by that;
never restate it as a ticket gate. A gate's first line is the whole ask (≤120
characters), then `Why you:` and `Recommend:`. This binds operator sessions too.
[Details](../../guidelines/fleet/README.md#owner-gates).

**Merging is not an owner step; deploying is** (owner rule, 2026-09-27).
Sessions and agents merge PRs themselves (`gh pr merge --squash`) once the
Definition of Done checks pass on the PR's head; a submodule merge's pointer
moves at that submodule's next deploy, not with the merge. A merge waits for
the owner only when the PR ships **audio or copy the owner asked to review**
and has not seen, carries
unanswered **Questions for the owner**, or the brief says to check in first.
Deploys, and approval-gated capabilities touching production, are the owner's.

**Art ships without waiting for the owner** (owner rule, 2026-09-28): it merges
once checks pass; the owner reviews it in the game. The PR lists the art it
adds or changes.

## Guidelines Structure

`guidelines/` holds this file, `update-guidelines.sh`, `frontend/` (with
`a11y/`, `angular-guides/`), `backend/`, `fleet/`, `platform/`, `workflow/`,
`onboarding/`, `brobot/`, `discord/`, `marketing/`, `history/` (incidents
behind these rules) and `archive/` (superseded docs, indexed by its README).

## Maintenance

Run `guidelines/update-guidelines.sh` to refresh the vendored Angular docs
under `guidelines/frontend/a11y/` and `guidelines/frontend/angular-guides/`.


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
pnpm exec eslint <changed files>          # the files you changed; whole-app `pnpm run lint` only for lint config,
                                          # eslint-rules/ or a renamed/removed export (the bump gate lints everything)
pnpm run typecheck                        # tsc --noEmit, all five projects (incremental); the specs in parts
pnpm run test:dir <dir>                   # the specs under each folder you changed, seconds not minutes
NODE_OPTIONS=--max-old-space-size=6144 pnpm exec ng test --watch=false --include='<dir>/**/*.spec.ts'
                                          # ONLY when you changed a template: AOT template check for that folder
pnpm run test                             # full suite ONLY for src/testing, test configs, setup files, the lockfile
                                          # or a cross-app shared API; the pointer-bump gate runs it before main
pnpm run e2e:build                        # the e2e build; Playwright only SERVES it (below)
cd e2e && npx playwright test             # MUST run from e2e/ — from the app root,
                                          # playwright discovers vitest *.spec.ts instead
pnpm run validate:story-keys              # whenever story content / i18n keys changed
pnpm run lint:spelling                    # AGAIN after the handoff note is written (below)
pnpm run lint:doc-followups               # whenever a doc under docs/audit or docs/design changed
```

- **Lint and typecheck are cached** (2026-09-28), both under
  `node_modules/.cache/` (gitignored; a fresh install starts cold). On this
  box: lint 71s cold → 2.5s warm. Typecheck, all five projects incremental
  since 2026-10-17 (app, spec, editor, e2e, scripts), measured on the fleet
  box under load: 202s cold → 33s warm, from 272s → 115s when only app and
  spec were cached (editor 35s → 8s, scripts 16s → 3s, e2e 7s → 3s warm).
  - `lint` is `eslint --cache --cache-strategy content`. CONTENT, not mtime,
    because fleet worktrees and CI checkouts reset every mtime.
  - `typecheck` is `tsc --incremental`, one `.tsbuildinfo` per project. tsc
    tracks its dependency graph, so a changed input (an edited
    `libs/pmd-contracts/src` file, say) re-checks every importer. No caveat there:
    an error planted in each project, and a changed signature in `src/`
    breaking an importer in `e2e/`, all failed on a warm cache (2026-10-17).
    A repeat warm run over the same error exits 1 rather than 2, which is
    still a failure.
  - The script exports a 6 GiB heap for its tsc runs, the same as `lint`
    and `test`: Node's default heap on the fleet box is 2 GiB, and a cold app
    or editor project peaks at 2.5 to 2.8 GiB.
  - **The spec project is checked in parts** (2026-12-24,
    `scripts/typecheck-specs.mjs`), because a cold `tsc -p
    tsconfig.spec.json` had reached 6.0 GiB and no longer fitted an 8 GiB
    container. Measured cold, same box: 257s at 6.00 GiB before, 145s at 3.52
    GiB after; with nothing changed, 15 to 19s before, about 22s after. The
    parts check the files of `tsconfig.spec.json` only. The app files the
    specs import are the editor project's to check, so an error in one is
    reported there (and by the app project), not again by the specs. A new
    spec needs nothing: the last part takes what no other part names, and
    `typecheck-specs.test.mjs` (in `pnpm run lint`) proves every spec is in
    exactly one. The heap limit is 4 GiB; when a run dies on it, rebalance
    `PARTS`. `node scripts/typecheck-specs.mjs <part>` runs one part.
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
  - tsc resolves `@singularity/pmd-contracts` from source (`paths` to
    `libs/pmd-contracts/src`), so typecheck needs no lib build there, and a
    "has no exported member" error is a real one. The one library the e2e
    project reads from a build is `@singularity/pmd-capture` (its `exports`
    point at `dist/`): in a fresh worktree `tsc -p e2e/tsconfig.json`
    reports TS2307 on `@singularity/pmd-capture/automation` until
    `pnpm exec turbo run build --filter=@singularity/pmd-capture` has run
    from the superproject root.

- **Scoped runs; the pointer-bump gate runs the full suite** (owner,
  2026-12-06, epic #82; replaces "ONE full suite at the end", written
  2026-10-12 when the suite had 866 spec files: 2,245 on 2026-12-06, ~4.7
  min and ~7.8 GiB a run in the gate; 2,382 on 2026-12-14). Run `test:dir` on every folder you changed, the folder's
  AOT run below when you changed a template, and the full suite only for the
  cases in the checklist above. `pnpm run
  test:dir <dir>` is plain vitest on `vitest.dir.config.ts`; `ng test
  --include <dir>` is not a cheap scoped run, because the builder type-checks
  and AOT-compiles the WHOLE spec program before vitest sees a file. When a
  directory-scoped Angular AOT run is needed, carry the full test script's
  6 GiB heap allowance explicitly:

  ```bash
  NODE_OPTIONS=--max-old-space-size=6144 pnpm exec ng test --watch=false --include='src/app/features/**/*.spec.ts'
  ```

  A bare `ng test` does not inherit the heap flag from `pnpm run test` and
  can exhaust Node's default heap while compiling the spec program. 4 GiB
  is no longer enough either (2026-11-20, `features/home/**`): the build
  died with "Ineffective mark-compacts near heap limit", or, with the
  compile on its worker thread, with the opaque "The expression evaluated
  to a falsy value: (compilation)" (the worker died and took its state).
  Both mean the heap, not the code. Prefer
  `pnpm run test:dir <dir>` during iteration; keep the include directory-scoped
  for Angular AOT checks, since a single-spec include changes the compiler's
  input and can report misleading template errors (see below). Measured
  2026-12-14 in a fleet agent container: a 4-CPU quota and an 8 GiB memory
  limit, shared with other jobs (load average ~5). The memory limit holds
  `ng test` to one vitest worker; `test:dir` gets three. In brackets, the
  2026-10-12 numbers, from a box with more memory, when the suite had 805
  spec files:

  | scope (spec files) | `ng test --include` | `test:dir` cold | `test:dir` warm |
  |---|---|---|---|
  | `src/app/features/restaurant/lib/kitchen` (20) | 135s (89s) | 12s (8s) | 8s |
  | `src/app/shared/components/dialog` (20) | 141s (84s) | 12s (21s) | 8s (18s) |
  | `src/app/features/multiplayer/services` (70) | 273s (59s) | 57s (17s) | 48s (6s) |
  | `src/app/features` (1,662) | 822s (61s) | 268s (19s) | 228s (7s) |
  | `src` (everything, 2,382) | 1,068s with `pnpm run test`, 774s of it vitest (154s) | 315s (85s) | — |

  So a scoped `test:dir` is the cheap run, and `ng test --include` costs over
  two minutes whatever the folder. The full suite is the gate's job: in an
  agent container it takes about 18 minutes and nearly all of the memory.
  Parity was checked again on 2026-12-14: both full runs found the same
  2,382 files and 44,558 tests, with the same single failure. On 2026-10-12
  it was proved with planted faults: all 805 files and 11,913 tests green
  under both, and a fault planted in each of the three middle folders (an
  inline template, a service, a `templateUrl` `.html`) failed the SAME tests
  under both runners (2, 76 and 1).
  `<dir>` is a vitest path filter, so one spec
  file works too (`ng test --include <file>` does not, see below), and any
  vitest flag passes through (`-t <name>`, `--reporter verbose`). The script
  specs are node's runner, not vitest: `test:dir scripts` runs them all and
  `test:dir scripts/<name>.spec.ts` one of them.
  - It is the builder's test run rebuilt by hand: same `globals`,
    `isolate: false`, jsdom, resolve conditions, tsconfig source aliases,
    `useDefineForClassFields: false`, and setup order. `angular.json`'s
    `setupFiles` are read in place, after `src/testing/angular-jit.setup.ts`
    (the TestBed init and `vi.mock` guard the builder generates). A new setup
    file therefore goes in `angular.json` only. The config's header maps each
    part to the builder file it copies; re-check it on an Angular bump.
  - **What it cannot tell you, and why the full suite stays in the gate.**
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
    add to the reset goes INSIDE that one call. A test's own arrangement
    on a standing scene (beats, flags, clears, a recruit, money) goes inside
    `__pmdTestApi.arrange(async () => { ... })`, which sleeps that loop for
    the writes and wakes it after: `board-wrongness` spent 12–16s a test on
    five such writes on the live square.
  - **`openApp` is the library's, bounded and reported** (#7315,
    2026-12-20): `helpers/boot.ts` re-exports `helpers/boot-stall.ts`'s
    wrapper. A boot that has not reached `__pmdTestApi` in
    `OPEN_APP_DEADLINE_MS` (60s) throws `BootStallError` while the page is
    still open, and the test gets a `boot-stall` text attachment (a few KB,
    printed under the failure in the job log): the requests still pending,
    the JS and CSS that arrived with status and time, failed requests,
    console errors and the boot notice's words. A boot stuck on
    "Downloading the game" is read there first, not from a trace. The
    report's pure half is `boot-stall-core.ts`, unit-tested in
    `src/testing/boot-stall.spec.ts`.
  - A boss encounter's dialogue is read with `advanceReadyLine(page,
    { encounter })` (`{ step }` or `'outcome'`): the end is checked in the
    same in-page wait as the line, not by a poll between lines.
  - **A test that needs other beats or another starter says so up front**:
    `test.use({ resetOptions: { beats, starter, rebuild } })` in the file or
    a `describe`, and the warm reset IS that reset. A `game.reset(...)` as
    a test's first line pays for two, ~8s each on a CI runner; it is for a
    reset genuinely mid-test. Arranging a journey's START through the test
    API rather than playing to it is the same rule (`placeWalker`,
    `reenterScene`, `arrangeTutorialChildFound`,
    `restaurantTutorialSeconds`, 2026-10-18).
  - A multi-test file adds `test.describe.configure({ mode: 'serial' })`, or
    `fullyParallel` spreads it over workers and buys a boot per test.
  - The shared page is **recycled every `RECYCLE_AFTER_TESTS` tests** (12).
    That is the one thing a per-test context was quietly buying besides
    isolation — a fresh renderer heap — and without the bound a 95-test run
    at `--workers=2` put 2.5 GB into swap and `chrome-headless-shell` took a
    SIGTRAP, killing eleven unrelated specs with "Target crashed" at once.
  - A spec that needs a genuinely cold page takes Playwright's own
    `{ page }` (or `{ browser }`) and **says why in its header** (grep
    `COLD BOOT` for the current list; among them `ui-scale-probe`'s
    phone and its two fractional DPRs,
    `home-friends` (an account session is read at
    boot), `zosma-party`'s two players, `dojo-seal`'s two signed-in players
    (each its own save, account, device key and party),
    `slow-leader-sheet`'s empty HTTP cache, and `wiki-navigation`, the
    public reader, which boots no game).
    Every one of those is a page load back on the bill, so a new one is
    folded into an existing boot where it can be (2026-10-13 merged
    `mission-board` into `persistence` and five `move-wheel` boots into three;
    2026-10-17 put its size probe on the shared page, setting the UI size
    live, and its phone into `ui-scale-probe`'s).
  - **A reload is not a cold context.** A spec whose subject is the front
    door, or what survives the browser, takes `{ game }`, wipes with
    `__pmdTestApi.resetSave()` and calls `openApp(game.page)`: that `goto`
    is a new Angular, RxDB open and Phaser boot over the same IndexedDB,
    and the fixture's next reset walks home from wherever the test ended,
    the main menu included.
    `persistence` (arrange, then reload) and `dungeon-run` (main menu →
    floor) were cold contexts until 2026-10-17 and are one reload each now; `pit-mode` reloads the
    same way. Arrange AFTER the reload when a write would fire something on
    the live square (`markCleared` starts the Team Alakazam beat there).
  - **A save that never took the quiz is not a cold boot either.**
    `game.freshSave(body)` (`helpers/fixtures.ts`) is that reload for a
    test that ends in the quiz, on the beach or in a plot, where the next
    reset cannot walk home from: it wipes the save and localStorage,
    reloads, runs `body` from the main menu, then puts localStorage back
    and reloads again onto the main menu. `quiz` (with what was
    `quiz-fit`'s two viewports, the iPad's touch emulated in place),
    `story-act1`'s cold open (with what was `tutorial-rescue`'s first
    test) and `tutorial-skip`'s beach test use it (2026-10-17: six
    contexts gone). The closing reload keeps the SAVE, so a test whose
    subject is what Play does after a reload asserts after `freshSave`
    returns instead of buying a third page load inside `body` (both of
    those do, 2026-10-18). From the beach a reset gets home through
    `BeachIntroScene.returnToDebugHub`.
  - **Zosma has one e2e, `zosma-party.spec.ts`**, on a local
    `apps/pmd-world` that `e2e/helpers/world-relay.ts` builds and starts
    (skipped in a checkout without one). The client reaches it through
    `__pmdTestApi.useWorldRelay`, which is `WorldConfigService.useTestRelay`
    (dev or `debugHooks` only): the relay's address, and tickets asked for
    with no session, answered by a `page.route` stub the relay's own mint
    script signs. It closes every other WebSocket, so the P2P party link
    never forms there — the world is what it tests.
    Its first player is signed in from boot (the last-user hint and a
    `current-user` stub, every other `/api` a 503, as `dojo-seal`), because
    the player card's test clicks the other player's ghost and needs the
    card's server half and Add friend (#4541); the second stays a guest.
  - **A real P2P party has one e2e, `dojo-seal.spec.ts`** (doc 62 §9
    lane 7). Its signaling is `e2e/helpers/nostr-relay.ts`, which answers
    the six relays pinned in `PARTY_SIGNALING_RELAYS` inside the spec's own
    Node process through `context.routeWebSocket` (no port, no second
    config), so two contexts of one Chromium pair over real WebRTC without
    touching the public relays. The pages pair through a TURN relay on
    127.0.0.1 (`e2e/helpers/turn-relay.ts`, a small RFC 5766 server the
    worker starts on an ephemeral port), relay candidates only, through
    the helper's `useTurnRelay`, which is `__pmdTestApi.useIceServers`
    (`PartySessionService.useTestIceServers`, dev or `debugHooks` only:
    Trystero's `rtcConfig` with that one ICE server and
    `iceTransportPolicy: 'relay'`), and the spec asserts with
    `selectedPairs` that ICE chose `relay` on both ends. Any other pairing
    depends on the host's network.
    A new two-browser spec imports `test` from `turn-relay.ts`, calls
    `useTurnRelay(page, turnRelay)` before the party forms and asserts the
    pair the same way; no browser flags, no permission grants. The
    register is `e2e/helpers/registry-signer.ts`: an Ed25519 pair generated
    per run, the public half
    handed over through `__pmdTestApi.useRegistryKey`
    (`RegistryService.useTestAttestationKey`, dev or `debugHooks` only),
    and a `page.route` stub of the attestation POST signing with the
    private half. Never a committed key, never `?debug`.
  - **The WebRTC network matrix is `e2e/network/` (tag `@network`), not
    the suite.** `pnpm run test:e2e:network` (config
    `e2e/network.config.ts`). Each row builds a real topology from
    unprivileged network namespaces (`network/topology.ts`: `unshare -rUn`,
    veths, bridges, nftables NAT, `tc netem`), runs each browser inside its
    own namespace, and puts a real STUN/TURN server (UDP and TCP,
    `helpers/turn-server.ts`) on the topology's "internet". The app gets
    those servers through `__pmdTestApi.useIceServers` with policy `all`,
    so ICE picks the route itself. Each row asserts the selected pair
    type and that the party works (seats sync). Rows: same LAN, cone NAT,
    symmetric NAT, UDP blocked (TURN over TCP), 150 ms RTT, 2% and 10%
    loss, and a link drop. A row the app cannot pass today carries
    `knownGap` (`test.fail`), and no row does today: `link-drop-cleanup`
    did until Trystero 0.26, whose shared peer destroys a peer it clears
    on close, and is now a regression guard. It needs unprivileged
    user namespaces and, for the degraded rows, `sch_netem`. Where either
    is missing a row fails with the reason and never skips. The
    nightly workflow `e2e-network-nightly.yml` runs it; the deploy gate
    keeps the loopback relay.
  - **The Zosma crowd probe is `e2e/perf/`, not the suite** (#5460 step 1,
    doc 50 §5.3). `cd e2e && npx playwright test --config=perf.config.ts
    perf/zosma-crowd.spec.ts` (`pnpm run test:e2e:perf` from the app root),
    after `pnpm run e2e:build`. It starts a local relay with
    `WORLD_CAPACITY_MAX` seats (`startWorldRelay({ capacity })`), boots one
    guest into the Square through `useWorldRelay`, and fills the `hub` room
    with the relay's own harness (`load-sweep.mjs --url`, through
    `startRelayBots`, which hands it the relay's ticket secret). For N = 0,
    30, 50, 100 and 200 it prints frame time p50/p95/p99 from an in-page rAF
    sampler, `frameStats()`, the ghosts drawn, the JS heap, long tasks and
    the renderer string. It asserts no time: a fleet box and a CI runner
    render with software GL, so a row means something only against the
    N = 0 row of the same run. It fails only when the relay, the bots or the
    client cannot connect. About four minutes; no workflow runs it.
  - **The suite reads the asset CDN through a disk mirror** (2026-10-29,
    after a Cloudflare wobble failed 47 and 65 specs at boot in build-sites
    runs 40656350368 and 40667441749). `e2e/helpers/asset-mirror-core.ts`:
    the first request for a file in a worker goes to `assets.tahatime.com`
    and is written to `~/.cache/pmd-online-e2e-assets`
    (`PMD_E2E_ASSET_CACHE`). Every later request in that worker is replayed
    from disk. A timeout, network error or 5xx gets the disk copy, and a 4xx
    passes through as itself. Both fixture contexts (`{ game }` and
    `{ page }`) carry it. A spec that calls `browser.newContext` adds
    `await mirrorAssets(context)` itself (`dojo-seal`, `zosma-party`).
    `dungeon-run`'s @smoke test is the one that reads the live CDN
    (`test.use({ assetSource: 'live' })`), and `PMD_E2E_ASSETS=live` turns
    the mirror off for a whole run. Unit spec:
    `src/testing/asset-mirror.spec.ts`.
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
  from 98 tests to 52 (30551ce7c): every spec that only read
  `__pmdTestApi.dungeonState()` or a bag/run-state store, or measured a CSS
  number `ui-scale.config.spec.ts` already derives, became a unit spec, and
  the PR body maps each deleted assertion to where it lives now. It had
  grown back to 102 tests in 56 files by 2026-10-16, counting each loop's
  iterations (count today's with `ls e2e/tests/*.spec.ts | wc -l`). Before adding one, ask whether the thing
  asserted is the engine's (unit spec, the same seed) or the seam's (real
  input through Phaser's window listeners, a real reload, real layout, a
  CDN atlas on a real clock). Layout is two probes in `ui-scale-probe.spec.ts`
  — one desktop, one portrait phone — and a new layout fact goes in one of
  them, not a new file. Only `landing-round-trip` walks a route, because
  reachability is its subject; every other spec warps (`enterRoad`,
  `openHubStation`, `openDistrictStation`) and the route it skipped is proved
  standable in `src/testing/station-reach.ts`.
  - **An e2e test is for a player journey or browser-only wiring.** A new
    zone, arena, NPC line or asset is a unit or table test, not one more
    iteration of an e2e loop. A data table becomes ONE journey plus a table
    check: `base-camp-grounds` gives one camp the whole journey, sweeps the
    other six camps with a ground switch in place each, and leaves each
    camp's picker row, saved choice and night grade to unit specs (its
    header maps them);
    `boss-arena-ambience` enters two boss floors, and every arena is a row
    in `boss-arena-backdrop.spec.ts` and `zone-ambience-real-zones.spec.ts`.
  - **Two tiers: `@smoke` at deploy, the whole suite nightly**. A deploy runs the smoke tier, twelve tests
    tagged `{ tag: '@smoke' }` that walk the journeys a broken build would
    break for every player: the quiz on a fresh save (`quiz`), the beach
    cold open into the plea (`story-act1`), Tiny Woods floor 1 by the menus
    (`dungeon-run`), a reload (`persistence`), the square to a plot and back
    (`plot-round-trip`), the Guild Grounds' dojo into Marowak's Colosseum for
    one paid bout and out again (`colosseum-solo`, which took
    `guild-grounds-round-trip`'s slot on 2026-10-26),
    a home owner's Play into the plaza and their home one road west
    (`home-arrival`), the Kecleon shops (`hub`'s
    first test), two players joining Zosma and chatting in the square
    (`zosma-party`'s chat room, its first test), an own Quick Chat line
    (`chat-own-name`), the desktop layout probe (`ui-scale-probe`'s
    2560×1440) and the public reader (`wiki-navigation`'s first test).
    - Run a tier from `e2e/`: `CI=1 PMD_E2E_WORKERS=1 npx playwright test
      --grep @smoke` (or `pnpm run test:e2e:smoke` from the app root), and
      the whole suite without `--grep`. `PMD_E2E_BUDGET_MIN=5` gives the
      budget reporter the smoke tier's budget.
    - **The smoke budget is 5 minutes of Playwright on one worker and two
      CPUs.** Measured 3.8, 4.1 and 4.2 minutes
      (three runs, 12 passed each, 2026-10-22, `taskset -c 0,1` on a loaded
      box) against 32 minutes for the whole suite the same way. A new
      smoke test replaces one, it is not added: the tier is the player's
      front door, not a second copy of the suite.
    - **`@quarantine` takes a test out of the nightly's verdict** (2026-12-06,
      epic #82): tag it `{ tag: '@quarantine', annotation: { type:
      'quarantine', description: '<date> #<ticket>: <why>' } }`. The nightly
      runs it in a separate pass and lists it, with its age, in the run's
      summary; deploys still run it (a smoke deploy if it is also `@smoke`, a
      full-suite deploy always). Never delete the test; the fix removes the
      tag and annotation. Locally: `npx playwright test --grep @quarantine`.
    - Tagging a test in a `serial` file is safe on its own: `--grep` runs
      only the tagged test, with the file's `beforeAll` (Zosma's relay and
      two players) when it has one, so a smoke test must not lean on an
      earlier test of its file having run.
  - **How to measure it.** In CI, `e2e/reporters/suite-budget.ts` does it.
    It prints one live `::warning title=pmd-online e2e budget::` the moment
    the run passes 20 minutes (live because a killed job never reaches
    `onEnd`). It appends the total, the slowest tests and the slowest files
    to the step summary. It also writes `e2e-timings.json` into the
    `playwright-report-pmd-online` artifact, the per-test source for
    anything finer. Under CI the config's `globalTimeout` (45 minutes,
    `CI_GLOBAL_TIMEOUT_MINUTES` in `suite-budget-core.ts`: the job limit
    minus the steps before Playwright and a margin for the upload) stops the
    run before the job limit cancels it. Run 39024848147 was canceled
    there and uploaded nothing, since the upload is gated on `!cancelled()`.
    A run stopped this way fails the step, and its summary says so and lists
    the tests that did not run. Locally there is no whole-run limit. Locally:
    `cd e2e && CI=1 PMD_E2E_WORKERS=1 npx playwright test`. The variable is
    `PMD_E2E_WORKERS`, not `CI_WORKERS` (that is the config's constant).
- **The e2e suite runs against a BUILT app, not `ng serve`.**
  `pnpm run e2e:build` is `ng build --configuration e2e` into
  `dist/apps/pmd-online-e2e` (deliberately not the production output the
  deploy workflow publishes), and Playwright's `webServer` is
  `pnpm run e2e:serve` (`scripts/e2e-serve.mjs`): `http-server` over that
  build on 4201, with a self-proxy as the SPA fallback. A dev build shipped
  34.7 MB of JavaScript over 100 requests per page load; the e2e build ships
  7.4 MB over 44, and there are ~120 page loads in a run.
  - **It answers GET and HEAD only; any other method is a 405 at once**
    (2026-11-03). The e2e build's `apiBaseUrl` is `/api`, and a bare
    `http-server --proxy` hands a POST it will not serve to its fallback,
    which is itself: one POST held ~8,000 loopback connections open for ~7s
    before a 431. Since #1249 every boot POSTs a presence heartbeat and its
    install id, so at four workers the host's ~28,000 ephemeral ports ran
    out. A spec
    that wants an API answer routes it (`page.route('**/api/**')`); never
    serve the build with the bare CLI again.
  - **The build is its own step, before Playwright; the webServer never
    builds** (2026-11-03). It used to be `ng build && http-server`, and when
    #1241's esbuild 0.28 left `ng build` running after its work was done (a
    ref'd `esbuild --service` child, #3563) http-server never started: the
    nightly died on "Timed out waiting 300000ms from config.webServer",
    saying nothing about the build. Now `e2e:serve` fails at once, naming
    `pnpm run e2e:build`, when there is no build on disk, and prints which
    build it serves and how old it is. A build left over from another
    branch is served without complaint, so build after changing `src/`.
    `e2e:build` runs ng build under `scripts/e2e-build.mjs`: once ng build
    has printed its output location (or that the bundle failed) it has 60s
    to exit, then its process group is killed and the build is judged by
    what it printed ("Application bundle generation complete." and an
    `index.html` pass). Its tests are `pnpm run test:e2e-config`, part of `pnpm run
    test`.
  - That build is optimized, so **`isDevMode()` is false inside it** — the
    builder defines `ngDevMode: false` whenever script optimization is on and
    its own comment forbids defining it back. `environment.debugHooks` (only
    `environment.e2e.ts` sets it) is what re-opens the gate the suite
    needs: `__pmdTestApi` (and the asset gallery panel it opens). The F3 Dev
    tools hub is NOT on it: in the e2e build the hub wants `?dev`.
    `environment.spec.ts` pins that the shipped build never carries it.
  - Do **not** reach for `?dev` (or its alias `?debug`) to fix a missing
    hook. It opens the Dev tools gate (the hub, its hotkeys, the Colosseum
    preview) — the suite is supposed to play like a player. Add the gate to
    `environment.debugHooks` instead. A spec whose subject IS a dev tool adds
    `?dev` with `history.replaceState` and takes it off again
    (`story-act1`'s F3 test, `map-browser`, `story-dev-panel`).
  - Everything still `isDevMode()`-only is therefore OFF for the suite: the
    hub's dev zoom keys and the texture-sweep log. The arcade body outlines,
    district collider outlines, the click logger and the damage trace are
    Dev tools switches now (off by default, `docs/debug-tools.md`).
- **One timeout, 90s, in `playwright.config.ts` — `test.setTimeout()`
  calls do not get added.** One exists, `home-3d.spec.ts`'s 180s camp walk,
  whose comment carries its measurements; it is the exception to remove,
  not a precedent. 66 of them
  (211 minutes of declared budget, against a suite averaging 63s a test)
  were deleted on 2026-09-22; every one had been raised by somebody whose
  spec went red. A spec that cannot finish in 90s is a bug to file. The one
  escape hatch is `test.slow()` (×3) with a comment naming why (`grep -rn
  "test.slow()" e2e/tests` for today's list; twelve tests had it on
  2026-10-18): `dojo-seal`, `garden-breeding` (both),
  `restaurant`, `secondary-terrain`,
  `story-act1`'s beach cold open, `turn-pacing-probe`, `weather-overlay`,
  and since 2026-10-18 `landing-round-trip`, `lugia-finale`,
  `tutorial-rescue`'s rescue walk and `tutorial-skip`'s second-floor case.
  Each boots more than once (`dojo-seal` boots two players, pairs them and
  enters the arena on both), waits on a day roll, reads a whole story scene
  through the real box (the cold open), or (the restaurant) runs a
  forty-second shift on the real clock (shortened from the shipped minute
  through `restaurantTutorialSeconds`). The four added on 2026-10-18 each
  timed out on CI run 39111310747 at about twice their time on the
  operator's box: a walk bounded by the game clock, two floors by keyboard,
  or twelve portrait-checked lines and a boss fight.
  - **A page boot is not charged to that 90s.** The worker's first boot
    (`workerGame`) and every later one (`game`: the recycle after twelve
    tests, or the recovery after a failed reset) run in fixtures with their
    own `timeout`, `BOOT_TIMEOUT_MS` in `e2e/helpers/fixtures.ts`, whose
    comment sizes it. Before, a recycle or recovery ran inside the warm
    reset, so the test that drew one lost a boot's worth of its own 90s. (A
    worker start already had a slot of its own: Playwright 1.60 gives a
    worker fixture without a `timeout` the project's 90s.) The warm reset every test
    gets (`warmGame`) is still on the test's clock, because it is part of
    what a test costs. A boot on its own clock is also left out of the
    test's reported duration, so each one is recorded as a `pmd-boot`
    annotation and `e2e-timings.json` carries it as `bootMs`.
- No e2e spec asserts wall-clock. `turn-pacing-probe.spec.ts` used to
  (`rounds.max < 2000`) and failed on `main` whenever the box was busy;
  it now asserts the engine's own stall tally (`awaitAnimation` counts the
  awaits its 2s bound cut short → `__pmdTestApi.turnPacing()`), and bounds
  its walk by turns taken rather than presses or seconds. Timings there are
  printed as diagnostics — if you are tempted to assert on one, read that
  spec's header first.
  - **…and a `waitForTimeout` is a wall-clock assertion with the assertion
    left out.** Thirty-four became nine, then six when the walks became
    warps (2026-09-22), and THREE on 2026-10-16 (`turn-pacing-probe`'s
    press cadence and `base-terrain`'s 220ms hold). Every survivor is meant
    to be a COMMAND ("hold this key for 220ms") with a comment saying so;
    nothing waits FOR anything on a timer. `grep -rn waitForTimeout
    e2e/tests` lists them: today `turn-pacing-probe`'s two and one 2s wait
    in `zosma-party.spec.ts`, which is not a command and should become a
    wait on state. `base-terrain`'s hold went on 2026-10-21: a timed
    hold walked ~95px on a runner whose round trips stretched it, and its
    walk now lets go of the key on the walker's position, polled each frame
    in the page (`walkAxis`), measuring and leading the carry past it. The replacements are the vocabulary to reuse:
    `takeTurn` (the engine's turn counter), `walkerRested` / `walkerSettled`
    (two equal position reads, which a moving body cannot produce),
    `nextFrame`, `waitForFloor`, `waitForPlayerControl`,
    `__pmdTestApi.chatReady()`, `openHubMenu` (`helpers/hub-menu.ts`: Tab
    TOGGLES the menu, so it presses once on `__pmdTestApi.hubMenu().canOpen`
    and never again because the menu had not painted yet),
    `waitForSceneRevealed` (`helpers/scene-reveal.ts`: a district's camera
    lifted from alpha 0 and done fading in, before anything reads a frame
    for pixels or text; its 400ms fade is 24 frames of a held game clock),
    and for a story
    box `advanceReadyLine` (`opens: <selector>` when the talk ends in a
    dialog rather than a beat) (`helpers/tutorial-story.ts`), which waits in the page
    (`waitForFunction`) rather than with an `expect.poll` a line, whose
    backoff (100/250/500/1000ms) a press could wait out twice a line. Two
    tutorial tests ran out their 90s in that wait in run 39570418331. A
    story line is also a count of round trips, each about a frame on a
    runner: three a typed line, five a typing one (one in-page wait that
    captures and focuses Continue, keyboard presses, one in-page answer
    each). It was eight and ten, with an `ElementHandle.press` at ~0.8s, and
    the same two tests ran out their 90s on that in run 39670517283.
    A sleep added back will pass on this box and fail on a runner at `simSecondsPerSecond: 0.19`, which is the only box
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
  - **A lazy `import()` a test starts must end inside that test.** Vitest
    ends every file by rejecting the worker's pending RPCs (one request per
    file under `vitest-recycling-pool.ts`), so a module fetch still in
    flight at a file boundary fails with `EnvironmentTeardownError`. The
    module mid-evaluation that wanted it keeps that rejection cached for the
    rest of the worker, and every later file importing it collects 0 tests
    (run 43561426986, 2026-11-14: `AppComponent`'s un-awaited test API
    chunk emptied two test-api spec files). The setup file awaits the test
    API's loads after every test (`test-api-chunk-loads.ts`). A spec that
    sets off another lazy load awaits its handle (`ChatService.busReady`)
    or provides a stand-in loader. An error naming a spec that never
    imports lazily is the norm here: the "recorded callstack" is the
    LAST file to request the importing chunk, not the one that started the
    load.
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
  config in the workspace uses it. Every run prints one line:
  `[vitest.config] 1 worker(s): 24 cores visible, cgroup CPU quota 4, 7.2 GiB memory (4.8 GiB free + 2.4 GiB this run's) (cgroup limit 8 GiB) → limited by memory`
  (on that box the quota would allow 3; the memory bullet below caps it).
  - **…and to the memory left on the box** (2026-10-05). Fleet jobs #2098
    and #2102 died with exit 134 (V8 out of memory) in this suite, on a box
    with no CPU quota: 23 workers. `vitest.config.ts` passes the suite's
    measured cost (`SUITE_MEMORY`: 6.75 GiB main, which covers `ng test`'s
    build peak with one worker beside it, and 1 GiB a worker; re-measured
    2026-11-03 as PSS with `node scripts/measure-suite-memory.mjs 1 2 3 4`,
    the table and both rules beside it), and the helper caps the workers
    to what fits in the tighter of the host's free memory and the cgroup's
    (`memory.max` / `memory.limit_in_bytes`) plus what `ng test` already
    holds when it reads the config, keeping 1 GiB spare. An 8 GiB container
    gets 1, an idle 32 GB box ~22. **Exit 134 or a "Fatal process out of
    memory" → read the line's memory figure first**, and re-measure
    `SUITE_MEMORY` (that script) after an Angular or esbuild bump or if the
    suite has grown. `VITEST_MAX_WORKERS=N` overrides
    the count (vitest 4 honors it itself; the line says so).
  - **Exit 10 and `[vitest.config] refusing to start: …` is a box too small
    for the suite, not a failing test** (2026-11-03). When the cgroup's memory
    LIMIT is below `SUITE_MEMORY`'s main plus one worker (~7.75 GiB), no
    worker count fits, so `vitestWorkers` exits `MEMORY_LIMIT_EXIT` (10)
    before vitest starts rather than swap for a quarter of an hour and die as
    a "test failure". Run the
    suite where the limit is larger. `VITEST_IGNORE_MEMORY_LIMIT=1` starts it
    anyway; `VITEST_MAX_WORKERS` does not lift it (one worker is already the
    smallest run).
  - **Specs "fast alone, slow in the full run" → read that line first.**
    Workers above the quota is the regression (look for test durations in
    whole multiples of the 100ms CFS period); NO line at all means the config
    never loaded, because a wrong `runnerConfig` path is accepted in silence.
    Raising a spec's timeout hides this; it does not fix it.
  - `--runner-config vitest-order-probe.config.ts` REPLACES this config
    rather than adding to it, so a probe run prints `[order-probe]` instead
    and runs one worker by design.
  - Every vitest config and helper at the app root (`vitest.config.ts`,
    `vitest-order-probe.config.ts`, `vitest.dir.config.ts`,
    `vitest.colosseum.config.ts`, `vitest-recycling-pool.ts`,
    `vitest-profile-reporter.ts`) is in `tsconfig.spec.json`'s `include` —
    a root file outside every tsconfig is one the typed lint refuses to
    parse and `tsc` never checks. A new one goes there too.
- **A backtick inside a `template:` or `styles:` template literal ends it.**
  The rest of the file then parses as code and you get `TS1005: ',' expected`
  / `TS1135` pointing at a line that looks innocent. The usual culprit is a
  CSS or HTML COMMENT quoting a property or directive in backticks — which is
  the house style for comments everywhere else in this repo, so it is easy to
  write and hard to see. Three agents hit it in one day (2026-09-20), most
  recently `daily-dig.component.ts` quoting `--lib-game-ring-clearance`.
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
  `pnpm dev` (port 4201, assets from the local folder) using the `window.__pmdTestApi` hooks
  (`completeQuiz`, `recruitPartner`, `markStoryBeat`, `openHubStation`,
  `dungeonState`, `currentScene`, …).

## Where a file goes

- A feature is one folder: `src/app/features/<feature>/` with `config/`,
  `lib/`, `scenes/`, `services/`, `ui/`, `ui/dialog/` and `view-3d/` (only
  the ones it needs). The features are colosseum, dev-tools, dungeon,
  fishing, home, multiplayer, online-consent, player-notices,
  player-stories, restaurant, rhythm, settings, story, town and wiki. A new file for one of them goes in
  its folder, never in `core/` or `shared/`.
- Features import each other in one direction (`pmd/feature-order`): a
  feature may import the ones listed before it in `FEATURE_ORDER`
  (`eslint-rules/feature-order.mjs`: online-consent, multiplayer, player-notices,
  story, dungeon, home, restaurant, rhythm, fishing, colosseum, town,
  player-stories, settings, wiki, dev-tools).
  The back edges that predate the rule are counted in
  `eslint-suppressions.json` and only shrink.
- `src/app/core/` and `src/app/shared/` are the platform: what several
  features use. They do not import a feature (`pmd/no-feature-import`, no
  exceptions left).
- A feature's dialog goes in `ui/dialog/`: the dialog audits sweep that
  folder and no other feature folder.
- `src/app/shell/` is the composition root: the files that know every
  feature at once. The game host (`phaser-game/`, with the overlay that
  mounts each feature's HUD), the front-door scenes (`scenes/`: Boot,
  Preloader, Title, Main menu), the scene list (`game-scenes.ts`) and the
  test API (`test-api/`). What the platform needs from it arrives through a
  token `app.config.ts` provides. Nothing under `core/`, `shared/` or
  `features/` imports the shell (`pmd/no-shell-import`).
- A scene leaves for another by key: `this.transitionTo(Scenes.Plot, data)`
  (`transitionToLazy` for a scene that is its own chunk). The class comes
  from the scene catalog, so a scene never imports another scene; a new
  scene is added to `shell/game-scenes.ts`.
- No import cycles at run time (`scripts/check-import-cycles.mjs`, part of
  `pnpm run lint`). Do not get out of one with a lazy `injector.get()` or an
  `import()`: fix the direction. Move the shared piece to a file both sides
  import, have the lower service expose a method the upper one calls, or
  provide it from the shell.
- A class declares what it depends on with `inject()`. `injector.get()` is
  a lint error under `core/`, `shared/` and `features/`
  (`pmd/no-injector-get`). When a class must build without a heavy service
  (a menu that only lists who is online, a platform piece that needs
  something a feature owns), give it a seam: a narrow `InjectionToken` with
  a default that is safe to use, and a `provideX()` beside the real thing
  that `app.config.ts` calls. `GAME_CLOCK`, `PARTY_ROSTER`, `RUN_MEAL`,
  `UI_TEXT`, `ARRIVAL_MOVES`, `DEV_TOOLS` and `HANDBOOK` are the pattern
  (`scripts/restructure/README.md`, "Dependencies are declared").
  `shell/app-seams.spec.ts` fails when a `provideX()` is defined and not
  called in `app.config.ts`.
- A dialog another feature opens is opened by key:
  `dialogs.openDialog(STORAGE_DIALOG, { data })`, never by importing the
  component across features. The key (`core/dialogs/<name>.dialog.ts`,
  `dialogKey<Data, Result>('name')`) types the data and the result; the
  component names it (`static readonly dialogKey`) and its feature
  registers it (`provideXDialog()` beside the component, called in
  `app.config.ts`). That import is on the start-up path, so a dialog only a
  scene opens goes in `shell/world-dialogs.ts` instead (`registerDialog`):
  the scene chunks bring it. A dialog opened only inside its own feature keeps the
  direct `dialogs.open(Component)`.
- A service that needs timers, listeners or a request to do its job arms
  them in `start()`, which its provider or the game host calls at boot
  (`ServerClock`, `PmdAuthService`, `PartyRejoinService`), not in its
  constructor.
- Moving files: `scripts/restructure/README.md` (the move tool, the path
  checks to run after it).

## Canonical helpers — never re-inline these

- Dialog chrome: `PmdDialogFrameComponent` (+ global `.pmd-button`,
  `DialogService.confirm()`). Never hard-code panel borders/backgrounds in
  a dialog. Content inside `@if` blocks cannot reach projection slots.
  `DialogService.open<T, D, R>` types what `closed` emits — pass `R`,
  never cast `closed`.
- Progression gates: `evaluateGate` (`shared/lib/progression-gate/gate.ts`) over a
  `buildGateSnapshot` of the save. Zone visiting already has its gate:
  `ZoneAccessService.canVisit(slug)` reads `ZONE_ACCESS`
  (`shared/config/town/zone-access.config.ts`, one explicit row per registry zone,
  missing rows closed). **Nothing calls it yet on purpose** (owner,
  2026-11-14): players reach zone maps only as home grounds and previews, and
  `enterZone` is dev-only. Whatever first lets a player walk into a zone calls
  `canVisit`; do not write a second zone gate, and do not delete this one as
  dead code.
- Grid math: `shared/lib/grid/grid-util.ts` (direction tables,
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
  `shared/lib/util/rng.ts`; each consumes exactly one seeded draw
  (determinism). A seed hash or a fresh stream is `hashString`/`mulberry32`
  from `@singularity/pmd-contracts`, and a (seed, n) sub-seed — a floor, a
  round — is `rng.ts`'s `mixSeed` — never a new private copy. The copies
  left are different shapes on purpose (`kitchen-rng.ts`'s serializable
  state, `floor-state.ts`'s numeric hash, `yard-games.ts`'s stream seed,
  `save-content.ts`, `schema-fingerprint.ts`, which may not import);
  `rng-dedup.equivalence.spec.ts` pins the swapped ones bit-identical.
- Small guards and math: `shared/lib/util/` — `isRecord` (a plain object,
  arrays EXCLUDED; every `parse*` reader starts there), `clamp`/`clamp01`
  (`low` wins on an inverted range, NaN passes through) and `mintId()`
  (`randomUUID` with the non-secure-context fallback; its argument prefixes
  only the fallback). Never a private copy; a different rule gets its own
  name (`audio-graph`'s `safeGain`, `dojo-ruleset`'s `clampWhole`).
- Tuning numbers: ALL of them go in `shared/config/balance.config.ts` —
  multiplayer timings too (`partyPresenceIntervalMs`, `floorHashIntervalMs`,
  `yard*`, `homeVisitHostTickMs`); `multiplayer/protocol.ts` keeps only
  wire-semantic constants. `BALANCE.starterLevel` is THE starting level.
- The online-play gate: `OnlineConsentService` (`features/online-consent/`).
  Every online mode a player starts (a P2P party, so tables, spars, the café
  and home visits too, and Zosma) asks it before opening the room:
  `if (!consent.allowedNow() && !(await consent.gate())) return;`. It reads
  `GET /pmd/online/standing`, shows the notice until `POST
  /pmd/online/consent` lands, and shows a ban with its appeal link. What
  starts by itself (a reload's rejoin) uses `allowedWithoutAsking()`, which
  never opens a dialog. Guests, offline play and a build with no server are
  never asked. `online-gate-callers.spec.ts` fails a new room opener that
  skips it; `online-consent-notice.spec.ts` pins the notice's English to
  `ONLINE_CONSENT_VERSION` (pmd-contracts), so editing the text means a bump.
  Behind it, inside `joinParty` / `joinWorld`, `ONLINE_PLAY_GATE`
  (`core/services/online/`, filled by `features/player-notices/`) closes
  online play for an admin notice the player has not acknowledged, or a ban
  in its polled standing.
- Multiplayer: `electHost()` (`features/multiplayer/lib/host-election.ts`) is
  the one election — the channel owns only its candidate set. Every party
  channel's payload goes through a `parse*` validator in
  `features/multiplayer/lib/parse.ts` before it touches state; a new channel
  without one is a bug.
- Account session: ngx-auth's COOKIE session (owner 2026-11-10, LIB-05;
  doc 09 §3). `PmdAuthService` is the game's view of it (`isSignedIn`,
  `user`, `sessionReady`, `accountVersion`), started by `providePmdAuth()`;
  HttpClient goes through `authInterceptor`, and a `fetch` to api-time is
  `pmdApiFetch(path, init, this.auth)` (`shared/lib/http/pmd-api.ts`:
  `credentials: 'include'`, one renewal and retry on a 401). The app holds
  no token, so nothing attaches an `Authorization` header
  (`cookie-session.spec.ts` fails one). Gate a signed-in call on
  `isSignedIn()`: offline or in an outage it stays true on the
  last-known-user hint (`pmd-auth-last-user`, an id only), because an
  unreachable api-time is never a sign-out. A spec that only injects the
  service gets it un-started and signed out (and its `sessionReady` never
  resolves); a spec that needs an account mocks it, or takes the real
  session from `src/testing/fake-auth-session.ts`.
  - **Refreshes are serialized across tabs** (api-time #620 rotates the
    refresh token on use, and a spent one presented later ends the whole
    session). The token is an httpOnly cookie, so tabs already share the
    rotated one; ngx-auth's `SessionStore.refresh` takes one Web Lock per
    origin so two tabs never send the same cookie at once, and a tab that
    waited while another refreshed sends nothing. Never refresh around it
    (always `store.refresh()` / `renewSession()`).
  - **A cookie session can turn up with no hint** (storage cleared, a
    legacy logout that failed, a sign-out api-time never heard, Google's
    bare return, an offline start whose retry gets through), so
    `sessionReady` waits for the first restore's answer either way, and
    every new account session is announced on `sessionStarted$`.
    `SyncService` reconciles on each one, and **no push leaves before that
    session's reconcile got an answer from the server**: a failed GET
    pushes nothing (api-time refuses only an OLDER `savedAt`, and a push
    stamps now, so a blind PUT wins). `sync.cookie-session.spec.ts` pins it
    over the real `SessionStore`. A stand-in `PmdAuthService` given to the
    real `SyncService` needs `sessionStarted$`, `sessionChangedElsewhere$`,
    `accountChangedElsewhere$` and `signedOut$` (`NEVER` will do),
    `signedOutOnPurpose()` and `whenSettled()`.
  - **The local save has an owner** (`sync/save-owner.ts`, review of
    #1388): recorded at the first answered reconcile, read off the sync
    stamp on a device from before.
  - **One local save per account, plus a separate guest save** (owner
    2026-12-13, the superproject's `guidelines/platform/account-management.md`
    §7, option B). Another account's save is never pushed for, or shown to,
    the account signed in: it is kept under its owner's id
    (`pmd.sync.parked.<id>`, it comes back when that account signs in here
    again), and the account gets its own kept save, its cloud save, or a new
    save (`SyncService.resolveNotMine`). The guest's save (no owner) is never
    pushed as anyone's (`mayPushAs`): it is kept apart (`pmd.sync.parked.guest`)
    while an account plays, and offered ONCE to an account with no save, or
    only a save with no progress (`ForeignSaveOffer.guest`,
    `pmd.sync.guestOffered`). Sign out ON PURPOSE (here, another tab, or a
    Switch account whose sign-in ends with nobody: `PmdAuthService.signedOut$`,
    told from an expiry by `SIGNED_OUT_ON_PURPOSE_KEY`) keeps the account's
    save and brings the guest's back, or starts a new guest game
    (`leaveAccountSave`); an expired session moves nothing. Switch account
    moves the save once, for the account that signs in. A tab past the title
    whose save another tab swapped reloads into it (`followElsewhere`). A
    save whose owner only its sync stamp names keeps the old "carry it over"
    question. Another tab switching accounts is a new session here
    (`sessionChangedElsewhere$`, the last-user hint's `storage` event), and a
    PUT whose session moved while it was built is dropped before it is sent.
    A restore into the local save (another account's cloud save, a parked
    one coming back) is marked pending in the owner record BEFORE its
    import, and the owner write after it clears the mark (review of #1392):
    `importBlob` is not rollback-atomic, so a pending save is nobody's. It
    is never parked or pushed, and the next reconcile redoes the restore.
    A parked copy is never overwritten unless the owner key says the local
    save is that account's.
    `sync.account-switch.spec.ts` pins all of it over the real session.
  - **Sign out is api-time's to confirm** (review of #1386): the player
    stays signed in until it answers, and a failed one is
    `logoutState() === 'failed'`, which Settings → Account says out loud
    with the one button turned into Try again. Never publish signed out
    locally over live cookies: a reload signs the player straight back in.
- Errors: a write nobody awaits ends in
  `.catch(crashReports.reportRejection('<where>'))`
  (`CrashReportService`); anything else uncaught already reaches it through
  `CrashReportingErrorHandler`. In the production build it goes to the
  `pmd-online` Sentry project, ERRORS ONLY for the free tier. The tracker
  is ngx-utils' `CrashReportService` / `provideCrashReporting` (shared with
  tt-budget and client-time since LIB-12); the game's `CrashReportService`
  extends it with the save-closed path and connectivity breadcrumbs, and
  `pmdCrashReportingOptions` is where its DSN, tunnel, release and
  `BALANCE` bounds go in. A change to the SDK, the dedupe or feedback is a
  `libs/ngx-utils` change. The SDK is
  `@sentry/browser`, bundled as a lazy chunk (ngx-utils' `sentry-sdk.ts`, fetched
  from the game's own origin on the first report). It uploads through
  api-time's `/api/pmd/issues` tunnel (`environment.sentryTunnel`), not
  Sentry's ingest host, so an ad blocker stops neither (cea3cee5, #1569).
  `sentryInitOptions` keeps tracing and replay at an explicit 0 and drops
  the SDK's own window/timer capture, so the dedupe and per-session cap
  stay the only gate. Never install `@sentry/angular`; never `setUser`.
- Slow or failing links (2026-10-28, after an edge took 5-20s per file for
  a day and the game sat on its loading screen saying nothing). Three parts,
  each with one home:
  - **The banner** is ngx-ui's `ConnectionHealthService` + `lib-connection-health-banner`
    (`provideConnectionHealth` in `app.config.ts`; pmd's
    `ConnectionBannerComponent` adds the pad's Y → `ConnectionStatusDialogComponent`).
    It hears HttpClient (`connectionHealthInterceptor`), fetch to the API,
    Resource Timing for the page and the CDN, failed scripts and chunks, and
    `record()` from the game. Thresholds are `connection-health.ts`'s
    (median over 3s: amber; three failures in a row: red); a new loader
    reports a TIMEOUT through `record`, never a 404.
  - **The boot watchdog**: `index.html`'s inline notice until Angular is up
    (`window.__pmdBoot`), then `BootWatchService` + `BootNoticeComponent`.
    Its numbers are `BALANCE.bootWatch`; `boot-watch.spec.ts` holds the
    inline copies (and `main.ts`'s chunk retry delays) equal. A new boot
    step needs its own bound (`BootStep.limitMs` is the backstop), and
    anything retryable registers with `BootWatchService.setRetry`.
  - **The offline shell**: `@angular/service-worker`, production build only
    (`ngsw-config.json`, `environment.serviceWorker`). `AppUpdateService`
    checks for deploys and prompts; a version that fails to install, or
    an unrecoverable worker, gets the worker unregistered. Nothing reloads
    by itself. Kill switch: deploy without `ngsw.json` (a 404) and every
    worker deletes its caches and unregisters. Never put `version.json` (the
    deploy stamps it after the build) or `/api` in a group;
    `ngsw-config.spec.ts` says why. Scripts sit in a LAZY `scripts` group;
    the shell prefetches only the boot closure, which `build` moves there.
  - **The boot JS cap** (audit PMD-04, 2026-11-11). Angular's `initial`
    budget only sees main's static imports and cannot fail, because
    `main.ts` `import()`s the app. `pnpm run build` therefore runs
    `scripts/boot-js.mjs` after `ng build`, reading the production build's
    `stats.json`. It sums main, its static imports, the chunks main.ts
    awaits and their static imports (212 files, 11.0 MiB raw, 2.8 MiB
    gzip on 2026-11-11), fails above `BOOT_JS_BUDGET.maxBytes` with the
    largest chunks and what is in them, and then writes that closure into
    `ngsw.json`'s prefetched shell. Something new that the title screen
    does not need goes behind a dynamic import, not into a raised cap.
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
  **At most 13 collections** (rxdb 17's free tier; doc 74,
  `save-collection-cap.spec.ts`): a new local-only record is a new
  `pmdLocal` kind (a sub-schema, a `pmdLocal` bump, read and written only
  through `localRows(pmdLocal, kind)`), never a new collection, and a name in
  `RETIRED_SAVE_COLLECTIONS` is retired for good (the fold would take a
  collection by that name for a pre-merge one).
- Canvas text a player READS (a walk-up prompt, a nameplate, a signpost,
  the title screen's lines, a damage number): `addReadableWorldText` /
  `makeWorldTextReadable` (`shared/lib/canvas-text/screen-text-size.ts`),
  never a bare `addWorldText`. It holds the label to the chat bubble's rule
  — at least `BALANCE.canvasTextMinCssPx` CSS px on screen, times the
  player's text size — and re-rasters it on every change of its scene's
  LIVE camera zoom (read before each frame, down to the dungeon wheel's
  `BALANCE.dungeonZoom.min`), canvas size, render scale and preference
  (owner 2026-10-22: the Guild Grounds' prompt was 6 CSS px on a phone held
  upright, and text must read "at ANY zoom level"). Whatever is laid out around
  a raised label listens for `WORLD_TEXT_RESIZED` (`stackedLineYs` for a
  stack of lines, `title-layout.ts` for a screen). Lettering painted onto a
  piece of art at the art's own size (the café's name plate, the stadium's
  marquee) stays a plain world label. `__pmdTestApi.worldTextSizes()` and
  `e2e/helpers/readable-text.ts` measure it in a browser.
- Tile→pixel: `tileToWorld()/worldToTile()` next to DungeonConfig.
- Keyboard defaults: Phaser's `KeyboardManager` listens on **window** and
  `preventDefault()`s every captured key — and `createCursorKeys()` /
  `addKey()` capture by default, so the walker's SPACE/arrows/WASD are
  captured process-wide from the moment a scene builds its player. That
  canceled the browser's own behavior for whatever had focus elsewhere
  (SPACE on a checkbox, a typed space, arrows on a volume slider —
  playtest 2026-09-12). `shared/lib/input/scope-phaser-keyboard.ts` scopes
  the preventDefault to keys the focused control is NOT going to act on;
  it is installed once, right after the `Phaser.Game` is constructed. If a key
  "does nothing" in a dialog, check that file before patching a control —
  and never widen the capture instead. Scoping only the default action,
  never the dispatch, is deliberate: swallowing the event desynchronizes
  `Key.isDown` when a keyup lands after focus moved.
- Portraits: `loadSpeciesPortraitUrl` / `loadSpeciesArt`
  (`shared/lib/portraits/species-portrait.ts`) for any static
  species face. They resolve by DEX NUMBER and forme
  (`portraitVariantsFor`, the generated `PORTRAIT_FORMS`), never through
  `getPMDSpriteInfo(...).spriteId`: that is '0000' for the 45 sprite-less
  species, and portrait 0000 is SpriteCollab's placeholder Bulbasaur
  (Squawkabilly-Blue, 2026-10-20). A Pokémon's art status ("Full art" /
  "Portrait only" / "No art yet") is `SpeciesArtNoteComponent`, fed by the
  same lookup (`SpeciesArtCache` for a list). A Minecraft arrival PMD shows
  as its species carries `arrivedAs` (an Unown that came as Unown-B): its
  portrait AND sprite form is `arrivedFormVariant` (`pmd-portrait.ts`, the
  same SpriteCollab form numbers), passed as `arrivedAs` to the portrait
  lookups and the cache and picked up by `spriteVariantFor`; its words are
  `arrivedAsLine`, in the row's accessible name, never art alone.
  - **The lookups take a `PortraitSubject`, never a species string**
    (owner 2026-12-10: a shiny Groudon in the Set Out footer showed the
    plain portrait under a ✨, because the footer asked for the species).
    `portraitOf(pokemon)` for any Pokémon somebody has (a roster entry, a
    peer's presence, a vault or market row, a Minecraft arrival: its coat and
    arrived form come along), `speciesPortrait(species)` for a face that is
    nobody's (a wild list, a boss, an NPC, a dex page, a species being
    picked). Carry the subject on the row's data (`SettingOutMember.portrait`,
    `VaultPick.portrait`, a `TradeSummaryLine`'s), so the template never
    rebuilds it from a species. A shiny keeps its ✨ badge beside its own
    shiny face (the cue that is not color, WCAG 1.4.1); the base portrait
    under it is only the fallback for a species with no recolor.
    `portrait-subject.guard.spec.ts` lists every `speciesPortrait` caller
    with its reason, and every file that builds a portrait by hand
    (`buildImageUrl`, `getFace`, `portraitVariantsFor`, ...) with how it
    resolves the coat; a new one fails it until it is listed. A canvas
    portrait (the emote bubble) takes the body's coat from
    `PMDAnimationDriver.portraitCoat`.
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
  A sprite's COAT (shiny, mega) is `features/dungeon/lib/dungeon-player/
  sprite-variant.ts`: `spriteVariantFor(entry, rule)` for anything the
  player owns, `peerSpriteVariant(peer, 'dungeon' | 'town')` for a peer,
  spread into `loadPokemon`'s opts (or `HubWorldPlayer`'s / a cutscene
  `spawn`'s `variant`). Mega shows only in a dungeon (`MegaRule`). A
  manifest variant is read by NAME (`variantTraits`) — the CDN's flags are
  snake_case and wrong (a plain Mega flagged `is_shiny`), which is why no
  coat ever switched before 2026-09-30.
  Re-measure with `pnpm run measure:sprite-load` (offline, live CDN) or
  `__pmdTestApi.spriteLoadStats()` (wherever the test API is on: the dev
  server or the e2e build); `sprite-load-meter.spec.ts`
  locks the per-set numbers against a committed real-byte fixture.
- Scenes: `BaseScene.onBus()` for EventBus listeners (auto-cleaned;
  raw `EventBus.on` in a scene is a leak), `BaseScene.onFrame()` for an
  `update` / `postupdate` / `preupdate` listener (removed at shutdown, and
  its return value removes it early; a scene is reused across visits, so a
  raw `this.events.on('update', …)` ran once more per visit, audit PMD-03 —
  `pmd/no-raw-frame-listener` fails one in `core/scenes/**`) and
  `BaseScene.transitionTo()/transitionToKey()` for scene handoffs.
- Outdoor maps: `DistrictScene` (features/town/scenes/district, doc 32 §6). A new
  map is a `DistrictDescriptor` plus the hooks — never a new copy of
  anchors / object-layer colliders / fixed-zoom lerp camera / crisp world
  text / nearest-within-radius `[E]` prompt / exit zone with walk-into
  intent / presence + ghosts / click logger. The hub is a `DistrictScene`
  too since H4 (`HubWorldScene extends DistrictScene`, no plumbing of its
  own), on the same helpers from `district-map.ts` +
  `district-plumbing.ts`; if you are about to write a second one of those,
  there is no second copy to fall back on. One prompt radius for all
  maps: `BALANCE.walkUpPromptRadiusPx`. Map collision fixtures come from
  `pnpm run emit:map-obstacles <map>`, and `src/testing/station-reach.ts`
  is what proves a station can actually be walked to.
- 3D views (three.js, doc 67): a view draws the 2D scene's frame
  (`PlotFrame`, `Home3dRoomFrame`, both built from `walk-frame.ts`), and the
  Phaser scene keeps simulating behind it — never a second simulation.
  - **Camera:** `StageSetCamera` (`shared/lib/three/stage-set-camera.ts`,
    numbers in `STAGE_SET_CAMERA`). It has a fixed pitch, azimuth stops that
    can never reach the set's unpainted back (±π/4 at most), damped zoom and
    follow, `cinematic()` / `release()` for a story's director, and reduced
    motion snaps every ease. Map keys onto it; never write a new orbit for a
    stage set.
  - **Models:** `PmdModelLibrary` (`shared/lib/three/pmd-model-library.ts`)
    over `MODEL_REGISTRY` (`shared/config/model-registry.ts`). A
    `placeholder` row returns the caller's own drawing with no request. A
    `shipped` row is HEAD-checked, falls back on a miss, and reports a
    timeout to `ConnectionHealthService.record`, never as a 404. GLTF and
    Draco stay dynamic imports (`pmd-model-library-chunk.spec.ts`), and
    models render smooth (owner). Never a bare `GLTFLoader`.
  - **Video settings:** `GraphicsSettingsService` (`core/services/graphics/`)
    is THE store a 3D view reads (`settings`, `limits`), applied live; its
    presets are `GRAPHICS` (`shared/config/graphics.config.ts`, the camp
    slice's table, never new numbers), Auto is `GraphicsAutoRun` fed the
    view's drawn frames (on a software rasterizer its verdict is the
    `software` row below Low, never a choice: doc 67 §9.2), and a model's tier file comes from
    `modelFileCandidates` (`model-tiers.ts`, the CDN's
    `models/manifest.json`, falling back DOWN). Tiers are derived with
    `pnpm run models:tiers` (doc 67 §9.1). The camp, the home room and
    Whiscash Pond's lake read it, all live (`setGraphics` / `setLimits`);
    the camp and the lake measure for Auto (each runs `GraphicsAutoRun`,
    with the once-per-device step-down notice), and the room tells the
    store its GPU before its first frame. The lake reads the store's rows
    as its own levers through `FISHING_3D.graphics` (`lakeGraphics` in
    `lakeside-scene.ts`: Light water at Low and software, the shore thinned by foliage density
    and cover share, the fog bounded by the draw distance). The Colosseum
    still reads only `ThreeQualitySettingService`.
  - **Renderer lifecycle:** `ThreeStage` (`shared/lib/three/three-stage.ts`,
    doc 67 §3.1): the `WebGLRenderer` behind a protected `createRenderer`
    seam, the RAF loop (dt clamped to 0.1 s, a throw to `onFrameError`),
    the fps cap's gate `frameDue` (a frame not due skips draw, render and
    the bench count, and the next draw's dt runs from the last drawn frame),
    `bench`, `resize` with a density cap per quality, the context-loss
    listener and a `dispose` that ends in `forceContextLoss()`. The owner
    fills `stage.scene`, places its camera in `draw`, and frees what it
    built before `stage.dispose()`. `Home3dScene` and `LakesideScene`
    compose it (the lake sets `LinearSRGBColorSpace` back after building
    it, doc 44 §5.3, and holds its fps cap through `frameDue` over a
    `GraphicsFrameCap`); `Camp3dScene` and `colosseum-3d-scene.ts` still carry their own
    copies, and move onto it next (the camp's `GraphicsFrameCap` becomes its `frameDue`). Never write another one. Live actors as billboards are
    `PmdActorBillboards` (`shared/lib/three/pmd-actor-billboards.ts`).
  - **Post chain:** `createStagePost` (`shared/lib/three/stage-post.ts`,
    #4819): GTAO, bloom and `OutputPass`, the numbers the view's
    (`CAMP_3D.post`, `HOME_3D.post`), its addons a lazy chunk both chunk
    specs hold out. The view names what the AO normal pass must not see
    (`hiddenFromAo`). A view tuned drawn straight (the room) also names
    what it blends over the picture (`afterOutput`: blobs, glows, UI marks),
    which is drawn after the output as a straight render draws it. The room
    uses it where AO is on (`home3dPostWanted`), the camp wherever AO or
    bloom is. Never write a second composer.
  - **Phaser behind a view:** `PhaserLoopPark.simulate(game, { hideCanvas:
    true })` steps the scene headless and hides its canvas, and `wake()`
    shows the canvas again only on Phaser's first DRAWN frame. A canvas
    nobody drew on still holds the frame from before the view went up, so
    showing it at once flashed that stale picture. The west road's exit
    went black in 3D, showed the road, went black again, and only then
    reached the square (owner playtest 2026-11-20,
    `phaser-park-canvas.spec.ts`). Never toggle the canvas's `visibility`
    by hand.
- UI tokens: `--pmd-gold`, `--hud-panel-*`, `--pmd-info` / `--pmd-ok` /
  `--pmd-warn` (Phaser text: `PMD_INFO` in `ui-colours.config.ts`) instead of
  literals; `--pmd-menu-border` is a border-IMAGE value, never a color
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
  - *screen space, zoomed* — CDK panes (`.pmd-dialog-pane`) and the full
    view (`app-full-view`): the box carries `zoom: var(--ui-magnification)`,
    so author real px, `--ui-font-scale` is 1, and viewport units inside a
    pane multiply by `--ui-dialog-zoom-inv`.
  - *screen space, canvas siblings* — every other `<app-*>` in
    `phaser-game.component.html` and `app.component.html` (banners, toasts,
    wheels, the touch deck). NOTHING scales them, so `--ui-font-scale` is an
    inert `:root` 1 there and a plain px size renders 1080p-sized on a big
    or dense screen. Magnify ONE font size off `--ui-magnification` itself,
    `font-size: max(12px, calc(12px * var(--ui-magnification, 3)))` on the
    host (`chat-widget`, `hud-dock`), and author every other length in `em`
    off it. Real px only for physical lengths: `env(safe-area-inset-*)` and
    the screen-edge margins around it, and tap-target floors (44px, 24px).
    No `zoom` (it multiplies `env()`, which nothing undoes), and no
    `vmin`/`vw` font clamps (they ignore the player's setting and stop at
    their caps — the move wheel's "very tiny on my screen").
  `ui-scale.config.spec.ts` locks HUD/dialog parity and sweeps every canvas
  sibling (a new one fails it until it magnifies); don't add a second
  scale, multiplier or floor without it going red.
- The band under a portrait phone's canvas: `PmdBandSheetDirective`
  (`shared/directives/band-sheet.directive.ts`) on an `ng-template`, keyed
  on `TouchDeviceService.isPortraitTouch`. Nothing inside `.overlay-wrapper`
  can reach below the ~200px canvas strip (it is transformed and
  `overflow: hidden`), so the directive renders the template in place, or
  into a CDK overlay pane where it docks itself (`position: fixed`, top =
  `100vw / --pmd-game-aspect` + `--pmd-touch-shoulder-h`, so L / START / R
  stay usable). The hub's Tab menu instead stands on the screen's bottom
  edge with that band as its least height (2026-12-23): in a portrait-fill
  scene the band is shorter than the menu, and is below the screen once the
  deck hides. Its Bag page, and the dungeon menu's bag pages, have a box of
  their own around the L / START / R row (`.bag-sheet`, doc 85 §4), because a
  windowed list needs a definite height. It is not a dialog: no focus trap and nothing counted by
  `hasOpenDialogs()`. Out there is screen space, so the sheet sets
  `--ui-font-scale: max(1, var(--ui-magnification))`, and any token written
  as `x / var(--ui-scale)` for design space (the strong focus ring's two)
  has to be restated in real px. The hub's Tab menu and the main menu use
  it (hub UI audit 2026-11-06). Rows there are 44px or more, text 14px or
  more, and a sheet that covers the deck's B carries its own Back / Close.
- Line boxes in screen space: `zoom` multiplies the *used* font size, and
  `line-height: normal` is re-resolved — and re-rounded to whole **device**
  pixels — at every used size, so pane text stops tracking the viewport.
  Author an explicit unitless `line-height` for screen-space text; never
  leave `normal` to a font size that varies. Design space is immune
  (constant font size + `transform`), so this is not a rule there.
  `UI_FONT_LINE_HEIGHT` (0.625 — the shipped font's own `(576+64)/1024`) is
  the value for game-font text, and styles.scss applies it to `h2.title`,
  the dialog-heading idiom every dialog shares (`pmdDialogHeader`; the "23
  dialogs" in the `src/styles.scss` comment above `h2.title` was a count
  taken on 2026-09-17 — don't trust it, grep the directive). Read that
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
- **Every English string a player can read is translated or KNOWN** (owner,
  2026-12-03). Two checks in `pnpm run lint` hold it: the ESLint rule
  `pmd/no-hardcoded-text` for templates, and `scripts/english-literals.mjs`
  for TypeScript literals, against `i18n/english-literals.json` (each file
  allowed to hold English, with a count and the reason: internal, dev-only,
  data-known, stays-english). New player text gets a key in all three packs;
  text that never reaches a player gets its file's count raised with
  `node scripts/english-literals.mjs --write` and a reason. Move names stay
  English (owner); species, ability and IQ skill names are #5348.
- **An item's name on screen comes from `shared/lib/items/item-name.ts`**
  (owner 2026-12-21, #7288), never from `ItemDef.name`: `itemNameText(id, t)`
  for the words, `itemNameLine(id)` for a log line's param, and
  `itemNameLang(id, lang)` for the `lang` attribute. The rows are
  `item_names.*` in en and es; Japanese has none and shows English, as do the
  exclusive items. `ItemDef.name` stays English because Natural Gift and
  saved corrections read it as an identifier. A new item needs its
  `item_names.id.<itemId>` row in both packs (`item-name.spec.ts`).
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
  values — species, move and trap names come from the registries. An ITEM's
  name is written, and sent to the party, in English too, and `log-line.ts`
  translates it as the line is drawn. It goes by the param's NAME
  (`ITEM_PARAMS`: `item`, `held`, `dropped`, ...), never by the value, so a
  new param that carries an item's name is added there.
- **A key with no English row fails `src/app/i18n-keys.spec.ts`** — the
  unit suite's gate (CI never runs `validate:story-keys`). It reads every
  en.json namespace, not just `story.*`. A key BUILT by a template literal
  (`story.x.${id}`) must be registered in its `FAMILIES` with the values
  the hole takes: the registry's own list when there is one, otherwise a
  `members<Union>()` list, which `tsc -p tsconfig.spec.json` holds to the
  union. An unregistered template fails the spec.
- **Translation state** (`i18n/translation-state.json`, beside `public/`,
  never inside it: it is not a site asset). Per key and per locale it
  records the hash of the ENGLISH each es and ja string was written
  against, by the rules of `translation-state` in `@singularity/pmd-contracts`
  (never a local copy; api-time's translation endpoints read the same
  module). `scripts/i18n-state.ts` maintains it:
  - Editing `en.json` needs nothing. The translations of that line go
    STALE by computation; `pnpm run i18n:state -- --report` counts them
    per locale (`--verbose` lists the keys), and nothing fails on a stale
    count, ever.
  - Adding a translation to `es.json` or `ja.json` needs
    `pnpm run i18n:state`: it records today's English hash for it (and
    drops the record of a key removed from `en.json`).
  - Catching an es or ja string up by hand needs
    `pnpm run i18n:state -- --mark <locale> <key...>` (or
    `--mark-all <locale>` for every stale key), because the string
    already has a record and reconciling never overwrites one.
  - `pnpm run i18n:state -- --check` fails when the manifest would change,
    or when a pack is not byte for byte `serializePack` of itself (four-space
    JSON, integer-like keys first in an object, which is where `JSON.parse`
    puts them anyway; api-time refuses to write a pack that is not). It is
    chained in `validate:content`, and `src/app/i18n-keys.spec.ts` asserts
    the same two things in the unit suite, so the deploy's test job runs it
    twice. Both fixes are `pnpm run i18n:state`, then commit.
- The packs load as `i18n/<lang>.json?v=<version.json version>`
  (`build-stamped-translate-loader.ts`, listed after `provideTranslation`
  in `app.config.ts`). The host sends no Cache-Control for them, and a pack
  cached from the previous deploy showed new keys raw (playtest
  2026-09-27). That is the first suspect when a key that IS in en.json
  shows up raw in prod.

## Accessibility and controls (non-negotiable)

WCAG 2.2 AA. A Colosseum HUD shipped on 2026-10-26 with a cursor a keyboard
or pad player could not see, a month after dialogs were fixed for the same
bug, because it hand-rolled its buttons and focus CSS. So:

- **Use `@singularity/ngx-ui` first; add missing primitives to ngx-ui,
  never locally.** Interactive UI uses the shared lib; never hand-roll
  buttons, lists or focus styles. Buttons are ngx-ui's `<button libGameBtn>`
  (`variant="secondary"` for the everyday action, the default primary for the
  filled CTA, `variant="card"` for a choice tile), sliders
  `<input type="range" libGameRange>`, menus `<lib-game-menu>`. A primitive
  ngx-ui lacks goes into `libs/ngx-ui` (a singularity PR, with a spec and a
  story) so every app gets its fixes. The LOCAL wrappers that predate this
  rule (`cursor-list/` `appPmdCursorList` + `appPmdCursorRow`,
  `appPmdIconGrid`, `menu/` `app-pmd-row-menu`, `scrollbar/`, the dialog
  frame and tab strip) are still the way to build those, and move into
  ngx-ui over time; never add a new one (`LIB_DIRS` only shrinks).
- **Focus, hover and selected are ngx-ui's, themed by tokens in
  `src/styles.scss`, never a component.** The game focus ring
  (`game-focus-ring()`, included once in styles.scss) is one gold inset ring
  on `:focus` (not `:focus-visible`: the pad's `element.focus()` must paint
  it) for every focusable element app-wide, `!important`. PMD's look is the
  `game` block of `src/brand.config.json` (gold ring, gold selected stripe,
  button fills), which ngx-ui's generator contrast-gates and emits as
  `--lib-game-*` tokens into `src/generated-colors.scss`
  (`pnpm --filter @singularity/ngx-ui run gen:theme:pmd-online`); never set
  a `--lib-game-*` value by hand. Selected = `aria-pressed` on a `libGameBtn` (or the
  list row's own state). A HUD over a busy game view puts
  `.lib-game-focus-strong` on its root. A focusable element without a role
  takes `data-lib-cursor` (draw the ring) or `data-lib-focus-target` (a
  panel or heading focus is parked on: no ring).
- **Keyboard, controller and mouse/touch parity.** Every action works by
  all three; a prompt names the real key AND pad button. Two input worlds:
  LibGamepadService for Angular UI, gamepad-poll for Phaser gameplay.
- **Enter AND Space press every button-like control** (owner, 2026-11-06:
  the main menu and the ground menu answered Enter only, because the
  listbox under `lib-game-menu` canceled every Space keydown, and a browser
  never clicks a button whose Space keydown was canceled). A `<button>`
  does it natively, Space on keyup, so never `preventDefault` its Enter or
  Space. A surface whose cursor is a value (the hub menu, the ground menu)
  or a non-button given a button role answers them through ngx-ui's
  `LibKeyActivation` (Enter on keydown, Space on keyup, never on
  auto-repeat), never a hand-written `case ' '`. Unit specs press with
  ngx-ui's `pressActivationKey`; `e2e/tests/activation-keys.spec.ts`
  presses both keys on every station dialog and the main menu in a browser.
- **Enforced in `pnpm run lint`** (`eslint-rules/`): `pmd/no-raw-interactive`
  (no `<button>` without `libGameBtn`, range input without `libGameRange`,
  href-less `<a>`, or `(click)`/`tabindex`/`role=button` on a non-control
  outside the lib), `pmd/no-component-interaction-styles`
  (no `:focus`, `:focus-visible`, `:hover`, `.selected`,
  `[aria-pressed|selected|current]` or `outline: none` outside the lib),
  `pmd/focusable-has-ring`, and the angular-eslint template a11y rules, which
  now read inline templates too. Old code is on the COUNTED allowlist
  `eslint-rules/lib-allowlist.mjs`; it only shrinks (a fixed file must lower
  its count) and new code never goes on it. Specs: the primitives' own in
  `libs/ngx-ui`, and `dialog-focus-indicator.spec.ts` and
  `ui-colours.config.spec.ts` for PMD's ring and button tokens.

## Workflow

- **Human sessions:** the user commits and pushes themselves — do not commit
  unless asked.
- **The handoff is your final message, not a file.** No handoff note is
  committed: `docs/handoffs/` left this repository on 2026-11-26, with the
  review and capture folders (`docs/README.md`, "Design records are kept
  privately"). Say what changed, what was decided and what was checked in
  the final message and the pull request description. What a later reader
  of the code needs goes in the design document or a comment.
- **Docs are linted like shipped text.** `pnpm run lint` ends with the
  American-spelling guard (`scripts/american-spelling/check.mjs`), and it
  reads every hand-written Markdown file: the owner wants American English
  everywhere, and docs are not excluded. So:
  - Write "Behavior (decided)", "centered", "color", in the final message
    too.
  - After writing or editing a document, run `pnpm run lint:spelling`
    (a second or two, no cache), or write it before the final
    `pnpm run lint`.
  - A hit is `path:line:col  British → American`, and the summary under the
    hits names the files and the fix: `pnpm run lint:spelling:fix -- <file>`
    rewrites them in place (no path: the whole app). A word that is
    American too comes out of `scripts/american-spelling/british-words.mjs`.
- **Work a doc leaves undone goes under its `## Open items`, with its
  ticket** (#6319, 2026-12-12). Any doc under `docs/audit/` or
  `docs/design/` that leaves work undone has that section, and every bullet
  there starts with a ticket id (`#1234`, or `api-time#620`) or with
  `none (<reason>)`, and may add `done`, `frozen` or `superseded by #id`
  after the id. Every `docs/design/<name>.md` has the section (its README
  and subfolders excepted), even one that leaves nothing undone:
  `- none (nothing left undone: <why>)` (2026-12-20: the 2026-12-19
  missed-work audit found most lost work in docs without one).
  A generated audit emits a `## Needs a decision` section (one bullet per
  candidate, its name first) and an Open items bullet naming each candidate.
  `pnpm run lint:doc-followups` (`scripts/doc-followups/check.mjs`, right
  after the spelling guard in `pnpm run lint`) holds it:
  - It fails on an Open items bullet with neither, on a generated
    audit's candidate that no Open items bullet names, and on a design doc
    with no Open items section (or one with no bullet). No doc is exempt.
  - `pnpm run doc-followups:sweep -- --tickets <board.json> --now <date>`
    (`sweep.mjs`, offline, against a saved fleet board) flags a bullet
    whose ticket has been `done` or `merged` for over seven days while the
    bullet is still open or `frozen`: a ticket closed with part of its work
    unbuilt says `#id done: <what was built>`, and the rest gets its own
    bullet.
  - It fails on a block anywhere else (a paragraph, list item, table row or
    heading, read whole) holding `phase 2`, `deferred`, `follow-up`, `TODO`,
    `not yet checked` or `open question` with no ticket id in that block.
    Code spans and fences are not read, nor a generated region (from the
    heading over a `<!-- GENERATED` comment to the next heading at its level;
    the whole file under the H1), whose words its generator owns.
  - A marker word that is a NAME (the move category `mechanic:deferred`)
    goes in `scripts/doc-followups/allowlist.mjs` with a reason. Never
    an entry for undone work: file the ticket.
  - A doc that broke the rule before the check carries
    `<!-- doc-followups-baseline: N -->` under its H1. It fails above N,
    and below N asks you to lower it, like `eslint-rules/lib-allowlist.mjs`:
    a doc you fix gets its count lowered in the same PR, and a new
    follow-up never rides on an old count.
  - `readOpenItems(file)` there is the parser for anything that reads the
    bullets (`{ line, ids, status, reason }`); never a second one.
- Dev server: `pnpm dev` (`scripts/dev.mjs`: `ng serve --port 4201`, with
  the game's assets served at `/assets-local` from `assets-local/` or
  `PMD_ASSETS_DIR`, a local copy of the CDN; README.md, "Assets"). The dev
  build never loads from the CDN by default (owner, 2026-12-03);
  `?assets=https://assets.tahatime.com` borrows it while it still answers
  other origins. Without a folder the art is missing, not the game: say so
  rather than "fix" it. Every developer tool is the Dev
  tools hub (F3, or the Dev tools row of the main, town and dungeon menus),
  one gate `DebugToolsService.canUseDevTools()`: the dev server opens it with
  no flag; the e2e build wants `?dev` (`?debug` is an alias); production wants
  `?dev` and an admin. Overlays and hotkeys are switches in the hub, off by
  default. Settings has no developer rows. Table: `docs/debug-tools.md`.
- **Secret scanning: gitleaks** (owner, 2026-11-19; the superproject's
  `guidelines/workflow/secret-scanning.md` is the reference). The pin,
  installer, scan wrapper and `.githooks/pre-commit` are singularity's copies,
  byte for byte: never edit them here; change them in singularity and copy
  them again (`node scripts/gitleaks/check-copies.mjs` there compares). `pnpm
  install` points `core.hooksPath` at `.githooks` (not under GitHub Actions),
  so every commit runs `scan.sh staged`; with no gitleaks it says so and lets
  the commit through (`bash scripts/gitleaks/install.sh` installs the pinned
  one). Default rules, no `.gitleaks.toml`. A false positive gets a
  `gitleaks:allow` comment on its line. `.gitleaks-baseline.json` is the
  redacted record of what `main` already held (30 `generic-api-key` hits on
  2026-11-20, all asset keys, storage keys and test fixtures, none real); it
  only hides committed history, it is regenerated with `bash
  scripts/gitleaks/scan.sh baseline`, and never edited by hand.
  `pnpm run secrets:scan <staged|range <revs>|history|baseline>`.

