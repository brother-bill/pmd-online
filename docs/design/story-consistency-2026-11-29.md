# Story consistency report, 2026-11-29

<!-- doc-followups-baseline: 4 -->

For the owner, from the playtest of build 2026.11.29+1c3040c (played with the
story browser). Scenes are named by chapter id, scene id and title. Point
numbers are given as **today's / your build's**: since PR #2030 every point
after the tutorial is two lower than in the build you tested, so your "115"
is today's 113.

Sources read: every scene in the story browser's Script tab
(`story-script-catalog.ts`, all 247 scenes, resolved through `en.json`), the
campaign registry (`lib/campaigns/*.campaign.ts`), the story timeline the
browser numbers (`story-timeline.ts`), the square's scene code
(`hub-world.scene.ts`, `act*-square-cutscenes.ts`), and docs 68, 70 and 71.

This report is analysis. The only story changes made with it are the cheap
contradictions in §9, each a word or a line. Scene rewrites belong to the
Act 1 to Act 4 passes running beside this (#5205, #5209 and the Act 3/4
passes). Hero thought lines: #5209's style is not on `main` yet, so every
line proposed below is a plain narration line or a spoken line.

---

## Summary: your questions, answered

**"Is our game mechanics/plot consistent without any plot holes?"**
Mostly, and the big picture holds: a lonely Partner wished at a well, the
hero crossed and paid with their memories, a lonely Pecharunt has been
taking things and making the world forget them, and an unbinding sends
everything home. But there are real holes. The six that matter most:

1. **Alakazam vanishes while everyone remembers him** (below).
2. **Forgetting has two rules that are never told apart.** Places like
   Evensong are forgotten by everyone. Alakazam is not. The story never says
   why (§1.2, rule break B1).
3. **Zangoose ate the buyer's mochi and is not bound** (A3-3b "The stash":
   "Zangoose ate the money." / "It was a really good mochi."). In Act 4
   Kirlia says whoever eats it is chained (A4-2a). Break B4.
4. **Evensong's front door is in two places**: Giratina's Abyss holds it
   (A3-4d) and so does Pecharunt's hoard (A4-5c), and the Abyss one leaves
   "out the proper way" in Giratina's revisit. Break B5.
5. **The reunion has no rule behind it.** "Everybody remembered" calls the
   hero back (A4-6c), but no scene ever says remembering can pull someone
   across, and Uxie's rule says crossing costs your memories again (§8).
6. **Evensong's timeline does not add up**: "someone small" says they
   waited on the step every evening and got old, but Palkia says the town
   went all at once, with everyone home (A4-7c against A3-2a). Break B6.

**"Confused on why Alakazam disappears if other people still remember
him."** It is not explained anywhere, and one line made it worse: Reshiram
told the team he "will likely be forgotten along with it" (A3-7b), and then
nobody forgets him. Places and names that go gray are forgotten by everyone
(Evensong, Nib's name, the old dear's music box), while Alakazam goes gray
in front of five witnesses who all remember him (A3-7e "The map"). The rule
that makes it consistent, in one line:

> **The gray takes a thing out of the world. Forgetting is the buyer's
> work, done through its chains and its mochi. A thing can go gray and still
> be remembered, and a thing that is still remembered is not finished.**

Under that rule Alakazam went gray with the mountain (whose Refrain the
buyer's chain had taken), so he left the world but nobody forgot him. That
is also why he can come back: Dialga's "a thing cannot finish leaving while
it is held" (A3-2a). **Fixed in this PR:** Reshiram now says he will "go
with it, the way the places go" and, asked if he will be forgotten like
Nib's name, says "Gone the same way. Not forgotten, though… You will all
still remember him." (§9). Still to do, by the Act 3 pass: one line in "The
map" or "Two seats" that says the rule out loud (§6, change 1).

**"Did Nib's name get forgotten?"** Yes, by design. In A3-4a "Nib" (today
67 / your 69) a graypatch takes it in the night, and Nib, Sableye and the
town cannot say it. The nameplate turns to "▯▯▯", you pick a nickname, and
the nameplate reads "▯ " plus that nickname until A4-7a "Names, out loud"
(117 / 119), where everyone says "Nib" together and it comes back. The
mechanics worked; six lines did not. The Partner, the hero and the narrator
kept saying "Nib's name" between those scenes (Reshiram, Zekrom, Two
seats, Hold it for me, Pecharunt twice), which nobody could do. **Fixed:**
they now say the nickname (`{{nib}}`, for example "Evensong. Keepsake's
name. Chime.").

**"The well is gone in these later scenes in Act 4, is that normal?"**
No, it was a bug. The square drew the Old Well only *after* the entry's
scene had played, so any scene that played on arriving in the square
showed an empty corner. Act 4's walk to the gate (A4-4b, 111 / 113) pans to
the well, Whiscash touches its rim and the Partner hangs Ho-Oh's bell on
it, all in front of empty cobbles. Two seats (A4-0a) and the Return
(A4-6c) also play with the corner in view. **Fixed:** the well is drawn
before the entry's scene (one line in `hub-world.scene.ts`, §9).

**"Point 115, Darkrai, is this the first time we see Darkrai?"** Your 115 is
A4-5a "The mouth" (today 113), Darkrai at the Silent Chasm's first floor.
It is not the first time. Darkrai's first scene is A3-5b at the Dark Crater
boss (today 81 / your 83), where he tells you about Evensong and you give
him a verdict that "The mouth" reads back. His first mention is two scenes
earlier, from Cresselia at The Nightmare (A3-5a, 77 / 79: "the dark one, in
the crater"). Before that he has no foreshadowing at all, and his tie to
Evensong ("I flew over it every night") comes out of nowhere. If the Dark
Crater point was skipped, "The mouth" reads as a stranger who already knows
you. §2 proposes two plants.

**"Pecharunt is mentioned in the story, but do they ever make an appearance
before the Silent Chasm 40F? Is the story explaining things correctly?"**
No, Pecharunt is never on screen before B40F (A4-5c, 115 / 117). It is set
up as "the buyer" from Act 2 (Sableye in A2-2c, 41 / 43), felt in Act 3
through Chime's "a voice… gave me something sweet" (A3-3d) and the purple
chains on the mochi-bound, and *named* only in Act 4, by Calyrex (A4-1b) and
then Kirlia (A4-2a). Nobody says how Calyrex knows its name. The
explanation is mostly right but has three gaps: Zangoose's mochi (B4), why
the buyer wants the bell in particular (Chime says why, once, mid-fight),
and whether Pecharunt causes the spreading gray or only feeds on it (Rayquaza's
"It's hungrier lately" in A2-3e is never paid off). §2 and §6 propose a
glimpse of it in Act 3: a giggle and a peach-shaped shadow at the end of the
chain.

**"How does the hero reunite with their partner after they split up?"**
Traced in §8. The parting is inside Pecharunt's scene (115 / 117). The
reunion is A4-6c "The Return", which has **no point of its own**: it plays
straight after A4-6b "Three seats" (116 / 118) in the same sitting. It is
told by the narrator: a hundred days later, at the Old Well, the town's
voices tell the story (each voice shows as plain narration, with no name),
"This time, nobody wished. Everybody remembered… calling you back across the
dark", a bell rings from the hill path, and the two sit on the hill. It is
**unclear** (no point in the browser, unnamed voices, the hero's own sprite
standing in the square while the text says they have been gone 100 days,
the Partner never on screen at the well) and **unearned** (no rule says
remembering can call someone back, the hero makes no choice on their side,
and Uxie's rule would charge them their memories a second time). §8
proposes the fix: one rule planted twice and a short scene from the hero's
side.

**"A Pokémon who isn't redeemable should be important to the plot… an even
stronger betrayal."** Nobody in the current story fits: every antagonist is
forgiven or freed (Chime, Team Rascal, the Loyal Three, Pecharunt, Darkrai).
§5 gives three options. The recommendation is **Persian**, the banker: the
setup is already planted (the plot whose road "nobody has walked in years",
"Try not to get forgotten again", interest "on a day that didn't happen",
the Old Well's water rights, a shelf in Team Rascal's stash that is
"Persian's") and the motive is the one this story has not used. Everyone
else binds out of loneliness or love. Persian does it for profit and never
asks to be remembered.

**Round 2 (§5b), after the owner's note that Persian is always the banker.**
Persian stays at the bank for good. He becomes the buyer's banker: one
account for eleven years, fees taken, nothing asked, and the "do not wish"
notice on the Old Well posted because the account paid for it. The holder's
name on his ledger has gone gray, so the heroes have to work out who it is.
That holder is the one who cannot be forgiven, and §5b ranks four
candidates for it. **Kangaskhan** is recommended: she sold Evensong to be
outside it, and then kept quiet for years while the Partner believed they
were the only one who remembered. The others are **Xatu** (the appraiser
nobody looks at), **Chansey** and **Smeargle**. §5b ends with three
questions for the owner.

**The mystery, as the owner asked for it.** §7 lays the clues out as a
chain. In short: Act 1 and Act 2 plant well (the bell, the day count, "you
were called", Chime's tells). Act 3's reveals come mostly from Keepers who
explain rather than from heroes who guess, and Act 4 hands over its two
biggest answers (Pecharunt's name, the hero's past) through characters with
no stated reason to know. The heroes almost never say a theory out loud.
The ten changes in §6 are ranked by how much clarity each buys.

---

## 1. The rules of the world, as the scenes state them

### 1.1 The rules, one line each

| Thing | What the scenes say | Established in |
|---|---|---|
| **The gray (graypatch)** | "A place forgetting its own song. Left alone, it forgets itself away." Color and sound go out of a place. | Lugia, A1-9 `lugia` (first named); first *seen* in the tutorial's memory room, A1-1b `tutorial-memory-room`, and Mt. Thunder 3F, A1-5 `first-graypatch` |
| **The quiet / the Silence** | "Silence like that spreads." Rayquaza: "what the world does to a thing when nobody's holding on to it any more… older than your guild… hungrier lately." | Alakazam, A1-3 `team-alakazam`; Rayquaza, A2-3e `act2-rayquaza` |
| **Who forgets** | "Whatever the buyer buys goes quiet. And everyone who'd miss it forgets they would." | Sableye, A3-3b `act3-stash` |
| **Who still remembers** | The Partner remembers Evensong because they were away when it went ("I'm the only one left who remembers"). Keepers remember what they keep (Dialga, Palkia, Giratina, Darkrai all name Evensong). | Partner, A2-5d `act2-old-well`; A3-2a `act3-hour-before`; A3-5b `act3-darkrai` |
| **Held means not finished** | "A thing cannot finish leaving while it is held. Not by a Keeper. By a child on a beach." Chime: "While somebody outside still remembers the town, the town isn't finished, and it can't have a thing that isn't finished." | Dialga, A3-2a; Chime, A3-3d `act3-chime` |
| **Disappearing ("Silenced")** | Gone from the world "all at once", the way the lost places go: Evensong's people, the old road, Alakazam. | A3-7e `act3-map`, A4-0a `act4-two-seats` (the word "Silenced" is used only here, never defined before) |
| **Where things go** | Palkia folds the rooms of unremembered places; Dialga shelves their hours; Giratina keeps things "finished being remembered" (and minds the ones that arrive "early, teeth marks"); the buyer's hoard at the bottom of the Silent Chasm keeps what it took, on chains. | A3-1c `act3-palkia`, A3-1b `act3-dialga`, A3-4d `act3-giratina`, A4-5b/5c |
| **Crossing between worlds** | It costs "whatever ties you to the old one". Missing is not destroyed: Uxie keeps the memories on shelf four. "If you go home, they go home with you. The ties and the place come back together, or not at all." | Mewtwo, A1-7 `mewtwo`; Rayquaza, A2-3e; Uxie, A2-5a `act2-uxie` |
| **The Keepers** | Each legendary keeps a place's song; alone, a Keeper sings until it forgets to listen; singing together heals a place. | Mewtwo names the word ("Go to the sea. Its Keeper…"), A1-7; Lugia, A1-9 |
| **The Refrains** | "A song a place keeps to recall itself." Take a place's Refrain and it forgets itself (Vast Ice Mountain). | Alakazam, A3-0b `act3-refrain`; Kyurem, A3-7d; Alakazam, A3-7a |
| **The wish** | Every wish is a door. Jirachi opens the small ones; "doors that size, you open yourself". Somebody opened a big one at the Old Well, and something walked through. Arceus: every light in the sky is a well somebody leaned over, and somebody answered. | Jirachi, A2-4 d2 and A2-4c `act2-jirachi-day-7`; the Partner, A2-5b `act2-mesprit` and A2-5d; Arceus, A3-6a |
| **The Soul Dew** | Latias's keepsake of her brother ("HER BROTHER'S. KEEP DRY."). The buyer wanted it because it would be missed. What it *does* is never said. | A2-2c `act2-rascal-heist`; A3-3b; returned A3-3c `act3-soul-dew` |
| **The bell** | Evensong's little bell, given by "someone small" so the Partner would come home on time. Silent since the night of the wish. The buyer wants it because while it is remembered the town is not finished. It rings when the Partner lets go, and rings again to call the hero home. | Shown A1-6 `vignette-bell`; explained A2-5d, A3-3d, A4-7c; rings A4-5d and A4-6c |
| **Ho-Oh's cracked bell** | The burned tower's bell. "Finished" (Chime); hangs on the Old Well; never rings. | A2-1b `act2-ho-oh`, A3-2b, A4-4b, A4-7d |
| **The mochi** | Whoever eats Pecharunt's mochi is chained to it and does what it wants (the purple chain of light). Pecharunt also offers one to take a sad memory away. | Kirlia, A4-2a `act4-lastlight` (stated); felt in A3-3b, A3-3d and the three mochi-bound floors; Pecharunt, A4-5c |
| **The lamps** | "A lamp for every name. While one lamp is lit, nothing lit is lost." The guild's real job is lighting a lamp for every forgotten name. | Ampharos, A1-4 `guild-induction`; paid off A4-7c `act4-evensong` |

### 1.2 Every scene that breaks a rule

**B1. Alakazam is Silenced but remembered** (A3-7b `act3-reshiram` against
A3-7e `act3-map`). Reshiram promised he would be forgotten; at the summit
he goes gray "the way the places were: all at once", yet Tyranitar,
Charizard ("I heard"), the town and the guild's charter ("Team Alakazam (3
members)", A3 §10.1) all remember him. Evensong, Nib's name and the music
box were forgotten by everyone. Nothing says why he is different. **Rule
that fixes it:** the one in the summary (gray removes, the buyer's forgetting
erases memory, and what is remembered is not finished). **Fixed here:**
Reshiram's two lines (§9). **Left to the Act 3 pass:** say it once out
loud, for the Zekrom path too (§6, change 1).

**B2. "Nib" said while nobody can remember it** (A3-7b Reshiram and
Zekrom, A4-0a, A4-1c, A4-5c twice). **Fixed here** (§9).

**B3. Darkrai and the Keepers remember Evensong, but the Partner says
they're the only one.** Consistent only if Keepers stand outside the
forgetting. Dialga half-says so ("Not by a Keeper. By a child"). Proposed
line, for Darkrai at A3-5b, after "now nobody knows it was there": *"Nobody
down there. Keepers don't forget what flies under them. It doesn't count.
It never held anything."* That names the rule and keeps the Partner's line
true ("the only one left" means the only one who could hold it).

**B4. Zangoose ate the mochi and is not bound.** A3-3b: "Paid in mochi. We
ate the money. Well. Zangoose ate the money." / "It was a really good
mochi." Against A4-2a: "Whoever eats its mochi is chained to it." Proposed
fix that keeps the joke: *Sableye: "Paid in mochi. We didn't eat the money.
It smelled like a cellar." / Zangoose: "I wanted to. Sorry. It smelled
really good."* That also turns the line into a clue for A4-2a ("It's always
a mochi").

**B5. Evensong's door is in two places.** Giratina's Abyss holds "a front
door with a blue step" and a height chart, "came early… teeth marks"
(A3-4d), and the Partner promises to come back for it. Pecharunt's hoard
also holds "a front door" (A4-5c), which lifts up "with a blue step" at the
unbinding. Giratina's revisit then says the Abyss door left "the proper
way: everybody remembered it at once". Proposed fix: take the door out of
the hoard's two lists in A4-5c (the intro's "a music box, a mountain's song,
a front door, a name" and the unbinding's "A front door with a blue step"),
for example *"a music box, a mountain's song, a tower's evening song, a
name"*. Then Giratina's revisit is the one place the door's fate is told,
and it is worth a line in the unbinding itself: *"Far off, in a world turned
the wrong way up, a door with a blue step lets go of nothing and falls the
right way."*

**B6. Evensong's timeline.** Palkia: "It went all at once. Everyone was
home." (A3-2a). Someone small, at A4-7c: "I waited on the step. Every
evening. Then I got old and I sat on it instead." If the town was taken at
14 past 6 with everyone in, nobody sat on the step through the years; and
the Partner, small when it happened, has not aged while their friend got
old. Proposed fix, one line for someone small: *"In the dark it was always
fourteen past six. I waited on the step every evening of it. Evenings add
up."* That keeps the image, explains the age (they aged in the held hour)
and needs nothing else changed. The Partner's age is then fine: they were
outside the hour.

**B7. The well "where there was only a gray patch of cobbles"** (A2-5d
`act2-old-well` narration). The square has drawn a gray well in that corner
since A2-0b, and colored it since A2-4c. Proposed fix: *"…in the corner of
the square where the gray well stood, the one nobody looked at, there is a
well."* (Or keep the narration and hide the well until A2-5d: a code
change, and it loses the slow clue of a gray well in the corner, which is
good mystery.)

**B8. The hero comes back without paying.** Uxie: crossing costs the ties;
"if you go home, they go home with you". The hero crosses back at A4-6c and
keeps every memory ("You came back the right way up"). See §8 for the rule
and the scene that fix it.

**B9. The map passes the wrong way** (A4-0a `act4-two-seats`). The hero
picks the map up at A3-7e; in Two seats Tyranitar asks "Map?", the hero
says "We've got it.", and the staging passed it from Tyranitar to the
Partner. **Fixed here** (§9).

**B10. The buyer's reach.** Pecharunt "sits at the bottom of the Silent
Chasm" (Calyrex), yet came to Evensong at 14 past 6, reached into the stash
for Nib's name and chained Kyurem's Refrain. The chains explain the reach,
but nobody says so. One line for Kirlia at A4-2a would do it: *"It never
leaves the bottom. It doesn't have to. Its chains are very long."*

---

## 2. Every named character and legendary

"Appears" is the first scene where they are on screen or speak; "mentioned"
is the first scene that names them, if earlier. "Reaction" is whether the
heroes react to who or what they are. Points are today's / your build's.

### 2.1 The town and the story's people

| Character | First mentioned | First on screen | Reaction | Flag |
|---|---|---|---|---|
| The Partner | — | A1-1 `beach-awakening` (1) | — | |
| Smeargle (parent and child) | — | A1-1b `beach-plea` (2) | Yes | The child sits in a gray circle and has lost its morning; **nobody reacts to the gray** (A1-1b `tutorial-memory-room`). First wrongness, played as routine. |
| Bidoof | — | A1-2 `bidoof` (3 / 5) | Yes (comedy) | |
| Chansey, Kangaskhan, Persian (clerks) | A1-3 | A1-3 / S-1 / S-3 | Light | |
| Team Alakazam (Alakazam, Charizard, Tyranitar) | — | A1-3 `team-alakazam` (4 / 6) | **Shrugged off**: "(They're getting up there in age, huh. No idea what that was about.)" | The owner's "nonchalant" note: the most famous team in the region warns them, and the Partner dismisses it. |
| Ampharos, Sentret | A1-3 | A1-4 `guild-induction` (5 / 7) | Yes | |
| Whiscash, Manaphy | S-4 / A1-4 | S-4 `square-pond` (12 / 14); Manaphy A2-0a | Yes | |
| Munchlax | A1-4 tour | S-5 `square-yard` (13 / 15) | Yes | |
| Pelipper | — | S-6 `square-post` (8 / 10) | Yes | |
| Kecleon brothers | A1-4 tour | A2-4 d2 (26 / 28; story lines), on the map from the start | Yes | See §3: the text said two shops, the map has one shared stall (fixed in #2062). |
| **Chime** (the party post's Chimecho) | A2-4 d3 narration | On the map from the start as "Chimecho"; speaks A2-4 d3 `act2-jirachi-day-3` (27 / 29) | Partner: "I didn't know Chime could ring." | **Never introduced by name.** Its first lines showed the nameplate "Chimecho" while the Partner called it Chime. **Fixed here:** the nameplate says Chime (§9). |
| Lanturn, Corsola, Wingull twins | — | A2-1a `act2-saltlight` (32 / 34) | Yes | |
| Latias, Spinda | A1-4 (Spinda) | A2-2a `act2-cafe-visitor` (33 / 35) | Yes | |
| Latios | A2-2a | A2-2d `act2-latios` (43 / 45) | Yes | |
| Team Rascal (Sableye, Zangoose, Nib) | — | A2-2c `act2-rascal-heist` (41 / 43) | Yes | **A Sableye has stood in the Guild Grounds since Act 1** (the old swap-stall keeper, `north:Swap_Owner`). The heroes meet "Team Rascal's" Sableye as a stranger. Gate that NPC behind A3-4a, or make it another species. |
| Swablu | A2-3e | A2-3e `act2-rayquaza` (47 / 49) | Yes | Its "almost at the top for a whole year" is the first time we hear of it. |
| Wobbuffet, Marowak, Sudowoodo, Pachirisu | various | A2-4b festival (28 / 30) | Light | |
| Lapras, Hoothoot, Slowpoke, Bronzor | — | A3-1a `act3-halfturn` (57 / 59) | **One line**: "Everything here is a little bit late and a little bit early." | A ferry that arrives before it leaves gets a shrug. |
| Bronzong, Noctowl | — | A3-2b `act3-long-walk` (63 / 65) | Noctowl's clue is not reacted to (fine: it is a clue). | |
| Magnemite | — | A3-3a `act3-empty-post` (64 / 66) | Comedy | |
| Starly, Cubchoo, Deino | — | A3-7a / A4-0a | Light | |
| Miltank, Skwovet, Applin | — | A4-1a `act4-harrowfield` (100 / 102) | Yes | |
| Lampent, Kirlia, Spiritomb | — | A4-2a `act4-lastlight` (103 / 105) | Yes | **Kirlia knows Pecharunt and its mochi with no reason given.** |
| Slurpuff, "someone small" | "someone small's" bell, A1-6 | A4-7c `act4-evensong` (120 / 122) | Yes | Set up from Act 1: good. |
| D (the escort job) | — | Notes only, A1-8a/8b, payoff A4 board | Yes | Paid off only on the board, easy to miss. |
| **Pecharunt ("the buyer")** | "the buyer", A2-2c (41 / 43); named by Calyrex A4-1b (101 / 103) | A4-5c B40F (115 / 117) | Yes | **Mentioned for two acts, never seen.** Plant it (§6, change 3). Calyrex knows its name with no source (§6, change 5). |

### 2.2 Keepers and legendaries in the story

Keepers met as the first story visit to their dungeon. Each one's first
mention is in the scene before it unless noted.

| Keeper | First mentioned | First on screen | Reaction | Flag |
|---|---|---|---|---|
| Articuno, Zapdos, Moltres | Articuno, A1 Frosty Forest | 9 / 11, 11 / 13, 14 / 16 | Yes | |
| Mewtwo | — | A1-7 (18 / 20) | "Did it just give us homework?" | Its payoff ("come back when you know who called you") is the planned, **unbuilt** A2-5e epilogue. |
| Mew | Mewtwo, A1-7 | Buried Relic (19 / 21) | Yes | |
| Raikou, Entei, Suicune | Mew, A1 | 20–22 / 22–24 | Yes | |
| Lugia | Mew ("something big is singing") | A1-9 (23 / 25) | Yes | |
| Jirachi | — | A2-0c (25 / 27) | **Light** ("I… had cake earlier?") | A star landing in the square gets a joke. |
| Ho-Oh | the beasts' "wings of every color", A1 | A2-1b (34 / 36) | Yes | |
| Celebi | — | A2-1c (36 / 38, optional) | Yes | |
| Kyogre, Groudon | A2-3a | 44–45 / 46–47 | Yes | |
| Rayquaza | — | A2-3d `act2-clash` (46 / 48) | **Light**: "Did the sky just tell them off?" | A god descends; a joke. |
| Uxie, Mesprit, Azelf | Rayquaza, A2-3e | 50–52 / 52–54 | Yes | |
| Dialga, Palkia | A3-0b (indirectly); Palkia by the Corsola notice | 59, 61 / 61, 63 | Yes | |
| Phione, Shaymin, Regigigas | — | optional | Light | |
| Giratina | — | A3-4d (73 / 75) | Yes | |
| Cresselia | — | A3-5a (77 / 79) | Light | |
| **Darkrai** | Cresselia, A3-5a (77 / 79) | A3-5b (81 / 83); again A4-5a "The mouth" (113 / 115) | Yes | **No foreshadowing before Cresselia.** His Evensong connection arrives in his own first scene. See §6, change 4. |
| Arceus | — | A3-6a (83 / 85) | **Light**: the hero asks "Did you call me?"; nobody reacts to meeting the god of the setting. | |
| Reshiram or Zekrom | Alakazam, A3-7a | 91 / 93 (whichever door) | Yes | |
| Kyurem | Alakazam, A3-7a | A3-7d (95 / 97) | Yes | |
| Calyrex, Glastrier, Spectrier | Harrowfield / the map, A4-1a | A4-1b (101 / 103) | Yes | |
| Enamorus, Terapagos | — | optional | Light | |
| Okidogi, Munkidori, Fezandipiti | Kirlia, A4-2a | 105–107 / 107–109 | Yes | |
| Ogerpon | Kirlia, A4-2 masks | A4-3a (109 / 111) | Yes | |

**Anyone on screen when they should not be:** an Alakazam sits at the Play
Yard's chess table every day from S-5 on (`guild-grounds-stations.ts`,
`yard-chess` sitter), including the whole stretch from A3-7e (he is
Silenced) to A4-6b (he comes back), and while Team Alakazam is supposedly
"two regions away" in Act 2. Not a one-line fix (sitters have no story gate
today); §6, change 8.

---

## 3. Props and places that come and go

| Prop or place | What happens | Bug or intended | Cause | Status |
|---|---|---|---|---|
| **The Old Well** (square, bottom-right corner) | Missing in every scene that plays on arriving in the square. Act 4's walk to the gate (A4-4b) pans to it, Whiscash touches its rim and the cracked bell is hung on it, over empty cobbles. | **Bug** | `refreshOldWell()` ran only after `maybePlayStoryCutscenes()`. Only A2-5d and A4-7d drew it first. | **Fixed:** drawn before the entry's scene, and read again after it. |
| The well's look | Hidden until A2-0b (Team Alakazam's map lists it), gray until A2-4c (Jirachi's bed), colored after. | Intended | `square-old-well.ts` | A2-5d's narration still says "only a gray patch of cobbles" (B7). |
| **Nib's nameplate** | "Nib" until A3-4a; "▯▯▯" in the scene where the name goes; "▯ " plus the nickname until A4-7a; "Nib" again after. | Intended, works | `nib-name.ts`, `nibNameplate` | Six lines said "Nib" out loud in the gap: **fixed** (§9). The Team Log lists A3-4a's scene under the title "Nib" (`story.ledger.scene.act3-nib`), the one place the forgotten name still shows; minor, left. |
| **The Kecleon stall** | The story is written for two shops apart, across the square ("my brother's shop", "between the two shops, where the queue usually forms", "for four seconds, the two Kecleon shops stand side by side… Why are you next to me?", "he points across the square"). The square (v5) has one stall the brothers share, 24 px apart. | **Text against map** | The square was redrawn (H4, square v5) after doc 68 wrote the brothers. | **Fixed in #2062** (the text, as recommended; owner playtest the same day). The stall is one stall split down the middle, and A3-0a's skip stands each brother behind the OTHER's counter, staged as a visible swap: *"Then the tiles slide, a tail's width. When they settle, each Kecleon brother is behind the other's counter, and neither of them moved."* "My brother's shop" became "my brother's half of the stall", the dinner's table stands "in front of the brothers' stall", and he points "one counter over". |
| Ho-Oh's cracked bell on the well | Hangs from A4-4b on, if the team took it. | Intended | | Works once the well is there. |
| Jirachi on the crossroads stone | Asleep there during the Week; gone after day 7. | Intended | | |
| Tyranitar on the stone | Only inside A4-0a; not on the stone after it. | Intended (trimmed, doc 71 §3) | | The narration ("does not move… as far as the town can tell, at all") implies he stays. Cheap to cut. |
| The party post | Chime until A3-3a, Zangoose until A4-7b, Chime after. | Intended | `party-post-keeper.ts` | |
| Alakazam at the yard's chess table | Always there. | **Bug** | Sitters are not story-gated. | §6, change 8. |
| Sableye in the Guild Grounds | Always there, as the old swap-stall owner. | **Continuity** | Townsfolk row is not story-gated. | Gate or re-species it. |
| Evensong's front door | In Giratina's Abyss and in the hoard. | Contradiction | B5 | Proposed fix in B5. |
| The map | Picked up by the hero at A3-7e; "passed from Tyranitar" at A4-0a. | **Bug** | Staging | **Fixed.** |

---

## 4. Setups never paid off, and payoffs never set up

### Act 1

Never paid off:
- **Persian: "Try not to get forgotten again."** (S-3 `square-plot`). "Again"
  is never explained. It is the best unused clue in the game (§5, option A).
- **Zapdos: "If you find whatever is swallowing the echoes, shout at it for
  me."** (A1 Mt. Thunder). Nobody shouts at Pecharunt.
- **Mewtwo: "When you know who called you, come back."** (A1-7). The scene
  that pays it, A2-5e "Mewtwo pays off", is planned and not built.
- **The tutorial child's lost morning** (A1-1b). The first gray in the game
  is never named as gray, and nobody connects it to Lugia's word.
- **Kangaskhan's ledger: "It was never lost. It was waiting to be asked
  for."** (S-1) and Ampharos's "We've been keeping fewer of them than we
  ought". A town whose Charter is shrinking is never followed up.

Never set up: nothing major. Act 1 is the best-planted act.

### Act 2

Never paid off:
- **Rayquaza: "It's hungrier lately. Didn't used to be."** (A2-3e). Nobody
  ever says why (Pecharunt? the buyer's chains?).
- **Ampharos's festival lantern: "One name. It's taken me a year to write
  it."** (A2-4b). We never learn the name (Lanturn's is the obvious one; the
  Saltlight epilogue could say it).
- **Kangaskhan's lantern: "It was a good street. Third house on the left."**
  (A2-4b). The Partner's lane is "the lane behind the bakery. Third house."
  (A3-2a). Either Kangaskhan remembers Evensong too (which breaks "the only
  one left") or the echo is an accident. Decide which; if it is a clue, pay
  it at A4-7c.
- **The Soul Dew's purpose.** What it is for is never said.
- **Chime's "The pilgrims' slips all say Sky Tower, and none of them say they
  came back down."** (A2 Sky Tower). Dropped.
- **Nib: "It isn't going where you think."** (A2-2c chase). Paid at A3-3b,
  good; but the heroes never ask about it in between (the "Let them run"
  reply is the only place it is repeated).

Never set up:
- **Celebi and the festival** are set up only on Celebi's optional path.

### Act 3

Never paid off:
- **The purple chains** (Corsola, Wingull, Pachirisu, A3 §8.1) are never
  questioned by the heroes. Kirlia explains them in Act 4.
- **Dialga: "Find where it keeps them. Then come back for your hour."**
  (A3-2a). Paid only in a line from someone small ("A big Keeper with a
  clock came by this morning"), off screen.
- **Giratina's door.** Paid only in Giratina's revisit, which a player may
  never see.

Never set up:
- **Darkrai and Evensong** (A3-5b): Darkrai's nightly flights over the town.
- **Chime's past as Evensong's evening song** is set up well by the Partner's
  "tower full of Chimecho" (A2-5d). Good.

### Act 4

Never set up:
- **Calyrex knows Pecharunt's name and Uxie's rule** (A4-1b). No source.
- **Kirlia knows the Loyal Three's master and the mochi** (A4-2a). No source.
- **The Return's mechanism**, "everybody remembered" (A4-6c): §8.
- **Pecharunt's loneliness** is set up only inside Act 4 (Okidogi's "Now
  you'll never leave me", A4-2b). Its off-story scene ("Everybody leaves")
  sets it up better but is optional.

Never paid off:
- **Does the quiet stop?** After the unbinding nobody says whether places
  still go gray. The ending frees what Pecharunt took, but the gray existed
  before it (Rayquaza: "older than your guild"). One line at A4-7c would do:
  Ampharos, lighting lamps: *"Places will still go quiet. That is what the
  lamps are for. They just won't be taken any more."*

---

## 5. The irredeemable villain: three options (not implemented)

Every antagonist now is forgiven or freed: Chime (bound, sorry, given back
its post), Team Rascal (thieves with a reason), the Loyal Three (chained),
Pecharunt (lonely; opens its hands), Darkrai (ugly method, good aim). The
owner wants one betrayal that cannot be salvaged. It has to be someone the
player trusted, whose motive is *not* loneliness, so the thesis (letting go)
cannot reach them.

### Option A: Persian, the banker (recommended)

- **What they do.** Persian has been the buyer's broker for years. The bank
  holds the deeds of places "nobody has walked in years" because Persian
  sold the buyer the list of what each household would miss, and bought the
  deeds once the places were forgotten. Persian paid Team Rascal's first job
  in mochi on the buyer's behalf, never eats one, and is never bound: it is
  greed, freely chosen. "Interest is only the world remembering it lent you
  something" becomes literal: forgetting is profitable.
- **Where it lands.**
  - *Act 2 (already planted):* the plot deed and "Try not to get forgotten
    again" (S-3); the "climate surcharge" (A2-3a); "the Old Well's water
    rights. Filed under W." (A2-5e). Add one: Persian is the only clerk not
    at the first festival's pond edge (cut from A2-4b's lantern row).
  - *Act 3:* in the stash, Sableye's existing line "Not on that. That's
    Persian's." (A3-3b) becomes the reveal's seed: a ledger in Persian's
    hand, the buyer's shopping list. Team Rascal hand it over in A3-4b.
  - *Act 4:* at the walk to the gate (A4-4b), Persian's existing "I've
    opened you an account. Interest accrues while you're away. …Come back
    for it." reads sinister on replay. The confrontation is after the
    unbinding: with Pecharunt gone, the deeds are worthless, and Persian is
    caught trying to sell the town's Charter to the next lonely thing. A
    fight (a non-legendary boss, as Chime was) and an exile. Persian does
    not apologize, and the Partner, who forgave Chime, does not forgive.
    "Yes. I thought of that myself." is the last line, and nobody laughs.
- **Why it works.** It is the mirror the thesis is missing: everyone else
  holds on out of love; Persian holds on to other people's losses for gain.
  It also gives the townsfolk something to react to together.
- **Cost.** 3 scenes (the ledger in the stash, the reveal at the bank, the
  exile), 1 boss (Persian, with an existing sprite), 6 to 8 changed lines in
  existing scenes. A new bank keeper is needed so the bank keeps working
  (Meowth, or Kangaskhan taking it over; a station swap, one sprite from the
  CDN). No new painting.

### Option B: Darkrai

- **What they do.** Darkrai let Evensong fall. He saw the chain come over
  the hills at dusk and did not give the town a nightmare to warn it,
  because a town that goes quiet proves his method: "If they'd feared it,
  they'd still be saying its name." In Act 4 he tries to keep the Chasm's
  mouth shut, because a feared Chasm is a remembered one.
- **Where it lands.** A3-5b already has the seed ("I flew over it every night
  and never gave it one bad dream"). The betrayal plays at A4-5a "The
  mouth": instead of parting the dark, he closes it on the team, and the
  descent starts with a fight. At A4-7c the "dark shape" on the hill road
  above Evensong stays out; Someone small: "Not him."
- **Cost.** The lowest: no new art or boss (both exist), 2 rewritten scenes
  (A3-5b's last lines, A4-5a), 2 new lines in A4-7c. It removes Darkrai's
  current turn ("You were right… It's lamps now").
- **Weakness.** Darkrai is met for two scenes before the betrayal, so it
  lands as a reveal rather than a betrayal of trust.

### Option C: Celebi

- **What they do.** Celebi has seen every ending. It saw a future where
  Evensong falls and the hero comes, liked the ending ("Your lantern is
  full"), and made sure it happened: it was Celebi who told Chime that the
  buyer would listen.
- **Where it lands.** Act 2's optional Celebi scene becomes required
  (A2-1c), and its lines read differently on replay ("Don't look behind
  me… I'm avoiding EVERYTHING"). Act 3: Celebi at the edge of the Hour
  Before (A3-2a), watching the door close. Act 4: the second festival's "I'm
  always right. It's very lonely" becomes the confession, and the Partner
  refuses to wave.
- **Cost.** 1 scene made required (dungeon gate change), 2 new short scenes,
  no new art.
- **Weakness.** It makes the happy ending engineered, which fights the
  "answered, not chosen" thesis Arceus states (A3-6a).

**Recommendation: A, Persian.** The most setup already shipped, a motive
the story has not used, and a betrayal of someone the player has dealt with
since the first hour. Owner's call on the bank keeper.

---

## 5b. Round 2: someone else in the hub, with Persian still the banker (analysis only)

The owner, on §5: *"persian the banker being the unforgivable villain makes
sense, but they are always the banker, we can't just replace them. maybe
persian worked with someone else who was ultimately unforgivable. the other
person could be someone else that has been hanging around in the hub world
somewhere. we should think on this some more before proceeding."*

The constraint this section works to: **Persian keeps the bank for good.**
He can be complicit, compromised, used, or a broker who knew, is found out,
and stays. The one who cannot be forgiven is **someone else who has stood in
the hub all along.** Nothing here is built. Every line marked *new* is a
proposal, and every changed line is shown old beside new. The Act 3 and
Act 4 passes (#2018, #2021) stay as merged: Chime is still the bound one who
told the hour, Pecharunt is still lonely and lets go, and Team Rascal still
steal first. This section adds a person on the town's side of the buyer's
business, and it changes the meaning of no merged line.

Persian's pronoun: the owner writes "him", and so does this section. The
game is split. The A3 charter epilogue's stage direction says "turn to her"
(`act3-north-cutscenes.ts`), while the code comments say "his". Settle it
when this is built.

### 5b.1 Everyone who stands in the hub

Built from the station tables (`square-stations.ts`,
`guild-grounds-stations.ts`, `landing-stations.ts`, `guild-hall-stations.ts`),
the townsfolk rows (`square-pois.ts`, `townsfolk.config.ts` over the maps'
NPC layers), the chatter table (`hub-chatter.ts`) and the story script.
"Talked to" is how often a player meets them. "Tells" are lines that read
differently once you know what someone did, quoted with their scene or key.
"If gone" is what an exile breaks.

One fact governs the last column. **A station's function belongs to its
station key, not its keeper** (`openStation()` in each district scene). Five
stations already work with no keeper at all. So removing a keeper never
breaks a service. What breaks is the lines spoken in their portrait, the
beats that trigger at their counter, and the scenes that stage at
`npcAt('<station>')`. Those scenes all skip a missing keeper without crashing.
A keeper can be replaced in the story the way the party post already is
(`party-post-keeper.ts`: Chime, then Zangoose, then Chime again).

**Station keepers**

| Who | Where | Talked to | Tells on replay | If gone |
|---|---|---|---|---|
| **Persian** (bank) | Square, NE counter (653,259) | Around most runs | S-3 `square-plot`: "a road nobody has walked in years… I hold the deed", "Try not to get forgotten again." A2-4b `act2-jirachi-day-4`: "Everything the town forgot, itemized and alphabetical." A2-5e `act2-epilogue-kecleon-dinner`: "And the Old Well's water rights. Filed under W." A3-0a `act3-square-skips`: "Interest accrued on a day that didn't happen. I'm keeping it." Charter `story.square.oldwell.notice`: "Water rights are filed with the bank, under W. **Please do not wish into it.** (Signed, Persian.)" Chatter `persian-solvent`: "They will say the lamps are lit. Somebody paid for the lamps." A3-epilogue `act3-epilogue-charter`: "I didn't take the fee. Don't tell anyone." | Constraint: never goes. |
| **Kangaskhan** (storage) | Square (324,484) | Every storage visit | S-1 `square-charter`: "Third shelf. It was never lost. It was waiting to be asked for." A2-4b: "Mm. It was a good street. Third house on the left." (Evensong, A3-2a `act3-hour-before`: "That's the lane behind the bakery. Third house. The blue step.") Chatter: "I keep things safe until they're remembered." (`kangaskhan-shelf.1`); Ampharos: "It was hidden, Kangaskhan." / "It was safe, and it was findable. Those are different shelves." (`charter-third-shelf.3-4`); "{{partner}} came by yesterday and asked me what a safe was." / "I said it's a promise with a door on it." (`kangaskhan-partner`). A4-4b `act4-walk`: "Third shelf. It'll be here." Shroomish: "Kangaskhan lets me wait it out by her storage. She's kind like that." | Storage works. About 28 strings name her. The charter scene walks to her counter. She is the second fallback witness in A1-3. |
| **Chansey** (Team Register) | Square, east road (773,260) | Team changes, often | A1-3: first to shout "THE Team Alakazam! Gold rank!" A2-4b: "Form 9-L, dear. One lantern per resident. **I've kept a carbon copy** for the pond." Chatter: "They are not an expense, dear. They're a list." (`persian-chansey-filing.4`); "I have the copy right here. I would simply like a second one." (`chansey-4b`); to Zangoose at the empty post: "Lists are filed, dear. Bring it to me at the end of the week." (`act3-zangoose-post-slips.2`); after Alakazam goes: "I'm not filing it, dear. It's not final." (`act3-chansey-form-1d`). A4-4b: "Form 0, dear. There isn't a Form 0." | Register works. The dojo lobby's refusals are in her voice (about 10 strings). She is the first witness in A1-3. |
| **Xatu** (appraisal) | Square (653,476): the bank's column, 217 px south | After runs with deposit boxes | No story lines at all. Its dialog: "Xatu does not look at you. 'Bring me what is locked. **I keep nothing.**'" (`story.square.appraisal.lede`). Smeargle: "I'm painting Xatu's house from memory. Even from memory, it stares back at me." (`smeargle-xatu`) | Appraisal works. About 5 strings name it, including the log line "Xatu at the guild can open it". A Voltorb appraiser already stands in the Guild Grounds. |
| **Kecleon**, green and purple (shop, TM shop) | Square, one shared stall | Every shopping trip | A2-4b: "Mine says 'the old sign.' Both our names were on it." Their feud ends at the A2-5e dinner. No tells. | The shops work, but the brothers' arc lives here. Keep them. |
| **Kecleon**, stones | Guild Grounds | Station use | None | Nothing |
| **Chime** / **Zangoose** (party post) | Square (388,264) | Multiplayer | Chime is the merged Act 3 betrayer ("Nobody tell Persian", A2-4 d3; "Persian keeps a ledger for the coins and a ledger for the ledger", `chimecho-unlisted.1`). | Already swapped by story. Chime's arc is done. Not a candidate. |
| **Ampharos** (guild desk; guild hall) | Square SE desk; the hall | Story beats; occasional | S-1: "I've been meaning to ask after it for… eleven years." "We've been keeping fewer of them than we ought." A2-4b: "One name. It's taken me a year to write it." Chatter: "Persian is quick… Ask him what the lamps are for." | Three beats trigger at his desk. He is the guild. Keep him; he works as a **wrong suspect**. |
| **Sentret** (square townsfolk; guild clerk) | Square, west road watch; the hall in A1-4 | Occasional | A1-4: "incident form W-4, in case anything un-happens to you" (the Partner remembers it at `wrongness-cancelled`). "I keep watch on the west road. Nothing gets past me!" A4-4b: "…Except you lot, today." | Nothing |
| **Pelipper** (Trade Post) | Landing (324,220) | Every trade visit | "Regulation 7-C." A4-4b: "All parcels returned to sender. All of them." Chatter (cannot play today): "It is a number, Guildmaster. I stamp it on the first of every month." / "…It is still forty names." | The post-intro beat. About 32 market strings. |
| **Whiscash** (pond) | Landing pier | Every fishing session | None (his M and Mantine are a grief thread). | Fishing beat and strings. Keep him. |
| **Manaphy** (spring) | Landing | Evolution | None | Nothing |
| **Smeargle** (Look Studio) | Guild Grounds stall row | Station use | A1-1b `beach-plea` (a Smeargle is the parent): "My child went into Tiny Woods!… They only meant to gather a few flowers." A1-1b `tutorial-memory-room`, the child: "But I don't remember starting. Was it morning when I came here?" A2-4b: "I painted mine instead of writing on it. **Dusk, mostly.**" Chatter: "At dusk the whole stall row turns gold. That's the hour I live for." A4-4b: "(holding up a smudge) This is you two." Nothing in the code says the studio keeper and the beach parent are the same Smeargle. | Look Studio is a greeting before Edit look; it works keeperless. |
| **Wobbuffet** (quiz) | Guild Grounds | Rare | A2-4b: "If I forgot it, how am I meant to know what to write?" A4-4b: "Will you come back? …That one isn't rhetorical either." | Nothing |
| **Marowak** (dojo), **Hitmonchan** (Colosseum) | Guild Grounds | Dojo use | "Write, bow. Float, bow. Let it go." | Marowak voices the dojo's open, closed and SOS lines. |
| **Munchlax** (Play Yard) | Guild Grounds | Yard use | None | The yard's opening scene |
| **Spinda** (café) | Guild Grounds | Café use | A2-2c: Chime "told Spinda to keep it on the counter". Already a wrong-suspect seed. | About 35 strings. Keep. |
| Electivire (relearner), Meowth (casino), Loudred (hand game), Bellossom (stadium) | Guild Grounds | Station use | None | Nothing |
| Yard sitters: Alakazam (chess), Bidoof (gummi), Chatot (memory) | Guild Grounds tables | Occasional | Alakazam's sitter contradicts A3-7e (§2, §6 change 8). | Nothing |
| Daily visitor (24 species) | Square (505,268) | Daily | None | Nothing |

**Story regulars in town** (not keepers): Team Alakazam (A1-3, A2-0b, A3-0b,
A3-7c, A4-0a, A4-6b); Team Rascal (A2-2c, then in town from A3-4a); Jirachi
on the stone (the Act 2 week); Latias and Latios (the café); **Magnemite**,
spawned only into scenes (A3-3a "Suspect ratio: one", A3-3b, A3-4c, A4-4b,
and the Return), the town's self-appointed watch who "has a file" on Team
Rascal; **Starly**, who counts the square ("Seventeen hurrying, two strolling,
one sitting", A4-0a) and perches on Tyranitar; Pachirisu ("mochi'd"); the
Wingull twins (board notices); Bidoof and "the Fund".

**Townsfolk with lines, none with a tell:** the Psyduck cultivator and three
students, Snubbull ("Is your name Anthony?"), Lotad, Buizel ("Chansey says a
good team checks in at the Register"), Shroomish, Jigglypuff (emotes), the
tree sleeper; the Guild Grounds' 22 rows (Donphan, Nidoqueen and Nidoking,
Purugly, Aipom, Mightyena, Marill, Mothim, Arcanine, Prinplup, Swalot, the
picnic family, the stall-row owners, and the Sableye who "used to run a swap
stall": §3 already flags him); and the Landing's Luxio, Meowth, Wingull,
Steelix and Scizor. **Sudowoodo has left town** (he keeps the wares stall at
the player's camp now): "Trees don't forget things. …I'm a tree." (A2-4b)
would be the perfect tell, but he no longer stands in the hub.

### 5b.2 The Persian thread every candidate shares

What the scenes already say Persian is: the man who holds deeds to places
nobody remembers, keeps "everything the town forgot, itemized and
alphabetical", owns the Old Well's water and posted *"Please do not wish
into it"*, charges interest on days that didn't happen, and then, quietly,
waives fees and pays for the guild's lamps. That is a man who profits from
the forgetting and pays for it in secret. He does not cause it.

So in every option below, **Persian is the buyer's banker**. For eleven
years one account has been paid in at closing, never late. Persian took the
fees, asked nothing ("A bank that asks is a bank with no customers"), bought
the Old Well's water rights and posted the notice because the account paid
him to, and paid for the lamps out of the fees. The **account holder** is the
unforgivable one. The hook that makes this a mystery and not a confession:
**the holder's name on Persian's ledger has gone gray.** The buyer took that
one line as its fee, the way it took Nib's name. Persian has looked at it
every morning for eleven years and cannot read it. When Pecharunt opens its
hands, everything it took comes home, and that line comes home with it.

"Eleven years" is already in the script three times: Alakazam's map of the
quiet (A2-0b, A3-0b, A3-7e), Ampharos's ledger left on the shelf (S-1), and
Charizard (A3-7c). The bank's account makes it one date.

**Shared beats** (scene ids; a new scene gets a new id):

| # | Where | What |
|---|---|---|
| P1 | A3-3b `act3-stash` (existing) | After Sableye's "Not on that. That's Persian's.", *new*, Sableye: "Bank's seal on it. The buyer pays in mochi, but somebody pays the BUYER in coin. Coin comes from somewhere." This points the heroes at Persian. |
| P2 | *new* A4-0b `act4-bank-ledger`, the square, the entry after Two seats | The heroes accuse Persian. He admits the account, the water rights, the notice and the fees, and opens the ledger at the gray line. *New*, Persian: "I have looked at that line every morning for eleven years. I cannot read it. I have never once told anyone. …No. I did not think of that myself." One clue line per candidate goes here (below). Choice `persian-verdict`: *You knew.* / *You didn't ask.* / *(Say nothing.)* |
| P3 | A4-4b `act4-walk` (existing) | Before the gate, *new* choice `account-guess`, the Partner: "Whoever's name that is, they're in this crowd. Who do you think?" Each candidate who is standing on the road is offered, plus "We don't know yet." The game remembers the answer. |
| P4 | A4-5c `act4-pecharunt` (existing) | After "You brought me the BELL. Mine.", one *new* Pecharunt line naming the holder the way a child would (below). This is the last clue before the reveal. |
| P5 | *new* A4-6d `act4-the-account`, the square, the entry after the Return and before A4-7a `act4-names` | Persian, first: "The morning the bell rang, the ink came back. I took the notice off the well that same morning. I have waited a hundred days to tell you two, because you started this." Then the confrontation (per candidate). The scene reads back `account-guess`. |

That gives the Return (§8) a cause it lacks today. The town could gather at
the well and remember because Persian took his notice down the morning the
ink came back. It is the one good thing he does.

**What it costs Persian, after P5** (all variants keyed on the new beat; the
old lines stay as they are until it plays):

| Where | Old (stays until P5) | New (from P5) |
|---|---|---|
| `story.square.oldwell.notice` | "NOTICE: The Old Well past the crossroads stone has been entered in the Charter. Water rights are filed with the bank, under W. Please do not wish into it. (Signed, Persian.)" | "NOTICE: The Old Well's water rights are returned to the town. Wish as you like. (Signed, Persian, who should have done this sooner.)" |
| A4-7c `story.act4.evensong.persian.1` | "(paying for the lamps) Put it on the guild's account. …Yes. I thought of that myself." | "(paying for the lamps) Put it on the other account. Eleven years of fees. …No. I didn't think of that myself. I should have." |
| `story.chatter.ampharos-slow.2` | "Persian is quick. Persian is very quick. Ask him what the lamps are for." | "Persian was quick for eleven years. Now he is slow and right. It suits him badly." |
| *new* chatter, bank and shop | | Kecleon: "Eighty. Withdrawn. …All eighty." / Persian: "Deposits are down by half. I would have withdrawn too." |

His tagline, "…Yes. I thought of that myself.", retires: it is said once
more, broken, at A4-7c. The bank stays open because the town needs a bank,
not because it trusts him. Whether the Partner ever forgives Persian is
question 1 below.

### 5b.3 Four candidates, ranked

#### 1. Kangaskhan, the storage keeper (trusted; recommended)

- **What she did.** Eleven years ago Kangaskhan kept Evensong's storehouse.
  The buyer's voice came to her first. It was going to quiet a town, and it
  could be hers or it could be her. She took the bargain. She showed the voice
  the tower stair and the Chimecho who sang alone every evening and would
  take a sweet (Chime's "One night a voice did [come up]", A3-3d, is true:
  she sent it). Then she was away that evening with her cart: the town's
  keepsakes, its coin and its deeds. She banked the coin with Persian, which
  opened the account. She put the rest on her third shelf and has fed the
  buyer from that shelf ever since: anything nobody comes back for. She has
  also held the guild's founding ledger for eleven years, so that no lamp was
  ever lit for Evensong (a lit name is not lost). Then a child from the third
  house walked into the square, and she said nothing, for years.
- **Why.** Fear first, then keeping. "I wanted to be the one with the cart."
  It is not loneliness and it is not love. She would do it again, and says so.
- **How Persian fits.** He is the broker who knew. A stranger deposited a
  town's worth of coin from a town nobody had heard of, and he banked it,
  bought the deeds it came with (the west road's "road nobody has walked in
  years"), and never asked. P2 clue, *new*, Persian: "The first deposit was a
  town's coin, in a storekeeper's crate, from a town I had never heard of. I
  banked it. Of course I banked it."
- **Lines that already plant it** (quoted in 5b.1). The lantern's "Third
  house on the left" against the Partner's "Third house. The blue step."; "It
  was never lost. It was waiting to be asked for."; "I keep things safe until
  they're remembered."; "It was hidden, Kangaskhan." / "Those are different
  shelves."; "{{partner}} came by yesterday and asked me what a safe was. I
  said it's a promise with a door on it."; "Third shelf. It has always been
  the third shelf." (after Nib, `act3-kangaskhan-stash-shelf`); "Third
  shelf. It'll be here." (A4-4b). It also settles §4's open question about
  her lantern: the echo is a clue. And it keeps A2-5d's rule. She remembers
  Evensong because she was outside it, exactly like the Partner.
- **New beats.**
  1. A3-2a `act3-hour-before`, after "Third house. The blue step.", the hero:
     "Third house. Kangaskhan's lantern said that, at the festival." The
     Partner: "Lots of streets have a third house." (The heroes add it up and
     drop it.)
  2. A3-3b `act3-stash`, one more label in the list: "A KEY. BLUE PAINT ON
     IT. CAME IN A STORAGE CRATE, NO NAME. (whose?)". The Partner pockets it
     and does not say why.
  3. A4-0b, the P2 clue above.
  4. A4-4a `act4-festival`, *new* narration: "Kangaskhan floats no lantern
     this year. She says she has nothing left to write."
  5. A4-5c, P4, Pecharunt: "The one with the pouch said you'd bring it. She
     always sends me the things nobody comes back for."
  6. A4-7c `act4-evensong`, after "I waited on the step": Someone small:
     "Two of us weren't home that night. You. And the storekeeper, with her
     cart."
- **The reveal.** P5. The ink comes back, and the name on the line is hers.
- **The confrontation.** At the storage counter, the whole town behind the
  heroes. No fight: she does not run. She opens the third shelf, and on it
  are the Partner's family's things, labeled in her hand. The key fits. *New*,
  Kangaskhan: "I kept them safe." The Partner: "You kept them from me. You
  let me think I was the only one." Kangaskhan: "I was outside. That is the
  whole of it. I'd be outside again." There is no forgive option. The choice
  is a single "…". (A fight is possible with the existing sprite, a
  non-legendary boss as Chime was, if the owner wants one. It would make her
  smaller, not worse.) She leaves by the west road, the one nobody walked,
  with an empty cart.
- **Aftermath.** For one day the storage counter stands empty, and the
  prompt reads "Storage (nobody at the counter)". Then **Team Rascal keep
  it**, through a `party-post-keeper.ts`-style story swap. Nib labels
  everything. *New*, Sableye: "Kekeke. A legal shelf. Finally." *New*,
  Shroomish (in place of "She's kind like that."): "When it rains I wait by
  the storage. Nib lets me. …I thought the old one was kind." Ampharos lights
  a lamp for Evensong over the guild door. Persian banked a town: the town withdraws (5b.2).
- **Cost.** Two new scenes (A4-0b, A4-6d) plus the shared P-beats. About 25
  new lines and 6 edited ones. One story-gated keeper swap, and about 28
  storage strings that name her (Team Log and storage UI), which would need
  a gate or a reword. No new art. No boss, or one if wanted.
- **Risk.** She is the counter players visit most, and the "kind" one. The
  turn has to be read back, or it feels cheap: the third house, the key and
  the safe line, all of them. The Partner's "I'm the only one left who
  remembers" (A2-5d) becomes something the Partner believed and was wrong
  about. That is the point, but it has to be said out loud at A4-6d.

#### 2. Xatu, the appraiser (barely noticed)

- **What it did.** Xatu opens every locked thing and knows what everything
  is worth, and to whom. The buyer wants "something people would miss"
  (A2-2c), and that is a valuation. For eleven years Xatu has told it which
  keepsake, which name and which place would be missed most, and by whom.
  Its worst valuation was Vast Ice Mountain: take the Refrain now, because
  Alakazam will hold it and go with it. Two for one. It priced a friend of
  the whole town.
- **Why.** To know. Pecharunt "hears everything people forget" (A4-5c), and
  Xatu's fee is to be told it. It sells living people's things to learn about
  lost ones. "I keep nothing" is true: it keeps only what it learns.
- **How Persian fits.** He was used. The bank lends against valuations, so
  Persian sends Xatu its books. The second ledger Chime teases ("a ledger for
  the coins and a ledger for the ledger") is Xatu's valuations of every
  depositor's keepsakes, and they went down the Chasm. P2 clue, *new*,
  Persian: "Every deposit came with a valuation. Not in letters. In eyes."
- **Lines that already plant it.** "Xatu does not look at you. 'Bring me what
  is locked. I keep nothing.'" Smeargle's "Even from memory, it stares back
  at me." Sableye's "The buyer said it'd be a good one." The player has handed
  Xatu every locked box of the game. That is thin: Xatu has no story lines,
  so this option needs the most planting.
- **New beats.**
  1. The appraisal dialog, from A2-5d on, a *new* lede: "Xatu looks at
     {{partner}}'s bell, not at you. 'That one is worth a town.'"
  2. A2-4b `act2-jirachi-day-4`, *new* narration: "Xatu floats no lantern. It
     watches every one go out, as if pricing them."
  3. A3-3b `act3-stash`, a label: "THE BUYER'S SHOPPING LIST. FOUND UNDER THE
     MILL DOOR. (can't read it. it's all eyes.)"
  4. A3-7e `act3-map`, *new*, Alakazam, in his own 5-7-5 box: "I was told
     this peak / was worth holding, by someone / who does not climb. Hm."
     (One added box; the merged lines stay.)
  5. A4-0b, the P2 clue. A4-5c, P4, Pecharunt: "The one who looks two ways
     tells me what everything costs. It said the bell costs a town."
- **The reveal.** P5: the gray line comes back as a drawn eye.
- **The confrontation.** At the appraisal counter. No fight: Xatu does not
  deny it. *New*, Xatu: "I priced them. I did not take them. A price is not a
  crime." Tyranitar (spawned in, as at A4-0a): "Boss." The Partner: "You
  priced Alakazam." Xatu: "Correctly." It flies off over the bank.
- **Aftermath.** The counter is empty. The Guild Grounds' Voltorb appraiser
  moves down to it (its sprite and map row exist): *new* "Bring me anything.
  I'll tell you what it's worth to YOU. That's the only number." The deposit
  box log line changes from Xatu to Voltorb. Tyranitar, at the Act 4
  festival's revisit: "Boss. Worth more." Persian stops sending his books
  out, and says so.
- **Cost.** The most planting (6 new lines in existing scenes and dialogs)
  plus the shared beats, about 22 new lines, one keeper swap and 5 strings.
  No art, no boss.
- **Risk.** A player who never used appraisal asks "who?". Beats 1 to 3 have
  to land. A Xatu that *foresees* would make the ending engineered (the
  Celebi problem, §5 option C). Keep it a valuer, never a prophet.

#### 3. Chansey, the Register clerk (well liked)

- **What she did.** Chansey keeps every form and a carbon of each: the
  Register (who is on which team and where it went), Form 9-A for the plot,
  Form 9-L for every festival lantern. A lantern is what each resident still
  holds on to, and a thing still held is not finished (A3-2a, A3-3d). Her
  carbons told the buyer **who to take next to finish what it had already
  taken.** Whiscash floated his M at the festival and wished for the name on
  day 5. The buyer then wanted his shell with the M on it, which is why it
  was on Team Rascal's shelf. She wanted the party post's slips too.
- **Why.** Order. "A town should be exactly as big as its paperwork." She
  has spent years making it fit: "They are not an expense, dear. They're a
  list." It is a tidy mind's cruelty, not loneliness or love.
- **How Persian fits.** They covered for each other. Persian saw her books
  did not add up ("Chansey. You have filed the guild's lamp receipts under
  L."), and she filed his waived fees as credits ("Form 12-C, dear: a
  credit."). The deposits came with her receipts. P2 clue, *new*, Persian:
  "Every deposit came with a receipt in triplicate. Correctly filled. I
  admired it."
- **Lines that already plant it.** "I've kept a carbon copy for the pond.";
  "I have the copy right here. I would simply like a second one."; to
  Zangoose at the empty post: "Lists are filed, dear. Bring it to me at the
  end of the week." (she asks for Chime's slip list the week Chime goes);
  "I'm not filing it, dear. It's not final." (Alakazam); "Form 0, dear. There
  isn't a Form 0." The Soul Dew returns on "Form 9-L", the lantern form
  (A3-3c). On replay, the buyer's form.
- **New beats.**
  1. A3-3b `act3-stash`, *new*, Sableye: "The jobs came with paperwork. Proper
     forms. Carbons. Thieves don't do carbons."
  2. A3-4b `act3-return-to-sender`, *new* narration: "Every parcel goes out
     with a Form 9-L. Chansey files the carbons herself."
  3. A4-0b, the P2 clue.
  4. A4-4a `act4-festival`, *new*, Chansey, too fast: "No carbons this year,
     dear. No reason." The Partner: "…"
  5. A4-5c, P4, Pecharunt: "The nice one sends me lists! Lists and lists. Two
     of everything."
- **The reveal.** P5: the gray line is in her copperplate.
- **The confrontation.** At the Register. No fight: she stays composed.
  *New*, Chansey: "Everything was filed correctly, dear." The Partner: "You
  filed Whiscash's friend. You filed Alakazam." Chansey: "And you'll want a
  copy." She sets down a carbon of the confrontation and walks off up the
  north road.
- **Aftermath.** Sentret comes down from the guild to keep the Register:
  *new* "Nothing gets past me. …Not any more." Whiscash: "Ho ho. She stamped
  my lantern every year." Persian loses the one clerk who laughed at his
  filing. Their chatter double act ends.
- **Cost.** Two new scenes plus the shared beats, about 20 new lines, one
  keeper swap, and about 10 dojo lobby strings in her voice (×3 languages)
  to re-voice for Sentret. She is A1-3's first witness, but the fallback to
  Kangaskhan already exists. No art.
- **Risk.** A nurse with a clipboard turning cold can read as random unless
  "order" shows early. Two filers (Persian and Chansey) blur together: the
  player may never be sure which of them the clues meant. That suits a
  mystery and hurts a reveal.

#### 4. Smeargle, the painter (well liked: the town's first friend)

This makes the Look Studio's Smeargle the beach plea's parent, which nothing
says today.

- **What it did.** Smeargle paints the last picture of things. A place the
  buyer takes is a place only Smeargle's painting still shows, and Persian
  sells them as "views of nowhere". For eleven years Smeargle has told the
  buyer which places are loveliest, and painted each one at dusk as it went.
  It painted Evensong at fourteen past six. And Tiny Woods: the forest was
  already silent (A1-3), and Smeargle sent its own child in "to gather a few
  flowers", to paint a child in the gray. The child lost its morning (A1-1b).
  The plea on the beach was real fear, because the gray held on longer than
  the buyer promised.
- **Why.** Art, and a name on all of it ("Signed, Smeargle"). It wants to be
  the painter of everything lost.
- **How Persian fits.** He worked with Smeargle. He was a knowing dealer: he
  bought the paintings and sold them, and the paintings sold *because* nobody
  remembered the places. "Everything the town forgot, itemized and
  alphabetical" is his catalog. P2 clue, *new*, Persian: "The account draws
  on one thing only. Paint."
- **Lines that already plant it.** "They only meant to gather a few
  flowers."; the child's "Was it morning when I came here?"; "Dusk, mostly.";
  "At dusk the whole stall row turns gold. That's the hour I live for."; the
  smudge of the heroes the morning they go down the Chasm (it paints what is
  about to be lost); "I'm painting Xatu's house from memory."
- **New beats.**
  1. A2-5d `act2-old-well` or A2-0b: on Persian's wall, a framed town at dusk
     with a tower. The Partner: "(…That tower.)" This needs one prop, or
     narration alone.
  2. A3-2a `act3-hour-before`, the Partner: "I've seen this. The blue step.
     In a painting."
  3. A3-3b `act3-stash`, a label: "A PAINTING OF A MEADOW. THERE WAS A TOWN IN
     IT LAST WEEK. (signed, smeargle)".
  4. A4-0b, the P2 clue. A4-5c, P4, Pecharunt: "The painter always comes to
     watch. It brings its brushes."
- **The reveal.** P5: the gray line comes back as a signature: "Signed,
  Smeargle."
- **The confrontation.** At the Look Studio. A fight fits here: Smeargle's
  Sketch copies the team's own moves, as a non-legendary boss with an
  existing sprite. *New*, Smeargle: "Everything goes. I'm the only one who
  keeps it properly." The Partner: "You sent your child." The child stands
  at the stall's edge.
- **Aftermath.** The child keeps the stall (Look Studio works keeperless).
  *New*: "I paint mornings now. Only mornings." Persian takes every painting
  out of the bank and gives them to the places that came home.
- **Cost.** Two new scenes plus the shared beats, about 22 lines, one prop
  painting (at most one picture) if beat 1 is shown, and an optional boss.
- **Risk.** The darkest of the four: a parent who used a child. It sours the
  game's first good deed for every player, and an all-ages tone may not carry
  it. The child's own arc then needs a scene of its own.

### 5b.4 How each fits the mystery

Every option uses the same spine. That is the point of hanging it on
Persian's ledger.

1. **Act 3: everything points at Persian.** It is already planted: the deed,
   "forgotten again", the water rights, "a day that didn't happen", "That's
   Persian's", and the notice that says don't wish. P1 adds the bank's seal in
   the stash. The heroes say the theory out loud (doc §6 change 6).
2. **A4-0b: the wrong suspect is right, about the wrong thing.** Persian is
   the buyer's banker, not the buyer's friend. His confession hands the
   heroes the real question (whose line is that?) and a first clue.
3. **A4-1 to A4-4: the heroes collect.** Each candidate's beats are clues a
   player can add up. At the A4-4b walk the Partner asks for a guess, and
   every suspect is standing on the road.
4. **A4-5c: Pecharunt's one line,** in a child's words (pouch, eyes, lists,
   brushes): enough to confirm a good guess and not enough to name anyone.
5. **A4-6d: the name comes home,** and the game reads back the guess.

| | Clues the heroes can add up | Second wrong suspect | When a careful player can know |
|---|---|---|---|
| Kangaskhan | The third house, the blue key from a storage crate, the eleven-year ledger, no lantern this year, the pouch | Ampharos (the same eleven years; "fewer than we ought") | After the Act 4 festival |
| Xatu | The bell "worth a town", no lantern, the list "all eyes", "someone who does not climb", valuations "in eyes" | Persian a second time (his books) | After A4-0b |
| Chansey | Carbons, the slip list, "not final", receipts in triplicate, "no carbons this year" | Persian (the other filer) | After the Act 4 festival, if ever |
| Smeargle | The painting on Persian's wall, "In a painting", the meadow label, dusk, paint | Spinda (the Soul Dew counter) | After A3-3b |

### 5b.5 Recommendation, and three questions

**Recommended: Kangaskhan.** She has the most shipped plants of anyone in
town: seven of her own lines from Act 1 to Act 4, plus Shroomish's "She's
kind like that", all written before anyone meant them. She
betrays the Partner directly, which is the betrayal the story is about. Her
motive (fear, then keeping) is one nobody else in the cast has. She obeys
the world's rules as written: she remembers Evensong because she was outside
it. And she makes Persian exactly what the owner described: a broker who
worked with someone worse, is found out, and stays. Xatu is the better
choice if the owner wants the reveal to land on someone the player never
looked at twice. Chansey and Smeargle each cost more tone than they buy.

Before building, the owner should answer:

1. **How much did Persian know?** He knew the coin was wrong and banked it
   (recommended: it costs him the town's trust and gives his A4-7c line its
   weight), or he never suspected (he is used, and the town forgives him
   quickly). This also decides whether the Partner ever forgives him.
2. **When does the name come out?** After the unbinding (recommended: a
   forgiven Pecharunt beside an unforgiven neighbor, and Persian's notice
   coming down gives the Return its cause), or before the Chasm, so the
   descent carries the anger. That changes A4-5c more and leaves the
   epilogue with nothing to settle.
3. **Exile, or stay?** The betrayer leaves by the west road and their
   counter changes hands (recommended for Kangaskhan: Team Rascal keep
   storage), or they stay at their counter, unforgiven, and the town walks
   past them. The second is crueler and cheaper (no keeper swap), and it
   means a player meets them on every storage visit for the rest of the
   game. Fight or no fight follows from this. No fight is recommended for
   the first three candidates.

---

## 6. The ten changes that would most improve clarity

Ranked by clarity bought per scene touched.

1. **Say the forgetting rule once, out loud.** Gray removes; the buyer's
   chains and mochi erase memory; what is remembered is not finished.
   Reshiram now says the first half (§9). Add one partner line to A4-0a "Two
   seats", after "Silenced, the way the lost places go": *"Everybody still
   remembers him. Nobody remembered Evensong but me. So he's not finished.
   He's somewhere, being held."* That also gives the heroes a theory to
   carry down the Chasm, which the Lost and Found (A4-5b) confirms.
2. **Make the Return a scene the player can see and earn** (§8): its own
   point, the Partner at the well on screen, named voices, a short scene
   from the hero's side, and the rule planted twice before.
3. **Put Pecharunt on screen before B40F.** A giggle ("Ehehe~") and a
   peach-shaped shadow at the end of the chain as Chime is drawn up (A3-3d)
   and between the stash's shelves (A3-4a). No dialogue; the player knows
   the shape when they reach the bottom.
4. **Foreshadow Darkrai.** One board notice in Act 2 ("Don't go near the
   crater, the dreams are bad this year. Signed, a parent") and one line in
   The Nightmare from a sleeper about "the dark one who flies over towns".
5. **Give Calyrex and Kirlia a reason to know.** Calyrex: *"The three
   masked ones ate at our table once, before the sweets. They said whose
   sweets."* Kirlia: *"I feel what people are afraid of. Down the Paths, it's
   always the same name."*
6. **Let the heroes guess and be wrong, once per act.** The owner's
   direction. Examples that need one line each: after D's road (A1-8b) the
   hero guesses "Maybe the roads are moving, not vanishing"; after the
   square skips (A3-0a, where neither hero speaks today) the Partner guesses
   "Is it the Kecleons' feud? It's always the Kecleons", and Alakazam's
   Refrain scene corrects them; after Nib (A3-4a) the hero guesses the
   buyer wants names, and Giratina's "teeth marks" corrects it (it wants
   what is still warm).
7. **React to the wrongness.** The tutorial's gray room (A1-1b), Team
   Alakazam's warning (A1-3, now shrugged off), Halfturn (A3-1a) and the
   three purple chains (A3) each need one beat where a hero is unsettled and
   says so. The Partner's "(No idea what that was about.)" at A1-3 is the
   one to change first: make it *"(…Why does a famous team care about OUR
   forest?)"*.
8. **Gate the props that contradict the story:** the yard's Alakazam sitter
   (hide it from A2-0b's "two regions away" until A4-6b's return, or give the
   chess table another thinker), the Guild Grounds' Sableye (from A3-4a),
   and the Kecleon text against the shared stall (§3; the text is done in
   #2062).
9. **Build the planned Mewtwo epilogue** (A2-5e: "So. You found who called
   you." "It was the small one."). It pays off Act 1's biggest question in
   the act that answers it.
10. **Fix the remaining small contradictions** with the lines proposed in
    §1.2: Zangoose's mochi (B4), the door in two places (B5), Evensong's
    timeline (B6), the gray well's narration (B7), the buyer's reach (B10),
    and say whether the quiet stops (§4, Act 4).

---

## 7. The mystery as a chain

### 7.1 What the player knows at the end of each act

**End of Act 1 (Lugia, A1-9).** You woke on a beach with no memory. Places
go gray when they forget their song, and the gray spreads. Each place has a
Keeper who sings it. You were "called" here, and crossing cost your
memories, which are missing, not destroyed (Mewtwo). A road someone
remembers has vanished (D). The Partner has a silent bell from "someone
small" and counts days. *Open questions carried:* who called me? what is
the gray? whose bell?

**End of Act 2 (The old well, A2-5d).** Crossing costs whatever ties you to
your world; Uxie keeps the memories, and they come back only if you go
home. The Partner wished at the Old Well for someone to remember with, and
you were the answer. The Partner's town vanished and only they remember it.
Somebody is buying things people would miss (Team Rascal's buyer). *Open
questions carried:* who is the buyer? will I go home? what happened to the
Partner's town?

**End of Act 3 (The map, A3-7e).** Places keep Refrains. The Partner's town
is Evensong: Dialga holds its hour, Palkia its room, and its people are
elsewhere. Chime was the buyer's agent, ate "something sweet" and told the
buyer the hour everyone was home. The buyer makes the world forget what it
takes, took Nib's name, and chains Refrains. Alakazam held a mountain and
was Silenced. His map shows the road to where everything taken goes.
*Open questions carried:* what is the buyer? can the taken come back? what
did I lose?

**End of Act 4.** The buyer is Pecharunt, lonely, keeping everything on
chains. You crossed because a voice sounded like someone you lost. When
Pecharunt lets go, everything goes home, including you. Everybody's
remembering brings you back.

### 7.2 Who is in the know, since when, and why they hold back

| Character | Knows | Since | Holds back because | Shown? |
|---|---|---|---|---|
| The Partner | They wished; the hero is the answer; Evensong | Before the beach | Guilt: "it's because of me" | Yes: "Not tonight… some stories need the whole day and all my courage" (A1-6), the day count, day 6's near-confession (A2-4 d6), "Not here. Please." (A2-4c). Strong. |
| Mewtwo | The hero was called | A1-7 | Wants the hero to find out ("When you know who called you, come back") | Stated. Its payoff is unbuilt. |
| Jirachi | A big door opened at the well; something came through | A2-4 d6 | "That's yours to say, not mine." | Stated. Strong. |
| Rayquaza | Crossing costs; the lakes keep the price | A2-3e | Bored ("they're very boring in the rain") | Stated, thin. |
| Uxie | The memories, and the poem's other half | A2-5a | "You don't get the other half yet." No reason given. | Partly. |
| Mesprit | The Partner's secret | A2-5b | Wants the Partner to say it | Stated. |
| Celebi | The future | A2-1c | It is Celebi | Stated. |
| Team Rascal | What the buyer does; that Chime belongs to it | Years before | They're thieves; "Sableye says don't tell you yet" (A3-3a) | Partly: Nib's "It isn't going where you think" (A2-2c) is the only tell. |
| Chime | Everything | Years before | Bound | Its tells are planted (knows the Soul Dew was taken, put it on the counter, rings when nervous, Jirachi's face, Noctowl). Strong. |
| Dialga, Palkia | Evensong's hour and room | Since it went | Arguing with each other | Shown. |
| Darkrai | Evensong existed | Since it went | Unstated | **No reason given**; he was never asked. |
| Calyrex | The hero's past; Pecharunt's name; the rule | A4-1b | "We would rather not finish that sentence at dinner." | **Knows without a source.** |
| Kirlia | Pecharunt, the mochi | A4-2a | Not holding back | **Knows without a source.** |
| Kangaskhan | Possibly Evensong (her lantern) | ? | ? | **Unclear whether intended** (§4, Act 2). |

### 7.3 Every clue and where it is planted

| Clue | Planted | Paid |
|---|---|---|
| The silent bell, "someone small's" | A1-6 | A2-5d, A3-3d, A4-5d, A4-7c |
| The day count | A1-6 ("Day nineteen") | A2-5d (51), A3-2b (lost count), A4-5d ("Day one"), A4-6c ("Day one hundred") |
| "You were called" | A1-7 | A2-5b, A2-5d, A3-6a |
| D's road gone, D remembers | A1-8b | A4 board notice |
| The Old Well on the Charter, "Forgotten" | A2-0b | A2-4c, A2-5d |
| The Partner skips the well's row | A2-0b | A2-5d |
| "You smell like a wish" | A2-0c | A2-4c |
| The buyer wants "something people would miss" | A2-2c | A3-3b |
| Chime told Spinda to display the Soul Dew | A2-2c | A3-3b |
| Nib: "It isn't going where you think." | A2-2c chase | A3-3b |
| Chime only rings when nervous | A2-4 d3 ("I didn't know Chime could ring") | A3-3d |
| Jirachi pulls a face at Chime | A2-4 d3 | A3-3d |
| Chime: "I'll fix all of it, I promise." | A2-3e | A3-2b, A3-3a |
| Noctowl: "Chimes like it's been caught" | A3-2b | A3-3a |
| Corsola giving shells "to SOMEONE" | A3-0c notice | A3 Spacial Rift |
| The purple chains | A3 §8.1 floors | A4-2a (explained) |
| "Paid in mochi" | A3-3b | A4-2a |
| Teeth marks on early things | A3-4d | A4-5c |
| The little dance | A4-1b | A4-4a, A4-5d, A4-6c, A4-7c |
| "Hold it for me. Then I have a reason to come back." | A4-1c | A4-5d, A4-6c |

### 7.4 Where the chain has gaps

- **Act 2 drops the buyer for a whole act.** Mentioned twice in A2-2c, then
  nothing until A3-3b. The heroes never wonder who it is. One line after the
  chase would carry it: the hero, *"A buyer who wants things people would
  miss. Who would want that?"*
- **Act 3's answers are explained, not discovered.** Dialga, Palkia, Giratina,
  Sableye and Chime each explain a piece; the heroes rarely guess first.
  §6, change 6.
- **Nobody connects the gray to the buyer** until Act 4's Two seats. The
  heroes could do it at A3-4a ("It's the buyer. It took a name") one step
  further: *"Then the gray isn't just happening. Somebody is doing it."*
- **Act 4's two biggest answers come from strangers with no source**
  (Calyrex, Kirlia). §6, change 5.
- **The return has no rule** (§8).

---

## 8. How the hero and the Partner reunite

### 8.1 The trace, scene by scene

1. **A4-1c `act4-hold-it` "Hold it for me"** (102 / 104). The Partner
   offers the bell; the hero says "Hold it for me. Then I have a reason to
   come back." This is the setup.
2. **A4-4a `act4-festival` "Lantern Festival #2"** (110 / 112). The Partner
   learns the hero's dance: "When you go home, somebody here still has to do
   it."
3. **A4-5c `act4-pecharunt`, with A4-5c "The unbinding" and A4-5d "The
   farewell" in the same sitting** (115 / 117). The hero's memories come
   home; Uxie's rule pulls the hero back across ("Your edges go faint: not
   gray, but bright"). The Partner gives the hero the bell: "You said hold it
   for you. I held it. Now you hold it for me. Then I've got a reason for you
   to come back." Vow 3 (remember, thank, or count). The bell rings for the
   first time; the hero is gone. The Partner: "…It rang. Day one." Credits:
   the Partner tells new recruits the story.
4. **A4-6b `act4-three-seats` "Three seats"** (116 / 118). On the next
   square entry: Alakazam back on the hill with Tyranitar. The hero is
   absent from the text.
5. **A4-6c `act4-return` "The Return"**, played straight after Three seats in
   the same sitting (no point of its own; the browser's "Same sitting" note
   on Three seats is the only mention). A hundred days on, at the Old Well
   at dusk, the Partner comes every evening. Voices rise from the well: the
   town telling the story (Whiscash, Kecleon, Magnemite, Lapras, Hoothoot,
   Pachirisu, Sableye, Chime, Miltank, Lugia, Raikou, Okidogi, Ogerpon,
   Jirachi), each shown as an unnamed narration box. Then: "One small wish
   brought you here. This time, nobody wished. Everybody remembered. A whole
   world's worth of remembering, calling you back across the dark." A bell
   rings from the hill path. Over the hill painting: you sit together;
   Charizard's tail flame on the ridge; the vow's echo; the dance. The act
   card.
6. **A4-7a to A4-7d**, the epilogue: the hero is back in every scene.

### 8.2 Verdict

The reunion exists, but it is **unclear** and **not earned**.

Unclear:
- It has no point in the story browser; it hides behind "Three seats".
- The voices from the well have no names, so the player reads fourteen
  narration boxes in a row and cannot tell that this is the town calling.
- The square never stages it: `playReturn` leaves the player's walker (the
  hero's own sprite) standing in the square while the text says the hero has
  been gone a hundred days, never frames the well, and never puts the
  Partner at it. The moment of return happens on a painting.

Not earned:
- No scene ever says remembering can call someone across. The only crossing
  rule is the wish at a well (A2-4c, A2-5d, A3-6a).
- Uxie's rule would charge the hero their memories again, and nothing says
  why it doesn't.
- The hero makes no choice. On the other side they had a kitchen, a lamp
  left on, and the person who did the dance (A4-1b). Coming back means
  leaving all that a second time, and the story never shows it.

### 8.3 Proposal

1. **Plant the rule twice.**
   - Arceus, A3-6a, after "Every light is a well somebody leaned over": *"A
     well has two sides. Most people forget that. Somebody can lean over
     from the other one."*
   - Uxie, A4-5c, after "Three is: I'm sorry it hurts": *"And four, since
     you're going: a crossing costs the one who crosses. Unless the other
     side pays. Remembering is a kind of paying."*
   Then "Everybody remembered… calling you back" pays a rule the player has
   heard, and B8 (the hero keeping their memories) is answered: the town
   paid.
2. **A short scene from the hero's side, at the start of A4-6c**, told over
   plain black like Calyrex's crossing (no new art): the kitchen again, the
   lamp on, the chair; the hero has every memory and the bell; it rings in
   their hand at dusk, a hundred times, once a day; on the hundredth the
   hero says the vow's words again and leaves the lamp on. Five narration
   lines and one hero line.
3. **Stage it in the square.** Hide the walker, put the Partner on the
   well's rim (`OLD_WELL_MARKS.partnerSeat` already exists from A2-5d), pan
   to the well, give each voice its speaker's name and portrait (they are
   `ACT4_SQUARE_VOICES` already; the reader shows them as the narrator), and
   have the hero walk down the hill path into the square for the ring.
4. **Give it its own point** in the story browser, or retitle Three seats'
   row "Three seats, then the Return".

Cost: 8 to 10 lines, staging in `playReturn`, no new painting, no new boss.

Built on 2026-11-29 (doc 71 §24): its own point, the rule planted by Dialga
(the hero notices) and by Calyrex (the Partner keeps it), Uxie saying the
toll at the well, the hero's choice in the kitchen, and the well staged with
the voices by name.

---

## 9. What this PR changed

Every changed line, old and new. English is the language of record; es and
ja were kept in step where only a name token moved (the two Reshiram rule
lines are left stale there, by design).

| Scene | Key | Old | New |
|---|---|---|---|
| A3-7b Reshiram | `story.keeper.reshiram.first.intro.2` | "…Whoever holds it in shape by memory will likely be forgotten along with it. That's small, and sharp, and true." | "…Whoever holds it in shape by memory will likely go with it, the way the places go. That's small, and sharp, and true." |
| A3-7b Reshiram (hero) | `story.keeper.reshiram.first.intro.2b` | "Forgotten… the way Nib's name was? The way Evensong was?" | "Forgotten… the way {{nib}}'s name was? The way Evensong was?" |
| A3-7b Reshiram | `story.keeper.reshiram.first.intro.2c` | "The same way. Not a name this time. All of him." | "Gone the same way. Not forgotten, though. A name goes out of every head at once; he will only go out of the world. You will all still remember him. That is the sharp part." |
| A3-7b Reshiram (Partner) | `story.keeper.reshiram.first.intro.3d` | "…Evensong. Nib's name. Chime." | "…Evensong. {{nib}}'s name. Chime." |
| A3-7b Zekrom (Partner) | `story.keeper.zekrom.first.intro.2e` | "…Evensong. Nib's name. Chime." | "…Evensong. {{nib}}'s name. Chime." |
| A4-0a Two seats (Partner) | `story.act4.two-seats.plain.3` | "…Evensong. Nib's name. Kyurem's song. And Alakazam." | "…Evensong. {{nib}}'s name. Kyurem's song. And Alakazam." |
| A4-1c Hold it for me (Partner) | `story.act4.hold-it.remind.2` | "…Evensong. Nib's name. Alakazam…" | "…Evensong. {{nib}}'s name. Alakazam…" |
| A4-5c Pecharunt (Partner) | `story.act4.pecharunt.first.intro.4b` | "…You took Nib's name. You took Alakazam." | "…You took {{nib}}'s name. You took Alakazam." |
| A4-5c The unbinding (narrator) | `story.act4.pecharunt.first.unbind.6` | "…Evensong, and its tower. Nib's name. Kyurem's song…" | "…Evensong, and its tower. {{nib}}'s name. Kyurem's song…" |

`{{nib}}` is the nickname picked at A3-4a, and "Nib" on a save that never
picked one (`nib-name.ts`); every scene above already builds its script with
`storyParams()`.

Code and staging:

| Scene | Change |
|---|---|
| Every square scene played on arrival (A4-0a, A4-4b, A4-6c and the rest) | The Old Well is drawn before the entry's scene plays (`hub-world.scene.ts`), and read again after it, as before. |
| A2-4 d3 "Chime and the star" | Chime's nameplate reads "Chime", not "Chimecho" (`jirachi-week-cutscene.ts`; the Script tab's speaker and portrait in `story-script-catalog.ts`). |
| A4-0a Two seats | The hero, who carried the map down from the snow, holds it up (a sparkle on the hero); it no longer passes from Tyranitar to the Partner (`act4-square-cutscenes.ts`, its spec and the Script tab's stage direction). |

---

## 10. Open items

This report is analysis for the owner; most of what it proposes waits on the
owner or on the act passes, not on a ticket of its own. Checked against the
code and `en.json` on 2026-12-20.

- none (proposed as a fleet ticket by job 10667) The Play Yard's Alakazam
  chess sitter is not story-gated, so he sits at the board while the story
  has him two regions away (from A2-0b) and Silenced (A3-7e) until his
  return in A4-6b (§3, marked a bug; §6 change 8).
- none (owner's call: gate him or re-species him, §3) Sableye still stands
  in the Guild Grounds as the swap keeper, against his story from A3-4a on
  (§3, §6 change 8).
- none (owner's call: §5b.5's three questions are unanswered) The
  irredeemable villain. §5's options and §5b's four candidates (Kangaskhan
  recommended) are analysis only, and nothing is built.
- none (recommendations to the owner, not approved as written; scene
  rewrites belong to the act passes, #5205 and #5209 for the earlier acts)
  §6's changes 1, 3 to 7 and 10, §7.4's missing lines, §4's unpaid setups
  (whether the quiet stops, Rayquaza's "hungrier", Zapdos's shout, Ampharos's
  lantern name) and §3's Tyranitar narration. Of their proposed lines only
  Calyrex's "whose sweets" is in `en.json`.
- #2062 done: the Kecleon stall text against the shared stall (§3, §6
  change 8).
- none (built since this report) §6 change 2, the Return: §8.3 was built on
  2026-11-29 (doc 71 §24). §6 change 9, Mewtwo's pay-off (A2-5e), plays on a
  Western Cave revisit (`story-timeline.ts`).
