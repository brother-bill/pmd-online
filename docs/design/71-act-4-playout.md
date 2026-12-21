# 71: Act 4, "The Silent Chasm": the playout

_Provenance: written 2026-11-03 in an operator session (story designer
brief), from [doc 68](68-four-act-spine.md) (the approved four-act spine),
[doc 70](70-act-3-playout.md) (Act 3's playout, written the same day) and the
source docs 13 (§2, §3, §8, §9 above all), 14, 15, 20, 60 and 61. Design
only: no code was changed. Part 1 of the build (Movements 0 to 3, the map
road, story descents) and part 2 (Movements 4 to 7, the credits, the
epilogue, the release) landed 2026-11-03; §19 to §21 record what the build
changed, the lines it wrote, and the decisions it took. §22 is the owner's
dialogue pass of 2026-11-29 (#5072 R30, R31, R60, R61). §23 to §27 record
the later passes and builds; §27 is Act 4's last pieces (#6496,
2026-12-14), and only the lantern wall's build is still open._

**Status: approved by the owner 2026-11-03** ("I like the writeup… begin
working on Act 4"). The §17 questions are taken as recommended, as the
owner did for Act 3; the owner may revisit any of them. **Built and
released 2026-11-03** (both `act4` campaigns; every beat built). The owner
may trim it after testing Act 2: every scene is marked **core** or
**trimmable**, and §16a shows the act with only its core scenes.

**How to read this.** §1 is the act on one page. §2 is the cast. §3 to §10
are the movements, scene by scene (id, tier, where, gate, what happens, full
dialogue for every S scene and the key H scenes), in the format of doc 68
§2. §11 is why the ending holds together, §12 sound and light, §13 the
ripples, §14 the voice sheets, §15 what must be built, §16 multiplayer,
offline and the wait, §16a core and trimmed, §17 the owner's questions, and
§18 the continuity check for the whole campaign.

---

## §0 What this act must do, and what it honors

**Job:** the answer to Azelf's question; a farewell; a return.

**The mirror** (doc 68 §1): Pecharunt, who binds so it will never be left,
and the Partner, who lets go. Under it, three smaller ones, each new here:
- **The hero.** Calyrex shows that the hero crossed *because they were
  holding on* (to someone already gone, so tightly their hands were full).
  The hero's last choice is to keep the grief and go: to let go of the
  person, not of the memory.
- **The Loyal Three and Ogerpon.** Three friends bound by sweets, and the
  "ogre" they robbed, who asks for them to be unchained rather than broken.
- **Spiritomb at Lastlight**, a hundred and eight spirits bound to one
  stone, cheerful about it, played entirely for comedy, so the theme has a
  joke in it before it has a farewell.

**The second mirror** (doc 68 §1): the Partner and the hero.

**Settled decisions this playout honors** (owner, 2026-11-03):
- The hero's loss: "someone who used to do a little dance when they ate
  something delicious". Never named, never shown (A4-1b).
- The Partner refused Dialga and does not undo time. The Partner's town
  **returns at the unbinding without its lost years**: the people are old,
  or gone (Urashima Tarō, doc 68 §7). Chime came from its Chimecho tower
  (A4-7c).
- Alakazam wakes at Pecharunt's unbinding. Charizard is seen at a distance
  at the return. Mid-credits: Tyranitar and Alakazam on the hill, with an
  empty third seat they leave empty (A4-6b).
- Zangoose keeps the party post until Chime, freed, asks for it back
  (A4-7b). Chime returns its own small bell to the Partner (A4-7b).
- Ho-Oh's cracked bell hangs at the Old Well if the team took it; only the
  Partner's bell rings at the farewell (A4-4b, A4-5d).
- Jirachi stays asleep. It is heard once, as a yawn among the voices at the
  return, and nothing reads it (A4-6c).
- `loyal-mercy` is the campaign's one mechanical ripple (A4-5c).
- Every act ends on an S scene: this one ends on the return (A4-6c).
- No em dashes. English only.

---

## §1 Shape

Seven movements, then credits, the return, and an epilogue. The act opens on
`act3.complete`.

| # | Movement | Required dungeons | Optional, read by the story | Gate | Key scenes | Wait proposed |
|---|---|---|---|---|---|---|
| 0 | Two Seats | (town) | | `act3.complete` | A4-0a | |
| 1 | The Forgotten King | **Apple Woods** (Calyrex) | Tiny Meadow (Enamorus) | A4-0a | A4-1b, A4-1c | |
| 2 | Chains | **Rock Path** (Okidogi), **Side Path** (Munkidori), **Forest Path** (Fezandipiti), any order | | A4-1c | A4-2b, A4-2c, A4-2d | |
| 3 | The Ogre's Masks | **Uproar Forest** (Ogerpon) | Crystal Cave Depths (Terapagos) | all three Paths | A4-3a | |
| 4 | The Last Night | (town: Festival #2, the walk to the gate) | | A4-3a | A4-4a | **the descent opens the game day after the festival** (§16.3) |
| 5 | The Silent Chasm | **Silent Chasm** (Pecharunt), story descent | | the next game day | A4-5a, A4-5c, A4-5d | |
| 6 | Credits and the return | | | A4-5d | A4-6b, A4-6c | |
| 7 | Epilogue | (town, the Partner's town) | | A4-6c | A4-7a, A4-7b, A4-7c | |
| | | **6** required | **2** optional | | | |

This matches doc 68 §1 (6 required of 8). The campaign's total stays **31
required of 44**: Act 1's 7 of 10, Act 2's 10 of 15, Act 3's 8 of 11, and
these 6 of 8.

**Regions.** Apple Woods and Tiny Meadow are in **the Hollow Crown**
(registry 86 to 96); the Paths, Uproar Forest, Crystal Cave Depths and the
Silent Chasm are in **the World's Edge** (97 to 104). Doc 68 §1 said "the
World's Edge, by a road the Act 3 map opens"; it now says both regions. Both
are closed to an Act 3 player by their travel gates today (Sunless Span or
rank 7; Hollow Crown or rank 8). **The map opens a road**: a new story road,
`the-map-road` (`STORY_ROADS` in `regions.config.ts`, §19), drawn at
`act3.map`, which unlocks exactly this act's eight dungeons and nothing else
in those two regions (§17 Q3). On the Dungeon
Gate, the road is drawn in Alakazam's handwriting from the Northern Reach to
the edge of the world.

**The doors open with their movements** (owner R59, 2026-11-28). Each door
on the road opens when its Keeper's beat comes due, never all eight at the
map: Apple Woods and Tiny Meadow with Two seats (A4-0a), the three Paths
with "Hold it for me" (A4-1c), Uproar Forest and Crystal Cave Depths once
the three chains have snapped (Uproar Forest also keeps its three Paths
cleared), and the Silent Chasm with the walk (A4-4b). A story descent is
decided by the Keeper's beat being due at the run's start, so a door open
before that was a door into the dungeon's full depth at its own level (Side
Path: 76 floors and a Keeper on B77F, Lv. 97), which is how a player met
Munkidori 77 floors down. A door the story opened stays open after its
Keeper falls: that is the full depth, for the post-game. A save from before
keeps every door it had (`UnlockSeed`, doc 21 §3.5).

**The long dungeons are the post-game's.** The story asks for the 31
required dungeons and the optional ones its beats read (doc 21 §2.6), and
never for a dungeon past Act 3 at full depth. Every dungeon numbered 47 to
90 and 93 to 98, and the depth below each Keeper here, is left to free play
and to later stories.

**Floors: every dungeon in this act is a story descent.** The registry's
lengths here are 56 to 99 floors (Apple Woods 59F, Tiny Meadow 56F, Rock
Path 75F, Side Path 77F, Forest Path 81F, Uproar Forest 85F, Crystal Cave
Depths 91F, Silent Chasm 99F), so each runs as doc 68 §3.9's capped descent
at Act 4's level band (DL 48 to 53, Act 3's ramp carried on: lowered by
the owner in R59 from §17 Q4's DL 51 to 59), with the stairs below the
Keeper roped off and the full depth left to free play. Proposed descent lengths (§17 Q4):

| Dungeon | Story descent | Full | Halfway floor (free play, registry `halfway`) |
|---|---|---|---|
| Apple Woods | 20 | 59F | B29F **the King's Table**: an apple-wood table laid for guests; eating there fills the belly (Calyrex's rule: kings feed their guests) |
| Tiny Meadow | 15 | 56F | B28F **the Ribbon Field**: a meadow of untied ribbons and one merchant |
| Rock Path | 15 | 75F | B37F **the Toll House**: the Loyal Three's empty toll booth after the unbinding, a mural of three friends sharing sweets |
| Side Path | 15 | 77F | B38F **the Bush by the River**: Munkidori's berry bush, which always has berries |
| Forest Path | 15 | 81F | B40F **the Mirror Pool**: Fezandipiti's pool; the reflections are a step behind |
| Uproar Forest | 20 | 85F | B42F **the Festival Clearing**: Ogerpon's own small festival, lanterns in the trees |
| Crystal Cave Depths | 20 | 91F | B45F **the Stellar Hollow**: Terapagos's sleeping chamber, a rest floor |
| Silent Chasm | **40** | 99F | Story: B20F **the Lost and Found** (A4-5b). Free play: B49F **the Empty Hoard**, chains hanging slack, a camp, Pecharunt's spare shell |

The game says there is more, every time (doc 68 §3.9): the Keeper's last
line in each scene leaves room for it, and the Dungeon Gate reads "Story:
20 of 59 floors". While a descent applies, the Gate's row states the
descent's levels too (Apple Woods "Lv. 48–52 · Boss Lv. 53", not the full
depth's 89 to 94; R59).

**The step out of Act 3** (R59, measured 2026-11-28 with the
`progression.spec.ts` model: four kills a floor, every floor walked, no
missions). Act 3 ends at Vast Ice Mountain, DL 46 (floors Lv. 46 to 50,
boss 51). §17 Q4's band (level index 52 to 60) was DL 51 to 59. A player
who clears the story's own dungeons and the story bosses with scenes of
their own (not R55's nine voiced guardians) enters Vast Ice Mountain at about Lv. 43 (3 under, the ±3 doc 02
§3 aims for), but met Apple Woods at about Lv. 45 against DL 51 (6 under)
and the Silent Chasm at about Lv. 50 against DL 59 (9 under): the descents
are short, so they pay less than Act 3's 24- to 28-floor dungeons while the
band climbed 2 a movement.

**Decided (owner, R59, 2026-11-28): the band is DL 48 to 53**, level index
48, 48, 50, 50, 50, 51, 53, 54 in §1's order (Apple Woods and Tiny Meadow
48, the Paths 50, Uproar Forest 51, Crystal Cave Depths 52, the Chasm 53).
The same model enters Apple Woods at about Lv. 45 against DL 48 and the
Chasm at about Lv. 49 against DL 53: 3 to 4 under, as Act 3. A player who
also beats the nine voiced guardians of Acts 2 and 3 (doc 21 §2.6; all
optional, all on the story browser's line since R55) enters Apple Woods at
about Lv. 49 and the Chasm at about Lv. 53: level with the band. The
lengths are unchanged.

**Grind or press on** (the owner, same answer: "unlock several dungeons at
once so players can choose to grind or skip ahead"). Beside each movement's
door, the player already has several optional dungeons open at once at the
band, none of which the story requires: the Northern Reach's last four
(Northern Desert, Craggy Coast, Mystifying Forest, Darknight Relic, DL 45 to
49), all open since the road north, and the Lantern Marches, twelve
dungeons at DL 50 to 60 that open together on Darknight Relic's clear.
`act4.campaign.spec.ts` holds both, so a gate change cannot take the choice
away. A player who wants the story walks straight to the next door.

**Order of play, as most players will meet it:** Tyranitar on the stone
with the map; Harrowfield and its carrot; Calyrex, the meal, the little
dance, the crossing; the bell offered and refused that night; Lastlight, and
the three Paths in any order, a chain snapping on each; Ogerpon and her
masks; the second Lantern Festival; the town walks the team to the gate;
Darkrai at the Chasm's mouth; the Lost and Found at B20F; Pecharunt at B40F;
the unbinding, the farewell, the bell; credits; the hill; the return; the
names; the post; the Partner's town at dusk.

---

## §2 Cast

### §2.1 New places and their people

Rows in doc 60's format; doc 20's rule (a want, a grudge, opinions before
omens) for each.

**The Hollow Crown: Harrowfield**, a harvest village at the edge of Apple
Woods, where the first carrot of every harvest is left on an old stone "for
nobody, apparently". Calyrex's forgotten shrine (canon: Calyrex lost its
power when the people of the Crown Tundra forgot it). Map: the
`fertile-valley` friend-area painting or an EoS farmland ground (art check,
§15). Zosma world room. **Trimmable** as a map; A4-1b does not need it, but
the carrot does (fallback: Calyrex asks for "harvest" without the carrot,
§4).

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines |
|---|---|---|---|---|---|---|
| **Miltank**, the farm's matron | Brisk, kind, unsentimental | The harvest in before the rain | The rain | Leaves the first carrot on the stone every year and doesn't know why | **"Saves me the walk."** | "First carrot goes on the stone. For nobody, apparently. Take it up the woods if you're going. Saves me the walk." · "Rain Tuesday. Rain Wednesday. Rain owes me a week." |
| **Skwovet**, the village hoarder | Anxious, generous with everyone else's things | Enough for winter | Greedent, "who hoards like it's a personality" | Stuffs everything into its cheeks (canon) | **"Stockpiling."** | "Stockpiling. For winter. It's always nearly winter, if you think about it." · "I've got four apples and a spoon in here. I don't know whose spoon." |
| **Applin**, who will not come out | Shy, dry, inside an apple | To be left in the apple | Anyone who knocks on the apple | Lives inside an apple (canon) | **"No."** as a complete answer | "No." · "…Still no. Nice try, though." |

**The World's Edge: Lastlight**, the Lampkeepers' farthest outpost, a single
lamp on a post at the end of the road, unlit for years. The mirror of
Saltlight's lighthouse: the guild's first lamp and its last. Map: an EoS
cliff-top ground with a lamp post. Zosma world room. **Trimmable** (fallback:
the Paths open straight from the Dungeon Gate).

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines |
|---|---|---|---|---|---|---|
| **Kirlia**, keeper of Lastlight's board (from the shipped `loyal-three-*` quests) | Calm, perceptive, tired | Travelers to get through the Paths in one piece | The Loyal Three, at first; later, whoever bound them | Feels the moods of the people near it (canon: Kirlia senses its trainer's feelings) | **Names your mood before you do**: "You're nervous. It's fine. So am I." | "You're nervous. It's fine. Everyone who reads this board is nervous." · "They're not bullies. They're the bullied, in masks." |
| **Spiritomb**, the outpost's groundskeeper | Cheerful, crowded, comic | To be one of something | The keystone, "and the hundred and seven others, frankly" | It is a hundred and eight spirits bound to one stone (canon: the Odd Keystone) | **Speaks as "we", then argues with itself** | "We're a hundred and eight. We're fine. Nobody asks how we're fine." · "We'd like a holiday. Forty of us would like a holiday. The rest are being difficult." |
| **Lampent**, the lamplighter | Gloomy, trying very hard to be less ominous | To light a lamp without anyone flinching | Its own reputation (canon: Lampent lingers where someone is about to pass on) | Hovers too close and apologizes for it | **"I'm not waiting for anyone. I'm just… near."** | "I'm not waiting for anyone. I'm just near. Helpfully near." · "I lit the lamp. Somebody screamed. I'm working on it." |

**The Partner's town: Evensong** (placeholder name, keyed like every
placeholder, doc 13 decision 1): the town of the evening song, returned at
the unbinding without its lost years (A4-7c). A new district map, the most
expensive set in the campaign (doc 13 §9: "the single most expensive tear in
the budget and worth it"); its fallback is the still painting the Act 3
door already needs (doc 70 §14 item 4), with narrated subtitles.

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines |
|---|---|---|---|---|---|---|
| **Someone small**, now old (proposed species: **Togekiss**, who was a Togepi then, §17 Q1) | Warm, wry, unhurried | Nothing now; it waited long enough | The Partner, for always being late to the evening song | Sits on the blue step it used to wait on | **"Same step."** | "I waited on the step. Then I got old and sat on it instead. Same step." · "Late for the song. Same as always. Same step." |
| **Slurpuff**, the baker's apprentice, now the old baker | Proud, slow, smells of sugar | To open the bakery one more morning | The new oven "that nobody remembers lighting" | Can smell what someone wants to eat (canon: Slurpuff's nose) | **Tells you what you're hungry for** | "You're hungry for a bun. With the sugar on top. You always were." · "I'm too old to open. I open anyway." |

### §2.2 Returning, and changed

- **Tyranitar**, alone, with Alakazam's spoon, and Starly perched on his
  head. A guest ally on the Paths and the descent (trimmable).
- **Team Rascal** in the town openly; **{{nib}}** by the nickname from
  `nib-nickname` until A4-7a.
- **Zangoose** at the party post until A4-7b.
- **Chime**, bound, at the Chasm's halfway floor (A4-5b); freed at the
  unbinding; back at the post in A4-7b.
- **Darkrai** at the Chasm's mouth, by `darkrai-verdict` (A4-5a).
- **The lake trio** at the edge of the unbinding (A4-5c): Uxie remembers its
  third point.
- **Alakazam**, Silenced since doc 70 A3-7e; wakes at the unbinding (A4-6b).
- **Charizard**, at a distance, once (A4-6c).
- **The whole square** at the Festival, the walk to the gate, and the return.

### §2.3 The Keepers and bosses of this act

Calyrex (with Glastrier and Spectrier), the Loyal Three (Okidogi, Munkidori,
Fezandipiti), Ogerpon, Pecharunt; optional Enamorus and Terapagos. Voice
sheets in §14.

---

## §3 Movement 0: Two Seats

**A4-0a, "Two seats"** (E, **core**, key, the square, the morning after Act
3's card; beat `act4.two-seats`). Tyranitar is sitting on the crossroads
stone where Jirachi slept, holding a spoon. He has been there all night.

> **Starly:** Seventeen hurrying, two strolling, one sitting. Chirp! Sorry. Habit. …Can I perch?
> **Tyranitar:** …Stay.

Starly perches on his head. Tyranitar does not move for the rest of the
scene, or, as far as the town can tell, the rest of the act.

> **Partner:** Hi.
> **Tyranitar:** Hi.
> **Tyranitar:** Map?
> **Hero:** We've got it.
> **Tyranitar:** Good. Read.

The hero unrolls it. The road is there: under the mountain, along the edge
of the world, and down. In the margin, in Alakazam's hand: *Should have
drawn where it went.*

> **Partner:** …He wrote it in the margin. He actually wrote it.
> **Tyranitar:** Always does.
> **Partner:** Come with us.
> **Tyranitar:** _(a long pause; he looks up, at the bird on his head)_ …Bird stays.
> **Starly:** Chirp!
> **Tyranitar:** Yes. Come.

The Dungeon Gate opens `the-map-road`: a dotted line drawn in Alakazam's
handwriting across the Hollow Crown to the World's Edge, with the eight
doors of this act along it. Tyranitar joins as a guest ally (the doc 05
path) for the Paths and the descent; Starly stays in the square and perches
on the stone instead. If this is trimmed, Tyranitar stays on the stone and
the scene ends on "Good. Read." As built, the scene plays whole: part 1
left out "Come with us" to "Yes. Come." for want of a guest ally (§21 item
1), and since §26 (2026-12-15) it plays them after "Always does.", with
Starly on Tyranitar's head for the whole scene rather than on the stone.
The road it opens is on the Dungeon Gate's map since 2026-12-14 (#6702):
Act 4's segment of `CAMPAIGN_ROUTE`, drawn as the dotted red line in
Alakazam's hand once the act is open (§27).

---

## §4 Movement 1: The Forgotten King

**A4-1a, "Harrowfield"** (E, trimmable, region map, first visit). Miltank at
the old stone with a carrot.

> **Miltank:** First carrot of the harvest goes on that stone. My gran did it. Her gran did it. Nobody remembers who for.
> **Miltank:** Take it up the woods, if you're going. Saves me the walk.

The **shrine carrot** goes in the bag (a key item, read in A4-1b). Skwovet
offers the team a spoon from its cheek. Applin says no.

**A4-1b, Apple Woods: Calyrex** (S, **core**, key; beat `act4.calyrex`).
Story descent, 20 floors. The scene runs in three parts, on doc 13 §12 rule
6 (comedy is placed one breath before the gut-punch): the steeds, the meal,
the crossing.

*The steeds.* A clearing of old apple trees. Glastrier and Spectrier, the
king's two horses (canon, the Crown Tundra), nose to nose.

> **Glastrier:** _(a snort like a pond cracking)_ I carry the king.
> **Spectrier:** _(a whinny from the wrong direction)_ I carry the king.
> **Glastrier:** You carried him to a picnic.
> **Spectrier:** It was a state banquet.
> **Glastrier:** There were sandwiches.
> **Spectrier:** STATE sandwiches.
> **Calyrex:** _(a rustle of leaves, like a bow)_ We are standing right here. We can hear you both. We would prefer to walk, today.
> **Calyrex:** Ah. Guests. Welcome to our kingdom. It is these woods. And the field. Half the field. The half with the fence.
> **Calyrex:** We are the King of the Bountiful… _(a pause)_ …the Bountiful… We had a word. It was a good word.

*With the shrine carrot:*

> **Hero:** _(holding it out)_ Somebody in the village left this on a stone. For nobody, they said.
> **Calyrex:** _(very still)_ …For US. For… HARVEST. There it is. The King of the Bountiful Harvest. _(to the steeds)_ You see? Somebody remembered.
> **Glastrier:** I remembered.
> **Spectrier:** I remembered first.

*Without it:* "**Partner:** …Harvest? / **Calyrex:** Harvest. Yes. Thank
you. People stopped leaving us carrots, and the words went first."

> **Calyrex:** It is a dreadful thing, being a forgotten king. One is still obliged to be fought. Shall we get it over with? Gently. We are mostly leaves.

Fight (Testing; Calyrex alone, the steeds watching and commentating in the
battle log, one line each per phase).

*The meal.* Afterwards, a long table of apple wood appears where the fight
was: apples, roots, a pie.

> **Calyrex:** Now. Kings feed their guests. It is the one rule we still remember perfectly. Sit.

The team eats. The hero takes a bite of something very good and, without
meaning to, **does a little dance**: a small two-step wiggle in place (a new
hero emote, any species, §15 item 9).

> **Partner:** …What was that?
> **Hero:** What was what?
> **Partner:** You did a… a thing. A little dance.
> **Hero:** I didn't.
> **Partner:** You DID! Just now! With your feet!

(Species garnish, doc 13 §13: a Totodile Partner, whose own tic is a little
celebration dance, doc 60 §2.1, says instead: "That's MY dance. …No. It
isn't, is it." The scene plays the same without it.)

> **Calyrex:** _(no longer joking; every leaf on it still)_ …You did. Where did you learn it?
> **Hero:** I… don't know.
> **Calyrex:** We do. A harvest king sees what a meal remembers. It is the one gift that did not leave us with our name.
> **Calyrex:** Would you like to see where it came from? You may say no. It will hurt either way. Later, or now.

One-option prompt: **"Show me."** (the hero's choice to look, not a branch).

*The crossing* (doc 13 §2's third twist, unabridged, rewritten for the
owner's loss). Black screen. Narrated subtitles, second person, no portrait,
each after its sound, in the cold open's format (A1-1). Music: "Escape
Through the Snow" (DX), crossfading in at "Show me." (ticket #5223: the
meal's track used to carry it; this planned "I Saw Something Again…", low,
then nothing, a spookier track than a kitchen remembered).

1. *(a kettle)* A kitchen. Somebody's. The light is the yellow of a lamp
   that was always on.
2. *(a chair creaks)* Someone across the table takes a bite of something
   good, and does a little dance in their chair. A small one. They always
   did.
3. *(a laugh, close)* You laugh. You always did, too.
4. *(nothing)* …The kitchen again. The chair is empty. You leave the lamp on
   anyway.
5. You keep everything where they left it. The cup. The coat on the hook.
   You hold on so tightly there is no room in your hands for anything else.
6. Nobody can reach you. You make sure of that.
7. **(Vow 2 colors one line, doc 13 §8)**: `answered`: *You don't know yet
   that you are about to answer something.* / `both`: *Somewhere very far
   away, somebody is about to make a wish.* / `look`: *Somewhere very far
   away, somebody small is sitting on the edge of a well.*
8. *(wind, very far off)* One night, in the dark, a voice. Small. Very far
   away. Asking for someone. Anyone. To remember with.
9. It sounds like them.
10. *(a cup set down)* You let go of the cup to answer.
11. **(`yveltal-question` adds one shot, doc 13 §8)**: `admit`: *The room
    you couldn't get into is a kitchen. The door was always open.* /
    `deny`: *You told a Keeper "no one". The chair is someone.* / `silent`:
    *You never said it out loud. You don't have to. It's a kitchen.*

Nothing is named and nothing is shown: no species, no face, no name. The
player fills it in (owner).

Back to the woods. A long silence (4 seconds, no box). The Partner's first
line reads `yveltal-question`:
- `admit`: "…That's the sad room. Isn't it."
- `deny`: "…You said no one."
- `silent`: "…"

> **Partner:** You came because it sounded like them.
> **Partner:** You came across all that dark because you thought I was somebody you'd lost.

**Choice `crossing-reply`** (new ripple; a tone choice):
- "I came because somebody asked. That was you." (`asked`)
- "I'd come again. Knowing." (`again`)
- "(Do the little dance.)" (`dance`)

The Partner's reply:
- `asked`: "…Yeah. It was me. It was just me."
- `again`: "Don't. Don't say that like it's easy." _(beat)_ "…Thank you."
- `dance`: The hero does the little dance, badly, on purpose. The Partner
  laughs, and the laugh turns into crying halfway through, and neither of
  them stops. "That's so unfair. That is SO unfair."

Then Calyrex, thinking out loud, the scene's one revelation (and not a new
one: Uxie's rule from A2-5a, made personal):

> **Calyrex:** _(a long rustle)_ …The lake one. The one with the shelves. It told you the rule? The ties and the place go home together.
> **Calyrex:** When the chained one at the edge of the world opens its hands, everything it holds goes home. Your memories with them. And then…
> **Calyrex:** We would rather not finish that sentence at dinner.
> **Partner:** Then I'll finish it. Then you go home.
> **Partner:** _(the bell in their paw)_ …I knew. Uxie said. I just didn't… I didn't KNOW.
> **Calyrex:** We are sorry. Remembering is what a harvest king has left to give. We hand it out with the pie.

The steeds, for once, both lower their heads and say nothing. Calyrex's
last line, as the team leaves, is the descent's "there is more" (doc 68
§3.9): "The orchard goes down another thirty-nine floors. We planted them in
a hurry, a long time ago. Come back and eat there, one day." **Writes**
`act4.calyrex`, `crossing-reply`.

**A4-1c, "Hold it for me"** (E, **core**, key, Harrowfield at night, or the
plot if the map is trimmed; beat `act4.hold-it`). Doc 13 Act 7's scene,
kept, with its line whole. The vignette format (A1-6).

> **Partner:** Here. Take it.
> **Hero:** It's yours.
> **Partner:** It's the only thing I've got from before. You don't have anything from before. Not yet. So you'd have one thing that's yours, when you… if you…
> **Hero:** Hold it for me.
> **Hero:** Then I have a reason to come back.
> **Partner:** _(a long beat)_ …That's not fair. That's such a good line. I'd decided to be sad.
> **Partner:** _(putting the bell away)_ Okay. I'll hold it.
> **Partner:** I started counting again, by the way. Don't ask what from.

(They lost count in Act 3's long walk, doc 70 A3-2b. What they are counting
now is the days left. Nobody says so.)

**A4-1d, Tiny Meadow: Enamorus** (H, trimmable, optional). Doc 13's "love
that binds vs love that frees, said plainly", made into a character with a
want instead of a speech: a matchmaker who ties people together with
ribbons, and is just beginning to notice it never holds.

> **Enamorus:** _(a gust of spring wind, then a laugh)_ Love! Love, love, love. Hello! Are you two together? You look together. Let me tie you.
> **Partner:** Tie us?
> **Enamorus:** A ribbon. Wrist to wrist. Then you never lose each other! _(beat)_ …People mostly take them off. I don't know why. They're lovely ribbons.
> **Enamorus:** I tied the two shopkeepers in your square, once. And the lighthouse to the lamp. And the dragon to the one with the spoons.
> **Enamorus:** _(thinking)_ …It didn't hold. It never holds, when I'm the one doing the tying.
> **Enamorus:** Hm. Maybe the tying is the… no. Lovely ribbons. …Hm.

Fight (Gimmick-lite: Enamorus ties two party members together for a turn).
Outro: Enamorus gives the team **a ribbon, untied**: "Here. Not tied. Just a
ribbon. You decide what it's for. I'm told that's better. I'm trying it."
Read at the Festival (A4-4a): the Partner ties it, loosely, to their
lantern.

---

## §5 Movement 2: Chains

**A4-2a, "Lastlight"** (E, trimmable, region map, first visit). The guild's
farthest lamp, unlit. A letter from Ampharos is pinned to the post ("…I'll
get there. Light it if you pass. I meant to come myself. I write letters
instead. Lanturn says I should stop doing that."). Lampent lights it; Kirlia
flinches, then apologizes; Spiritomb is delighted ("Forty of us cheered.
The rest are being difficult."). Kirlia's board carries the shipped
`loyal-three-rumor` and `loyal-three-hunt` quests, unchanged in substance
and moved to unlock from this scene (§15 item 16).

> **Kirlia:** You're nervous. It's fine. Everyone who reads this board is nervous.
> **Kirlia:** Three masked bullies hold the Paths. They take a toll. The toll is always something you'd miss.
> **Kirlia:** _(feeling something from the hero)_ …You've been somewhere sad. Recently. Be careful on the Paths. They can smell it.

**The Loyal Three** (S ×3, **core**, key, one per Path, any order; beats
`act4.okidogi`, `act4.munkidori`, `act4.fezandipiti`). Doc 13 Act 8's arc,
kept: each fight ends in **the chain snapping**, three lines as themselves,
then Pecharunt's toxin drags them back down.

Canon, kept accurate: the Loyal Three (Okidogi, Munkidori, Fezandipiti) are
Pecharunt's retainers in Kitakami, bound to it by its mochi, with the Toxic
Chain ability it gave them; in the legend they stole Ogerpon's three masks.
Here each wears one stolen mask over its face as a trophy (the shipped
quests' "masked bullies"), and drops it when its chain snaps:
Okidogi the **Cornerstone Mask**, Munkidori the **Wellspring Mask**,
Fezandipiti the **Hearthflame Mask**.

All three share one staging (§15 item 6): a fight; the chain glows and
breaks; the voice changes (portrait palette back to warm, slower text); three
lines; the chain re-forms and pulls them away up the path toward the Chasm;
the choice; the mask on the ground.

**`loyal-mercy`**, asked after each (doc 13 §8, the one mechanical ripple;
as built, three choice ids, one per friend: `loyal-mercy-okidogi`,
`loyal-mercy-munkidori`, `loyal-mercy-fezandipiti`, §19):
- "It wasn't your fault." (`kind`)
- "(Say nothing.)" (`silent`)

Each `kind` makes that one's wave in the finale break **one turn sooner**
(A4-5c). On `kind`, each gets one more line as the chain takes them.

**A4-2b, Rock Path: Okidogi** (Cornerstone Mask).

> **Okidogi:** _RAWF._ Toll road. Pay up. Everybody pays.
> **Hero:** What's the toll?
> **Okidogi:** Something you'd miss. That's the toll. That's always the toll.
> **Okidogi:** _(flexing; the chain on its neck glows)_ Nobody gets past. Guarding is what I do. Best guard there is.
> **Partner:** What are you guarding?
> **Okidogi:** The road. The… _(the chain flares)_ THE ROAD. Pay up.

Fight. The chain snaps.

> **Okidogi:** _(slower; younger)_ …Oh. Oh, no. Where are the other two? I'm supposed to guard them. That's my job. Not a road. Them.
> **Okidogi:** We were friends. Three of us. Somebody small gave us sweets and said, "Now you'll never leave me." We thought that was a nice thing to say.
> **Okidogi:** Don't let me go back to…
> **Okidogi:** _(the chain re-forms; the voice comes back)_ _RAWF._ Toll's paid. Off my road.

On `kind`: "…Guard them for me."

**A4-2c, Side Path: Munkidori** (Wellspring Mask).

> **Munkidori:** _Ki-ki-ki._ I know something you don't know.
> **Partner:** What?
> **Munkidori:** _(beat)_ …Forgot. _Ki-ki._ That's the joke. That's the whole joke. _Ki-ki-ki._
> **Munkidori:** _(its eyes glowing; a psychic itch)_ Your head's full of a kitchen. Can I have it? I'd keep it ever so carefully.

Fight. The chain snaps.

> **Munkidori:** …I used to know where all the good berries were. Every bush. I'd tell the other two first. Always first.
> **Munkidori:** It said it would remember us forever. It does. It's the only thing it does.
> **Munkidori:** Tell the big one I still know the bush by the river. He'll…
> **Munkidori:** _(the chain re-forms)_ _Ki-ki-ki._ Forgot again.

On `kind`: "…Ki. Thanks. Forget I said that. No. Don't."

**A4-2d, Forest Path: Fezandipiti** (Hearthflame Mask).

> **Fezandipiti:** _(a preening flutter)_ Look at me. No. LOOK. Isn't this chain becoming? Say it's becoming.
> **Hero:** …It's very purple.
> **Fezandipiti:** It's DIVINE.

Fight. The chain snaps.

> **Fezandipiti:** …It isn't becoming. It's heavy. It was heavy the very first day. I said it was pretty so I wouldn't have to say that.
> **Fezandipiti:** The other two think I'm vain. I am. I'm also the one who took the sweets first and held them out to the others. Tell them I'm sorry about that part.
> **Fezandipiti:** _(the chain re-forms; a flutter)_ Don't LOOK at me.

On `kind`: "…You can look. Just for a second."

After the third of the three (whichever it is), Kirlia, at Lastlight:

> **Kirlia:** They're not bullies. They're the bullied, in masks.
> **Kirlia:** _(holding the three masks the team brought back)_ These aren't theirs. There's a forest past the last Path. Something lives there that everybody calls an ogre. I'd start there.

---

## §6 Movement 3: The Ogre's Masks

**A4-3a, Uproar Forest: Ogerpon** (S, **core**, key; beat `act4.ogerpon`).
Doc 13's "the betrayed loner saved by being befriended, not bound: the
thesis proven positive one dungeon before it's tested at scale". Canon,
kept: Ogerpon of Kitakami, called an ogre by a village that told the story
wrong and honored the Loyal Three as heroes for "defeating" it.

The boss floor plays in the Hiding mood (doc 13 §11): Ogerpon is not in the
arena. A teal mask peeks out of a bush, and a cry, _Gapon!_, comes from
somewhere else. The team follows the cry three times across the floor
(§15 item 7). On the third, Ogerpon jumps out, frightened.

> **Ogerpon:** _(a clack of a wooden mask)_ _GAPON!_ …You smell like my masks. THIEVES.

Fight. Ogerpon fights scared, and hits hard (its canon Ivy Cudgel, the mask
swapping type with each phase).

Afterwards, the hero holds out the first mask.

> **Hero:** Here.
> **Ogerpon:** …_Gapon?_
> **Ogerpon:** _(taking it; the mask changes; stone-gray; it stands taller)_ You're… giving it back?
> **Partner:** And this one. And this one.
> **Ogerpon:** _(blue; then red; then back to its own teal)_ Nobody gives things back.
> **Ogerpon:** In the village they told the story wrong. They said the three were heroes and I was the ogre. I let them say it. Nobody asked me.
> **Ogerpon:** _(thinking; swapping masks without noticing, one mood after another)_ The three… they took my masks. They were mean. They were also… hungry-sad. All the time. Not ogres. Same as me.
> **Ogerpon:** Don't break them. Unchain them. Okay? _Pon?_

`loyal-mercy` read:
- all three `kind`: "You were kind to them. I can smell it on the masks."
- any `silent`: "One of the masks smells sad. Be kinder. Next time is soon."

> **Ogerpon:** _(the teal mask, a little crooked)_ There's a festival in your town? With lights? I've never been to a festival as a guest. Only as the ogre.
> **Ogerpon:** Can I come?
> **Partner:** You can come.
> **Ogerpon:** _GAPON!_

Ogerpon is befriended, not bound: it does not join the team here (§17 Q5
covers recruitment). It comes to the Festival. **Writes** `act4.ogerpon`.

**A4-3b, Crystal Cave Depths: Terapagos** (H, trimmable, optional). The
sleeping protector (doc 13) tests rather than fights. Its crowning of the
team (doc 13 Act 8) is replaced by Alakazam's map (doc 68 §1.3); what it
gives instead is light.

> **Terapagos:** _(a single crystal note)_ …Mm-hm. Small ones. Going down?
> **Terapagos:** Down there the quiet eats the light. Take some of mine.
> **Terapagos:** It's a shell. It's for keeping. Not keeping people. Keeping off.

A short test (it shields, the team must break the shell; canon: Tera Shell).
Reward: **the Stellar Lamp**, a key item that keeps the Chasm's dark floors
lit in the descent (A4-5a). No ripple; an item.

---

## §7 Movement 4: The Last Night

**A4-4a, Lantern Festival #2** (E, **core**, key, Whiscash's pond, evening;
beat `act4.festival`). Doc 13 Act 8's "the Partner's lantern is full this
time", with doc 68 §1.3's restorations: `blank-lantern` and
`bidoof-savings` are read here, and the town says the Lamp oath together for
the first time since Act 1. The festival helper from Act 2 (doc 68 §3.2 item
6), with the lantern wall (doc 20 §6: closed vocabulary; offline, the
authored set).

Every townsperson has a lantern line, carried by the chatter layer. The ones
that pay something off:

- **Bidoof** (`bidoof-savings`): on `refuse`, the whole gang carries one big
  lantern reading **THE NICE ONE**. "From the Fund. The Fund is up nine
  hundred Poké, business associate. That's growth." On `take`: a small
  lantern reading **MY BUSINESS PARTNER**. "Who TOOK my savings. Respect."
- **Tyranitar:** his lantern says **BOSS. CHARIZARD.** Two words.
- **Zangoose:** "CHIME (the post's yours when you want it)".
- **Team Rascal:** {{nib}}'s lantern is blank. Sableye: "Leave it blank.
  We'll fill it in when we know."
- **Whiscash:** a lantern with **M** on it.
- **The Kecleon brothers** (`kecleon-messages`, read as the beat
  `act2.epilogue.kecleon-dinner` having played, §19): if the dinner happened,
  one lantern carried by both, **MUM'S SHOP**. If not, two lanterns that
  bump on the water and drift apart and bump again.
- **Latias and Latios** (`latias-home`): `stay`, two lanterns tied
  together; `come`, one lantern carried by both.
- **Ogerpon:** a lantern that says **THE THREE**.
- **Lanturn** cannot come; Saltlight's lighthouse is visible on the
  horizon, lit, for the whole festival.
- **Celebi** (if met at Purity Forest, A2-1c), at the pond's edge again:
  > **Celebi:** _(a giggle from nowhere)_ Told you. Full.
  > **Partner:** You were right.
  > **Celebi:** I'm always right. It's very lonely. _(the wrong tense)_ I'll have been at the next part too. I won't say which.
- **For Jirachi:** the Partner floats a blank lantern, the way Jirachi did
  at the first festival. "For the star. So it knows." (Nothing reads it.)

**The Partner's lantern is full** (`blank-lantern`, doc 13 §8, written as
promised):
- **one name:** one name, written large. The camera does not show it. "I
  picked one. The others don't mind. I asked them."
- **the song:** the lantern is covered in small notes: the evening song,
  written out. "I heard it again. At the tower. So I can write it down now."
- **some things don't fit on lanterns:** every inch is covered in tiny
  writing: names, doors, the bakery, the blue step. "You said some things
  don't fit on lanterns. So I wrote really small."

If the team has Enamorus's ribbon, it is tied to the Partner's lantern,
loosely.

**The hero's lantern** has no words on it: a small drawing of someone doing
a little dance. The Partner sees it and says nothing.

Then Ampharos, at the water's edge, with the guild's lamp:

> **Ampharos:** …I'll get there. Everyone. Like at the start.
> **Everyone** _(one box, every portrait in a row, the words written letter by letter in unison)_**:** While one lamp is lit, nothing lit is lost.

The lanterns go out on the water. Music: the calmest night track from Act
2's festival, picked from the library (doc 68 §0.1: no preference).

> **Partner:** Tomorrow, then.
> **Hero:** Tomorrow.

The descent opens **the next game day** (the proposed wait, §16.3).

**Staged** (2026-11-20, `act4-festival-cutscene.ts`, on A2-4b's set): a dip
to black, and the hero and the Partner stand on the pier. Every remembered
choice is someone on the bank, on A2-4b's proven marks: Bidoof with the gang
(Sableye, Zangoose, Nib floating over them) when `bidoof-savings` was
answered, Tyranitar, the Kecleon brothers (one lantern between them after the
dinner, two that drift into each other without it), Latias and Latios when
`latias-home` was (two lanterns tied, or one carried), Ogerpon, and Ampharos
at the water's edge. Each lantern the narrator describes is set on the water
below its owner as the line plays (`setLanterns`); Whiscash is his own keeper
at the pier's end, turned and emoted over, his M lantern off the pier's end.
Celebi, when met, giggles from nowhere and then shows in the air at the far
edge. The Partner's blank lantern for Jirachi and then the full one go in off
the pier's end, the full one lit brightest (`bright`). For the oath the cast
turns to the pond and a glyph runs along the row, then everyone on stage
says it in one box, every face in a row and the words typed once
(`StoryLine.chorus`, `act4OathChorus`; built 2026-12-14, #6709): the hero,
the Partner, Whiscash and whoever this save put on the bank. Nobody walks;
reduced motion drops the dip, pans and hops, and sets every lantern lit at
rest. The lanterns on the water are the authored set: the lantern wall, a
player's own word from a closed list, is designed in
[doc 92](92-lantern-wall.md), and its build has landed: the contract
(#6713), api-time's half (#6714) and the client's (#6715, 2026-12-16).
This festival is also where the little dance is earned as an emote
(`act4.festival`, §27).

**A4-4b, "The walk to the gate"** (E, trimmable, the square, the next
morning; beat `act4.walk`). Doc 13's "the whole town walks the team to the
gate", and doc 68 §1.2's "the town walking down to the well". The town
walks the team across the square to the Dungeon Gate, past the Old Well.
Whiscash touches the rim on the way past ("For luck. Ho ho. It is now."),
and everyone behind him does the same. *If `faraway-ember` is `take`*, the
Partner hangs Ho-Oh's cracked bell on the well's rope post: "Hold this for
Ho-Oh. It's finished. It can wait here."

One line each, as the team passes (in the order they stand along the way):

> **Kangaskhan:** Third shelf. It'll be here.
> **Chansey:** Form 0, dear. There isn't a Form 0. Come back and I'll make one.
> **Persian:** I've opened you an account. Interest accrues while you're away. …Come back for it.
> **Magnemite:** BZZT. Return ratio required: one hundred percent. BZZT.
> **Kecleon (green):** Eighty. When you're back. Eighty.
> **Kecleon (purple):** A goodbye is a decision. Don't make it.
> **Munchlax:** Best of three. Best of five. Best of… best of you coming back.
> **Pelipper:** Regulation 7-C. All parcels returned to sender. All of them.
> **Manaphy:** Return. Properly.
> **Wobbuffet:** Will you come back? …That one isn't rhetorical either.
> **Sentret:** Nothing gets past me! …Except you lot, today.
> **Smeargle:** _(holding up a smudge)_ This is you two. It's a smudge. Smudges are honest. Signed, Smeargle.

(Smeargle's tic is a signature; written here as "signed, Smeargle" without
the dash in the shipped text, doc 60 §5.)

If trimmed, the Old Well bell moves to A4-7d and the walk is a fade.

---

## §8 Movement 5: The Silent Chasm

Story descent, 40 floors (B1F to B40F), at Act 4's band. BRT's "Silent
Chasm" track (it exists for dungeon 104, doc 14 §6) is the dungeon's music.
The graypatch grammar runs throughout: the deeper floors lose color, then
music, then footsteps (A1-5's treatment, floors 25, 30, 35). Tyranitar
walks with the team if A4-0a was kept.

**A4-5a, "The mouth"** (E, **core** (tiny), key, B1F entry; beat
`act4.mouth`). Reads `darkrai-verdict` (doc 68 §2.9):
- `concede`: the Chasm's mouth is black with nightmares. Darkrai stands in
  it. "I kept it dark. Nothing else wanders in. You understand now."
  "Evensong is down there. Everything that went quiet is. Go and fetch it
  back up." It parts the dark for the team and no one else. "Get out.
  …Come back out, I mean. Come back out."
- `condemn`: Darkrai has lifted its nightmares, everywhere. The mouth is lit
  instead by a line of the guild's lamps. Darkrai stands among them,
  uneasy. "You were right. I'm glad I was not. Lamps. It's lamps now.
  They're so BRIGHT." "Every lamp has a name on it. I asked them to light
  one for Evensong. …It's the brightest. Go and fetch it back up."
- Both sides name Evensong, the town Darkrai remembered at Dark Crater
  (doc 70 A3-5b, owner #5072 R56: "if its relevant later in the story, it
  should be notable"): `story.act4.mouth.concede.evensong`,
  `.condemn.evensong`.

With Terapagos's **Stellar Lamp**, the descent's dark floors (B30F to B39F)
are lit; without it, they play as dark floors.

**A4-5b, "The Lost and Found"** (E, trimmable, B20F, the story descent's
halfway floor, doc 68 §3.9). A unique floor: the hoard's outer room.
Shelves like the Rascals' stash, but with no labels at all. On them: the
song of Vast Ice Mountain, as a frozen note hanging in the air; Alakazam's
map-pen, dry; a shell with the rest of an M scratched on it; a sign reading
EVENSONG, HOME OF THE EVENING SONG; and an empty hook, labeled in nobody's
handwriting, THE BELL.

Chime is here. Bound, keeping the shelves. It does not fight.

> **Chime:** _(no chime at all)_ One, two, three. _(with Tyranitar; without: "One, two.")_ Good.
> **Chime:** It's lonely down there. It's always been lonely down there. Go on.
> **Partner:** Why are you helping?
> **Chime:** I'm not. I'm counting. _(a soft chime)_ …I'm helping a little.
> **Chime:** _(turning to the empty hook)_ That hook is for your bell. I was going to hang it there myself. _(a soft chime)_ …I'm sorry. I'll keep saying it until somebody counts it.
> **Partner:** _(quietly)_ …That's one.

(Owner #5072 R63: Chime's remorse is said wherever the betrayal is. The
Partner counting the apology is not the verdict; that is still read at the
post, A4-7b.)

**A4-5c, Pecharunt** (S, **core**, key, B40F; beats `act4.pecharunt`,
`act4.unbinding`). The finale. Doc 13 §9, reconciled with doc 68: an
unbinding, not a kill.

Canon, kept accurate: Pecharunt is the Mythical Poison/Ghost Pokémon of
Kitakami that hides in a peach-shaped shell, makes mochi that bind whoever
eats them to it, and gave the Loyal Three their Toxic Chain; its own ability
is Poison Puppeteer (what it poisons, it also confuses) and its signature
move is Malignant Chain.

Staging: the bottom of the Chasm, a hollow where everything ever taken
hangs on chains like wind chimes: a music box, a mountain's song, a front
door, a name. They sway. Nothing rings. In the middle, a peach-shaped shell,
wobbling.

> **Pecharunt:** _(the shell pops open)_ _Ehehe~!_ Visitors! Nobody visits! Did you bring me something? You brought me something.
> **Pecharunt:** Oh. OH. It's the bell. You brought me the BELL. Mine.
> **Partner:** It isn't yours.
> **Pecharunt:** Everything down here is mine. Everybody too. Look. _(the chains sway; nothing rings)_ They never leave. Never ever. Isn't that nice?
> **Pecharunt:** Up there everybody leaves. They go home. They grow up. They forget you. Down here I keep them, and they keep me. I'm a very good keeper.
> **Hero:** You're a very good jailer.
> **Pecharunt:** _(the shell snaps shut; muffled)_ …Rude.
> **Pecharunt:** _(popping back out)_ Have a mochi! Everybody loves my mochi. You'll never be lonely. You'll never be sad. _(sing-song)_ You'll never have to remember the dancing one.
> **Hero:** …
> **Pecharunt:** I hear everything people forget. It's very noisy, being me.

To the Partner, reading `refusal` (doc 70 A3-2a):

> **Pecharunt:** And YOU. The old clock offered you home! The whole town! And you shut the door! Who shuts the DOOR?

The Partner answers with their own words from the tower:
- `trade`: "**Partner:** I'm not trading them. Not even for my town."
- `well`: the line they chose there, said again, word for word.
- `door`: "**Partner:** I didn't say anything. I just shut it." _(and the
  Partner reaches out and shuts Pecharunt's shell lid, gently)_

> **Pecharunt:** _(muffled, then out again)_ That's STUPID. Get them, my friends!

**Phase 1** (the fight, doc 13 §9): Pecharunt (Malignant Chain, Poison
Puppeteer) with three waves of the re-bound Loyal Three, one at a time.
**`loyal-mercy`**: each `kind` makes that one's wave break one turn sooner.
When a wave breaks, its line:
- Okidogi: "…I'm trying. I'm trying to guard you."
- Munkidori: "_Ki_… I remember the bush."
- Fezandipiti: "Don't look. I'm not pretty like this. …Look, actually."

**Phase 2** (scripted, no fight). The chains come for the party. The Partner
steps into them on purpose, bell in paw. Pecharunt speaks to the hero, in a
voice that is almost not its own, and the words are **Azelf's, verbatim**
(doc 68 §2.7, Vow 1):

> **Pecharunt:** Knowing the price now. Would you still have come?

The hero answers again, as they did at the lake (Vow 1 read):
- "Yes." → **Hero:** "Yes."
- "Ask me again at the end." → **Hero:** "This is the end. Yes."
- "(Say nothing.)" → the hero says nothing; **Partner:** "They don't have
  to say it. I was there."

> **Pecharunt:** I don't understand. You LOST everything. Why would you…
> **Partner:** _(stepping further in; the chains wind round the Partner's arms, and the Partner doesn't stop)_ You want somebody to stay. I'll stay. Not like that. I'll come and visit. I'll remember you. I remember a whole town. I can fit one more.
> **Partner:** You can be remembered without owning anyone. But you have to open your hands.
> **Pecharunt:** If I open them, everybody leaves.
> **Partner:** Yeah. Some of them. _(looking at the hero)_ That's how you know they were really there.

The Partner quotes the hero, reading `confession-reply` (doc 68 §2.9):
- "You didn't know." → "Somebody told me I didn't know. I didn't. You
  didn't either. That's allowed."
- "I'm glad it was you." → "Somebody told me they were glad it was me. I
  didn't believe it for ages. I do now."
- "(Take their paw.)" → "Somebody took my paw once, after I'd done
  something awful." _(holding a paw out, through the chains)_ "Here."

> **Pecharunt:** _(a very long time)_ …You'll visit?
> **Partner:** I've decided.

**The unbinding.** Pecharunt opens its hands. The shell opens all the way.
Every chain goes slack at once, and everything hanging in the hollow
**lifts**, slowly, like the festival's lanterns on the water going the
wrong way: up. A music box. A mountain's song. A spoon-shaped light. A
little one's name. A front door with a blue step. Three friends, falling
gently out of their chains and landing in a heap ("…There you two are,"
Okidogi says, from the bottom of it). A Chimecho, dropping to the floor,
free. A town. Music: "Don't Ever Forget…", rising.

At the edge of the light, three small shapes: the lake trio.

> **Uxie:** _Mm._ Shelf four. Everything on it. One: it's yours. Two: it was always yours.
> **Uxie:** Three. _(a pause)_ …I remembered three. Three is: I'm sorry it hurts.
> **Mesprit:** _Tee-hee…_ _(not laughing; nervous for the hero)_ Go on. Hold the other end.
> **Azelf:** _Hah._ _(says nothing else, and waits)_

(Uxie lost its third point in A2-5a: "Three… I've forgotten three. That has
never happened before." It comes back with everything else.)

**The hero remembers.** The screen fills with the lamp-yellow of the
kitchen, and the narrator, in the cold open's format: "You remember. All of
it. The kitchen. The cup. The little dance. Their name, which is yours to
know." Still nothing named, nothing shown.

Pecharunt, very small now, holds out one mochi in both hands.

> **Pecharunt:** …I can take it. The sad one. One mochi. You'd never have to…

One-option prompt, written by the pen of the Vow UI: **"Keep it."**

> **Hero:** No. I'll keep it. All of it. It's what's left of them.
> **Pecharunt:** …Even the sad bit?
> **Hero:** Especially that.
> **Pecharunt:** _(looking at the mochi for a long time, then putting it away)_ …Okay.

**Writes** `act4.unbinding`, and every Silenced thing's return (Alakazam,
Nib, Kyurem's Refrain, the Partner's town, the mochi-bound, the Loyal Three,
Chime).

**A4-5d, "The farewell"** (S, **core**, key; straight on from A4-5c; beat
`act4.farewell`, Vow 3). Doc 13 §12 rule 7: no jokes. The pull begins. The
edges of the hero go faint, **not gray but bright**: this is the crossing
reversing, not the Silence (the color grammar matters; §15 item 10).

> **Partner:** Oh. Oh, no. It's now. Isn't it.
> **Partner:** I knew. Uxie said. Calyrex said. I knew, and I did it anyway. I'd do it again. I hate that I'd do it again.
> **Partner:** _(holding the hero's paw, tight; then looking down at their own paws, holding on)_ …Look at me. Holding on. Like that.
> **Partner:** _(opening their paw; putting the bell into the hero's)_ You said hold it for you. I held it. Now you hold it for me.
> **Partner:** Then I've got a reason for you to come back.

**Vow 3** (doc 13 §8: what the hero says as they fade; echoed on the hill).
The Vow UI: the screen dims, the Partner watches, the pen.
- "I'll remember you."
- "Thank you for wishing."
- "Keep count for me."

The hero says it. **The Partner lets go.**

**The bell rings.** For the first time in the game. One clear ring, the one
new sound effect of the campaign (doc 14 §6), with everything else silent.
The hero is gone, and the sound goes with them.

The Partner, alone in the light of the opened Chasm, with Chime, the Loyal
Three and a small Pecharunt at the edges of the frame:

> **Partner:** …It rang.
> **Partner:** _(a beat)_ Day one.

Cut to black. **Writes** `act4.farewell`, Vow 3. Ho-Oh's cracked bell, if
it hangs at the well, does not ring; nothing else rings (doc 68 §1.3).

---

## §9 Movement 6: Credits and the return

**A4-6a, Credits** (**core**, system). Over the Partner at the guild, telling
new recruits the story (doc 13 §9: "remembering out loud"). Stills from the
player's own Team Log: the act cards' three moments each, the vows in the
player's own answers. Three subtitled lines in the Partner's voice, between
the credit blocks:

> *So there's this beach.*
> *And somebody's face-down in the sand, and I'm like, you'd better be breathing.*
> *…No, it's a good story. It's got a bell in it.*

Music: "Ending Theme" (EoS), then "Epilogue Theme".

*Built (2026-12-14).* Pecharunt's `after` block sets the guild hall
painting with the recruits on the rug, says `credits.1` under "Ending
Theme", and then a `{ credits }` Keeper direction opens the roll
(`CREDITS_ROLL_DIALOG`, `CreditsRollDialogComponent`). It reads this
client's own save (`creditsRollData`, `keeper-credits.ts`) and rolls, in
order: the game and its author; the Partner's first line; each finished act
card's three moments (`CREDITS_ROLL_ACTS`: Acts 2 and 3; Act 4's card opens
after the Return, so its act is never finished when the credits roll), each
a still on its scene's story painting with the moment as caption; the
second line; the three vows in the player's own answers (a vow never
answered is left out); the third line; the generated name list
(`CREDITS`, what Settings → Credits shows: the sprite and portrait artists,
the file credits by role, each authored work as "work — author"); and a
pointer to Settings for every license and source. It scrolls by itself,
and pages under Reduce motion; Pause stops it by keyboard, pad or touch
(WCAG 2.2.2), and a paused roll can be scrolled by hand. Continue, the X,
B or Escape close it back into the scene, which goes on to "Epilogue
Theme", `credits.8` and `.9`. Its tuning is `BALANCE.creditsRoll`.

**A4-6b, Mid-credits: "Three seats"** (E, **core**, key; beat
`act4.three-seats`). The hill above town, dusk. Tyranitar is sitting on the
grass with two empty places beside him; Starly on his head. Footsteps.
Alakazam walks up the hill, sits down in the middle place, and floats a
spoon out of somewhere.

> **Alakazam:** The map in the guild is out of date.
> **Tyranitar:** Yes.
> **Alakazam:** _(looking at the third place, for a while)_
> **Tyranitar:** Leave it?
> **Alakazam:** Leave it.

`alakazam-charter` (doc 13 §8; doc 70 §10.1): on `pay`, one more exchange.
"**Alakazam:** …At least the paperwork survived. / **Tyranitar:** Yes."

The third place stays empty. Nobody moves into it. Cut.

**A4-6c, "The Return"** (S, **core**, key, act finale, post-credits; beat
`act4.return`, then `act4.complete`). Doc 13 §9, kept: "A world's worth of
remembering brings them back."

The Old Well in the square, at dusk. No child this time. Faint voices rise
out of the well, many at once, every one telling the same story by a
different fireside: subtitles drift up from the well one after another, each
in its speaker's own tic, overlapping, fading as the next one comes:

> *Ho ho. So there's this well, small one…*
> *Eighty. …The story's eighty. Worth it.*
> *BZZT. Witness statement follows. BZZT.*
> *Crossing four hundred and two. They were on it.*
> *It is dusk. …It is still dusk. Hoo. Good.*
> *Did you hear? Did you hear the bell?*
> *Kekeke. We nicked it first.*
> *One, two, three, four. Good.*
> *First carrot of the harvest goes on the stone…*
> _(a low hum, from the sea)_
> *Grrf. Still running. Toward it, this time.* _(Raikou; on `raikou-wait` = `forever`: "Grrf. Still waiting. Not for long.")_
> *RAWF. Guarding it. The story.*
> *Gapon!*
> *…Fwaah.* _(very faint; Jirachi, asleep; nothing reads it)_

Far off on the horizon, Saltlight's lighthouse is lit.

Narration, in the cold open's format:
> *One small wish brought you here.*
> *This time, nobody wished.*
> *Everybody remembered.*

**The bell is heard before the sprite** (doc 13 §9): a ring, from the hill
path. At the well, the Partner turns round.

Cut to the hill above town. The hero is there, the bell in their paw. No
dialogue (doc 13 §9). They sit down together, where the Act 1 vignette sat.
Far off on the ridge behind the town, **a tail flame** rises into the dusk,
circles once, and is gone: Charizard, seen at a distance (owner). Nobody on
the hill sees it. The player does.

Then the first thing said on the hill, the farewell vow's echo (doc 13 §8):
- "I'll remember you." → **Partner:** "You did. I can tell. You came back
  the right way up."
- "Thank you for wishing." → **Partner:** "I didn't wish this time.
  Everybody else did."
- "Keep count for me." → **Partner:** "Day one hundred. I kept count. It's
  a round number. I'd have been annoyed if you'd come back on ninety-nine."

> **Partner:** _(after a while)_ …You've got a dance, you know. I saw.

The hero does the little dance, sitting down. The Partner leans on them.
Hold. The card: **ACT 4: THE SILENT CHASM. Complete.**, then **THE ANSWERED
WISH**, then "The lamps stay lit." The Story page marks the campaign
Complete once the epilogue's three key scenes are seen (§10).

*Built (2026-12-14).* The well half is staged at the Old Well at dusk
(§24 item 4), and the voices rise as the design asks (#6710,
`rising-voices.ts`): lines of readable canvas text come up out of the well
one after another, every 1.5 s, each climbing for 2.6 s, so two or three
move at once and the ones already up dim while the next comes. Each line
is its speaker's name and words ("Whiscash: Ho ho…"), which keeps §24's
attribution with no box and no face. When the last is up every line comes
back to full strength and stays, over the lighthouse line, until the
player continues (WCAG 2.2.1, 2.2.2); each is announced politely as it
appears, and under Reduce motion they appear in place, still one after
another. The narration, Uxie, the kitchen and the bell keep their boxes.
The hill half is the square's own hill, A1-6's set (#6735, `hill-set.ts`,
§21 item 13), and so is A4-6b before it. On "You do the little dance,
sitting down" the seated hero hops twice: the scene keeps its hops rather
than the dance's choreography, which plays as the emote (§27).

---

## §10 Movement 7: Epilogue

A small campaign, `act4-epilogue`, gated on `act4.complete`, one scene per
hub entry, on the days after the return (doc 13 §4: the spine is append-only,
so these live in their own campaign).

**A4-7a, "Names, out loud"** (E, **core**, key; beat `epilogue.names`). The
guild hall. Ampharos has a list of every name that came home. Doc 13 §9:
the guild says Nib's name aloud, all together, and it rings.

> **Ampharos:** …I'll get there. One name left on the list. All together, please.
> **Everyone:** Nib.

The nameplate's last ▯ goes, letter by letter, and the name rings: a small
chime of the UI, the "name returned" stinger (doc 14 §6).

> **Nib:** …Oh. That's me. That's what I sound like.
> **Nib:** You can still call me [nickname]. I liked being that too.
> **Sableye:** _Kekeke._ We're calling you Nib.
> **Zangoose:** Sorry. Nib. Sorry. Nib.

(`nib-nickname`, doc 13 §8, paid exactly as written.)

**A4-7b, "The post"** (E, **core**, key, the square; beat
`epilogue.post`). Chime comes back across the square, slowly, holding a
small bell of its own.

> **Chime:** _(a soft chime; then, surprised)_ …Oh. That one wasn't nerves. I don't think I've ever done one that wasn't nerves.
> **Chime:** I've got my list back. So I can say it myself now, by name. _(a soft chime)_ {{partner}}. I'm sorry. For the bell. For the step. For Evensong. You're first on the list.
> **Chime:** I've come to give something back. It's not the same bell. It's mine. It rings. I'm told that's a selling point.

The Partner, reading `chime-verdict` (doc 70 A3-3d):
- `forgive`: "Somebody told me you didn't know what you were doing. I
  didn't believe them. I'm trying to." _(takes it)_
- `blame`: "Somebody told me you knew enough. You did." _(a long beat)_
  "…Give it here."
- `silent`: the Partner takes it without a word, and then, after a while:
  "…Thanks."

> **Chime:** And… I'd like the post back. If that's allowed. I'll hand every slip back by morning. I'll never read one I wasn't handed.

**Choice `chime-post`** (tone): "It's yours." / "Ask Zangoose." / "(Point
at the post.)"

> **Zangoose:** _(to any)_ Took you long enough. One, two… you count. I'm rubbish at it. Sorry. _(handing over the slips)_ Every one. I promised.
> **Chime:** _(at its post)_ One, two, three, four. Good.

The party post's keeper is Chime again from here (doc 68 §1.1). The Partner
now carries Chime's bell, which rings; the hero carries the Partner's.

**A4-7c, "Evensong"** (S, **core**, key, the Partner's town at dusk; beat
`epilogue.evensong`). The Partner's town is on the map again (doc 68 §1.3:
it returns because the unbinding frees the places Pecharunt took, and
because Dialga and Palkia held its hour and its room, doc 70 A3-2a; the
years it lost do not come back). The team walks in at dusk.

The lane. The bakery: Slurpuff, very old, is opening it anyway ("You're
hungry for a bun with the sugar on top. You always were."). Many of the
houses are dark. The guild has come too: Ampharos and the Lampkeepers are
lighting **a lamp for every name that is gone**, door by door. That is what
the guild was for, all along.

> **Persian:** _(paying for the lamps)_ Put it on the guild's account. …Yes. I thought of that myself.

On the hill road above the town, a dark shape watches the lamps come on,
door by door, and comes no closer.

> **Partner:** _(looking up the hill)_ Darkrai said nobody knew it was here. …Everybody knows now.

(Darkrai's town in the hills, doc 70 A3-5b, owner #5072 R56;
`story.act4.evensong.darkrai.1–2`.)

(Persian's grudge against "the lamps are an expense", doc 60 §4, paid.)

The blue step. Someone small is sitting on it, old.

> **Someone small:** …You're late for the evening song.
> **Partner:** _(breaking)_ …I'm always late for it.
> **Someone small:** I waited on the step. Every evening. Then I got old and I sat on it instead. Same step.
> **Partner:** I'm sorry. I'm so sorry. I was away, and then there was a meadow, and…
> **Someone small:** Shh. I know. A big Keeper with a clock came by this morning. It said you shut a door. _(beat)_ Good. I'd have hated you to miss all this.
> **Someone small:** _(seeing the bell in the hero's paw)_ …That's my bell. The little one. I gave it you so you'd come home on time. Did it work?
> **Partner:** …Eventually.
> **Someone small:** Keep it. It rang for somebody. That's all a bell's for.

Then the tower. Chime goes up into the empty Chimecho tower, for the first
time in years, and **sings the evening song** from it (music: "Goodnight",
the cue from doc 70 A3-2a, now from its own tower). The whole town stops to
listen. This is why the tower plays at dusk again: its voice came home.

Under the tower, at dusk, the Partner says the hero's Act 2 words back
(`blank-lantern`, doc 13 §8: "in the restored town, at dusk, under the
Chimecho tower, the Partner says your Act 2 words back to you"):
- **one name:** "You told me a lantern should hold one name. I've got
  one now. It's this town's."
- **the song:** "You said the song. Listen. That's it. That's the song."
- **some things don't fit on lanterns:** "You said some things don't fit
  on lanterns. This doesn't. It fits on a hill. With you on it."

By the river, Whiscash, holding the shell with the M on it (doc 70 A3-4b):

> **Whiscash:** Ho ho. Mantine. Her name was Mantine. She lived by this river.
> **Whiscash:** _(beat)_ She's not here. She'd be very old. Ho ho. I'm very old. I'll sit here a while.

Evensong stays on the map as a visitable district (a Zosma room), the tower
playing at every dusk.

**A4-7d, "The well"** (A, trimmable, the square). If `faraway-ember` is
`take`, Ho-Oh's cracked bell hangs at the Old Well (doc 68 §1.3). Once, at
dusk, Ho-Oh lands on the rim, looks at it, and says: "_Kshaaa…_ Ash can be
carried. So can a bell, it seems. Good." and flies home. It never rings.

**A4-7e, the ambient epilogue** (A, trimmable, chatter and board, over the
following days):
- Vast Ice Mountain sings at night now (Kyurem's Refrain home). Board, from
  Cubchoo: "Mister Ala-*snf*-kazam came back. I have a scarf. Unrelated."
- Mewtwo, on a revisit: "You came back. That I did not predict. …Interesting."
- Pecharunt in the square, by the lantern wall, holding a lantern wrong: "Is
  it mine? It's mine if I let it go? That's stupid. …Okay." (§17 Q5.)
- The Loyal Three at Lastlight: Okidogi guarding Kirlia's door, politely.
- Corsola selling shells badly at Saltlight again.
- The Kecleon brothers: "Eighty." "Seventy-five." "…Eighty, then." "Fine."
- The crossroads stone, where Jirachi slept, has a small star drawn on it in
  chalk. Nobody says who drew it. (Jirachi wakes in a later campaign, doc 68
  §4; nothing here wakes it.)
- **Post-game:** the Story page shows *The Answered Wish: Complete*; the
  second save slot unlocks (doc 68 §3.10); the next campaigns appear as
  beacons and board postings (doc 68 §4).

---

## §11 Why the ending holds together (the logic, in one place)

For whoever builds or reviews this, every mechanism of the ending is set up
earlier:

1. **Why the hero leaves.** Uxie's rule (A2-5a): the ties and the place go
   home together. Calyrex makes it personal (A4-1b). Unbinding Pecharunt
   returns everything it holds, including the hero's toll, so the crossing
   reverses (doc 13 §9).
2. **Why the Partner does it anyway.** The Act 3 refusal (doc 70 A3-2a)
   already chose the hero over undoing the past; here the Partner chooses
   everyone else's return over keeping the hero. The same choice, larger.
3. **Why the town comes back, old.** Dialga and Palkia held its hour and its
   room after the refusal (doc 70 A3-2a). The people were in the hoard, and
   the years went by there (Urashima Tarō). The hour and the room are what
   come back new.
4. **Why the bell rings.** It is the town's last unfinished thing (doc 70
   A3-3d: "while somebody outside still remembers the town, it isn't
   finished"). When the town is finished being lost, and the Partner opens
   their hands, it rings (doc 13 §2).
5. **Why the hero can return.** One wish brought them; a world's worth of
   remembering brings them back (doc 13 §9). The voices at the well are
   every place the team helped.
6. **Why Pecharunt is not killed.** It is unbound by being offered what it
   wanted, freely (doc 13 §3). The Partner promised to visit; Pecharunt
   stays in the world, small and sulky (A4-7e).

---

## §12 Act 4's sound and light

| Scene | Time of day | Ambience (new unless marked) | Music |
|---|---|---|---|
| Two seats | morning | the square, quiet; one bird | none |
| Harrowfield | day | wind in barley, a cart, distant cows | existing calm theme |
| Calyrex: the steeds | day | apple leaves, hooves on moss | "Awakening" (DX, the owner's "thankful") from the walk-in (ticket #5223) |
| Calyrex: the meal | golden hour | cutlery, leaves | Calyrex's after-battle track ("It's Not a Miracle") |
| Calyrex: the crossing | black | a kettle, a chair creak, a laugh, then nothing, then far wind | "Escape Through the Snow" (DX), from "Show me." |
| Hold it for me | night | crickets (Act 2) | "At the End of the Day" |
| Lastlight | dusk | cliff wind, a lamp catching | none |
| The Loyal Three | day | chain links, a toll gate's creak | "Rising Fear" in the fight; silence for the snap |
| Uproar Forest | day | a forest full of hiding things; a wooden mask's clack | the dungeon's own until Ogerpon speaks, then "Deep Dusk Forest" (ticket #5223); its own after-battle track for the masks |
| Festival #2 | evening | water lapping, paper lanterns, crowd murmur (Act 2) | the festival track from Act 2 |
| The walk to the gate | morning | the whole town walking: footsteps on cobbles | none |
| Silent Chasm | none | the graypatch tone grows by floor | BRT "Silent Chasm", cut at B25F |
| The Lost and Found | none | shelves creaking in no wind | "Farewell" (Blue Rescue Team), the track Chime was drawn away on at the bell, from the first line (ticket #5223) |
| Pecharunt | none | chains swaying, silent wind chimes (the absence of their ring) | "Rising Fear" (the owner's "evil scheming music") from the walk-in (ticket #5223); none in Phase 2 |
| The unbinding | light | everything lifting: a rising rush of air | "Don't Ever Forget…" |
| The farewell | light | nothing | none; then **the bell** |
| Credits | | | "Ending Theme", "Epilogue Theme" |
| Three seats | dusk | the hill's wind | none |
| The Return | dusk | the well: faint voices, a drip (Act 2), then the bell on the path | "Time Gear Remix" under the voices from the first line (act-end check, 2026-11-29), then "A Wish for Peace", from the bell on |
| Evensong | dusk | swifts, a bakery shutter (from the Act 3 door), voices; the tower | "At the End of the Day" from the first line (act-end check, 2026-11-29), then "Goodnight", sung from the tower |

The other Keepers' talk (Enamorus, the loyal three, Terapagos) and Darkrai
at the Chasm's mouth have their own tracks from the first line too since
ticket #5223: `BOSS_INTRO_BGM` and `STORY_FLOOR_BGM` in `music-registry.ts`,
each row with its reason.

**The bell** rings exactly once in the campaign's story (A4-5d), and is
heard again only as itself coming home (A4-6c).

---

## §13 Ripples, choices and what reads them

### §13.1 Read in this act (set in Acts 1 to 3)

| Ripple | Set | Read here |
|---|---|---|
| **Vow 1** (Azelf) | A2-5c | A4-5c: Pecharunt asks it verbatim; the hero answers again |
| **Vow 2** (Arceus) | doc 70 A3-6a | A4-1b: one line of Calyrex's vision |
| `confession-reply` | A2-5b | A4-5c: the Partner quotes the hero to Pecharunt |
| `refusal` | doc 70 A3-2a | A4-5c: the Partner's own words, to Pecharunt |
| `yveltal-question` | doc 70 A3-4d | A4-1b: the vision's extra shot and the Partner's first line |
| `blank-lantern` | A2-4b | A4-4a (the full lantern) and A4-7c (the words under the tower) |
| `bidoof-savings` | A1-2 | A4-4a: THE NICE ONE, or MY BUSINESS PARTNER |
| `darkrai-verdict` | doc 70 A3-5b | A4-5a: the Chasm's mouth dark or lit |
| `nib-nickname` | doc 70 A3-4a | all act ({{nib}}); A4-7a |
| `chime-verdict` | doc 70 A3-3d | A4-7b |
| `faraway-ember` | A2-1b | A4-4b and A4-7d: the cracked bell at the Old Well |
| `alakazam-charter` | doc 70 §10.1 | A4-6b |
| `kecleon-messages` (a board quest, not a choice; read as the dinner beat `act2.epilogue.kecleon-dinner`, which the quest's beat gates, §19) | Act 2 | A4-4a lanterns |
| `latias-home` | A2-2b | A4-4a lanterns |
| `raikou-wait` | Act 1 | A4-6c: Raikou's voice at the well |
| `rascal-report` | A2-2c | not read again (its payoffs were Act 3's) |
| `well-reply` | A2-5d | through `refusal` (A4-5c) |
| Celebi met | A2-1c | A4-4a |
| Jirachi day 5 (Whiscash's M) | Act 2 | A4-4a (the M lantern), A4-7c (Mantine) |
| `loyal-mercy` (×3: `loyal-mercy-<friend>`) | this act | A4-3a (Ogerpon), A4-5c (the waves) |

### §13.2 Recorded in this act

| Choice | Where | Options | Read by |
|---|---|---|---|
| `crossing-reply` (new) | A4-1b | `asked` / `again` / `dance` | the Team Log; the Partner's reply in A4-1b (a tone choice, line-swap only) |
| `loyal-mercy` ×3 (`loyal-mercy-okidogi`, `-munkidori`, `-fezandipiti`) | A4-2b, A4-2c, A4-2d | `kind` / `silent` each | A4-3a; A4-5c waves (the one mechanical ripple) |
| "Keep it." | A4-5c | one option | the Team Log ("What you kept") |
| **Vow 3** | A4-5d | `remember` / `thanks` / `count` | A4-6c, the first words on the hill; the Team Log |
| `chime-post` (tone) | A4-7b | `yours` / `zangoose` / `point` | Zangoose's line only |

---

## §14 Voice sheets: this act's Keepers and bosses

Same columns as doc 68 §2.10, checked against doc 68's sheet and doc 70 §13
for collisions (Okidogi's _RAWF._ is not Raikou's _Grrf._; Pecharunt's
_Ehehe~_ is not Sableye's _Kekeke._; Spectrier's whinny is not Darkrai's
_Hssss._).

| Keeper | Sound | Voice | Want | Habit |
|---|---|---|---|---|
| Calyrex | _(a rustle of leaves, like a bow)_ | regal "we", gentle, wry about being forgotten | a carrot left out for it | loses the last word of its own title; feeds every guest |
| Glastrier | _(a snort like a pond cracking)_ | blunt, proud, literal | to be the steed | "I carry the king." |
| Spectrier | _(a whinny from the wrong direction)_ | haughty, dramatic | to be the steed | upgrades every story ("state sandwiches") |
| Enamorus | _(a gust of spring wind, then a laugh)_ | over-eager matchmaker | everyone paired | ties ribbons, and starts to wonder why they come off |
| Ogerpon | _Gapon!_ | shy, joyful, quick to hide | to go to a festival as a guest | swaps masks with its mood without noticing |
| Terapagos | _(a single crystal note)_ | sleepy, ancient, few words | to keep the light on | speaks in very short rumbles: "Mm-hm." |
| Pecharunt | _Ehehe~_ | spoiled, sing-song child, lonely | never to be left | says "Mine." about everything; offers mochi; hides in its shell when hurt |

| Boss (not a Keeper) | Sound | Voice | Want | Habit |
|---|---|---|---|---|
| Okidogi | _RAWF._ | loud brawler; slow and young when free | to guard someone | flexes; "Toll road." |
| Munkidori | _Ki-ki-ki._ | twitchy trickster psychic | to know a secret first | tells a joke and forgets the punchline |
| Fezandipiti | _(a preening flutter)_ | vain, theatrical, honest when free | to be looked at | asks to be complimented |

The lake trio, Darkrai, Ho-Oh, Raikou, Celebi and Jirachi use their sheets
in doc 68 §2.10 and doc 70 §13 unchanged.

---

## §15 What Act 4 needs built (beyond Act 2's and Act 3's lists)

1. **`act4.campaign.ts`** gated on `act3.complete`, and
   **`act4-epilogue`** gated on `act4.complete`; the Story page's "Campaign
   complete" state (doc 68 §3.6) and the post-game handoff (doc 68 §4).
2. **Region maps**: Harrowfield and Lastlight (both trimmable, with
   fallbacks above), with region icons (doc 69): an apple that sways, a lamp
   that lights.
3. **`the-map-road`**: a story road (`STORY_ROADS` in `regions.config.ts`,
   not doc 21's `ThreadDef`, §19) gated on the beat `act3.map`, listing this
   act's eight dungeons, drawn on the Dungeon Gate as a dotted line in
   Alakazam's hand (§17 Q3). **Built** (part 1); the dotted line on the
   Gate since 2026-12-14 (item 20). Each door opens with its movement (R59,
   §1).
4. **Story descents** (doc 68 §3.9) for all eight dungeons at Act 4's band,
   with the "keeps going" bottom and "Story: N of M floors" on the gate,
   plus the registry `halfway` field filled for these eight (§1's table).
5. **Tyranitar as a guest ally** (doc 05's path) on the Paths and the
   descent; Starly on the stone in the square meanwhile.
6. **Chain-snap staging**: a chain overlay on a boss that breaks on defeat,
   a portrait palette swap to "free", slower text, then re-binding (overlay
   back) and a walk-off; the three masks as key items.
7. **Ogerpon's Hiding floor**: the boss floor without its boss; three peeks
   and a cry to follow; the boss spawns on the third.
8. **The festival helper, second use**: the lantern wall with the closed
   vocabulary (doc 20 §6) and authored offline set; a **choral line** (every
   present portrait in one box, written letter by letter in unison) for the
   oath.
9. **The crossing**: the cold open's narrated black screen (A1-1) reused;
   **the little dance**, a new hero emote for any species (a two-step
   wiggle, two frames of the walk cycle and a hop); the harvest table
   props.
10. **The finale**: a two-phase boss (Pecharunt plus three re-bound waves,
    each wave's break turn shortened by `loyal-mercy`); a scripted Phase 2
    room; the lifting of every hanging thing (a particle sweep upward); the
    lake trio's cameo; the one-option "Keep it." prompt with the pen;
    the hero fading **bright, not gray**; **the bell ring** (the one new SFX
    worth sourcing, doc 14 §6).
11. **Credits** (none exist): a scrolling roll over the guild scene and the
    player's Team Log stills; then a mid-credits scene and a post-credits
    scene.
12. **Vow 3 UI** and the Team Log's last page: "What you said when you
    left", "What you kept".
13. **The Return**: rising subtitles from the well (each line a keyed
    chatter line, several on screen at once), the bell heard before the
    sprite, the hill set from A1-6, the tail flame on the ridge.
14. **Evensong**, a new district map (S-tier set; fallback: the Act 3 door
    painting with narrated subtitles), a Zosma room after the epilogue;
    lamps that light door by door; the tower's song as a district cue at
    every dusk. The district, the room, the lamps and the dusk cue are
    built (#6491, §28), and A4-7c is told on the district since
    2026-12-16 (#6903, §28), over its painting in the square only when the
    district's painting will not load.
15. **Party post swap back** to Chime at `epilogue.post`; Chime's bell (the
    Partner's) and the Partner's bell (the hero's) as key items. Each rings
    when its holder emotes, as a small cosmetic.
16. **Quest board**: the shipped `loyal-three-rumor` and `loyal-three-hunt`
    (Kirlia) move to Lastlight's board, unlocking after A4-2a. Their text
    already fits ("masked bullies", "Ogerpon's forest is next"); the only
    change is that the enforcer in `loyal-three-hunt` flees "toward the
    Chasm", not Uproar Forest.
17. **Darkrai at the mouth**, two lighting variants (the dark, or the
    lamps).
18. **Sound** (ElevenLabs): barley wind, apple leaves and hooves, a kitchen
    (kettle, chair, laugh), cliff wind with a lamp catching, chain links, a
    toll gate's creak, a forest of hiding things, a wooden mask clack,
    footsteps of a crowd on cobbles, silent wind chimes swaying, a rising
    rush of air, the well's many voices (a murmur bed for the subtitles).
19. **Recruitment** (doc 68 §6): Calyrex, Enamorus, Terapagos and Ogerpon
    use the approved formula on revisit; the Loyal Three and Pecharunt are
    not recruitable in the first campaign (§17 Q5).
20. **Left open by part 1 of the build** (2026-11-03; §21 says why each was
    left, and Open items holds what is still undone):
    - **Maps**: Harrowfield and Lastlight (item 2) are told over their
      backdrops from the square; Hold it for me plays in the square at
      night. Since art pass 2 (2026-11-04) both are walkable region maps
      (`HarrowfieldScene`, `LastlightScene`, the Hollow Crown's and the
      World's Edge's Visit), with Miltank, Skwovet and Applin, and Kirlia
      and Spiritomb; Lastlight's lamp is painted unlit and burns from
      A4-2a. Since R85 (2026-11-28) Harrowfield's A4-1a is told on its
      map (`region-story-handoff.ts`), and since 2026-12-13 so are
      Lastlight's A4-2a and Kirlia's masks talk
      (`lastlight-region-cutscenes.ts`), both at dusk: the pair walk in by
      the west road to Kirlia's board; for A4-2a the camera goes on down
      the road to the lamp, Lampent lights it on the map (it burns there
      from then on) and Kirlia flinches, then she reads the pair the board;
      for the masks the three masks are laid before the board as the line
      says so. The square tells each over the `lastlight` painting only
      while the outpost's own painting will not load. A4-0a
      stages Tyranitar on the crossroads stone since 2026-11-20, Starly
      perched on him.
    - **Tyranitar as a guest ally** (item 5), and with it A4-0a's "Come
      with us" to "Yes. Come.": built 2026-12-15 (§26).
    - **The palette swap** (item 6): built 2026-12-14 (#6494). The chain
      itself is drawn since 2026-11-30 ("The chains", §23): it glows
      taut, breaks, re-forms link by link and pulls the friend away. Now
      the face and the pace change with it (`StoryLine.voice`, set per line
      as `KeeperLine.voice` in `keeper-scenes.act4.ts`). While the chain
      holds, each of the Loyal Three speaks `bound`: its own portrait drawn
      cold and dimmed by a filter (most of the color out, the rest turned
      blue). From the snap until the chain re-forms it speaks `free`: the
      face warms back to its own colors over 800 ms (at once under reduced
      motion), and the line types at half speed (`FREE_CHAR_MS`, 50 ms a
      character against 25). From `NECK_CHAIN_REFORMS` on, and on a `kind`
      answer's last line, it is `bound` again, at once. It is never another
      portrait, and never color alone (WCAG 1.4.1): the pace and the words
      carry it too. A scene pack line has no voice, so a player story keeps
      the words only.
    - **Ogerpon's Hiding floor** (item 7): built 2026-12-14 (#6494). On the
      first visit's Keeper floor (`hiding-floor.config.ts`) Uproar Forest's
      arena builds with nobody on it, and the party walks it for real. A
      mask bush pops up at a peek tile (west, then east, then the north
      edge) and its block is said there (`KeeperSceneSpec.peeks`: the
      mask's clack and `hide.0`, `hide.1`, `hide.2`, the camera on the
      bush). A walker within a tile of it moves the walk on to the next
      peek (`BALANCE.hidingFloor`). At the third, Ogerpon jumps out of the
      bush onto the boss's own tile and the intro plays on the live floor.
      Peeks go in order, one at a time, so every line is said. In a party
      the host judges the peeks on its board and orders the step through
      a new scene phase, `hiding` (`scene-sync.ts`). The floor plays only
      when every member's build advertises it (presence `hsv`); otherwise
      the party plays the ordinary floor and the intro says the peeks first.
      A revisit, the wild pair and free play keep the ordinary floor.
    - **The three masks, the Stellar Lamp and Enamorus's ribbon as key
      items**: still each is the beat having played (§21 item 6), and since
      2026-12-14 (#6704) that is what the Team Log lists: `STORY_KEY_ITEMS`
      (`shared/config/story-key-items.config.ts`) names each item, who
      carries it, the beat that hands it over and the beat that ends it,
      and `heldKeyItems` reads them off the played beats with no save
      field. The Key items page shows each one carried or passed on
      ("Returned to Ogerpon.", "Tied to the Partner's lantern"), and the
      two bells of item 15 are rows there too. They never feed
      `GateSnapshot.keys`: a key that comes and goes is what doc 21 forbids.
      Since art pass 2 the masks and the lamp are also on screen as the
      lines say them (staged props). The bells' ring on an emote is built
      too (2026-12-14, #6705, `emote-bell.ts`): in town, an emote on the
      player's own walker rings the Partner's bell once the hero holds it,
      once as the emote starts, with THE bell's sound (its own sourced
      ring since 2026-12-20, Open items' "Sound, generated"). Chime's bell rings on nobody, because the
      Partner has no emote of their own in town (§27).
    - **The little dance** (item 9): built 2026-12-14 (#6706, #6708). One
      choreography any species can do (`little-dance.ts`): one stride frame
      of the Walk cycle held facing left, the other foot's held facing
      right, then a Hop, and under Reduce motion the two-step alone. A
      cutscene, a Keeper scene (`{ dance: id }`) and a memory shade
      (`{ shade, dance: true }`) can all play it, and it is an emote on the
      wheel (`anim.little-dance`), earned at the second festival
      (`act4.festival`) and never sold. Since 2026-12-15 (#6707) every
      story moment that says the dance plays it, the crossing's shade and
      the Return's hill among them, in place of the hops they had (§22,
      "Staged"). The crossing's own music cue shipped with ticket #5223
      (`KEEPER_CUE_BGM.crossing`).
    - **The Gate's "Story: N of M floors"** and the dotted road line (items
      3 and 4): the Dungeon Gate is the UI lane's. The floor count is on
      the Gate since 2026-11-04 (doc 69 G11), beside the Keeper floor's log
      line. Since 2026-12-14 Act 4 is on `CAMPAIGN_ROUTE`, and the Gate
      map's story layer draws its segment, once the act is open, as the
      road in Alakazam's hand: the cutscene map's dotted red line, one
      shared style (`alakazam-hand.styles.ts`), its dash and weight unlike
      the other acts' trail as well as its color. Locked, it is the plain
      locked trail, since the road is not on the map before Act 3 ends.
    - **The quest move** (item 16): built 2026-12-14 (#6490). Lastlight's
      board is a station that opens the bulletin board as Kirlia's
      (`BulletinBoardDialogData.board: 'lastlight'`), posting only the
      quests homed there (`StoryQuestDef.board`). `loyal-three-rumor` opens
      on `act4.lastlight` (A4-2a) instead of rank tier 5, and the square's
      board and the Set Out gate offer neither quest until it is taken.
      The mission ids are the shipped ones, so a save that took either
      before keeps it.
    - **Rescue runs** of a story descent are not capped (the rescuer plays
      the dungeon's full length); the party word still carries the beat.
    - **The Totodile garnish** at Calyrex's table (A4-1b) is not staged.

    **Left open by part 2** (2026-11-03):
    - **Maps and sets** (#6493's and #6903's, done 2026-12-16):
      - **The guild hall** (A4-7a): told over the `guild-hall` painting
        until 2026-12-14; the square hands it to the walkable hall now
        (#6734, `GuildHallScene`, `guild-hall-story.ts`), as Lastlight's
        scenes go to their region. The square fades out and the hall, the
        room under the guild's stairs beside Ampharos's shop since
        2026-12-15 (#6236, doc 87 §3.3), fades in already set; it tells
        the scene on its own floor (`guild-hall-names-cutscene.ts`:
        Ampharos with his list at the foot of the ladder, the guild's
        Sentret by its board, Team Rascal either side of the pair, Nib
        floating between; nobody walks, the name rings with a ♪ and the
        "name returned" stinger, and Nib starts with a hop and a "!"),
        records the beat and sends the player back to where they stood
        in the square. The square tells it over the painting only while
        the hall's own will not load, and the credits keep that painting
        (Pecharunt's Keeper scene, §9).
      - **The hill** (A4-6b, A4-6c's second half): told over `hill-dusk`
        until 2026-12-14; it is the square's own hill now, the set from
        A1-6 (item 13, #6735, `hill-set.ts`). The square fades to it,
        the evening comes up over the whole view, and the camera holds
        up-slope so whoever sits there is high in frame with the town
        below: Tyranitar, Starly and Alakazam for A4-6b, the pair for the
        Return, with the tail flame on the ridge as a flare and the hero's
        little dance where they sit. Under reduced motion the hill is cut
        to, with no flare, and the dance is its two-step alone. The
        `hill-dusk` painting left
        `STORY_BACKDROPS` with it. The Return's well half plays at the
        square's own Old Well at dusk.
      - **Evensong** (item 14, A4-7c): a visitable district and a Zosma
        room since 2026-12-16 (#6491, §28, `EvensongScene`), and since the
        same day the square hands A4-7c to it (#6903, R85,
        `evensong-region-cutscene.ts`), which tells it on the town's own
        lane at dusk and sends the player back to the square. The
        `partner-town-dusk` painting (art pass 2, doc 68 §3.2) is kept for
        when the district's painting will not load.
    - **The lantern wall's closed vocabulary** (item 8): the lanterns are
      still the authored set. The wall is designed in
      [doc 92](92-lantern-wall.md) (#6712, 2026-12-14): beside the Old
      Well, one lantern per account, one word from a closed list of 40.
      Its contract is in pmd-contracts (#6713, `lanterns.ts`), api-time's
      half (#6714) and the client's (#6715) landed by 2026-12-16. The
      festival's choral oath box (every portrait in a row, letter by
      letter in unison) was built on 2026-12-14 (#6709,
      `StoryLine.chorus`).
    - **The Return's rising subtitles** (item 13): built 2026-12-14
      (#6710). The voices rise out of the well as lines of readable canvas
      text, several moving at once, each with its speaker's name, and stay
      until the player continues (§9's A4-6c, `rising-voices.ts`).
    - **Phase 1 as three waves** (item 11): built 2026-12-14 (#6494).
      `CHASM_CREW`'s Loyal Three carry `wave: 1` to `3`
      (`story-descents.config.ts`, `boss-waves.ts`). Pecharunt opens beside
      Okidogi; when the wave the fight is on leaves the board, by any path,
      its break line (`waveBreaks`, `waves.*`) is said on the live floor
      and the next wave stands on its tile at full HP, under the id
      `boss-<slot>-wave-<n>`. The fight ends when Pecharunt and the last
      wave have fallen. `loyal-mercy` lowers that friend's HP
      (`BALANCE.loyalMercyHpScale`), solo only (a party's HP must match on
      every client). In a party nothing goes on the wire for a wave:
      every client stands the next one from its own copy of the same
      replicated defeat, with the same id and HP. A same-floor rebuild
      keeps the wave the fight was on. The outro shows the three broken
      friends back on the stage, still on Pecharunt's chains.
    - **The Stellar-Lamp-lit floors and the graypatch floors**: built
      2026-12-14 (#6737 and #6736). They are the Chasm's own floors at the
      descent's band, with no set of their own; what the Lamp and the
      silence change is drawn on them. Without the Lamp (`act4.terapagos`
      played, read from each client's own save) B30F to B39F play as dark
      floors, and with it they are lit (`StoryDescentDef.dark` in
      `story-descents.config.ts`, the band going on the floor copy's
      `darkness`). The graypatch floors (`descent-silence.ts`, its rows in
      `descent-silence.config.ts`): on the story descent the color
      washes out from B25F to all gray on B39F, and the floor music is gone
      from B30F, by §8's floors (§12's sound table cuts it at B25F; §8
      wins). The dungeon plays no footstep sounds, so B35F has nothing to
      silence. B40F, the Keeper's floor, and free play are untouched.
    - **The hero's bright fade** is a sprite effect since 2026-11-29 (the
      Keeper engine's `ascend: 'hero'`, §23), and the Return's kitchen is a
      silhouette under a lamp's glow (§24). The hoard is staged since
      2026-12-14 (#6494, `keeper-hoard.ts`, `BALANCE.keeperHoard`).
      Pecharunt's scene directs `{ hoard: 'hang' }` in its intro and
      again as the outro's stage comes up: the front door (the `doorDusk`
      prop), the festival's paper lanterns, and the spoon-shaped light and
      the music box as soft glows hang in the dark above the room on
      threads of the chains' purple, swaying, nothing ringing. With the
      unbinding's release, `{ hoard: 'lift' }` lets the threads go and
      lifts each thing in turn up and out of sight while a sweep of motes
      rises through the room, and the lines go on meanwhile. Under reduced
      motion nothing sways, no motes rise, and each thing fades where it
      hangs. Only what has art hangs: the mountain's song, a little one's
      name and the town stay in the lines, and a scene pack has no hoard.
    - **The credits** are a roll since 2026-12-14 (#6711): Pecharunt's
      scene opens it with a `{ credits }` Keeper direction over the guild
      hall painting (`CreditsRollDialogComponent`), and §9's A4-6a says
      what it shows. The stills are the act cards' moments over their
      scenes' paintings, not screenshots: two of Act 2's moments (Jirachi
      at Wish Cave, the old well) have no painting and stand on a dark
      panel.
    - **The bell's sound** (item 12): the sourced ring `EVT_Story_Bell`
      (`STORY_SFX.bell`) since 2026-12-20; the stand-in was
      `EVT_Assembly_Bell`. The "name returned" stinger at A4-7a is its own
      row since 2026-12-13 (`STORY_SFX.nameReturned`), its own
      `EVT_Name_Returned` since 2026-12-20.
    - **Tyranitar as a guest ally**: built 2026-12-15 (§26). The Lost and
      Found's Chime counts "One, two, three." with him beside the team and
      "One, two." without, and the walk stages him a step behind the pair.
    - **The ambient epilogue** (A4-7e): the chalk star is built since
      2026-12-15 (#6497, `square-chalk-star.ts`). From
      `act4.epilogue.complete` on, a small five-point star in chalk white
      is drawn in code (Phaser Graphics, no art asset, no animation) on
      the ground where Jirachi slept (`SquareLayout.jirachiStone`, on every
      square), under every body, and hidden while a story scene holds the
      square. Its walk-up prompt ("Chalk Star") narrates two lines with no
      face, so what the mark means is in words too (WCAG 1.1.1). Nothing
      wakes Jirachi. Mewtwo's revisit line is built too (2026-12-15):
      every Western Cave visit after the A2-5e pay-off (`MEWTWO_HEARD`)
      says "You came back." (its greeting) and then "That I did not
      predict. …Interesting." once `act4.epilogue.complete` is on the save,
      in place of `heard.intro.1`; each client reads its own save in a
      party. Pecharunt stays in the square since 2026-12-15: a
      `SQUARE_TOWNSFOLK` row (`square-pois.ts`) whose one line set holds
      on `act4.epilogue.complete`, with no fallback, so it is not there
      before. There is no lantern wall, so it stands by the Old Well
      (§21 item 18), on the grass between the well and the plaza's
      lantern post on v5, and cycles three lines with the lantern it
      holds wrong told in each. It is not recruitable. Cubchoo's board
      notice and the Kecleon bargain are built too (2026-12-15, §20):
      from `act4.epilogue.complete` on, the board pins Cubchoo's note once
      (`act4-cubchoo`, `board-notices.ts`), and the square's chatter can
      draw the brothers' four-line haggle (`act4-kecleon-bargain`,
      `hub-chatter.ts`, the green brother at `shop` first). The bargain
      pays off the walk's "Eighty. When you're back. Eighty." (A4-4b),
      which every save hears, so it is not gated on the Kecleon dinner
      (`kecleon-messages`, §13.1). Corsola already minds her shell stall
      at Saltlight (`region-maps.ts`). Still missing: the Loyal Three at
      Lastlight (Okidogi guarding Kirlia's door), since Lastlight stands
      only Kirlia and Spiritomb. Post-game slot 2 and campaign beacons are
      doc 68 §3.10 and §4's.

---

## §16 Multiplayer, offline, and the wait

### §16.1 Multiplayer (doc 68 §3.8)

- The host's save drives each scene; guests witness; choices are asked on
  each player's own save.
- **Personal key scenes** (doc 70 §17 Q2): Calyrex's crossing (A4-1b), the
  farewell (A4-5d) and the return (A4-6c) belong to each player's own hero
  and Partner. Recommended: a guest who witnesses them in someone else's
  party sees a replay or a preview, and must play them on their own save to
  complete the act.
- **The Chasm's last floor.** Recommended: B40F lets a party fight Phase 1
  together when every member is at `act4.festival` or later on their own
  save; Phase 2, the unbinding and the farewell then play **per client**,
  each player's own Partner and their own choices, and the run ends for
  everyone at once ("This part is yours."). A member before that beat sees
  the template boss and no scene. **Built** (2026-12-14, #6488): the
  "template boss" is the row's wild pair (`PECHARUNT_WILD_FIRST` /
  `_REVISIT`). The `silent-chasm` row names the beat a follower's own save
  needs before it takes the party's scene (`partyNeeds: 'act4.festival'`),
  and `partySceneBeat` (`party-story.ts`) hands a follower without it no
  scene beat. Its outcome is `none`: nothing witnessed, no `alsoPlays`, no
  choice written. The run's length and Phase 1's crew stay the party's (the
  descent comes from the party word), so only the scene and the save's
  writes differ. Vow 3 is asked per player (`local: true`), so no vote waits
  on that member, and since the party's scene orders only its phases, a
  shorter scene on one client holds nobody: the fight waits for readers
  (`readerHoldMs`), and the run's end needs no other client's `done`.
- **The Loyal Three waves** read the host's `loyal-mercy` for timing (the
  host drives combat, doc 55); each guest's own answers are recorded on
  their save.
- **The party post** is per-client: a player before A4-7b sees Zangoose, a
  player after it sees Chime.
- **Evensong** and **Lastlight** and **Harrowfield** are world rooms; a
  player who has not reached them sees the gate locked, as with any region.

### §16.2 Offline

Every scene is local. The lantern wall, the sky-of-wells pulse (Act 3) and
the world rooms have authored offline faces (doc 20 §6). No gate reads a
server-only source; the wait below uses the clock's local source.

### §16.3 The real-time wait

Kept (doc 68 §3.7, wait 3; owner, 2026-12-19, #5072): the
Silent Chasm's story descent opens **the game day after the second Lantern
Festival** (server day at 02:00 New York, or the device's day offline), so
the town's last night together is a real night. The Dungeon Gate's banner
says "The Chasm, tomorrow." Every other dungeon stays open, and the
walk-to-the-gate scene plays on the first square visit of the new day. The
Team Log's Story page says the story picks up on the next game day while the
wait holds.

---

## §16a Core and trimmable

| Scene | Tier | Core or trimmable |
|---|---|---|
| A4-0a Two seats | E | **core** (Tyranitar as guest ally trimmable) |
| A4-1a Harrowfield | E | trimmable |
| A4-1b Calyrex | S | **core** (the steeds' opening trimmable inside it) |
| A4-1c Hold it for me | E | **core** |
| A4-1d Enamorus | H | trimmable (optional dungeon) |
| A4-2a Lastlight | E | trimmable |
| A4-2b Okidogi | S | **core** (trim: shared H staging, three lines each) |
| A4-2c Munkidori | S | **core** (same) |
| A4-2d Fezandipiti | S | **core** (same) |
| A4-3a Ogerpon | S | **core** (trim: H, masks returned and "Unchain them") |
| A4-3b Terapagos | H | trimmable (optional dungeon) |
| A4-4a Festival #2 | E | **core** |
| A4-4b The walk to the gate | E | trimmable |
| A4-5a The mouth | E | **core** (one Darkrai line and a lighting swap) |
| A4-5b The Lost and Found | E | trimmable |
| A4-5c Pecharunt and the unbinding | S | **core** |
| A4-5d The farewell | S | **core** |
| A4-6a Credits | system | **core** |
| A4-6b Three seats | E | **core** |
| A4-6c The Return | S | **core** |
| A4-7a Names, out loud | E | **core** |
| A4-7b The post | E | **core** |
| A4-7c Evensong | S | **core** (staging may fall back to the painting) |
| A4-7d The well | A | trimmable |
| A4-7e Ambient epilogue | A | trimmable |

**Trimmed version (core only).** Tyranitar hands over the map on the stone.
Calyrex, fought and then feeding the team, sees the hero's little dance and
shows them the crossing: a kitchen, an empty chair, a voice that sounded
like them. That night the Partner offers the bell: "Hold it for me. Then I
have a reason to come back." On the three Paths the Loyal Three's chains
snap for three lines each, on one shared staging, and the team chooses to be
kind or silent; Ogerpon takes her masks back and asks for the three to be
unchained. At the second festival the Partner's lantern is full, the Bidoof
lantern says what it says, and the town says the oath together. Darkrai's
choice lights or darkens the Chasm's mouth; at B40F Pecharunt asks Azelf's
question, the Partner steps into the chains and asks it to open its hands,
the hoard lifts, Uxie remembers its third point, the hero keeps their grief,
and the farewell: the bell into the hero's paws, Vow 3, the ring. Credits.
Tyranitar and Alakazam on the hill beside an empty place. The well's voices,
the bell on the path, the hill, a tail flame on the ridge. Nib's name said
by everyone; Chime's bell and the post; Evensong at dusk, someone small on
the blue step, the tower singing. **6 required dungeons, 18 core scenes
(9 S, 8 E, the credits) of the full act's 25.**

---

## §17 Questions for the owner: taken as recommended 2026-11-03

(1) someone small is alive and old (Togekiss); (2) personal key scenes count
only on the guest's own save, Phase 1 of the Chasm's last floor is played
together and the unbinding and farewell per client; (3) the map opens only
this act's eight dungeons; (4) the descent table is approved as written, to
tune after playtests; (5) Pecharunt and the Loyal Three are not recruitable
in the first campaign.


1. **Someone small, at the return.** The Partner's bell was given to them by
   "someone small" (A1-6, A2-5d) who waited on the blue step. This playout
   has them **alive and old** (Urashima Tarō: the years went by; doc 68
   §1.3's "people there are old, or gone"), still sitting on the step, and
   giving the bell to the hero for good ("It rang for somebody. That's all
   a bell's for."). The alternative is that they are gone, and the step is
   empty. **Recommendation: alive and old.** The game has already spent
   Alakazam, Nib's name and the hero's own loss; this is the one place the
   ending can be kind without undoing anything. Species proposed: Togepi
   then, **Togekiss** now (canon: it appears where people are kind), one
   data row if the owner prefers another.
2. **Personal key scenes in multiplayer** (shared with doc 70 §17 Q2), and
   the Chasm's last floor: Phase 1 together, the unbinding and farewell per
   client. **Recommendation: yes to both.**
3. **What the map opens.** A road that opens only this act's eight
   dungeons, or the whole Hollow Crown and World's Edge (twenty-three
   dungeons, most of them tier 9 to 10)? **Recommendation: the eight**; the
   regions open as they do today (by rank or the regions before them) for
   free play after the campaign.
4. **Story descent lengths and level band** (§1's table: 15 to 20 floors for
   most, 40 for the Chasm, at tier 6 to 7). **Recommendation: approve the
   table as written**; tune after Act 3's playtest. The full depths stay for
   free play with their halfway floors. (R59, 2026-11-28: the lengths stand;
   the band is lowered to DL 48 to 53, §1.)
5. **Pecharunt and the Loyal Three after the unbinding.** This playout
   keeps Pecharunt in the world, small and sulky, visiting the square
   (A4-7e), and the Loyal Three working at Lastlight. **Recommendation:
   neither is recruitable in the first campaign**; a post-game side
   campaign (doc 68 §4) can make Pecharunt's friendship its subject, and
   recruiting it there would mean something.

---

## §18 Continuity self-check: the whole campaign

Every setup from Acts 1 to 3 (ripples, promises, objects), and where it pays
off. "Doc 70" rows are Act 3's own payoffs; the rest pay in this act.

| Setup | Set in | Pays off |
|---|---|---|
| **The bell**, silent, carried | A1-6, all of Acts 2 and 3 | A4-1c offered and refused ("Hold it for me"); A4-5d put in the hero's paws, **rings** as the Partner lets go; A4-6c heard before the hero is seen; A4-7c someone small gives it for good |
| "Someone small's" bell (`bell-response`) | A1-6, A2-5d | doc 70 A3-2a (the step), A3-4d (the height chart); A4-7c, someone small, old, on the blue step |
| The day count | A1-6 (19), A2-5d (51), doc 70 A3-2b (lost count) | A4-1c "I started counting again"; A4-5d "Day one."; A4-6c "Day one hundred" (on Vow 3 `count`) |
| The beach promise ("We'll find your missing memories together. I've decided.") | A1-1, A1-6, A1-9 | A4-5c: the memories come home; "I've decided." is the Partner's answer to Pecharunt |
| **Vow 1**, Azelf's question | A2-5c | A4-5c, verbatim, from Pecharunt |
| **Vow 2**, Arceus's question | doc 70 A3-6a | A4-1b, one line of the crossing |
| **Vow 3**, the farewell words | A4-5d | A4-6c, the first words on the hill |
| `confession-reply` | A2-5b | A4-5c, the Partner to Pecharunt |
| `well-reply` | A2-5d | doc 70 A3-2a; through `refusal`, A4-5c |
| `refusal` | doc 70 A3-2a | A4-5c |
| Uxie's rule (ties and place go home together) | A2-5a | A4-1b (Calyrex), A4-5c (the unbinding), A4-5d (the farewell) |
| Uxie's forgotten "three" | A2-5a | A4-5c: "Three is: I'm sorry it hurts." |
| Mewtwo's "who called you" | A1-7 | answered A2-5e ("the small one"); doc 70 A3-6a; A4-1b (the voice in the dark); A4-7e "…Interesting." |
| Lugia's song, the Refrain | A1-9; named doc 70 A3-0b | Kyurem's Refrain taken (doc 70 A3-7d), held at A4-5b, home in A4-7e; Lugia's hum in A4-6c |
| Lugia "help the other Keepers remember together" | A1-9 | the whole spine; A4-6c, the voices |
| The Lamp oath | A1-4 | doc 70 A3-4c (Rascal's, wrong); **A4-4a, the town together, the first time since Act 1** (doc 15's promise) |
| Ampharos and Lanturn (the lighthouse) | Act 2 epilogue | A4-2a (Ampharos writes letters instead of visiting, still); A4-4a and A4-6c (the lighthouse lit) |
| The guild "lights a lamp for every name" | A1-4 | A4-7c: a lamp for every name that is gone, door by door |
| Persian, "the lamps are an expense" | doc 60 | A4-7c: Persian pays for the lamps |
| `bidoof-savings` | A1-2 | A4-4a: THE NICE ONE or MY BUSINESS PARTNER |
| `mt-blaze-quarrel`, `zapdos-quiet`, `shore-side` | Acts 1 and 2 | closed in Act 2 (doc 68 §2.9) |
| `raikou-wait`, `entei-fire`, Suicune's promise | Act 1 | Ho-Oh (A2-1b); Raikou's voice at the well (A4-6c) |
| `faraway-ember` (Ho-Oh's cracked bell) | A2-1b | doc 70 A3-2b (Chime doesn't want it); A4-4b hung at the Old Well; A4-7d Ho-Oh's visit; never rings |
| Celebi's "Your lantern is full" | A2-1c | A4-4a: "Told you. Full." |
| `blank-lantern` | A2-4b | A4-4a, the full lantern; A4-7c, the words under the tower |
| Jirachi's Week; "Wave at me" | A2-0c to A2-4c | doc 70 A3-5c (a dream wave, trimmable); A4-4a (a blank lantern for it); A4-6c (a faint yawn); A4-7e (a chalk star). Not woken (doc 68 §4) |
| Whiscash's M (Jirachi day 5) | Act 2 | doc 70 A3-4b (the shell); A4-4a (the M lantern); A4-7c "Mantine" |
| The Kecleon brothers | Acts 1 and 2 | doc 70 A3-0a; A4-4a (MUM'S SHOP); A4-7e |
| Latias and Latios, the Soul Dew | A2-2b to A2-2d | doc 70 A3-3b, A3-3c; A4-4a lanterns |
| Team Rascal, "things people would miss" | A2-2c | doc 70 A3-3b (the stash); A4-4a; A4-6c ("We nicked it first") |
| `rascal-report` | A2-2c | doc 70 A3-3a, A3-3b, A3-4c |
| `nib-nickname`, Nib's name | doc 70 A3-4a | A4-7a, the name said by everyone, and the nickname kept |
| **Chime**: the slips, the tower, the mochi | Act 2, doc 70 A3-3d | A4-5b (counting, helping a little); A4-5c freed; A4-7b its own bell and the post; A4-7c sings from its tower |
| Zangoose's promise ("I'll give them all back. Every one.") | doc 70 A3-3a | A4-7b: "Every one. I promised." |
| `chime-verdict` | doc 70 A3-3d | A4-7b |
| The mochi-bound townsfolk | doc 70 §8.1 | freed in Act 3; Corsola in A4-7e |
| `darkrai-verdict` | doc 70 A3-5b | A4-5a |
| `yveltal-question`, the grief talk ("I'll remember for you that you're sad about it") | doc 70 A3-4d, A3-4e | A4-1b: the sad room is a kitchen |
| The door from home, the height chart | doc 70 A3-4d | A4-5c (lifts with everything else); A4-7c (the blue step, the house) |
| Dialga and Palkia hold the town's hour and room | doc 70 A3-2a | A4-7c: the town comes back; someone small: "A big Keeper with a clock came by" |
| The evening song ("Goodnight") | doc 70 A3-2a | A4-7c, from its own tower; §12 |
| **Alakazam's map** | A2-0b, doc 70 A3-7e | A4-0a (the margin note), `the-map-road`, the descent |
| Alakazam, Silenced mid-sentence | doc 70 A3-7e | A4-5b (the dry pen); A4-6b, awake: "The map in the guild is out of date." |
| `alakazam-charter` | doc 70 §10.1 | A4-6b |
| Charizard leaves; his letter | doc 70 A3-7c, §10.1 | A4-4a (Tyranitar's lantern); A4-6c, seen at a distance |
| Tyranitar walking home alone; the spoon; likes birds | doc 70 A3-7e | A4-0a (Starly, the spoon); A4-6b (the empty third place) |
| `north-dragon` | doc 70 A3-7a | closed in Act 3 (Charizard's letter) |
| The Loyal Three, Kirlia's quests | shipped quests | A4-2a to A4-2d; A4-3a; A4-5c; A4-7e |
| `loyal-mercy` | A4-2b to A4-2d | A4-3a; A4-5c (the waves) |
| The hero's loss (owner) | (owner decision) | A4-1b (the dance, the kitchen); A4-4a (the hero's lantern); A4-5c ("Keep it."); A4-6c (the dance on the hill) |
| The Partner's town returns, its years do not (owner) | doc 68 §1.3 | A4-7c |
| Terapagos's crown (doc 13) | replaced by the map | A4-3b gives a lamp instead (optional) |
| Doc 13 §9 "No one is gone who is still called for" | doc 13 | A4-6c: the voices at the well (the tagline is shown, not said) |

---

## §19 Reconciled with the build (part 1, 2026-11-03)

Where this playout and the build disagreed, the build's shape was kept and
the text above was corrected:

1. **`the-map-road` is a story road, not a thread.** Doc 21's `ThreadDef`
   is a questline inside one region; this road crosses two regions and
   opens doors. It is `STORY_ROADS` in `regions.config.ts`: a road names
   its gate (the beat `act3.map`) and its dungeons, and each of those
   dungeons' placement gate becomes "its own gate, **or** the road's". Every
   door on it has a rule of its own (`alsoNeeds`), its movement's (R59,
   §1): Apple Woods and Tiny Meadow wait for `act4.two-seats`, the Paths
   for `act4.hold-it`, Uproar Forest and Crystal Cave Depths for the three
   chains (Uproar Forest for the three Paths cleared as well), and the
   Silent Chasm for `act4.walk`. No other Hollow Crown or World's Edge
   dungeon opens with it.
2. **The road is drawn at `act3.map`**, as the map is handed over, and its
   first doors open at A4-0a. A4-0a waits for Charizard's letter
   (`act3.epilogue.charizard-letter`) and plays after the charter (priority 30), so Act 3's epilogue finishes
   first. Until R59 all six plain doors opened at the map, before any of
   their Keepers was due, so a run there was the full depth.
3. **`loyal-mercy` is three choice ids**, `loyal-mercy-okidogi`,
   `loyal-mercy-munkidori` and `loyal-mercy-fezandipiti`, one per friend,
   each `kind` / `silent`. "All three kind" (A4-3a, A4-5c) is an `all` of
   the three.
4. **`kecleon-messages` is a board quest, not a recorded choice** (doc 68
   §2.7, built 2026-12-14). Its second claim records
   `quest.kecleon-messages`, and the Kecleon dinner
   (`act2.epilogue.kecleon-dinner`) is gated on that beat. This act reads
   the dinner having played, wherever it reads the brothers (A4-4a,
   A4-7e): the dinner is what the messages came to, and a save that played
   it while it stood in on `square.post-intro` (2026-11-18) keeps it.
5. **Story descents are a new mechanism** (doc 68 §3.9 named them; nothing
   built them): `story-descents.config.ts` lists the eight, with the floor
   count (the Keeper's floor included) and a level index. A run of one of
   these dungeons while its story Keeper is due is capped to the descent,
   at the descent's level band; the boss floor says the rest is roped off
   ("Story: N of M floors"). The registry's `halfway` field is filled for
   the eight, and is said (and the King's Table fills the belly) only in
   free play.
6. **`{{nib}}`** comes from the director's story params, as Act 3 left it;
   Act 4 adds nothing.
7. **The epilogue keeps the `epilogue.*` ids** the build already reads
   (`PARTY_POST_RETURN_BEAT` is `epilogue.post`, `party-post-keeper.ts`).
   Its well scene (A4-7d) reads `faraway-ember` when it plays, not as a
   gate: the story timeline cannot pass a choice gate.
8. **Credits (A4-6a) have no beat**: they are what Pecharunt's scene plays
   after the farewell.
9. **The unbinding (A4-5c) and the farewell (A4-5d)** are hub beats that
   are never pushed (`pushAt: []`): Pecharunt's scene records them as it
   plays them, the way Act 3's paired scenes are recorded.
10. **Chatter and campaign keys** keep the build's conventions
    (`story.chatter.<id>.<n>`, `story.campaign.<id>.name`), outside
    `story.act4.*`.
11. **Quests cannot gate on a beat** and Lastlight has no board: §15 item 16
    waited (§15 item 20). Both are built since 2026-12-14 (#6490):
    `requires.beat`, and Lastlight's own board, which carries Kirlia's two
    quests from A4-2a.

**Part 2** (2026-11-03):

12. **The festival's home is the Landing** (`Scenes.DistrictSouth`, as
    Act 2's), found there and never pushed; `LandingScene` plays it on
    arrival (`act4-festival-cutscene.ts`). It reads `bidoof-savings`,
    `latias-home`, `blank-lantern`, Celebi (`act2.celebi` having played),
    the Kecleon dinner and the ribbon (`act4.enamorus` having played).
13. **The mouth and the Lost and Found are story floor encounters**
    (`story-floor-encounters.config.ts`, a new `scene` kind): a Keeper
    spec's intro said on arrival, with its variants, no fight. A guest in
    someone's party who sees a key floor scene is credited as a witness.
14. **Pecharunt's Phase 1 is one fight** with a crew (`StoryDescentDef.crew`,
    `CHASM_CREW`): Pecharunt and the re-bound Loyal Three on one floor,
    the three standing one wave at a time since 2026-12-14 (§15 item 20).
15. **The unbinding and the farewell are recorded by the boss floor**, after
    Pecharunt's own beat (`BossEncounter.story.alsoPlays`), each with
    `playedBeat`, which is a no-op unless the beat is due on this save:
    that is what makes them personal. The square records either if a client
    lost the write between the beats (nothing plays; it never strands).
16. **Vow 3 is this client's own**: a `local` Keeper choice (no party
    vote), `vow-3` (`remember` / `thanks` / `count`), echoed on the hill.
17. **Three seats and the Return are one sitting** when the act's required
    clears are already in: the square plays the seats, then the Return
    straight on, then the act card (`ACT4_COMPLETE_CARD`). A save whose
    clears come later gets the Return on a later square entry.
18. **`{{nib}}` is "Nib" again after `epilogue.names`**
    (`NIB_NAME_RETURNED_BEAT`, `nib-name.ts`), in the story params and the
    square's chatter.
19. **`chime-post`** is recorded by the square; the post's keeper is read
    from `epilogue.post` having played, as part 1 left it.
20. **The well (A4-7d)** always records its beat; it plays only for a save
    with `faraway-ember` = `take`.

## §20 As built: lines by key

237 English keys, all in `public/i18n/en.json`. Every line of this playout
that part 1 plays is used **verbatim**, under the key of its scene:
`story.act4.two-seats.*`, `harrowfield.*`, `hold-it.*`, `lastlight.*`,
`masks.*`, `calyrex.first.*` (with the crossing, `crossing.*`, its reply
`crossing-reply`, and the revelation `rev.*`), `enamorus.first.*`, the
Loyal Three's `<friend>.first.*`, `ogerpon.first.*`, `terapagos.first.*`.
Prompts the player answers are `story.act4.calyrex.first.show`,
`story.act4.calyrex.crossing-reply` and `story.act4.loyal-mercy.ask`, each
with its `-opt` subtree.

**Written by the builder** (not in this playout; the owner may rewrite any
of them):

- Campaign cards: `story.campaign.act4.blurb` ("Alakazam drew the road…"),
  `story.campaign.act4-epilogue.blurb` ("Everybody remembered. Now the names
  come home."). The names are this doc's: "The Silent Chasm" and, for the
  epilogue, "The Answered Wish".
- The road: `story.act4.road.name`, `.blurb`, and the scene's road line
  `story.act4.two-seats.road.1`.
- The descent: `story.act4.descent.roped` ("The stairs keep going down past
  here, roped off. Story: {{story}} of {{full}} floors."), and the eight
  `story.act4.halfway.<dungeon>` lines, from §1's table.
- Nudges: `story.act4.nudge.festival`, `story.act4.nudge.walk` (part 2's).
- Townsfolk: `story.chatter.act4-kangaskhan-stone.1`,
  `story.chatter.act4-persian-stone.1` (Tyranitar and Starly on the stone).
- Square scenes: the narration that opens each (`*.open.1`), and
  `harrowfield.3`, `.6`, `.7` (the Partner's "Hello in there?"),
  `lastlight.2`, `lastlight.3` (Kirlia's "Sorry. Sorry. It's been dark here
  a long time.").
- Calyrex: `calyrex.first.intro.9` (the lost word, extended),
  `calyrex.first.meal.0`, `calyrex.first.reward`, and the revisit
  (`calyrex.revisit.*`).
- Enamorus: `enamorus.first.challenge.1`, `.reward`, the revisit.
- The Loyal Three, each: `.challenge.1`, the narrated snap (`.snap.0`, and
  the re-binding, `.snap.4` or Fezandipiti's `.snap.3`), `.pulled`,
  `.reward`, `.mask`, and the revisit; Okidogi's `intro.6`.
- Ogerpon: `ogerpon.first.hide.0`, `.hide.1`, `.hide.2` (the three peeks,
  said on the Hiding floor since 2026-12-14),
  `.challenge.1`, `.reward`, the revisit.
- Terapagos: `terapagos.first.challenge.1`, `outro.0` to `outro.2` (the
  shell cracks, the Stellar Lamp), `.reward`, the revisit.

**Part 2: 253 English keys** (`public/i18n/en.json`). Every line of this
playout that part 2 plays is used verbatim, under the key of its scene:
`story.act4.festival.*`, `walk.*`, `mouth.*`, `lost-and-found.*`,
`pecharunt.first.*` (the hoard `intro.*`, the refusal `refusal.*`, the
waves `waves.*`, Phase 2 `phase2.*` with `vow1.*` and `confession.*`, the
unbinding `unbind.*`, the trio `trio.*`, `remember.1`, `mochi.0`, `keep.*`,
the farewell `farewell.*`, the bell `bell.*`, the credits `credits.*`),
`three-seats.*`, `return.*`, `names.*`, `post.*`, `evensong.*`, `well.*`.
Prompts: `story.act4.pecharunt.first.keep-ask` ("Keep it."),
`story.act4.vow-3.ask` and `story.act4.post.ask`, each with its `-opt`
subtree. The act card is `story.campaign.act4.card.*`.

**Written by the builder** (part 2; the owner may rewrite any of them):

- Narration that stages each scene where the playout describes it in
  prose: `festival.open.1`, the lantern lines (`festival.bidoof.*.0`,
  `tyranitar.1`, `zangoose.1`, `rascal.0`, `whiscash.2`, `kecleon.*`,
  `latias.*`, `ogerpon.0`, `lanturn.1`, `celebi.0`, `jirachi.0`,
  `lantern.*.0`, `ribbon.0`, `hero.0`), `close.0` (`oath.0`, the narrated
  "(Everyone, together, in one voice.)", went when the oath became a chorus);
  `walk.open.*`, `well.1`, `ember.0`, `gate.1`; `mouth.*.0`,
  `mouth.concede.2`; `lost-and-found.0`, `.1`; Pecharunt's `intro.0`,
  `intro.12`, `refusal.door.2`, `waves.0`, `phase2.0`, `.1`, `.3`,
  `vow1.silent.0`, `unbind.1`, `.2`, `.3`, `.5`, `trio.0`, `mochi.0`,
  `farewell.0`, `farewell.lets-go`, `bell.0`, `bell.1`; `three-seats.open.*`,
  `.3`, `.close.1`; `return.open.*`, `bell.1`, `hill.*`, `dance.2`;
  `names.open.1`, `.2`, `.3`; `post.open.1`, `forgive.2`, `blame.2`,
  `silent.1`, `post.5`, `close.1`; `evensong.open.1`, `lane.*`,
  `darkrai.1`, `step.0`, `tower.1`, `river.1`; `well.open.1`, `close.1`.
- The Act 3 dialogue pass (owner #5072 R56, R63, 2026-11-29; doc 70 §20)
  added `mouth.concede.evensong`, `mouth.condemn.evensong`,
  `lost-and-found.6`, `.7`, `post.1b` and `evensong.darkrai.1`, `.2`.
- Lines with no text in the playout: `festival.whiscash.1` ("Ho ho.
  Lanterns. The pond remembers the last ones."), `festival.ogerpon.1`
  ("Gapon!"), `pecharunt.first.challenge.1` (the playout's "That's STUPID.
  Get them, my friends!" without its stage note), the credits' builder
  rows (`credits.1`, `.8` "Thank you for playing.", `.9` "Stay a while.
  There's a hill above town."; `.2`, `.4` and `.6` narrated the roll and
  went when the roll was built, 2026-12-14), Pecharunt's revisit
  (`pecharunt.revisit.*`), and the act card's three moments and its next
  line ("The Answered Wish. The lamps stay lit.").
- `names.5` says `{{nib}}` for "[nickname]": the scene plays before the beat
  is recorded, so it is still the nickname there.

**The ambient epilogue** (A4-7e, written by the builder; the owner may
rewrite any of them): the chalk star's walk-up, `story.square.poi.chalk-star.name`
("Chalk Star"), `.1` ("Someone has drawn a small star in chalk on the stone
where Jirachi slept.") and `.2` ("Nobody says who drew it."), from §10's
"Nobody says who drew it". The story browser lists them under "The days
after" (`act4-ambient`).

**A4-7e, the ambient epilogue** (#6497, 2026-12-15): Mewtwo's revisit line
is said over two boxes, the playout's words verbatim: the revisit's own
greeting `story.keeper.mewtwo.revisit.intro.1` ("You came back.") and then
`story.keeper.mewtwo.returned.intro.1` ("That I did not predict.
…Interesting."). The operator chose this split (option B) so that "You came
back." is not said twice. The new key replaces
`story.keeper.mewtwo.heard.intro.1` in `MEWTWO_HEARD`
(`keeper-scenes.act1.ts`) once the beat `act4.epilogue.complete` has
played. The challenge and the outro are unchanged. That ends §18's "who
called you" thread.

**Pecharunt in the square** (A4-7e, 2026-12-15, written by the builder; the
owner may rewrite any of them): §10's one line, split over three talks,
each opening on the lantern it holds wrong, since a talk plays one line
(`pick: 'cycle'`): `story.square.townsfolk.pecharunt.1` ("(holding a lantern
upside down) Is it mine?"), `.2` ("(turning the lantern over, the wrong way
again) It's mine if I let it go? That's stupid.") and `.3` ("(not letting go
of it) …Okay."). The story browser lists them under "The days after"
(`act4-ambient`), after the chalk star.

**Cubchoo's notice and the Kecleon bargain** (A4-7e, #6497, 2026-12-15;
the notice is written by the builder from §10, and the owner may rewrite
it): `story.act4.epilogue.cubchoo.notice` ("Vast Ice Mountain sings at
night now. Its Refrain came home. Mister Ala-snf-kazam came back. I have
a scarf. Unrelated. From Cubchoo"), pinned once on the board. A notice is
plain text, so the sniffle is spelled into the word, as Cubchoo says it at
the observatory (`story.region.observatory.cubchoo.1`). The bargain is
§10's four words verbatim, as ambient chatter that alternates the brothers,
the green one at the Kecleon shop first:
`story.chatter.act4-kecleon-bargain.1` ("Eighty.", `shop`), `.2`
("Seventy-five.", `tmshop`), `.3` ("…Eighty, then.", `shop`) and `.4`
("Fine.", `tmshop`). The story browser lists both under "The days after"
(`act4-ambient`), after Pecharunt.

## §21 Decisions taken by the builder (the owner may revisit)

1. **A4-0a was trimmed** to the map, the margin note and the road: there
   was no guest-ally support, so "Come with us" to "Yes. Come." waited for
   it. Superseded by §26 (2026-12-15): the guest ally is built and the
   lines are back; the scene is staged on the stone since 2026-11-20. The
   road it opens was only the Gate's door list until 2026-12-14, when the
   Gate map drew it as the dotted line in Alakazam's hand (#6702, §27), so
   nothing of A4-0a is trimmed now.
2. **Harrowfield, Lastlight and the masks are told from the square** (no
   region maps then): over black when decided, over the `harrowfield` and
   `lastlight` paintings since the art passes (all on the CDN since
   2026-11-18). Since R85 (2026-11-28, Harrowfield) and 2026-12-13
   (Lastlight, the masks) the square hands each to its region map, and the
   painting is the fallback while that map's painting will not load. **Hold it for me** is told in the square at night, to the night
   theme.
3. **Glastrier and Spectrier speak as Calyrex's cast** in its Keeper scene,
   either side of it. The shrine carrot is the beat `act4.harrowfield`
   having played (the carrot line swaps on it).
4. **The crossing** uses three new Keeper-scene directions: a fade to
   black and back (the camera, so the scene's sprites survive it), a held
   pause, and a one-option prompt ("Show me."). Its music crossfades at
   the prompt to its own track (`{ music }`, ticket #5223).
5. **The chain snap and Ogerpon's hiding were narrated** (§15 item 20).
   Both are staged since 2026-12-14: the snap with the bound and free
   voices, the hiding as a floor. Each friend's `loyal-mercy` is asked
   after its snap; a `kind` answer adds the friend's one reply line, back
   in the bound voice, then the chain pulls it away.
6. **The masks, the Stellar Lamp and the ribbon are beats, not items.**
   The Team Log's Key items page (2026-12-14, #6704) lists them, and the
   two bells, from the beats a save played (`heldKeyItems`), never stored
   and never a gate key. A key scene only witnessed in another player's
   party hands that save nothing. A save keeps no order between beats, so a
   ribbon won after the festival is listed as tied to the lantern too. The
   same read (`StoryDirectorService.keyItems`) is what rings a bell on an
   emote in town (#6705); the Chasm's dark floors read the Lamp's beat
   (`act4.terapagos`) directly. No key item is ever spent, dropped or
   traded.
7. **Descent levels**: level indices 52 (Apple Woods, Tiny Meadow), 54 (the
   Paths), 56 (Uproar Forest), 58 (Crystal Cave Depths), 60 (the Chasm), a
   step above the Northern Reach as §1 proposes. The descent's enemies are
   drawn from the full dungeon's floor bands, mapped onto the shorter run.
8. **Where the game says there is more**: a dungeon log line on the
   Keeper's floor of a capped descent, not the Gate (the Gate is the UI
   lane's; §15 item 20).
9. **Halfway floors** say their line only in free play; the King's Table
   fills the belly when the floor is entered.
10. **Rescue runs are not capped**; the party word still names the beat for
    the party.
11. **The Totodile garnish** is left out of Calyrex's table.
12. **`act4.walk`** waits for the next game day after the festival on the
    server's day, or the device's when offline (`ACT4_WALK_CLOCK`), as the
    real-time wait of §16.3 asks.
13. **Part 2's staging** (§15 item 20): the Lantern Festival is at the
    Landing pond under the night grade, to the festival's night track; the
    walk and the epilogue's post play in the square by day; the well and
    the Return's first half at dusk; Evensong on its own district since
    2026-12-16 (#6903, over `partner-town-dusk` only when the district's
    painting will not load), and Names in the
    walkable guild hall since 2026-12-14 (over the `guild-hall` painting
    only when the hall's will not load). Three
    seats and the Return's hill were over `hill-dusk` too; since 2026-12-14
    both sit on the square's own hill, A1-6's set (item 13 of §15): the
    evening's amber and violet over the live map, the camera up-slope, the
    cast seated facing the town (`hill-set.ts`, shared with A1-6's
    `playVignetteBell`). Alakazam walks up the slope to the middle place,
    the tail flame flares over the ridge, the hero hops where they sit and
    the Partner leans in; under Reduce motion there are no walks and no
    fades. `hill-dusk` left the backdrop table and its allowlist; the CDN
    keeps the file.
14. **Pecharunt's scene carries Movement 5's end and the credits** in one
    Keeper scene: the outro is Phase 2, the unbinding, the trio, "Keep it."
    and the farewell; the outro choice is Vow 3; the `after` block is the
    bell (a fade to white, the ring, a held pause), then the credits over
    the guild hall painting (over black when decided) to "Ending Theme" and
    "Epilogue Theme". Three new Keeper-scene
    directions: `white`, `music` and `sfx`; and since 2026-12-14 a fourth,
    `credits`, which opens the roll (§9). "Don't Ever Forget…" rises at
    the unbinding; the farewell is silent.
15. **Mercy is HP, not turns**: a `kind` answer makes that friend 70% of its
    HP (`BALANCE.loyalMercyHpScale`) in a solo run, the nearest the one
    fight gets to "breaks one turn sooner". A party plays full HP.
16. **The bell's ring was a stand-in** (`EVT_Assembly_Bell`) until the
    sourced sound landed on 2026-12-20 (`EVT_Story_Bell`, #6495); it is
    played in the farewell, on the hill and, since 2026-12-14, when the
    hero emotes in town holding the Partner's bell (#6705).
17. **Someone small** speaks as a Togekiss under the nameplate "Someone
    small" (§17 Q1).
18. **Pecharunt stands by the Old Well, not at a lantern wall** (A4-7e,
    2026-12-15). §10 puts it "in the square, by the lantern wall", but the
    server-backed wall of doc 20 §6 was not built then (designed in doc 92,
    which puts it beside the Old Well too; its client, #6715, landed
    2026-12-16). So it stands on
    the verge beside the Old Well
    (`OLD_WELL_POINT`): on v5, the grass between the well and the plaza's
    lantern post, and the lantern it holds is told in the words of each
    line ("(holding a lantern upside down) Is it mine?"), not drawn. When a
    lantern wall exists, moving the row there is a change of its point.


## §22 The owner's dialogue pass (#5072 R30, R31, R60, R61; 2026-11-29)

The owner's notes, quoted, and what changed for each scene. Voices are
kept; Alakazam's lines stay haiku (#5072 R33), and `crossing-reply`, the
three `loyal-mercy-*`, `blank-lantern` and `darkrai-verdict` keep their
choice ids. Act 2 to 4 scenes are English only for now (operator,
2026-11-29), so every new key is English; the ten Act 4 keys that already
had Spanish and Japanese (Alakazam's three haiku, the R56 and R63 lines)
are unchanged. The scene sections above still read as the playout; this
section is what the build says now, scene by scene.

- **R60** ("the entire plot doesn't make much sense based on what I saw in
  the dev tools scene changer. The scene before Act 4 completes confused
  me"): every scene now says its beat out loud. The thread that was never
  said is the villain's name. Acts 1 to 3 only ever say "the buyer"; Act 4
  showed a nameplate reading Pecharunt and never joined the two. Now
  Calyrex names it (A4-1b, `calyrex.first.rev.2`: "The one your town calls
  the buyer has a name: Pecharunt"), Kirlia says the Loyal Three answer to
  it and how its mochi binds them (A4-2a, `lastlight.8–12`), and the
  Partner says it to its face (A4-5c, `pecharunt.first.intro.4b`, `.4c`).
  The scene before the act card (A4-6b and A4-6c, one sitting) now says
  why Alakazam is on the hill (`three-seats.open.3`), whose the empty
  third place is (Charizard's, `close.2`), and how long the hero has been
  gone (a hundred days, `return.open.3`, which Vow 3's "count" answer
  already said).
- **R31** ("It would be nice if we were a bit more helpful to the player in
  most of these dialogues when it comes to reminding / mentioning /
  repeating things"), said at A4-1c: before the bell is offered, the
  Partner says Calyrex's revelation again in plain words: what comes home
  when Pecharunt lets go, and Uxie's rule, that the hero goes home with
  their memories (`hold-it.remind.1–6`). The bell is named as Evensong's
  (`hold-it.open.2`), and the counting says what it counts (`hold-it.8`).
  Calyrex reminds the player why they have no memories (Act 2's toll,
  `calyrex.first.meal.11`); the Lost and Found names its shelves
  (`lost-and-found.8`); the epilogue says where Nib's name went
  (`names.open.2`), why Chime is free (`post.open.2`), what came back to
  Evensong and what did not (`evensong.open.2`), and where the cracked
  bell came from (`well.open.2`).
- **R30** ("take our time with more emotional scenes. Maybe ellipsis,
  pokemon choking up/tearing up portraits with nothing to say"): a
  wordless beat is a "…" line with a Teary-Eyed or Crying face, eighteen
  of them now (two from before, both given the face). They fall where the
  act hurts: Tyranitar with the spoon (A4-0a), the hero and the Partner
  after Calyrex's rule (A4-1b, with a two-second held silence), the hero
  on the hill (A4-1c), at the festival (A4-4a), when the hero remembers
  (A4-5c), through the farewell (A4-5d, with held silences either side of
  the Partner crying), after the bell, on the hill at the Return, Tyranitar
  beside Alakazam, Sableye when Nib's name rings, and the Partner on the
  blue step.
- **R61** ("the point about a person who dances when eating good food,
  should be made more into the plot"), said at A4-4a: the little dance is a
  thread now. It starts at Calyrex's meal (A4-1b). At the festival a new
  beat, after the lanterns and before the hero's own (`festival.dance.0–8`):
  the Partner buys two buns to see it, the hero dances, and the Partner,
  who has been practicing, dances too, badly, because "when you go home,
  somebody here still has to do it. Every good dinner." Both hop where they
  stand. At the farewell the Partner promises to keep it
  (`pecharunt.first.farewell.5b`); at the Return they have
  (`return.dance.1`, "I kept your dance going"); and in Evensong the
  Partner does it at Slurpuff's bun (`evensong.lane.1b`, `.1c`).
  - **Staged** (2026-12-15): every one of those moments plays the one
    choreography (`little-dance.ts`, `CutsceneDirector.dance`, a Keeper
    scene's `{ dance }`), on the line that says it, and each scene declares
    `LITTLE_DANCE_ANIMATIONS` for whoever dances. The hop stand-ins are
    gone. The café and the Kecleon dinner stage the hero for it (the dinner
    now sits the pair at the table in front of the stall); the grief talk's
    dance stops halfway (`halfway`: the first held step, then still); the
    crossing's remembered shape does it in its chair; Calyrex's meal and the
    crossing reply "(Do the little dance.)" have the hero do it on the
    floor; and Evensong stands the pair at Slurpuff's bakery on the town's
    own lane (#6903; on the fallback painting's lane, clear of the lamps),
    for the Partner's. Under Reduce motion each is the two-step
    alone. **Behavior (decided)**: at the festival the Partner's "badly" is
    two rounds and a stumble, a third round that breaks off after its first
    step (`ACT4_PARTNER_DANCE`), not the plain dance, so the line is seen
    and not only read.

**Scene by scene** (the story browser's points on 2026-11-29):

| Point | Scene | What it states now |
|---|---|---|
| 101 | A4-0a Two seats | Alakazam was Silenced on Vast Ice Mountain and left the map (`open.2`); everything the buyer took went to the Silent Chasm, and the team goes to bring it back (`plain.0–6`); the first door is Apple Woods, past Harrowfield (`road.2`) |
| 102 | A4-1a Harrowfield | The carrot is for the forgotten king Alakazam's map marks in Apple Woods (`harrowfield.2b`) |
| 103 | A4-1b Calyrex | Why the hero has no memories (`meal.11`); the buyer is Pecharunt, at the bottom of the Chasm (`rev.2`, `.2b`); what that means for the two of them, and their silence (`rev.5b–5d`) |
| 104 | A4-1c Hold it for me | The revelation, said again; Uxie's rule; the bell is Evensong's (`open.2`, `remind.1–6`, `8`) |
| 105 | A4-2a Lastlight | The Loyal Three answer to Pecharunt; its mochi binds; the three Paths, any order (`lastlight.8–12`) |
| 107 to 109 | A4-2b to A4-2d the Loyal Three | After each mask, the Partner says what the snap showed (`<friend>.first.after.1`) |
| 110 | Kirlia and the masks | Next is Uproar Forest, then the Chasm (`masks.3`) |
| 111 | A4-3a Ogerpon | Who holds the chains, and that its letting go frees them (`ogerpon.first.outro.8b`) |
| 114 | A4-3b Terapagos | What the Stellar Lamp is for (`terapagos.first.outro.3`) |
| 112 | A4-4a Lantern Festival #2 | The dance beat (R61); the hero's lantern is the one they lost (`hero.0`, `hero.1`); tomorrow is the Chasm (`close.3`) |
| 113 | A4-4b The walk | Where they go today and what it costs (`walk.open.3–6`) |
| 115 | A4-5a The mouth | Forty floors, Pecharunt at the bottom (`mouth.down`, both verdicts) |
| 116 | A4-5b The Lost and Found | The shelves, by name; twenty floors more (`lost-and-found.8`, `.9`) |
| 117 | A4-5c Pecharunt, the unbinding | The buyer named to its face (`intro.4b`, `.4c`); what goes home, by name, and Alakazam waking (`unbind.6`); the hero's grief, wordless (`remember.2`) |
| 117 | A4-5d The farewell | Uxie's rule as it happens (`farewell.0b`); held silences (`1b`, `2b`); the dance promised (`5b`, `5c`); after the bell (`bell.1b`) |
| 118 | A4-6b Three seats, A4-6c The Return | Why Alakazam is back; whose the third place is; a hundred days; the hill, wordless (`return.seen.1`, `.2`); the dance kept (`dance.1`, `.3`) |
| 119 to 122 | A4-7a to A4-7d | Nib's name (`names.open.2`, `.4b`), Chime free (`post.open.2`), Evensong without its years and the dance (`evensong.open.2`, `lane.1b`, `.1c`, `step.9`), the cracked bell (`well.open.2`) |

**The walk's roadside** (owner R8, left over from #1960): on the fallback
square Magnemite stood 14.5 px from Jirachi's stone. `act4WalkRoadside` now
judges each speaker's spot where the ground puts it (`StageGround.nearest`),
and when neither side of the road settles clear, slides the stop along the
road (an eighth of the gap at a time, at most half of it) to the nearest
clear place. The known-gap case in `act4-walk-cutscene.spec.ts` is a plain
`it` again.

**Not in this pass.** `b-structure` (the act's last required dungeons) and
`b-devline` (two points that read alike) have not landed in this checkout,
so nothing here builds on them; when they land, a door this act names in
its lines (Apple Woods first, the three Paths, Uproar Forest, the Chasm) is
the one to check against.

## §23 The owner's Act 4 story pass (playtest 2026-11-29)

The owner played the live build (2026.11.29+1c3040c) through the scene
editor. The general notes: "wish things made more sense or our characters
were more inquisitive/confused when appropriate", "its odd the party is so
nonchalant/not surprised by a lot of events in the plot", characters should
not "just be like Oh ok, you changed my mind", and "hard to remember those
moments unless we keep being reminded in scenes". The direction for the
whole story: the world is a mystery, some Pokémon know more and hold back,
and the heroes investigate. So each scene below gives the pair a clue, a
wrong guess said out loud, or a question to carry, and whoever knows more
says why they will not say it yet.

Voices are kept (Alakazam is not in these scenes; Calyrex's royal "we",
Pecharunt's "Ehehe~", Darkrai's hiss). The owner's line edits R37 to R63
and the R34 continuity audit stand. Every new key is English only, as in
§22; es and ja go stale by computation (`i18n:state`). The hero's own
thoughts use the thought line (doc 14 §4a, ticket #5209), sparingly: four,
at the grief talk's dance (`act3.grief.dance.2`), knowing Pecharunt's giggle
(`pecharunt.first.intro.1c`), wanting the chains shut too (`phase2.waver.2`)
and the last mochi's pull (`mochi.0c`). The Partner's thoughts, and the
hero's side of the Return, stay narration: a thought line is the hero's
alone.

### What each note asked, and what the build does now

1. **The overdue charter** (A3 epilogue, "doesn't add anything to the
   plot/world building"). It is now where the buyer's mochi turns up in
   town. Persian puts a purple-wrapped mochi on the counter: someone tried
   to pay Team Alakazam's dues with it, as if the team were theirs
   (`act3.charter.mochi.1–10`). The Partner knows it ("That's the buyer's
   mochi"), the hero guesses the buyer came to town and Persian corrects
   them. Persian refuses to guess further at her counter, says why, and
   points the team to the old harvest king in the apple woods. That is the
   reason Act 4 starts with Calyrex. The fee choice is unchanged.
2. **Calyrex and the crossing** (A4-1b). The crossing is staged on a blank
   stage (`{ black: true, memory: true }`). The remembered shapes stand in
   it as silhouettes: the hero's own sprite and the Partner's, filled with
   one dark ink and lit from behind (`keeper-memory.ts`,
   `CROSSING_SHAPES`). You sit at a lamp-lit table. Across it sits someone
   larger in your own shape, who does the little dance in their chair (two
   hops) and fades. Far off, small, in a cool light, a figure sits on the
   edge of a well. On "You let go of the cup to answer" your shape walks
   toward it. There are no faces and no names, which keeps the rule that the
   hero's loss is never named and never shown. Calyrex says why: "We can
   show you only shapes. The faces stay yours." (`calyrex.first.shapes`).
   - **The little dance, recurring** (data only). Before Calyrex, the hero's
     feet do the two-step at three meals, and the Partner notices each time:
     Spinda's café, A2-2a (`act2.cafe.dance.0–2`); the Kecleon dinner,
     A2-5e, optional, "That's twice now. I'm keeping count."
     (`act2.epilogue.dinner.meal.2–3`); and the grief talk, A3-4e, where it
     stops halfway, the hero feels someone ought to be doing it with them,
     and the Partner guesses "it's from before. From your people"
     (`act3.grief.dance.0–4`). At Calyrex's meal the Partner says the guess
     to a king (`meal.3–7`), and Calyrex says it was right and shows where
     it came from (`meal.8–11` and the crossing). After that come the
     festival, the farewell, the Return and Evensong (§22, R61).
3. **First sight of a legendary** (Darkrai and the rest of Act 4). The
   party reacts. Darkrai at the mouth (A4-5a) gets a "!", the Partner's
   surprise ("You live at Dark Crater!"), and the hero's wrong guess
   ("Are you guarding the Chasm? For Pecharunt?"). Darkrai corrects it on
   both verdicts, and the Partner admits they are afraid ("Darkrai is
   scared of what's down there"). New first-sight lines: Calyrex
   (`intro.8b`, `.8c`: a whispered bow and "Why is a king living in an
   orchard nobody visits?"), Enamorus (`intro.1b`), Okidogi (`intro.1b`,
   Kirlia's warning and the chain), Munkidori (`intro.4b`, the Partner
   steps in front of the hero), Fezandipiti (`intro.3b`, "It isn't
   jewelry. It's a leash."), Ogerpon (`intro.1b`, the masks in the bag),
   Terapagos (`intro.1b`) and Pecharunt (`intro.1b`, "It's… small.").
4. **Pecharunt.**
   - **Seen before the Chasm.** He now appears in three beats, plus the
     mochi in town:
     - The charter (A3 epilogue): his mochi on Persian's counter.
     - Hold it for me (A4-1c): a round shadow at the edge of the
       lamplight, looking at the bell, with a giggle and a smell of rice
       cakes. It is Pecharunt's own sprite filled with the night's darkest
       violet (`HOLD_IT_SHADOW_INK`), and it fades in and out (a cut under
       Reduce motion) (`hold-it.shadow.0–5`).
     - The Lost and Found (A4-5b): the same giggle from below, "I can hear
       you remembering", which the Partner places (`lost-and-found.voice.0–1`).
     - At B40F the hero knows the giggle (`intro.1c`).
   - **The mochi in plain words.** Calyrex will not say the name before
     dinner and says why (`calyrex.first.mochi.1–2`); after dinner he names
     "the one who sends the purple mochi" (`rev.2`). Kirlia explains it at
     Lastlight: a Pecharunt mochi tastes like never being lonely again. Whoever
     eats one only wants to stay near Pecharunt, and that wanting is the
     chain. The hero guesses "a bribe", and Kirlia corrects them: you cannot
     hand it back, so it must be broken from outside or let go by the giver
     (`lastlight.9b–9e`). At the end, the last mochi's offer is spelled
     out: it would take the ache and the person ached for together, and the
     hero is tempted (`pecharunt.first.mochi.0b`, `.0c`).
   - **The confrontation, with inner conflict** (A4-5c Phase 2). The chains
     turn on the Partner alone, because the Partner holds the bell
     (`phase2.0`). The Partner walks into them toward Pecharunt. Pecharunt
     offers what the Partner actually wants: keep the chains shut and the
     hero never goes home (`phase2.offer`). The Partner stops. Their thoughts
     are narrated, and the hero's come as a thought line. The Partner admits it ("Yes.
     That's EXACTLY what I want.") and refuses anyway, for a reason that is
     theirs ("That's being scared, next to them.") (`waver.0–4`, `same`,
     `scared`). Pecharunt squeezes (`squeeze`, a Hurt). Its hands open one
     link, snap shut, and it says why: the first one it let go never came
     back (`shake.0–2`). The hero answers that ("I came across all of that
     dark because somebody asked") (`phase2.hero`). Pecharunt agrees only on
     a threat ("If you don't come? I'll take it all back") (`shake.3`), the
     Partner promises like Alakazam with his forms (`phase2.9`), and it
     takes three tries to open its hands (`unbind.0`).
   - **The chains walk.** The chains are drawn in code on the Partner's own
     hand points, whatever species the Partner is (owner 2026-11-29: "it
     should just be linked to their hands based on the body joint points we
     have for all pokemon"). They reach out from Pecharunt's hands, follow the
     Partner's walk one tile toward Pecharunt, and bite on the Hurt. No art
     is made or requested for them; see "The chains" below.
   - **Camera shake** is ticket "Dungeon clouds and camera shake" and is not
     touched here.
5. **The parting** (A4-5d). The order is now:
   1. The farewell.
   2. Vow 3.
   3. With everyone still on stage, the hero rises as a light (`{ ascend:
      'hero' }`, `light-ascend.ts`). The body whitens into a small orb, which
      climbs off the top of the view, swaying, shedding the bell's gold ✦
      twinkles, and fades with a last small burst. Under Reduce motion the
      body and a still glow fade where they stand.
   4. The bell rings and the Partner is alone (`bell.0–3`, `bell.1`
      rewritten to describe the light).
   5. A 2.5-second quiet.
   6. The white, the credits, and then the results.

   The new Keeper block `parting` is what makes this order possible: it is
   said with the stage still up, before the white that strikes it. The
   results for this clear are titled "The bell rang", subtitled "Silent
   Chasm: everything it kept has gone home" (`results.heading`,
   `.subheading`), and never "Dungeon cleared!". This is
   `KeeperSceneSpec.results` → `BossEncounterContext.setResultsHeading` →
   the dungeon's results, solo and in a party, on each client that played
   the scene.
6. **The reunion** (A4-6c The Return). Traced: the farewell sends the hero
   home by Uxie's rule. The epilogue's voices (the town telling the story
   for a hundred days) bring them back. Until now the build never said why
   telling brings someone back, and never showed the hero's side. Now, at
   the well, Uxie says the cause: "A place holds on to whoever it
   remembers. One story is a thread. A whole town telling it for a hundred
   days is a rope". Uxie also says why it held that back: "a story told to
   pull never holds" (`return.why.0–3`). Then comes the moment and the
   cost, on a blank stage: the hero's own silhouette in a lamp-lit kitchen
   (`RETURN_KITCHEN_STAGING`). A pull like a paw on the sleeve. The bell
   rings once by itself (a ♪). The cost said plainly: crossing takes the
   ties to the place you leave, so the kitchen will stop remembering you.
   A long stand. The lamp turned off, "for the first time" (the glow goes
   out). Then the walk away into the dark, fading (`return.across.1–6`).
   Then the bell in the square, as before.

### Scenes changed (story-browser chapter id and title)

| Chapter id | Title | What changed |
|---|---|---|
| `act2-cafe-visitor` | Spinda's café | The dance, first seen |
| `act2-epilogue-kecleon-dinner` | Epilogue: the Kecleon brothers' dinner | The dance, second; the Partner counts |
| `act3-grief-talk` | The grief talk | The dance stops; the Partner's guess; turns staged |
| `act3-epilogue-charter` | Epilogue: the OVERDUE charter | The mochi on the counter, Persian's lead to Calyrex |
| `act4-calyrex` | Calyrex: the steeds, the meal, the crossing | First sight; the mochi question held back; the dance guess confirmed; silhouettes in the crossing; the Partner's sum narrated |
| `act4-hold-it` | Hold it for me | Pecharunt's shadow on the hill |
| `act4-enamorus`, `act4-okidogi`, `act4-munkidori`, `act4-fezandipiti`, `act4-ogerpon`, `act4-terapagos` | (each by name) | First-sight lines |
| `act4-lastlight` | Lastlight | The mochi in plain words; the "bribe" guess corrected |
| `act4-mouth` | The mouth | Darkrai: surprise, the wrong guess, the correction, fear |
| `act4-lost-and-found` | The Lost and Found | Pecharunt's voice from below |
| `act4-pecharunt`, `act4-unbinding`, `act4-farewell` | Pecharunt…, The unbinding, The farewell | First sight; Phase 2 rewritten; the mochi explained; the parting as a light; the results heading |
| `act4-return` | The Return | Uxie's rule said; the kitchen, staged |

### The chains (2026-11-30)

The chains are an effect drawn in code, never a sprite. The Partner can be any
species, so the chains bind to the body joint points every sprite already
carries. No art is made or requested for them. The art brief that stood here
(an overlay strip, `effects/chain-bind-walk.png`) is withdrawn.

- **The joint points.** SpriteCollab's `Offsets` sheet, shipped beside every
  animation as `<Anim>-Offsets-Data.json`. For each direction and frame it
  holds the four dots PMD itself uses to hold an item or place an effect: red
  for the left hand, blue for the right, black for the head and green for the
  body. The wardrobe already reads them (`accessory-pose.ts`). The game loads
  them with each atlas (`PokemonSpriteManager.getFrameOffsetData`), and
  `body-joints.ts` reads them off the sprite on screen every frame. So a chain
  follows its body through a walk, a Hurt and all eight facings, whatever the
  species. A frame with no hand dot falls back to the body dot, and a frame
  with no body dot falls back to its center.
- **Who falls back.** A sweep of the CDN (`pnpm run sync:sprite-joints`,
  `sprite-joint-coverage.ts`) found hand dots on every species' Idle, Walk
  and Hurt sheets. Six species miss them on some frames only. Poipole's
  frames without them have a body dot. Diglett, Dugtrio, Sandygast,
  Solgaleo and Wiglett have frames with no dot at all (Diglett's whole Walk),
  which bind to the frame's center. The 45 species with no sprite stand as
  the Substitute, which has its hand dots. `body-joints.spec.ts` lists them
  by name.
- **The look.** Thin links of purple light (core #b26cff, edge #5a2a8a, a
  1 px highlight #e6ccff, a soft glow under them, no black outline). Links
  alternate face-on and edge-on along a sagging curve.
- **The states,** each a `{ chains }` direction (`keeper-scene.ts`). `slack`
  sags and breathes. `taut` is the bite: pulled straight, the glow brighter.
  `loosened` is slack by one more link, when Pecharunt's hands open a little.
  `release` lets the links fall and fade. A new chain reaches out link by
  link. Under Reduce motion the chains are still: no reach, no sway, and a
  release only fades.
- **Where they play.** Pecharunt holds the Loyal Three by the neck from its
  intro on. In Phase 2 the chains come for the Partner's hands (after
  `phase2.0`) and follow the walk in. They bite on the Hurt (`phase2.3`), go
  slack by one link and bite again (`shake.0`), go slack when its hands open
  for good (`unbind.1`) and fall away (`unbind.3`). The Loyal Three's own
  scenes chain each friend's neck to a point up the path, out of sight. The
  chain glows taut and breaks for the snap, re-forms link by link (`snap.4`,
  Fezandipiti's `snap.3`), and pulls the friend off after the choice
  (`pulled`). Chime's chain runs up into the dark under the waystation bell
  (Act 3) and pulls taut for the challenge and the outro.
- **Not drawn yet.** The mochi-bound of Act 3 (Corsola, Wingull,
  Pachirisu) are floor encounters on a live floor, and that runner plays
  only the staging directions, so their chains are still told. There is no
  3D dungeon view to draw them in.

### Behavior (decided)

- **Who rises.** The one who goes home rises: the hero. The owner's note
  says "the pokemon", and the brief says "the partner", but in the story it
  is the hero who leaves and the Partner who stays (Uxie's rule), so the
  light is the hero's. In a party, each client's own hero rises; peers'
  heroes stay, as each client's farewell is its own.
- **The results** keep their numbers (money, loot, rank points); only the
  heading and subheading change, for a clear of this scene only. A defeat
  still reads as a defeat.
- **Silhouettes, not portraits.** The crossing and the kitchen show the
  hero's and the Partner's own sprites, inked, so no art is needed and the
  hero's loss stays faceless.
- **The kitchen** is a blank stage, not a painting: the hero's world is
  never painted (doc 13). `story-backdrops.spec.ts` now lets a scene hold a
  blank stage on purpose, and lists the two that do.
- **The dance before Calyrex** is three moments. Two are on the core path
  (the café and the grief talk), and Calyrex's lines name only those two,
  so a save that skipped the optional Kecleon dinner hears nothing it did
  not see.

## §24 The Return, seen and earned (2026-11-29)

The owner, after reading the story consistency report
(`story-consistency-2026-11-29.md`): "A reunion fix is good too." Earlier:
"im also unsure how the hero player reunites with their partner pokemon
after they split up". This builds the report's §8.3 and its §6 change 2 on
top of §23, which had already given Uxie the reunion's cause at the well and
the hero's kitchen on a blank stage.

### What changed

1. **Its own point.** The Return (A4-6c) is a point of its own in the story
   browser and on the line, no longer folded into Three seats' sitting
   (`story-stage-catalog.ts` drops the square's sitting). The Team Log
   already listed it; its stage replay now goes to its own point instead of
   replaying Three seats first. A player still gets the two straight on, as
   the credits' mid- and post-credits scenes; on a parked save (the story
   browser's slot, a Team Log replay) the square plays Three seats alone, so
   each point's Play plays its point.
2. **The rule, planted twice before it is used.** Remembering holds a thing
   here, and can call it back:
   - Act 3, A3-2a "The Hour Before": Dialga already says "A thing cannot finish
     leaving while it is held", and the hero now notices it, as a thought
     (`story.act3.offer.11a`).
   - Act 4, A4-1b Calyrex, before the parting: the king a carrot called back
     says it ("A thing that is still remembered is not finished"), and the
     Partner keeps it (`calyrex.first.rev.6b`, `.6c`).
3. **The hero's side, with a choice.** In the kitchen (§23), after "You stand
   in the kitchen for a long time", the hero chooses (`return-crossing`:
   `go`, `look`, `wait`). Every answer goes back, and only its own line
   follows; the Team Log reads the answer back. The cost is settled out loud
   at the well, by Uxie, whose rule it is (`return.why.1b`): the first time,
   the hero's memories paid for the crossing, because nobody here was
   holding on to them yet; this time the holding pays. The hero keeps every
   memory, and only the place they leave lets go of them, which the kitchen
   then says (`return.across.3`).
4. **Staged at the well.** `playReturn` stages the square
   (`RETURN_WELL_STAGING`): the square fades out and the walker is hidden
   before the first line, for the whole scene; the camera is on the Old
   Well, with the Partner alone on its rim (`OLD_WELL_MARKS.partnerSeat`).
   The Partner looks into the well for the voices and for Uxie. Each voice
   is its speaker's, by name (`ACT4_RETURN_VOICE_CAST` beside the
   square's own cast). They were boxes with faces at first; since
   2026-12-14 (#6710) they rise out of the well as lines on screen, each
   after its speaker's name, with no face (§9's A4-6c). After the kitchen the bell is heard first (doc 13
   §9), the Partner turns round with a "!", and then the hero comes down
   the hill path to the well, faded in, with a ♪ for the bell ringing in
   their paw (`return.bell.2`). Then the hill, as before. The score was
   already from the first line (§23, #2060).

### Lines, old and new

| Scene | Key | Old | New |
|---|---|---|---|
| A3-2a The Hour Before (hero, thought) | `story.act3.offer.11a` | (none) | "(Not a Keeper. Just {{partner}}, every evening, not stopping. …So a thing that is still remembered isn't finished. Not even from far away.)" |
| A4-1b Calyrex | `story.act4.calyrex.first.rev.6b` | (none) | "(a rustle, kinder) Then here is a second helping, for the sum. Gone home is not gone. A thing that is still remembered is not finished. We were nearly finished, in this orchard, until somebody remembered our word." |
| A4-1b Calyrex (Partner) | `story.act4.calyrex.first.rev.6c` | (none) | "(the bell held tight) …Not finished. Not while somebody keeps remembering." |
| A4-6c The Return (Uxie) | `story.act4.return.why.1b` | (none) | "And the toll. The first time, their memories paid for the crossing: nobody on this side was holding on to them yet. This time the holding pays. They keep every memory. Only the place they leave lets go of them." |
| A4-6c (the choice) | `story.act4.return.across.ask` | (none) | "The bell is still warm in your paw." Options: "Go back." / "(Look around the kitchen once more.)" / "(Wait one more day.)" |
| A4-6c | `story.act4.return.across.reply.go` | (none) | "They are still telling it, all of them, every evening. You are not making them wait another day." |
| A4-6c | `story.act4.return.across.reply.look` | (none) | "You look at each of them once, properly: the cup, the coat on the hook, the chair. Then you put the cup away." |
| A4-6c | `story.act4.return.across.reply.wait` | (none) | "You wait one more day. At dusk the bell rings in your paw again, a little louder, as if somebody had leaned further over a well." |
| A4-6c | `story.act4.return.bell.2` | (none) | "You come down the hill path into the square, the bell still ringing in your paw." |
| A4-6c | `story.act4.return.hill.1` | "The hill above town. You are there, the bell in your paw. You sit down together, where you sat once before." | "The hill above town. The two of you, and the bell in your paw. You sit down together, where you sat once before." |
| A4-6c (the voices) | `story.act4.return.voice.1` to `.13`, Raikou's two | said by the narrator | the same words, each said by its speaker (a rising line after the speaker's name since 2026-12-14): Whiscash, Kecleon, Magnemite, Lapras, Hoothoot, Pachirisu, Sableye, Chime, Miltank, Lugia, Raikou, Okidogi, Ogerpon, Jirachi |

Every other line of the Return, §22 and §23 included, is kept as it was.
es and ja do not carry these scenes yet, so no key moved there.

### Behavior (decided)

- **The Act 4 plant is Calyrex's**, not Uxie's in the Chasm as the report
  proposed: Uxie's line at the well says it held its rule back on purpose
  ("a story told to pull never holds"), and §23 keeps that. Calyrex is the
  one who would know: a king who was fading because nobody left him
  carrots, and whose word came back when somebody remembered it. The line
  names no carrot, so a save that skipped Harrowfield hears nothing it did
  not see.
- **The rule's two halves.** What Dialga and Calyrex plant is that a thing
  still remembered is not finished. What Uxie held back is the rest: a whole
  town telling it pulls someone back across, and pays for the crossing.
- **The choice is a tone choice**, as the other vows: three ways to go, no
  way to stay. The kitchen's lamp still goes out on every answer.
- **The kitchen stays all narration**, the answers too. A line spoken or
  thought by the hero there is framed by talk staging on the silhouette,
  which is pinned to the screen, and that moved the camera off the well
  behind the black (seen in a browser). The scene also sets the camera
  back on the well before the kitchen lifts.
- **The hero walks in from the hill's side**, at most 90 px from the well:
  on the live square the hill rises just north-west of the well, so the
  hero comes down from the hill itself; on the shipped square it is far
  off, so the walk starts that far along the way. Both are held to the
  ground by `act4-return-cutscene.spec.ts`.
- **One sitting for a player, two points on a parked save.** Splitting the
  sitting for players would leave them on the square between the mid- and
  post-credits scenes, so only the story browser's slot and the Team Log's
  replay play Three seats alone.
- **A save already past the Return** changes nothing: it is recorded and
  never plays again. Its `return-crossing` is unrecorded, so the Team Log's
  replay shows the three answers ("The answers: …"), and a stage replay
  asks it on the throwaway save.

## §25 The Keeper staging, built (#6494, 2026-12-14)

The palette swap, Ogerpon's Hiding floor, Phase 1's three waves and the
hoard are built; §15 item 20 says what each does.

### Behavior (decided)

- **The voice is a filter, not a portrait.** A bound Loyal Three keeps its
  own face, drawn cold; free is that face's own colors and a slower crawl.
  Only a single speaker's face takes it, never a chorus's. The change to
  free eases in, and the change back to bound is at once: the chain
  re-forms, it does not fade in.
- **The Hiding floor needs the whole party.** A new scene phase (`hiding`)
  would be dropped by an older build's parser, so the floor plays only
  when every member advertises it (presence `hsv: 1`), and every client
  reads the same presence, so the party makes one call. Without it the
  intro says the three peeks, as before. The host judges which peek is
  reached, on its own board; a guest follows the host's step and never
  steps back.
- **Peeks go one at a time.** A walker already standing at a later peek
  does not skip the one before it, so all three lines are said, in order.
- **A wave is local to each client.** Nothing new goes on the wire: each
  client stands the next wave from its own copy of the replicated defeat,
  and the wave ids (`boss-<slot>-wave-<n>`) keep the `boss-` prefix, so a
  wave is still a replicated enemy and a fallen wave's id is never reused.
  Every wave is built on one HP base taken at the start of the fight, so a
  member leaving mid-fight cannot leave two clients with two max HPs.
- **The hoard hangs only what has art** (the door, the paper lanterns, two
  glows). It is each client's own drawing, a pure function of the time, so
  a party sees the same hoard without sending it.

## §26 Tyranitar, the guest ally, built (2026-12-15)

Item 5. Tyranitar walks with the team on the story guest path
(`story-guests.ts`, the path Chime and Jirachi walk in Act 2): he joins on
floor 1, solo only, carries between floors and sits out the rest of a run
once he faints. One guest each on `rock-path`, `side-path` and
`forest-path` while that Path's Loyal Three is due, and one on
`silent-chasm` while `act4.pecharunt` is, all with one id
(`story-guest-tyranitar`) and a join flag per run.

- A4-0a plays "Come with us." to "Yes. Come." after "Always does.", verbatim
  from §3 (`story.act4.two-seats.come.*`): Tyranitar turns up to the bird on
  "…Bird stays.", Starly answers with a "♪", and he turns back down.
- A4-4b stages him a step behind the pair, to every stop and into the gate.
- A4-5b reads `{ guest }` for him: three '…' and "One, two, three." with him
  on his feet beside the team (`story.act4.lost-and-found.three`), two and
  "One, two." without.
- His join lines are new, in A4-0a's two-word voice:
  `story.act4.tyranitar.paths.join.*` (the same five on all three Paths) and
  `story.act4.tyranitar.chasm.join.*`. English only, as the rest of this act.

### Behavior (decided)

- **The Keeper's room.** On the Paths he walks in with the team and stands
  in the Loyal Three's scene as a guest cast member with no lines
  (`keeper-scenes.act4.ts`). In the Chasm he stays above the last floor
  (`keeperRoom: 'stays-above'`): B40F is the pair's own, so Pecharunt's
  per-client scene and the farewell (§16.1) hold nobody another client
  cannot see. His Chasm join says so ("Bottom's yours.").
- **Starly stays on his head** for the whole of A4-0a, rather than flying
  off before the map: the narration already says he does not move, and
  "…Bird stays." needs the bird there.
- **Two levels under the floor**, as an escort, not one as Chime: a
  600-stat Pokémon one level under would walk the Paths for the team.
- **Solo only**, as every story guest: a party run fields no local allies,
  so in a party Chime counts two.

## §27 Act 4's last pieces, built (#6496, 2026-12-14)

Eleven pieces closed #6496, each its own ticket and pull request; §15 item
20 says what each does in the game. Only the lantern wall's build is left
(Open items).

| Piece | Ticket | Where |
|---|---|---|
| Act 4's road on the Gate map | #6702 | `campaign-route.ts`, `alakazam-hand.styles.ts` |
| Key items, from beats | #6704 | `story-key-items.config.ts`, the Team Log's Key items page |
| The held bell rings on an emote | #6705 | `emote-bell.ts` |
| The little dance, one choreography | #6706 | `little-dance.ts` |
| The little dance on the emote wheel | #6708 | `emote-registry.ts` (`anim.little-dance`) |
| The choral oath box | #6709 | `StoryLine.chorus`, `act4-festival-cutscene.ts` |
| The Return's rising voices | #6710 | `rising-voices.ts`, `playReturn` |
| The credits roll | #6711 | `CreditsRollDialogComponent`, `keeper-credits.ts` |
| The lantern wall, designed | #6712 | [doc 92](92-lantern-wall.md) |
| A4-7a in the walkable guild hall | #6734 | `guild-hall-story.ts`, `guild-hall-names-cutscene.ts` |
| A4-6b and the Return's hill on A1-6's set | #6735 | `hill-set.ts` |

### Behavior (decided)

- **The road is Act 4's alone.** `CAMPAIGN_ROUTE` holds four acts, and
  `act4-epilogue` is not on it: it has no dungeons. The road's line is the
  cutscene map's, one shared style, and it differs from the other acts'
  trail in dash and weight as well as color (WCAG 1.4.1). Locked, it is
  the plain locked trail.
- **Key items are read, never stored.** `heldKeyItems` derives them from
  the played beats with no save field, and they never feed
  `GateSnapshot.keys`, because a key that comes and goes is what doc 21
  §3.5 forbids (§21 item 6). Their names and lines are Act 4 story text,
  English only, as the rest of this act; the page's UI strings are in all
  three packs.
- **Only the player's own walker rings.** The Partner's bell rings on the
  hero's emote in town, once as the emote starts, never on its loop.
  Chime's bell rings on nobody: the Partner has no emote of their own in
  town (no walker, never a chat speaker), so it stays a listed item until
  a town map stands the Partner up as a speaker. A peer's ghost never
  rings (no wire field for a cosmetic), and the dungeon's emote stage is
  not given the hook.
- **One dance, any species.** The little dance uses only Walk and Hop,
  which every sprite has, loaded as `LITTLE_DANCE_ANIMATIONS`, never a
  full variant. Under Reduce motion it is the two-step with no lift. A
  body that cannot hold a frame turns left and right instead, and one
  with no Hop skips the hop.
- **The dance is earned the night the Partner learns it.** The emote's
  source is the beat `act4.festival`, read through the `PLAYED_BEATS`
  seam; it is never sold. Peers receive only its id (an older build drops
  it as unknown), and a surface that cannot play a choreography (the
  club, the Wares preview) plays its chain, a Hop.
- **The story scenes keep their hops.** The crossing's memory shade and
  the Return's seated hero still hop twice; the choreography is there for
  them, and moving a scene onto it is a staging change, not new work.
- **A chorus is whoever is on stage.** The oath's box draws the hero, the
  Partner, Whiscash and the bank this save stands, each in their own coat,
  in one row whose faces shrink to fit, wrapping onto even rows only at the
  smallest size; the line types once,
  and the name tag and the screen reader both say "Everyone"
  (`story.box.chorus`, in all three packs). A chorus face never takes the
  bound or free voice.
- **The voices stay until the player moves on.** The Return's rising lines
  never leave on a timer (WCAG 2.2.1, 2.2.2), each is announced politely,
  and each carries its speaker's name, so §24's attribution holds with no
  face. They use the same keys as the boxes did, with no new text.
- **The credits are this save's.** The roll reads this client's own save:
  the finished act cards' moments on their scenes' paintings (Act 4's card
  opens after the Return, so it never rolls), the vows in the player's own
  words (one never answered is left out), and the generated name list
  Settings shows. It pauses by keyboard, pad or touch, and pages under
  Reduce motion. The scene's music cues stay where they were.
- **The guild hall hands back.** The square hands A4-7a to the hall only
  when the hall can load, and plays it over the `guild-hall` painting
  otherwise. The credits keep that painting, so it stays in
  `STORY_BACKDROPS`.
- **The live hill replaces the painting.** `hill-dusk` left
  `STORY_BACKDROPS` and its allowlist (the CDN keeps the file), and the
  painting-px staging for the two scenes went with it. Under Reduce motion
  there are no walks and no fades.
- **The lantern wall is doc 92's.** Its choices (beside the Old Well, one
  lantern per account, one word from a closed list, anonymous to others)
  are that doc's §10, approved by merging it.

## §28 Evensong, the district (#6491, 2026-12-16)

A4-7c's closing line, "Evensong stays on the map as a visitable district
(a Zosma room), the tower playing at every dusk", is built.

- **The map.** `EVENSONG_MAP` (`region-maps.ts`, in `REGION_MAPS`) on the
  painting `feature/region/evensong.png` and `maps/region-evensong.json`
  (`docs/reference/region-paintings/`), walked by `EvensongScene`
  (`Scenes.RegionEvensong`, a lazy region chunk). The lane comes in from the
  square on the left.
- **The room.** Its presence is a `zone` with `zoneId` `region:evensong`,
  which the world contract already listed, so strangers on the map are its
  room's. Its name, "Evensong", is `story.region.evensong.name`, read by the
  party card, the world roster and the loading curtain through
  `story-places.ts`, since Evensong is no `REGIONS` row.
- **The people.** Slurpuff at the bakery door, someone small (a Togekiss
  now, §17 Q1) on the blue step, Whiscash by the river and Chime at the
  tower's door, two lines each (`story.region.evensong.*`), and one of the
  door lamps to read. The Darkrai on the hill road is not staged.
- **The lamps.** Eight: one beside each door of the lane's two rows and the
  tower's two lanterns, painted on the art and lit by the town's
  `LampLightLayer` (`EVENSONG_LAMPS`).
- **The song.** `DistrictDescriptor.duskBgm`, read by `placeTrackAt`:
  "Goodnight" in the lighting clock's dusk phase (19:00 to 21:00 New York
  time), "At the End of the Day" by day, Night Town after dark.
- **The way in.** The last button on the Set Out gate's region strip
  (Free Exploration), after every region: "Evensong", shut with a lock
  until `epilogue.evensong`, then holding only "Visit Evensong" (pad Y).
  Visit closes the gate with a `SetOutVisit` whose `sceneKey` is
  `EvensongScene`, which the square's visit branch already walks into.
  The gate is `STORY_PLACE_GATES` in `story-places.ts`, read through
  `evaluateGate` over the save's snapshot; the reason a shut one gives is
  `story.region.evensong.locked` ("Opens in Act 4's epilogue, The Answered
  Wish."), and an open one's empty list says `set_out.regions.place_empty`.

- **A4-7c, told here** (#6903, 2026-12-16). The square hands the scene to
  the district (R85), as it hands A4-2a to Lastlight, and plays it over
  `partner-town-dusk` only when the district's painting will not load. The
  district grades itself to dusk whatever the hour, and the pair walk in by
  the lane to Slurpuff at the bakery (the little dance there), then on to
  the blue step. The lamps light door by door on the lamps lines, each a
  glow the scene owns over the painted lantern (`mapLamp`, at
  `EVENSONG_LAMPS`' flame points); `LampLightLayer` is not touched, so at a
  real dusk a door it has already lit glows a little brighter for the
  scene. Persian stands in the gap north of the lane by the bakery, a mark
  of the scene's own (the map has no point for Persian). The score's cue
  ("Goodnight") comes before the tower's line, over the score's own
  opening, which is what plays while the scene is told at any hour; the
  tower's `duskBgm` is the map's music outside the scene. Then the camera
  goes to Chime at the tower and Whiscash at the river. The player goes
  back to the square afterwards, though Evensong is visitable.

### Behavior (decided)

- **A story place, not a region.** Evensong has no dungeons and no
  postings, so it has no board, no trailhead and no Spring.
  `RegionMapDef.board` and `.trailhead` are optional for it; every
  `REGIONS` map still keeps both.
- **Entered from the gate, like every region map** (owner 2026-12-16,
  §16.1: "a player who has not reached them sees the gate locked, as with
  any region"). It is a button at the end of the region strip, not a road
  off the square. A player sees it locked before the epilogue, with the
  reason in words. Picking it lists no places, and it is never remembered
  as the device's region, so the next open still lists that region's
  places. It has no node on the gate's Map view.
- **Lamps follow the sky, not the beat.** They light one by one on each
  lamp's own seeded dusk threshold (door by door, the same on every
  client), burn through the night and are out by day; a player with
  Always daytime sees them out. There is no pre-epilogue Evensong, so no
  beat gates them.
- **Dusk is the tower's.** The dusk track is a map's own track like the
  night one: a standing map crossfades into and out of it, and a story
  score or an ambient bed is never interrupted by it. A map with neither
  track does not poll the hour.
- **The night is the town's.** After dusk Evensong plays Night Town, as
  the square and the camps do; the evening theme is the scene's opening
  track, kept for the day.
- **Collision, widened.** The mask's lane was 24px, but the emitter's 8px
  cells cut it to 16px, one feet box, at three houses. The mask's
  rows 168 to 175 are walkable from x 128 to 536 now (the bottoms of the
  bench and barrels), and the spawn point moved from y 196 to 188, off
  the lane's south edge.
- **Names stay species names.** The prompt and the dialog name Chime and
  someone small by species ("Chimecho", "Togekiss"), as every townsfolk
  is; their lines carry who they are.

## Open items

Checked against the code on 2026-12-12; the #6496, #6493 and lantern wall
rows on 2026-12-16. Act 4 is built and released;
§15 item 20 lists what the build approximated, and this is what is still
undone. The Chasm's real-time wait (§16.3, `ACT4_WALK_CLOCK`) is built, and
the owner kept it on 2026-12-19 (doc 68's Open items, #5072).

- #6487 done **The Vow UI and the Team Log's last page** (item 12): Vow 3,
  Pecharunt's outro choice (each player's own, `local`), and "Keep it."
  (A4-5c) are asked on the Vow page (`story-vow-page.ts`, beside the story
  box); the screen is doc 68 §3.4's. The pen sound is a stand-in, the text
  crawl's blip (`vowPen`), until the real one, generated 2026-12-21, is
  uploaded (doc 70's Open items, "The Vow pen's sound").
- #6488 done **A party member before the festival** at Pecharunt (§16.1):
  they meet the wild Pecharunt, and their save keeps nothing of the finale.
- #6490 done **Quests gated on a beat** (item 16): `requires.beat`, and
  Lastlight's own board (a station, `board: 'lastlight'`), where
  `loyal-three-rumor` and `loyal-three-hunt` are posted from A4-2a.
- #6491 done **Evensong as a visitable district and Zosma room** (item 14,
  §28): `EvensongScene` on the walkable painting, its room
  `region:evensong`, the lamps at the doors and "Goodnight" at every dusk.
  A player gets there from the gate's region strip once `epilogue.evensong`
  is stamped (§28, "The way in").
- #6493 done **Sets now told over paintings** (items 13, 14, 20): the
  guild hall's A4-7a (#6734) and the hill set for A4-6b and the Return
  (#6735), the Chasm's dark floors lit by the Stellar Lamp (#6737) and its
  graypatch floors, B25F to B39F (#6736), all built 2026-12-14 (§15 item
  20). Item 14's last piece, A4-7c on the Evensong district, is #6903
  (below).
- #6903 done **A4-7c on the Evensong district** (item 14, §28): the square
  hands A4-7c to `EvensongScene` (R85, `region-story-handoff.ts`), which
  tells it on the town's own map (`evensong-region-cutscene.ts`), records
  the beat and sends the player back to where they stood. The
  `partner-town-dusk` painting is kept for when the district's will not
  load.
- #6494 done **Keeper staging** (items 6, 7, 10): the palette swap to
  "free", Ogerpon's Hiding floor (three peeks, the boss on the third),
  Phase 1 as three waves, and the hoard visibly lifting, all built
  2026-12-14 (§15 item 20).
- #6495 done **Sound, wired** (items 10, 18): since 2026-12-13. The
  ticket closed with nothing generated; the next bullet generated it.
- #6495 done **Sound, generated** (items 10, 18), with doc 70's: since
  2026-12-20 every file is on the CDN and every row says `shipped: true`.
  The loops are rows in `ambience-registry.ts` (Harrowfield, Lastlight,
  the walk, the Return and Evensong through their score rows; Apple Woods,
  the Paths, Uproar Forest and the Chasm through their Keeper scenes), and
  the one-shots are `STORY_SFX` (`story-sound.config.ts`, keys in
  `battle-sfx-keys.ts`): the crossing's kitchen, the lamp catching, the
  mask's clack, the rising rush, THE bell and the "name returned" stinger.
  THE bell is sourced, the single strike of a 15 cm bell from a
  public-domain recording (PDSounds 517, on Wikimedia Commons; `HAND_BELL`
  in `scripts/audio/story-sound-briefs.ts`), and no longer shares the
  `EVT_Assembly_Bell` stand-in, which the town's other bells keep for good
  (`TOWN_BELL_SFX`); the stinger at A4-7a is its own `EVT_Name_Returned`,
  no longer `_UNK_DUN_Twinkle`. The owner generated the rest with
  `pnpm run generate:story-sound` and uploaded all of them; each file has
  its row in `public/asset-attribution/audio.json`.
- #6496 done **Act 4's pieces left** (items 3, 6, 8, 9, 11, 13 and 15):
  the key items and the bell ringing on an emote, the little dance and
  its emote, the choral oath box, the Return's rising voices, the credits
  roll, the road on the Gate map, the walkable guild hall's A4-7a and the
  hill set, all built 2026-12-14, and the lantern wall designed (doc 92);
  §27 lists each with its ticket.
- #6714 #6715 done **The lantern wall's build** (item 8, A4-4a, A4-7e):
  [doc 92](92-lantern-wall.md)'s blocks 12 to 14. Block 12, the contract
  (#6713), is in pmd-contracts; block 13, api-time's table, routes and
  sweep (#6714, `pmd-lantern.entity.ts`), and block 14, the wall in the
  square, its picker and panel and the festival's offer (#6715,
  2026-12-16, `square-lantern-wall.ts`, `lantern-dialog.component.ts`),
  have landed.
- #6497 **The ambient epilogue** (A4-7e, §10): the Loyal Three at
  Lastlight (Okidogi guarding Kirlia's door). The chalk star, Mewtwo's
  revisit line, Pecharunt in the square (by the Old Well, §21 item 18),
  Cubchoo's board notice and the Kecleon bargain are built (2026-12-15,
  §15 item 20 and §20).
- none (a builder's decision, §21 item 10, that the owner may revisit):
  rescue runs of a story descent are not capped.
- none (a builder's decision, §21 item 11): the Totodile garnish is left
  out of Calyrex's table.
