# Handoff — 2026-09-15: districts shipped, the West redo and playtest round in flight

Written for the next agent picking this up. Everything below is verified
state as of 2026-09-15 ~09:30 UTC. Memory notes for Claude sessions live in
the Claude project memory folder for the monorepo checkout (index `MEMORY.md`); the
design docs are the durable record: `apps/pmd-online/docs/design/30`–`33`.

## 1. Where things stand

**Deployed (release v2026.09.15, singularity #280/#287/#288 merged, backend +
frontend deployed by the owner):** the 2026-09-12 playtest fixes, the
dungeon-fidelity round (doc 30, G1–G8), the decoration track (doc 31, A1–A7,
D1–D4), the districts (doc 32, H1–H4), the e2e hardening, the Watering-Can
market fix, the style-budget fix.

**On `develop`, not yet released:** the world-clock fix (pmd-online #108 —
Phaser `smoothDelta` made the whole game run in slow motion below 60 fps or
unfocused; a real player-facing fix). **Release PR singularity #289 is open
and mergeable — merge it (merge commit) and redeploy the frontend.**

**Runner update: NOT done.** All three machines run build `0051be3` (pre-
Codex). Six phases of the agent-agnostic runner plus the publish fix
(#274), the depends-on fix (#273) and the pid-limit fix (#284) are merged
on `develop` and waiting on the owner dispatching the fleet-runner deploy
from the board ("Ready to deploy") and approving `runner.update`. Until then:
- jobs that succeed may leave their branch unpushed ("finished but
  unpublished") — see §3 for the manual publish;
- `--depends-on` releases a dependent when the job succeeds, not when its PR
  merges — dispatch chained tickets by hand after the previous PR lands;
- in-container Playwright is capped at one worker (512 pids).

## 2. In flight right now (fleet board)

| job | ticket | what | state |
|---|---|---|---|
| #609 | W2 #300 | TM Kecleon back beside the shop; Chansey's register back by the gate | running |
| #610 | W3 #301 | Home Editor: horizontal pager, clipped text, dead clicks, "art" rows | running |
| #611 | W4 #302 | placeholder-art ledger (`audit:placeholders`, doc 31 §7 table, gallery tab) | running |
| #612 | W7a #303 | crisp chat bubbles; Team Talk works solo | blocked (leases) |
| #613 | W1 #306 | square hitboxes from the painting, west road between fences, Mission_Board prop, flowers off trees and behind the walker | blocked |
| #614 | W5a #307 | the West on real ground: terrain pick, house, yard (doc 33 §3) | blocked |
| #615 | W6 #305 | the square's river animates | blocked |

**To file/dispatch after those land:** W7b #304 emote wheel (after W7a);
W5b walkable interior and W5c scenic layers (after W5a; spec in doc 33 §4).

**Parked, owner's call:** #274/#275-class follow-ups are merged; the
release-train "pointer-bump-only release gets no PR" gap (§3) is a known
sharp edge worth a small ticket; the `peak` map has no collision in the dump.

## 3. Manual procedures until the runner is updated

**Publish a job's unpushed branch.** The branch exists in the singularity
checkout (`fleet/job-N`, or for pmd-online inside `apps/pmd-online`):
```bash
# superproject branch
git worktree add --detach .claude/worktrees/manual-N fleet/job-N   # --detach: the runner's worktree may still hold it
cd .claude/worktrees/manual-N && git merge origin/develop
pnpm install --frozen-lockfile --prefer-offline
pnpm --filter @singularity/contracts run generate   # generated bundle is not committed; typecheck fails without it
cd apps/fleet-runner && pnpm run lint && pnpm run typecheck && pnpm run test && pnpm run build
git push --no-verify origin HEAD:refs/heads/fleet/job-N
gh pr create --base develop --head fleet/job-N ...   # end the body with "Opened by the fleet runner for fleet job #N, ticket #M." so the board links it
gh pr merge --squash --delete-branch
# then mark the job as published so the board stops listing it:
POST /admin/fleet/jobs/N/retire {reason: "Published by hand as <PR>"}
```
pmd-online branches: same idea inside `apps/pmd-online` (`git checkout -B
fix/x fleet/job-N`, merge `origin/main`, gates, `git push origin
fix/x:fleet/job-N`, merge the PR). **Gates against develop's contracts**: the
main checkout's `libs/pmd-contracts` may be behind; overlay from develop
(`git show origin/develop:libs/pmd-contracts/src/<f> > libs/pmd-contracts/src/<f>`
for board-gen, board-rewards, index, market-items.generated, home), rebuild
with `pnpm --filter @singularity/pmd-contracts run build`, restore after.

**Cross-repo halves an agent leaves in the superproject** (contracts, the
market table): take the file's blob from the local `fleet/job-N`, build a
commit on `origin/develop` with a temporary index, push as a branch, PR to
develop, merge — never the pointer bump itself (the workflow does that).

**Any PR that adds an item** must regenerate the market table
(`pnpm run generate:market-items` in pmd-online writes into
`libs/pmd-contracts` in the SUPERPROJECT) and may move the daily-board golden
(`pnpm test:goldens:update`), or the pointer-bump compat gate holds.

**Automation that needs a nudge:**
- submodule push webhook lost (backend restarting, or its `GH_API_TOKEN`
  expired — it did on 2026-09-15; symptom: `docker logs tahatime-backend-1 |
  grep -c "returned 401"` > 0): `gh workflow run bump-submodule-pointers.yml
  -f submodules=apps/pmd-online`
- a release that is only a pointer bump gets no PR until the schedule:
  `gh workflow run release-train.yml --ref develop` (on `main` the job skips)
- frontend deploy has `skip_e2e`; backend has `skip_tests` (emergency only)
- `upload.sh` syncs `--size-only`: a replaced same-size file is skipped; use
  `aws s3 cp` and purge the Cloudflare cache for replaced files (the
  `objects/Shadow_Blob.None.png` and `objects/manifest.json` edge copies are
  stale as of this handoff — owner to purge)

**Steer a live job:** `POST /admin/fleet/jobs/N/steer {kind:'message', body}`.
`interrupt` SIGINTs and ends the job as failed — do not use it to deliver
instructions. `cancel` cancels. Conflict jobs the runner auto-spawns
("…now conflicts with its base") park in `waiting_input` holding leases;
cancel them when you resolve the PR by hand.

## 4. Asset pipeline (`~/pokemon-assets`, not a git repo)

- `scripts/sheet/sheet.py` — icon/objects/bg/beam splitter (byte-identical
  PNG copy + atlas JSON + manifest); wired into `pipeline/bin/ingest.sh`;
  `custom/Object/` is merged into `objects/`.
- `scripts/sheet/pixelize.py` — AI render → gridded/palettised/outlined
  sheet; `custom/PROMPTS.md` has the Retro Diffusion / PixelLab / Midjourney
  templates and the loop (inbox → pixelize → ingest → serve-staging +
  `?assets=http://localhost:8788&debug` → F3 gallery → upload).
- `scripts/sheet/crop-decor.py` — lift motifs from the painted maps by tile
  box; `--contact` writes a gridded sheet. The interiors are painted in
  curved perspective: crops need Aseprite cleanup (`custom/wip/`).
- `scripts/sheet/rsground-to-tiled.py` — PMDO ground map → our Tiled JSON
  (8px collision, exits, stations, NPCs, decorations, animLayers,
  `--carve south:x0-x1` paints a road through a tree band, unflipped).
- Uploads use the `r2-prod` aws profile (`pipeline/bin/r2-auth.sh`); dry-run
  by default. CDN prefixes: `feature/district/*.png` (paintings),
  `objects/`, `icon/`, `bg/`, `beam/`.
- Maps in the repo: `public/maps/{square,north,south,forest,canyon,cliff,
  snow,garden,spring,peak,cavestop,hut,postoffice,plot}.json`.

## 5. Owner's standing rulings (2026-09-12 → 15)

Lists beat pinned chrome; level sync caps level only; Team Talk works solo;
TM Kecleon beside the shop, register by the gate; the West on terrain that
matches the game with a walkable house; api-time deploys WITH the frontend
whenever pmd-contracts changed (three such changes are already released).
