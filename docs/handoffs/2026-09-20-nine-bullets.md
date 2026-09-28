# Handoff — 2026-09-20, the nine pmd-online bullets + fleet state

Everything below is landed and verified unless it says otherwise.

## Where the work is

| repo | branch | state |
|---|---|---|
| `apps/pmd-online` | `feat/chat-and-dialog-polish` | 1 commit pushed (PR #186) **plus a large uncommitted tree** |
| `apps/api-time` | `fix/agent-defaults-unset` | pushed, **PR #62** |
| singularity | `develop` | clean; `feat/fleet-account-switch-proof` pushed as **PR #342** |

**The uncommitted pmd-online tree is the deliverable.** It is deliberately
uncommitted so the owner can run the local dev server against it and give
feedback before anything merges. Do not commit it without re-running the gate.

Safety nets already taken, in case the tree is ever lost:
- `refs/snapshots/pmd-wip-20260920-011726` in the pmd-online submodule
- `~/singularity-backups/20260920-011938/*.bundle` — 127 local-only refs across
  all three repos, all `git bundle verify` clean

## The nine bullets

| # | item | state |
|---|---|---|
| 5 | Chat: idle fade, transparency, one toggle key, autoscroll, taller | done — **PR #186** |
| 7 | Dialog portrait swaps don't tear down; chat hidden in dungeon cutscenes | done — **PR #186** |
| 8 | Dialog bubbles not tabbable; WASD on choices | done — **PR #186** |
| 6 | Ally follow choppiness | done, uncommitted |
| 3 | Base decoration: picked-up item could never be placed | done, uncommitted |
| 9 | Hub Pokémon z-index / occlusion | done, uncommitted |
| 1 | Story less opt-in + DLC campaigns | **built but INERT** — see wiring below |
| 4 | Kecleon swap | done as keeper-swap, **but not at Kecleon** — see below |
| 2 | Rhythm game | built AND wired (Guild Grounds `stadium` station); **first playtest says the room is thin** — follow-up in flight |

## NOT DONE — two wiring jobs, both in district/hub scenes

Both were blocked all session because those files were owned by other agents.
They are free now.

1. **Story director is never called.** `StoryDirectorService` + the campaign
   registry are complete and tested, but nothing raises a moment, so the push
   model does nothing and scenes behave exactly as before. ~5 additive sites:
   `hub-world.scene.ts` (`maybePlayStoryCutscenes` → `director.moment({kind:'hub-enter'})`,
   and `{kind:'station', where:'guild'}` from `openGuildStation`),
   `district/{landing,guild-grounds}.scene.ts` (hub-enter on arrival),
   `dungeon.scene.ts` (boss-floor / floor-enter), `bulletin-board-dialog.component.ts`
   (`{kind:'station', where:'board'}`). Written up as doc 35 §9.
2. ~~The rave club has no door.~~ **DONE.** `stadium` station on the Guild
   Grounds at (224,616), routed in `guild-grounds.scene.ts` with a lazy
   `import('../club/club.scene')` and `{ from: this.scene.key }` as the return
   address. Two guards made this harder than it looks, both worth knowing:
   - The map's eleven unclaimed anchors mostly FAIL the 8-octant reach rule
     (`music`/`locator` are 4/8). The three that pass are `stump_table` (a
     DUPLICATED name — `find()` silently picks one of two), `mission_board`
     (means something else) and the entrances. So a new `stadium` marker was
     added to `north.json`'s Stations layer and the fixture re-emitted with
     `pnpm run emit:map-obstacles north`.
   - The first spot chosen (160,616, nearest spawn) sat on `NPC_Food` at
     EXACTLY that point, and the prop layer SILENTLY DROPS a townsfolk a keeper
     would stand on — `district-props.spec.ts` caught it. Station placement must
     clear the map's 29 painted NPCs as well as other stations and colliders.
   - Three spec counts had to move with it (22→23 stations, 21→22 anchors), and
     the keeper-swap both-ways rule required `swappable: true` since Bellossom
     stands on open floor.

## First playtest feedback (2026-09-20, owner)

- **The club room is thin.** Wants much more lighting/FX, an RGB tiled floor
  that changes, reflections, more Pokémon, scenery, and a BAR WITH STOOLS
  serving "dream juice" (probably an existing item — there is a `juice` anchor
  on the north map; search before inventing). Agent in flight.
- **The song must be ~1 minute and the run must END** — he reports it "keeps
  going forever". Two candidate causes: the chart is the full 154.36s track,
  AND the run may have no end-of-chart condition. Agent in flight.
- **He could not test base building**: fresh local save, nothing unlocked. The
  F3 debug menu (`isDevMode() || ?debug`) only RESETS the team to Lv 5 and
  grants 1,000 Poké. Agent in flight adding level-up, furniture grants, base
  unlock and a bigger money grant. NOTE: any furniture grant must use
  `storeGranted()`/`addToBag()`, NOT `bankToStorage()` — the latter parks
  over-cap items in the withdraw-only `lockedQty` bin and recreates the exact
  placement bug just fixed.

## Decisions waiting on the owner

- **The Kecleon swap is impossible as asked.** `physics.add.collider` appears
  ONCE in the whole app (player ↔ map obstacles); no NPC has a body. Both
  Kecleon brothers stand 19px *inside* the stall's obstacle block, so there is
  no tile under them to swap onto. What was built instead: pushing into any of
  8 keepers who stand on walkable ground trades places (square `party` Munchlax
  has 16px of room — exactly one walker body). Standing where a Kecleon stands
  is a MAP change — carving the stall block the painting draws — and is the
  owner's call. Demo the swap at Munchlax or the Guild Grounds lawn, not the stall.
- **Occlusion vs collision**: owner ruled "occlusion is what I meant, but
  collision also matters when relevant". Occlusion is fixed. Nothing was made
  solid, so `station-reach.ts` stays exact rather than silently optimistic.
- **Rhythm tuning** lives in a new `rhythm.config.ts`, not `balance.config.ts`
  (precedent: `fishing.config.ts`). Move it if you disagree.
- **Beat map tempo**: the generator locks onto 83.35 BPM, which is the
  SUB-HARMONIC — autocorrelation scores it ~7x better than 161.5 on
  four-on-the-floor material. Real tempo is likely ~166. Deliberately not
  forced, because a wrong forced double puts every off-beat note on silence.
  If the chart plays sluggish, lower the off-beat threshold in
  `scripts/beatmap.py`; do NOT hand-edit the JSON. Lane spread is up-heavy
  (98/69/48/30) and is a generator change too.

  > Owner decision (2026-09-28): the chart tempo is **known and parked** —
  > not now, stability first. Do not hand-edit the chart JSON.

## Gotchas learned today (expensive to rediscover)

- **A resumed fleet job must run on the account that owns its session.** Session
  stores are per-account (`~/.fleet/agent-sessions/<account>/…`). `chooseAccount`
  picks by usage, not by session ownership, so a retry on another account gets
  `--resume` with an id that account never saw: exit 1, zero tokens, error text
  "the agent exited with code 1". `decideAccountFailover` has this guard for
  mid-run swaps; nothing applies it to the initial pick.
- **The runner's worktree sweep cries wolf.** "NEEDS HUMAN PUBLISH" on six
  parked worktrees is false — their `.git/objects/info/alternates` still point
  at the container's `/workspace/...`, so every git command inside them fails
  and the sweep reads that as unpublished. All were verified already on a remote.
- **A fleet agent can deadlock on host load.** Job #788 wrote itself
  `until [ loadavg -lt 5 ]; do sleep 5; done` before a timing-sensitive test.
  `/proc/loadavg` inside a container reports the HOST's load, which five
  subagents had pushed to 7.94. It waited ~58 min. `agentIdleTimeoutSec` (1800)
  did NOT fire — a job blocked inside a tool call doesn't count as idle.
- **Adding a spec FILE can turn unrelated specs red.** `isolate: false` + worker
  sharding derived from file count. Seen in `home-editor.component.spec.ts` and
  `rhythm-machine.spec.ts`, green in isolation. Add tests to EXISTING spec files.
  The latent order dependency is still there.
- **`tsc` does not check Angular templates.** Only `pnpm run build` does. The
  rhythm agent caught a real `lights` collision with `Phaser.Scene` that way.
- **Dialog panes carry `zoom: var(--ui-magnification)`**, which multiplies
  dvh/dvw inside the pane — hence `calc(<n>dvh * var(--ui-dialog-zoom-inv))`
  everywhere in the frame. Miss it and the layout is right at exactly one zoom.

## Debugging the owner's play session

Recorder is written and ready at
`~/pmd-playsession.cjs`.
Launch it with a URL; it opens a VISIBLE Chromium via WSLg and writes JSONL of
console, page errors, unhandled rejections, failed/4xx requests, long tasks
(>120ms) and frame-rate dips.

It must run INSIDE wsl: Windows Chrome binds `--remote-debugging-port` to
127.0.0.1 and WSL is in default NAT mode, so a browser launched on the Windows
side has a debug port this session cannot reach. Confirmed: TCP to the gateway
on 9222 connects then resets.

`local1.pmd-online.com` is a Cloudflare tunnel to the dev server and resolves
fine from WSL; it served "PMD Online Not Running" while the dev server was down.

## Fleet state

- Manifest account order is now `claude-max`, `claude-primary`, `claude-second`,
  `codex`. The Max sub was added 2026-09-20 when both Pro windows went spent;
  it is ALSO the owner's interactive login, so fleet and operator now share one
  subscription. Revisit when the Pro windows reset.
- `advertiseAgentAccounts` stays **false** until api-time deploys.
- **api-time PR #62 is the deploy blocker.** Merge it before deploying, or every
  role's model pin silently becomes dead config and the whole fleet pins to Opus.
- Open PRs: singularity #342, #343; pmd-online #185, #186; api-time #62.
  Release PR #341 (develop→main) is open.
- Submodule pointers on `develop` still reference the OLD api-time/pmd-online
  commits. For the tahatime lane the pointer IS the deployment manifest — bump
  them after the submodule PRs merge or the deploy ships the previous commit.
