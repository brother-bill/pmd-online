# 68: The four-act spine, and Act 2 "The Toll"

_Provenance: written 2026-11-03 in an operator session, from the owner's
answers to the doc 61 story audit the same day; revised the same day with
the owner's review (§0.1). **Act 2 is APPROVED with the owner's edits
(§0.1), which this revision folds in. Act 3 is not built until Act 2 is
in the game and the owner has played it.** English only for new acts. This doc supersedes doc 13 §6's eight act
tables and doc 20 §3's Keeper-per-dungeon plan. Doc 13's premise, leads,
antagonist, ending and voice rules (§1–3, §7–9, §11–14) still stand.
**Acts 3 and 4 are now played out at Act 2's depth in [doc 70](70-act-3-playout.md)
and [doc 71](71-act-4-playout.md)** (2026-11-03, draft, awaiting owner
approval); the outline in §1.3's last section points to them and was
brought in line with them._

**How to read this.** §1 is the whole first campaign on one page. §2 is the
Act 2 playout: every scene, where it is, what it looks and sounds like,
the lines that set its voice, and the choices. §3 lists the systems Act 2
needs that do not exist yet. §4 is campaigns after this one. §5 is the
region visits. §6 is legendary recruitment. §7 is the folklore this draws
on. §8 is the questions only the owner can answer. Acts 3 and 4 are played
out in docs 70 and 71; §1 here keeps only their outline.

---

## §0 What the owner decided (2026-11-03)

- **Thesis kept, and sharpened.** "The difference between love that binds
  and love that lets go." It should land for older players who have lost
  someone: the memories are precious, and if you could go back and change
  things, you would not, because that would cost you the memories.
- **Four acts, not eight.** The first campaign is ~30–40 dungeons and its
  ending is reachable. It is not the end of the game: other campaigns follow.
- **Not every legendary is used.** The dex-order gauntlet is a fallback for
  a Keeper with nothing to say, not the plan.
- **Intertwined, not one Keeper per dungeon.** Keepers interrupt each other,
  fight each other, remember the team, and turn up in town. Not every
  dungeon has to be cleared for the story to move.
- **Each new area gets its own cast and map.** Region maps are visitable,
  multiplayer rooms.
- **Cutscenes use what we have**: the day/night/evening cycle, fades to
  black over ambient sound, the title screen's legendary animations, the
  camp and friend-area paintings. Where a place has no map, a painting of
  it with narrated subtitles (the story backdrops, §3.2; all fifteen on the
  CDN since 2026-11-18). Plain black is left only where a beat chooses it
  (the cold open's format) or a painting fails to load.
- **Sound**: ElevenLabs for ambience and scene sound (waves, leaves, springs,
  lava, wind), not for move effects.
- **Square Remembers order**: charter, then chat badge and plot, then pond
  (after Frosty Forest), then yard (after Mt. Thunder), then post.

### §0.1 The owner's review of this doc (2026-11-03, second pass)

- **Act 2 approved.** Dialog will be tuned later in the dev story board's
  previewer; build it.
- **The thesis is wider than grief.** "Love that binds vs love that lets
  go" also means partners who separate and friends who part over their
  differences. Every act carries one of those stories too (§1, the second
  mirror table).
- **The game must be completable with no server.** Server-time mechanics
  (Jirachi) are welcome, but every one needs a local path (§3.7). Real-time
  waits are allowed **two or three times in the whole campaign**, never more,
  and each is a few hours to a few days that the story makes worth it.
- **Jirachi matters more**, and nothing in the story is missable (§2.6,
  rewritten as "Jirachi's Week").
- **Legendaries need personalities**, not one shared oracle voice. A
  signature sound each (One Piece style: a laugh, a growl, a yawn), and
  lines that think out loud instead of every sentence being a revelation.
  Rayquaza's lines were the example to avoid. Voice sheets: §2.10.
- **A great betrayal**, Explorers-of-Sky size: the kind ally who is
  secretly working for the enemy, and the "villains" who were secretly
  good. Set up in Act 2, paid off in Act 3 (§1.1).
- **Bosses who are not legendaries**: thugs, rivals and townsfolk carry
  story too, and the townsfolk are woven into the plot as it moves (§1.2).
- **Multiplayer**: the host's state always drives the scene; a guest gets
  credit by the rules in §3.8, and an act never finishes until every key
  scene has been witnessed.
- **Story descent**: yes, capped at 40, but the game says there is more
  below, and long dungeons get something special halfway down (§3.9).
- **Act 3's refusal is the Partner's** (the player chooses how they say it).
- **The hero's own loss** (Act 4, Calyrex): "someone who used to do a little
  dance when they ate something delicious." Otherwise unspecified.
- **Team Rascal**: Sableye, Zangoose, Nib the Shuppet, approved, as long as
  each species suits what it does.
- **Jirachi's days run on the server clock** (with the local fallback).
- **Recruitment numbers in §6 approved.**
- **Festival music**: no preference; pick from the library.
- **Save slots** (a second save after the first campaign) only if it needs
  no database migration (feasibility study pending).
- **UI**: a new in-dungeon HUD and Dungeon Gate after the owner's two
  reference images, with region icons: doc 69.

---

## §1 The first campaign: *The Answered Wish*, in four acts

One sentence each, then the dungeons. **Bold** dungeons are required for the
act to finish; the rest are optional but read by the story when done.

| Act | Name | Job | Regions | Dungeons (required / total) |
|---|---|---|---|---|
| 1 | **Wake Up** (shipped) | Fall in love with the world before we threaten it. | Hometown Wilds, the first two doors of the Sealed Coast | 7 / 10 |
| 2 | **The Toll** | The amnesia gets a price, the Partner gets a secret, and the Keepers stop being alone. | The Sealed Coast, the Spine of the Sky | 10 / 15 |
| 3 | **Not Chosen. Called.** | The temptation to undo the past, refused; the town learns what the Silence takes. | The Riven Hours, then the Northern Reach (Wyvern Hill or Far Amp Plains, Vast Ice Mountain) | 8 / 11 |
| 4 | **The Silent Chasm** | The answer to Azelf's question; a farewell; a return. | The Hollow Crown (Apple Woods, Tiny Meadow) and the World's Edge, by the road the Act 3 map opens (the `the-map-road` thread, doc 71 §1) | 6 / 8 |
| | | | | **31 required / 44 total** |

### The spine in a paragraph

A lonely Partner wished at the old well for someone to remember with them,
and the player came up out of the well with no memories (doc 13 §2). Act 1
made them friends and showed the world going quiet. **Act 2** finds out
why: crossing between worlds costs the memories that tie you to the old
one, and the lake trio holds them in trust. The Partner confesses the wish.
Azelf asks the hero the first vow: *knowing the price, would you still have
come?* **Act 3** offers the cure. Dialga can turn time back to before the
Partner's town went Silent. The Partner wants it more than anything, and
it is the Partner who refuses (the player chooses the words the Partner
says it in, doc 70 A3-2a),
because undoing the loss would undo everything after it, including the two
of them. The same act turns the town upside down: Chime, the kind
wind-chime who joined the expeditions in Act 2, takes the Partner's bell
for the buyer, and Team Rascal turn out to have been hiding every stolen
keepsake from that buyer all along (§1.1). Giratina
shows where forgotten things go; the Partner finds a door from home.
Team Alakazam pays for the map to the Silent Chasm, and Alakazam is
Silenced. **Act 4**: Calyrex shows the hero the night of their own crossing:
they were holding on to someone already gone (someone who used to do a
little dance when they ate something delicious) so tightly they had no
hands free, and when a voice in the dark asked for someone to remember with, it
sounded like them. The Loyal Three, and the thing that chained them:
Pecharunt, the Binding Chain, who answers loneliness by never letting go.
The ending is an unbinding, not a kill. The hero's memories come home,
grief included, and they choose to keep them. The crossing reverses. The
Partner lets go, and the bell rings for the first time. Post-credits: a
world's worth of remembering calls the hero back.

### The thesis, in three mirrors

Every act has a pair of characters who love the same way and choose
differently. That is how the thesis is said without saying it.

| Act | Binds | Lets go |
|---|---|---|
| 1 | Lugia, singing alone so the sea can't forget (fixed by being heard) | The Partner, turning a silent bell over "just checking" |
| 2 | Ho-Oh, burning the tower's ashes so it will never be gone; Latios, keeping Latias home "safe" | Ho-Oh's three beasts, who kept their places freely; Latias, who goes anyway |
| 3 | Dialga's offer: undo it | The refusal: "I'd lose you" |
| 4 | Pecharunt | The Partner, at the end |

**The second mirror: bonds that end without anyone dying.** The owner
(§0.1): partners who separate, and friends who part over their
differences. These run beside the grief story, mostly in town, and none of
them ends with the pair back together. They end with each wishing the
other well from where they are, which is the thesis at its most ordinary.

| Act | The pair | How it ends |
|---|---|---|
| 1 | **The Kecleon brothers** (the green and purple counters, side by side in one stall in the square): they fell out over how to run the family shop and split it in two, down the middle of the same stall. Played for laughs in Act 1. | Act 2: a board notice and a small scene. Neither will speak first, a tail's length apart; the team carries a message both ways. They do not merge the shops. Green Kecleon starts stocking one item "my brother is better at" and sends customers over. |
| 2 | **Lanturn and Ampharos**, who kept the guild's first lamp together, once, and were mates. They separated years ago; Ampharos runs the guild, Lanturn the lighthouse, and Ampharos "writes letters instead of visiting." | Act 2 epilogue: Ampharos visits Saltlight. They do not get back together. Ampharos lights the lighthouse with Lanturn for one night, says thank you for the years, and goes home. The lighthouse stays lit after that. |
| 2 | **Kyogre and Groudon** as an old, loud separation: two who shared a shore and now only argue. | Rayquaza does not make them make up. "Live apart if you must. Stop drowning the sand to make a point." They agree to a shore, which is a border, not a reunion. |
| 3 | **Team Alakazam**: Charizard and Alakazam disagree about the map to the Silent Chasm (Charizard: "Not you. Send someone else."). Charizard leaves the team before the loss. | After Alakazam is Silenced, Charizard does not come back to the team; Tyranitar does. Charizard's last *words* are a letter on the board, kind and unfixable (doc 70 §10.1); its last *sight* is at a distance at the return, a tail flame on the far ridge that does not come closer (doc 71 A4-6c). |
| 4 | The Partner and the hero. | The farewell. |

### §1.1 The betrayal: Chime, and Team Rascal

The owner asked for an Explorers-of-Sky-sized turn: the trusted ally who
was working for the enemy, and the villains who were good. It must be
planted fairly in Act 2 so a replay shows every clue.

**Chime** (a **Chimecho**, the wind-chime Pokémon) is **the square's party
post keeper**, the multiplayer lobby Chimecho every player has met since
the start of Act 1 (cast id `party`). Owner (2026-11-03): "That would be a
fantastic betrayal." Chime is already in the game saying the clue out loud
(`story.chatter.chimecho-unlisted.2`): *"I keep one slip of paper, and I
know where everybody is."* Every team that goes underground hands Chime its
roll-call slip. That is how the buyer always knows whose keepsakes are
unguarded.

In Act 2 Chime steps out from behind the post for the first time: it asks
to come along on two expeditions (Northern Range and Sky Tower) as a guest
ally, "just to see what's down there, for once", and fights well. It
befriends the Partner, and is the first to offer to *fix* the silent bell.
The Partner says no, then thinks about it.

- **What Chime really is.** In Act 3 the town learns that Chime is the
  buyer's agent. Chime has been collecting "things people would miss" for
  Pecharunt, and the Partner's bell is the prize. Chime takes it, and on
  the road to the buyer **Team Rascal steal it from Chime** (they have been
  stealing ahead of Chime all along, below). The bell spends the rest of
  Act 3 in their stash with a label in Nib's handwriting, and Sableye hands
  it back when the team finds the hideout. So the Partner holds the bell
  for the finale (doc 13 §9), and Calyrex's offer stands (§1.3).
- **Why it is not a cardboard villain.** Pecharunt's canon power fits
  exactly: its mochi make whoever eats them obey (the Loyal Three in
  Kitakami). Chime ate one years ago, when it was lonely and a voice
  offered company. Chime is bound, the thesis made literal, and Chime knows
  it, a little, which is why it was so kind. Freed in Act 4 at Pecharunt's
  unbinding, with the Loyal Three; its last scene is returning a different
  bell, its own, to the Partner.
- **The clues in Act 2** (all deliberate, all deniable): Chime always knows
  which keepsake Team Rascal went for before anyone tells it; Chime is the
  one who suggests the café should keep Latias's Soul Dew "somewhere
  everyone can see it"; Chime does not ring when it is happy, only when it
  is nervous; Noctowl, who only talks at night, says Chime's chime "sounds
  like the old bell in the tower before it burned." Jirachi, half asleep,
  pulls a face at Chime and cannot say why (§2.6).
- **Mechanics.** Chime as a guest ally uses the existing guest-ally path
  (doc 05). The Act 3 fight against Chime is a non-legendary boss (§1.2).
- **The two guest runs each end on one line from the team to Chime**,
  which Act 3 quotes back (doc 70 §14 item 16). Northern Range, the
  Partner: "You're the best roll-caller in the world, you know that?"
  (built: it closes Latios's scene when Chime came along). Sky Tower, the
  hero: "You don't have to fix everything, Chime." (built: it closes
  Rayquaza's scene when Chime came along, in Movement 3.)
- **Multiplayer must keep working after the turn.** When Chime leaves in
  Act 3, the party post is never unattended: Zangoose takes the roll-call
  slips ("I'll give them all back. Every one. I promise.") until Chime
  returns, freed, in Act 4 and asks for its post back. Only the keeper's
  sprite and lines change by story beat; Play Together behaves the same.
  A player in a party with someone at a different point in the story sees
  their *own* keeper (the post is per-client).

**Team Rascal, the turn.** Sableye, Zangoose and Nib steal keepsakes in Act
2 and look like the thugs they act like. In Act 3 the team finds their
hideout: every stolen thing is there, labeled with its owner's name in
Nib's handwriting, never delivered. Sableye worked out what the buyer does
to the things it buys (they go Silent, forever) after the first job, and
the gang has been stealing *ahead* of Chime ever since, so the buyer gets
nothing. They are still rude about it. Sableye: "We're thieves. We're not
monsters. There's a difference, and it's a really important one to us."

Species fit (owner's condition): **Sableye** lives in caves and eats gems,
so a leader who loves shiny things is canon; **Zangoose** is fierce and
loyal to a fault; **Shuppet** feeds on feelings like envy and grudges and
evolves into Banette, the doll that was thrown away, so a forgotten toy
who wants its name back is canon. **Chimecho** is a wind-chime whose
cries carry, so a bell-tuner whose sound gives it away is canon.

### §1.2 Bosses and story that are not legendaries

Legendaries are the world's old powers. The story's people are smaller,
and they should fight and change the plot too.

| Act | Boss or set piece | Kind |
|---|---|---|
| 2 | **Team Rascal** at the end of the heist chase (Movement 2): Sableye, Zangoose and Nib, a three-boss fight with comedy (Zangoose apologizes after every hit), on a short new chase floor through the town's back lanes | thugs |
| 2 | **The Kecleon standoff**: not a fight, a board quest with a choice | townsfolk |
| 3 | **Chime**, the reveal fight, under the waystation bell | the betrayer |
| 3 | **Mochi-bound townsfolk**: two or three familiar faces (Corsola, a Wingull twin) turned by Pecharunt's mochi, met as mini-bosses in Act 3 dungeons and freed by beating them | townsfolk |
| 4 | **The Loyal Three** (Okidogi, Munkidori, Fezandipiti): not legendaries in canon, the chained friends | bound |

**Townsfolk woven in, act by act.** Every act gives three or four existing
townsfolk a change that lasts: Act 2 Kecleon brothers, Whiscash and the
lantern festival, Persian's water rights, Chansey at the café with Latias;
Act 3 the mochi-bound and their recoveries, the town guarding Team Rascal's
stash; Act 4 the town walking down to the well. Their chatter (doc 61's
chatter layer) carries what they have been through.

### §1.3 Continuity with the earlier story docs (audit, 2026-11-03)

Condensing ten acts into four dropped some beats the earlier docs had set
up. A check against docs 13, 14, 15, 20, 60 and 61 (owner question on
ticket #3354) found them; this is where each one now lands.

**Restored** (placed in the outlines below and the §2.9 table):
- The Loyal Three's re-binding and `loyal-mercy` (doc 13 Act 8).
- Grief vignette #4, "Then I'll remember for you that you're sad about
  it" (doc 13 §6), after Giratina in Act 3.
- Yveltal's "Forgetting is…" and `yveltal-question` (doc 13 Act 6). Yveltal
  is not in Act 3's cast, so **Giratina speaks it** and the ripple keeps
  its id.
- The Lamp oath's return (doc 15 A1-4) at Festival #2.
- `nib-nickname` (doc 13 §8) in Act 3, read in Act 4's epilogue.
- Readers for the Act 1 ripples that had none: `bell-response` (A2-5d),
  `mt-blaze-quarrel` (Articuno's revisit), `bidoof-savings` (Festival #2),
  and `darkrai-verdict` (Act 4's descent).
- Calyrex's bell offer, "Hold it for me. Then I have a reason to come
  back." (doc 13 §9): it stands, because the bell comes back to the Partner
  through Team Rascal's stash (§1.1).
- Uxie reads `spine.act1.mewtwo` (doc 15) at the Toll: Uxie knows what the
  team did with Mewtwo's memory.
- The Refrain is named before Kyurem loses it: Alakazam names it in Act 3's
  opening scene (doc 70 A3-0b), since Act 2's approved Rayquaza and Uxie
  lines do not.

**Changed on purpose** (these supersede the older docs):
- **Witnessed key scenes** (§3.8) replace doc 14 decision 2 ("a skipped
  scene still counts") and doc 20's rule that P2P guests never advance the
  story.
- **Reconciliations** (the Kecleon brothers, Kyogre and Groudon, Charizard
  and Alakazam) are deliberate exceptions to doc 20's "grudges are never
  resolved": a grudge resolved by *parting* still fits the thesis.
- **Terapagos's crown** (doc 13) is replaced by Alakazam's map as the way
  into the Silent Chasm.
- **Ho-Oh's cracked bell** is not "a second bell". If the team took it
  (`faraway-ember`), it hangs at the Old Well in the epilogue; only the
  Partner's bell rings at the farewell.
- **Team Alakazam's ending**: Charizard leaves in Act 3 and is seen at a
  distance at the return. Alakazam, Silenced at the end of Act 3, wakes at
  Pecharunt's unbinding with everyone else. Doc 13's mid-credits beat
  (the three of them walking together) becomes Tyranitar and Alakazam on
  the hill, with an empty third seat they leave empty.
- **Chime** is the party-post Chimecho (doc 60's row is updated to match).
  The chatter line `bidoof-business-partner.1` that gave Bidoof's line to
  Chimecho is a bug and is fixed in the chatter data.

**Owner calls** (answered 2026-11-03, §8):
- **The Partner's town.** Doc 13 §9 restores it at the unbinding. Refusing
  Dialga meant the Partner will not undo time. Recommended: the town
  returns, because the unbinding frees the *places* Pecharunt took, but
  the years do not: the people there are old, or gone, and the Partner
  meets the ones who remember it (Urashima Tarō, §7). **Owner: approved.** Doc 13 §2's Chimecho
  tower in that town is where Chime came from.
- **Budget.** Option B planned about ten S scenes for the campaign; Act 2
  alone has eight, and there are 44 dungeons (31 required) against "30 to
  40". Act 2 is approved as written; Acts 3 and 4 will be cut to fit once
  Act 2's real build cost is known. **Owner: trim if needed, decided after
  Act 2 testing.**

### Act 3 and Act 4: outline (played out in docs 70 and 71)

The full playouts, scene by scene with dialogue, ripples, sound, build
lists, multiplayer notes, core and trimmable scenes and the owner's
questions, are **[doc 70](70-act-3-playout.md) (Act 3)** and **[doc
71](71-act-4-playout.md) (Act 4)**, both drafts awaiting owner approval.
This outline is kept only so §1 reads on its own; where they differ, the
playouts win.

**Act 3, "Not Chosen. Called."** (doc 70). Eight movements. Required:
Temporal Tower, Spacial Rift, World Abyss, The Nightmare, Dark Crater,
Hidden Land (the Riven Hours), then Wyvern Hill or Far Amp Plains (the
player picks) and Vast Ice Mountain (the Northern Reach). Optional: Miracle
Sea, Concealed Ruins (the Regi archive payoff), Sky Peak Summit.

- **Loose Hours** (A3-0b): the day cycle stutters; Alakazam names the
  Refrain, a Keeper's own remembered song.
- **Time and space** (A3-1b, A3-1c): Dialga and Palkia each hold half of
  the Partner's town's last hour, the time and the room.
- **The offer and the refusal** (A3-2a, S): Dialga opens a door onto the
  Partner's town at 6:14, the evening song playing. The Partner refuses;
  the player picks the Partner's words (`refusal`, reading `well-reply`).
  **The Long Walk** (A3-2b) plays at the next dusk.
- **The betrayal** (§1.1; A3-3a to A3-3d): the empty post, Zangoose
  keeping it; Team Rascal's labeled stash and the bell returned by
  Sableye; the Soul Dew; Chime fought under the waystation bell
  (`chime-verdict`).
- **Nib's name** (A3-4a, E): lost in a graypatch guarding the stash
  (`nib-nickname`).
- **Giratina** (A3-4d, S): the graveyard of Silenced things, the door from
  home with the height chart; Giratina speaks Yveltal's line
  (`yveltal-question`). **The grief talk** follows (A3-4e).
- **Mochi-bound townsfolk** (Corsola, a Wingull twin, Pachirisu) as
  mini-bosses (doc 70 §8.1).
- **Cresselia and Darkrai** (A3-5a, A3-5b; `darkrai-verdict`); Jirachi only
  as a trimmable dream (A3-5c).
- **Arceus** (A3-6a, S): the sky of wells, Vow 2.
- **The Road North** (A3-7a to A3-7e): the quarrel at the Observatory
  (`north-dragon`), one dragon, **Charizard goes** (A3-7c), Kyurem the
  leftover of the split who lost its Refrain (A3-7d, H), and **the Map** (S,
  act end): Alakazam hands over the map and is Silenced mid-sentence; the
  act card plays over Tyranitar walking home alone.

**Act 4, "The Silent Chasm."** (doc 71). Eight movements. Required: Apple
Woods (Calyrex), Rock Path, Side Path, Forest Path (the Loyal Three),
Uproar Forest (Ogerpon), Silent Chasm (Pecharunt). Optional: Tiny Meadow
(Enamorus), Crystal Cave Depths (Terapagos, the Stellar Lamp). Every
required dungeon is a capped story descent (doc 71 §1; §3.9).

- **Two Seats** (A4-0a): Tyranitar with Alakazam's empty seat.
- **Calyrex** (A4-1b, S): the crossing, unabridged; the hero's loss,
  someone who used to do a little dance when they ate something delicious,
  never named, never shown (reads Vow 2 and `yveltal-question`;
  `crossing-reply`). "Hold it for me" (A4-1c).
- **The Loyal Three** (A4-2b to A4-2d, S ×3): chains snap for three lines,
  then re-bind (`loyal-mercy`, the one mechanical ripple).
- **Ogerpon** (A4-3a, S): befriended, not bound.
- **Lantern Festival #2** (A4-4a): the Partner's lantern full;
  `blank-lantern`, `bidoof-savings`; the Lamp oath in unison. The descent
  opens the next game day (A4-4b).
- **Pecharunt** (A4-5c, S): Vow 1 verbatim, `confession-reply` and
  `refusal` quoted back, the unbinding ("Keep it."). The Loyal Three,
  Chime and Alakazam are freed; the Partner's town returns without its
  lost years.
- **The farewell** (A4-5d, S): the bell into the hero's paws, Vow 3, the
  bell rings. Credits, then the hill: Tyranitar and Alakazam with an empty
  third seat (A4-6b).
- **The return** (A4-6c, S): voices at the well, the bell before the
  sprite, Charizard's tail flame far off.
- **Epilogue** (A4-7a to A4-7e): Nib's name, Chime's bell and post
  (`chime-post`), Evensong in the Partner's town (someone small, now old;
  Chime sings from its tower), the well.

**What changed from the earlier outline** (2026-11-03, with docs 70 and
71):
- **Regions** (§1 table): Act 3 also visits the Northern Reach; Act 4 also
  visits the Hollow Crown. A new `the-map-road` thread, opened by
  `act3.map`, reaches Act 4's eight dungeons for a player whose rank has
  not opened those regions.
- **The refusal's words** are the Partner's, chosen by the player (doc 70
  §17 Q1 asks the owner to confirm).
- **The Refrain** is named in Act 3 (A3-0b), not in Act 2.
- **Kyurem** is the leftover of the first dragon's split as well as the
  hollow Keeper; it and the Alakazam loss share Vast Ice Mountain.
- **Charizard**: the letter is its last words, the return its last sight.
- **The Long Walk** plays at the next dusk; the Riven Hours do not close by
  day (§3.7).
- **Alakazam** wakes at the unbinding with the others; the Partner's town
  returns old (Urashima Tarō), and someone small is alive and old (doc 71
  §17 Q1).
- **Chime's guest-run lines** in Act 2 are still unwritten; doc 70 §14
  proposes two.

---

## §2 Act 2, "The Toll": the playout

### §2.0 Shape

Five movements. Each opens with a town scene that pushes the player out,
and the movements overlap: the player can be in Movement 3 and 4 at once.
The act ends when the lake trio's three scenes have played and the night
scene at the well has played.

| # | Movement | Required dungeons | Optional, read by the story |
|---|---|---|---|
| 0 | The Morning After | (town) | |
| 1 | Wings of Every Color | **Mt. Faraway** (Ho-Oh) | Purity Forest (Celebi) |
| 2 | The Sibling Who Stayed Home | **Pitfall Valley** (Latias), **Northern Range** (Latios) | Aegis Caves ×3 (the Regi archive, existing quests) |
| 3 | Shore | **Stormy Sea** (Kyogre), **Magma Cavern** (Groudon), **Sky Tower** (Rayquaza) | |
| 4 | Jirachi's Week (runs beside 1–3, §2.6) | **Wish Cave** (Jirachi, day 7) | |
| 5 | The Toll | **Foggy Forest** (Uxie), **Quicksand Cave** (Mesprit), **Crystal Crossing** (Azelf) | |
| | | **10** | **5** (Celebi, three Aegis, Meteor Cave's Deoxys stays a template for a later campaign) |

Gates: Act 2 starts on `act1.complete`. Movements 1 and 2 open together.
Movement 3 opens when Movement 1 or 2 finishes. **Jirachi wakes in
Movement 0** and its week runs beside Movements 1–3, one short scene on
each game day or sooner after each full dungeon clear, the festival
excepted (§2.6), so the week moves with play instead of blocking it. Wish Cave (day 7) also needs Sky Tower done. Movement 5 opens when
Movements 2, 3 and 4 are done. A player who skipped Purity Forest or the
Aegis Caves hears less, never nothing.

**Key scenes.** Every scene marked (S), plus A2-0b, A2-2c, A2-3d, the
seven Jirachi days and A2-5d, is a **key scene**: the act cannot complete
until the player has witnessed each one, in any order, solo or as a guest
(§3.8). Everything else is flavor that the story reads if it happened.

**Floors.** The registry's floor counts for these dungeons run 9 to 24. The
owner capped story dungeons at 40 floors; Act 2 sits inside that already.

### §2.1 New cast

Each new place gets a small cast that wants something (doc 20's rule:
wants something small, dislikes somebody, opinions before omens).

**The Sealed Coast: Saltlight**, a fishing hamlet under a lighthouse that
has not lit in years. Map: the `shallow-beach` friend-area painting for the
shore, an EoS seaside ground for the lane (art check §3).
- **Lanturn**, the lighthouse keeper. The Lampkeepers' oldest outpost: the
  lighthouse was the guild's first lamp, and Lanturn and Ampharos kept it
  together, once, as mates. They separated years ago (the second mirror,
  §1). It will not light. Lanturn re-lights it every evening anyway and it
  goes out by the second bell. Wants: one full night of light. Dislikes:
  Ampharos, "who writes letters instead of visiting." Keeps every letter.
- **Corsola**, sells shells and sells them badly. Knows every tide.
- **Wingull twins**, deliver nothing and gossip everything.

**The Spine of the Sky: Skyreach Steps**, a pilgrims' stair up the
mountain to Sky Tower, with a waystation halfway. Map: `stratos-lookout` and
`mt-faraway` paintings.
- **Bronzong**, keeper of the waystation bell, which still rings. Speaks
  rarely, kindly, in short lines. The Partner cannot stop looking at it.
- **Swablu**, a pilgrim who has been "almost at the top" for a year.
- **Noctowl**, the night watch, who only talks after dark (a scene that
  needs the evening cycle).
- **Chime**, the square's own party-post Chimecho (§1.1), visits the
  waystation to "hear a bell that still rings", helps Bronzong tune it,
  and joins two expeditions as a guest ally. The betrayer. Every Chime
  scene in Act 2 carries one quiet clue.

**Team Rascal** (doc 13 §4 arc, cast fixed here): **Sableye** (leader,
smug, likes shiny things), **Zangoose** (muscle, earnest, apologizes
mid-heist), **Nib**, a **Shuppet**. Shuppet, in the games, is a doll that
was thrown away. Nib is a forgotten toy, which is why Nib's lost name in
Act 3 will hurt. They steal mementos for a buyer who pays for "things
people would miss." The buyer is Pecharunt's; nobody has seen it.

**Recast in town (doc 61 §2.3):** the daily visitor's Alakazam, Charizard
and Tyranitar become Team Alakazam off duty, and the Act 2 team scenes are
the same three.

### §2.2 Movement 0: The Morning After

**A2-0a, "The sea sound"** (E, the Landing, dawn, first visit after Lugia).
Fade from black over waves. For the first time the Landing has the sound
of the sea (new ambience, §3.3). Whiscash claims credit. Manaphy claims
credit. The Partner, quietly, to the hero: "I've never heard it from here.
It was always just… flat."

**A2-0b, "Team Alakazam, again"** (E, the square, the same day). They walk
in by the gate, not in a flash. Alakazam has come to see the hero.

> **Alakazam:** The sea answered. That has not happened in eleven years.
> **Charizard:** We felt it from two regions away. Boss made us fly through the night.
> **Tyranitar:** I don't fly.
> **Charizard:** He made ME fly through the night. With HIM on my back.
> **Alakazam:** _(turning a spoon over, not looking up)_ Hm. I keep a map of where the quiet spreads. I have kept it for eleven years.
> **Alakazam:** Last night, for the first time, a piece of it went the other way. …I had to redraw a coastline. I do not enjoy redrawing coastlines.
> **Charizard:** He's thrilled. This is him thrilled.
> **Alakazam:** There are wings over Mt. Faraway that no one has seen in a lifetime. And the weather on the Spine of the Sky has not agreed with itself for a month.
> **Alakazam:** I would go myself. But someone has to watch the sea, and Charizard gets seasick.
> **Charizard:** ONE time!
> **Alakazam:** Go and see. Report back. Use full sentences.

As built since R46 (§2.7b), Alakazam says the first line to the hero's team
and tells them why Team Alakazam came; the lines above are the first draft.

The Dungeon Gate's Sealed Coast and Spine of the Sky nodes light their
story beacons (doc 13 §4: the lamp icon). The Charter gains a new row: **The
Old Well: Forgotten** ("Nobody draws water there. Nobody remembers why.").
The Partner does not look at it.

**A2-0c, "A star that yawned"** (E, the square, that night; key scene,
day 1 of Jirachi's Week, §2.6). Fade to night. The team is walking home
when a star comes down, slowly, the wrong way for a shooting star, and
lands on the crossroads stone. It is small, and asleep, and snoring.

> **Jirachi:** _Fwaaaah…_ mm. Five more centuries.
> **Jirachi:** …Oh. Hi. Is this the sea place? Something sang. It woke me up. Rude.
> **Jirachi:** _(one eye open, looking at the Partner a beat too long)_ …Hm. You smell like a wish.
> **Partner:** I… had cake earlier?
> **Jirachi:** _Hehh._ Not that kind. _(yawning)_ I get seven days. I'm staying here. You have a nice stone.

It goes back to sleep on the stone. The Dungeon Gate shows the Week
banner from the next morning.

### §2.3 Movement 1: Wings of Every Color

**A2-1a, "Saltlight"** (E, region map, first visit). Lanturn relights the
lighthouse at dusk (the evening cycle; the scene waits for evening or fades
there). It goes out. "Second bell. Every night." The beasts' message is
the hook: Lanturn has seen "a rainbow over Faraway, three nights running."

**A2-1b, Mt. Faraway: Ho-Oh** (S). The summit is the ruin of a bell tower,
burned long ago. Ho-Oh is there, setting the ashes alight again, and again,
so the tower is never quite gone.

Staging: fade from black on crackling fire (ElevenLabs: embers, a wind
that keeps dropping). Ho-Oh faces away, like Lugia did. The Partner:
"It's burning something that's already burned."

> **Ho-Oh:** _Kshaaa…_ Stay back. Mind your feet. That is the east wall you are standing on.
> **Hero:** …There's no wall.
> **Ho-Oh:** There was. Nine tiers. Bells on every one. The monks rang the evening bell so late, the whole valley ate supper cold.
> **Ho-Oh:** _(to the fire, quieter)_ …Where was I. The east wall. Yes.
> **Ho-Oh:** As long as it burns, it is still here. Ash is only a tower that has not finished leaving.

*If the player has met the beasts* (read from `raikou-wait`, `entei-fire`,
Suicune's promise), the Partner delivers the message they carried:

> **Partner:** We met three of yours. They said to tell you… they kept their places. All three. They never stopped.
> **Ho-Oh:** …
> **Ho-Oh:** I told them to wait. And then I could not leave this fire to go back for them.

*If `raikou-wait` is `go`*, Raikou arrives here, mid-scene, at a dead
run: "You said go and find them. So I went." The first Keeper to
interrupt another Keeper's scene.

Ho-Oh fights the way Lugia did, out of fear. Afterward it lets the fire
go out. In the ash is a bell, cracked, silent: the tower's.

> **Ho-Oh:** Your friend carries a bell from a tower too.
> **Partner:** It's… it's just a bell.
> **Ho-Oh:** Ash can be carried. A tower can't. It is not the worst thing to carry.

That is the first time anyone outside the team notices the bell. The
Partner is quiet the whole walk down.

**Lugia's cameo** closes the scene: silver wings over the sea below,
answering Ho-Oh. Two Keepers who have not spoken in a lifetime, and
neither says anything; the camera just holds on both of them in the sky.
(Title-screen staging style.)

**Ripple:** `faraway-ember`. Ho-Oh offers the cracked bell to the team.
Take it (the Partner hangs it beside their own) or leave it in the ash
(Ho-Oh: "Then I will keep it. Ash is mine to carry."). Read in Act 4.

**A2-1c, Purity Forest: Celebi** (H, optional). A time-visitor, bright,
too bright, avoiding something. One line that pays off at the end of the
game, said to the Partner, not the hero:

> **Celebi:** I've been to your festival. The next one. Your lantern is full.
> **Partner:** I don't have a lantern.
> **Celebi:** You will.

### §2.4 Movement 2: The Sibling Who Stayed Home

**A2-2a, the café, "A legendary customer"** (E, town, morning). Latias
is having tea at the café's front table, in plain sight, and the café's
keeper (Spinda, §8) cannot get over a legendary for a customer. She asks
the team about her brother: the top of the Northern Range went gray and
silent, he flew up to see why, told her to stay home where it is safe, and
has not come back. She is going anyway, and asks them to meet her at
Pitfall Valley first. (Owner, 2026-11-06: she is SEEN here, by her sprite;
the first draft's invisible voice and self-emptying cup only confused.)

**A2-2b, Pitfall Valley: Latias** (H). Latias is not a boss who wants to
fight; she wants a team to take her to her brother, and she has been
waiting for one strong enough. She is on the ledge in plain sight when the
team walks in, as she said at the café (the `calm` arrival, not the old
invisible shimmer; owner, 2026-11-06). The fight is the test she sets: she
will not take anyone up to the gray, silent summit unless they are strong
enough to come back down.

**The choice that defines the movement** (`latias-home`, ripple):

> **Latias:** He told me to stay home. He said it was because he loves me.
> **Latias:** Should I stay?

- **"Stay. He's right to want you safe."**: Latias stays. In Northern Range
  the team finds Latios alone and the rescue costs more (a harder fight,
  and Latios: "Good. She's home."). Latias, in town, keeps a cup
  poured for him at the café until he comes back.
- **"Come with us."**: Latias comes. In Northern Range she reaches Latios
  first, and the scene is hers: "You don't get to keep me safe by keeping
  me away from you." Easier fight, and the siblings leave together.

Neither is wrong; the second is the thesis. Both are recorded in the
Team Log with the line the player said.

**A2-2c, Team Rascal's heist** (E, town, the night after Pitfall Valley).
Fade from black on rain on roof tiles (§3.3). Sableye, Zangoose and Nib
steal Latias's keepsake (the Soul Dew she holds for her brother) from the
café. Comedy: Zangoose apologizes to the furniture. Nib watches the hero
the whole time. The wire to the end: "The buyer said it'd be a good one.
Something people would miss." Chime, at its post as always, is first on
the scene and points the way (a clue, §1.1).

**The chase** (H, non-legendary bosses, §1.2): a short new chase floor
through the town's back lanes at night (3 floors, rain), ending in a
three-boss fight against Sableye, Zangoose and Nib. Zangoose apologizes
after every hit it lands. Sableye fights dirty and brags about it. Nib
never attacks the Partner. Beaten, they escape anyway (Sableye's smoke
trick), with the keepsake.

**Ripple** `rascal-report` (doc 13 §8): report them to the guild, or let
them run. Either way, Act 2 ends with the keepsake still missing; in Act 3
it turns out to be safe in their stash (§1.1).

**A2-2d, Northern Range: Latios** (H). A graypatch on the summit (the real
wash, §3.2). Latios is inside it, holding it back with his own memory,
going gray at the edges.

> **Latios:** Don't come in. If I stop thinking about this mountain, it's gone.
> **Hero:** And if you don't stop, you're gone.

The fight breaks the hold. The gray lifts off the summit (heal beat).
Variant by `latias-home`.


### §2.4a As built: the lines Movements 0 to 2 speak (2026-11-03)

The doc sketched most of these scenes; the builder wrote the rest in the
voice sheets' register (§2.10). These are the shipped `en.json` lines,
by key, for review; the doc's own lines above are used verbatim where it
has them (A2-0b whole, Ho-Oh's tour, Celebi's lantern, Latias's question,
Latios's two lines, the heist's wire, Chime's thank-you from doc 70 §14
item 16).

**A2-0a, the sea sound**

- `act2.sea.open.1`: Dawn on the Landing. Waves come in, and go out, and come in again. You can hear them.
- `act2.sea.whiscash.1`: Hear that? Hear that! That's my pond doing that.
- `act2.sea.whiscash.2`: Forty years I've sat on this pier, and the sea finally takes the hint.
- `act2.sea.manaphy.1`: Nuh-uh! The water talked to ME first! It said hi!
- `act2.sea.whiscash.3`: The water does not say hi.
- `act2.sea.manaphy.2`: It said hi to me.
- `act2.sea.partner.1`: (quietly) I've never heard it from here. It was always just… flat.
- `act2.sea.partner.2`: …It's loud. I like it loud.

**A2-1a, Saltlight (told over the `saltlight-dusk` painting)**

- `act2.saltlight.open.1`: Up the coast from the Landing, where the cliffs bend, there is a lighthouse called Saltlight.
- `act2.saltlight.open.2`: From the end of the pier, at dusk, you can just see it.
- `act2.saltlight.lanturn.1`: There. Lit. Lit for the evening, same as every evening.
- `act2.saltlight.wingull.1`: Lit! Lit! The boats can see it!
- `act2.saltlight.corsola.1`: Don't get excited. You know what happens.
- `act2.saltlight.out.1`: The light holds for a while. Then it gutters, and the cliff is dark again.
- `act2.saltlight.lanturn.2`: Second bell. Every night. I light it, and by the second bell it's out.
- `act2.saltlight.hero.1`: Every night?
- `act2.saltlight.lanturn.3`: Every night for a year. I keep lighting it. Somebody has to.
- `act2.saltlight.lanturn.4`: Your friends from the fields came by. The three who wait. They asked me to watch the north for them, so I watch. A rainbow over Faraway, three nights running.
- `act2.saltlight.corsola.2`: Rainbows don't come out at night.
- `act2.saltlight.partner.1`: This one does. We're going to Mt. Faraway.

**A2-1b, Ho-Oh (beyond the doc's lines)**

- `keeper.ho-oh.first.intro.1`: It's burning something that's already burned.
- `keeper.ho-oh.first.intro.2`: Kshaaa… Stay back. Mind your feet. That is the east wall you are standing on.
- `keeper.ho-oh.first.intro.3`: …There's no wall.
- `keeper.ho-oh.first.intro.4`: There was. Nine tiers. Bells on every one. The monks rang the evening bell so late, the whole valley ate supper cold.
- `keeper.ho-oh.first.intro.5`: (to the fire, quieter) …Where was I. The east wall. Yes.
- `keeper.ho-oh.first.intro.6`: As long as it burns, it is still here. Ash is only a tower that has not finished leaving.
- `keeper.ho-oh.first.beasts.1`: We met three of yours. They said to tell you… they kept their places. All three. They never stopped.
- `keeper.ho-oh.first.beasts.2`: …
- `keeper.ho-oh.first.beasts.3`: I told them to wait. And then I could not leave this fire to go back for them.
- `keeper.ho-oh.first.entei-let`: Entei let a fire go out, once. I felt it from here. I did not know it could.
- `keeper.ho-oh.first.raikou.1`: You said go and find them. So I went.
- `keeper.ho-oh.first.raikou.2`: …Raikou. You left the field.
- `keeper.ho-oh.first.raikou.3`: I ran the whole way. I didn't stop once. You'd have been proud.
- `keeper.ho-oh.first.raikou.4`: The field's still kept. The others are minding it. I just wanted you to see me. That's all. I'm going back now. Fast.
- `keeper.ho-oh.first.challenge.1`: Do not come closer to the fire. If it goes out, the tower goes with it. I will not let you!
- `keeper.ho-oh.first.challenge.2`: It's not angry. It's scared.
- `keeper.ho-oh.first.outro.1`: Ho-Oh folds its wings. For the first time in a long time, it lets the fire go out.
- `keeper.ho-oh.first.outro.2`: …There. It is only ash now. It was only ash for a long while.
- `keeper.ho-oh.first.outro.3`: In the ash is a bell. Cracked. Silent. The tower's.
- `keeper.ho-oh.first.outro.4`: Your friend carries a bell from a tower too.
- `keeper.ho-oh.first.outro.5`: It's… it's just a bell.
- `keeper.ho-oh.first.outro.6`: Ash can be carried. A tower can't. It is not the worst thing to carry.
- `keeper.ho-oh.first.ember.ask`: Take it, if you like. Or leave it here with me.
- `keeper.ho-oh.first.ember.ask-opt.take`: We'll carry it.
- `keeper.ho-oh.first.ember.ask-opt.leave`: It belongs here.
- `keeper.ho-oh.first.ember.take.1`: (hanging it beside their own) …They look alright together. Don't they?
- `keeper.ho-oh.first.ember.take.2`: They do. Ring it when you are somewhere that deserves it.
- `keeper.ho-oh.first.ember.leave.1`: Then I will keep it. Ash is mine to carry.
- `keeper.ho-oh.first.reward`: Ho-Oh shakes a few warm coins out of the ash… (1,000 Poké)
- `keeper.ho-oh.first.after.1`: Far below, over the sea, silver wings answer. Lugia. Two Keepers who have not spoken in a lifetime, and neither says anything.
- `keeper.ho-oh.first.after.2`: {{partner}} is quiet the whole walk down.
- `keeper.ho-oh.revisit.intro.1`: You again. Mind the east wall. …There is no east wall. I know. I still say it.
- `keeper.ho-oh.revisit.take.1`: You still carry the tower's bell. Good.
- `keeper.ho-oh.revisit.challenge.1`: Come, then. I will not hold back for a friend.
- `keeper.ho-oh.revisit.outro.1`: The ash is quiet today. So am I. It is better than it sounds.

**A2-1c, Celebi**

- `keeper.celebi.first.intro.1`: Oh! Oh, it's you! It's you early! Hi!
- `keeper.celebi.first.intro.2`: Have we… met?
- `keeper.celebi.first.intro.3`: Not yet. Lots of times. It depends which way you're facing.
- `keeper.celebi.first.intro.4`: Don't look behind me. There's nothing behind me. I'm just very bright today, that's all.
- `keeper.celebi.first.intro.5`: You're avoiding something.
- `keeper.celebi.first.intro.6`: I'm avoiding EVERYTHING. It's a lovely forest for it. Want to play?
- `keeper.celebi.first.challenge.1`: Tag! You're it! You've always been it!
- `keeper.celebi.first.outro.1`: Hee! Okay, okay. You win. You win this time and also later.
- `keeper.celebi.first.outro.2`: I've been to your festival. The next one. Your lantern is full.
- `keeper.celebi.first.outro.3`: I don't have a lantern.
- `keeper.celebi.first.outro.4`: You will.
- `keeper.celebi.first.outro.5`: Bye! Bye for now! Bye for before!
- `keeper.celebi.first.reward`: Celebi leaves a handful of coins that look slightly newer than they should… (1,000 Poké)
- `keeper.celebi.first.after.1`: …A full lantern. What's that supposed to mean?
- `keeper.celebi.revisit.intro.1`: You came back! Or forward. Hi again!
- `keeper.celebi.revisit.challenge.1`: Tag again! Still it!
- `keeper.celebi.revisit.outro.1`: See you at the festival. I already did!

**A2-2a, the café** (rewritten 2026-11-06 as the plain-speech pilot, then
again the same day on the owner's notes: Latias visible at the table from
the start, no invisibility gag, "my brother" with no names spelled out, the
gray summit described rather than named, the stakes and next step said
plainly, and a little warmth from Spinda; approved by the owner the same
day, #1321, and A2-2b below rewritten to match)

- `act2.cafe.open.1`: Morning at Spinda's Café. There's a customer at the outside table, and Spinda can't stop staring at her.
- `act2.cafe.spinda.1`: Psst! Over here! Do you see who that is? A legendary Pokémon, at MY café!
- `act2.cafe.spinda.2`: She's on her fourth cup. I keep topping it up so she'll stay. Is that weird? Don't answer that.
- `act2.cafe.latias.1`: I can hear you, you know. It is really good tea, though.
- `act2.cafe.latias.2`: Wait, you two are explorers, aren't you? Can I ask you something? It's about my brother.
- `act2.cafe.partner.1`: Of course. What happened?
- `act2.cafe.latias.3`: A few days ago, the top of the Northern Range went gray. Like all the color drained out of it. Then it went silent. No wind, no birds, nothing.
- `act2.cafe.latias.4`: My brother flew up there to see what was wrong. He told me to stay home where it's safe. He hasn't come back.
- `act2.cafe.hero.1`: We've seen places go gray like that.
- `act2.cafe.latias.5`: Then you know it's bad. I'm going up there, whatever he said. Will you come with me?
- `act2.cafe.latias.6`: Meet me at Pitfall Valley. I want to see how strong you are before we go anywhere near that mountain.
- `act2.cafe.spinda.3`: She said my tea was really good. I'm putting that on the sign.
- `act2.cafe.partner.2`: Her brother's in trouble up there. Let's go to Pitfall Valley.

Staging: Latias sits beside the café's front stump table (the `stump_table`
point nearest the door), turns to the door with a ♪ after her first line,
and flies off over the trees behind the café before Spinda's last line.
With no sprite the lines play as dialogue alone.

**A2-2b, Latias** (rewritten 2026-11-06 to match the café, on the
owner's rules for it: Latias visible, plain speech, "my brother" with no
name, the summit described as gray and silent rather than named, spoken to
the hero and partner, short, and the test and her question kept; awaiting
the owner's review)

- `keeper.latias.first.intro.1`: Pitfall Valley. The wind whistles up out of the drop. Latias is waiting on the ledge, right where she said she'd be.
- `keeper.latias.first.intro.2`: You came! You actually came! I've been watching the path since I left the café.
- `keeper.latias.first.intro.3`: Of course we came. You said your brother needs help.
- `keeper.latias.first.intro.4`: He does. He's still up on that gray, silent mountaintop. Whatever is up there was strong enough to keep him.
- `keeper.latias.first.intro.5`: So we go and get him.
- `keeper.latias.first.intro.6`: Not unless you're strong enough to come back down. I won't take anyone up there who can't.
- `keeper.latias.first.challenge.1`: So. A test. Don't hold back. He wouldn't.
- `keeper.latias.first.challenge.2`: Okay. A test we can do.
- `keeper.latias.first.outro.1`: …You're strong. You'd make it back down. I can tell.
- `keeper.latias.first.outro.2`: He told me to stay home. He said it was because he loves me.
- `keeper.latias.first.ask`: Should I stay?
- `keeper.latias.first.ask-opt.stay`: Stay. He's right to want you safe.
- `keeper.latias.first.ask-opt.come`: Come with us.
- `keeper.latias.first.reply.stay.1`: …Okay. Okay. I'll stay.
- `keeper.latias.first.reply.stay.2`: I'll wait at Spinda's café and keep a cup of tea poured for him. Bring him back to drink it.
- `keeper.latias.first.reply.come.1`: Really? Yes. YES.
- `keeper.latias.first.reply.come.2`: He doesn't get to decide that on his own.
- `keeper.latias.first.reply.come.3`: I'll be right behind you, all the way to the top.
- `keeper.latias.first.reward`: Latias leaves you a little purse for the climb… (1,000 Poké)
- `keeper.latias.revisit.intro.1`: Hi! You came back! I was hoping you would.
- `keeper.latias.revisit.challenge.1`: Practice? I could use practice.
- `keeper.latias.revisit.outro.1`: Thanks. Say hi to my brother if you see him. He'll pretend he isn't pleased.

Staging: she is standing on the boss tile when the team walks in (`calm`,
`keeper-scenes.act2.ts`), as are her revisit and her off-story pair. The
off-story pair (`keeper.latias.wild.*`, a save that reaches Pitfall Valley
outside Act 2) lost the same invisible lines the same day: "Something
unseen is sitting on the ledge", "Can you see me?", "Can you hit what you
can't see?", the purse "dropped by somebody you can't see" and "Could you
tell I was here?". `keeper-scenes.latias.spec.ts` holds all of it.

**A2-2c, the heist and the chase offer**

- `act2.rascal.heist.open.1`: Night, the day after Pitfall Valley. Rain on the roof tiles. The café's lamp is still lit.
- `act2.rascal.heist.cross.1`: Quiet, quiet, quiet. Shiny things like it quiet.
- `act2.rascal.heist.cross.2`: Sorry. Sorry, bench. Sorry, barrel.
- `act2.rascal.heist.cross.3`: Sorry, sign. I didn't mean to look at you.
- `act2.rascal.heist.cross.4`: Stop apologizing to the FURNITURE.
- `act2.rascal.heist.seen.1`: The small one, a Shuppet, has not taken its eyes off you the whole way across.
- `act2.rascal.heist.seen.2`: …They're watching, boss.
- `act2.rascal.heist.seen.3`: Course they are. The buyer said it'd be a good one. Something people would miss.
- `act2.rascal.heist.seen.4`: That's Latias's Soul Dew! Give it back!
- `act2.rascal.heist.seen.5`: Kekeke! Team Rascal doesn't give things BACK. Lanes, lads!
- `act2.rascal.heist.chime.1`: They took the Soul Dew, didn't they? Latias's. From the café counter.
- `act2.rascal.heist.chime.2`: How did you know that?
- `act2.rascal.heist.chime.3`: I hear everything from the post. I told Spinda to keep it on the counter, where everyone could see it… They went out by the back lanes. Hurry.
- `act2.rascal.heist.chime.4`: …Thanks, Chime.
- `act2.rascal.heist.chase.ask`: After them?
- `act2.rascal.heist.chase.ask-opt.go`: Now, before the rain washes the tracks out.
- `act2.rascal.heist.chase.ask-opt.later`: Not tonight.
- `act2.rascal.heist.go.1`: Come on!
- `act2.rascal.heist.later.1`: …Tomorrow, then. First thing. They won't get far in this.

**A2-2c, the chase offer**

- `act2.rascal.offer.ask`: The back lanes. Team Rascal. Are we going after them?
- `act2.rascal.offer.ask-opt.go`: Let's go.
- `act2.rascal.offer.ask-opt.later`: Not yet.
- `act2.rascal.offer.go.1`: Right. Into the lanes.
- `act2.rascal.offer.later.1`: Okay. Soon, though. Latias needs that back.

**The back lanes: Team Rascal's fight**

- `act2.rascal.chase.intro.1`: Well, well, well. Followed us all the way down the drain. Determined little things.
- `act2.rascal.chase.intro.2`: I'm sorry about the drain. It smelled.
- `act2.rascal.chase.intro.3`: Don't apologize to THEM either!
- `act2.rascal.chase.intro.4`: Give back the Soul Dew.
- `act2.rascal.chase.intro.5`: Can't. It's spoken for. Sableye, Zangoose and Nib: Team Rascal. Remember it, you'll be telling everyone.
- `act2.rascal.chase.intro.6`: Nib floats behind the others, and does not look at {{partner}} at all.
- `act2.rascal.chase.intro.7`: …I'm Nib. I'm not anyone's.
- `act2.rascal.chase.intro.8`: We fight dirty. That's not a threat, it's a description.
- `act2.rascal.chase.intro.9`: Three on, uh, however many you are. Go!
- `act2.rascal.chase.challenge.1`: Shiny things for the sharp-eyed!
- `act2.rascal.chase.challenge.2`: Sorry in advance!
- `act2.rascal.chase.outro.1`: Ow. Ow ow ow. Okay. You're better than the buyer said.
- `act2.rascal.chase.outro.2`: Sorry. Sorry for all of it. Are you okay?
- `act2.rascal.chase.outro.3`: Kekeke… but we're still leaving. Smoke!
- `act2.rascal.chase.outro.4`: A puff of black smoke. When it clears, Sableye and Zangoose are gone, and so is the Soul Dew.
- `act2.rascal.chase.outro.5`: …It isn't going where you think.
- `act2.rascal.chase.outro.6`: They got away. With HER brother's keepsake. Ugh!
- `act2.rascal.chase.report.ask`: Do we tell the guild about them?
- `act2.rascal.chase.report.ask-opt.report`: Report them to the guild.
- `act2.rascal.chase.report.ask-opt.let`: Let them run.
- `act2.rascal.chase.report.reply.report.1`: Right. Their names go on the guild's board. Someone will catch them.
- `act2.rascal.chase.report.reply.let.1`: …That little one. "It isn't going where you think." What did that mean?
- `act2.rascal.chase.reward`: In the smoke, Team Rascal dropped a bag of coins. Probably not theirs… (500 Poké)

**Chime joins on Northern Range**

- `act2.chime.northern.join.1`: Wait for me! Wait! I asked the post to mind itself.
- `act2.chime.northern.join.2`: Chime? You're coming?
- `act2.chime.northern.join.3`: I keep every team's slip. I know where everybody goes. I've never once gone anywhere.
- `act2.chime.northern.join.4`: Just to see what's down there, for once. I'll be useful. I promise.
- `act2.chime.northern.join.5`: Of course you can come.

**A2-2d, Latios**

- `keeper.latios.first.intro.1`: The summit of the Northern Range is gray. Not snow gray. Forgetting gray. In the middle of it, Latios, holding it back.
- `keeper.latios.first.intro.2`: Don't come in. If I stop thinking about this mountain, it's gone.
- `keeper.latios.first.intro.3`: Every rock. Every path. I'm remembering all of it at once, so it stays.
- `keeper.latios.first.intro.4`: And if you don't stop, you're gone.
- `keeper.latios.first.come.1`: You don't get to keep me safe by keeping me away from you.
- `keeper.latios.first.come.2`: Latias?! I told you to stay home!
- `keeper.latios.first.come.3`: You did. I didn't. Let go of the mountain. We've got it.
- `keeper.latios.first.stay.1`: Is she home? Tell me she's home.
- `keeper.latios.first.stay.2`: She's home. She's keeping a cup poured for you.
- `keeper.latios.first.stay.3`: Good. She's home. …Then I can hold on a little longer.
- `keeper.latios.first.intro.5`: If you want me to let go, you'll have to make me.
- `keeper.latios.first.challenge.1`: I won't let this mountain go quiet!
- `keeper.latios.first.challenge.come`: Together, then. Don't you dare hold back, brother.
- `keeper.latios.first.outro.1`: The hold breaks. The gray lifts off the summit like mist, and the mountain is there underneath it, every rock.
- `keeper.latios.first.outro.2`: …It's still here. I let go, and it's still here.
- `keeper.latios.first.outro.come.1`: You let go! You finally let go!
- `keeper.latios.first.outro.come.2`: You came anyway. After I told you not to.
- `keeper.latios.first.outro.come.3`: …Thank you for not listening. Let's go home. Both of us.
- `keeper.latios.first.outro.stay.1`: She's home. Good. I'll go to her now.
- `keeper.latios.first.outro.stay.2`: Tell her I'm coming, if you get there first. Tell her not to let the tea go cold.
- `keeper.latios.first.reward`: Latios leaves something behind on the summit, warm from being held… (1,000 Poké)
- `keeper.latios.first.after.chime`: (to Chime) You're the best roll-caller in the world, you know that?
- `keeper.latios.revisit.intro.1`: You. The mountain's still here. I check every day.
- `keeper.latios.revisit.challenge.1`: A spar, then. I can let go now. Watch.
- `keeper.latios.revisit.outro.1`: Still here. Still all of it. Thank you.

### §2.5 Movement 3: Shore

The act's big set piece, and the first time two Keepers fight each other
on screen.

**A2-3a, "Two weathers"** (E, town, after Movement 1 or 2). The square's
weather alternates by game day: driving rain, then harsh sun, then rain.
Townsfolk lines change with it (Kecleon's awning, Persian's "climate
surcharge"). Board notice: Saltlight's fishing boats can't go out, and the
Skyreach pilgrims can't climb. Lanturn: "The sea and the land are not
talking."

**A2-3b, Stormy Sea: Kyogre** and **A2-3c, Magma Cavern: Groudon** (H
each, either order). Each remembers only its half of the shore, and blames
the other for forgetting. Whichever the team meets **first** is the one
they hear first, and that colors the second:

> **Kyogre:** _Hrooooom…_ Little swimmers. You came all this way… to hear about rock? Fine. Fine.
> **Kyogre:** The land is pushing rock into my sea. It used to stop at the sand. It has… forgotten where to stop. _(a long bubble)_ It always did that. Even before.
> **Groudon:** _GRAH._ Who let you in. Doesn't matter. Listen.
> **Groudon:** The sea is eating my land. It used to stop at the sand. It's forgotten where to stop. Typical. TYPICAL.

The partner, after the second one: "…They said the exact same thing."
The hero, if they choose to say it to Groudon's face: Groudon goes very
quiet, then: "…It said 'even before'?" The first sign they were
something to each other once (the second mirror, §1).

Choice in the first fight's outro, `shore-side`: "Whose side are you on?"
**Ripple, but it is a trick:** whichever you choose, the second Keeper
quotes your choice back at you, and Rayquaza quotes both.

**A2-3d, "The Clash"** (S, the Sealed Coast, cutscene, after both). The
title screen's Groudon and Kyogre animations, staged at the coast at dusk.
Rain and sun fight across the screen (weather overlays both at once). Fade
to black over a rumble that is both thunder and an earthquake. A long beat
of silence. A roar from straight above. Rayquaza comes down out of the
cloud (title animation), and both of them stop.

> **Rayquaza:** _GRRRAAAHH!_ ENOUGH!
> **Rayquaza:** Every few hundred years. The same fight. The SAME fight. I can hear you from the ozone.
> **Groudon:** It started it…
> **Kyogre:** _Hroom._ It always says that…
> **Rayquaza:** I don't care who started it! _(a breath; quieter, almost tired)_ …Look. Nobody's asking you to live together again. Gods know that went badly.
> **Rayquaza:** Live apart, if you have to. But stop drowning the sand to make a point. The sand didn't do anything.
> **Rayquaza:** You were a shore once. A shore's just where two things meet and neither one wins. That's not losing. That's the whole idea.

Kyogre sinks. Groudon stomps off inland. Neither looks back, and the rain
and the sun stop fighting. Rayquaza goes back up without looking at the
team. The Partner: "…Did the sky just tell them off?" Hero (beat): "I
think the sky just did couples counseling."

**A2-3e, Sky Tower: Rayquaza** (S). The climb is the pilgrims' stair from
Skyreach Steps. Swablu, at the top at last, is the one who greets the
team at the summit: "I made it! …Wait, this is where the scary one lives."
Rayquaza is the first Keeper to **name the Silence** and hint at **the
toll**. Owner's note on the first draft: too cut and dry, every sentence a
revelation. Rayquaza is impatient, proud, funny without meaning to be, and
works things out out loud:

> **Rayquaza:** _Hrrrah._ Ground-walkers. On my tower. Again. Do you know how many stairs that is? I don't. I've never used them.
> **Swablu:** Four thousand and twelve!
> **Rayquaza:** Nobody asked you.
> **Partner:** We're… we're from the lamp guild. We've been chasing the silence…
> **Rayquaza:** _Hrah-hah-hah!_ Chasing it! It's not running, little lamp. It's not going anywhere. It's just… what the world does to a thing when nobody's holding on to it any more.
> **Rayquaza:** It's always been here. Older than your guild. Older than me, probably, and I'm very old.
> **Rayquaza:** _(quieter, to itself)_ …It's hungrier lately, though. Much hungrier. Hrm. Didn't used to be.
> **Rayquaza:** _(turning to the hero)_ And you. You don't smell like here at all. You smell like… the other side of something.
> **Hero:** I woke up on a beach. I don't remember anything before it.
> **Rayquaza:** No. You wouldn't. Crossing costs. Nobody crosses for free, not even me.
> **Rayquaza:** The lakes would know. Three fussy little things who keep what people pay. Go bother them. Later. Not today; they're very boring in the rain.

And, as the team turns to go, almost an afterthought, to the Partner:

> **Rayquaza:** Oh. And that little star you've got sleeping in your square. Jirachi. Ask it about doors. It knows more than it lets on. _(a huff)_ Everyone small does.

The Partner's paw closes around the bell. Nobody says anything on the
stairs down. (Wish Cave can open now, if the Week has reached day 7.)

### §2.6 Movement 4: Jirachi's Week

Owner (§0.1): Jirachi should matter more, nothing may be missable, and the
game must be completable without a server. Jirachi's week is the act's
first **real-time wait** (one of at most three in the campaign, §3.7), and
it is built so the waiting *is* the story: a small, sleepy friend who is
only here for seven days, and who the team will have to let go.

**The rule** (owner, 2026-12-06, #5705). Jirachi woke in A2-0c (day 1).
After that, **a new Jirachi day unlocks on the next game day OR after a
full dungeon clear, whichever comes first.** The game day is the server
day (02:00 New York, the same `ServerClock` the daily systems use), or the
device's own day when playing offline (`source: 'local'`, §3.7). A full
clear is a run that reached the end of its dungeon, or beat its boss; an
escape or a faint is not one. Any dungeon counts, a repeat or a party
clear included. The Pit does not.

- **The clear must finish after the previous day played.** A clear before
  day N does not count for day N+1, so one clear moves the week at most
  one day, and the first clear after a day is the one that counts.
- **Days never skip.** A player who is away for a fortnight comes back to
  day 2, not day 8, and Jirachi complains about how long they took ("I
  aged a whole century. Look at me."). The week is never less than seven
  scenes.
- **Day 4, the Lantern Festival, is the week's one real-time wait.** It is
  an evening on the calendar, so a clear never brings it forward: it waits
  for the next game day after day 3, as every day used to.
- **Days 6 and 7 still come before Movement 5**, which opens only when
  Movement 4 is done (§2.0). Day 7 also still needs Sky Tower.

Each day is a short town scene (one to three minutes) that plays the next
time the player enters the square once it is due; the Dungeon Gate's Week
banner shows "Jirachi: day N of 7".

*Why it changed.* This section used to say that one day unlocked per game
day and that "Movements 1 to 3 run meanwhile, so nobody is stuck waiting
with nothing to do." That did not hold. A player report on 2026-12-06: a
player who plays Act 2 in long sittings finishes Movements 1 to 3 well
inside the week, and then has nothing left in the story but to come back
tomorrow, five times. A week of seven calendar days asked more patience
than the act gives play to fill it. With clears counting, a player who
keeps exploring keeps the week moving, a player who plays a little each
day still gets a day a day, and the festival keeps one night that is a
real night.

*Telling the player.* With days coming sooner, the two things that say a
day is here change with the rule:

- **The square's festival push.** Day 4 is the one day a player can
  reach only by waiting, so it is no longer left to be found. It was found
  at the Landing and never pushed (`pushAt: []`, the square only nudged);
  now, once the festival is due, entering the square sends the player
  down to the Landing's pond for it.
- **The Gate's banner line.** Beside "Jirachi: day N of 7", the Dungeon
  Gate's Week banner says a full clear brings the next day sooner while
  that is true: the next day is held only by its clock and a clear would
  release it (`JirachiWeekState.clearBringsForward`). While the festival
  is next, or day 7 waits for Sky Tower, it says nothing about clears.

*Where the rule lives.* `orAfterClear` on the day's clock gate
(`StoryClockGate` in `campaign.ts`; `act2.campaign.ts` sets it on days 2,
3, 5, 6 and 7, never day 4), read by `clockAllows`. The clear is stamped
under `clock-clear.<anchor beat>` in the story record's `choices`
(`storyClockClearChoiceId`, written by `StoryStateService.markClearedAfter`,
value: the game day of the clear), beside the play day's `clock.<beat>`,
so no save schema changes. `StoryDirectorService.recordFullClear` writes
it, stamping only the anchor that had already played, and the dungeon's
end-of-run code calls it when a run ends in a full clear.
`jirachi-week.ts` reads the week, `clearBringsForward` included.

Jirachi's voice: a sleepy child with very old eyes. Yawns mid-sentence
(_fwaaah_), drifts off topic, is generous with tiny wishes and frightened
of big ones. It grants small wishes for townsfolk, which is how the town
gets woven in.

| Day | Scene (the square, first visit that day) | What it plants |
|---|---|---|
| 1 | A2-0c, "A star that yawned" (§2.2). | "You smell like a wish." |
| 2 | **Kecleon's wish.** Green Kecleon wishes his brother's half of the stall would close. Jirachi: "_Fwaah._ No. That's a mean one. Try again." Kecleon, after a long time: "…I wish he'd come for dinner." Jirachi: "Too big. Doors that size, you open yourself." Opens the Kecleon brothers' arc (§1, second mirror). | Jirachi refuses big wishes, and says why. |
| 3 | **Chime and the star.** Chime leaves the party post for a minute to see the famous star. Jirachi wakes, looks at Chime, pulls a face, and goes back to sleep without a word. Chime laughs it off. | The first clue that a child can see what grown-ups can't (§1.1). |
| 4 | **The Lantern Festival** (A2-4b, below), the evening of day 4. | The blank lantern. |
| 5 | **Whiscash's wish.** Whiscash wishes to remember the name of a friend from his youth. Jirachi gives him the first letter only. "The rest is yours. You'll get there." Whiscash spends the day muttering names that start with M. | Memory can come back, a piece at a time. |
| 6 | **The Partner almost wishes.** At dusk, alone with Jirachi on the crossroads stone, the Partner starts: "Could you make them remember? Just… make them remember who they were…" Jirachi puts a paw over the Partner's mouth. "_Shh._ That's a door. A big one. I know what's on the other side of big doors." Then, thinking out loud, half asleep: "…Somebody here opened one before. Not long ago. Hm. Who was it… I'll remember tomorrow. I always remember tomorrow." | The confession, set up. Foreshadowing by pondering, not revelation. Since R51 (§2.7b) the Partner asks for the hero's memories, says it is their fault, and tells the dozing star they know who it was. |
| 7 | **The walk to Wish Cave** (needs Sky Tower done; if not, day 7 waits, and Jirachi stays awake, grumbling, until it is: nothing is missed). Jirachi has to go home to sleep for a thousand years, and asks the team to walk it there. A2-4c. | The letting-go. |

**A2-4b, the Lantern Festival** (E, the Landing pond, evening of day 4).
Tōrō nagashi on Whiscash's pond: the town writes the name of something
forgotten on a lantern and floats it. Every NPC in town has a lantern line
(the chatter layer can carry this cheaply). Jirachi floats one with
nothing written on it and will not say why. The Partner's lantern is
blank too. **Choice** `blank-lantern` (doc 13 §8, kept as written): what
do you tell the Partner it should hold: one name, the song, or "some
things don't fit on lanterns." Celebi, if met, is at the edge of the
pond, and leaves before anyone can talk to it. Music: the calmest existing
night track, chosen from the library (owner: no preference).

*Staging (2026-11-20, owner: "a long dialogue-only scene of everyone
talking about lanterns").* `act2-festival-cutscene.ts`. The arrival puts the
walker at the top of the beach path, so the screen dips to black and the
scene is set at the pier: the hero stands in for the walker on the pier's
boards with the Partner beside them (in their own coats), Jirachi floats
drowsy over the pier's end, and the fourteen townsfolk stand on the bank
either side of the pier's foot (`ACT2_FESTIVAL_MARKS`, proved on
`south.json`'s ground by `landing-cutscene-ground.spec.ts`). Whiscash and
Manaphy are the Landing's own keepers, turned and emoted over, never staged
twice. Nobody walks; each speaker faces the hero or the pond and reacts as
their line plays (an emote glyph; Wobbuffet, Munchlax and Pachirisu hop).
The lanterns (`setLanterns`, story staging) go on the water below their
owners, a few at a time: each lights from dark, its glow blooming, then
drifts out and bobs, and their light rises (a warm glow over the pond, the
top of the view brightening above the night tint). They stay on the water:
the lines say they "float" and "go out across the water", and A4-4a's
"like the festival's lanterns on the water going the wrong way: up"
depends on it. Jirachi's and the Partner's go out last, blank. Celebi, if
met, floats over the pond's far edge and fades before the Partner turns.
Text: 13 boxed lines (15 with Celebi), down from 29. Four crowd voices stay
in the box (Persian, the Kecleon brothers, Ampharos); the other ten are
overhead bubbles over their speakers, as this paragraph said the chatter
layer could carry them, two at a time, each pair up for exactly as long as
one boxed line, so the player sets the pace, and each bubble's words are
announced to a screen reader. The narrator's opening, the two `town` lines
and the crowd's introduction were cut (their keys deleted): the stage shows
what they described. Reduced motion: no dip, no pan (the camera cuts), no
hop, and the lanterns appear lit where they rest, still.

**A2-4c, Wish Cave: Jirachi** (S, day 7). The dungeon is the escort: Jirachi
rides along as a guest ally, mostly asleep, waking to heal once per floor
("_Fwah._ There. Don't tell anyone I'm nice."). At the bottom is Jirachi's
bed, a crystal the size of a house, and the remembering it promised on
day 6:

> **Jirachi:** _(settling in, eyes half shut)_ Oh. I remembered. Told you I would.
> **Jirachi:** Every wish is a door. I only open the small ones. But somebody opened a big one, not long ago, without me. From your town. From… a well? A well. Yes.
> **Jirachi:** And something walked through it. _(looking at the hero, then, very slowly, at the Partner)_ …Huh.
> **Jirachi:** Well. That's yours to say, not mine. _(a yawn)_ I'm too sleepy to be the one who says it.
> **Jirachi:** Can I tell you a secret? I don't like this part. The going to sleep part. Everybody's gone when I wake up. Every time.
> **Partner:** …Then why do you go?
> **Jirachi:** Because if I stay awake, I start making big wishes. For me. To keep everyone. _(eyes closing)_ And that's how the bad doors open.
> **Jirachi:** Wave at me. That's the rule. You have to wave, so I know.

The team waves. The crystal closes. **The Week ends; Jirachi is gone for a
thousand years**, and the game does not bring it back for the rest of the
campaign (post-game is a separate question).

The Partner leaves the cave before the outro ends. The hero finds them
outside at the cave mouth, at night. One line: "Not here. Please. I'll
tell you. Just not here." The Old Well's Charter row turns to
**Remembered** that night without anyone visiting it.

### §2.7 Movement 5: The Toll

The lake trio as one three-part scene, in any order, each at its own lake
(Foggy Forest, Quicksand Cave, Crystal Crossing). Each lake's arrival is a
fade from black over still water (§3.3: "calm spring"). The quest-board
versions of these three (doc 61 §1.10) are rewritten or moved so they do
not spend these voices early (§3.5).

**A2-5a, Uxie, knowledge** (S). Uxie holds the memories. It does not give
them back.

Uxie's voice: eyes always shut, precise, dry, a librarian who has heard
every excuse. Ticks off facts on its tail.

> **Uxie:** _Mm._ You're late. Everyone who crosses comes here eventually. Most of them take longer than you. That's a compliment. Don't let it go to your head.
> **Uxie:** Your memories are here. Shelf four, under the water. They are perfectly safe. They are simply not yours right now.
> **Uxie:** Crossing between worlds costs whatever ties you to the old one. You paid. I keep what you paid with. One: it's not a punishment. Two: it's not a loan. Three… _(a pause)_ I've forgotten three. That has never happened before.
> **Hero:** Can I have them back?
> **Uxie:** If you go home, they go home with you. That is the rule. The ties and the place come back together, or not at all.

There is an old poem about two springs (§7: Mnemosyne and Lethe). Uxie
quotes half of it and will not finish.

**A2-5b, Mesprit, emotion** (S). Mesprit does not test the hero. It tests
the Partner, and it does it gently, and it does not let them leave.

Mesprit's voice: warm, teasing, the aunt who notices everything. Laughs
_(tee-hee)_ when it is nervous for someone else.

> **Mesprit:** _Tee-hee._ Look at you two. Walking in step and pretending you're not.
> **Mesprit:** _(to the Partner, gentler)_ …You've been carrying something heavier than a bell since the beach, haven't you. Put it down here. I'll hold the other end.
> **Partner:** …I wished.
> **Partner:** At the old well. I asked for somebody, anybody, to remember my town with me. And the water moved. And then there was someone on the beach.
> **Partner:** It cost you everything you were. Because of me.

**The hero's reply** (tone choice, `confession-reply`; the line is kept for
the finale):
- "You didn't know."
- "I'm glad it was you."
- "(Take their paw.)"

**A2-5c, Azelf, willpower** (S, last of the three whatever the order).
Azelf asks the first vow (doc 13 §8):

Azelf's voice: blunt, brave, impatient with speeches; asks one question
and waits as long as it takes.

> **Azelf:** _Hah._ The other two talk too much. I'm going to ask you one thing, and I'm going to wait.
> **Azelf:** Knowing the price now. Would you still have come?

The **Vow UI** (§3.4): the screen dims, the answer is written in the
player's own hand into the Team Log while the Partner watches. Options:
- "Yes."
- "Ask me again at the end."
- "(Say nothing.)"

Pecharunt repeats this question, word for word, in the finale.

**A2-5d, "The old well"** (S, act finale, town, night). The well is
remembered now: a stone ring in the corner of the square, behind the
crossroads stone, that has been there the whole time (the POI is drawn
from Act 2 on; before it, that corner is a gray patch of cobbles). Fade
from black over crickets and a single drip of water far below.

The Partner is sitting on the rim. This is the act's one long two-person
scene. It ends on the thesis said for the first time, quietly, by the one
who wished:

> **Partner:** If I could go back to that night, I keep thinking… I wouldn't wish. You'd still have your memories. You'd be home.
> **Hero:** _(choice, `well-reply`)_ "Don't you dare un-wish me." / "Then I'd never have met you." / "(Sit down next to them.)"
> **Partner:** …Yeah.
> **Partner:** I don't want to go back. I want to keep all of it. Even this part. Is that awful?
> **Partner:** …Day fifty-one, by the way. I still keep count.

The bell, held in the Partner's paw, does not ring. The camera holds on it
anyway. Cut to the act card (§3.6): **ACT 2: THE TOLL. Complete.**

*Staging (2026-11-20, CS-4).* `act2-well-cutscene.ts`, `OLD_WELL_MARKS`.
The Partner sits on the well's rim (a post, its feet just under the art's
foot so it draws in front of the ring), and the hero stands on the cobbles
west of the rim in place of the hidden walker, before the camera pans
there. The bell lines turn the Partner up toward the bell. The `sit` reply
walks the hero onto the rim beside them: the hero is a walker whose spawn
carries the rim seat as its post (`CutsceneStage.spawn`'s `post`), so the
ground audit judges the spot it starts on and allows the one step onto the
stone. At the close the Partner turns to the hero, then both look up for
the last line while the camera holds. Reduced motion: the camera cuts, no walk, the
hero set down on the rim at once. No text changed then (R51 and R52 later
lengthened the scene, §2.7b);
`square-old-well.spec.ts` holds the pair to both squares' ground.

**A2-5e, epilogue beats** (A, after the card, in the following days):
- **Mewtwo pays off** (revisit recognition): "So. You found who called you."
  "It was the small one." "…Of course it was. The small ones are always
  the loudest." Mewtwo's homework from Act 1 is answered.
- **Ampharos goes to Saltlight** (the second mirror, §1). A dusk scene at
  the lighthouse. They light it together, for one night, the way they used
  to. They do not get back together. Ampharos: "Thank you for the years.
  All of them. Even the loud ones." Lanturn: "…Write me a letter about it."
  The lighthouse burns all night for the first time, and every night after.
- **The Kecleon brothers' dinner**, if the team carried both messages
  (board quest): one table, two counters, no apology. Green Kecleon sends a
  customer one counter over.
- Persian files the Old Well's water rights under W.

### §2.7a As built: the lines Movements 3 to 5 speak (2026-11-03)

The builder of Movements 3 to 5 used the doc's lines verbatim wherever it
has them (Kyogre's and Groudon's openings, "They said the exact same
thing", Groudon's "even before", the Clash, Rayquaza whole, Jirachi's
bed, Uxie's shelves, Mesprit's confession, Azelf's question, the well),
and wrote the rest to the voice sheets (§2.10): every line below that the
sections above do not quote is new. These are the shipped `en.json`
lines, by key (under `story.`), for review.

**A2-3a, two weathers (`act2-shore-cutscenes.ts`)**

- `act2.weathers.hero.1`: Then we go and ask them both.
- `act2.weathers.kecleon.1`: My awning! My lovely awning! Rain one day, an oven the next. I am selling umbrellas and sun hats off the same shelf.
- `act2.weathers.note.1`: A Wingull lands on the crossroads stone, soaked on one side and sunburned on the other, and drops a note.
- `act2.weathers.note.2`: It's from Lanturn, at Saltlight: "The boats can't go out. The pilgrims can't climb the Steps. The sea and the land are not talking."
- `act2.weathers.partner.1`: The sea and the land… Stormy Sea one way, Magma Cavern the other. It's coming from both ends at once.
- `act2.weathers.partner.2`: (squinting up) …Bring a hat. And an umbrella.
- `act2.weathers.persian.1`: There will be a small climate surcharge on all deposits. Nothing personal. The weather isn't personal either, I'm told.
- `act2.weathers.rain.1`: Rain today. Not a drizzle: a sea's worth, sideways, out of a sky that was blue at breakfast. Yesterday the cobbles were too hot to stand on.
- `act2.weathers.sun.1`: Sun today. Not a nice sun: a hard white glare that makes the cobbles tick. Yesterday it rained sideways.

**A2-3b, Kyogre (`keeper-scenes.act2.ts`)**

- `keeper.kyogre.first.after.1`: The sea goes quiet. Only the sea, though. Inland, the ground is still grumbling.
- `keeper.kyogre.first.after.both`: The sea goes quiet. So does the ground, far inland. At the Sealed Coast, the sky turns a color nobody has a name for.
- `keeper.kyogre.first.challenge.1`: If you want my half of the shore, take it from me. Slowly. Everything here is slow.
- `keeper.kyogre.first.intro.1`: The storm stops at the edge of the rocks, as if it ran into a wall. Under the water, something very large rolls over.
- `keeper.kyogre.first.intro.2`: Hrooooom… Little swimmers. You came all this way… to hear about rock? Fine. Fine.
- `keeper.kyogre.first.intro.3`: The land is pushing rock into my sea. It used to stop at the sand. It has… forgotten where to stop. (a long bubble) It always did that. Even before.
- `keeper.kyogre.first.intro.4`: Even before what?
- `keeper.kyogre.first.intro.5`: Before… hroom. Before. (it sinks a little lower) …I don't remember. That's annoying. I used to remember everything about the sand.
- `keeper.kyogre.first.outro.1`: Kyogre sinks to its eyes. The rain on the rocks eases to a drizzle.
- `keeper.kyogre.first.outro.2`: Hrooom. You hit like a tide coming in. I almost liked it.
- `keeper.kyogre.first.outro.3`: When you see the rock-thing… (a bubble) don't tell it I said anything nice.
- `keeper.kyogre.first.quote.land`: And you told it you were on its side. Hroom. Of course. Everyone likes the thing that stays still.
- `keeper.kyogre.first.quote.sand`: And you told it you were on the sand's side. (a very long bubble) …Nobody has picked the sand in a long time.
- `keeper.kyogre.first.quote.sea`: And you told it you were on my side. Hrooom… I heard. The sea hears everything that stands near it. It must have hated that. Good.
- `keeper.kyogre.first.reward`: Kyogre leaves a few coins in a tide pool, and sinks… (1,000 Poké)
- `keeper.kyogre.first.same.1`: …That's the exact same thing Groudon said. Word for word.
- `keeper.kyogre.first.same.2`: …The same? Hrooom. It used to finish my sentences. A long… long time ago.
- `keeper.kyogre.first.second.1`: We've just come from Magma Cavern. Groudon says the sea is eating the land.
- `keeper.kyogre.first.second.2`: Hroom. It would say that. It would.
- `keeper.kyogre.first.side.ask`: So. Little swimmers. Whose side are you on?
- `keeper.kyogre.first.side.ask-opt.land`: The land's.
- `keeper.kyogre.first.side.ask-opt.sand`: Nobody's. The sand's.
- `keeper.kyogre.first.side.ask-opt.sea`: The sea's.
- `keeper.kyogre.first.side.land.1`: Hroom. Of course. Everyone likes the thing that stays still.
- `keeper.kyogre.first.side.sand.1`: …The sand's. Hroom. Nobody has picked the sand in a long time.
- `keeper.kyogre.first.side.sea.1`: Hrooooom. Good. I'll remember that. …I'll try to remember that.
- `keeper.kyogre.revisit.challenge.1`: A splash, then. A small one.
- `keeper.kyogre.revisit.intro.1`: Hrooom. Swimmers. The sand's still where it was. I check.
- `keeper.kyogre.revisit.outro.1`: Hroom. Go on. Say hello to the land. …Or don't.

**A2-3c, Groudon**

- `keeper.groudon.first.after.1`: Somewhere out at sea, thunder answers the rumble. They are still at it.
- `keeper.groudon.first.after.both`: The ground goes still. So does the sea, far out. At the Sealed Coast, the sky turns a color nobody has a name for.
- `keeper.groudon.first.challenge.1`: You want to talk about the shore? Talk to these. GRAH!
- `keeper.groudon.first.intro.1`: GRAH. Who let you in. Doesn't matter. Listen.
- `keeper.groudon.first.intro.2`: The sea is eating my land. It used to stop at the sand. It's forgotten where to stop. Typical. TYPICAL.
- `keeper.groudon.first.intro.3`: Rock goes where rock goes. The sand was the… the edge. GRAH. I used to know why there was an edge.
- `keeper.groudon.first.outro.1`: Groudon sits down hard. The lava in the cavern cools a shade darker.
- `keeper.groudon.first.outro.2`: GRAH. …Fine. You're strong. For small things.
- `keeper.groudon.first.outro.3`: Don't tell the water I sat down.
- `keeper.groudon.first.quote.land`: It says you picked the land. Hah. Smart. …Why did you pick the land?
- `keeper.groudon.first.quote.sand`: It says you picked the SAND. Nobody picks the sand. What is wrong with you.
- `keeper.groudon.first.quote.sea`: And you told it you were on ITS side. It told me. It bubbled it at me from across the whole coast. Typical. TYPICAL.
- `keeper.groudon.first.reward`: Groudon kicks a few coins out of the cooling rock… (1,000 Poké)
- `keeper.groudon.first.same.1`: …They said the exact same thing.
- `keeper.groudon.first.same.2`: Kyogre said it too. Word for word. It said the land always did that. Even before.
- `keeper.groudon.first.same.3`: Groudon goes very quiet. The lava stops bubbling, as if it's listening too.
- `keeper.groudon.first.same.4`: …It said "even before"?
- `keeper.groudon.first.same.5`: GRAH. Doesn't matter. Doesn't MATTER.
- `keeper.groudon.first.second.1`: We've just come from Stormy Sea. Kyogre says the land is pushing into the sea.
- `keeper.groudon.first.second.2`: GRAH. It talked to you? What did it say. Lies. Whatever it was.
- `keeper.groudon.first.side.ask`: So. Small things. Whose side are you on?
- `keeper.groudon.first.side.ask-opt.land`: The land's.
- `keeper.groudon.first.side.ask-opt.sand`: Nobody's. The sand's.
- `keeper.groudon.first.side.ask-opt.sea`: The sea's.
- `keeper.groudon.first.side.land.1`: Hah! Correct. Obviously. …Obviously.
- `keeper.groudon.first.side.sand.1`: The sand? The SAND? …The sand never did anything to anybody. Hmph.
- `keeper.groudon.first.side.sea.1`: The WATER'S? GRAH. Typical.
- `keeper.groudon.revisit.challenge.1`: Spar. Now. GRAH!
- `keeper.groudon.revisit.intro.1`: GRAH. You. The shore's holding. Not that I care.
- `keeper.groudon.revisit.outro.1`: Good. Again sometime. Not soon.

**A2-3d, the Clash (told over the `sealed-coast-clash` painting)**

- `act2.clash.apart.1`: Kyogre sinks without a word. Groudon stomps off inland. Neither looks back, and the rain and the sun stop fighting.
- `act2.clash.apart.2`: Rayquaza goes back up into the cloud without once looking at you.
- `act2.clash.fight.1`: Rain and sun crash together over the sand. Thunder and an earthquake arrive at the same moment, and you can't tell them apart.
- `act2.clash.groudon.1`: GRAAAAAH!
- `act2.clash.groudon.2`: It started it…
- `act2.clash.hero.1`: I think the sky just did couples counseling.
- `act2.clash.kyogre.1`: HROOOOOOM!
- `act2.clash.kyogre.2`: Hroom. It always says that…
- `act2.clash.open.1`: The Sealed Coast, at dusk. On one side the sky is pouring. On the other it's baking. Down the middle runs one thin line of sand, and it is losing.
- `act2.clash.partner.1`: …Did the sky just tell them off?
- `act2.clash.partner.2`: It went up toward the Spine of the Sky. Sky Tower. …I think we're supposed to follow it.
- `act2.clash.rayquaza.1`: GRRRAAAHH! ENOUGH!
- `act2.clash.rayquaza.2`: Every few hundred years. The same fight. The SAME fight. I can hear you from the ozone.
- `act2.clash.rayquaza.3`: I don't care who started it! (a breath; quieter, almost tired) …Look. Nobody's asking you to live together again. Gods know that went badly.
- `act2.clash.rayquaza.4`: Live apart, if you have to. But stop drowning the sand to make a point. The sand didn't do anything.
- `act2.clash.rayquaza.5`: You were a shore once. A shore's just where two things meet and neither one wins. That's not losing. That's the whole idea.
- `act2.clash.silence.1`: Then nothing. A long silence. Then a roar from straight above.

**Chime on Sky Tower (story guest)**

- `act2.chime.sky.join.1`: Wait for me! I've left the post with Zangoose… no, with the post. With itself. It's fine!
- `act2.chime.sky.join.2`: Chime! Again?
- `act2.chime.sky.join.3`: The pilgrims' slips all say Sky Tower, and none of them say they came back down. Somebody should write down the top.
- `act2.chime.sky.join.4`: Stay close on the stairs.

**A2-3e, Rayquaza**

- `keeper.rayquaza.first.after.1`: {{partner}}'s paw closes around the bell. Nobody says anything on the stairs down.
- `keeper.rayquaza.first.after.chime.1`: (a soft chime) …It's very high up, isn't it. I didn't think it would be this high.
- `keeper.rayquaza.first.after.chime.2`: I'm sorry I wasn't more use on the stairs. I'll do better next time. I'll fix it. I'll fix all of it, I promise.
- `keeper.rayquaza.first.after.chime.3`: You don't have to fix everything, Chime.
- `keeper.rayquaza.first.after.chime.4`: …(a soft chime) Right. Of course. Thank you.
- `keeper.rayquaza.first.blaze.moltres`: And you sided with the fire one, on that mountain, over the bird that shouts loudest. Hrm. Brave. The loud one still talks about it.
- `keeper.rayquaza.first.blaze.zapdos`: And you sided with the bird that shouts loudest, on that mountain. Hrah. I'd have done the same. Don't tell the fire one.
- `keeper.rayquaza.first.challenge.1`: Ground-walkers on my tower. Fine! Show me you're worth the stairs!
- `keeper.rayquaza.first.challenge.2`: I'll… I'll just wait on the stairs. All of them.
- `keeper.rayquaza.first.pilgrim.1`: The top of Sky Tower, above the clouds. Behind you, a little cotton-winged bird comes puffing up the last stair: Swablu, the pilgrim from Skyreach Steps.
- `keeper.rayquaza.first.intro.1`: I made it! …Wait, this is where the scary one lives.
- `keeper.rayquaza.first.pilgrim.2`: Swablu? The pilgrim who's been "almost at the top" for a whole year? How did you get up here?
- `keeper.rayquaza.first.pilgrim.3`: I followed you! You cleared every floor, so I just walked up behind you. A year of almost, and you were my all the way!
- `keeper.rayquaza.first.intro.2`: Hrrrah. Ground-walkers. On my tower. Again. Do you know how many stairs that is? I don't. I've never used them.
- `keeper.rayquaza.first.intro.3`: Four thousand and twelve!
- `keeper.rayquaza.first.intro.4`: Nobody asked you.
- `keeper.rayquaza.first.chime.1`: At your side, Chime rings softly, out of breath. It left the party post to climb with you from the very first stair. _(only when Chime climbed with the team)_
- `keeper.rayquaza.first.chime.2`: (a soft chime) …I counted four thousand and eleven. I'll put both numbers on the slip.
- `keeper.rayquaza.first.intro.5`: We're… we're from the lamp guild. We've been chasing the silence…
- `keeper.rayquaza.first.intro.6`: Hrah-hah-hah! Chasing it! It's not running, little lamp. It's not going anywhere. It's just… what the world does to a thing when nobody's holding on to it any more.
- `keeper.rayquaza.first.intro.7`: It's always been here. Older than your guild. Older than me, probably, and I'm very old.
- `keeper.rayquaza.first.intro.8`: (quieter, to itself) …It's hungrier lately, though. Much hungrier. Hrm. Didn't used to be.
- `keeper.rayquaza.first.outro.1`: Rayquaza coils back on itself and laughs, a sound like weather.
- `keeper.rayquaza.first.outro.2`: Hrah-hah! Not bad. Not bad at all. I'll deny it if you tell anyone.
- `keeper.rayquaza.first.outro.3`: (turning to you) And you. You don't smell like here at all. You smell like… the other side of something.
- `keeper.rayquaza.first.outro.4`: I woke up on a beach. I don't remember anything before it.
- `keeper.rayquaza.first.outro.5`: No. You wouldn't. Crossing costs. Nobody crosses for free, not even me.
- `keeper.rayquaza.first.outro.6`: The lakes would know. Three fussy little things who keep what people pay. Go bother them. Later. Not today; they're very boring in the rain.
- `keeper.rayquaza.first.outro.7`: The team turns to go.
- `keeper.rayquaza.first.outro.8`: Oh. And that little star you've got sleeping in your square. Jirachi. Ask it about doors. It knows more than it lets on. (a huff) Everyone small does.
- `keeper.rayquaza.first.reward`: Rayquaza flicks a few coins off its scales without looking… (1,000 Poké)
- `keeper.rayquaza.first.shore.land`: And you! You told the big lizard you were on its side, and the fat fish blew bubbles about it for a week. I could hear it from up here. Hrah!
- `keeper.rayquaza.first.shore.sand`: And you! You told them both you were on the sand's side. The SAND. Hrah-hah-hah! I laughed so hard a cloud fell off. …It was the right answer. Don't tell them I said so.
- `keeper.rayquaza.first.shore.sea`: And you! You told the fat fish you were on its side, and the big lizard heard about it before you'd even got down the cliff. I watched it sulk for a whole afternoon. Hrah!
- `keeper.rayquaza.first.zapdos-admit`: The loud bird says you told it you were scared once. To its face. Hrm. That's braver than shouting. Most things shout.
- `keeper.rayquaza.revisit.challenge.1`: Fine. One round. Then go and bother the lakes.
- `keeper.rayquaza.revisit.intro.1`: Hrrrah. You again. Four thousand and twelve stairs, the bird says. It tells me every time you come up.
- `keeper.rayquaza.revisit.outro.1`: Hrah. Better. Don't let it go to your head. Mine's bigger.

**A2-4b, the Lantern Festival (`act2-festival-cutscene.ts`)**

- `act2.festival.celebi.1`: At the far edge of the pond, something small and green watches the lanterns go. By the time {{partner}} turns to look, it's gone.
- `act2.festival.celebi.2`: …Celebi?
- `act2.festival.close.1`: The lanterns go out across the water, slow as breathing. Nobody talks for a long while.
- `act2.festival.jirachi.1`: Fwaah… mine.
- `act2.festival.jirachi.2`: Jirachi's lantern has nothing written on it. It floats it anyway, and won't say why.
- `act2.festival.jirachi.3`: Fwaah… pretty. Three more days. …Wake me up if anything's pretty.
- `act2.festival.lantern.ask`: What should mine hold?
- `act2.festival.lantern.ask-opt.fit`: Some things don't fit on lanterns.
- `act2.festival.lantern.ask-opt.name`: One name.
- `act2.festival.lantern.ask-opt.song`: The song.
- `act2.festival.lantern.fit.1`: …Then I'll float it blank. Like Jirachi's. It'll know.
- `act2.festival.lantern.name.1`: One name. …I'll know which one when I write it.
- `act2.festival.lantern.song.1`: (humming two notes, then stopping) The song. It doesn't need words.
- `act2.festival.manaphy.1`: Mine says MANAPHY! Underlined twice! So the sea remembers who it was that sang!
- `act2.festival.partner.1`: (holding a lantern with nothing on it either) …I don't know what to write.
- `act2.festival.whiscash.1`: Ho ho. Every year, one name. Something forgotten, written down and floated out, so the water can carry it for a while. Water is good at carrying.

**A2-4b, the festival crowd (added 2026-11-03, the last non-art pass)**: one
lantern line per townsfolk, each in its doc 60 voice, said on the bank after
Whiscash and Manaphy and before Jirachi. Since the staging (2026-11-20) four
are boxed (`ACT2_FESTIVAL_LINES.crowd`: Persian, both Kecleon, Ampharos) and
ten are overhead bubbles (`ACT2_FESTIVAL_LINES.chatter`). Smeargle's
signature drops its dash ("Signed, Smeargle."), by the house rule.

- `act2.festival.crowd.ampharos.1`: …I'll get there. One name. It's taken me a year to write it.
- `act2.festival.crowd.chansey.1`: Form 9-L, dear. One lantern per resident. I've kept a carbon copy for the pond.
- `act2.festival.crowd.chime.1`: Thirty-one, thirty-two, thirty-three. Thirty-three lanterns. Lovely sound, the water.
- `act2.festival.crowd.kangaskhan.1`: Mm. It was a good street. Third house on the left.
- `act2.festival.crowd.kecleon.1`: Mine says "the old sign." Both our names were on it. …Both.
- `act2.festival.crowd.marowak.1`: Write, bow. Float, bow. Let it go. That is the whole festival.
- `act2.festival.crowd.munchlax.1`: Mine says "the last rice ball." Best of three lanterns. I'm on my third.
- `act2.festival.crowd.pachirisu.1`: Did you hear? Mine says "acorn, somewhere." So it's a surprise for later!
- `act2.festival.crowd.pelipper.1`: A lantern is not mail. Regulation 7-C. …I stamped it anyway.
- `act2.festival.crowd.persian.1`: Everything the town forgot, itemized and alphabetical. …Yes. I thought of that myself.
- `act2.festival.crowd.smeargle.1`: I painted mine instead of writing on it. Dusk, mostly. Signed, Smeargle.
- `act2.festival.crowd.sudowoodo.1`: I didn't write one. Trees don't forget things. …I'm a tree.
- `act2.festival.crowd.tmshop.1`: A lantern is a decision. I wrote the same thing he did. Don't tell him.
- `act2.festival.crowd.wobbuffet.1`: Wobbuffet! If I forgot it, how am I meant to know what to write?

**Jirachi on the stone, by the Week's state**

- `act2.jirachi.stone.festival`: Fwaah… the pond, tonight. Lanterns. Go and look. I'll be there. Probably. Mostly.
- `act2.jirachi.stone.grumble`: Hmph. Fwah. I'm not sleeping. I'm waiting. Somebody has to go up the tall tower first. Not me. Hmph.
- `act2.jirachi.stone.home`: Fwaaah… it's time. Walk me home? It's in Wish Cave. All the way at the bottom. Everything's at the bottom.

**A2-4c, Jirachi walks home (story guest, heals once a floor)**

- `act2.jirachi.day7.heal`: Fwah. There. Don't tell anyone I'm nice.
- `act2.jirachi.day7.join.1`: Fwaah… you came. Good. Carry me? No? Float, then. I'll float.
- `act2.jirachi.day7.join.2`: …This is the last day, isn't it.
- `act2.jirachi.day7.join.3`: Mm. Last day of the week. Don't make that face. It's a nice cave. I picked it.
- `act2.jirachi.day7.join.4`: Wake me if anything's scary. Or pretty. Zzz…

**A2-4c, Jirachi's bed (no fight), and the dream that fights after**

- `keeper.jirachi.first.intro.1`: At the bottom of Wish Cave is a crystal the size of a house, with a dent in it exactly the shape of someone small.
- `keeper.jirachi.first.intro.2`: Fwaaah… there it is. My bed. It waited. Beds are very patient.
- `keeper.jirachi.first.intro.3`: (settling in, eyes half shut) Oh. I remembered. Told you I would.
- `keeper.jirachi.first.intro.4`: Every wish is a door. I only open the small ones. But somebody opened a big one, not long ago, without me. From your town. From… a well? A well. Yes.
- `keeper.jirachi.first.intro.4b`: A well? The Old Well, in our square? It's on the Charter. Nobody remembers why it's there.
- `keeper.jirachi.first.intro.4c`: Mm. Somebody does.
- `keeper.jirachi.first.intro.5`: And something walked through it. (looking at you, then, very slowly, at {{partner}}) …Huh.
- `keeper.jirachi.first.intro.5b`: Walked through… Do you mean me? I woke up on the beach with no memories at all.
- `keeper.jirachi.first.intro.6`: (to {{partner}}, gently) That's yours to say, not mine. (a yawn) I'm too sleepy to be the one who says it.
- `keeper.jirachi.first.intro.6b`: {{partner}}? What does it mean?
- `keeper.jirachi.first.intro.6c`: (not looking at you) …Jirachi's going to sleep. For a thousand years. Can it just be about Jirachi, for a minute? Please?
- `keeper.jirachi.first.intro.7`: Can I tell you a secret? I don't like this part. The going to sleep part. Everybody's gone when I wake up. Every time.
- `keeper.jirachi.first.intro.8`: …Then why do you go?
- `keeper.jirachi.first.intro.9`: Because if I stay awake, I start making big wishes. For me. To keep everyone. (eyes closing) And that's how the bad doors open.
- `keeper.jirachi.first.intro.10`: Wave at me. That's the rule. You have to wave, so I know.
- `keeper.jirachi.first.outro.1`: You wave. {{partner}} waves. Jirachi waves back, already mostly asleep.
- `keeper.jirachi.first.outro.2`: The crystal closes over it like water over a stone. Jirachi's week is over. It will sleep for a thousand years.
- `keeper.jirachi.first.after.1`: {{partner}} is gone before the light fades. You find them outside, at the mouth of the cave. It is night.
- `keeper.jirachi.first.after.1b`: Is this about Jirachi? Or the well?
- `keeper.jirachi.first.after.2`: Both. Not here. Please. I'll tell you. Just not here.
- `keeper.jirachi.first.after.3`: That night, in the Team Log, the Old Well's row turns to Remembered. Nobody has visited it.
- `keeper.jirachi.revisit.challenge.1`: Five more minutes of fighting! Then bed!
- `keeper.jirachi.revisit.intro.1`: The crystal at the bottom of Wish Cave is closed. Inside, something small is asleep. But the cave dreams Jirachi's dreams, and one of them is wide awake.
- `keeper.jirachi.revisit.intro.2`: …Hi, Jirachi. We're not here to wake you.
- `keeper.jirachi.revisit.intro.3`: Fwah! I'm a dream. Dreams don't need waking. Play with me!
- `keeper.jirachi.revisit.outro.1`: The dream yawns, curls up, and goes back into the crystal. Somewhere inside, Jirachi smiles in its sleep.

**A2-5a, Uxie**

- `keeper.uxie.first.after.1`: The lake goes still behind you, and stays still. Somewhere, two more are waiting.
- `keeper.uxie.first.challenge.1`: You came to be tested. Everyone does. One: hold still. Two… mm. Just hold still.
- `keeper.uxie.first.intro.1`: The fog thins over a lake so still it looks like a floor. Something small sits on the water with its eyes shut.
- `keeper.uxie.first.intro.2`: Mm. You're late. Everyone who crosses comes here eventually. Most of them take longer than you. That's a compliment. Don't let it go to your head.
- `keeper.uxie.first.intro.3`: Your memories are here. Shelf four, under the water. They are perfectly safe. They are simply not yours right now.
- `keeper.uxie.first.intro.4`: Crossing between worlds costs whatever ties you to the old one. You paid. I keep what you paid with. One: it's not a punishment. Two: it's not a loan. Three… (a pause) I've forgotten three. That has never happened before.
- `keeper.uxie.first.intro.5`: Can I have them back?
- `keeper.uxie.first.intro.6`: If you go home, they go home with you. That is the rule. The ties and the place come back together, or not at all.
- `keeper.uxie.first.intro.7`: (very quietly) …Home.
- `keeper.uxie.first.intro.8`: There's an old poem about two springs. One you drink from to forget. And the other one…
- `keeper.uxie.first.intro.9`: Mm. No. You don't get the other half yet. (tapping its tail) One, two… Mm. Still no three. I'll have to write that down.
- `keeper.uxie.first.mewtwo`: Mm. So the proud one told you that much. "Missing is not the same as destroyed." It's right. It hates being right about small things.
- `keeper.uxie.first.outro.1`: Mm. Adequate. That's the highest mark I give.
- `keeper.uxie.first.outro.2`: Shelf four stays shut. I'm sorry. That's not a thing I say often either.
- `keeper.uxie.first.reward`: Uxie nudges a few coins up out of the shallows without opening its eyes… (1,000 Poké)
- `keeper.uxie.revisit.challenge.1`: A quiz, then. Mm. No, a fight. Quizzes are Mew's.
- `keeper.uxie.revisit.intro.1`: Mm. You again. Shelf four is fine. I check it. One, two… I check it.
- `keeper.uxie.revisit.outro.1`: Adequate. Again.

**A2-5b, Mesprit**

- `keeper.mesprit.first.after.1`: On the way up, {{partner}} walks in step with you, and doesn't pretend not to.
- `keeper.mesprit.first.challenge.1`: Come on, then. Hit me with how you really feel!
- `keeper.mesprit.first.intro.1`: Under the sand there is a lake, warm as a bath, lit from below.
- `keeper.mesprit.first.intro.2`: Tee-hee. Look at you two. Walking in step and pretending you're not.
- `keeper.mesprit.first.intro.3`: I'm Mesprit. I keep what people feel when they cross. You'd be amazed how much of it gets left at the door.
- `keeper.mesprit.first.intro.4`: (to {{partner}}, gentler) …You've been carrying something heavier than a bell since the beach, haven't you. Put it down here. I'll hold the other end.
- `keeper.mesprit.first.intro.5`: …
- `keeper.mesprit.first.intro.6`: Not yet? Tee-hee. That's all right. I can wait. Let's loosen it a little first. Nothing loosens a tongue like a good scuffle.
- `keeper.mesprit.first.outro.1`: Tee-hee… ow. Now. Did somebody have something to say?
- `keeper.mesprit.first.outro.2`: …I wished.
- `keeper.mesprit.first.outro.3`: At the old well. I asked for somebody, anybody, to remember my town with me. And the water moved. And then there was someone on the beach.
- `keeper.mesprit.first.outro.4`: It cost you everything you were. Because of me.
- `keeper.mesprit.first.outro.5`: (softly) There. Down it goes. Doesn't the other end feel lighter already?
- `keeper.mesprit.first.reply.ask`: …Say something. Please.
- `keeper.mesprit.first.reply.ask-opt.didnt-know`: You didn't know.
- `keeper.mesprit.first.reply.ask-opt.glad`: I'm glad it was you.
- `keeper.mesprit.first.reply.ask-opt.paw`: (Take their paw.)
- `keeper.mesprit.first.reply.didnt-know.1`: …No. I didn't. I just didn't want to be the only one who remembered.
- `keeper.mesprit.first.reply.glad.1`: (a wet laugh) …You can't say that. You don't even know what you lost.
- `keeper.mesprit.first.reply.glad.2`: Tee-hee. They can say it. They just did.
- `keeper.mesprit.first.reply.paw.1`: You take {{partner}}'s paw. Neither of you says anything for a while.
- `keeper.mesprit.first.reply.paw.2`: Tee-hee… (very softly) Oh, good. That's the one I was hoping for.
- `keeper.mesprit.first.reward`: Mesprit leaves a few coins floating on the warm water… (1,000 Poké)
- `keeper.mesprit.revisit.challenge.1`: A little sparring, for old times' sake?
- `keeper.mesprit.revisit.intro.1`: Tee-hee. Still walking in step. I noticed. I notice everything.
- `keeper.mesprit.revisit.outro.1`: Tee-hee. Lighter, aren't you? Both of you.

**A2-5c, Azelf (the first vow)**

- `keeper.azelf.first.after.1`: Three lakes. Three keepers. Night is coming on, and the square is waiting.
- `keeper.azelf.first.challenge.1`: {{partner}} was watching your face the whole time you answered.
- `keeper.azelf.first.challenge.2`: Now show me you mean it. Hah!
- `keeper.azelf.first.intro.1`: The lake at Crystal Crossing is so clear the bottom looks close enough to touch. It isn't.
- `keeper.azelf.first.intro.2`: Hah. The other two talk too much. I'm going to ask you one thing, and I'm going to wait.
- `keeper.azelf.first.outro.1`: Hah. You mean it. Whatever it was.
- `keeper.azelf.first.outro.2`: Go home. Your town, I mean. The other two will tell the lakes you passed. They talk too much.
- `keeper.azelf.first.reward`: Azelf flicks a few coins onto the shore and is gone before they stop rolling… (1,000 Poké)
- `keeper.azelf.first.vow.ask`: Knowing the price now. Would you still have come?
- `keeper.azelf.first.vow.ask-opt.later`: Ask me again at the end.
- `keeper.azelf.first.vow.ask-opt.silent`: (Say nothing.)
- `keeper.azelf.first.vow.ask-opt.yes`: Yes.
- `keeper.azelf.first.vow.later.1`: Hah. Fair. I'll ask again. Somebody will ask again. Count on it.
- `keeper.azelf.first.vow.silent.1`: You say nothing. Azelf waits. It waits a long time.
- `keeper.azelf.first.vow.silent.2`: …Hah. That's an answer too. A heavy one.
- `keeper.azelf.first.vow.yes.1`: Hah. Fast. I like fast. I'll believe it when you've earned it.
- `keeper.azelf.revisit.challenge.1`: Show me.
- `keeper.azelf.revisit.intro.1`: Hah. You came back. Still meaning it?
- `keeper.azelf.revisit.outro.1`: Hah. Good.

**A2-5d, the old well (`act2-well-cutscene.ts`)**

- `act2.well.open.1`: Night. Crickets. Somewhere far below, a single drop of water.
- `act2.well.open.2`: Past the crossroads stone, in the corner of the square where there was only a gray patch of cobbles, there is a well. A ring of old stone. It has been there the whole time.
- `act2.well.open.3`: {{partner}} is sitting on the rim.
- `act2.well.lead.1`: {{partner}}? It's the middle of the night.
- `act2.well.lead.2`: At Mesprit's lake, I told you I wished. I said it all in one breath, so I couldn't stop halfway.
- `act2.well.lead.3`: You should hear it properly. From the beginning. Here, where it happened.
- `act2.well.bell.1`: I promised I'd tell you whose bell this is. On the hill. You asked, and I said not tonight. _(bell-response = ask)_
- `act2.well.bell.quiet.1`: On the hill, I showed you this bell, and you never asked whose it was. I think you knew I couldn't say yet. I can now. _(wait, sit-closer, or no answer)_
- `act2.well.town.1`: I'm not from here. My town had a tower full of Chimecho, and every evening at dusk, they sang.
- `act2.well.town.2`: When I was small, I went away for one day. When I came home, there was only a meadow. Everyone said there had never been a town there at all.
- `act2.well.town.3`: Everyone forgot it? The whole town?
- `act2.well.town.4`: Everyone but me. Every name. Every door. The song at dusk. I'm the only one left who remembers any of it.
- `act2.well.bell.2`: This is from that tower. It's mine. Someone small's. I rang it here, the night I wished. It hasn't rung since.
- `act2.well.wish.1`: What did you wish for?
- `act2.well.wish.2`: I was so tired of remembering by myself. I leaned over the water, and I rang the bell, and I said it: "Please. Somebody. Remember with me."
- `act2.well.wish.3`: The water moved. And the next morning, there was someone on the beach with no memories at all. You. That was day one.
- `act2.well.wish.4`: And crossing costs. Rayquaza said so. Uxie said so.
- `act2.well.wish.5`: It cost everything that tied you to your world. Your home. Everyone who knew you. I asked for someone to remember with, and it took everything you had to remember.
- `act2.well.wish.6`: Is that why you count the days?
- `act2.well.wish.7`: Every day since the beach is a day you'd have had at home. I count them so I never pretend it was nothing.
- `act2.well.ask`: If I could go back to that night, I keep thinking… I wouldn't wish. You'd still have your memories. You'd be home.
- `act2.well.ask-opt.unwish`: Don't you dare un-wish me.
- `act2.well.ask-opt.met`: Then I'd never have met you.
- `act2.well.ask-opt.sit`: (Sit down next to them.)
- `act2.well.reply.unwish.1`: (a laugh that comes out wet) …Okay. Okay. I won't.
- `act2.well.reply.met.1`: …I know. Every way I think about it, that's where it breaks. You're in all of it.
- `act2.well.reply.sit.1`: You sit down next to {{partner}} on the cold stone. The well breathes up at you both.
- `act2.well.reply.sit.2`: …Yeah.
- `act2.well.close.2`: I don't want to go back. I want to keep all of it. Even this part. Is that awful?
- `act2.well.close.2b`: No. It's not awful.
- `act2.well.close.3`: …Day fifty-one, by the way. I'm still counting. I think I'm counting something different now.
- `act2.well.close.4`: The bell, in {{partner}}'s paw, does not ring. You look at it anyway.

**The act card (§3.6) and the Story page**

- `campaign.act2.card.moment.1`: The sky told the sea and the land to stop.
- `campaign.act2.card.moment.2`: Jirachi went home to sleep, and you waved.
- `campaign.act2.card.moment.3`: At the old well, you learned who wished.
- `campaign.act2.card.title`: Act 2: The Toll

**The Old Well's Charter row (Persian's register)**

- `square.oldwell.hint`: A well? In my square? There is no well. There is a gray patch of cobbles behind the crossroads stone that I have been meaning to have looked at. …I should have it looked at.
- `square.oldwell.name`: The Old Well
- `square.oldwell.notice`: NOTICE: The Old Well behind the crossroads stone has been entered in the Charter. Water rights are filed with the bank, under W. Please do not wish into it. (Signed, Persian.)
- `square.oldwell.open`: The Old Well, behind the crossroads stone. Water rights filed under W. The water is very cold and very deep, and it is mine. Well. The town's. Mostly mine.

**A2-5e, the epilogue (added 2026-11-03, `act2-epilogue.campaign.ts`).**
The doc's lines are verbatim where it has them (Ampharos's "Thank you for
the years…", Lanturn's "…Write me a letter about it."); the rest is new,
to the voice sheets. The Kecleon dinner pays off Jirachi's day 2.

*The Kecleon brothers' dinner (`hub-world/act2-kecleon-dinner.ts`)*

- `act2.epilogue.dinner.kecleon.1`: Dinner. Eighty… no. Free. …Free.
- `act2.epilogue.dinner.kecleon.2`: Nobody asked for an apology. …Nobody.
- `act2.epilogue.dinner.kecleon.3`: You still overthink the TMs.
- `act2.epilogue.dinner.kecleon.4`: A TM? Go to my brother. He's better at those. …Better.
- `act2.epilogue.dinner.meal.1`: They eat. They argue about Oran Berries for the whole meal, quietly, which the square has never heard before.
- `act2.epilogue.dinner.morning.1`: Next morning, both counters open. A customer asks the green Kecleon for a TM, and he points one counter over, out loud.
- `act2.epilogue.dinner.open.1`: Dusk in the square. In front of the brothers' stall, where the queue usually forms, somebody has put out one table and two chairs.
- `act2.epilogue.dinner.partner.1`: (watching the two counters) Jirachi was right. Doors that size, you open yourself.
- `act2.epilogue.dinner.persian.1`: And the Old Well's water rights. Filed under W. …Yes. I thought of that myself.
- `act2.epilogue.dinner.tmshop.1`: A table is a decision. I'm sitting down. That is not an apology.
- `act2.epilogue.dinner.tmshop.2`: You still undersell the berries.

*The Kecleon board quest, `kecleon-messages` (`story-quests.ts`, added
2026-12-14, #6490; for review).* Two story quests on the square's board,
written to the voice sheets: the green brother echoes himself ("Free.
…Free."), the purple one calls things decisions, and each thinks out loud
once. The green brother (provisions) sends first, to the purple one (TMs)
on a buying trip up Mt. Thunder; the reply goes back to the green one,
foraging in Tiny Woods so as not to be at the stall when his brother came
home. Neither has to speak first. The "Thursday" is the dinner Act 3's
"Same time Thursday?" (doc 70 A3-0a) looks back on. Under `story.quest.`:

- `kecleon-messages-out` ("A Message for My Brother"): deliver an Apple to
  the purple Kecleon on Mt. Thunder B4F.
  - `intro.1`: Green Kecleon: "My brother has gone up Mt. Thunder to buy TMs. He went round by the bank, so as not to pass my counter."
  - `intro.2`: Green Kecleon: "Take him an Apple. Tell him… Thursday. Dinner. Free. …Free. (Don't say it was my idea. Say it was the stall's.)"
  - `outro.1`: On the mountain, the purple Kecleon turns the Apple over twice, then wraps it the way he wraps a TM.
  - `outro.2`: Purple Kecleon: "Thursday. He has never once named a day. A day is a decision. …I'll think about it at my counter. That's where I think."
- `kecleon-messages-back` ("The Reply"): deliver an Oran Berry to the green
  Kecleon on Tiny Woods B2F. Claiming it records `quest.kecleon-messages`.
  - `intro.1`: Purple Kecleon: "I came home and my brother went out. Tiny Woods, picking Oran Berries. He picks berries when he's nervous."
  - `intro.2`: Purple Kecleon: "Take him an Oran Berry. Tell him yes. Tell him I'll bring the spicy apples. …No. Just the yes."
  - `outro.1`: In Tiny Woods, the green Kecleon holds the Oran Berry up to the light, says it is bruised, and keeps it anyway.
  - `outro.2`: Green Kecleon: "Yes. He said yes. …Yes. I'll need a second chair. And a table. Do I own a table?"

*Ampharos goes to Saltlight (`district/act2-saltlight-epilogue.ts`)*

- `act2.epilogue.saltlight.ampharos.1`: …I'll get there. I did get here. That was the first part.
- `act2.epilogue.saltlight.ampharos.2`: I brought the old wick. From the guild's first lamp. I kept it, slowly.
- `act2.epilogue.saltlight.ampharos.3`: Thank you for the years. All of them. Even the loud ones.
- `act2.epilogue.saltlight.bell.1`: The second bell rings across the water. The lamp stays lit.
- `act2.epilogue.saltlight.close.1`: Ampharos walks home in the dark, slowly, with the light at his back. The lighthouse burns all night for the first time, and every night after.
- `act2.epilogue.saltlight.lanturn.1`: You walked here. You never walk. You write.
- `act2.epilogue.saltlight.lanturn.2`: …It's holding.
- `act2.epilogue.saltlight.lanturn.3`: …Write me a letter about it.
- `act2.epilogue.saltlight.lit.1`: They light it the way they used to: one holds the glass, one strikes the match. Neither says whose turn it is.
- `act2.epilogue.saltlight.open.1`: Dusk at Saltlight. Ampharos came up the coast road on foot, the whole way, carrying a lamp he did not need to bring.
- `act2.epilogue.saltlight.open.2`: Lanturn is at the top of the lighthouse already, as every evening, with the matches.
- `act2.epilogue.saltlight.partner.1`: (looking up the coast) They didn't fix it. …It stayed lit anyway.

*The epilogue on the Story page, and the square's nudge*

- `campaign.act2-epilogue.name`: The Toll: Epilogue
- `campaign.act2-epilogue.blurb`: After the well, the town gets on with things. Two counters, one table, one lighthouse.
- `campaign.nudge.saltlight-epilogue`: Ampharos left the guild early tonight. Somebody saw him on the coast road, carrying a lamp.

### §2.7b The owner's Act 2 dialogue notes (#5072 R46 to R52, 2026-11-29)

The owner played Act 2 through the story browser and asked for the same
things in seven scenes: keep the voices, take time over the emotional
beats, remind the player what they need, and say more, not less, as the
plot nears its turn. What changed, scene by scene (the lines are in the
lists above where a scene has one, and here where it does not):

- **R46, A2-0b Team Alakazam** (`act2-square-cutscenes.ts`). The banter
  stays (Charizard carrying Tyranitar, the spoon, "ONE time!"). Alakazam
  now speaks to the hero's team from his first haiku, the Partner asks if
  they really flew all night to see them, and he says why: to see who made
  the sea sing, and to give the two of them a task. The hero says the two
  places back, and the Charter's new row is said plainly after they leave.
  Alakazam's three new boxes are haiku in all three packs (doc 13, cast
  voice notes); the scene's other new lines are English, as the rest of
  its non-Alakazam lines are.
- `act2.alakazam.1`: (to you and {{partner}}, not to his team) / Hm. You two. The guild's. / The sea answered you last night. / It had not, till you.
- `act2.alakazam.2`: We felt it from two regions away. Boss made us fly all night, just to get a look at you.
- `act2.alakazam.3`: I don't fly.
- `act2.alakazam.4`: He made ME fly through the night. With HIM on my back.
- `act2.alakazam.4b`: Wait. You flew all night… to see US?
- `act2.alakazam.4c`: To see who did it. / The sea does not sing for just / anyone. It sang.
- `act2.alakazam.5`: (turning a spoon over, not looking up) / Hm. I keep a map / of where the quiet spreads to. / Eleven years now.
- `act2.alakazam.6`: Then, last night, a piece / went the other way. The first / time it ever has.
- `act2.alakazam.6b`: …I had to redraw / a coastline. I do not like / redrawing coastlines.
- `act2.alakazam.7`: He's thrilled. This is him thrilled.
- `act2.alakazam.7b`: (turning back to you) / So. You two, a task. / The map is moving at last. / I need eyes on it.
- `act2.alakazam.8`: On Mt. Faraway, / there are wings no one has seen / in a whole lifetime.
- `act2.alakazam.8b`: The Spine of the Sky: / its weather has not agreed / with itself all month.
- `act2.alakazam.9`: I would go myself. / But someone must watch the sea. / Charizard? Seasick.
- `act2.alakazam.10`: ONE time!
- `act2.alakazam.11`: Go, then. See for me. / Report back when you are done. / Use full sentences.
- `act2.alakazam.11b`: Mt. Faraway, then the Spine of the Sky. We'll report back. In full sentences.
- `act2.alakazam.after.1`: When they have gone, there is something new on the town's Charter: The Old Well: Forgotten. "Nobody draws water there. Nobody remembers why."
- `act2.alakazam.after.2`: {{partner}} reads every row on the Charter but that one.
- **R47, Regice** (Aegis Caves, `REGICE_FIRST`). The team no longer asks
  about "a book" as if a legend were nothing: the narrator sets the
  chamber, the Partner whispers that the old stories were true, and the
  hero asks what Regice can be reading on a bare wall, which is how the
  dots become words.
- `keeper.regice.first.intro.1`: The last chamber of the ice cave is very cold and very quiet. Rows of little bumps cover the walls. In front of them stands a Pokémon made of ice, seven dots glowing on its face.
- `keeper.regice.first.intro.2`: (in a whisper) That's Regice. From the old stories. The ones nobody believes… It's real. It's RIGHT THERE.
- `keeper.regice.first.intro.3`: Shh.
- `keeper.regice.first.intro.4`: Tink… tink. I am reading. The ice is reading too. You are breathing on the wall.
- `keeper.regice.first.intro.5`: (quietly) Reading? There's no book. There's just… bumps in the ice.
- `keeper.regice.first.intro.6`: They are not bumps. They are WORDS. Dots, to be read by touch, in the dark. Somebody wrote this wall long before the ice came. Shh.
- `keeper.regice.first.intro.7`: Somebody wrote a whole wall… and a legend has been guarding it all this time? What does it say?
- `keeper.regice.first.cipher.1`: An old Claydol came through and read my line out loud. STAND APART. Out LOUD. In a reading room.
- `keeper.regice.first.intro.8`: (My line says to stand apart. So I stand apart. I have been standing apart for so long I forgot to ask from what.)
- **R48, A2-3e Rayquaza.** Swablu and Chime are explained in the scene.
  Swablu (the Skyreach Steps pilgrim) is named by the narrator and says it
  followed the team up. Chime is the guest who joined on floor 1
  (`CHIME_SKY_TOWER_GUEST`); when it did, the narrator names it at the
  team's side and it speaks. A story-browser jump straight to the boss
  floor skips the floor-1 join, so Chime's lines play only when the join
  really happened.
- **R49, A2-4c Jirachi's bed.** The hero asks: about the Old Well (the
  Charter's row), and whether "something walked through" means them. Jirachi
  hands the answer to the Partner, who asks for the moment to be about
  Jirachi, and outside the cave the hero asks whether it is about Jirachi or
  the well ("Both.").
- **R50, Deoxys** (Meteor Cave, optional). The hole and the changing sky
  now mean something: its home star has gone quiet, and others with it,
  which the Partner names as the Silence reaching the sky, and Deoxys sends
  the team up the tower to Rayquaza (Meteor Cave is one of Sky Tower's
  three routes). All three packs. The phased fight's lines are stream C's
  (R82) and did not change.
- `keeper.deoxys.first.intro.5`: (a hum that changes pitch) I fell through that hole in the ceiling, on my way home. Home is a green star, low in the sky. Every night I look up through the hole for it. It isn't there.
- `keeper.deoxys.first.intro.6`: A star can't just stop being there.
- `keeper.deoxys.first.intro.7`: That is what I said! And yet, every night, a few more lights are missing. Not fallen. Not burned out. Just quiet, as if nobody were holding on to them any more.
- `keeper.deoxys.first.intro.8`: Going quiet, like nobody remembers them… That's the silence. It's reached the sky?
- `keeper.deoxys.first.intro.9`: You have a word for it. I only had a number, and it keeps going up. The great green one on the tower above these mountains watches the sky. It would know more than I do.
- `keeper.deoxys.first.outro.2`: If you see my green star some night, low in the sky, tell me which way you were facing. And if you learn what is eating the lights, tell me that first.
- `keeper.deoxys.first.after.2`: …Stars going quiet, too. Whatever the silence is, it's a lot bigger than our town.
- **R51, the lead-up to the well.** It existed only in pieces: the hill
  (A1-6, whose bell lines at the well played only for `ask`), Jirachi's day
  6 and Mesprit's confession, and a story-browser jump to the well skips all
  of them. Day 6 now says plainly what the Partner wants and why (the
  hero's memories, "because of me"), and the Partner tells the dozing star
  they know who opened the door. The well itself now begins from Mesprit's
  lake for every player, with the hill's bell asked (`bell.1`) or not
  (`bell.quiet.1`). No beat was added.
- `act2.jirachi.day6.1`: Jirachi? Are you awake?
- `act2.jirachi.day6.2`: Mm. A little. Fwaah. Your bell's quiet tonight.
- `act2.jirachi.day6.3`: Could you give my friend back their memories? Everything from before the beach? They lost all of it, and it's… it's because of me.
- `act2.jirachi.day6.4`: Shh. That's a door. A big one. I know what's on the other side of big doors.
- `act2.jirachi.day6.5`: …Somebody here opened one before. Not long ago. Hm. Who was it…
- `act2.jirachi.day6.6`: I'll remember tomorrow. I always remember tomorrow.
- `act2.jirachi.day6.7`: …Okay.
- `act2.jirachi.day6.8`: (very quietly, as Jirachi nods off) …I know who it was. I'll tell them. I will. Just not yet.
- **R52, A2-5d the well.** More back and forth: the town that went quiet
  (doc 13 §2), the night of the wish and its cost, each told to a
  question from the hero, before the Partner's question. Each of the three
  replies has its own answer now, and the close ends on the day count
  meaning something different. `close.1` ("…Yeah.") became the sit
  reply's `reply.sit.2`.

### §2.7c The owner's Act 2 review: the team asks, the hero thinks, the toll lands (2026-11-29)

The owner, playing Act 2 in the story browser on 2026.11.29+1c3040c:
Latios "says he doesn't want to forget the mountain he's on and battles
us", with no word on why, and no Latias although she had agreed to come;
the heroes never ask a legendary about anything strange it does; Pikachu
speaks to the hero in Mesprit's outro and that was not obvious; the hero
"could have thoughts for themselves", and should not validate the
Partner every time; and at the end of The Toll the Partner should be
shocked, not calm. Seen in the browser first: the story browser plays
Latios with no `latias-home` answer, so the stay branch, and the summit
had the hero, the Partner and Chime, no Latias and no reason given.

What changed, scene by scene. Old lines are quoted before the arrow;
"new" lines did not exist. No music changed (ticket #5206), nor any Act 1
scene (#5205).

**The thought line** (doc 14 §4a). A new way to show the hero's own mind:
`StoryLine.thought`, drawn slanted behind a dotted rule with the tag
"<name>, thinking", in brackets in the pack. Act 2 uses eight.

**A2-2b, Latias** (`LATIAS_FIRST`). At the café she was going "whatever he
said"; now the Partner holds her to it before her question, she says why
she wavers, and the hero thinks before the team answers. Stay: the Partner
asks if she is sure, and she says why she stays. Come: she says where she
will be, since she is not in the party on the way up.
- `outro.1b` (Partner, new): Then why do you look so worried? At the café you said you were going up there, whatever he said.
- `outro.1c` (Latias, new): I did say that. Then I watched you fight, and I thought about what's up there. It was strong enough to keep HIM.
- `outro.3` (hero, thought, new): (She's asking us. Not her brother, not herself. Whatever we say, she'll do it.)
- `reply.stay.1b` (Partner, new): Are you sure? At the café you were ready to fly up there alone.
- `reply.stay.1c` (Latias, new): I'm sure he asked me to stay. That's the one thing about that mountain I'm sure of.
- `reply.come.3`: "I'll be right behind you, all the way to the top." → But I can't walk the mountain's paths with you. On the wing I'd fly straight into the gray. So I'll wait at its edge, at the very top, and we go in together. Don't be long!

**A2-2d, Latios** (`LATIOS_FIRST`). The gray said in plain words; Latias's
arrival (come) or absence (stay) explained; the hero thinks, then asks why
he fights, and he answers; after the fight the Partner asks why the
mountain stayed, and the answer is what the team takes away about the
gray, which lands on the Partner harder than on the hero.
- `intro.1`: "…Not snow gray. Forgetting gray. In the middle of it, Latios, holding it back." → The summit of the Northern Range is gray. Not snow gray: forgetting gray. In the middle of it is Latios, holding it back.
- `intro.1b` (Partner, new): It's like the gray patches in town. When everyone forgets a place, it fades… and then one day it's just not there.
- `come.0` (narrator, new): Latias sweeps in from the edge of the gray, where she said she'd wait for you.
- `stay.2`: "She's home. She's keeping a cup poured for you." → She's home. She wanted to come, but you asked her to stay, so she stayed. She's keeping a cup poured for you.
- `intro.6` (hero, thought, new): (Make him? Latias sent us to bring him home, not to fight him.)
- `intro.7` (hero, new): Why are you fighting us? Latias sent us. We came to help you!
- `intro.8` (Latios, new): Because I can't stop on my own. I've held this mountain so long, my mind won't open its grip. Knock me loose.
- `intro.9` (Latios, new): And if you're strong enough to do that… then maybe I'm not the only one who can hold it.
- `outro.3` (Partner, new): Why is it still here? You said if you stopped thinking about it, it'd be gone.
- `outro.4` (Latios, new): I thought I was the only one holding it. I wasn't, any more. You walked every path of it to get up here. It's in your heads now too.
- `outro.5` (Latios, new): The gray takes a place nobody holds on to. Held by one, it hangs by a thread. Held by more than one, it stays.
- `outro.6` (hero, thought, new): ({{partner}} has gone very still. Like that meant a lot more to them than it did to me.)
- `outro.7` (Partner, new): (quietly) …More than one. So you don't beat the gray by holding on harder. You beat it by not holding on alone.

**The team asks** (one question and its answer where a legendary does
something strange; voices kept):
- Ho-Oh: already asked in #2035 (`outro.decide.2`, Partner: "Why do you keep it burning?", and Ho-Oh's answer), so this pass adds none; its own `outro.2b`/`2c` were dropped in the merge as a second asking of the same thing.
- Kyogre, `challenge.2` (Partner, new): Wait, we don't want your half of anything! Why fight us? / `challenge.3` (Kyogre, new): Hroom. Everyone who comes to the shore leans one way. A fight shows me which. …I'll ask you after.
- Groudon, `challenge.2` (hero, new): Why does everything on this coast want to fight? / `challenge.3` (Groudon, new): Because the water fights me every day. GRAH. I forgot how to do anything else.
- Rayquaza, `challenge.1b` (Partner, new): Why do we have to fight you? We only came to ask about the silence! / `challenge.1c` (Rayquaza, new): Hrah! Because whatever's eating the sky won't ask nicely either. Can't stand up to me, can't stand up to that.
- Uxie, `intro.4b` (Partner, new): You forgot something? I didn't think Keepers could forget. / `intro.4c` (Uxie, new): Mm. Neither did I. One: I don't like it. Two: I'll be watching the shelves more closely.
- Azelf, `outro.1b` (hero, new): Why ask me that at all? I'm already here. I can't un-cross. / `outro.1c` (Azelf, new): Hah. Not for now. For later. One day you'll have to answer it again, with your eyes open. Now you've heard it once.

**A2-5b, Mesprit's outro** (`MESPRIT_FIRST`). The Partner turns from
Mesprit to the hero (`{ face: 'partner', to: 'hero' }`) and names them,
the hero turns back, and the hero's thought answers first. The
confession says "human" and "You." out loud. After it, a second thought
finds no anger, which is what the reply is made of.
- `outro.1b` (Partner, new): (turning to you) {{player}}. Not Mesprit. You. This part is for you.
- `outro.1c` (hero, thought, new): ({{partner}} won't look up from the water. Whatever this is, they've been carrying it since the beach.)
- `outro.3`: "…And the water moved. And then there was someone on the beach." → At the old well. I asked for somebody, anybody, to remember my town with me. And the water moved. And the next morning, there was someone on the beach. You.
- `outro.4`: "It cost you everything you were. Because of me." → You weren't a Pokémon before, {{player}}. You were human, from a whole other world. And crossing over cost you everything you were. Because of me.
- `outro.6` (hero, thought, new): (Human. A whole world, and I can't remember one thing about it. I should be angry. …Why can't I find it?)

**A2-5d, the old well: the toll lands** (`act2-well-cutscene.ts`). The
Partner no longer explains the cost calmly. A wrong first reaction (it was
only memories, and memories come back), the hero saying what the ties were,
a held silence (the Partner looks down at the water, a "…" over them), a
"…" in the Stunned face, a sentence that breaks off, the hero's own doubt,
and only then the understanding, in tears. The un-wish is its own line, so
the hero's thought (part of them wants to say yes) comes before the reply,
and the close no longer has the hero simply reassure the Partner. The
"you go home" half of Uxie's rule stays Act 4's (A4-1b, "I knew. Uxie said.
I just didn't… I didn't KNOW.").
- `wish.4`: "And crossing costs. Rayquaza said so. Uxie said so." → And crossing costs. Rayquaza said so. Uxie said it costs everything that ties you to your old world.
- `wish.4b` (Partner, new): Everything? No. Uxie meant your memories. Just memories. Memories can come back, Jirachi said there are doors, we just have to…
- `wish.4c` (hero, new): My home. Everyone who knew me. Every one of them is a memory I don't have.
- (a held silence: the Partner looks down, "…" over them)
- `wish.4d` (Partner, Stunned, new): …
- `wish.4e` (Partner, new): I didn't ask for that. I only asked for someone to remember WITH. I never asked for it to take your whole…
- `wish.4f` (hero, thought, new): ({{partner}}'s paws are shaking on the stone. I should tell them it's all right. I don't know if it is.)
- `wish.5`: "It cost everything that tied you to your world. Your home. Everyone who knew you. I asked for someone to remember with, and it took everything you had to remember." → …It took everything you had to remember. So I'd have someone to remember with. That's what I did.
- `wish.7`: "Every day since the beach is a day you'd have had at home. I count them so I never pretend it was nothing." → (wiping their eyes) I've counted every day since the beach. I think part of me knew. I counted so I'd never pretend it was nothing.
- `unwish.1` (Partner, new; the old prompt's words): If I could go back to that night, I keep thinking… I wouldn't wish. You'd still have your memories. You'd be home.
- `unwish.2` (hero, thought, new): (Un-wish me. Part of me wants to let them. I'd know my own name. I'd be home. …And I'd never have known {{partner}} at all.)
- `ask` (the `well-reply` prompt; its options unchanged): "If I could go back to that night, I keep thinking… I wouldn't wish. You'd still have your memories. You'd be home." → …Would you want me to? Tell me the truth.
- `close.2b`: "No. It's not awful." → …A little. Part of me is still angry about the beach. But I want to keep it too.
- `close.3`: "…Day fifty-one, by the way. I'm still counting. I think I'm counting something different now." → (a wet laugh) …A little. Okay. I can carry a little. …Day fifty-one, by the way. I'm still counting. I think I'm counting something different now.

The English is the language of record; es and ja carry none of these
scenes yet, so only the box's "thinking" label went into all three packs.
`keeper-scenes.act2.spec.ts`, `keeper-scenes.latias.spec.ts`,
`square-old-well.spec.ts` and `story-thought-render.spec.ts` pin it.

### §2.8 Act 2's sound and light

| Scene | Time of day | Ambience (ElevenLabs, §3.3) | Music |
|---|---|---|---|
| Morning After | dawn | waves at the Landing (new), gulls | none, then the square's |
| Saltlight | dusk | surf on shingle, lighthouse mechanism | existing calm theme |
| Ho-Oh | day | fire on ash, wind dropping, embers | silence, then Lugia's grief theme reprised |
| Rascal heist | night | rain on roof tiles | none |
| Northern Range | day | high wind, then a wash of silence (graypatch) | cut dead in the patch |
| Two weathers | by game day | heavy rain / heat shimmer, cicadas | square theme |
| The Clash | dusk | rolling thunder, quake rumble, sea surge | none, then a roar |
| Sky Tower | day | high-altitude wind | existing Sky Tower |
| Festival | evening | water lapping, paper lanterns, crowd murmur | quiet festival theme (license check) |
| Lakes | any | still water, a single drip, insects | none until the speech |
| The Well | night | crickets, a drip far below | none |

### §2.9 Ripples, choices and what reads them

| Choice | Where | Read by |
|---|---|---|
| `raikou-wait` (Act 1) | Lightning Field | Raikou revisit; Ho-Oh scene (Raikou arrives) |
| `entei-fire` (Act 1) | Deep Dark Crater | Entei revisit; Ho-Oh's line about fire |
| `zapdos-quiet` (Act 1) | Mt. Thunder | Rayquaza's line about fear (one variant) |
| `faraway-ember` | Ho-Oh | Act 4: if taken, Ho-Oh's cracked bell hangs at the Old Well in the epilogue. Only the Partner's bell rings at the farewell |
| `bell-response` (Act 1, shipped) | the hill | A2-5d: on "ask", the Partner keeps the Act 1 promise and tells whose bell it is ("someone small's") at the well |
| `mt-blaze-quarrel` (Act 1) | Mt. Blaze | Articuno's revisit; Rayquaza's line about who shouts loudest |
| `bidoof-savings` (Act 1) | Tiny Woods | Act 4 Festival #2 (the "THE NICE ONE" lantern) |
| `darkrai-verdict` (Act 3) | Dark Crater (doc 70 A3-5b) | Act 4: Darkrai keeps the Chasm's gate dark or lit for the descent |
| `nib-nickname` (Act 3) | Nib's loss | Act 4 epilogue line |
| `loyal-mercy` (Act 4) | the Loyal Three | the finale's waves |
| `latias-home` | Pitfall Valley | Northern Range; the café; Team Log |
| `rascal-report` | the heist | Act 3 Nib scene; Magnemite's file |
| `shore-side` | Kyogre/Groudon | the second Keeper; Rayquaza |
| `blank-lantern` | Festival | Act 4 festival #2 (doc 13 §8) |
| `confession-reply` | Mesprit | Act 4 finale (the Partner quotes it) |
| **Vow 1** | Azelf | Pecharunt, verbatim; Team Log |
| `well-reply` | the Well | Act 3 Dialga refusal (which line the Partner remembers) |
| `kecleon-messages` | the Kecleon board quest | the brothers' dinner (Act 2 epilogue); their Act 3 chatter |
| Chime's guest runs | Northern Range, Sky Tower | Act 3 betrayal: Chime quotes what the team said on those runs |
| `refusal` (Act 3) | Dialga's door (doc 70 A3-2a) | Act 4: the Partner says their own words back to Pecharunt |
| `chime-verdict` (Act 3) | the Chime fight (doc 70 A3-3d) | Act 4 epilogue, when Chime returns its bell |
| `yveltal-question` (Act 3) | Giratina (doc 70 A3-4d) | the grief talk; Calyrex's vision (doc 71 A4-1b) |
| **Vow 2** (Act 3) | Arceus (doc 70 A3-6a) | Calyrex's vision; Team Log |
| `north-dragon` (Act 3) | the Observatory (doc 70 A3-7a) | Charizard's letter; Kyurem |
| `alakazam-charter` (Act 3, optional) | the board (doc 70 §10.1) | the hill, mid-credits (doc 71 A4-6b) |
| `crossing-reply` (Act 4) | Calyrex (doc 71 A4-1b) | the Partner's reply; Team Log |
| **Vow 3** (Act 4) | the farewell (doc 71 A4-5d) | the return's first words; Team Log |
| `chime-post` (Act 4) | the epilogue (doc 71 A4-7b) | Zangoose's line |

### §2.10 Voice sheets: every Keeper sounds like someone

Owner (§0.1): the legendaries all sounded alike, a shared oracle voice,
every line a revelation. The rules for every Keeper line from now on:

1. **A signature sound**, written into the line in italics, used the way
   One Piece uses a character's laugh: once or twice a scene, never every
   line. It is a text tic, not audio (move SFX are out of scope), so it
   costs nothing and survives translation.
2. **A want and a habit.** Each Keeper wants something today, and has one
   habit of speech (Ho-Oh gives tours of a building that is not there;
   Uxie numbers its points and loses count).
3. **Thinking out loud.** At least one line per scene where the Keeper
   works something out, changes its mind, or says something half to
   itself in parentheses. Foreshadowing goes here, as a puzzle the Keeper
   has not solved yet, not as a pronouncement.
4. **At most one revelation per scene.** Everything else is small talk,
   jokes, irritation, kindness. The big line lands because the others
   don't try to.
5. **No two Keepers share a cadence.** Read a line with the name hidden;
   the speaker should be guessable.

| Keeper | Sound | Voice | Want | Habit |
|---|---|---|---|---|
| Lugia (Act 1) | _(a low hum)_ | grieving, formal, kind | for the sea to be heard | sings when it can't say |
| Zapdos (Act 1) | _Kzzt!_ | loud, braggy, scared underneath | to be the brave one | interrupts itself |
| Ho-Oh | _Kshaaa…_ | grand, old-fashioned, house-proud | to keep the tower | gives tours of the ruin |
| Raikou | _Grrf._ | short, loyal, restless | an order to follow | answers before you finish |
| Entei | _(a long exhale of smoke)_ | solemn, slow | to be worth the fire | weighs every word aloud |
| Suicune | _(water, softly)_ | calm, a little smug | for things to settle | finishes your sentences |
| Kyogre | _Hrooooom…_ | slow, rolling, sulky | the sea back where it was | trails off mid-thought |
| Groudon | _GRAH._ | short, stompy, stubborn | to win | says "TYPICAL" |
| Rayquaza | _Hrrrah. / Hrah-hah-hah!_ | impatient, proud, accidentally funny | to be left alone, and for things to make sense | thinks out loud, then denies it |
| Latias | _(a happy trill)_ | chatty, nervous, brave by accident | her brother back | asks two questions at once |
| Latios | _(a clipped breath)_ | clipped, protective | his sister safe | says "Don't." first |
| Jirachi | _Fwaaah…_ | sleepy child with very old eyes | five more minutes | drifts off mid-sentence |
| Celebi | _(a giggle from nowhere)_ | bright, too bright | to not talk about the future | uses the wrong tense |
| Uxie | _Mm._ | dry, precise, eyes shut | for nothing to be lost | numbers its points, loses count |
| Mesprit | _Tee-hee._ | warm, teasing aunt | for people to say the thing | notices what you're hiding |
| Azelf | _Hah._ | blunt, brave | an honest answer | asks once, then waits |
| Mewtwo (Act 1) | _…_ | cold, testing, secretly curious | to be surprised | sets homework |
| Chime (not a Keeper) | _(a soft chime, only when nervous)_ | warm, funny, too helpful | to be forgiven | offers to fix things |

Act 1's Keeper scenes (shipped) get a pass against these rules when Act 2
lands; the sheet is the reference for the dev story board's reviews.

---

## §3 What Act 2 needs built

### §3.1 Shipped today alongside this doc (Act 1, 2026-11-03)

- The **Keeper scene** engine (`keeper-scene.ts`): moods, conditional lines,
  one choice, recognition on revisit. Zapdos, Raikou, Entei and Suicune
  have first scenes; Mew's fight path has its own outro; every Act 1 Keeper
  recognizes the team on revisit. The template now only plays for Keepers
  with nothing written (one box of dots each way) and Bidoof's first fight
  (unchanged, the joke).
- Team Alakazam's "SPREADS?!" beat and the guest-book line; Mewtwo trimmed.
- The real graypatch desaturation (Mt. Thunder's room is now on the way to
  the stairs; the Tiny Woods memory room and Whiscash's pond are gray until
  healed).
- No em dashes in any language pack, with a spec that keeps it that way.

### §3.2 Needed for Act 2

1. **The Act 2 campaign module** (`act2.campaign.ts`), gated on
   `act1.complete`, with the movement gates in §2.0.
2. **Region maps**: Saltlight and Skyreach Steps as `DistrictScene`
   descriptors (§5), each a Zosma world room.
3. **Two-Keeper staging** in the dungeon (an interrupting Keeper: Raikou at
   Faraway, Lugia's cameo) and the **Clash cutscene** reusing the title
   screen's Groudon, Kyogre and Rayquaza animations.
4. **Weather-by-day override** for the square during Movement 3.
5. **Jirachi's Week**: seven day-scenes, each unlocked on the next game
   day (`ServerClock`, local fallback, §3.7) or after a full dungeon clear,
   except the festival (§2.6), a gate banner, Jirachi asleep on
   the crossroads stone between scenes, and Jirachi as a sleeping guest
   ally in Wish Cave.
5a. **Chime** as a guest ally on two runs, and its clue lines.
5b. **The heist chase floor** (3 floors, the town's back lanes at night)
   and the Team Rascal three-boss fight.
5c. **Townsfolk arcs**: the Kecleon board quest (`kecleon-messages`) and
   the Ampharos-at-Saltlight epilogue.
6. **The festival scene helper** (doc 61 §5 item 18) and pond lanterns.
7. **The Old Well** POI in the square, gray until Movement 4.
8. **The Vow UI and the Team Log story page** (doc 61 §5 item 17).
9. **Team Rascal** sprites and the heist scene.
10. **Act-complete card and the story journal** (§3.6).

**Built 2026-11-03 (Movements 0 to 2, dev story slot):** every beat of
Movements 0, 1 and 2 plays. Files: `act2-square-cutscenes.ts` (A2-0b, the
heist, the chase offer), `act2-landing-cutscenes.ts` (A2-0a, A2-1a),
`act2-cafe-cutscene.ts` (A2-2a), `keeper-scenes.act2.ts` (Ho-Oh, Celebi,
Latias, Latios, Team Rascal; the engine gained a cast with `enter`/`leave`
directions, `outroChoice`, an `all` condition, the `unseen` mood and a
graypatch `wash`), `story-runs.config.ts` (the Back Lanes),
`story-guests.ts` (Chime on Northern Range) and the shared staging kit
`base/story-staging.ts` (line tables, dawn/dusk/night tint, rain, a black
screen with a flare). What is still missing (each under Open items):

- **Done (item 2, R85, 2026-11-28): A2-1a on the Saltlight map.** The
  beat's home is still the Landing, the visit after the sea sound, which
  now hands it to `SaltlightScene` (`region/region-story-handoff.ts`,
  `saltlight-region-cutscenes.ts`): the region plays it with Lanturn
  keeping the lighthouse, and the player goes back to the Landing after.
  While the region's own painting does not load, the Landing tells it over
  the `saltlight-dusk` painting as before. The line table
  (`ACT2_LANDING_LINES.saltlight`) carried over.
- **Done (item 5b, art pass 2, 2026-11-04): the back lanes' own look.**
  The chase wears `BackLanes`, a night tileset composed into the DTEF
  layout from PixelLab textures (rooftops for walls, lit house fronts where
  a wall meets the lane, wet cobbles, a canal for the secondary terrain;
  `~/pokemon-assets/pipeline/pixellab/art2/dtef.py`). Until it is on the CDN
  the run falls back to ConcealedRuins (`StoryRunDef.fallbackTileset`).
- **Done (item 5b, #6488, 2026-12-15): party story runs.** A party can start,
  follow and get credit for a story run (part 1, 2026-12-14), and both doors
  are open to it (part 2): the square's chase and climb offers ask a party
  the same choice they ask a player alone, and the Dungeon Gate's Story tab
  starts a waiting story run for a party. The run's starter is the story
  host (§3.8), so its save drives the boss scene. The Partner's old "that
  chase is ours" and "just us two" lines are gone, with their keys. The
  gate's story-run detail says only what still holds: no rescue requests.
- **Done (item 5b, #6489, 2026-12-13): the fight's tells.** Each crew member
  of the Back Lanes run carries a `tell` (`story-runs.config.ts`), played by
  the boss floor (`lib/boss/crew-tells.ts`): Zangoose says one of four
  apologies in the dungeon log after every strike that lands a hit on the
  team, Sableye one of four brags the same way (each member's lines in
  turn, no RNG), and Nib never targets the Partner and never fires a move
  that would catch them (`DungeonEntity.spares`, read by the enemy AI's
  target search and its friendly-fire check). The lines are
  `dungeon.log.boss.tell.*`, in all three packs.
- **Done (item 3, #6489, 2026-12-13): Latios's harder or easier fight by
  `latias-home`.** The row's `hpByChoice` (`boss-encounters.config.ts`)
  brings Latios in with `BALANCE.latiasHomeHpScale` of his HP: 1.2 when
  Latias stayed home (he holds the mountain alone), 0.8 when she came (she
  reached him first). Only on `act2.latios`'s own fight, never a revisit,
  and solo only, as `loyal-mercy` is: a party's clients must agree on every
  boss's HP.
- **Done (item 3, art pass 2): Lugia's cameo** is its own sprite gliding
  small over the `faraway-sea` painting after Ho-Oh's reward (see below),
  not the title-screen staging.
- **Done: the Charter's Old Well row** (item 7, see below).
- **Done (item 5a): Sky Tower** is Chime's second guest run (see below).
- **Art gaps** (no new art was made): Team Rascal and Chime use their
  species' standard sprites; Latias shows her own sprite at the café
  (A2-2a) and at Pitfall Valley (A2-2b) since 2026-11-06, when the owner
  retired her invisible staging (alpha 0 and a sparkle).

**Built 2026-11-03 (Movements 3 to 5; Act 2 released):** every beat of
Act 2 plays, and `released: false` is gone from `act2.campaign.ts`, after
the whole-act director walk (`story-director.service.spec.ts`, "Act 2
whole") passed. New files: `hub-world/act2-shore-cutscenes.ts` (A2-3a two
weathers, A2-3d the Clash), `hub-world/act2-well-cutscene.ts` (A2-5d),
`district/act2-festival-cutscene.ts` (A2-4b, day 4),
`lib/story/square-weather.ts` (item 4), `lib/story/story-journal.ts` and
`dialog/act-complete-dialog` (item 10). Kyogre, Groudon, Rayquaza,
Jirachi's day 7, Uxie, Mesprit and Azelf are Keeper scenes in
`keeper-scenes.act2.ts`; the engine gained `skipWhen` on a choice and
`pass` (a scene that ends the floor without a fight). Chime walks Sky
Tower and Jirachi Wish Cave through `story-guests.ts` (Jirachi heals the
team each floor). The Charter has an **Old Well** row (item 7), listed
from Team Alakazam's visit and remembered by Jirachi's day 7; the well
scene writes its beat. The Team Log has a **Story** tab (item 8, the page
half) and the old well ends on the act-complete card. The
`act2.rayquaza-summons` beat is gone: Legendary Island opens on
`act2.clash`. What is still missing (each under Open items):

- **Done (item 3, art pass 2): the Clash staging.** There is no walkable
  Sealed Coast map and the title film is a video, so A2-3d is told over the
  `sealed-coast-clash` painting (published 2026-11-18) with flares and a
  shake, the three's own sprites pinned on it (`CLASH_STAGING`: Kyogre in
  the surf, Groudon on the rocks, Rayquaza down the light). A walkable
  coast is still not planned; the line table (`ACT2_SHORE_LINES.clash`)
  would carry over.
- **Done (item 7, art pass 1): the Old Well's look.** When this was
  written the well was a narrated place, gray only in words. It is drawn
  now: `objects/Well_Old` in the plaza's corner, a gray copy until
  Jirachi's day 7 (see below).
- **Done (item 8, #6487, 2026-12-14): the Vow UI.** Azelf's first vow
  (`vow-1`: yes, later, silent) is asked on the Vow page: the screen dims,
  the prompt sits alone, and the pick is written letter by letter into a
  Team Log page that slides away while the Partner's face watches
  (`story-vow-page.ts`, beside the story box; a keeper choice with
  `vow: true`). It is still the party's vote and records the same answer
  as before. The pen sound is a stand-in, the text crawl's blip
  (`vowPen` in `ui-sfx.config.ts`), until its own nib ships: generated
  2026-12-21 and waiting on the upload (`VOW_PEN_SOUND`; doc 70's Open
  items, "The Vow pen's sound").
- **Done (item 6): festival chatter** (see below). The festival is never
  pushed, only nudged (`story.campaign.nudge.festival`).
- **Done (§3.9, #6489; closed by the owner 2026-12-13): story beacons** on
  Wish Cave's and the lake trio's dungeons. The beacons this note asked for
  are the Dungeon Gate's and the world map's "Story waits" lamps (doc 69
  G5 and R3), which already light all four while their scene waits. The
  scenes stay on the boss floor by the owner's call: no mid-run scene is
  added, and the four dungeons (12 to 16 floors) are no story descent.
- **Done for boss floors (§3.8): party witnessing and 75% credit** (see
  below and §3.8). Hub scenes still play per client.
- **Done (item 5c): the epilogue (A2-5e)** (see below; Mewtwo since 2026-12-13).

**Built 2026-11-03 (the last non-art pieces of Act 2):**

- **Story in a party (§3.8), on the boss floor.** The run's starter puts the
  boss beat its own save plays on the run start (`RunStartPayload.storyBeat`,
  `''` for none); every follower plays that scene, so the Keeper's votes line
  up, and a guest who sees it to the end witnesses it, or earns it at 75%
  of the run's floors (`features/story/lib/party-story.ts`,
  `BALANCE.storyGuestCreditShare`). Rejoiners carry it through the
  whereabouts answer. Specs: `party-story.spec.ts`,
  `party-story-witness.spec.ts`, `party-run-start.spec.ts`.
- **The epilogue (A2-5e)** is its own campaign, `act2-epilogue`, gated on
  `act2.complete` (`act2-epilogue.campaign.ts`), so it plays after the act
  card: the Kecleon brothers' dinner on the next square entry
  (`hub-world/act2-kecleon-dinner.ts`), and Ampharos at Saltlight on the
  next Landing arrival, told over the Saltlight painting as A2-1a is
  (`district/act2-saltlight-epilogue.ts`; never pushed, the square nudges).
  Persian's water rights close the dinner. Not required for Act 2. The
  Story page lists it as "The Toll: Epilogue". Spec: `act2-epilogue.spec.ts`.
- **Festival crowd lines**: fourteen townsfolk say one lantern line each on
  the pier, in the festival scene itself (`ACT2_FESTIVAL_LINES.crowd`).
- **Done (A2-5e, #6489, 2026-12-13): Mewtwo pays off.** A third epilogue beat,
  `act2.epilogue.mewtwo`, whose home is Western Cave's boss floor (requires
  `act1.mewtwo`). The director hands it to the next VISIT, so a long-cleared
  cave is its home after all: the row's `story` plays `MEWTWO_PAYOFF` (R34's
  "So. You found who called you." lines, then a new outro, "The small ones
  are always the loudest."), and `MEWTWO_HEARD` every visit after. The plain
  revisit no longer says the called lines itself. The square nudges
  (`story.campaign.nudge.mewtwo-epilogue`). The beat is required for the
  epilogue, so a save whose epilogue was stamped complete before it existed
  still has it due. The story line (`story-timeline.ts`) plays a due beat
  whose dungeon is already cleared on a revisit step.
- **Done (item 5c, #6490, 2026-12-14): the Kecleon board quest**
  (`kecleon-messages`). Two `deliver-item` story quests on the square's
  board (`story-quests.ts`): `kecleon-messages-out`, the green brother's
  message to the purple one (Mt. Thunder B4F, where the client wears the
  purple coat, `StoryQuestDef.clientVariant`), and `kecleon-messages-back`,
  the reply (Tiny Woods B2F), which needs the first claimed. The second
  claim records `quest.kecleon-messages` (`setsBeat`), and the dinner is
  gated on it (`KECLEON_CUSTOMER_GATE`). The first opens on Jirachi's day 2
  (`act2.jirachi-day-2`, "Kecleon's wish"): the scene that opens the
  brothers' arc (§2.6), a key beat every save plays in the square, and
  always before `act2.complete`, so the whole act is left to carry both
  messages before A3-0a plays. The story line (Dev tools → Story) takes a
  quest the moment it is offered (`storyQuestBeats`). Lines: §2.7a.
  Until then the dinner stood in on `square.post-intro` (2026-11-18); a save
  that played it then keeps it.
- **Done (§3.8, #6488, 2026-12-14): the skip for a witnessed scene.** When a
  save reaches a key scene it witnessed early as a guest (due, witnessed, not
  played), a solo run asks "Watch it again?" before the scene, in the story
  box's own choice (`story.keeper.witnessed-skip`). Skip drops the scene's
  blocks and still asks and records every choice, says the reply to the
  player's own answer, plays the fight and the gift, and writes the beat. See
  §3.8's status for where it is built.

**Built 2026-11-03 (the art pass: region maps, backdrops, props; PixelLab
plus reuse, 160 plan generations, $0 of credits):**

- **Region maps** (item 2, §5, doc 69 R2/D7): three regions now set
  `mapSceneKey`, so the gate's Regions tab and **Visit [region]** light up.
  `features/town/scenes/region/` (`region-maps.ts` data, `region.scene.ts` scenes,
  `region-scene-loaders.ts` lazy chunks, which the square's visit handler
  and the dev hook `__pmdTestApi.enterRegion(key)` use).
  - **Saltlight** (`SaltlightScene`, the Sealed Coast): the Shallow Beach
    friend-area painting (already on the CDN) with its collision copied
    (`public/maps/region-saltlight.json`), dressed with Lanturn's lighthouse
    (`objects/Lighthouse_Saltlight`, y-sorted, its lamp a glow that flickers
    until A2-5e's beat and burns after), Corsola's shell stall, the Wingull
    twins, two rowboats and a fish rack.
  - **Skyreach Steps** (`SkyreachStepsScene`, the Spine of the Sky): the Mt.
    Faraway plateau painting with hand-masked collision
    (`region-skyreach.json`), the waystation bell (`Bell_Waystation`),
    Bronzong, Swablu and a brass telescope.
  - **Art pass 2 (2026-11-04):** Saltlight and Skyreach now wear their own
    PixelLab paintings (`feature/region/saltlight.png`, `skyreach.png`):
    the hamlet with its cottages, stall, racks, boats, jetty and the
    lighthouse islet out over stepping stones; the waystation with the bell
    under its gate, the hut and the lookout. The props are painted in, so
    the maps wear none; collision re-authored from hand masks
    (`~/pokemon-assets/pipeline/pixellab/art2/masks.py`). The Observatory,
    Harrowfield and Lastlight got walkable maps too (doc 70 §14.1,
    doc 71 §15). Leaving any region lands you just west of the square's
    gate, stepping away from it (`spawnOnArrival: 'region'`).
  - **Halfturn** (`HalfturnScene`, the Riven Hours, doc 70 item 2): a new
    PixelLab painting in the Landing's style (`feature/region/halfturn.png`),
    collision from a color mask with the houses, trees, sundial and river
    cut by hand (`region-halfturn.json`); Hoothoot, Slowpoke, Lapras at the
    dock, the sundial and the ferry bell.
  - Presence is `zone` with `zoneId: region:<id>` and `placeKey: <id>`, so
    party cards name the region and ghosts stay on their map. **Each map is
    its region's Zosma world room** (#6491, doc 50 §5.1): `zoneId` is the
    room key (`WORLD_REGION_ROOMS` in
    `libs/pmd-shared/pmd-contracts/src/world.ts`), so strangers on the same
    map are drawn and named there, and its chat is town chat (doc 84). A new
    region map needs its id in `WORLD_REGION_IDS` and a relay deploy first;
    `world-contract.spec.ts` fails until it is there.
  - **Since R85 (2026-11-28)** A2-1a and the epilogue are told on
    `SaltlightScene`: the Landing hands them over (`region-story-handoff.ts`),
    and tells them over the Saltlight backdrop only while the region's
    painting does not load. A4-1a moved onto `HarrowfieldScene` the same
    day, and on 2026-12-13 A3-1a onto `HalfturnScene`, A3-7a and A3-7c onto
    `ObservatoryScene`, and A4-2a and Kirlia's masks talk onto
    `LastlightScene` (doc 70 §14.1, doc 71 §15 item 20), each handed over
    by the square the same way. Region icons are doc 69 §8.2's.
  - **The region's notice board** (2026-12-14, #6491): every region map has
    a `board` station (`RegionMapDef.board`, a `board` point on each map's
    Stations layer) that opens the bulletin board with `{ regionId }`, so it
    posts the square's daily, story and rescue postings for that region's
    dungeons only (`region-board-scope.ts`). It stands on the shared
    notice-board prop (`notice-board-prop.ts`), except at Lastlight, whose
    painting already shows one: that is Kirlia's own board (doc 71 §15 item
    16), which keeps posting only the quests homed there. #6490 (the
    `loyal-three-*` quests on Lastlight's board) can build on it.
    `region-station-reach.spec.ts` walks to every station from every
    arrival. A region map stages its stations on arrival
    (`RegionScene.onDistrictCreate` calls `createStations`); before this none
    did, so the regional Springs had stood with no keeper and no glow.
  - **The region's dungeons, as one trailhead** (2026-12-14, #6491; operator
    decision): §5's "that region's dungeons as doors on the map" is one
    `trailhead` station per map (`RegionMapDef.trailhead`, a signpost on a
    path leading out), named "Set Out Exploring". It opens the gate on the
    region, every one of its dungeons listed there (`SetOutDialogData.focus`).
    A door per dungeon (8 to 13 a map) was measured and does not fit: on
    Halfturn, the Observatory and Lastlight there is not the open ground for
    that many separate walk-up prompts. The map starts nothing itself: a run
    chosen there is carried to the square, which starts it on the gate's one
    path (`RegionScene.openRegionGate`, `set-out-handoff.ts`); a Visit to
    another region walks straight there.
    The later add-on, the owner's to ask for: a door for each of the
    region's spine dungeons where a map has room (about three to five a map),
    beside the trailhead, each opening the gate on its dungeon (#6491).
- **Backdrops for the over-black beats** (`features/story/scenes/story-backdrops.ts`):
  `overBackdrop(scene, name)` loads `feature/story/<name>.png` and draws it
  over `overBlack`'s black, under its flares; a painting that is missing or
  slow (2.5 s) leaves the plain black, so nothing depends on it. Wired:
  A2-1a and A2-5e (`saltlight-dusk`), the Clash A2-3d
  (`sealed-coast-clash`, item 3), A3-1a (`halfturn`), A3-2a
  (`door-of-dusk`), A3-3b and A3-4a (`hideout`), A3-7a (`observatory`),
  the map (`sky-of-wells`, the Observatory's snowfield since 2026-11-29: `summit-staging.ts`), A4-1a (`harrowfield`), A4-2a (`lastlight`),
  A4-7c Evensong (`partner-town-dusk`). `inverted-world` (Giratina, doc 70
  item 11) was made here and wired in art pass 2, and the hill, the masks
  and Nib's names got their paintings there too (below).
- **The Old Well** (item 7): `objects/Well_Old` drawn in the plaza's
  bottom-right corner (`hub-world/square-old-well.ts`, moved there from the
  crossroads stone's east half by the owner on 2026-11-04), hidden until
  `act2.team-alakazam`, a pre-baked gray copy (`Well_Old_Gray`) until
  `act2.jirachi-day-7`, its color after; a small rim collider. While its
  sheet is unavailable the CDN's `Well_Stone` stands in at the same point
  with the same rim (gray-tinted for the gray look), so the scenes that
  speak of a well never frame an empty corner (#5072 R35).
- **Props staged for later** (`objects/`): `Bell_Cracked`, `Telescope_Brass`,
  `Lantern_Stone_Lit`, `Lamp_Post_Lastlight`, `Stellar_Lamp`,
  `Mask_Wellspring`, `Mask_Hearthflame`, `Mask_Cornerstone`, `Door_Dusk`,
  `Carrot_Stone`.
- **Not made:** Lugia's cameo staging, stageable
  Groudon/Kyogre/Rayquaza for the Clash (the backdrop stands in).

**Upload (a maintainer's step).** The fifteen `feature/story/` paintings of
both passes were published on 2026-11-18 and all answer 200
(`docs/reference/story-backdrops/`: the allowlist with each sha256, the
native PNGs; `pnpm run audit:story-backdrops` checks the CDN against it).
This section does not record the objects, the region painting or `ui/`. The files
are staged in `~/pokemon-assets/pipeline/staging-story-2026-11/` (17 object
sheets with their atlas JSON, the objects manifest merged onto the live one,
11 backdrops, 1 region painting). Until they are uploaded the game draws the
maps without their props, the square without its well, and the beats over
black (the backdrops' half of that is gone since 2026-11-18). To see them first: `python3 ~/pokemon-assets/pipeline/bin/overlay_cdn.py
~/pokemon-assets/pipeline/staging-story-2026-11 8790` (staged files win,
everything else is proxied from the CDN) and open
`http://localhost:4201/?assets=http://localhost:8790`. Then a maintainer
uploads the staged `objects/` and `feature/` folders to the CDN under the
same keys, once `pipeline/bin/manifest-guard.py` says the merged
`objects/manifest.json` drops nothing, and uploads that manifest last
(`application/json`, a 300 s cache). All the paths are new, so only
`objects/manifest.json` needs a purge. If objects were uploaded since
2026-11-03, the guard says what it would drop: re-merge the manifest first.

**Built 2026-11-04 (art pass 2: the beats pass 1 left black, the legendaries,
the staged props, pixel type icons; PixelLab plan generations only):**

- **Every story beat that was told over plain black now has a painting**
  (`features/story/scenes/story-backdrops.ts`), staged beside pass 1's in
  `feature/story/`: `guild-hall` (A4-7a Nib's name, and A4-6a's credits,
  "the guild, some time later"), `hill-dusk` (A4-6b and the Return's hill,
  A4-6c; retired 2026-12-14 for the square's own hill, A1-6's set, doc 71
  §15 item 13), `pond-morning` (A3-4b, the stash going home), `faraway-sea` (Ho-Oh's
  `after`, Lugia's cameo). The masks play over `lastlight`, and the
  Giratina painting (`inverted-world`, doc 70 item 11) is wired. Plain black
  is left only where the doc chose it: the crossing and the hero
  remembering (A4-1b, A4-5c, the cold open's format, "nothing named, nothing
  shown"), and the loader's fallback for a painting that fails to load.
  `story-backdrops.spec.ts` holds both: every painting a scene names is
  served, every one served is shown, and no scene calls `overBlack` itself
  (since 2026-11-18 the Act 4 told-beat helper takes its painting as a
  required argument, `toldOverBackdrop`). It also holds `STORY_BACKDROPS`
  equal to the committed upload allowlist and native PNGs
  (`docs/reference/story-backdrops/`), and
  `story-backdrop-anchors.spec.ts` holds every pinned prop or actor on its
  painting's floor (a flier in the air, Kyogre in the surf), above the
  story box. The painting is drawn at a whole number of canvas pixels per
  painting pixel (`wholePixelCoverScale`).
- **The Keeper engine's black can hold a painting** (`{ black: true,
  backdrop }`), and two directions joined it: `{ prop }` (a staged object
  in front of the Keeper, ahead of the hero, over the hero's head, or on
  the painting) and `{ cameo }` (a species' own PMD sprite pinned on the
  painting, gliding).
- **Legendaries (item 3)**: SpriteCollab has Lugia, Kyogre, Groudon and
  Rayquaza, so no art was generated for them. The Clash (A2-3d) pins the
  three's sprites on the Sealed Coast painting (`CLASH_STAGING`: Kyogre in
  the surf, Groudon on the rocks, Rayquaza down the light, then each goes
  its way); Lugia's cameo is its sprite gliding small over the summit's sea
  (`faraway-sea`). A sprite that will not load in 2.5 s is skipped; the
  painting and the lines still play.
- **Props placed** (`STORY_PROPS`, `placeStoryProp`): the three masks on
  Lastlight's road before Kirlia's board (`Board_Lastlight`, new), each
  friend's mask on the ground in its `after` (doc 71 §5), the Stellar Lamp
  over the hero as Terapagos gives it, Evensong's lamps lit down the lane
  (`Lantern_Stone_Lit`), Ho-Oh's cracked bell on the Old Well's post from
  the walk on when the team took it (`square-old-well.ts`), Calyrex's
  harvest table (`Harvest_Table`, new) and Ogerpon's peeking bush
  (`Bush_Mask_Peek`, new). Not placed: `Lamp_Post_Lastlight`,
  `Carrot_Stone` and `Door_Dusk` (their paintings already show a lamp, the
  shrine stone and the door; they are for the Harrowfield, Lastlight and
  summit maps).
- **Pixel type icons**: an original 16×16 icon per type plus `???`
  (`ui/type-icons.png`, one strip in `TYPE_ICON_ORDER`), shown by
  `app-type-icon` once it loads; the vector glyph stays as the fallback.
- **Dev**: `__pmdTestApi.storyJump(beatId)` is the story browser's Play for
  one beat, headless.

**Upload (a maintainer's step):** the same as above, plus the new `ui/`
prefix. Then `objects/manifest.json`, `ui/type-icons.png` and the four new
`feature/story/` paintings are purged (dev clients may have cached their
404s). The four paintings were published with the rest on 2026-11-18.

### §3.3 Sound (ElevenLabs)

Generated as loops (30–60s, seamless) and one-shots, uploaded under the
CDN's `sound/ambience/` beside the existing `sound/` tree, and played by the
zone-ambience layer (doc 61, zone ambience). First batch, for Act 1 and the
start of Act 2: sea waves on sand, surf on shingle, wind over a field,
high-altitude wind, leaves in a light wind, a calm spring with a drip,
night crickets, rain on roof tiles, fire on ash with embers, lava bubbling
with a deep roar, rolling thunder, a quake rumble, a hollow "graypatch"
room tone (the absence of sound, felt), lanterns on water.

### §3.4 The Vow UI

The screen dims. The prompt sits alone. On a pick, the words are written
letter by letter into a page that slides into the Team Log, with a pen
sound, while the Partner's portrait watches. The Team Log gets a **Story**
page: "What you said at the lake", ripples discovered, Keepers met.

### §3.5 Quest board cleanup

The three lake-guardian quests (rank 1, doc 61 §1.10) currently spend
Uxie, Mesprit and Azelf's mystery vocabulary. Rewrite them as Act 2 side
quests that unlock after Movement 5, from the lake trio's own mouths.

### §3.6 Act complete, and "is there more?"

Owner: "A player should know when an Act is complete, and whether or not
there is any story left to unlock."

- **The act card.** When an act's last beat plays: a title card over a
  held frame, "ACT 2: THE TOLL", then "Complete", with the act's three
  biggest moments listed in small type (from the Team Log). Then one line:
  - "Act 3 is waiting. Talk to Alakazam in the square." when the next act
    exists and is open, or
  - "The story continues in a future update. Keep your lamps lit." when it
    does not.
- **The Story page** in the Team Log lists every campaign, its acts, and a
  status chip each: Complete / In progress / Locked (with the hint) /
  Coming soon. "Coming soon" is computed: an act the campaign registry
  declares but has not shipped.
- **Story beacons** (doc 13 §4): the lamp icon on the Dungeon Gate's region
  nodes and dungeons that hold an unseen scene. When an update adds story,
  the beacons are how a returning player sees it, plus one board notice.

### §3.7 Playing with no server, and the real-time waits

Owner (§0.1): the whole campaign must be completable without a server, and
that must not stop us making mechanics that use one.

- **What exists today.** The daily systems already read the day from
  `ServerClock` and fall back to the device clock when offline
  (`daily-cycle.service.ts`: `source: 'server' | 'local'`). Story progress
  is saved on the device first; the cloud copy is a snapshot.
- **The rule.** Every story gate declares its **offline path** in the
  campaign registry, and a spec fails if a gate that reads a server-only
  source has none. Day-based gates use the clock's local source offline.
  Server-only content (the market, SOS rescues, raids, Zosma rooms) is
  never a key scene (§2.0).
- **A "Local play" switch** (Settings, and offered once at a new game):
  the player says they are playing offline on purpose. It does not change
  the story, only the wording: banners say "your days" instead of "server
  days", and features that need the server say so instead of erroring.
  Nothing is locked behind it.
- **Real-time waits: at most three in the campaign**, each one meaningful,
  each overlapping other play.
  1. **Jirachi's Week** (Act 2): one real-time wait, the festival. Day 4,
     the Lantern Festival, waits for the game day after day 3; every other
     day also comes after a full dungeon clear (owner, 2026-12-06, §2.6).
  2. *Kept* (Act 3): after the Partner refuses Dialga, **the Long Walk
     plays at the next dusk in game time** (the day/night cycle), so the
     Partner's long walk happens at sunset. The Riven Hours stay open
     meanwhile. A wait of a few hours at most (doc 70 §15.3).
  3. *Kept* (Act 4): the descent into the Silent Chasm opens **the game
     day after** the second Lantern Festival, so the town's last night
     together is a real night (doc 71 §16.3).

  Waits 2 and 3 were to stay proposals until the owner had played Act 2
  and judged whether Jirachi's Week makes a wait feel meaningful (owner,
  2026-11-03). Both were built with their acts: the Long Walk's
  `LONG_WALK_CLOCK` (the next dusk, a banner on the Set Out gate, #1485) and
  the Chasm's `ACT4_WALK_CLOCK` (the next game day, doc 71 §21 item 12).
  **The owner kept both on 2026-12-19** (§8, #5072), on the condition that
  the Team Log says when the next scene opens: while a wait holds an act,
  its Story page row reads "Next: the story picks up at dusk." (Act 3) or
  "…on the next game day. A new day starts at 2:00 AM New York time."
  (Act 4), from `nextStep` in `story-journal.ts`.

### §3.8 Story in multiplayer

Owner (§0.1): the host's state always drives the scene; a guest can earn
credit; an act never finishes until every key scene has been witnessed,
even if the order differs between players.

- **The host decides what plays.** In a party, the scene that plays is the
  one the *host's* save calls for, as today.
- **A guest witnesses it.** Every guest who sees a key scene (§2.0) to the
  end gets it marked `witnessed` in their own save. Witnessing is what the
  act-complete check reads, so a guest never has to replay a key scene
  they saw.
- **Mission credit at 75%.** A story mission counts as complete for a guest
  who did at least 75% of its objectives in the run (the owner's 70–80%).
  The objectives they missed stay listed on their Story page.
- **The act gate.** An act completes for a player only when every key scene
  is witnessed and every required mission is complete, solo or as a guest.
  So everyone sees every important cutscene; only the order can differ.
- **Ahead or behind.** A guest *ahead* of the host sees the host's scene as
  a replay (it changes nothing in their save). A guest *behind* the host
  witnesses it early; when they reach that point on their own, the scene is
  marked seen and offers a skip, and their choices for it are asked then
  (choices are never taken from someone else's save).
- **Choices in parties** keep using the party vote (Mew's quiz path); the
  host's save records the outcome, and each guest's save records their own
  vote as their answer.

**Implementation status (2026-11-03, the Act 2 foundations pass).**

- *Built:* `witnessed` and the act gate. A key beat (`key: true` on its
  `StoryBeatDef`) counts toward completion once played or witnessed
  (`isBeatSatisfied` in `features/story/lib/campaign.ts`); a non-key beat only
  once played. Playing a key beat marks it witnessed
  (`StoryDirectorService.played`). `StoryDirectorService.witnessed(beatId)`
  records a key scene seen to the end without marking the beat; for a
  guest ahead of the host (beat already played) it does nothing.
- *Proved for Act 2 (2026-11-03):* the whole-act walk spec finishes Act 2
  with its key scenes witnessed rather than played, through `witnessed()`,
  and the act gate holds `act2.complete` until the old well.
- *Wired for boss floors (2026-11-03):* the Keeper scenes are host-driven.
  The run's STARTER is the story host (the floor host can migrate mid-run;
  the story host cannot): its run start carries the boss beat its own save
  plays on this dungeon's boss floor (`RunStartPayload.storyBeat`, `''` for
  none, absent from an older starter, when each save decides as before),
  and every follower plays that scene, whatever its own save says. That
  also keeps a Keeper's party vote from waiting on a guest who was playing
  the template. When the scene ends (the guardian falls, or Wish Cave's
  pass), each guest's own save records one of three outcomes
  (`guestStoryOutcome`, `features/story/lib/party-story.ts`):
  - `played`: the beat was due on the guest's save too, and the guest did
    at least 75% of the run (`BALANCE.storyGuestCreditShare`): the beat is
    played, exactly as if they had led it, and the scene's choices are
    recorded.
  - `witnessed`: a guest behind the host, or below 75%: `witnessed()` marks
    the key scene for the act gate, no beat and no choice is written, and
    the beat stays due on their save. A guest ahead gets a no-op.
  - nothing, when the starter's save plays no scene (a guest's own due beat
    does not play in someone else's party: the host decides).
- *Mission credit at 75%, as built:* a story run's objectives are its
  floors, from where the run started (the resume floor, or 1) to the boss
  floor; a floor counts when this client entered it. The tally is kept per
  run id, so a guest who drops and rejoins the same run keeps the floors
  they did; a cold join counts from floor 1 (they missed the floors
  before). Below the share, the guest still witnesses the key scene.
- *Built (2026-12-14, #6488): the skip for a scene witnessed early.* When
  the beat is due on this save, witnessed and not played, a SOLO run asks
  watch-or-skip before the scene (`story.keeper.witnessed-skip`, the story
  box's choice, so keyboard, pad and touch all answer it and Enter and Space
  both press). Keeper scenes get it through
  `BossEncounterContext.witnessedSkip`, which the boss floor sets once per
  visit and shares between the intro and the outro (`offerWitnessedSkip` in
  `keeper-scene.ts`); key floor encounters (Darkrai at the mouth) through
  the floor-encounter host's `hasWitnessed` and `askSkip`. Skip drops the
  blocks (intro, challenge, outro, parting, after, with their staging) and
  keeps every choice (asked, recorded on this save, and its reply said,
  since the answer is new to it), the conditions that read the save, the
  fight, the gift and the beat writes. Watch plays the scene unchanged.
  *Behavior (decided):* solo only: in a party the scene plays in full on
  every client, so the party's votes and steps stay in line. Hub scenes are
  never witnessed early (they play per client), so they offer nothing; the
  bespoke boss scenes (Mewtwo, Lugia, the birds, Mew) do not read the offer.
  Specs: `keeper-scene-skip.spec.ts`, `party-story-witness.spec.ts`,
  `floor-encounter.spec.ts`.
- *Built (2026-12-14 and 2026-12-15, #6488): story runs in a party.* The
  Back Lanes chase and the Skyreach climb (`story-runs.config.ts`) are the
  party's run when a member starts one: the starter's run start goes out
  under the run's id (`startPartyRun`), carrying the boss beat its own save
  plays, every member builds the same run (`followPartyRun`), and each
  guest's save is credited by `guestStoryOutcome` as on any boss floor.
  Both doors are open to a party: the square's offer (`playRascalChaseOffer`,
  `playChimeClimbOffer`, asked the same way solo or not, since the offer is
  a hub scene each client plays from its own save) and the Dungeon Gate's
  Story tab (`launchStoryRunFromGate`). *Behavior (decided by the planner,
  the owner may revisit):* the starter's save drives, whoever in the party
  pressed "go"; the old party refusal lines were removed, not kept unused.
- *Not built:* hub scenes (the square, the Landing, the café) still play
  per client from each client's own save, so a guest sees their own; the
  missed-objective list on the Story page (a run's floors are the only
  objectives today). Docs 70/71's PERSONAL key scenes (counted only on a player's own
  save) are one more rule in `guestStoryOutcome`; nothing assumes every
  key scene can be witnessed.

### §3.9 Story descents, and the halfway point

Owner (§0.1): cap story runs at 40 floors, but say there is more, and
leave room for something special halfway down long dungeons.

- A campaign dungeon longer than 40 floors runs a **story descent**: at
  most 40 floors, at the act's level band, ending at the Keeper. Free play
  keeps the full depth.
- **The game says so.** At the bottom of a story descent, the next stairs
  are visible and roped off (or simply keep going, dark). The Partner:
  "It keeps going…" and the Keeper, if it has a line: "You haven't seen
  the half of it." The Dungeon Gate shows "Story: 40 of 98 floors".
- **The halfway point.** Every dungeon over 40 floors gets one unique
  halfway floor in free play: a rest chamber, a mural that tells part of
  the region's history, a hidden camp with a merchant, or a one-off event.
  It is a registry field (`halfway`), filled in per dungeon as content
  lands; unfilled, the dungeon plays as it does today.

### §3.10 Save slots

Owner (§0.1): a second, completely separate save, unlocked by finishing the
first campaign, only if it needs no database migration. **Feasibility
study (2026-11-03): no migration needed.** **Open to everyone since
2026-12-02** (owner: "anyone can use both save slots without having to beat
the story"): there is no unlock and no developer override left, and
Settings → Save slots also has Reset this save, which erases the slot in
use (`SaveSlotsService.resetActive`). For a guest it is this device's copy.
For a signed-in player (owner 2026-12-02: "signed in users should be able
to reset") it is the slot on their account first, through api-time's
`POST /pmd/save/reset` (ticket 5290), and the device's copy only once the
server has answered that it did. The other slot is untouched in both
places. Each slot keeps its own revision base on the device
(`pmd.sync.revision`, slot-scoped), and the server answers with the slot's
`slotRevision`, so another device or tab still holding the old save is
refused when it pushes it and starts the slot over instead. An api-time
from before the route (404 or 405) leaves the button refused with the
Discord line, as it was before.

- **On the device**, a slot is its own IndexedDB database
  (`pmd_online_db`, `pmd_online_db_slot2`), picked at boot; switching slots
  reloads. The handful of save-adjacent localStorage keys (sync revision,
  run log, rescue outbox, party rejoin) get a slot suffix; settings stay
  shared. The story browser's dev slot already does a version of this.
- **In the cloud**, the parked slot rides inside the existing save blob as
  one optional opaque key (`slots`), stored in the same JSONB column, so no
  column or table changes. It needs a `libs/pmd-shared/pmd-contracts` change and an
  api-time deploy before the client ships, or the server strips it.
- **Shared by both slots** (per account): Post Vault wallet and items, the
  market, daily claims, raids, board completions, friends, the public home
  and the register of Pokémon identities. **Separate**: profile and bank,
  team, bag, storage, story, missions, town records, home layout.
- **To handle in code**: the Partner and starter would collide in the
  register (fixed by a slot-prefixed key, no schema change); a Pokémon
  must not exist in both slots (the register check covers both rosters);
  a restore rolls back both slots together.
- Anything per-slot on the server (a slot's own dailies, wallet or public
  home) would need a migration, and is out.

---

## §4 Campaigns after this one

The owner wants to be able to make campaigns forever. Recommendation:

- **Many campaigns can be active at once; one is pinned as the "Main
  Quest".** The pinned one drives the HUD objective line and the beacons'
  bright color; the others show dimmer. Pinning is free and changeable in
  the Story page. No resets, ever: resetting a player's progress to start
  another story punishes exactly the players who play most.
- **Each campaign declares**: its id, title, a start gate (e.g. the first
  campaign's `act1.complete` for a side campaign, or a rank), its acts,
  its beats, and its scene anchors (dungeon, floor, hub, region map). The
  registry already does most of this (doc 35).
- **Collision rule**: two campaigns can never fire a cutscene in the same
  scene visit. The director already queues; add a per-visit lock so the
  second waits for the next visit.
- **Campaign kinds**: *main* (one at a time is the spine, The Answered Wish
  first), *side* (a region's story, a Keeper's story, a festival), and
  *seasonal* (time-boxed, then permanent on the Story page as "Replay").
- **Post-game of the first campaign**: "The lamps stay lit." The
  remaining Keepers (dungeons this campaign never uses) become side
  campaigns, two or three Keepers at a time, each in a region with its own
  cast. That is where the 104 dungeons are spent, without the gauntlet.

**Jirachi comes back** (owner, 2026-11-03: "they are my favorite pokemon,
and they shouldn't be gone for the entire game"). A post-game side
campaign, *The Moon's Guest*, wakes it again. After that, Jirachi visits the
square on a lunar rhythm: for the three game days around each full moon
(computed from the date, server clock with the local fallback, so it works
offline), it sleeps on the crossroads stone, grants one small wish a visit,
and has new lines each moon. "A thousand years" turns out to be Jirachi's
idea of a joke: "_Fwaah._ I said a thousand. I didn't say in a row."

Candidate next campaigns (for later, not now): *The Ultra Verge* (the UB
refugees, Necrozma as a firebreak), *The Riftfall Isles* (the Tapus as
community Keepers and Cosmog as a newborn memory), *The Swords of
Justice* (a trial of the guild itself).

---

## §5 Region visits

Owner: the gate lets you enter any dungeon, and each region node has a
**Visit region** action that takes you to that region's map; region maps
are multiplayer rooms like Club Penguin; party members can see where each
other are.

- **Dungeon Gate**: each region node gets two actions: **Enter a dungeon**
  (today's list) and **Visit [region name]** (the region map). Dungeons
  stay enterable from the plaza gate so nobody gets lost.
- **Region maps** are `DistrictScene`s (doc 32 §6), each a Zosma world room
  of its own (doc 50), so people come and go. Small, distinct, high effort:
  one map per region, the cast of §2.1, a board with that region's notices,
  and that region's dungeons as doors on the map.
- **Party status** shows each member's location: a scene label ("Saltlight",
  "Mt. Faraway B6F", "the square") beside their name.
- **Act 2's two maps** come first: Saltlight and Skyreach Steps.
- **Each region has its own icon** (owner, §0.1): a small animated SVG
  (Saltlight's lighthouse beam sweeping, Skyreach's bell swinging) used
  everywhere the region appears: the Dungeon Gate, menus, party location
  labels. Motion respects reduced-motion settings. The Dungeon Gate itself
  is being redesigned after the owner's reference image, with the story,
  free exploration, base camps, events and raids in a side list: doc 69.

---

## §6 Legendary recruitment

Today (`bossRecruitChance`, doc 03 §2): every story boss offers to join on
a revisit at **20% base, 40% cap**, legendary or not, plus rank and Friend
Bow bonuses. Owner: harder for legendaries, a little easier the more floors
it takes to reach them.

**Approved by the owner (2026-11-03)**; numbers go in `balance.config.ts`:

| Floors to the Keeper | Base | Cap with bonuses |
|---|---|---|
| 5 | 6% | 20% |
| 10 | 8% | 20% |
| 20 | 11% | 22% |
| 30 | 14% | 24% |
| 40 | 16% | 25% |

Formula: base = 4% + 0.3% × floors, capped at 16%; cap = base + 9%, at most
25%. Non-legendary bosses keep 20%/40%. A Keeper with a revisit scene adds
one line when it asks to join (the recognition rule).

---

## §7 Folklore this draws on (for the owner's reading)

The story is already close to several old ones. Each is worth reading for
ideas; the ones marked ★ are the closest.

- ★ **The selkie** (Scottish, Irish, Faroese). A fisherman hides a seal
  woman's skin so she cannot return to the sea. She stays, and loves him,
  and finds the skin, and goes. Love that binds versus love that lets go,
  exactly; Pecharunt is the fisherman. Read: the Orkney versions,
  collected in *Scottish Folk-Tales and Legends* (Barbara Ker Wilson), or
  Duncan Williamson's *Tales of the Seal People*.
- ★ **Tōrō nagashi and Obon** (Japan). Paper lanterns floated on water to
  guide the spirits of the dead back after their summer visit. The
  Lampkeepers and the Lantern Festival are already this.
- ★ **The wind phone** (kaze no denwa, Ōtsuchi, Japan, 2010). A garden
  phone booth with a disconnected phone, where people who lost family in
  the 2011 tsunami go to talk to them. The Partner's silent bell is the
  same object. Read: Laura Imai Messina, *The Phone Box at the Edge of the
  World*.
- ★ **Mnemosyne and Lethe** (Greek, the Orphic gold tablets). The dead are
  told: by the cypress there are two springs; do not drink from
  Forgetting; ask the guards for the water of Memory. Uxie's lake.
- **Orpheus and Eurydice**. Going back for the dead, and the one look back
  that loses her. Dialga's offer in Act 3 is the same temptation, refused.
- **Urashima Tarō** (Japan). A fisherman spends three days under the sea;
  three hundred years pass at home; he is given a box he must never open.
  The Partner's hometown, and what a crossing does to time.
- **Oisín in Tír na nÓg** (Irish). The return home after centuries, and
  touching the ground. The hero's farewell.
- **Día de Muertos** (Mexico). The dead live as long as someone remembers
  them; the final death is being forgotten. The graypatch is the final
  death. (Pixar's *Coco* is built on it.)
- **Tanabata** (Japan, from the Chinese Qixi). Wishes on paper strips;
  two lovers who meet once a year. Jirachi's seven days.
- **The Velveteen Rabbit** (Margery Williams, 1922). Real because loved.
  Doc 13's "You're real because I know you" is this.
- **Kintsugi**. Broken pottery mended with gold, the break made part of the
  beauty. A visual idea: a healed graypatch leaves a faint gold seam.
- **Hachikō**. The dog who waited at the station for ten years. Raikou.
- Anime and games with the same heart, for tone: *Natsume's Book of
  Friends* (returning names, which is Nib), *Spirited Away* (a stolen
  name), *To the Moon* (a life told backward through memory), *Kingdom
  Hearts: Chain of Memories*, and PMD *Explorers of Sky*'s own ending.

---

## §8 Questions for the owner

The first round (Act 2, the refusal, the hero's loss, Team Rascal, the
clock, recruitment, story descents, festival music, the lines) is answered
in §0.1. Open now:

Answered 2026-11-03 (third pass): **Chime is the hub's party-post
Chimecho** (§1.1); **Charizard leaves Team Alakazam for good** (Act 3);
**save slots are being built** (§3.10; the owner wants a fresh slot to test
the new-player experience without losing their own save); **a later
campaign wakes Jirachi**, its favorite, on a lunar rhythm (§4).

The real-time waits for Acts 3 and 4 (§3.7) were left to the owner, to
decide after playing Act 2's flow whether a wait adds anything (owner,
2026-11-03). Both are built since. **Answered 2026-12-19: keep both**
(`LONG_WALK_CLOCK`, `ACT4_WALK_CLOCK`), with the wait shown on the Team
Log's Story page so players know when the next scene opens (§3.7, #5072).

Answered 2026-11-03 (fourth pass, after the continuity audit, §1.3):
- **The campaign stays four acts.** The older docs (13, 14, 15, 20, 60,
  61) are source material: draw on them wherever they add depth, inside
  the four acts.
- **The Partner's town returns without its lost years** (the
  recommendation in §1.3).
- **Acts 3 and 4 may be trimmed** if needed; the owner decides after
  testing Act 2.

Decided by the builder while building Movements 0 to 2 (2026-11-03), the
owner may revisit:
- **A Keeper's Act 2 scene plays when the director hands its boss floor
  the beat**, not on the dungeon's first clear: a save that cleared Mt.
  Faraway in Act 1 still meets Ho-Oh's Act 2 scene on its next visit.
  Outside Act 2 the floor plays the template, so the unreleased act never
  leaks.
- **The café is Spinda's Café** in the Guild Grounds (doc 45), so the "café's
  Marowak" in A2-2a is Spinda.
- **Saltlight's home is the Landing**, after the sea sound, which hands
  the scene to Saltlight's own map since R85 (2026-11-28, §3.2); over the
  `saltlight-dusk` painting while that map's painting does not load.
- **The chase is a story run** with its own id: no SOS, no clear record,
  no first-clear reward (solo when decided; open to a party since #6488,
  2026-12-15, §3.8, and resumed from its own quicksave since R73). The heist ends on "after them?"
  (now, or later); each square entry after a "later" asks again until the
  gang is beaten. The beat is recorded on their fall, whichever way the
  `rascal-report` choice goes.
- **Chime joins on floor 1 of Northern Range** only while Latios is due and
  only solo, and the Partner's thank-you to Chime closes Latios's scene
  (the line doc 70 §14 item 16 quotes).
- **The Soul Dew is stolen from the café counter**, where Chime suggested
  keeping it (the clue in §1.1, said aloud in the heist).

Decided by the builder while building Movements 3 to 5 (2026-11-03), the
owner may revisit:
- **Azelf waits for Uxie and Mesprit**: the lake trio is met in order of
  the doc's telling, so Azelf's question lands last.
- **Wish Cave on day 7 is a pass, not a fight**: Jirachi walks the cave as a
  guest and the boss floor ends in its scene. A revisit fights "Jirachi's
  dream" instead.
- **The Clash is told over a painting** (§3.2): there is no coast map and
  the title film is a video. Over black when this was decided; over the
  `sealed-coast-clash` painting with the three's sprites since art pass 2
  and the 2026-11-18 upload.
- **The old well is a narrated place at the crossroads stone** (no art).
  Its Charter row is listed from Team Alakazam's visit and remembered by
  day 7; the well scene writes the row's beat.
- **Day 4 is never pushed**, only nudged on the board: a festival is
  something you go to.
- **The first vow is a Keeper choice asked on the Vow page** (`vow-1`,
  `vow: true`, #6487): the party's vote, as before, with the page as its box.
- **Groudon's "say it to its face"** is always the hero's line when Kyogre
  came first (no extra choice).
- **The shore-side question** (who was right, Kyogre or Groudon) offers
  sea, land and sand ("neither: the sand").
- **Jirachi heals the team to full on every floor after the first** in
  Wish Cave, and says so once.
- **The two weathers alternate rain and sun** by game-day parity, from
  Movement 3 opening until the Clash.
- **The Story page is a Team Log tab**, and the act-complete card is a
  dialog after the old well.

Decided by the builder while finishing Act 2's non-art pieces (2026-11-03),
the owner may revisit:
- **The story host is the run's starter**, not the floor host: its run
  start names the boss scene every member plays (§3.8).
- **A story mission's objectives are the run's floors** (the boss floor
  included), and 75% of them earns a guest the beat on their own save; the
  dungeon clear itself is recorded for every member as before (it is not
  what the act gates read).
- **A guest whose own beat is due plays the starter's scene, not their
  own**: if the starter's save plays none, the guest's beat waits for a run
  they start themselves.
- **A witnessing guest records no choice** from the scene; their save asks
  it when they play the beat.
- **The epilogue is its own campaign** ("The Toll: Epilogue", order 25) with
  no real-time wait: the dinner is the next square entry after the act card,
  Saltlight the next Landing arrival (nudged, never pushed).
- **The Kecleon dinner plays if the team carried both messages**: the
  `kecleon-messages` board quest's second claim (`quest.kecleon-messages`,
  2026-12-14; from 2026-11-18 it stood in on `square.post-intro`, the
  trade post opened, and a save that played it then keeps it). The quest
  opens on Jirachi's day 2. The dinner is optional, and never due once Act
  3's A3-0a has played without it.
- **Ampharos at Saltlight is told from the Landing**, the A2-1a staging
  (over the `saltlight-dusk` painting), and the lamp holds past the second
  bell.
- **The festival crowd speaks in the festival scene**, not the hub chatter:
  the square's station keepers are not standing on the pier to say an
  overhead line, and the chatter's keys live under `story.chatter.*`.
  Fourteen lines, one per townsfolk.

## Open items

Checked against the code on 2026-12-12. Act 2 is built and released (§3.2);
#6489 (Team Rascal's tells, Latios by `latias-home`, Mewtwo's pay-off, the
story beacons) was closed on 2026-12-13;
this is what the design still leaves undone.

- #5072 done **Keep or drop the real-time waits for Acts 3 and 4** (§3.7,
  §8). Kept (owner, 2026-12-19): the Long Walk at the next dusk
  (`LONG_WALK_CLOCK`) and the Chasm the game day after the second festival
  (`ACT4_WALK_CLOCK`). The Team Log's Story page says when the next scene
  opens during each wait; the Chasm's walk, a trimmable scene, said
  nothing there until 2026-12-20 (`story-journal.spec.ts` pins both).
- #6487 done **The Vow UI** (§3.4, §3.2 item 8): the dimmed screen, the
  page written letter by letter and the pen, in `story-vow-page.ts` beside
  the story box. Vows 1 to 3 and "Keep it." (docs 70 and 71) are asked on
  it; what each records is unchanged. The pen sound is a stand-in, the
  text crawl's blip (`vowPen`), until the real one, generated 2026-12-21,
  is uploaded (doc 70's Open items, "The Vow pen's sound").
- #6488 done **Story in a party** (§3.8): a host-driven story run in a
  party is built (2026-12-15: the Back Lanes chase and the Skyreach climb,
  from the square and the gate), and so is the skip for a key scene a guest
  has already witnessed (2026-12-14, §3.8).
- none (proposed as a fleet ticket by job 10667) **The missed-objective
  list on the Story page** (§3.8, "Not built"): a run's floors are the only
  objectives the page lists today. #6488 closed without it.
- none (decided, §3.8) Hub scenes (the square, the Landing, the café) play
  per client from each client's own save, so a guest sees their own; they
  are never witnessed early, so they offer no skip.
- #6490 done **The Kecleon board quest** (`kecleon-messages`, item 5c),
  with the dinner gated on it instead of `square.post-intro` (2026-12-14,
  §3.2's built list).
- #6491 **Region maps, the rest** (§5): each region map is a Zosma world
  room since 2026-12-15 (`region:<id>`, doc 50 §5.1), and the notice board
  and the trailhead on each map are built (2026-12-14, §5); doors for the
  spine dungeons where a map has room are a later add-on, if the owner asks
  for them.
