# Handoff — 2026-09-21, allies tick their status conditions

Branch `fleet/job-875`, one commit, everything below landed and verified.
The branch could **not** be pushed — the fleet token has no write access to
`brother-bill/pmd-online` (403), so there is no PR to read and this file is
where the questions live. The commit is on the branch the runner publishes.

## What was wrong

`processSharedWorldPhase` ticked the leader and the enemies and **nothing**
ticked the party. So an ally's poison never hurt it, an enemy's Leech Seed
on your partner drained nothing, a Bind never squeezed it, and any status
with a timer on an ally never ran out. Sleep, paralysis and confusion only
looked right because those gate the ACTION, which the ally phase already
asked about — the world-phase half of the mechanic was simply absent. Doc 30
§1.1 named it as the thing G4b deliberately left ("a one-line loop and a
balance change to every DoT in the game at once, which is not G4b's to
make").

## What landed

- `TurnEngine.tickAllyStatuses()` — the party through the same
  `StatusEngine.tick` and the same `StatusTickEnv` the leader and the
  enemies already use. DoTs, Leech Seed's drain, a Bind's squeeze, Curse's
  bleed, and every expiry.
- It runs in **`processPersonalWorldPhase`**, not the shared one. An ally
  belongs to the body it follows, so it ages when its owner acts (doc 10
  §3). On the floor's round clock a free-roamer's partner would burn its
  poison down off a teammate's fight on the other side of the map.
- A lethal tick goes through the existing `defeatEntity` pipeline — the
  Reviver Seed prompt (`onConfirmAllyRevive`), the faint animation, removal,
  the annihilation check. No second death path.
- **MP:** owner-authoritative by construction. `getAllAllies()` drops
  `isRemotePeer` mirrors, so exactly one client rolls a given ally's poison
  and presence carries the resulting HP to every peer's mirror and HUD. A
  spec asserts the mirror's tick counter is never even advanced, so the
  owner's expiry is the only one that can fire.
- `BALANCE.allyStatusTickScale`, shipping at `1` (PMD parity), applied
  INSIDE the tick through a new optional `StatusTickEnv.tickDamageScale`
  hook. The log line, the HP that leaves the ally and the HP a Leech Seed
  hands its seeder are therefore one number. Parity short-circuits to the
  exact table value, so the determinism goldens see identical arithmetic.
- `ally-status-tick.spec.ts` (13 cases). With the single
  `await this.tickAllyStatuses()` call commented out, 10 of the 13 go red —
  the other 3 are the parity/negative cases that should stay green.
- Doc 30 §1.1 and both wiki entries ("Enemies and your allies", "What is not
  built yet") rewritten.

## Gate

| check | result |
|---|---|
| `pnpm exec eslint .` | clean |
| `tsc --noEmit -p tsconfig.app.json` | clean |
| `pnpm run test` | **320 files / 4403 tests green** (incl. `combat-replay.golden`) |
| `PROBE_ORDER=reverse ng test --runner-config vitest-order-probe.config.ts` | 320 / 4403 green — no worker-singleton bleed |
| `pnpm run validate:story-keys` | 1821 keys, 0 warnings |
| Playwright | skipped (fleet job) |

`git status --porcelain` is empty; the commit is `9517c0e`.

## Questions for the owner

Each of these was a real fork. Canon EoS behaviour or the design doc's
recommendation was taken as the default, and each is a one-line edit if the
answer is different.

1. **Is PMD parity actually what you want for the party?** `1` is the
   default because the ticket asked for it, but this is the first build in
   which a poisoned Bulbasaur following you loses HP. It compounds with the
   fact that allies cannot eat a Pecha Berry on their own initiative —
   you have to do it. If the early game now feels punishing, the knob is
   `BALANCE.allyStatusTickScale` and nothing else has to move.

2. **The scale rounds to whole HP.** `0.5` therefore halves the 2-HP Curse
   bleed and the 2-HP burn but leaves 1-HP poison and Leech Seed at 1 —
   `Math.round(0.5)` is 1. `0` is an explicit off switch (no tick damage on
   allies at all, durations still expire on schedule). If you want a scale
   that can genuinely thin a 1-HP DoT, the honest way is to scale the
   CADENCE instead of the damage (poison every 4 turns instead of every 2),
   which is a different knob — say the word and it becomes
   `allyStatusTickIntervalScale`.

3. **Leech Seed conserves.** What the scale takes off the ally is exactly
   what the seeder gains, at every scale. The alternative — the ally softened
   but the seeder healing full — would mean an enemy heals more than it
   drained, which reads as a bug. Flagging it because it is a choice.

4. **One scale for the whole party.** Escorts tick at the same rate as
   recruits and the partner. EoS does not distinguish them either, but an
   escort dying to poison you could not cure fails the mission, so if
   escorts should be exempt (or ticked at 0) that is a separate knob.

5. **A fainting ally is still asked about the Reviver Seed**, exactly as a
   combat faint is — including when the killer is its own poison. The prompt
   is the existing `onConfirmAllyRevive` dialog, so a slow DoT death on a
   floor with a seed in the bag will now sometimes interrupt a walk with a
   modal. If that is annoying in play, the alternative is auto-spending on a
   status death only, which is a change to `defeatEntity` and not to this
   loop.

6. **The DoT log is still inline English** ("The poison hurt Bulbasaur!").
   That matches the rest of the dungeon combat log, which CLAUDE.md names as
   a known gap; this change adds ally-shaped lines to it but no new
   keyed-vs-inline inconsistency. Left as-is on purpose.

## Not done / out of scope

- **Ingrain's regen.** The ticket lists it as "when it exists" — it does not
  (doc 30 §1.1 still has Ingrain and Perish Song blocked in
  `move-support.ts`). Nothing here needs to change when it lands: a regen
  status would ride the same loop.
- **Tickets #465 (dead player leaves the board) and #473 (shared XP).** No
  branch in this repo carries either number, so there was nothing to read.
  This change touches `processPersonalWorldPhase` (one added call plus one
  new private method below it) and `defeatEntity` not at all, so a merge
  with either should be a context conflict at worst.
