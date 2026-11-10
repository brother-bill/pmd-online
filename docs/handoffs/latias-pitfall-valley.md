# A2-2b Pitfall Valley rewrite: Latias in plain sight (2026-11-06)

Follow-up to the café rewrite (A2-2a, #1321), which the owner approved on
2026-11-06. **Waiting for the owner's review. No other act was touched.**

## What changed

- **Staging.** `LATIAS_FIRST` / `LATIAS_REVISIT` (and the off-story pair
  `LATIAS_WILD_*`) go from mood `unseen` (alpha 0, then a shimmer) to
  `calm`: she is already standing on the boss tile when the team walks in.
  The `unseen` mood stays for Ogerpon (Act 4). Its doc comment no longer
  names Latias.
- **Lines.** Every line below. The keys stay the same and only the English
  changed, so the specs, the script catalog and the translation manifest
  all keep their keys.
- **Doc 68.** §2.4 A2-2b now says she is seen. §2.4a's line list is
  replaced, and the café's "Not yet matched" note is removed. The café entry
  now records the owner's approval, and the art-gaps bullet is updated.
- **Spec.** New `keeper-scenes.latias.spec.ts`. It drives the real
  `playKeeperIntro` / `playKeeperOutro`. Latias is spawned on the boss tile
  and never faded to 0. Every line plays in spec order. Latias's lines carry
  her name as speaker, and the partner and hero lines carry theirs. She asks
  the question herself. Both `stay` and `come` play their whole reply and
  record `latias-home`. The question and both answers match doc 68 word for
  word. No forbidden word (unseen, invisible, can't see, won't see, voice
  from the café, cold room, graypatch, politest, ghost, latios) appears in
  any Latias scene, first, revisit or off-story.
  `keeper-scenes.act2.spec.ts`'s mood assertion now expects `calm`.
- **Translations.** es and ja have no strings for any of these keys
  (`[null,null]` in `i18n/translation-state.json`). They were already in the
  "missing" count and stay there, so translators will pick them up.
  `pnpm run i18n:state` reports the manifest already reconciled, and
  `--check` passes.

## Rest of Act 2, grepped

Searched for 'voice from the café', 'cold room', 'politest ghost', unseen,
invisible, can't/won't see, graypatch and sparkle staging:

- **A2-2c, the heist and the chase.** Nothing assumes she is invisible:
  "That's Latias's Soul Dew!", "Latias needs that back". Unchanged.
- **A2-2d, Northern Range.** Latias enters as a visible cast member (the
  dash). Latios's "She's keeping a cup poured for you" still matches the
  stay reply ("keep a cup of tea poured for him"). Unchanged.
- **The off-story Pitfall Valley pair** (`keeper.latias.wild.*`, a save
  that reaches the floor outside Act 2) used the same unseen staging and
  lines, so it was fixed too (rows below).
- **Outside Act 2, not changed (per the brief).** Act 3's `act3.nib.open.1`
  says "A graypatch bloomed in the hideout". That is narrator jargon, not
  about Latias.

## Before / after, every line

### A2-2b, first visit (`story.keeper.latias.first.*`)

| key | speaker | before | after |
|---|---|---|---|
| intro.1 | narrator | Pitfall Valley. Wind in the drop. Something unseen is sitting on the ledge, and the dust where it sits is not moving. | Pitfall Valley. The wind whistles up out of the drop. Latias is waiting on the ledge, right where she said she'd be. |
| intro.2 | Latias | You came! You actually came! I've been waiting since the tea. | You came! You actually came! I've been watching the path since I left the café. |
| intro.3 | partner | You're the voice from the café. | Of course we came. You said your brother needs help. |
| intro.4 | Latias | My brother is Latios. He went into the cold room on the Northern Range, and he hasn't come out. | He does. He's still up on that gray, silent mountaintop. Whatever is up there was strong enough to keep him. |
| intro.5 | hero | So we go and get him. | _(unchanged)_ |
| intro.6 | Latias | Not unless you're strong enough. I won't take anyone where he went unless they can come back. | Not unless you're strong enough to come back down. I won't take anyone up there who can't. |
| challenge.1 | Latias | So. A test. Don't hold back. He wouldn't. | _(unchanged)_ |
| challenge.2 | partner | Okay. A test we can do. | _(unchanged)_ |
| outro.1 | Latias | …You can come back. I can tell. | …You're strong. You'd make it back down. I can tell. |
| outro.2 | Latias | He told me to stay home. He said it was because he loves me. | _(unchanged, doc 68 verbatim)_ |
| ask | Latias | Should I stay? | _(unchanged, doc 68 verbatim)_ |
| ask-opt.stay | choice | Stay. He's right to want you safe. | _(unchanged)_ |
| ask-opt.come | choice | Come with us. | _(unchanged)_ |
| reply.stay.1 | Latias | …Okay. Okay. I'll stay. | _(unchanged)_ |
| reply.stay.2 | Latias | I'll keep a cup poured for him at the café. Bring him back to drink it. | I'll wait at Spinda's café and keep a cup of tea poured for him. Bring him back to drink it. |
| reply.come.1 | Latias | Really? Yes. YES. | _(unchanged)_ |
| reply.come.2 | partner | He doesn't get to decide that on his own. | _(unchanged)_ |
| reply.come.3 | Latias | I'll be right behind you. You won't see me, but I'll be there. | I'll be right behind you, all the way to the top. |
| reward | narrator | Latias drops a little purse where you can't see her… (1,000 Poké) | Latias leaves you a little purse for the climb… (1,000 Poké) |

### A2-2b, revisit (`story.keeper.latias.revisit.*`)

| key | before | after |
|---|---|---|
| intro.1 | Hi! It's me. You can't see me. It's still me. | Hi! You came back! I was hoping you would. |
| challenge.1 | Practice? I could use practice. | _(unchanged)_ |
| outro.1 | Thanks. Say hi to my brother if you see him. He'll pretend he isn't pleased. | _(unchanged)_ |

### Off-story Pitfall Valley (`story.keeper.latias.wild.*`)

| key | before | after |
|---|---|---|
| first.intro.1 | Something unseen is sitting on the ledge over the drop. The dust where it sits is not moving. | A Latias is sitting on the ledge over the drop, swinging her tail and watching the path. |
| first.intro.2 | (a happy trill) Oh! Can you see me? Wait, can you hear me? You can hear me! | (a happy trill) Oh! Visitors! Are you lost? Wait, are you explorers? You look like explorers! |
| first.challenge.1 | Okay, showing off! Can you hit what you can't see? Can I hit what I can? Let's find out! | Okay, showing off! Can you keep up? Can I? Let's find out! |
| first.reward | A little purse lands at your feet, dropped by somebody you can't see… (1,000 Poké) | Latias drops a little purse at your feet… (1,000 Poké) |
| revisit.intro.1 | (a happy trill) You again! Did you miss me? Could you tell I was here? | (a happy trill) You again! Did you miss me? I missed you. |

The other wild lines (intro.3–5, outro.1–2, revisit challenge/outro) did
not assume she was invisible and are unchanged.

## Behaviour (decided)

- **Arrival mood `calm`**, not `playful` (a white flash and a ♪). She has
  been waiting for them, as she said at the café, so she is simply there.
- **Same keys, new English.** No key renames, so nothing else moves.
- **The off-story pair was fixed too.** It is the same Latias on the same
  floor, and leaving her invisible there would contradict both story scenes.
  If the owner wants the off-story meeting left alone, revert its five rows.
- **She never says her brother's name here.** "Latios" appears only in
  A2-2d, where he is on screen.

## Verified in the running game

Ran the e2e build (`pnpm run e2e:build`, served by `scripts/e2e-serve.mjs`)
with a headless Chromium probe. Steps: `__pmdTestApi.storyJump('act2.latias')`,
read the intro, then reload, set the leader to level 100 and re-enter the
boss floor. The boss was beaten with real `useMove` turns, as
`lugia-finale` does, and the outro was read through. Run once per branch:

- Latias stands visible on the boss tile from the first narrator line, with
  her portrait and name on each of her lines.
- Every line played in order: the 8 before the fight, then the outro, the
  question, that branch's replies and the reward (15 lines for `come`,
  14 for `stay`).
- The question appears as Latias's party ballot. Picking either answer
  plays its replies and the reward, and saves
  `spine.latias-home = come` or `= stay`.

## Checks

- `pnpm run lint`: pass
- `pnpm run typecheck`: pass
- `pnpm run test`: 1349 files, 24,136 passed, 17 skipped
- `pnpm run validate:story-keys`: pass (exit 0)
- `pnpm run i18n:state -- --check`: pass

## Noticed, not changed

The heist steals Latias's Soul Dew "from the café counter", but no scene
shows her leaving it there. The café (A2-2a) doesn't mention it, and A2-2b
didn't before or after this change. Doc 68 §1 has Chime suggesting the café
keep it "somewhere everyone can see it". Adding one line for that, in A2-2b
or the café, would be a separate story change for the owner.
