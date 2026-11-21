# pmd-online: the square's two one-line hand-offs staged (2026-11-21)

`square.chat-intro` (the Quick Chat badge) and the plea with a party in town
were each one `sayStory` box said inline in `hub-world.scene.ts`, outside
`runStoryScene` (audit rows 21 and 22, `dialogue-only`). Each is now its own
scene file played through `runStoryScene`, so the walker is held. No text was
written: both say the key they said before.

## What plays

**The chat intro** (`chat-intro-cutscene.ts`, `playChatIntro`), from
`openGuildStation`'s `case 'square.chat-intro'`, modeled on CS-10's Pelipper
(`post-intro-cutscene.ts`):

1. The camera pans to Ampharos, the desk's own keeper (his live sprite, or
   the desk's spot when the sprite is not up). 600ms.
2. The hero turns to face him (`HubWorldPlayer.face`).
3. The badge sound (`CHAT_INTRO_SFX`) and an "!" over Ampharos.
4. His line, `story.square.chat.badge`.
5. `finally`: the camera pans back to the walker and follows again.

The desk records the beat after the scene, once, where it did before
(`recordStoryBeat(due, beat)`, so through the director when it handed the
beat out and onto the save otherwise). Nobody is staged.

**The party plea** (`tutorial-party-plea-cutscene.ts`,
`playTutorialPartyPlea`), from the `act1.tutorial` branch of
`maybePlayStoryCutscenes`:

1. The parent (`tutorialCast().parent`, Smeargle) spawns at the gate mark
   Team Alakazam use (`waypoint('gate', 0, 24)`) and walks to 24px short of
   the walker, along its way in.
2. It turns to the walker and the walker turns to it. A "…" pops over it.
3. Its line, `story.act1.tutorial.party-deferral.parent`.
4. It walks back to where it came in, and `finally` strikes it.

The camera stays on the walker, so the parent walks into frame. The
`tutorialPartyDeferred` guard is unchanged and is set before the scene plays.

**Reduced motion:** the chat intro's pans are cuts (0ms). The parent is set
down beside the walker (`stage.place`) and struck after its line, with no
walk either way.

## Behavior (decided)

- The badge sound is `DUN_Money`, the cue the induction plays when Ampharos
  hands over the guild badge (`guild-induction-cutscene.ts`). The battle rip
  has no badge cue of its own, so the chat badge sounds like the badge before
  it. A swap is the one constant.
- The chat intro's beat is recorded even when `runStoryScene` returns early
  (a visit that ended mid-warm), as the inline line's beat always was. The
  brief asked for it to stay recorded where it was, once.
- With no keeper sprite (or a hidden one) the line plays over the desk with
  no "!". With no desk on the map it plays where the walker stands, with no
  pan and no turn.
- The parent fades nowhere: it walks back to its spawn spot and is struck
  there. Its spawn sits on the gate mark, which is off screen on most
  arrivals.
- A parent whose sprite does not load leaves the line to play alone.
- Walks and emotes are wrapped in `bounded` (a walk gets its own length on
  top of `BALANCE.cutsceneBeatDeadlineMs`), so a stalled game loop degrades to
  the dialogue.
- The Script tab's `where` for both scenes (`story-script-catalog.ts`) now
  names the new files. No stage directions were added there.
- The audit (`docs/audit/2026-11-20-cutscene-staging.md`) marks rows 21
  and 22 and both square-table rows: the plea `staged`, the chat intro
  `light`. Its count tables are left as reconciled, with a note under them,
  as the Keeper scenes staged after that reconciliation were.

## Specs

- `chat-intro-cutscene.spec.ts` (new; the scene's `// stage-audit` marker
  names it). On both squares, from every arrival: `squareSceneFaults` is
  `[]`, the run stages nobody, and the desk is manned. Then the exact order
  (pan to Ampharos, turn, sfx, "!", line, pan home, follow), the speaker,
  reduced motion (both pans 0ms), no keeper or a hidden one (no glyph), no
  desk (no pan), and the camera home after a box that throws. A second
  describe drives `openGuildStation` twice on a stand-in, with and without
  the director: one `runStoryScene`, the beat recorded once after the scene
  ends, the standing line on the next visit.
- `tutorial-party-plea-cutscene.spec.ts` (new; marker likewise). On both
  squares, from every arrival: `squareSceneFaults` is `[]` with motion on,
  exactly the parent is cast and it walks twice. Under reduced motion it is
  set down on the ground (`onGround`) from every arrival. Then the spawn at
  the gate mark, the stop beside the walker, the facing on the line, the
  order (spawn, walk, turn, "…", line, walk, struck), the walk out ending
  where it came in, reduced motion (place, no walk), no sprite (the line
  alone), struck after a box that throws, and the animation declaration.
- `hub-story-moments.spec.ts`: the stand-in carries the hooks both scenes
  read. The chat badge plays in one `runStoryScene` with Ampharos's portrait
  and the badge sound, and is recorded once (both paths, two desk visits
  each). The party plea plays in one `runStoryScene` with the parent's
  portrait and animations, and says its line once over two entries.

`e2e/helpers/boot.ts` spends `square.chat-intro` on reset, so the e2e suite
does not meet the new scene.

## Verification

From `apps/pmd-online`: `pnpm run lint`, `pnpm run typecheck`,
`pnpm run test:dir src/app/features/town/scenes/hub-world`,
`pnpm run test` (1565 files, 28556 passed, 17 skipped), and
`pnpm run lint:spelling` after this note: all green.
