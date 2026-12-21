# 20 — Story Overhaul: Personality, Ambience, and the Woven World

_Provenance: **written by an automated job as a proposal**, not by the owner — PR #9, 2026-09-08, opened by the job runner for automated job #350 / ticket #151. It quotes an owner brief, so the PROBLEM is the owner's; the solution shape is the job's. Parts have shipped (ambient NPC dialog, the register, campaigns) — check §-by-§ before building from it_

**Status (2026-11-03): partly stale.** Current: the diagnosis (§1), the
register rules 8–11 (§3, the house style), the authoring rule (§4.4) and the
ambient layer (§5, shipped as `shared/config/town/hub-chatter.ts`). Corrected on
2026-11-03: the station table (§4.1), the visitor sprite (§5, §8) and the
blocking gap (§7, closed by M-A). Superseded on 2026-11-03 by
[doc 68](68-four-act-spine.md) (four-act spine; Act 2 approved 2026-11-03): the settled
dex-order roster in §2 and the plan in §3 to rewrite every Keeper's line
table. Not built: witnessed scenes (§6), standing (§7), Team Rascal (§4.3),
the four visitor kinds (§8).

_Status: first pass, 2026-09-08. Supersedes parts of
[doc 13](13-story-and-narrative.md) — specifically §6's act↔rank-band beat maps
and §10's hub-event list. Everything else in doc 13 stands and is quoted here
where it binds. The structural half — how dungeons actually unlock — lives in
[doc 21](21-progression-web.md). Doc 13's premise is not the problem; its
**shape** is, and that shape is fixed in doc 21. This doc fixes the **voice**._

**Act 1 ships and stays.** [Doc 15](15-act-1-playout.md) is untouched by this
pass. It is not merely grandfathered — it is the calibration reference: the
Bidoof gauntlet, the guild induction and the Lugia finale are what every rule
below is measured against.

**The offline rule binds this document too.** The game must be fully playable
offline, including saving progress (doc 21 §6). Nothing in this document places
a network call on the hub's critical path, and no story beat anywhere requires a
server to advance.

---

## §1 The diagnosis

The owner's note reads *"the current plot line is very simple and doesn't have
any depth… There should be personality in every character. Not just vague
foreshadowing types."* Doc 13 is 688 lines with a real thesis, so "it lacks
depth" cannot be the analysis — it is the symptom. Four specific causes:

**1. The act structure is a function of a counter.** Doc 13 §6 maps its eight
acts onto doc 02's eight rank bands, and those bands are pure functions of
`DungeonDef.index` (`rankBand(index)`, `dungeonLevel(index)`). The story is
therefore `f(index)`. There is no route, no region, no ordering decision, and
nothing optional. A player cannot go anywhere; they can only go *further*. Every
beat lands at the same moment for every player, which means no beat can be
early, late, missed, chosen, or earned. **This is the single largest cause and
it is not a writing problem** — doc 21 fixes it structurally.

**2. One voice, one hundred and four sprites.** Read doc 13 §6's quoted Keeper
lines in a row:

> Mewtwo: "You are not the first to be called. Ask yourself who called you."
> Rayquaza: [names the Silence, says the word "toll"]
> Jirachi: "Every wish is a door. I only open the small ones."
> Zygarde: "The ledger of the world no longer balances."
> Yveltal: "Death is not my opposite of life, little answer. Forgetting is."
> Koraidon: "In every future I have seen, someone is telling this story."

These are the same character with different typings. Each is an aphorism about
memory, delivered by an entity with no wants, no irritations, and no opinion
about anyone except the player. They are oracles, and an oracle is not a person
— it is a delivery mechanism for foreshadowing. That is precisely the "vague
foreshadowing types" complaint, and it is *literal*: they foreshadow, they are
vague, and they are types.

**3. The hub is a menu with faces on it.** Doc 08's stations are shop, storage,
bank, desk, board, tent. Doc 13 §10 lists ten hub events, and every one of them
is a spine-gated one-shot: it fires once, at an index, and never again. Nothing
in Pokémon Square changes because it is Tuesday, because you reached Gold, or
because you took Bidoof's life savings. The town has no opinions and no memory,
in a game whose entire thesis is memory.

**4. Multiplayer is explicitly garnish.** Doc 13 §9 titles it "free thematic
gravy". The only cross-player system is the rescue board. "Different stories and
souls of other players intertwining" is not currently anywhere in the design.

Everything below addresses 2, 3 and 4. Doc 21 addresses 1.

## §2 What survives, what is replaced

| Doc 13 | Verdict | Why |
|---|---|---|
| §1 The Silence, graypatches, Keepers, Refrains | **Keep, unchanged** | It retro-justifies the roguelike *and* the deterministic seed, and the seed justification is load-bearing for same-seed rescue runs. This is the best idea in the document. |
| §2 The two leads, the three amnesia reframes | **Keep** | The reframes are a mystery engine, not a trope. The Partner's bell is the fixed icon that makes the species-agnostic rule survivable. |
| §3 Pecharunt as the Binding Chain; the unbinding ending | **Keep** | Thesis made flesh, and the roster decision already puts it at #104. |
| §4 Spine / arcs / future-arcs layering; the loss-device budget | **Keep and promote** | Arcs become **threads**, and threads become load-bearing for unlocking (doc 21 §2). The layering was already the right architecture; it was just decorative. |
| §5 S/H/E/Q/A tiers and the cadence rule | **Keep** | A production budget that works. Reused verbatim below. |
| **§6 Act↔rank-band beat maps** | **Replaced** | Acts stop being index bands. The *beats* survive almost entirely; what changes is what triggers them (doc 21 §2) and the order a player can meet them in. The beat maps become thread manifests. |
| §7 The board as narrator | **Keep and extend** | Still the cheapest story surface. Notices / wrongness / classifieds all stand; §5 below adds a fifth kind. |
| §8 Choices: tone / ripples / vows | **Keep, extend** | The twelve ripples stand. §7 below adds three consequence classes that reach past line-swaps. |
| §9 The ending, and multiplayer-as-epilogue | **Keep the ending; replace the multiplayer stance** | "Free thematic gravy" is a shrug. §6 below designs the layer properly, within what the architecture can actually carry. |
| **§10 Hub-world story events** | **Replaced** | The ten one-shots survive as scenes; the *system* around them is replaced by the ambient layer (§5), which runs continuously instead of firing once. |
| §11 Cutscene grammar, six Keeper moods | **Keep** | Two-layer templating is how 104 bosses stay affordable. §3 changes what goes *in* the line tables, not the templates. |
| §12 The Bidoof register | **Keep; extend with four rules** | See §3. The seven existing rules are correct and are not restated as replacements. |
| §13 Partner & cast anchoring | **Keep, unchanged** | Already implemented and already correct. |
| §14 Localization rules | **Keep, non-negotiable** | Every line in this document is a `story.*` key. |
| §15–16 Audience, scope honesty | **Keep** | |

> **Superseded 2026-11-03 by [doc 68](68-four-act-spine.md) (four-act spine,
> Act 2 approved 2026-11-03).** The owner condensed the story to four acts with a reachable ending
> inside the first 30 to 40 dungeons. Not every legendary is used, and every
> legendary as a boss in dex order is now a fallback, not the plan. The
> paragraph below is kept as written.

**The Keeper roster is not re-cast.** 103 legendaries/mythicals/UBs in strict
National Dex order plus the Bidoof opener is a settled decision. This document
changes how they *talk*; doc 21 changes how they are *reached*. Nobody is
swapped, removed or reordered.

## §3 The register, extended

Doc 13 §12 is the house style and stays in force: *absurd menace played
straight; whiplash without apology; the dry witness; bureaucratic sincerity;
ellipses as punchline; comedy is placed, not sprinkled; never joke during a vow,
a farewell, or a graypatch.* Four rules are appended, aimed squarely at the
oracle problem:

**8. Everyone wants something small and specific.** Nameable in five words,
mostly achievable, and unrelated to the plot. A character with a cosmic worry
and no lunch plans is a portent, not a person. Ampharos wants a ledger back.
Kecleon wants his brother to stop undercutting him. The want is the handle the
player holds them by.

**9. Opinions before omens.** A character earns the right to be profound about
the Silence only after the player has heard them complain about something
mundane. Budget: **at most one aphorism per character per act**, and never as
their first line in the game. Keepers included — Zygarde may have the ledger
line, but only after Zygarde has been irritated about something.

**10. Everyone dislikes somebody.** Named, specific, reciprocal where possible,
and *never resolved*. Grudges are the engine of the ambient layer (§5); a town
where everyone gets along generates no lines. The dislike must be petty enough
to be funny and consistent enough to be real.

**11. Verbs, not weather.** Delete every "something is coming", "the world grows
dim", "you will understand in time". If a character knows a thing, they say the
concrete piece of it they know, or they visibly change the subject — which
communicates *more* dread, because a person dodging is scarier than a voice
intoning.

**Worked application.** Doc 13 gives Zygarde: *"The ledger of the world no
longer balances. Things are leaving without being subtracted."* Under rules
8–11, Zygarde is an auditor with a filing problem, a grudge against Keepers who
"round", and one aphorism it has been saving:

> **Zygarde:** You're late. …No. Not you. Everything. Everything is late.
> **Zygarde:** Ho-Oh files annually. *Annually.* A bird that lives forever, and
> it files once a year, and it **estimates**.
> **Zygarde:** …The ledger no longer balances. Things are leaving without being
> subtracted. I have said that to eleven of you. You are the first to write it
> down.

Same information, same dread, one aphorism, and a character. This is the
rewrite pass every Keeper line table gets (doc 13 §11 Layer 1).

> **Superseded in part 2026-11-03 by [doc 68](68-four-act-spine.md)
> (four-act spine; Act 2 approved 2026-11-03).** Rules 8–11 stand for every new line. The plan to
> give every one of the 103 Keepers a rewritten line table assumed the
> dex-order gauntlet, which is now a fallback; doc 68 decides which Keepers
> appear and at what tier. Mewtwo and Lugia are the two shipped Keepers
> written under these rules (doc 61 §3.4).

## §4 The cast

Twelve recurring hub NPCs, built on species **already placed in
`hub-world.scene.ts`**, so none of this needs new art. Each row is the contract:
a three-word disposition, a concrete want, a named dislike, and register. Lines
are illustrative, keyed as `story.cast.<npc>.*`.

### 4.1 Station cast

| NPC | Station | Disposition | Wants | Dislikes | Register |
|---|---|---|---|---|---|
| **Ampharos** — guildmaster, Lampkeeper | `guild` | Slow, apologetic, immovable | The guild's founding ledger back out of storage. Kangaskhan says she hasn't got it. She has it. | **Persian**, who once called the lamp oath "an operating expense" and has never been forgiven | "…I'll get there. I'd rather be slow and right than quick and quoted." · "He says the lamps cost forty a month. He says it like it's a *number*. It's a **list**, Persian." |
| **Kecleon (green)** — provisions | `shop` | Loud, cheerful, itemizes grief | His brother to stop underselling Oran Berries by five Poké | His brother. Specifically. Daily. | "That'll be eighty! …Eighty. Not seventy-five. I don't care what he told you — he isn't *licensed* for berries." |
| **Kecleon (purple)** — TMs | `tmshop` | Dry, precise, the family intellectual | To be asked a question he can't answer | "Berry populism" | "A TM is a *decision*. Nobody thinks about that. They think about berries." · "He's not wrong that I undersell. He's wrong that it's about him." |
| **Kangaskhan** — storage | `storage` | Warm, absolute, professionally discreet | Nothing. She has everything. | Nobody — which the whole town finds faintly unnerving | "I keep things safe until they're remembered. Yours are on the third shelf." · *(asked about the ledger)* "Mm." |
| **Persian** — banker | `bank` | Silken contempt, quietly competent | The guild solvent, and credit for it | Ampharos's entire lamp theology; Chansey's "creative" filing | "Interest is only the world remembering it lent you something. …Yes. I did think of that myself." |
| **Chansey** — team desk | `team` | Bureaucratic sincerity, amplified | Your paperwork. Correct. | Teams who renumber their roster mid-week | "Form 4-B, dear. …You've *done* Form 4-B. I watched you do it. I have the copy right here." |
| **Wobbuffet** — quiz tent | `quiz` | Asks; never answers | To be asked who *he* is. Nobody has. | **Xatu**, professionally — "he *tells* them. That isn't the job." | "I don't tell you who you are. I ask. …That's the whole job. It's a good job." |
| **Munchlax** — the Play Yard | `yard` | Delighted, competitive, a terrible liar | A rematch with anyone who has beaten him | Nobody. Loves everyone. That is the joke — and it is what makes his tell honest (doc 21 §4) | "Best of three? …That's the same as best of one but longer. I like longer." |
| **Manaphy** — Luminous Spring | `spring` | Tiny, imperious, genuinely ancient | To be taken seriously at the height it is | Being picked up. Croagunk picked it up once. | "You may approach. …You are already approaching. Stop that. Approach **properly**." |

_Corrected 2026-11-03 against `HUB_CAST` (`shared/config/town/hub-chatter.ts`):
Chimecho runs Play Together (`party`) and Munchlax keeps the Play Yard
(`yard`, on the Guild Grounds), so his row above now names the yard.
Wobbuffet runs the quiz tent; Xatu, who doc 13 §10 put there, runs the
appraisal counter. The shipped cast is fifteen stations: the three Kecleon
shops, Sudowoodo's Wares, Kangaskhan, Chansey, Persian, Wobbuffet, Chimecho,
Munchlax, Manaphy, Ampharos, Pelipper, Marowak and Whiscash. Each one's
current contract is in [doc 60](60-character-bible.md) §4._

### 4.2 Wandering cast

| NPC | Disposition | Wants | Dislikes | Register |
|---|---|---|---|---|
| **Magnemite** — patrol | BZZT | Team Rascal's file closed *properly*, with signatures | Team Rascal — on paper only. He would take a hit for Nib and would deny it under oath. | "BZZT. Justice ratio improving. BZZT. …The file remains OPEN." |
| **Pelipper** — mail | Postal regulation 7-C | The mail to be *correct*, more than he wants it to arrive | Rascal running an unlicensed mailbox | "That is not a stamp. That is a leaf. …It is a **very good** leaf. It is not a stamp." |
| **The Bidoof gang** (Bidoof ×4) | Menacing, ineffective, loyal past all reason | To be taken seriously; to invest | **Meltan**, from Act 6, for copying their bit | "PREPARE TO— …oh. Oh, it's you. Hey! Hey everyone, it's my business partner!" |

### 4.3 Team Rascal

Doc 13's `rascal` arc gets four people instead of "three loser thieves":

- **Bimble** (Sableye) — nervy planner whose plans are bad and whose contingency
  plans are worse. Wants to be respected by Magnemite, of all creatures.
  "Right. Right. New plan. …It's the old plan. But we *walk* this time."
- **Doss** (Croagunk) — silent, executes the bad plans faithfully, is the only
  competent one. Two lines per act, both devastating.
- **Kit** (Zangoose) — loud, moral, the conscience nobody asked for and everyone
  needs. Dislikes Bimble's plans, loudly, while executing them.
- **Nib** — the little one. Loses their name in Act 3 and does not get it back
  until the epilogue. The `nib-nickname` ripple (doc 13 §8) is the town choosing
  what to call them for five acts.

### 4.4 The authoring rule

**No NPC enters the game without a want and a grudge.** This is a review gate,
not a suggestion: a change adding an NPC with neither is incomplete. The cost is
one config row and two i18n keys, and it is what separates a town from a UI.

**Offline:** the entire cast is config + i18n. Nothing here touches the network.

## §5 The ambient layer

The owner's ask: *"NPC villagers bickering about other pokémon/teams… really
immersive NPC dialog."* This replaces doc 13 §10's list of one-shots with a
system that runs continuously.

**Shape.** A config module (`shared/config/town/hub-chatter.ts`, sibling to
`story-quests.ts`) of declarative entries:

```ts
interface ChatterDef {
  id: string;
  /** One speaker = overhead line; two = a staged exchange. */
  speakers: readonly [string] | readonly [string, string];
  /** i18n base; lines are `${keyBase}.1`, `.2`, … under `story.chatter.*`. */
  keyBase: string;
  requires?: {
    minRankTier?: number; maxRankTier?: number;
    beats?: string[]; notBeats?: string[];
    choice?: { id: string; is: string };
    standing?: { npc: string; atLeast?: number; atMost?: number };
    weekday?: number; visitor?: string; region?: string;
  };
  weight?: number;
}
```

**As shipped** (`shared/config/town/hub-chatter.ts`), with four deltas worth
naming: `lines` counts the entry's i18n lines so the validator can demand
them; `needsCast` holds a `{{partner}}` line back until the cast resolves;
`minPartySize`/`maxPartySize`/`partyHasSpecies` are the party-composition
axis; and `region` is absent until doc 21's regions exist. `visitor` and
`standing` are implemented but unused — the visitor has no sprite in the
square yet, and nothing writes a standing, so shipping lines for either
would be writing about people who are not there. _(Corrected 2026-11-03:
the visitor now stands in the square. `hub-world.scene.ts` draws the day's
visitor as a station and speaks its three persona lines. `visitor` is still
unused by any chatter entry, and so are `standing` and `partyHasSpecies`.)_ Speaker ids ARE hub station
keys: the one NPC identity the square already has, and the thing a bubble
can be anchored to.

**Staging.** Two-speaker entries play as a short exchange when the player walks
within range of that pair. One-speaker entries are overhead lines. No new scene
format, no new art. Exchanges are interruptible and never lock input: a
bickering pair is scenery, not a cutscene.

*Implemented with speech bubbles, not `StoryTextDialog`.* The dialog is modal
— it opens a CDK pane, traps focus and takes Space/Enter — which is precisely
the thing an ambient line must never do, so the exchange reuses the chat
bubble (`createSpeechBubble` + `ChatBubbleManager`, doc 23 §2) on its own
manager instance, anchored over each speaker and glued on `postupdate`. One
bubble is on screen at a time, each replacing the last, which reads as a
back-and-forth and keeps the four Kecleon counters legible. A cutscene or a
dialog opening mid-argument drops the remaining lines.

**Selection is deterministic per day.** The eligible pool is filtered by
`requires`, then picked with `hash(dayKey + pairId)`. Two consequences: the town
is *stable* within a session (walk away, come back to the same argument), and
party members standing in the same square hear the same lines with no sync —
multiplayer bucket 1 by construction (doc 10 §2.1).

**The three content axes.**

*(a) Villagers about each other.* The §4 grudges, mined:

> **Kecleon (green):** Eighty. It's *eighty*, and he knows it's eighty.
> **Chansey:** Mm.
> **Kecleon (green):** He undercuts me and then he tells them it's about
> *philosophy*.
> **Chansey:** …Have you filled in a 4-B about it?
> **Kecleon (green):** What would that **do**, Chansey?
> **Chansey:** It would be filled in.

*(b) Villagers about your team.* Filtered on `rankTier` — the ambient
progression readout the game currently lacks:

| Band | Register | Sample |
|---|---|---|
| Normal | You are furniture | "Who are they?" / "New. They'll be gone by the rains." |
| Bronze | Faint recognition, no name | "That's the Bronze lot. The ones who did Tiny Woods." / "*Everyone* does Tiny Woods." |
| Silver–Gold | Named, argued about | "Say what you like, they went back for the Torchic." / "*One* Torchic. And you'll bring it up for a year." |
| Diamond–Ultra | Deference, and resentment | "You don't just *talk* to them, you—" / "I've known them since they couldn't hold a stick. I'll talk to them." |
| Master+ | Legend, told slightly wrong | "…and then they carried Lugia out on their **back**." / "That is not what happened." / "It's what happened *emotionally*." |

*(c) Villagers about your choices.* Filtered on `choice` and `standing`. The
`bidoof-savings` ripple is the model: refuse, and the gang's fundraising becomes
a running town joke; take it, and you are introduced as "the business partner"
for a hundred dungeons. Both are already-recorded choices — this axis costs i18n
keys and nothing else.

**The letters column.** Doc 13 §7's notice kind gains a fifth type: townsfolk
feuding *in writing* on the guild board, because a grudge in writing is funnier
than a grudge out loud, and it is text in a panel that already exists.

**Offline.** Fully local. The pool is a config module; `dayKey` falls back to the
device clock (doc 21 §6). An offline player gets the complete ambient layer with
no degradation whatsoever.

## §6 Multiplayer, woven — within what the architecture carries

The owner's image is *"different stories/souls of other players intertwining to
make the beautiful world as we know it."* It is a good image and it is
pursuable. The constraints are hard and must be stated before any proposal:

- **Multiplayer gameplay is Trystero P2P** — a full WebRTC mesh with no
  authoritative server anywhere in the loop. api-time never sees a party, a
  room, a floor, or a run seed. Anything a peer asserts is *claimed*, not
  verified (`raid-config.ts` says it outright: "there is no server to
  arbitrate").
- **api-time holds cross-player data only** — rescue jobs, board completions,
  the save snapshot (doc 09). Server-authoritative, JWT-guarded.
- **The single-player game must be complete and completable with no network at
  all.** This is the load-bearing test.

Three rules fall out, and every proposal below obeys all three:

> **MP-1 — P2P may inform, never persist.** Nothing a peer asserts may write a
> permanent unlock, key, token, or spine beat into your save.
>
> **MP-2 — no story content exists only in the multiplayer layer.** Every beat,
> reveal and ending is reachable solo and offline. Woven content is *additional
> texture on shared moments*, never a missing chapter.
>
> **MP-3 — every woven idea has a stated offline face.** Not "it fails
> gracefully" — a specific thing the offline player sees instead, authored on
> purpose.

### The proposals

| Idea | The fiction | Side | What the offline / solo player gets |
|---|---|---|---|
| **Rescue letters are wishes** (shipped) | A rescue is being remembered back onto your feet; the thank-you item is the guild's oldest tradition | **server** (rescue jobs) | Rescue tab is empty and says so in one authored line. Your own collapse resolves locally via abandon-or-resume — **never blocked** (doc 21 §6) |
| **Witnessed scenes** | You heard the story from a friend first — which *is* the theme | **P2P**, host-anchored | Nothing changes. Your own game plays every scene at full length. Witnessing only ever adds a fast-forward *option* and a small RP bonus; it never substitutes for, skips, or spoils a scene you haven't reached. *Activates `PmdStoryRecord.witnessed`, declared and defaulted today but never written.* |
| **The Well of Answers** | Arceus's sky of wells, made literal: the well murmurs what other answerers said at the lake | **server** — `GET pmd/well`, anonymized Vow answers + tallies | **Hardcoded default:** a fixed keyed set of ~20 authored "old echoes" — canon voices from before the player arrived. The well is never silent, never spins, never errors. |
| **The lantern wall** | The Lantern Festival, made multiplayer | **server** — `POST/GET pmd/lanterns`, **closed keyed vocabulary only** | You write your lantern; it is stored locally and queued for the next successful sync. The wall renders yours plus a fixed authored set of townsfolk lanterns. **The festival beat completes regardless** — it is a spine beat, so MP-2 applies at full force. |
| **The chorus** | "The lamps stay lit because someone keeps them" — a world-wide cleared-dungeon tally feeds the square's lamp count | **server** — `GET pmd/chorus`, cosmetic only | Lamps render at their authored baseline. Purely visual; no gate, quest or beat reads it. |
| **Threadlight** | Playing beside another answerer lets you walk a stretch of their road for the session | **P2P**, **session-scoped only** | Does not happen, and nothing is missing: every threadlight destination is reachable solo through its own gate. |
| Persistent shared town, co-owned buildings, live world events, cross-player economy, server-arbitrated co-op rewards | — | **Needs an authoritative game server. Non-starter.** | — |

**On the closed vocabulary.** Lantern text must come from a fixed keyed list
(names of forgotten things, drawn from the game's own nouns). Free text is a
moderation surface, and this project has no moderation system, no reporting
flow, and no staff. Shipping free text into a children's game because it was
easy is not a trade that is available. The closed list also survives i18n by
construction, which free text does not. The wall itself, its list of
40 words, where it stands and its server shape are designed in
[doc 92](92-lantern-wall.md) (2026-12-14).

**On the negative list.** These are named and rejected on purpose. A shared
persistent town is the natural reading of the owner's image, and it is the one
thing the architecture cannot carry: it needs a server arbitrating simultaneous
writes to world state, which is a game server, which is the thing this project
deliberately does not have. What *is* carryable — and what the table builds — is
a world visibly **populated by other people's choices** without any of them
owning a shared object. That is the achievable 90% of the image.

## §7 Choice and consequence

Doc 13 §8's three tiers stand (tone / ripple / vow), and the twelve ripples are
unchanged. What is missing is what a choice can *be*. Four consequence classes,
each with a named state home — **and all four are local, because a choice that
needed a server would be a story beat that can't advance offline:**

| Class | What it does | State | Offline |
|---|---|---|---|
| **1. Line swap** (shipped) | A later line, board posting, or greeting differs | `story.choices['spine.<id>'] = optionKey` | Local |
| **2. Standing** (new) | Moves an NPC's disposition toward you; the chatter pool (§5) filters on it, so the *town's* register changes | `story.standing: Record<npcId, -2..2>` | Local |
| **3. Access** (new) | Opens or closes a **side branch** of the progression web — never the spine | Recorded as a beat; consumed by doc 21's `Gate` predicates | Local |
| **4. Mechanical ripple** | Changes a fight | Existing `loyal-mercy` model | Local |

**Worked example of class 3.** `rascal-report` currently swaps lines. Under the
web it swaps *content*: report them and the **Magnemite branch** opens (four
short dungeons, a filing-cabinet dungeon gag, Magnemite's file finally closed);
let them run and the **mailbox branch** opens instead (four short dungeons, dead
letters, the one letter that shouldn't exist). Both are the same size, both are
optional, neither is required to finish the spine, and a second playthrough sees
a different quarter of the game. **The spine never branches** — doc 13's rule
that vows change "lines and callbacks, never routes" is preserved exactly; it is
the *branches* that branch.

**Class 3 is the answer to "choices should mean something."** Doc 13's ripples
are good writing, but they are all class 1: the game remembers and says so.
Class 3 is the game remembering and *doing* something, and it costs no new
runtime — it is one more `Gate` kind reading a field that already exists.

**Budget.** All twelve ripples keep at least class 1; four are promoted to class
2; **two** are promoted to class 3 (`rascal-report`, `refugee-welcome`); one
keeps class 4. Class 3 is expensive — real content behind a door half the
players never open — and two is the honest limit for launch.

**Legibility.** Doc 13 §8's decision that the player must *see* the game
remember stands. The Team Log (doc 14 §2 item 8) gains a second page, **"What
the town thinks"**, listing standings in prose ("Persian considers you a sound
investment. Chansey is still waiting on a 4-B."). Kids should never have to
infer the system.

**The blocking gap.** `PmdProfileSchema` in
`libs/pmd-shared/pmd-contracts/src/save-schema.ts` has no `story` field, and `z.object`
strips unknown keys — so `buildSaveBlob()` silently drops the entire structured
story record before the PUT, and a cloud restore overwrites the local profile
with the stripped blob. **Beats, choices, standings and cast anchors do not
currently survive a restore.** Note this is a *sync* bug, not an offline one:
the local RxDB record is fine and an offline player never loses anything. It
becomes catastrophic precisely when the player comes back online. Fixed by
milestone **M-A** in doc 21 §7, which blocks this whole section.

> **Closed (checked 2026-11-03).** M-A shipped as #27 ("the story record and
> banked Poké survive a cloud restore"): `PmdProfileSchema` carries `story`,
> `heroRosterId`, `partnerRosterId` and `bankMoney`, and
> `SAVE_SCHEMA_VERSION` is 2 (`libs/pmd-shared/pmd-contracts/src/save-schema.ts`). This
> section is no longer blocked; standing is simply unbuilt.

## §8 The daily visitor, as fiction

> **State on 2026-11-03.** Built: one visitor a day from `HUB_VISITOR_POOL`
> (`libs/pmd-shared/pmd-contracts/src/daily-gen.ts`, 24 species), each with a greeting,
> a want and an opinion (`shared/config/town/daily-visitor.ts`), drawn in the
> square as a station. Not built: the four kinds below, and tokens or keys.
> The pool holds an Alakazam, a Charizard and a Tyranitar unrelated to Team
> Alakazam (doc 61 §2.3).

Mechanics are doc 21 §4; this is who they are and what they are for.

**The premise.** The guild keeps a lamp lit at the gate. Things that are
remembered come toward light. So somebody is in the square most mornings who
wasn't there yesterday — not summoned, not scheduled, just *drawn in*. That is a
Silence-premise justification for a rotating roster, which is an alignment worth
taking when it is free.

**Rules of the roster:**

1. **A visitor scene is E-tier at most, and never spine-load-bearing.** A player
   who logs in once a week must never find they missed plot — the same
   discipline doc 13 §4 applies to retro drops, and the same discipline MP-2
   applies to multiplayer.
2. **Every visitor has one want and one opinion** (§3 rules 8 and 10). Visitors
   are the cheapest place in the game to add personality, because they carry no
   continuity debt.
3. **Roughly 30 in rotation**, in four kinds:
   - **Regulars** — recurring faces with running arcs across visits (Xatu the
     seer, who *does* tell you, to Wobbuffet's professional disgust).
   - **Cameos** — a Keeper you have already freed, wandering through in a good
     mood. They behave completely differently outside their arena, which is a
     free characterization win and quietly rewards clearing things.
   - **Travelers** — from regions you haven't reached, dropping a concrete
     detail about somewhere you can't yet go. This is how the world advertises
     doc 21's regions without a quest marker.
   - **Weekday regulars** — market day, when the Kecleon feud peaks; the day
     Pelipper does the rounds; the day Magnemite runs inspections.
4. **A visitor may carry a token or a key** — but never as the *only* path to a
   gate (doc 21 §4's chore-lock rule, which is also what keeps the roster
   compatible with the offline rule).

**Offline.** The rotation is a pure function of a day key over a fixed table,
shared between client and server exactly as `raid-gen` is today. Offline, the
device clock supplies the day key and the **same visitor appears**. A player
with no network never knows the difference. Detail in doc 21 §6.

## §9 Production and scope

**Everything here rides shipped systems.** No new scene format, no new art
pipeline, no new dialog widget:

| Proposal | Runs on |
|---|---|
| Cast personalities (§4) | i18n keys + existing station NPCs |
| Ambient chatter (§5) | `CutsceneStage` + `StoryTextDialog` + a config module |
| Letters column (§5) | The board's notice kind (doc 13 §7) |
| Standing / Team Log page (§7) | Existing Angular overlay patterns |
| Visitor scenes (§8) | `runStoryScene()` in `hub-world.scene.ts` |

**i18n.** Every line is a `story.*` key in `public/i18n/{en,es,ja}.json`. New
namespaces: `story.cast.<npc>.*`, `story.chatter.<id>.*`,
`story.visitor.<id>.*`. ~~**`scripts/validate-story-keys.ts` needs work**~~ — **done
(2026-09-21 check).** It still scrapes literal `story.*` strings, still skips
keys containing `${`, and still carries the hand-maintained `VARIANTS` /
`CHOICE_OPTIONS` lists — but it **was** taught to read the config modules, and
reads three of them by `keyBase`: `daily-visitor.ts` (×
`VISITOR_SUFFIXES`), `hub-chatter.ts` (the ambient layer, "entirely
keyBase-built" in the script's own comment) and `yard-personas.ts`. It also
expands the quick-chat groups into `VARIANTS`. So the ambient layer is **not**
invisible to CI: a chatter line added without its i18n row fails
`pnpm run validate:story-keys`. The script also scans `dungeon.log.*`
alongside `story.*` since the combat log was keyed (#236).

**Degradation.** Ships incrementally and in any order: the cast table is
per-NPC, chatter is per-entry, visitors are per-entry. There is no big-bang.
Cutting the whole of §5 leaves Act 1 and the spine untouched.

## Definition of done

- [ ] Doc 13 §12 extended in place with rules 8–11 (or this doc's §3 referenced from it)
- [x] `hub-chatter.ts` config module + `ChatterDef` type + deterministic daily selection
- [x] Two-speaker exchange staging in the hub (interruptible, never input-locking)
- [x] Rank-band chatter axis wired to `rankForRp().tier`
- [ ] `story.standing` on the story record (optional field, identity migration, `EMPTY_RECORD` default) — `ChatterRequires.standing` reads it already (the record schema is passthrough, so the writer needs no migration); nothing writes one yet
- [x] Team Log town page — shipped as **"Overheard in the square"**, the session log of ambient lines. This is also the ambient layer's accessible copy (bubbles are timed canvas text); standings-in-prose join the same page once a standing exists to print
- [ ] `witnessed` actually written by the P2P scene path
- [~] Cast line tables for all twelve station / wandering NPCs, keyed — the 15 station NPCs (14 when this was written; 15 by 2026-11-03) have keyed names and at least one line each (`hub-chatter.spec` fails if one goes silent); the wandering cast (Magnemite, the Bidoof gang, Team Rascal) has no sprite in the square yet
- [x] `validate-story-keys` reads config-module `keyBase` values
- [x] **Offline:** the ambient layer performs no network call at all — every input is the local save plus the pure tables here, and `hub-chatter.service.spec` fails if `fetch` is so much as touched. A local read that fails leaves the square quiet, never stuck
- [x] WCAG 2.2 AA on the shipped surfaces: chatter never takes focus or input (nothing to skip — it is scenery), every line is re-readable as text in the Team Log's `role="log"` list, and the bubble pop respects `prefers-reduced-motion`

## Open items

This doc is an automated job's proposal (see Provenance); what it leaves
unbuilt was never approved as a whole. Checked against the code on
2026-12-20.

- #6713 #6714 #6715 The lantern wall (§6): designed in doc 92, its contract,
  api-time and client blocks.
- none (proposal, not approved) Standing (§7, class 2) and the Team Log's
  "What the town thinks" page: `hub-chatter.ts` reads `story.standing`, and
  nothing writes one.
- none (proposal, not approved) Access choices (§7, class 3): the Magnemite
  and mailbox branches behind `rascal-report` and `refugee-welcome`.
- none (proposal, not approved) The Well of Answers, the chorus and
  threadlight (§6): no `pmd/well` or `pmd/chorus` route and no client.
- none (proposal, not approved) The four visitor kinds and their tokens or
  keys (§8): the daily visitor has one persona (greet, want, opinion).
- none (proposal, not approved) Line tables for the wandering cast (§4.2):
  Magnemite and the Bidoof gang have no lines or sprite in the square; Team
  Rascal speaks in the Act 2 and Act 3 scenes instead (doc 70).
- none (built in another form) Witnessed scenes (§6, the Definition of
  done's `witnessed` box): doc 68 §3.8 writes `witnessed['spine.<beat>']`
  for a key scene seen in a party and offers its skip later
  (`StoryStateService.hasWitnessed`, `WitnessedSceneSkip`).
- none (met by a pointer) The first Definition of done box: doc 13's header
  note sends readers to this doc's §3 for rules 8 to 11.
