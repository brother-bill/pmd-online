# 70: Act 3, "Not Chosen. Called.": the playout

_Provenance: written 2026-11-03 in an operator session (story designer
brief), from [doc 68](68-four-act-spine.md) (the approved four-act spine and
its Act 2 playout) and the source docs 13, 14, 15, 20, 60 and 61. Design only:
no code was changed._

**Status: approved by the owner 2026-11-03** ("I like how act 3 is written
up, now start implementing it"), with every §17 question answered as
recommended. Being built. The owner may trim
this act after testing Act 2: every scene is marked **core** (the act fails
without it) or **trimmable**, and §16 shows the act with only its core
scenes.

**How to read this.** §1 is the act on one page. §2 is the cast. §3 to §10
are the movements, scene by scene, in the format of doc 68 §2: an id, a tier
(S, H or E, doc 13 §5), where, the gate, what happens, and full dialogue for
every S scene and the key H scenes. §11 is sound and light, §12 the ripples,
§13 the voice sheets for every new Keeper and boss, §14 what has to be built
beyond Act 2, §15 multiplayer and offline, §16 core and trimmed, §17 the
owner's questions, §18 the continuity check.

---

## §0 What this act must do, and what it honors

**Job:** the temptation to undo the past, refused; the town learns what the
Silence takes.

**The mirror** (doc 68 §1): Dialga's offer (undo it) against the refusal
("I'd lose you"). Two more mirrors run under it and are new here:
- **Chime and Team Rascal.** Two sets of thieves. One is bound and kind; the
  other is free and rude, and gives everything back.
- **Darkrai and Giratina.** Two keepers of unwanted places. Darkrai holds on
  by fear. Giratina only keeps what has finished, and lets the rest go out
  "the right way up".

**The second mirror** (doc 68 §1, bonds that end without anyone dying): Team
Alakazam. Charizard and Alakazam disagree about the map; Charizard leaves
before the loss and does not come back to the team.

**Settled decisions this playout honors** (owner, 2026-11-03):
- Charizard leaves Team Alakazam for good (a parting, not a death), before
  the loss.
- Alakazam hands over the map to the Silent Chasm and is Silenced at the end
  of the act. The act card plays over **Tyranitar walking home alone**.
- The act ends on an S scene (A3-7e).
- Chime came from the Partner's town's Chimecho tower (doc 68 §1.3).
- Zangoose keeps the party post while Chime is gone (§1.1).
- The Partner refuses Dialga, and will not undo time.
- Jirachi sleeps. It appears in this act only as a dream, in a trimmable
  scene that nothing depends on (A3-5c).
- Legendaries follow the voice rules of doc 68 §2.10: a signature sound, a
  want, a habit, thinking out loud, at most one revelation a scene.
- Non-legendary bosses carry story: Chime, the mochi-bound townsfolk, Team
  Rascal's turn (doc 68 §1.2).
- No em dashes. English only.

---

## §1 Shape

Eight movements. The act opens on `act2.complete`. Movements 3 and 5 run side
by side; everything else follows the order below.

| # | Movement | Required dungeons | Optional, read by the story | Gate | Key scenes (witnessed, §15) | Wait proposed |
|---|---|---|---|---|---|---|
| 0 | Loose Hours | (town) | | `act2.complete` | A3-0b | |
| 1 | Time and Space | **Temporal Tower** (Dialga), **Spacial Rift** (Palkia) | Miracle Sea (Phione, comedy) | A3-0b played | A3-1b, A3-1c | |
| 2 | The Hour Before | (Temporal Tower summit, revisited) | | both Movement 1 bosses beaten | A3-2a, A3-2b | **The Long Walk plays at the next dusk** (§15.3) |
| 3 | The Bell Tuner | (town, the hideout, Skyreach Steps) | | A3-2b played | A3-3a, A3-3b, A3-3d, A3-4a | |
| 4 | Where Forgotten Things Go | **World Abyss** (Giratina) | Concealed Ruins (Regigigas, the cipher payoff) | A3-3b played | A3-4c, A3-4d | |
| 5 | Bad Dreams | **The Nightmare** (Cresselia), **Dark Crater** (Darkrai) | | A3-2b played (runs beside 3 and 4) | A3-5b | |
| 6 | The Sky of Wells | **Hidden Land** (Arceus) | Sky Peak Summit (Shaymin) | Movements 4 and 5 done | A3-6a | |
| 7 | The Road North | **Wyvern Hill** (Reshiram) **or Far Amp Plains** (Zekrom), the player picks; **Vast Ice Mountain** (Kyurem) | the dragon not picked plays as free play | A3-6a played | A3-7a, A3-7c, A3-7d, A3-7e | |
| | | **8** required | **3** optional (Miracle Sea, Concealed Ruins, Sky Peak Summit) | | | |

This matches doc 68 §1 (8 required of 11). The unpicked dragon is ordinary
free play and is not counted.

**Regions.** Six of the required dungeons are in **the Riven Hours**
(registry 26 to 36). Wyvern Hill, Far Amp Plains and Vast Ice Mountain are
in **the Northern Reach** (37 to 49). Doc 68 §1 named only the Riven Hours;
§1 there is corrected to "the Riven Hours and the Northern Reach". The
Northern Reach's existing travel branch (`region the-riven-hours` + `cleared
hidden-land`, `regions.config.ts`) already opens it at exactly the right
moment, after Arceus, so this act needs **no new travel gate**. The inert
anchor `act3.the-road-north` declared there becomes the id of A3-7a, so the
declared beat finally means something (the acorn branch stays doc 21's M-E
work).

**Floors.** The registry's Act 3 lengths are 13 to 29 floors in total
(Temporal Tower 24F, Spacial Rift 24F, World Abyss 25F, The Nightmare 18F,
Dark Crater 27F, Hidden Land 24F, Wyvern Hill 28F, Far Amp Plains 25F, Vast
Ice Mountain 27F). None passes the 40-floor cap, so no story descents and no
halfway floors here (doc 68 §3.9). The two mochi-bound mini-bosses (§8.1)
give Spacial Rift and The Nightmare a mid-run event anyway.

**Order of play, as most players will meet it:** the square stutters
(A3-0a), Alakazam names the Refrain (A3-0b), Halfturn, Dialga and Palkia in
either order, the offer at the top of the tower, the long walk at dusk and
the bell handed over, the empty party post in the morning, the stash, Chime
under the waystation bell, Nib's name, then Giratina and the two dream
Keepers in any order, the grief talk, Arceus, the quarrel at the
Observatory, one dragon, Charizard leaving, Kyurem, and the map.

**The act completes** when every key scene in the table is played or
witnessed and the eight required dungeons are cleared (doc 68 §3.8). Then
the card: **ACT 3: NOT CHOSEN. CALLED. Complete.**, and "Act 4 is waiting.
Talk to Tyranitar in the square."

---

## §2 Cast

### §2.1 New places and their people

Doc 20's rule holds for every row: a small want, a grudge, opinions before
omens. Rows are in doc 60's format (the character bible gets these rows when
this act is approved).

**The Riven Hours: Halfturn**, a ferry village on a river that runs both
ways. The hours here come loose (§4): clocks disagree, the ferry arrives
before it leaves, and yesterday's washing is sometimes still wet. Map: a
river crossing with a ferry stage and a sundial square; the `crystal-lake`
friend-area painting or an EoS riverside ground for the bank (art check,
§14). A Zosma world room like Saltlight (doc 68 §5).

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines |
|---|---|---|---|---|---|---|
| **Hoothoot**, the village clock | Pedant with a perfect internal clock that no longer agrees with the world | One hour that lasts an hour | The sundial, "a show-off" | Stands on one foot and swaps feet on the hour (Hoothoot's dex habit: it keeps time on one leg) | **States the time, then corrects it**: "It is noon. …It is noon again." | "It is noon. It is noon again. Hoo. I've stopped saying it out loud." · "The sundial says four. The sundial has never once been right indoors." |
| **Slowpoke**, the only punctual creature in Halfturn | Slow, delighted, smug about it | To be early again tomorrow | Hoothoot, "for rushing" | Falls asleep mid-sentence and wakes up on time (canon: Slowpoke takes five seconds to feel pain) | **A long pause before every answer, written as "……"** | "……I'm early. ……First time in my life. ……I don't like it." · "……Hoothoot says I'm late. ……Hoothoot says that every hour. Twice." |
| **Lapras**, the ferry | Gentle, put-upon, carries everyone | The river to stay one width | Palkia, "who rearranges the banks without asking" | Sings the crossing count under its breath (canon: Lapras ferries people and sings) | **Counts crossings, not passengers**: "Crossing four hundred. Mind the gap. The gap moves." | "This ferry arrives before it leaves. You'd think that would be convenient." · "Crossing four hundred and one. Same crossing. Different side." |

**The Northern Reach: the Observatory**, Team Alakazam's camp at the foot of
Vast Ice Mountain: three tents and a wall of maps under a canvas roof, in the
snow. Map: the `frosty-forest` friend-area painting's snowfield with tents
(or the existing Frosty Forest ground, recolored). Smaller than Halfturn;
**trimmable** (fallback: A3-7a and A3-7c play on a fixed set, §16).

| Who | Archetype | Want | Grudge | Quirk | Tic | Two lines |
|---|---|---|---|---|---|---|
| **Cubchoo**, the camp's errand-runner | Sniffly, earnest, always cold | A scarf that's its own | Charizard, for being warm and not sharing | Its nose runs, and its moves get stronger when it does (canon: Cubchoo's snot powers its Ice moves) | **Sniffs mid-word**: "Mister Ala-*snf*-kazam." | "Mister Ala-*snf*-kazam says I can hold a pin. One pin. On the BIG map." · "Charizard is warm and he doesn't SHARE." |
| **Deino**, the blind ember-keeper (from the shipped `tao-embers` quest) | Proud, bumps into things | To guard the truth-ember "better than Gramps did, even" | Anyone who moves the furniture | Bites what it can't see, to know it (canon: Deino is blind and learns by biting) | **"I can't see it, but I know it."** | "I can't see the map, but I know it. It smells like spoons." · "Somebody moved the tent. I know it. I bit it." |

### §2.2 Returning, and changed

- **Team Alakazam**: Alakazam (cryptic, "Time to go.", spoons), Charizard
  (shouts the scary word back as a question), Tyranitar (two-word sentences,
  likes birds). This act takes them apart (A3-7a, A3-7c, A3-7e).
- **Chime**, the party-post Chimecho. Revealed in A3-3d. From A3-3a to Act 4
  the post is kept by **Zangoose** (doc 68 §1.1).
- **Team Rascal**: Sableye (smug, loves shiny things), Zangoose (earnest,
  apologizes), Nib the Shuppet (little, watches the hero). Revealed as
  secretly good in A3-3b; join the town openly after A3-4a.
- **Bronzong** and **Noctowl** at the Skyreach waystation (Act 2's cast). The
  waystation bell is where Chime is fought.
- **Mochi-bound townsfolk** (§8.1): **Corsola** and **a Wingull twin** from
  Saltlight (core is one, both is the plan), and **Pachirisu** from the
  square (trimmable).
- **The square**: the Kecleon brothers, Persian, Chansey, Kangaskhan,
  Magnemite, Whiscash, Pachirisu, Starly, Ampharos. Each gets one thing that
  changes (§1.2's "woven in"), listed in §10.2.

### §2.3 The Keepers of this act

Dialga, Palkia, Giratina, Cresselia, Darkrai, Arceus, Reshiram or Zekrom,
Kyurem; optional Phione, Regigigas, Shaymin. Voice sheets in §13.

---

## §3 Movement 0: Loose Hours

**A3-0a, "The square skips"** (E, trimmable, the square, the first visit
after Act 2's epilogue). The day cycle stutters: dusk to dawn in seconds,
then back to the right hour, three times in a minute. A festival lantern left
on Whiscash's pond lights and goes out by itself. Then the tiles slide, a
tail's width: the Kecleon brothers, who have always kept the two counters
of one stall side by side, are each behind the OTHER's counter. Space skips
(the counters) and so does time (a sentence answered before it is said):
Palkia and Dialga pulling, as A3-2a explains.

> **Kecleon (green, at the TMs):** Eighty. …These are TMs. Why am I pricing a TM?
> **Kecleon (purple, at the provisions):** A price is a decision. In a moment you'll say "Get off my side."
> **Kecleon (green):** Get off my si… I haven't SAID that yet!
> **Kecleon (purple):** …I know. I heard it anyway.
> _(the square slides back; each brother is behind his own counter again, and both count the till)_
> **Kecleon (green):** …His side gets the morning sun. Don't tell him I said that.

*If `kecleon-messages` was carried both ways in Act 2* (the dinner happened),
the purple one says sideways to his brother instead: "Same time Thursday?"
Green: "If the square holds still."

(Owner playtest 2026-11-29: the first draft had the brothers "suddenly"
side by side, which is where they have always stood.)

> **Persian:** Interest accrued on a day that didn't happen. I'm keeping it. …Yes. I thought of that myself.

Staging: the day/night grade driven by a scripted clock for 60 seconds (§14
item 3), one `shake`, the two keepers swapped between their counters and
returned, each change one flicker of the night grade. The
stutter keeps happening, rarely and briefly, until A3-2a (one stutter per
square visit at most, never during a scene).

**A3-0b, "The Refrain"** (E, **core**, key, the square, the same day; beat id
`act3.briefing`). Team Alakazam walk in by the gate, as in A2-0b. Alakazam
has the map, rolled. This scene is where the word **Refrain** is said for
the first time (doc 68 §1.3 asked for it before Kyurem, in Act 2's Rayquaza
or Uxie scene, but Act 2's approved lines do not say it; doc 68 now places
it here).

> **Alakazam:** _(a spoon turning in the air beside him)_ Sit. This will take four sentences. Possibly five.
> **Charizard:** It's never four.
> **Alakazam:** Every Keeper holds a Refrain. A song a place uses to remember what it is. Lugia's is the sea's. You heard it.
> **Partner:** The singing at Surrounded Sea… that was a Refrain?
> **Alakazam:** That was the sea remembering it was the sea. With help. Yours, I'm told.
> **Alakazam:** East of the Spine, two Keepers are pulling at one hour from both ends. In Halfturn the ferry arrives before it leaves.
> **Charizard:** That's a lie. …Is that a lie?
> **Tyranitar:** Not lie.
> **Alakazam:** _(unrolling the map; at its far edge, a blank corner with a single question mark)_ And here. Where every line I have drawn for eleven years is going, eventually. I have not been. I will need to.
> **Charizard:** No.
> **Alakazam:** I have not asked anything.
> **Charizard:** You were going to. No.
> **Alakazam:** _(beat)_ Hm. That was six sentences. I apologize to everyone. Go east. Report back.
> **Alakazam:** Time to go.

The Riven Hours node on the Dungeon Gate lights its story beacon. The seed
of the quarrel (Charizard's "No.") is planted in the first scene of the act
and paid in A3-7a.

**A3-0c, "Corsola has stopped selling"** (A, trimmable, board notice). From
the Wingull twins, as gossip on the board: *"CORSOLA HAS STOPPED SELLING
SHELLS. Corsola is GIVING them away. To SOMEONE. We asked who. Corsola
smiled. It was a weird smile. Report back, guild. Signed, the twins (one of
us)."* The first sight of a mochi-bound townsperson. It pays in A3-1c.

---

## §4 Movement 1: Time and Space

The premise of this movement is new, and it is what makes the offer make
sense. **When a place goes Silent, its time and its room come loose.** The
hours drift up Temporal Tower, where Dialga shelves them. The rooms drift
into Spacial Rift, where Palkia folds them. Normally they finish leaving.
**One will not**: a town whose hour Dialga cannot wind and whose room Palkia
cannot fold, because somebody outside still remembers it, every evening, on
a beach. Each Keeper holds half of it, and each says the other half is
theirs. That tug of war is the Riven Hours.

**A3-1a, "Halfturn"** (E, trimmable, region map, first visit). Lapras brings
the team across. The ferry arrives at the far bank before it has left the
near one, and Lapras sighs. Hoothoot states the time twice. Slowpoke is
early, for the first time in its life, and hates it. Board notice: the
Bronzor from the shipped `temporal-echo` quest is here, measuring the
missing second (the quest stays as written; it now has a home).

**A3-1b, Temporal Tower: Dialga** (H, **core**, key). Dialga is a fussy
clockmaker in a tower full of shelves of loose hours, each one ticking a
different time. One shelf is empty and keeps rattling.

> **Dialga:** _GRRAAAHN._ You're early. No. Late. _(a gear catches somewhere in its chest)_ …Which is it today.
> **Dialga:** It is twelve minutes past four. It has been twelve past four for an hour. Do you know what that is like, for a clock?
> **Hero:** …Annoying?
> **Dialga:** ANNOYING. Yes. Thank you. Nobody ever says the small word.
> **Dialga:** When a place goes quiet, its time has nowhere to go. It drifts up here. I keep it. I am an excellent keeper of hours. I have shelves.
> **Dialga:** _(to the rattling shelf, quieter)_ …Except that one. It won't sit. It keeps pulling east. Toward HIM.
> **Dialga:** The one with the pearl. He has the other half of something of mine and he will not give it back.
> **Dialga:** Hold still. You are making noise in the wrong order.

Fight. Outro:

> **Dialga:** Fine. Go and see him. Tell him the hour is mine. …Tell him please. No. Don't tell him please.

The custom beat (doc 13 §11, one per H scene): on the fight's last hit the
whole tower's ticking stops for one second and then resumes, in time.

**A3-1c, Spacial Rift: Palkia** (H, **core**, key). Halfway down the rift
(floor 12 of 23), the first mochi-bound townsperson: **Corsola**, carrying a
sack of shells toward the bottom of the rift (§8.1). Beaten, freed, and sent
home to Saltlight. At the bottom, Palkia, in a room that keeps changing
size.

> **Palkia:** _Gyaaah!_ Mind the edges. Everything has edges in here now.
> **Palkia:** This room is three of you wide. It was five yesterday. People keep leaving places in my rift, and they don't FIT.
> **Partner:** Leaving… places?
> **Palkia:** Where a town was. A square, a lane, a tower. When nobody remembers a place, its room comes here and I fold it. I'm an excellent folder. Ask anyone. There isn't anyone. I folded them.
> **Palkia:** _(measuring the air with one claw, frowning)_ …This one won't fold. It's the wrong shape for forgetting. Like somebody outside is still standing in it.
> **Palkia:** And HE has its clock. The fussy one. He says the hour's his. _Gyah._ An hour is nothing without a room to happen in.

Fight. Outro:

> **Palkia:** Go on, then. Up the tower. If I go up there myself, it turns into a whole THING.

---

## §5 Movement 2: The Hour Before

**A3-2a, "The Hour Before"** (S, **core**, key, Temporal Tower summit, after
both Movement 1 bosses; beat `act3.offer`). The act's emotional center.

Staging: the summit at dusk (scripted grade, the same keyframes the square
uses at 18:00). Dialga is there. Palkia arrives by folding the air (the
title screen's Palkia animation, if it exists in the title set; otherwise a
white flash and a wipe, §14). Each holds a glow: Dialga a stopped clock-face
of light, Palkia a fold of a lane, cobbles and a doorstep, hanging in the
air. Music: "At the End of the Road" (DX) from the first line, under the
quarrel, the lane and the offer (ticket #5223, owner playtest 2026-11-29:
"no appropriate music is being played in this scene for a lot of the early
dialogue"; this said "none while they argue").

> **Dialga:** _GRRAAAHN._ There. You see. He's here. In MY tower.
> **Palkia:** Your tower is in my rift. Technically.
> **Dialga:** Don't.
> **Palkia:** Technically.
> **Dialga:** _(to the two of you)_ You have beaten us both, so you may as well know what the shouting is about. I have a town's hour. He has the same town's room.
> **Palkia:** And neither half is any use alone. A room with no time in it is a painting. An hour with no room is just noise. We've been pulling at it from both ends for days.
> **Palkia:** That's why your square keeps skipping, by the way. Sorry. Mostly him.
> **Partner:** …That's the lane.
> **Partner:** _(walking toward Palkia's fold)_ That's the lane behind the bakery. Third house. The blue step. That's… that's the blue step.
> **Palkia:** _(beat)_ …Huh. It IS a step.
> **Dialga:** _(very quietly)_ …Then it is yours. Evensong. Its hour stopped at dusk, at fourteen past six exactly, and I have never once been able to wind it.
> **Partner:** _(Teary-Eyed)_ …Evensong. Nobody's said it out loud but me. Not once, since.
> **Hero:** Why is it still here? Everything else that goes quiet just… goes.
> **Palkia:** It's the wrong shape for forgetting. I said.
> **Dialga:** Because someone will not stop remembering it. _(looking at the Partner, and then away, as if it's rude to)_ A thing cannot finish leaving while it is held. Not by a Keeper. By a child on a beach, every evening, with a bell.
> **Palkia:** _(measuring the fold with one claw)_ It didn't empty the way places empty, either. A street at a time, a name at a time. It went all at once. Everyone was home.
> **Dialga:** At fourteen past six. The end of the evening song, when the last of them is in. _(a gear catches)_ Something knew exactly when to come.
> **Partner:** _(the bell held tight)_ …I wasn't there. I was on my way home. When I got to the lane, there wasn't a lane.
> **Dialga:** I can do one thing. Only one. Put the hour back in its room and wind it back. To the morning. The bakery opens. The tower plays at dusk. Nobody goes quiet.
> **Partner:** Yes.
> **Dialga:** You have not heard the rest.
> **Partner:** Yes. Do it. Please.
> **Palkia:** _(low, not a joke now)_ …Tell them the rest, clock.
> **Dialga:** Everything that grew out of that hour grows again. Differently. You would be home that day. You would never have a reason to go to a well.
> **Dialga:** _(to the hero, as if it is rude to)_ And nobody wishes, so nobody calls, so you never cross. You keep every memory you lost on the way here. You simply never meet.
> **Partner:** _(turning to you)_ …You'd get them back. Everything you came here without.

A beat. Dialga winds. Palkia opens its hands. Between them a **doorway of
dusk light** opens, and through it is the Partner's town, Evensong, at
thirteen minutes past six: rooftops, the lane, the blue step, and above them the Chimecho
tower. **The tower begins to play the evening song.** It is the first time
the player hears it (music: "Goodnight", EoS, quietly, as if diegetic; the
same cue returns in Act 4 when the town comes back, doc 71). The bell in the
Partner's paw makes no sound.

The Partner walks toward the door. The hero does not move; the camera stays
behind the hero (doc 13 §13 rule 4: this is the Partner's scene). The
Partner stops on the threshold. The song plays. A long silence in the
dialogue (4 seconds, `wait`, no box).

> **Partner:** …They're playing the evening song.
> **Partner:** I was always late for it. Every night. Somebody small used to wait on the step so I wasn't late on my own.
> **Partner:** _(not turning round)_ …If I go back, I never wished.
> **Partner:** And then you never came.

**The refusal** (`refusal`, a choice the player makes **in the Partner's
voice**: the prompt box shows the Partner's portrait, and the options are
the Partner's words; owner §0.1, "the player chooses how they say it"; see
§17 Q1):

- "I'm not trading you. Not even for them." (always offered)
- The line that answers what the hero said at the well (`well-reply`):
  - "Don't you dare un-wish me." → "You told me not to un-wish you. So I'm not."
  - "Then I'd never have met you." → "I'd never have met you. I'm not doing that. Not even for this."
  - "(Sit down next to them.)" → "You sat down next to me. I'm staying sat."
- "(Close the door.)" (the Partner says nothing at all)

The Partner reaches up and **pushes the door shut** themselves. The song
stops mid-phrase. The glow goes back to being two halves, and the scene's
own track comes back under the hold.

> **Dialga:** …
> **Palkia:** _(after a while)_ So. What do we do with it now?
> **Dialga:** We hold it. Together, for once: my hour in your room. Fourteen past six, kept, until someone comes back for it properly. _(a gear catches)_ …I am good at holding.
> **Palkia:** You're good at shelves.
> **Dialga:** It is the same thing.
> **Palkia:** _(to the two of you)_ We stop pulling, so your square stops skipping. But we only kept the house. Whatever took its people still has them.
> **Dialga:** Find where it keeps them. Then come back for your hour. On time, if you can manage it.

The Partner walks past the hero to the stairs without a word. The hero
follows. Fade on the stairwell. The square's stutter stops from this beat
on (the two Keepers have stopped pulling). **Writes** `act3.offer`, the
`refusal` choice.

Why this works: the refusal is not an argument the hero wins. Nobody tells
the Partner what to do. The door is shut by the one who could have walked
through it. And the payoff is planted: Dialga and Palkia now *hold* the
town together on purpose, so it is still there to come back in Act 4 (doc
71). The lost years are not held; only the hour and the room.

**A3-2b, "The Long Walk"** (E, **core**, key, Skyreach Steps waystation, the
next dusk; beat `act3.long-walk`). This is the act's proposed **real-time
wait** (doc 68 §3.7, wait 2): the scene plays at the next in-game dusk, so a
player who finishes A3-2a at noon waits a few hours of real time, or plays
something else meanwhile; a player who finishes it at night waits until the
following evening at most. Offline, the device's clock decides dusk (§15.3).
If the owner drops the wait, the scene plays on the next hub entry with the
grade forced to dusk.

The Partner walks ahead up the pilgrims' stair. The waystation bell rings
the evening. The Partner stops and listens to it, all the way to the end.

> **Partner:** _(not looking at the hero)_ I lost count today.
> **Partner:** Of the days. I've counted every one since the beach. I don't know what day it is.
> **Hero:** Is that bad?
> **Partner:** …I don't know. It doesn't feel bad. It feels like putting something down.

Chime is at the waystation, as it often is in Act 2 ("to hear a bell that
still rings"). It has been helping Bronzong oil the clapper.

> **Chime:** _(a soft chime)_ You two look like you walked a long way.
> **Chime:** Let me look at it. The bell. Bronzong has tools, and I've got an ear. One night. If it can ring, I'll find where.
> **Partner:** _(a long beat; to the hero)_ …I said no before.
> **Partner:** I keep holding it like it's going to fix itself. Maybe it needs somebody who knows bells.

The Partner holds the bell out. Chime takes it.

> **Chime:** _(a soft chime)_ By morning. I promise. I'll count it back to you myself.
> **Chime:** _(chime, chime)_ …You shouldn't hand things to me so easily. I mean… I'll be careful with it.
> **Bronzong:** Rest. The bell will wait.

*At night only* (Noctowl's rule from Act 2), one more line as the team goes
down the steps:

> **Noctowl:** Hoo. Nervous little thing, that one. Chimes like it's been caught.

The clue is on screen at the moment of the betrayal: Chime only chimes when
it is nervous (doc 68 §2.10), and it chimes twice here. *If `faraway-ember`
is `take`*, the Partner still carries Ho-Oh's cracked bell, and Chime does
not ask for that one: "Just the little one. The other's finished. I can hear
it." (A replay clue: the buyer only wants things that are not finished.)

---

## §6 Movement 3: The Bell Tuner

**A3-3a, "The empty post"** (E, **core**, key, the square, the next
morning; beat `act3.empty-post`). For the first time since the game began,
the party post has no Chimecho at it. The slip box is empty. The town has
gathered, which it never does.

> **Pachirisu:** Did you hear? The post's EMPTY. Did you hear? Nobody's ever heard that.
> **Magnemite:** BZZT. Suspect at the party post. Suspect ratio: one. BZZT.
> **Zangoose:** I'm not stealing it! Sorry. I mean, I'm not stealing it.
> **Zangoose:** It was standing empty. You can't leave this empty. People hand in slips. Slips get READ.
> **Partner:** Where's Chime? Chime's got my…
> **Zangoose:** _(wincing)_ …Yeah. About that. Sorry. Really sorry. It's not my bit to say.

Nib drifts down from the post's roof. What Nib says first reads
`rascal-report`:
- **let them run:** "You let us run. So I came to you first."
- **reported:** "Magnemite's got a file on us. It's a big file. I came anyway."

> **Nib:** We've got it. Your bell. Sableye says don't tell you yet. _(beat)_ I'm telling you.
> **Nib:** Chime wasn't fixing it. Chime was taking it to somebody. Somebody bad. We took it off Chime first.
> **Partner:** _(Teary-Eyed)_ …No. Chime promised. By morning, it said. It said it would count it back to me itself.
> **Zangoose:** _(holding the stack of slips up to the whole square)_ I'll give them all back. Every one. I promise.

From this beat until Chime asks for it back in Act 4, **Zangoose keeps the
party post** (doc 68 §1.1): the station's sprite and lines change, Play
Together behaves the same, and the post is per-client (§15.1). Zangoose's
post lines: "One, two… Hang on. One, two, three. Sorry. Three." / "I counted
you twice. You're only one. Sorry."

**A3-3b, "The stash"** (S, **core**, key, Team Rascal's hideout; beat
`act3.stash`). Nib leads the team to the back lanes of the Act 2 chase, by
day this time, to a door behind the old mill. The set reuses the chase
floor's tiles (§14). Inside: shelves, floor to ceiling. Every stolen thing
from Act 2 and before, and every one labeled in Nib's round handwriting.
The camera pans along the labels (a list panel with portraits, §14):

- *LATIAS. HER BROTHER'S. KEEP DRY.* (the Soul Dew)
- *WHISCASH. A SHELL WITH AN M ON IT. (he'll want it.)*
- *THE OLD DEAR ON CANAL STREET. HER MUSIC BOX. (sorry.)*
- *{{partner}}. DO NOT TOUCH. (sableye this means you)*: a cushion with the
  bell on it.

> **Sableye:** _Kekeke._ Don't touch anything. Everything in here is somebody's. That's the point.
> **Partner:** _(seeing the cushion)_ …
> **Sableye:** _(picking the bell up, and holding it a moment too long; it is very shiny)_ …Nice bell. Doesn't ring. I checked. Here.

Sableye gives it back. The Partner holds it in both paws.

> **Partner:** You stole it.
> **Sableye:** From Chime. Last night, halfway up the Steps. Hardest job we've ever pulled. Zangoose apologized to it four times.
> **Zangoose:** Five.
> **Hero:** Why steal things you can't sell?
> **Sableye:** _Kekeke._ Sit down. Not on that. That's Persian's.
> **Sableye:** First job, years back. The buyer wanted a music box. Paid in mochi. We ate the money. Well. Zangoose ate the money.
> **Zangoose:** It was a really good mochi.
> **Sableye:** Week later I go back for a look. Old dear who owned the box is sitting on her own step. Doesn't know her street. Nobody on the street knows HER.
> **Sableye:** Whatever the buyer buys goes quiet. And everyone who'd miss it forgets they would.
> **Nib:** _(quietly)_ So we started stealing first.
> **Sableye:** Every job, we nicked it the night before. The buyer hasn't had a single thing off us since. Not one.
> **Partner:** How did you know what it wanted?
> **Sableye:** Same way the buyer did. The slips. Who's underground, whose house is empty, whose keepsake is on the shelf with nobody home. You hand Chime your slip, Chime knows. _(beat)_ Chime belongs to the buyer. Longer than we've been thieves.
> **Hero:** The Soul Dew. Chime told Spinda to keep it on the café counter, where everyone could see it.
> **Sableye:** And who d'you think it told about the counter? We just got there first. Every time.
> **Partner:** Chime was KIND to us.
> **Sableye:** Yeah. That's the bit that makes me want to bite something.
> **Partner:** _(Teary-Eyed)_ It asked for the bell so nicely. I said no for ages. And then I just… handed it over.
> **Sableye:** We're thieves. We're not monsters. There's a difference, and it's a really important one to us.

*If `rascal-report` is `report`*, Magnemite is in the doorway: "BZZT. Stolen
property ratio: one hundred and four. Returned ratio: pending. …BZZT. This
complicates the file." Sableye: "Everything complicates your file."

> **Partner:** Where's Chime now?
> **Sableye:** Under the big bell on the Steps. Every night. Listening for its boss.
> **Partner:** _(the bell held tight)_ I've decided.

**Writes** `act3.stash`. The Soul Dew goes home in A3-3c.

**A3-3c, "The Soul Dew"** (E, trimmable, the café). The team carries the
Soul Dew to the café. It reads `latias-home`:
- **stay:** Latias is at her usual table with the second cup poured, and
  Latios is in the chair this time (he came home after Northern Range).
  Latias: "You found it! You found it? Where was it? Was it safe?" Latios:
  "Don't." _(a clipped breath)_ "…Thank you."
- **come with us:** both siblings arrive together, mid-argument about who
  carries it. Latias: "I'll carry it." Latios: "Don't… Fine. You carry it."

Chansey files Form 9-L, "Return of Property, Legendary", dear.

**A3-3d, "Under the waystation bell"** (S, **core**, key, Skyreach Steps,
night; boss fight; beat `act3.chime`). The waystation at night. Bronzong's
bell hangs silent. Chime hangs beneath it, listening up into the bell's
mouth. A faint purple chain of light runs from Chime up into the dark (the
mochi's binding; Pecharunt's canon Malignant Chain, as a glow, §14).

> **Chime:** _(a soft chime)_ …One, two. You came as two. Good.
> **Partner:** I trusted you with it. You were taking it to the buyer. I want to know why.
> **Chime:** _(chime)_ …Yes. I was. I got it halfway up the Steps before Sableye took it off me. _(chime)_ And I was relieved. Isn't that awful? I was so relieved.
> **Chime:** On the Northern Range you said I was the best roll-caller in the world. I was so happy I didn't ring once.

(The line Chime quotes reads Chime's Act 2 guest runs, doc 68 §2.9. Act 2
must ship at least one remark from the team to Chime on each run for this to
quote; §14 item 16 names the two lines this scene expects.)

> **Hero:** Who are you working for?
> **Chime:** I don't work for it. I… belong to it. There's a difference. _(beat)_ No. There isn't.
> **Chime:** I was the evening song in a tower, once. Everybody listened. Nobody ever came up. One night a voice did. It said it would listen to me forever, and it gave me something sweet, and I ate it. And after that it was so quiet in my head. So quiet. It's lovely when it's quiet.
> **Partner:** _(very still)_ …What tower.
> **Chime:** _(chime, chime, chime)_ …You know what tower. You've been carrying a piece of it.
> **Chime:** I kept the roll call there, too. Every evening I sang who was home. It asked me when they would all be home at once. I told it. I thought it wanted to listen to them.
> **Chime:** _(Crying)_ Fourteen past six. The end of the evening song, when everyone is in. I told it. It came. And then there was nobody left to sing to.
> **Partner:** _(Teary-Eyed)_ …Someone small was sitting on that step. Waiting for me. And you told it when.
> **Chime:** I knew who you were the day you walked into the square. I was so kind to you. I meant all of it. That's the worst part, isn't it. I meant it.
> **Chime:** _(Crying)_ I'm sorry. I have been sorry every single evening since. It doesn't ring. Sorry never rings. I've tried.
> **Chime:** _(the chain tightens; the voice goes flat)_ It wants the bell. While somebody outside still remembers the town, the town isn't finished, and it can't have a thing that isn't finished. Give me the bell.

Fight. Chime is a non-legendary boss (doc 68 §1.2) with its canon set:
Extrasensory, Uproar, Yawn, and **Heal Bell**, which it uses on itself, so a
bell rings in this fight, and not the right one. The chain glows on every
hit Chime lands.

Outro. Chime is beaten; the chain pulls taut and draws it up into the dark
above the bell, slowly, while it talks. It chimes the whole time.

> **Chime:** I'm sorry. I'm sorry. It's so much quieter when I do what it says.
> **Chime:** Zangoose has the slips? Good. Zangoose counts badly, but honestly.
> **Chime:** _(to the Partner)_ The little one on the step. I'm sorriest for that. Wherever it takes me, I'll be sorry for that.
> **Chime:** Tell everyone I'm sorry. Tell them by name. I can't. I don't have the list any more.

Chime is gone. Bronzong's bell, untouched, rings once by itself in the
wind. The Partner holds their own bell and does not look up.

**The hero's verdict** (`chime-verdict`, a tone choice, read in Act 4 when
Chime comes back):
- "It didn't know what it was doing." (`forgive`)
- "It knew enough." (`blame`)
- "(Say nothing.)" (`silent`)

> **Partner:** _(after any of them)_ …It sang my town to sleep. And then it was nice to me for two hundred days. _(beat)_ I don't know what to do with that. I'm going to hold it for a while.

**Writes** `act3.chime`, `chime-verdict`.

---

## §7 Movement 4: Where Forgotten Things Go

**A3-4a, "Nib"** (E, **core**, key, the hideout, the morning after A3-3d;
beat `act3.nib`). In the night, while Chime was being drawn up into the
dark, something reached for the stash: a graypatch bloomed in the hideout.
Nib stayed in it alone, reading every label out loud so none would go. In
the morning the town is standing outside the mill. The shelves are intact.
Every label is legible. Nib is sitting on the top shelf, and where a name
should be over its head, there is nothing.

The graypatch rules (doc 13 §12 rule 7): one comedy beat, then none.

> **Sableye:** Hey. HEY. Little one. Get off the shelf, you're not stock.
> **Nib** _(the nameplate reads ▯▯▯)_**:** …Hi.
> **Sableye:** HEY. You. Hey you! …Hey. Hang on. I've yelled its name a thousand times. Where's it gone?
> **Zangoose:** Say your name for them. Go on. Your name. Sorry. Say it.
> **▯▯▯:** It's… it's…
> **▯▯▯:** _(looking along the shelves, at every label in its own handwriting)_ …I wrote everybody's down. So nobody would lose theirs.
> **▯▯▯:** I never wrote mine.

What happened, said by the ones it happened to (owner #5072 R54: "I'm
confused in the story as to what is happening"):

> **Zangoose:** _(very quietly)_ Sorry. It's like the old dear on Canal Street. I know it's ours. I KNOW I know it. It just isn't there.
> **Sableye:** It couldn't get the stash. The kid wouldn't let it. So it took the one thing in here with no label on it.
> **Hero:** It's the buyer. It took a name, the way it took Evensong.
> **▯▯▯:** It's okay. I've still got everybody else's. Look. They're all still on the shelves.

Silence. Music: none. The graypatch room tone (§11). The Partner sits down
on the floor next to the shelf and does not say anything, which is the
right thing.

Then Sableye, gruff, because someone has to:

> **Sableye:** _Kekeke._ …Right. We can't call you "hey you" forever.

**Choice `nib-nickname`** (doc 13 §8, restored by doc 68 §1.3; the town uses
the name until Act 4):
- **Keepsake** (warm)
- **Tag** (practical: "you label things")
- **Hey You** (silly; Sableye: "…It's growing on me.")

▯▯▯, trying it: "…[nickname]. Okay. I'll be that for a bit. Till mine comes home."

From here the nameplate shows the nickname with a small ▯ before it
(`▯ Keepsake`), so the glyph never quite leaves (doc 13 §14 rule 4: the
device is a glyph, and survives i18n). Townsfolk chatter uses the nickname
(`{{nib}}`, §14 item 9).

**The gang joins the town openly.** The town guards the stash in turns
(doc 68 §1.2), and the chatter layer carries it: Kangaskhan takes the third
shelf ("Third shelf. It has always been the third shelf."); Magnemite takes
nights ("BZZT. Guard ratio: one. Adequate. BZZT."); Persian charges
storage, then waives it ("…Yes. I thought of that myself.").

**A3-4b, "Return to sender"** (Q, trimmable, the board). The stash is given
back, one keepsake per board job, with Nib's labels as the job text. Each
return is a one-line townsfolk payoff. The one that matters later:
**Whiscash's shell with an M scratched on it**, from the friend whose name
Jirachi gave him the first letter of (A2 day 5). "Ho ho. M. She scratched
it. With a tooth, I think. Small one, you've brought me half a name." (Paid
in Act 4, doc 71.)

**A3-4c, "The worst oath"** (E, trimmable, the guild). Team Rascal take the
lamp oath (doc 13 Act 3's defection ceremony, restored as a small scene).

> **Ampharos:** …I'll get there. Repeat after me. "While one lamp is lit…"
> **Sableye:** "While one lamp is lit…"
> **Ampharos:** "…nothing lit is lost."
> **Sableye:** "…nothing lit is stolen."
> **Ampharos:** Lost.
> **Sableye:** Stolen's more honest.
> **Zangoose:** Sorry.
> **{{nib}}:** "…nothing lit is lost." _(beat)_ I said it right.
> **Ampharos:** You did. _(the tail lamp flickers)_ You did.

*`rascal-report` = `report`*: Magnemite reads the terms: "BZZT. Community
service: four hundred hours. Lamp maintenance. BZZT." This is not the town
saying the oath together; that waits for Festival #2 (doc 71), so the
promise in doc 68 §1.3 stands.

**A3-4d, World Abyss: Giratina** (S, **core**, key; beat `act3.giratina`).
The reverse graypatch (doc 13 Act 3): not gray but **inverted**, colors
wrong, gravity sideways. The arena is rotated (the camera turns 90°, then
180° when the fight starts, §14). Things hang in the air on nothing: a kite,
a teapot, a swing, a festival lantern from a festival nobody remembers.
Giratina's canon home is the Distortion World, where it was banished, and
this is it: the place where forgotten things go when they are finished.

> **Giratina:** _(a roar played backwards)_ …You walked in the right way up. Nobody does that.
> **Giratina:** Wipe your feet. Everything in here is somebody's last thing.
> **Partner:** What is this place?
> **Giratina:** Where things go when they've finished being remembered. Not lost. Finished. There's a difference, and I'm the only one who minds it.
> **Giratina:** _(to the kite)_ Morning, kite. _(to the hero)_ It was a boy's. He grew up. He forgot. That's allowed. That's the proper way.
> **Giratina:** _(to the teapot)_ Morning.
> **Giratina:** _(turning; irritated)_ And then there's the other way. Things arriving early. Still warm. Teeth marks on them. Something's dragging things in before they're done, and I've no shelf for that, and I don't like it.

The Partner has stopped walking. Hanging sideways in the air is **a front
door** with a blue step under it. On the frame, a height chart: two pencil
marks, one taller and one small.

> **Giratina:** That one came early. Very early. Teeth marks.
> **Partner:** _(touching the small mark)_ …Someone small.
> **Partner:** Can I take it? It's mine. It's my door.
> **Giratina:** _(a long pause)_ …No. Things only leave here the way they came in. A forgotten thing goes out when it's remembered by everyone, or not at all.
> **Giratina:** I'm sorry. I'm not built for sorry. That was my best go.

Then the line doc 13 gave Yveltal (restored by doc 68 §1.3, and Giratina's
by right: it is the Keeper of exactly this):

> **Giratina:** Listen, small thing. Death is not the opposite of living. Forgetting is. The ones who are remembered are only elsewhere. _(beat)_ I would know. I'm elsewhere.
> **Giratina:** _(to the hero)_ And you. Whom do YOU no longer remember?

**Choice `yveltal-question`** (doc 13 §8; id kept):
- "No one." (`deny`)
- "I don't know. And it hurts." (`admit`)
- "(Say nothing.)" (`silent`)

> **Giratina:** _(to any answer)_ Hm. That's what everybody says, one way or another. Out you go. The right way up. I'll help. It'll feel like a fight. It isn't, really.

Fight (Testing mood: Giratina throws the team out of its world; the arena
flips back on the final hit). The door stays. As the team leaves, the
Partner says, to the door: "I'll come back for you." The door does not
answer. **Writes** `act3.giratina`, `yveltal-question`.

**A3-4e, "The grief talk"** (E, **core**, key, the plot at night, the same
day; beat `act3.grief-talk`). Doc 13's vignette #4, restored (doc 68 §1.3).
The format of the Act 1 hill vignette (A1-6): two sitting, backs to the
camera, the house behind them.

> **Partner:** Can I ask you something? You can say no.
> **Partner:** Do you remember yours? Your… people. From before.
> **Hero:** No.
> **Hero:** …But there's something. When Giratina asked. It's like a room I can't get into, and it's sad in there.
> **Hero:** I'm sad about something I can't remember. Is that stupid?
> **Partner:** …No.
> **Partner:** Then I'll remember for you that you're sad about it. Until you can.
> **Partner:** I'm good at remembering. It's my whole thing.

Variant by `yveltal-question`: on `deny`, the Partner adds first: "You said
'no one' at the Abyss. You said it really fast." On `silent`: "You didn't
answer it. I watched you not answer it." This is the setup for Calyrex (doc
71).

---

## §8 Movement 5: Bad Dreams

### §8.1 The mochi-bound

Pecharunt's canon power (the Kitakami mochi that make whoever eats them
obey) reaches the town in this act. Two or three familiar faces have eaten a
mochi and are carrying things toward the Chasm. Each is a **mid-run
mini-boss** on a fixed floor (the dungeon+floor injection hook of A1-5,
§14), with a faint chain glow; beating one breaks the hold, a short heal
beat, and they go home. They are **trimmable** as a set; if trimmed, A3-0c's
notice and their chatter go with them.

| Who | Where | Bound line | Freed line | Back home |
|---|---|---|---|---|
| **Corsola** (Saltlight) | Spacial Rift, floor 12 | "Shells. For someone. They said they'd keep them forever. Isn't that nice. Isn't that nice." | "…I sold you a shell once. Badly. I'd like to do that again." | Selling shells badly at Saltlight; the twins gossip about it for a week |
| **A Wingull twin** (Saltlight) | The Nightmare, floor 9, sleepwalking | "Delivering. Delivering. Don't wake me, I'm delivering." | "Where's my twin? Is my twin ALSO in a dream? …Oh. Good. I'd hate to miss gossip." | The twins on the board, one notice each, contradicting each other |
| **Pachirisu** (the square) | Dark Crater, floor 14 (trimmable inside the trimmable) | "Did you hear? …No. Don't listen. Don't listen to me." | "Did you hear? I was GONE. Nobody told me! I'd have wanted to know!" | "Did you hear? I was mochi'd. It's a word now. I made it a word." |

### §8.2 The scenes

**A3-5a, The Nightmare: Cresselia** (H, trimmable). The shipped
`nightmare-patient` quest (Audino, a Munna who will not wake) runs beside
it unchanged. Cresselia is a cross night nurse.

> **Cresselia:** _Shaaa…_ Quietly, please. Everyone in here is asleep, and everyone in here would like to stay that way, apparently.
> **Cresselia:** One of them won't wake. I've tried moonlight. I've tried feathers. I've tried shouting, which I do not do.
> **Cresselia:** _(sharp)_ It's HIS work. The dark one, in the crater. He gives places bad dreams so nobody goes near them, and he calls that looking after them.

Fight. Outro: "Go and see him. Tell him I'm still cross. He'll know which
time." The custom beat: after the fight, every sleeper in the dungeon's last
room turns over at once.

**A3-5b, Dark Crater: Darkrai** (S, trimmable to H, key; beat
`act3.darkrai`). Doc 13's moral gray, kept, with the anime's Darkrai (*The
Rise of Darkrai*: a protector who says "get out" because it means "stay
safe").

> **Darkrai:** _Hssss._ Get out.
> **Hero:** We just got here.
> **Darkrai:** Then you're close to the door. Get out.
> **Partner:** Cresselia says you give places nightmares.
> **Darkrai:** Cresselia says a lot of things. Softly. In a voice for babies.
> **Darkrai:** Yes. I give them nightmares. A place with bad dreams, nobody walks into. A place nobody walks into, everybody talks about. "Don't go near the crater." They say it every night, to their children. For years.
> **Darkrai:** A feared place is a remembered place. Fear is the cheapest memory there is. I can afford it.
> **Darkrai:** _(looking away)_ …There was a town in the hills, once. Evensong. A tower of Chimecho sang it to bed every dusk. Nobody was afraid of it. A nice town.
> **Darkrai:** I flew over it every night and never gave it one bad dream. Then one evening it went quiet, all at once, and now nobody knows it was there. _(a hiss)_ If they'd feared it, they'd still be saying its name.
> **Partner:** _(the bell in their paw)_ …Evensong is my town.
> **Darkrai:** _(a long silence)_ …Then say its name. Often. Out loud. You may be the only one left who can.
> **Darkrai:** I don't keep places safe. I keep them talked about. It's ugly. It works.

**Choice `darkrai-verdict`** (doc 13 §8):
- "You're hurting people to do it." (`condemn`)
- "…It kept them here." (`concede`)

Fight. Outro by verdict:
- `condemn`: "Then find a better way. Quickly, before there's another Evensong. I'll keep doing mine until you do."
- `concede`: "Don't say that too loudly. It's worse when somebody agrees."

Read in Act 4: Darkrai keeps the Chasm's gate dark or lit for the descent
(doc 71), and names Evensong there on either side; the Partner remembers
what he said when the lamps come on in Evensong (doc 71 A4-7c). **Writes**
`act3.darkrai`, `darkrai-verdict`.

**A3-5c, "A star, dreaming"** (E, trimmable, optional, The Nightmare, a
side room on floor 6; nothing reads it). Jirachi does **not** wake (owner).
In one room of the dream dungeon, a small star sleeps on a stone, exactly as
it slept on the crossroads stone. It talks in its sleep.

> **Jirachi** _(asleep)_**:** _Fwaah…_ not awake. Just dreaming. Hi.
> **Jirachi** _(asleep)_**:** …Did you wave? I felt a wave.

If the player waves (the emote wheel's wave, or the Partner does it for
them after a few seconds), the star smiles in its sleep and the room's
music comes back. It changes nothing else.

---

## §9 Movement 6: The Sky of Wells

**A3-6a, Hidden Land: Arceus** (S, **core**, key; beat `act3.arceus`; Vow 2).
The summit ruins at night. Arceus is not an oracle (doc 68 §0.1). It is old,
very large, curious, and a little embarrassed by how much people expect of
it. It explains nothing about the plot (doc 13 Act 3).

> **Arceus:** _(a low laugh, like thunder a long way off)_ Oh. Visitors. I wasn't expecting… no, I was. I just didn't expect to be pleased.
> **Arceus:** Sit. Look up. Everyone looks at me. I'm the least interesting thing up here.

The camera tilts up. The night sky is full of lights, and each light, when
the camera is close enough, is the round mouth of a well, lit from inside.

> **Arceus:** Every light is a well somebody leaned over. And every one of them, somebody answered. I didn't make those. That's my favorite thing about them.
> **Arceus:** I count them sometimes. I lose count on purpose. It's nicer not to know the number.
> **Hero:** Did you call me?
> **Arceus:** Me? _(the thunder laugh)_ No. I don't call anybody. People think I do. It's very flattering and completely wrong.
> **Arceus:** You are not my chosen. You are somebody's answer. _(a pause; it thinks about it)_ …I find that better. Chosen is a job. Answered is a friendship.
> **Arceus:** _(one hoof toward a small light, low on the horizon)_ That one's yours. Small. Loud. Still lit.

(Multiplayer canon, doc 13 §9: online, a few of the lights pulse, one for
each answerer who played today; offline, the authored sky, §15.2.)

> **Arceus:** May I ask you something I don't know the answer to? It's a treat, at my age.
> **Arceus:** What are you: the wish, or the one who answered it?

**Vow 2**, through the Vow UI (doc 68 §3.4), the Partner watching:
- "The one who answered it."
- "Both, by now."
- "(Look at {{partner}}.)"

The Partner's reply is doc 13's line, kept whole; only its lead-in reads
the vow:
- "The one who answered it." → "**Partner:** Then answer this. Are you real? …Don't. I know. You're real because I know you. That's how anything is real."
- "Both, by now." → "**Partner:** Both. Yeah. You're real because I know you. That's how anything is real."
- "(Look at {{partner}}.)" → "**Partner:** Don't look at ME. …You're real because I know you. That's how anything is real."

> **Arceus:** _(delighted)_ There. I didn't make that either.
> **Arceus:** One thing more. Show me how you hold on to each other. Gently, please. I'm old.

A brief fight (Testing). The outro is one line: "Mm-hm. Like that." Arceus
lies down on the ruins and watches the sky until the team has gone.
**Writes** `act3.arceus`, Vow 2. The Northern Reach opens by its existing
branch (Hidden Land cleared).

---

## §10 Movement 7: The Road North

**A3-7a, "The Observatory"** (E, **core**, key, the Northern Reach map;
beat `act3.the-road-north`). Team Alakazam's camp in the snow. The map wall:
every map Alakazam has drawn in eleven years, and the big one, with its
blank corner now half filled in. Cubchoo holds one pin. Deino has bitten a
tent pole.

> **Alakazam:** The last road to the place on the map's edge runs under Vast Ice Mountain. The mountain is forgetting itself. Its Refrain was taken.
> **Alakazam:** Someone must hold the mountain still for long enough to read the road off it.
> **Charizard:** Not you.
> **Alakazam:** There is no one else who can hold a mountain.
> **Charizard:** Then nobody holds it. Then we don't GO.
> **Alakazam:** Charizard.
> **Charizard:** Not you. Send someone else. Send ME. I'll sit on it.
> **Tyranitar:** …Boss.
> **Alakazam:** _(the spoon stops turning)_ Two dragons live near here who argued about this for a thousand years. One says the truth is what matters. One says what you believe matters more.
> **Alakazam:** _(to the team)_ Go and ask one. I would like an outside opinion that is not shouted.
> **Charizard:** I'M NOT SHOUTING.
> **Cubchoo:** He's *snf* shouting.

**Choice `north-dragon`** (new ripple): the Dungeon Gate offers both doors;
the one the player enters first is the pick (`reshiram` or `zekrom`). The
other stays as free play.

**A3-7b, Wyvern Hill: Reshiram, or Far Amp Plains: Zekrom** (H, one of them
is required; the Keeper's line table is trimmable to the template, the
dungeon is not). Each gives its side of Team Alakazam's argument, and
neither settles it.

Reshiram (truth). The shipped `tao-embers` quest's truth-ember is here; if
Deino's quest is done, Reshiram notices.

> **Reshiram:** _Fwoooh._ You've come to ask what's true. Good. Most people come to ask what's nice.
> **Partner:** Alakazam wants to hold Vast Ice Mountain still, long enough to read the road to the map's edge off it. Charizard says it will cost him. Which of them is right?
> **Reshiram:** Both of them. That is the trouble with true things. They don't take sides.
> **Reshiram:** Here is what's true. The mountain's Refrain was taken, and it is forgetting itself. Whoever holds it in shape by memory will likely be forgotten along with it. That's small, and sharp, and true.
> **Hero:** Forgotten… the way Nib's name was? The way Evensong was?
> **Reshiram:** The same way. Not a name this time. All of him.
> **Reshiram:** _(a correction, mostly to itself)_ "Likely." Not "certainly." I like to be exact. It's the only kindness I'm good at.
> **Partner:** Then tell him not to. He'd listen to you. He won't listen to Charizard.
> **Reshiram:** I won't tell him anything but what's true. Here is the rest of it: that road runs to wherever the quiet takes things. Everything that was taken is at the end of it.
> **Partner:** _(Teary-Eyed)_ …Evensong. Nib's name. Chime.
> **Reshiram:** Truth is a lamp, not a reason. It shows you the road. It doesn't walk it for you.

Zekrom (ideals).

> **Zekrom:** _Vrrrzzt._ You have come to ask if it's worth it. They all climb up here to ask me that.
> **Partner:** Is it? Alakazam wants to hold Vast Ice Mountain still, long enough to read the road to the map's edge off it. Charizard says the mountain will take him with it.
> **Zekrom:** Let me tell you about worth. Some things are worth more than… no. Wait. Let me start again.
> **Zekrom:** Some things you do because someone must. Even when they cost. Especially when…
> **Hero:** Even if it costs him everything?
> **Zekrom:** _Vrrzzt._ You see? Someone always interrupts. I have never once finished that speech.
> **Zekrom:** Yes. Even then. That road runs to wherever the quiet takes things. Everything that was taken is at the end of it.
> **Partner:** _(Teary-Eyed)_ …Evensong. Nib's name. Chime.
> **Zekrom:** _(quietly, for once)_ …The one who holds the mountain will know it was worth it. That's the only person who has to.

Fight each (Testing). Outro, both: "Go and tell Alakazam what I said, word
for word. He won't like it. His loud friend will like it even less."

**A3-7c, "Charizard goes"** (E, **core**, key, the Observatory, dawn; beat
`act3.charizard-goes`). The second mirror's turn (doc 68 §1). Charizard has
a pack on. It reads `north-dragon` in one line.

> **Charizard:** I'm not staying to watch.
> **Alakazam:** I know.
> **Charizard:** That's it? "I know"? Eleven years, and "I know"?
> **Alakazam:** _(a beat)_ …Thank you for flying me through the night. Every time. Even the times I was heavy.
> **Charizard:** You're ALWAYS heavy. It's the SPOONS.
> **Charizard:** _(reading the pick)_ `reshiram`: The white one said he'd likely go quiet. LIKELY. You heard that? / `zekrom`: The black one said it's worth it. Course it did. It's not the one holding the mountain.
> **Charizard:** _(to Tyranitar)_ Come with me.
> **Tyranitar:** No. Stay.
> **Charizard:** …Yeah. Course you do.
> **Charizard:** _(to the hero; quiet, the only time in the game he isn't loud)_ Don't let him do the brave thing. He's terrible at it. He thinks it's a sentence you finish.

Charizard flies off and does not look back. The camera holds on the tail
flame getting smaller against the dawn until it is gone.

> **Alakazam:** _(to the team)_ …Time to go.

And Alakazam does not leave. Every scene of his has ended with "Time to go."
and a flash. This one ends with him standing still in the snow, beside
Tyranitar, and the team walks away instead.

**A3-7d, Vast Ice Mountain: Kyurem** (H, **core**, key; beat `act3.kyurem`).
The whole mountain is a blizzard-wide graypatch (doc 13 Act 4's first,
kept): the color goes on the second floor, the music on the third, the
footsteps on the fifth. At the summit, Alakazam is already there, sitting
in the snow with his eyes shut, holding the mountain in shape by memory (canon:
Alakazam's brain, IQ 5000). Tyranitar stands beside him. Between the team
and them is Kyurem.

Kyurem is the hollow Keeper (doc 68 §1 outline), and canon gives it exactly
that: Kyurem is what was left over when the first dragon split into Reshiram
and Zekrom.

> **Kyurem:** _(ice cracking)_ …Who. What was I… guarding.
> **Kyurem:** There was a song. This mountain had a song. Something came for it with a chain, and I stayed. I don't know what for. Staying is what I do now.
> **Kyurem:** When the two of them split, I was what was left over. I'm good at being left over.
> **Kyurem:** _(reading `north-dragon`)_ You went to the white one. / You went to the black one. …Did it talk about me? It never talks about me.

Fight (the Grieving mood: the fight is waking it, as with Lugia). Outro:

> **Kyurem:** …I still don't know what I was guarding.
> **Kyurem:** _(turning, slowly, to look at Alakazam in the snow)_ …But I know who. Go on. I'll keep the wind off him.

The mountain does **not** heal. Its Refrain is in the hoard (Act 4).

**A3-7e, "The Map"** (S, **core**, key, act finale; Vast Ice Mountain
summit, straight after A3-7d; beat `act3.map`, then `act3.complete`). Doc 13
Act 7's Alakazam loss, moved here, where it has a mountain to hold.

Staging: the gray blizzard. Alakazam does not open his eyes until his third
line. Gray is creeping up his arms from the snow. (Owner playtest
2026-11-29, as built: music from the first line, World Calamity, the theme
he named the Refrain over in A3-0b, until the map is held out, when Through
the Sea of Time comes in; "no music, wind only" played as the windy
ambience track, which the owner heard as the weak part. The wind is drawn
instead: the dungeon's snow and wind skies over the painting, and gusts.
The gray climbs him in three turns the team reacts to: the hero knows it on
sight, the Partner cannot believe it, then steps toward him, and the hero
remembers Charizard's warning. `act3-north-cutscenes.ts`, `playMap`.)

> **Alakazam:** You're late. That's fine. I have been holding a mountain. It passes the time.
> **Alakazam:** _(the map unrolls itself in the wind in front of him; the blank corner fills in, line by line, in his handwriting)_ Hm. There. That is the road. Under the mountain, along the edge of the world, and down. That is where every line I ever drew was going.
> **Alakazam:** Eleven years I drew where the quiet spreads. I should have drawn where it went. _(a breath)_ I'll put that in the margin.
> **Partner:** Alakazam… your arms. You're going gray. Like the places do.
> **Alakazam:** I hold it by heart, / so as it forgets itself, / it forgets me too.
> **Partner:** Let go of it. Let go of the mountain, we'll go down, it's only a mountain…
> **Alakazam:** It is never only a mountain. Somebody lives on every one of them.
> **Hero:** Then let us hold it with you.
> **Alakazam:** You cannot. Not yet. / You do not know it by heart. / I have drawn it twice.
> **Alakazam:** Tell Charizard he / was right. He will be so loud. / Tell him anyway.
> **Alakazam:** _(opening his eyes; to Tyranitar)_ The spoons are in the blue tent. Not the good ones. You know which.
> **Tyranitar:** Boss.
> **Alakazam:** _(to Tyranitar)_ Thank you for staying. / You always stayed. Now go home. / Feed the birds for me.
> **Tyranitar:** _(Teary-Eyed)_ Boss. Stay.
> **Alakazam:** _(rolling the map; holding it out to the hero)_ Take it. And when you report, full sentences. You know how I feel about

**He is Silenced mid-sentence.** The text box stops typing on "about" and
does not finish. The sprite goes gray from the feet up over two seconds and
is gone. The nameplate on the open box changes to **▯▯▯** (doc 13: the UI
itself grieves). The map drops into the snow. The spoon drops beside it.
One second of total silence (the graypatch tone, then nothing at all).

> **Tyranitar:** …
> **Tyranitar:** Boss.

No answer. The mountain stands: his last hold set it. The hero picks up the
map. Tyranitar picks up the spoon.

> **Partner:** _(Crying)_ He was right there. He was RIGHT there…
> **Hero:** _(the map in your paws)_ Giratina said the remembered are only elsewhere. …So we remember him. Every word. And we take his road.
> **Tyranitar:** _(the spoon in one claw)_ …Time. Go.

(Owner #5072 R58: the scene says what is happening as it happens. The
narration names the gray as the mountain forgetting him with itself, the
Partner sees it on his arms, Alakazam says it in a haiku, and after he is
gone the hero says the word for it, Giratina's "elsewhere", and Tyranitar
says the boss's own last line, which Alakazam never got to.)

The walk down is not played. Cut to the **act card** (doc 68 §3.6) over a
held, slow shot: **Tyranitar walking home alone** across the snowfield
toward the edge of the frame, the spoon in one claw, small birds lifting
off the snow ahead of him. **ACT 3: NOT CHOSEN. CALLED. Complete.** The
three moments listed in small type come from the player's Team Log (the
offer, the stash, the map). Then: "Act 4 is waiting. Talk to Tyranitar in
the square."

**Writes** `act3.map`, `act3.complete`.

### §10.1 After the card (epilogue beats, a small campaign gated on `act3.complete`)

- **Charizard's letter** (A, **core**, the board, the next morning). The
  second mirror's last words (doc 68 §1); Charizard's last *sight* is in Act
  4's return (doc 71). Kind and unfixable:
  > *To whoever reads the board. I heard. I'm not coming back to the team.
  > It was always his team. I'd only stand where he isn't. Look after
  > Tyranitar. He likes birds. He'll say he doesn't. Fly safe. C.*
  >
  > *P.S. (by `north-dragon`)* `reshiram`: *Likely. It said LIKELY.* /
  > `zekrom`: *I hope it was worth it to him. It wasn't to me.*
- **`alakazam-charter`** (A, trimmable; doc 13 §8's ripple, restored as
  optional): the board's charter renewal for "Team Alakazam (3 members)"
  is stamped **OVERDUE**. Persian, at the bank, will take payment "on the
  team's behalf, for a small fee." Pay it (1,000 Poké, `pay`) or leave it
  (`leave`). Read in Act 4's mid-credits.
- **Tyranitar in the square** (the opening of Act 4, doc 71 A4-0a).
- **Chatter** (A): the square has lost its party-post keeper, its roll
  call, a gold-rank team and a little one's name in one act, and the
  townsfolk say so in their own registers (§10.2).

### §10.2 The square through Act 3 (townsfolk woven in)

| Who | What changes, and the line that carries it |
|---|---|
| **Kecleon brothers** | The skip that swapped their counters (A3-0a). Later: "Eighty. …He'd say seventy-five. I'd let him, today." |
| **Zangoose** | Keeps the post (A3-3a on). "One, two… three. Sorry. Three." |
| **Magnemite** | The file grows, then is reclassified: "BZZT. File reclassified: Team Rascal, VOLUNTEERS. This is irregular. BZZT." |
| **Kangaskhan** | Guards the third shelf of the stash. "Mm." |
| **Persian** | Charges storage on the stash, then waives it; sells the OVERDUE charter. |
| **Chansey** | Form 9-L for the Soul Dew; after A3-7e, a blank Form 1-D she won't fill in: "I'm not filing it, dear. It's not final." |
| **Whiscash** | The M shell back (A3-4b). "Half a name. Ho ho." |
| **Pachirisu** | Mochi'd and back (if not trimmed). |
| **Starly** | Starts perching on Tyranitar in Act 4. |
| **Ampharos** | The worst oath (A3-4c); lights a lamp for Alakazam after A3-7e and does not say whose. |

---

## §11 Act 3's sound and light

Ambience is ElevenLabs loops and one-shots (doc 68 §3.3); music is from the
verified R2 manifest (doc 14 §6), confirmed per scene at build time.

| Scene | Time of day | Ambience (new unless marked) | Music |
|---|---|---|---|
| The square skips | stuttering | a clock ticking out of step with itself; a crowd's murmur cut short | the square's theme, skipping (two hard cuts) |
| Halfturn | day | a river running both ways (two water loops panned against each other), a ferry bell | existing calm theme |
| Temporal Tower | dusk-locked | many clocks, none in time; one gear catching | EoS "Temporal Tower"; fight "Dialga's Fight to the Finish!" |
| Spacial Rift | none | a hollow, stretching room tone; distant fabric tearing | EoS "Spacial Rift" |
| The Hour Before | dusk | the town's evening heard through a door: swifts, a bakery shutter, distant voices | "At the End of the Road" (DX) from the first line, then **"Goodnight"** (the evening song; the cue returns in Act 4), cut dead when the door shuts; the opening again under the hold |
| The Long Walk | dusk | high-altitude wind (Act 2), the waystation bell at evening | none |
| The empty post | morning | the square's crowd, unusually quiet | none, then the square's |
| The stash | day | rain dripping off the mill wheel; creaking shelves | "Team Skull" under Sableye, out before the confession |
| Under the waystation bell | night | wind in a bell's mouth; crickets | "The Power of Darkness"; silence for the outro |
| Nib | morning | graypatch room tone (Act 1) | **none** |
| World Abyss | none | a wind blowing backwards (reversed wind loop) | "Through the Sea of Time" (or the template's grief cue) |
| Grief talk | night | crickets (Act 2) | "At the End of the Day" |
| The Nightmare | night | slow sleeping breath in many rooms | the dungeon's own |
| Dark Crater | night | crater rumble, a heartbeat-slow drum of heat | "Dark Crater" (EoS) |
| Hidden Land | night | wind over a high plateau, almost nothing | none until the sky; then "A Wish for Peace", quietly |
| The Observatory | dawn | snow on canvas, a kettle | none |
| Vast Ice Mountain | day, gray | blizzard, ducked; then graypatch tone | cut dead on floor 3 |
| The Map | gray | wind only, then **nothing** for one second | none. The act card plays over wind |

Every Keeper's talk has its own arrival track from its first line since
ticket #5223 (2026-11-29): `BOSS_INTRO_BGM` in `music-registry.ts`, each row
with its reason, in place of the plans above for Temporal Tower, Spacial
Rift, Under the waystation bell, World Abyss, The Nightmare, Dark Crater and
Hidden Land. A solemn Keeper's music still dies as it arrives; the track
comes in as it speaks.

The **bell** stays silent all act. The only bells that ring are Bronzong's
(at dusk and once in the wind), and Chime's Heal Bell in the fight, which
is the wrong bell, on purpose.

---

## §12 Ripples, choices and what reads them

### §12.1 Read in this act (set in Acts 1 and 2)

| Ripple | Set | Read here |
|---|---|---|
| `well-reply` | A2-5d | A3-2a: one of the Partner's three refusal lines |
| `faraway-ember` | A2-1b | A3-2b: Chime does not want the cracked bell ("the other's finished") |
| `rascal-report` | A2-2c | A3-3a (Nib's first line), A3-3b (Magnemite at the door), A3-4c (community service) |
| `latias-home` | A2-2b | A3-3c (the Soul Dew's return) |
| `kecleon-messages` | Act 2 board quest | A3-0a (the brothers' "Same time Thursday?") |
| Chime's guest runs | A2, Northern Range and Sky Tower | A3-3d: Chime quotes what the team said (§14 item 16) |
| Jirachi day 5 (Whiscash's M) | A2 | A3-4b: the shell with the M |
| `shore-side`, `zapdos-quiet`, `mt-blaze-quarrel` | Acts 1–2 | not read again (their arcs closed in Act 2) |

### §12.2 Recorded in this act

| Choice | Where | Options | Read by |
|---|---|---|---|
| `refusal` (new) | A3-2a, the Partner's words | `trade` / `well` / `door` | Act 4: Pecharunt taunts "the old clock offered", and the Partner says their own words back (doc 71) |
| `chime-verdict` (new) | A3-3d | `forgive` / `blame` / `silent` | Act 4 epilogue: the Partner, when Chime returns its bell (doc 71) |
| `nib-nickname` | A3-4a | `keepsake` / `tag` / `hey-you` | town chatter all Act 4; Act 4 epilogue: "You can still call me [nickname]. I liked being that too." |
| `yveltal-question` | A3-4d | `deny` / `admit` / `silent` | A3-4e (the Partner's lead-in); Act 4: Calyrex's vision holds one extra shot, and the Partner's first line after it differs (doc 13 §8) |
| `darkrai-verdict` | A3-5b | `condemn` / `concede` | Act 4: the Chasm's gate dark or lit (doc 68 §2.9) |
| **Vow 2** | A3-6a | `answered` / `both` / `look` | A3-6a (the Partner's lead-in); Act 4: one line of Calyrex's vision (doc 13 §8); Team Log |
| `north-dragon` (new) | A3-7a, the first door taken | `reshiram` / `zekrom` | A3-7c, A3-7d, Charizard's letter |
| `alakazam-charter` (restored, optional) | §10.1 board | `pay` / `leave` | Act 4 mid-credits: Alakazam's line (doc 13 §8) |

Every new choice is class 1 (a line swap, doc 20 §7). None branches the
spine.

---

## §13 Voice sheets: this act's Keepers and bosses

Same rules and columns as doc 68 §2.10. No sound below collides with one in
doc 68's sheet (checked: Lugia's hum, Zapdos's _Kzzt!_, Ho-Oh's _Kshaaa…_,
Raikou's _Grrf._, Entei's smoke, Suicune's water, Kyogre's _Hrooooom…_,
Groudon's _GRAH._, Rayquaza's _Hrrrah._, Latias's trill, Latios's clipped
breath, Jirachi's _Fwaaah…_, Celebi's giggle, Uxie's _Mm._, Mesprit's
_Tee-hee._, Azelf's _Hah._, Mewtwo's _…_, Chime's chime).

| Keeper | Sound | Voice | Want | Habit |
|---|---|---|---|---|
| Dialga | _GRRAAAHN._ (a gear catching) | fussy, precise, a clockmaker | every hour back on its shelf | gives the time to the minute, then complains about it |
| Palkia | _Gyaaah!_ | vain, bored, roomy | more room | measures things in "of you" ("three of you wide") |
| Giratina | _(a roar played backwards)_ | gruff groundskeeper, lonely, fair | for things to arrive in their own time | says good morning to forgotten things by name |
| Cresselia | _Shaaa…_ | soothing night nurse, passive-aggressive | the sleeper to wake | prescribes ("two hours of moonlight, no nightmares") and is cross about Darkrai |
| Darkrai | _Hssss._ | curt, guarded, tender underneath | to be left at the edges | says "Get out." first, and means "stay safe" |
| Arceus | _(a low laugh, like thunder a long way off)_ | curious, gentle, embarrassed by its own size | to be surprised by something it didn't make | counts the lights, loses count on purpose |
| Reshiram | _Fwoooh._ | earnest, exact | the truth said out loud | corrects its own small words ("likely, not certainly") |
| Zekrom | _Vrrrzzt._ | grand, idealistic, interrupts itself | something worth believing in | starts the speech, never finishes it |
| Kyurem | _(ice cracking)_ | hollow, slow, loses the thread | to remember what it was guarding | asks "What was I…" and doesn't finish |
| Phione (optional) | _Fi-fi!_ | a toddler with a wave machine | more waves | adds a wave to every answer (its shipped `add-waves` boss script) |
| Regigigas (optional) | _(gears grinding awake)_ | waking giant, two words a line | to finish waking | says the dot-script aloud: "THREE. TOGETHER." |
| Shaymin (optional) | _(a squeak and a flower popping open)_ | prim, grateful, bossy | to be thanked properly | gives flowers and expects a thank-you note |

| Boss (not a Keeper) | Sound | Voice | Want | Habit |
|---|---|---|---|---|
| Chime (revealed) | _(a soft chime, only when nervous; it chimes through the whole fight)_ | warm, then flat when the chain pulls | to be forgiven, and to be quiet | counts heads aloud ("One, two. Good.") |
| Sableye | _Kekeke._ | smug, gruff, decent underneath | shiny things, and to never be a monster | holds anything shiny one second too long |
| Zangoose | _(none; it says "Sorry.")_ | earnest, loyal to a fault | to keep a promise | apologizes, then corrects the count |
| Nib / ▯▯▯ | _(a giggle like a rattle)_ | small, watchful, brave | its name, and everybody's to stay put | labels things |
| Corsola, Wingull, Pachirisu (mochi-bound) | their own, flattened | their own lines, emptied out | "for someone" | repeat their last phrase twice |

---

## §14 What Act 3 needs built (beyond Act 2's list, doc 68 §3.2)

1. **`act3.campaign.ts`**, gated on `act2.complete`, with the movement gates
   in §1 and `key: true` on every key scene; and a small **Act 3 epilogue
   campaign** gated on `act3.complete` for §10.1 (the same split Act 2 needs
   for its epilogue, `act2.campaign.ts`).
2. **Region maps**: **Halfturn** (core) and **the Observatory**
   (trimmable), as `DistrictScene` descriptors and Zosma world rooms (doc 68
   §5), with region icons (doc 69): an hourglass that turns for Halfturn, a
   telescope that sweeps for the Riven Hours' neighbor.
3. **Square time stutter**: a scripted override of the day/night clock for a
   few seconds (the grade jumps), a lantern prop that toggles, and a
   two-station position swap (the Kecleon counters) with a shake. Turned off
   by `act3.offer`.
4. **The door of dusk** (A3-2a): a lit doorway prop over the arena, through
   which a still painting of the Partner's town at dusk is seen (the same
   painting Act 4's town map needs, doc 71; fallback: a silhouette skyline
   and the tower, in black and amber). Palkia's arrival from the title
   screen's animation set if it has one; otherwise a flash and a wipe.
5. **Choice in the Partner's voice**: the choice UI with the Partner's
   portrait and nameplate on the prompt (A3-2a). Small change to
   `StoryTextDialog`'s choice mode.
6. **Party post keeper swap by beat**: Chime to Zangoose from
   `act3.empty-post`, back to Chime at Act 4's epilogue beat; per-client,
   Play Together untouched (doc 68 §1.1).
7. **The hideout set and the stash panel**: the Act 2 chase floor's tiles by
   day, shelves, and a list panel of labeled keepsakes (portrait + label).
   A3-4b's return jobs are ordinary board missions with the label as text.
8. **Chime as a boss**: a non-legendary boss scene on the Skyreach
   waystation map (or a one-room arena with that map's painting), with a
   chain-glow overlay; Chime's moveset includes Heal Bell.
9. **The name glyph**: nameplates that render **▯▯▯** for a Silenced
   character (Nib, Alakazam), and `{{nib}}` as an interpolation param drawn
   from the `nib-nickname` choice, so every later line uses the nickname.
10. **Mid-run mini-boss injection** (§8.1): the A1-5 room-injection hook
    (`dungeon+floor → event`) extended to spawn a named boss with a chain
    overlay, and a freed heal beat on its defeat.
11. **Inverted graypatch** (Giratina): a palette inversion over the arena, a
    90° and a 180° camera rotation (the fight flips back on the last hit),
    and hanging props on nothing (kite, teapot, swing, lantern, the door).
12. **The sky of wells** (Arceus): a night-sky layer of lit well mouths; one
    marked "yours"; online, a handful pulse (a cosmetic count from the
    server, doc 20 §6's "chorus"); offline, the authored sky.
13. **Vow UI reuse** for Vow 2 (doc 68 §3.4); the Team Log story page gains
    "What you said on the mountain of wells".
14. **Silenced mid-sentence** (A3-7e): the typewriter stops mid-line on a
    cue, the box stays open, the nameplate swaps to ▯▯▯, the sprite grays
    and fades. Then an **act card over a moving shot** (Tyranitar walking),
    not a held frame (doc 68 §3.6 assumed a held frame).
15. **Board**: Charizard's letter (a notice with a choice-read P.S.), the
    OVERDUE charter (a notice with a pay action at Persian's bank), the
    Wingull twins' gossip notices.
16. **Act 2 dependency**: Chime's two Act 2 guest runs must each end with
    one line from the team to Chime, which A3-3d quotes. Proposed (Act 2's
    playout leaves them unwritten): Northern Range, the Partner: "You're the
    best roll-caller in the world, you know that?"; Sky Tower, the hero:
    "You don't have to fix everything, Chime." If Act 2 ships other words,
    A3-3d quotes those.
17. **Quest board**: the shipped `temporal-echo`, `nightmare-patient` and
    `tao-embers` quests stay, now with homes in this act (Halfturn, The
    Nightmare, the Observatory). No lake-trio-style rewrite needed: none of
    them spends a Keeper's voice early.
18. **Sound** (ElevenLabs, doc 68 §3.3): out-of-step clocks, a river both
    ways, fabric tearing, a backwards wind, many sleepers breathing, crater
    rumble, plateau wind, snow on canvas with a kettle, a blizzard loop, and
    the town's evening through a door (swifts, a shutter, voices).
19. **Recruitment** (doc 68 §6): every Act 3 Keeper uses the approved
    formula on revisit; each with a revisit scene adds one recognition line
    when it asks to join. Chime and Team Rascal are not recruitable.


### §14.1 Part 1 as built: what is still owed (2026-11-03; what is left is under Open items)

Movements 0 to 3 are built (§19). Where a map is missing they are staged
on the square or over a painting of the place (`STORY_BACKDROPS`, doc 68
§3.2; all fifteen paintings on the CDN since 2026-11-18, so none of the
beats below plays over plain black any more). Owed, for part 2 or an art
pass:

- **Halfturn map** (item 2): Halfturn has had a walkable region map since
  the art pass (`HalfturnScene`, doc 68 §3.2). Since 2026-12-13 A3-1a is
  told on it: the square, where the beat is still raised, hands it to the
  village through the R85 hand-off (`region-story-handoff.ts`,
  `halfturn-region-cutscene.ts`), which plays it at noon, records the beat
  and sends the player back to where they stood. The pair stand on the
  jetty with Lapras beside it, then walk up to the sundial, where Hoothoot
  and Slowpoke turn to them. The square tells it over the `halfturn`
  painting only while the village's own painting will not load.
- **Square stutter** (item 3): A3-0a plays a scripted tint flicker and two
  shakes. The two Kecleon keepers swap counters for the brothers' lines
  (2026-11-29: twins on each other's posts, the stations' own keepers
  hidden, one night flicker each way, `SKIPS_SWAP` in
  `act3-square-cutscenes.ts`), and the pond lantern is narrated. The rare
  repeat stutter is built since 2026-12-14 (#6494): from A3-0a until A3-2a
  writes `act3.offer`, each square visit rolls once whether it gets one
  (`square-stutter.ts`, `BALANCE.squareStutter`: a 0.3 chance, fired 8 to
  40 seconds after entry). It is A3-0a's opening cut short
  (`square-stutter-look.ts`): the grade jumps to dusk, dawn and night, 180
  ms each with 80 ms of the square's own light between, and one light
  rumble as it starts; under reduced motion, one held dusk grade for the
  same span and no rumble. The repeat leaves the counters and the lantern
  alone: those stay A3-0a's.
- **Door of dusk** (item 4) **and the summit set**: built 2026-12-16
  (#6733). The set is painted and collision-mapped since 2026-12-15
  (#6731, `feature/set/temporal-summit.png`, on the CDN;
  `public/maps/set-temporal-summit.json` with the door, Dialga, Palkia, the
  pair and the stair's top as points; `docs/reference/story-sets/`). The
  square, where the beat is still raised, hands A3-2a to
  `TemporalSummitScene` (R85, a region scene with no region,
  `region/story-sets.ts`) with the well's reply, and the set tells it
  (`region/summit-set-cutscene.ts`) at dusk (`lightScene`): the door of
  dusk (`Door_Dusk.None`) stands shut on the clock face with Dialga beside
  it on the rim, the pair come up the stair to their marks before it, and
  Palkia fades in on the rim's other side on "Then the air folds" (a fade
  on the map: the painting's fold below is the painting's alone, and the
  title screen has no Palkia to borrow). When the door opens its amber
  light comes up over the grade (`mapLamp`) and the `partner-town-dusk`
  painting fades up with it, cropped to the door's opening and seen only
  there (`doorwayView`). For the visit Dialga turns to the pair, they walk
  to the door and fade into its light while the Partner shows the hero
  Evensong, and on the last line they come back out to their marks. In the
  four seconds of silence the Partner walks up to the threshold for the
  refusal, then pushes the door shut: its light goes out and the town with
  it, and at the end the Partner walks past the hero down the stair. The
  scene resolves with the refusal, which the set saves before the beat
  (`RegionScene.tellRegionStory`, as A3-4a's nickname), and sends the
  player back to where they stood. Under reduced motion nobody walks or
  fades and the camera cuts. The score is the beat's own from the first
  line ("At the End of the Road", `story-score.config.ts`); the tower plays
  the evening song ("Goodnight") as the door opens, it stops mid-phrase as
  the door shuts, and the opening comes back under the hold.
  The square keeps the painted telling for when the set's painting will not
  load: over the `door-of-dusk` painting (the door is painted in) with an
  amber flare, and Palkia arriving by a fold (#6494): on "Then the air
  folds" a pale flash goes over the painting and Palkia opens out of a
  vertical seam at its mark, from no width to its own
  (`PaintingCast.enter`'s `arrive: 'fold'`, timings in `PAINTING_FOLD`).
  The flash peaks at 0.25 of a pale violet-white, once, well under the
  door's own flare (WCAG 2.3.1); under reduced motion Palkia is cut onto its
  mark with no flash. Every other painting entrance still fades in.
- **Choice in the Partner's voice** (item 5): built with the existing choice
  box, the Partner as the prompt's speaker (portrait and name).
- **Hideout set and stash panel** (item 7): built 2026-12-15 (#6732, the
  panel #6730). The set is painted and collision-mapped (#6731,
  `feature/set/hideout.png`, `public/maps/set-hideout.json`: the door, the
  three shelf labels, the Partner's cushion and Nib's perch on the top shelf
  as points; `docs/reference/story-sets/`). The square, where both beats are
  still raised, hands A3-3b and A3-4a to `HideoutSetScene` through the R85
  hand-off (`region-story-handoff.ts`, `hideout-set-cutscenes.ts`), as it
  hands A3-1a to Halfturn. The set is a region scene with no region behind
  it (`region/story-sets.ts`): the gate's Visit never offers it, it has no
  board, trailhead or Spring, and only the hand-off and the dev
  `enterRegion` hook reach it. Both play by day, with no grade:
  - A3-3b carries `rascal-report` in the hand-off. The pair come in by the
    door with the whole room in view; Sableye and Zangoose go to the
    shelves, and the camera goes to each label as the narrator reads it
    (Latias's jar, Whiscash's shell, the music box, the Partner's cushion),
    with the labels' panel up beside it. Sableye fetches the bell off the
    cushion and hands it back, the gang stands together for "You stole it",
    and on `report` Magnemite floats in the doorway and everyone turns to it.
  - A3-4a: Nib on its perch on the top shelf, Sableye and Zangoose below it,
    the pair in from the door. A graypatch gray comes up over the set, holds
    and goes (`HIDEOUT_GRAYPATCH`), and the buyer's shadow shows between the
    far shelves in it and is gone. The panel is up for Nib's look along the
    shelves, the Partner walks over and sits under the shelf, and the scene
    resolves with `nib-nickname`, which the set records before the beat, as
    the square does (`RegionScene.tellRegionStory` records a scene's choice
    since then; the summit set reuses it for A3-2a's refusal).
  - Under reduced motion nobody walks and the camera cuts. Each sends the
    player back to where they stood.

  The set's painting waits on its upload (it is on `PENDING_UPLOAD`, staged
  in `docs/reference/story-sets/`; Open items). Until it answers on the CDN,
  the square tells both over the `hideout` painting, as before the set. There
  the labels are narrated lines and, since 2026-12-14, a panel too
  (`StashLabelsOverlayComponent`, rows from `stash-labels.ts`): four paper
  tags, a face and the label each (Latias, Whiscash, none for the old dear
  on Canal Street, the Partner in their own coat). A3-3b puts it up for the
  labels block and singles out each tag as its line is read; A3-4a shows it
  for Nib's look along the shelves. Over the painting the camera does not
  pan: the panel stands in for the pan.
- **Chime as a boss** (item 8): a one-floor story run (`skyreach-bell`, Sky
  Tower's tileset) ends in Chime's Keeper scene. Since 2026-12-14 (#6494)
  Chime fights on its chain of light and rings Heal Bell, both read off its
  crew row in `story-runs.config.ts`. The chain the Keeper scene draws in
  its intro stays taut on the live Chime from a point out of sight above
  (`chain: { from: 'up' }`, `boss-fight-chain.ts`, mounted by
  `BossFloor.mountFightChain`) until the outro binds its own, and a
  same-floor rebuild binds the rebuilt body. Its kit is
  `CHIME_BELL_MOVES` (Heal Bell, Extrasensory, Astonish, Yawn: Chimecho's
  own learnset, under the run's boss BP cap), and the boss AI's team cure
  already reaches for Heal Bell. The chain is each client's own drawing:
  nothing goes on the wire.
- **Name glyph** (item 9): `▯▯▯` is A3-4a's nameplate. `{{nib}}` is built as
  `StoryScript.with({ nib })`, used inside A3-4a only, and `nibNameplate()`
  exists, but nothing injects `{{nib}}` into later scripts or chatter yet.
- **Mid-run mini-boss injection** (item 10): not built, so Corsola (§8.1) is
  the planned beat `act3.corsola-bound`. A3-0c's notice runs until Palkia.
- **Long Walk banner** (§15.3): built 2026-11-18. The director only nudges a
  playable beat, so the Set Out gate reads `StoryDirectorService.clockNudge()`
  instead and shows it as a banner under its title line (see Part 2 below).
- **The party post back to Chime**: `party-post-keeper.ts` returns the post
  at `epilogue.post` (doc 71). Chime's two Act 1 chatter rows are gated
  `notBeats: ['act3.empty-post']`; Act 4 must let them back.
- **Magnemite's reclassified file** and Ampharos's lamp (§10.2) have no hub
  cast row, so they are not written.

**Part 2 (Movements 4 to 7, 2026-11-03): settled from the list above, and still owed.**

Settled:

- **Name glyph**: `{{nib}}` is global. `StoryStateService.storyParams()` gives
  it to every story script (`buildStoryScript`, `buildLeaderStandInScript`,
  `buildDungeonStoryScript`) and to the square's chatter
  (`nib-name.ts`: the nickname, or "Nib" before A3-4a). Nib's later lines
  use the `▯ <nickname>` nameplate.
- **Long Walk banner** (built 2026-11-18; the time since 2026-12-25, after a
  player waited for it at the wrong hour): `StoryDirectorService.clockNudge()`
  answers for a built, unplayed beat whose gate passes and whose clock holds
  it or has just let it in. The Set Out gate
  (`SetOutDialogComponent.loadClockNudge`) shows one line under the header's
  title line, offline too:
  - held: `heldNudgeKey`, "{{partner}} wants to walk at sunset. Come back to
    the square after {{time}} (your time)." `{{time}}` is `clockOpensAt`
    (`story-clock-opens.ts`): the instant the clock's own rule turns true,
    worked out from the stored day and New York's zone rules, written with its
    date in the player's zone (`formatLocalDateTime`);
  - open: `nudgeKey`, "{{partner}} wants to walk now. The sun is setting: go
    to the square." The scene starts on ENTERING the square, so a player who
    is standing in it is told to step out and back in instead.

  Act 2's festival and Act 4's walk use the same two keys. The line takes the
  story's params (`{{player}}`, `{{partner}}`, `{{nib}}`). It sits in a
  `role="status"` region that is always rendered and starts empty, so a
  screen reader announces it once, politely. The beat is read once, when the
  gate opens; dusk arriving while it stays open turns the line over.
- **The party post back to Chime**: Chime's two chatter rows use a new
  `away: { from, until }` condition (`act3.empty-post` to `epilogue.post`),
  so they come back at Act 4's beat without an edit.
- **Magnemite's file**: a board notice (`act3-magnemite-file`) after A3-4a.
  **Ampharos's lamp**: Ampharos has a hub cast row (`guild`); a chatter line
  after A3-7e.

- **Mid-run mini-boss injection** (item 10, built last, 2026-11-03): a beat
  whose home is one floor of a run is staged on that floor
  (`story-floor-encounters.config.ts`, `features/dungeon/scenes/floor-encounter.ts`).
  Corsola, the Wingull twin and Pachirisu (§8.1) are mini-bosses beside the
  stairs; A3-0c's notice now ends at Corsola's freeing or Palkia, and the
  twins' notices and Pachirisu's "mochi'd" townsfolk line are in. Still
  trimmable, never required. No chain-glow overlay (narrated, as Chime's).
- **A3-5c, the star dreaming** (built with it): a display-only sleeper beside
  the stairs of The Nightmare floor 6, waved at with any emote or by the
  Partner. Never required.

Still owed after part 2, each staged on the square or over a painting then, and how each stands now:

- **Inverted graypatch** (item 11): built 2026-12-14 (#6727). Since art pass 2 (2026-11-04) the
  intro plays over the `inverted-world` painting (doc 68 §3.2), the door
  hanging in it: wired in `GIRATINA_FIRST` (`{ black: true, backdrop:
  'inverted-world' }`), and on the CDN since 2026-11-18. Since 2026-12-14
  the fight itself is turned and inverted (`inverted-arena.ts`, its row in
  `inverted-arena.config.ts`), mounted by `BossFloor` once the intro has
  ended, on a first visit and a revisit alike: a violet floor in dark
  inverted walls with a pale gold line round it, painted over the tiles
  (`arena-paint.ts`), the fighters in their own colors (owner 2026-12-24,
  version C of `docs/design/previews/giratina-arena/README.md`; until then
  a camera ColorMatrix turned the whole picture negative, fighters and
  shadows too), the view turned 90° at two thirds of Giratina's HP and 180°
  at one third with the fighters upright in it (`view-turn.ts`), turning
  back to 0° on the last hit, and the paper lanterns and the door
  (`Lantern_Paper.None`, `Door_Dusk.None`) hanging in the walls' dark,
  swinging slowly. Since 2026-12-16 all five props the intro names hang
  there: the kite and the teapot from the furniture pack's objects sheet
  as the lantern is (furniture `Toys_Kite`, `Extra_Teapot`), and the swing
  (`Swing_Rope.None`, painted for the arena from
  `docs/art/orders/2026-12-16-inverted-arena-swing.md`), every prop's
  whole drawn extent off the room and its one-tile wall. The direction
  pressed turns with the view, so "up" walks up the screen
  (`DungeonPlayer.setViewQuarterTurns`). Under Reduce motion the view
  never turns and the props hang still; only the colors change. Each
  client turns its own view from its own board's HP: nothing goes on the
  wire.
- **Sky of wells** (item 12): built 2026-12-14 (#6728, the pulses #6729). A layer drawn in code
  (`features/dungeon/scenes/sky-of-wells.ts`), raised in Arceus's scene by
  a block-local `{ sky }` direction: `wells` on the narrator's "The night
  sky over the ruins is full of lights" (the night comes down from above
  over the top of the view, under the cast), `yours` on Arceus's "That
  one's yours" (a small light low on the horizon pulses brighter), `away`
  before Arceus steps forward to ask the vow. The wells are placed from a
  fixed seed, so every client and every visit draws the same authored sky,
  offline and online (§15.2). Under Reduce motion the sky is cut in and
  out, with no pan, flicker or pulse. A pack made from the scene drops the
  direction and reports it (doc 90 §1.6). Online, a few of the other
  lights pulse (§9, doc 13 §9): the count is the players playing now (`GET
  /api/pmd/population`'s `online`, polled only by a floor that raises the
  sky, until the scene ends: `BossFloor`'s `skyPulses`), capped at
  `BALANCE.skyOfWellsMaxPulses` (7). The count picks the first wells of
  the layout's own `pulseOrder`, so the same count lights the same wells
  on every client; the player's own light never pulses (it is marked
  instead), and a count that is zero or unknown (offline, api-time could
  not count, a build with no server) leaves the authored sky. Under Reduce
  motion an online well is a steady glow halfway to its pulse's peak. It
  is cosmetic: no gate, no beat, nothing on the wire. Doc 13 asks for one
  light per answerer who played today: since 2026-12-16 (#6909) the sky
  reads api-time's `playedToday`, and the players online now stand in only
  when it cannot count. The
  `sky-of-wells` painting (gray daytime wells, not the night of lit well
  mouths the line describes) left `STORY_BACKDROPS` on 2026-11-29 and stays
  out; the CDN still serves it.
- **Vow UI** (item 13, #6487, done 2026-12-14): Vow 2 is a Keeper choice
  (`vow-2`), as Vow 1 is, asked on the Vow page (`vow: true`,
  `story-vow-page.ts`, beside the story box), the Partner watching. It is
  still the party's vote. The pen is a stand-in, the text crawl's blip
  (`vowPen`), until the real one is generated (Open items, "The Vow
  pen's sound").
- **Observatory map** (item 2): **since art pass 2 (2026-11-04)** the
  Observatory is a walkable region map (`ObservatoryScene`, the Northern
  Reach's Visit; `feature/region/observatory.png`, drawn after the A3-7a
  backdrop) with Cubchoo at the map wall and Deino at the fire. Since
  2026-12-13 A3-7a and A3-7c are told on it through the R85 hand-off
  (`observatory-region-cutscenes.ts`): the team round the fire, Alakazam
  and Tyranitar by the telescope and Charizard across from them under the
  map wall. A3-7a by day, the pair walking in by the west path; A3-7c at
  dawn (`lightScene`), the pair already at the fire, Charizard rising over
  it and flying off the top of the map, the pair walking away west on the
  last line. The square records `north-dragon` before it hands A3-7c over
  with the dragon. Each plays over the `observatory` painting on the square
  only while the camp's own painting will not load. The same day the map's
  fence colliders were trimmed to the drawn fence: they left a gap exactly
  one walker wide between the fence and the tent, and nobody could get past
  the west path's pocket into the camp.
- **The summit** (A3-7d, A3-7e): both scenes draw `SUMMIT_BACKDROP`
  (`summit-staging.ts`) with Alakazam and Tyranitar on its snow. Until
  2026-11-29 that was the `sky-of-wells` painting, wells hanging in gray
  cloud with no ground, which the owner read as "floating buildings". The
  summit has its own painting since then, `vast-ice-summit` (the owner's
  pick: a snow ledge over a sea of cloud, rocks at both sides), on the CDN
  since 2026-11-30 (the Observatory's snowfield stood in for it until the
  upload). A3-7e plays on the next square entry
  in a drawn blizzard (`summit-blizzard.ts`). "Silenced mid-sentence" (item
  14) is a real cut since 2026-12-14 (#6494): Alakazam's last line
  (`story.act3.map.8`, "…how I feel about") types to "about" and stops for
  good, the box stays open, and in that same box the nameplate turns to
  ▯▯▯ and his face goes gray and dim (`SceneLine.cutOff`, read by
  `StoryTextDialogComponent`). The ▼ never shows, since the line did not
  finish; a press reads on (during the crawl it brings the cut at once),
  and the new name is announced as any speaker change is. The ▯▯▯ name is
  the cue that is not color (WCAG 1.4.1). Then the gray takes him from the
  feet up (`GrayDrain`) and he fades. The act card is over a moving shot
  since 2026-12-15 (#6780): it opens as Tyranitar starts walking home,
  over the summit painting in its blizzard, and the painting stays up
  until the card closes (`playMap`'s `actCard`, which the square hands it).
  A reader who outlasts the walk keeps the falling snow behind the card,
  never the square. Under reduced motion it is a still frame of the summit,
  Tyranitar already gone from his mark.
- **Board** (item 15): the mechanism is built (#6490): a notice may carry
  one `action` (`read` or `pay`, `board-notices.ts`), a button that hands
  the board to a board-home beat through the wrongness note's handoff, its
  scene registered in `BOARD_BEAT_SCENES`. A pay notice says the fee is paid
  at the counter it names; the beat's scene takes it. Where the beat plays
  is decided (owner, 2026-12-14, #6490): the board closes and runs the
  registered scene, and a beat that needs a staged cast hands over to the
  square from that scene, never by a second path. Both §10.1 beats use it
  since 2026-12-14: their home is the board (`act3-epilogue.campaign.ts`,
  `pushAt: []`, so a square entry pushes neither), and each is a notice
  pinned only while its beat is due. Charizard's letter is a `read` notice
  from the morning after the card; the charter, an OVERDUE notice "payable
  at Persian's bank", is a `pay` notice once the letter is read. Their
  buttons play the square's own scenes unchanged
  (`provideSquareBoardScenes`, `HubWorldScene.playBoardBeat`): the letter
  at the board, its P.S. read by `north-dragon`, and the charter at
  Persian's bank, whose pay or leave, `spendMoney` and `alakazam-charter`
  stay in that scene. A board opened anywhere but the square pins the
  notices without their buttons. With no push, the Team Log's next line
  names the board (`story.square.log.story.next.board`).
- **Return jobs** (A3-4b): four story quests on the square's board since
  2026-12-15 (#6490), posted from A3-4a (`story-quests.ts`, the `return-*`
  quests). The job text is Nib's label, in `{{nib}}`'s hand: a ribbon to
  Azurill (Tiny Woods), a kite string to a Wingull who says it is not theirs
  (Sky Tower), the good teacup to Spinda (Foggy Forest), and Whiscash's M
  shell (Wish Cave), which is posted once the other three are claimed. Each
  is a `deliver-item` job. That mission finds its target in the leader's bag,
  so each keepsake is an item row (`KEEPSAKE_ITEMS`, category `key`: never
  sold, shelved, dropped as loot, traded or vaulted), handed over when the
  job is accepted, one per acceptance, and not to a save that still holds
  one. Each claim's outro is the owner's one-line payoff, read in the reward
  scene. The shell's outro is the montage's shell and pond lines, and its
  claim records `act3.return-to-sender` (`setsBeat`), so the chatter and Act
  4 read the beat as before. The beat's home is the board, never pushed, so
  the square plays nothing; it stays trimmable and excludes nothing, so an
  untaken job holds up no other beat and not the act. A save whose square
  already played the montage is never offered the jobs (`notBeat`). The
  reward scene takes lines only, so the pond staging went with the montage.
- **Quick Chat, sound** (items 17, 18): no new sound; the blizzard, wind and
  backwards roar are text.

**Behavior (decided): the Keeper staging (#6494, 2026-12-14)**

- The square's repeat stutter is presentation, rolled per client from
  `Math.random`, never the gameplay stream, and nothing about it goes on
  the wire: two players in one square may see it at different times, or
  only one of them. It fires at most once a visit and never during a
  scene. If a cutscene, a dialog, the menu or a focused field holds the
  screen when it is due, that visit's stutter is skipped, not queued.
  The story is read again when it is due, so a visit in which A3-2a has
  just played gets none.
- Palkia's fold is the one `fold` entrance. Every other painting entrance
  keeps its fade, and reduced motion cuts every one of them.
- Chime's chain and kit come from its story crew row (`chain`, `moves`),
  so only the Skyreach run has them. The chain is local to each client's
  board and goes on the wire as nothing; a party fights the same Chime
  because the kit is in the shared config.
- A line cut off (`StoryLine.cutOff`) keeps its box: the cut is a change
  of speaker in place, not a new line, so Alakazam's unfinished line is
  said once (the second box under ▯▯▯ is gone).

---

## §15 Multiplayer and offline

### §15.1 Multiplayer (doc 68 §3.8)

- **The host's save drives the scene**; guests witness key scenes and get
  them marked `witnessed`. Choices are asked on each player's own save
  (A3-2a's refusal, `chime-verdict`, `nib-nickname`, `yveltal-question`,
  `darkrai-verdict`, Vow 2, `north-dragon`).
- **A3-2a, the refusal, is a personal scene.** A guest who witnesses another
  player's Partner refuse Dialga has not refused anything. Recommendation
  (§17 Q2, shared with Act 4): the refusal, and Act 4's Calyrex vision and
  farewell, are **personal key scenes**: witnessing one as a guest is a
  replay or a preview, and the act gate for that player needs it played on
  their own save. Everything else in the act counts when witnessed.
- **The party post is per-client.** In a party where one player is before
  A3-3a and another after it, each sees their own keeper (Chime or
  Zangoose) at the post, and the post works the same for both.
- **Mid-run mini-bosses** are ordinary bosses to the host-authoritative
  combat (doc 55); the freed line plays on every client.
- **The Long Walk's dusk** (A3-2b) reads each player's own clock; it is a
  hub scene, not a party scene.

### §15.2 Offline

Everything in this act is local except two cosmetic touches with authored
defaults: the sky of wells (the authored sky) and the Riven Hours' world
room (Halfturn plays as a solo map, as every district does offline). No
gate reads a server-only source.

### §15.3 The real-time wait

Kept (doc 68 §3.7, wait 2; owner, 2026-12-19, #5072): **The
Long Walk plays at the next dusk** on the game's day/night cycle, server
clock with the local fallback (the same `ServerClock` and `source: 'local'`
as Jirachi's Week). At most a few hours. The Dungeon Gate's banner meanwhile
says when, in the player's own time (Part 2 above). Movements 5 and the free-play
dungeons stay open, so nobody waits with nothing to do. The Team Log's
Story page says "Next: the story picks up at dusk." and the same time while
the wait holds.

---

## §16 Core and trimmable

| Scene | Tier | Core or trimmable |
|---|---|---|
| A3-0a The square skips | E | trimmable |
| A3-0b The Refrain | E | **core** |
| A3-0c Corsola has stopped selling | A | trimmable |
| A3-1a Halfturn | E | trimmable (the map itself is core, the first-visit scene is not) |
| A3-1b Dialga | H | **core** |
| A3-1c Palkia | H | **core** |
| A3-2a The Hour Before | S | **core** |
| A3-2b The Long Walk | E | **core** |
| A3-3a The empty post | E | **core** |
| A3-3b The stash | S | **core** |
| A3-3c The Soul Dew | E | trimmable |
| A3-3d Under the waystation bell | S | **core** |
| A3-4a Nib | E | **core** |
| A3-4b Return to sender | Q | trimmable |
| A3-4c The worst oath | E | trimmable |
| A3-4d Giratina | S | **core** |
| A3-4e The grief talk | E | **core** |
| §8.1 Mochi-bound mini-bosses | H×3 | trimmable (as a set; Corsola first if one survives) |
| A3-5a Cresselia | H | trimmable (template) |
| A3-5b Darkrai | S | trimmable (to H: the choice and four lines survive) |
| A3-5c A star, dreaming | E | trimmable |
| A3-6a Arceus | S | **core** |
| A3-7a The Observatory | E | **core** (the map is trimmable; the scene can play on a fixed set) |
| A3-7b Reshiram or Zekrom | H | trimmable (template; the dungeon stays required) |
| A3-7c Charizard goes | E | **core** |
| A3-7d Kyurem | H | **core** |
| A3-7e The Map | S | **core** |
| §10.1 Charizard's letter | A | **core** |
| §10.1 OVERDUE charter | A | trimmable |

**Trimmed version (core only).** Alakazam names the Refrain and points east.
Dialga and Palkia each hold half of a town that will not finish leaving;
at the top of the tower Dialga offers the hour back and the Partner shuts
the door. At dusk the Partner hands the bell to Chime. The post is empty in
the morning; Zangoose holds the slips; Nib takes the team to the stash,
Sableye gives the bell back and names Chime; Chime is fought under the
waystation bell and pulled away by its chain. Nib loses its name guarding
the labels. Giratina shows the Partner their own front door and asks the
hero who they no longer remember; that night, "Then I'll remember for you
that you're sad about it." The Nightmare and Dark Crater play their
templates (Darkrai keeps its choice). Arceus shows the sky of wells and asks
the second vow. At the Observatory, Charizard says "Not you", visits a
dragon by template, and leaves at dawn; Kyurem wakes; Alakazam hands over
the map and is Silenced mid-sentence; Tyranitar walks home alone. **8
required dungeons; 17 core scenes (6 S, 7 E, 3 H, 1 A) of the full act's
29.** Every Act 4 reader still has its flag (Darkrai's choice survives
the trim to H; `alakazam-charter` defaults to `leave`).

---

## §17 Questions for the owner: answered 2026-11-03

The owner took every recommendation: (1) the refusal is **the Partner's
words**, chosen by the player; (2) personal key scenes count for a guest
**only on the guest's own save**, with the witnessed copy offered as a
replay; (3) **Chime told its master when the town would be home**, with "I
thought it wanted to listen to them" kept exactly.


1. **Whose words is the refusal?** Doc 68 §0.1 records "Act 3's refusal is
   the Partner's (the player chooses how they say it)", and doc 68's outline
   read that as "the player chooses how the hero answers". This playout
   takes the first reading literally: the player picks **the Partner's**
   words, from a choice box with the Partner's portrait, and the hero says
   nothing. **Recommendation: the Partner's words.** It is the one moment
   the player speaks *as* the Partner, which makes it theirs to give up;
   the hero's silence is the respect. (If the owner meant the hero's reply,
   it is a two-line change: the Partner says the doc 68 line, and the same
   three options become the hero's answer.)
2. **Personal key scenes in multiplayer.** Should the refusal (and Act 4's
   Calyrex vision and farewell) count for a guest only when played on the
   guest's own save? **Recommendation: yes**, with the witnessed copy
   offered as a replay later. Everything else keeps doc 68 §3.8's rule.
3. **Chime's part in the Partner's town.** This playout has Chime, as the
   town's tower-voice, tell its new master when everyone would be home at
   once, not knowing what it was for. It makes the betrayal the
   Explorers-of-Sky size the owner asked for, and makes the Partner's Act 4
   acceptance of Chime's bell an act of letting go. It is darker than doc
   68 §1.1 required. **Recommendation: keep it**, with the line "I thought
   it wanted to listen to them" kept exactly, so Chime is complicit and not
   cruel.

---

## §18 Continuity self-check

Every setup from Acts 1 and 2 that Act 3 touches, and where it pays off.
Act 4's payoffs are in doc 71 §18.

| Setup | Where it was set | Where it pays off |
|---|---|---|
| The bell (silent, carried) | A1-6, all of Act 2 | A3-2b given to Chime; A3-3b given back by Sableye; still silent all act (§11). Rings in Act 4 at the farewell |
| "Someone small's" bell (`bell-response`) | A1-6, A2-5d | A3-2a ("Somebody small used to wait on the step"); A3-4d (the small pencil mark). Act 4 meets them |
| The day count | A1-6 (day 19), A2-5d (day 51) | A3-2b: "I lost count today." Act 4 starts it again |
| The Refrain (doc 68 §1.3) | Lugia's song, A1-9 (unnamed) | **Named** in A3-0b; lost by Kyurem in A3-7d; comes home in Act 4 |
| Mewtwo's "who called you" | A1-7, answered A2-5e | A3-6a: Arceus, "I don't call anybody" |
| Uxie's rule ("ties and the place go home together") | A2-5a | A3-2a's logic (a place held by one rememberer cannot finish leaving); Act 4 pays it |
| The confession | A2-5b | the refusal (A3-2a) is its answer: the Partner chooses the one who answered |
| `well-reply` | A2-5d | A3-2a, one refusal line |
| Vow 1 (Azelf) | A2-5c | not read here; Pecharunt, Act 4 |
| Chime's clues (knows Rascal's targets, the Soul Dew "where everyone can see", only rings when nervous, Noctowl, Jirachi's face) | Act 2 | A3-2b (chimes twice taking the bell; Noctowl), A3-3b (the slips), A3-3d (the tower, the roll call) |
| `chimecho-unlisted.2`, "I know where everybody is" (shipped chatter) | Act 1 | A3-3d: the roll call at the tower |
| Chime's guest runs | Act 2 | A3-3d quotes them (§14 item 16) |
| Team Rascal's heist and `rascal-report` | A2-2c | A3-3a, A3-3b, A3-4c |
| The Soul Dew | A2-2c | A3-3b on the shelf; A3-3c home (reads `latias-home`) |
| "Things people would miss" (the buyer) | A2-2c | A3-3b: what happens to what the buyer buys |
| Nib watches the hero; never attacks the Partner | A2-2c | A3-3a ("I came to you first"); A3-4a the name |
| `nib-nickname` (doc 13 §8) | new here | town chatter; Act 4 epilogue |
| The lamp oath | A1-4 | A3-4c (Rascal's, wrong); the town's, together, waits for Festival #2 (doc 68 §1.3) |
| Whiscash's M (Jirachi day 5) | Act 2 | A3-4b the shell; Act 4 the name |
| The Kecleon brothers (`kecleon-messages`) | Act 2 | A3-0a |
| The Old Well (Remembered) | A2-4c, A2-5d | not touched here; Act 4's walk to the gate |
| Ho-Oh's cracked bell (`faraway-ember`) | A2-1b | A3-2b: Chime does not want it ("finished"); hangs at the Old Well in Act 4 |
| Team Alakazam's map ("I keep a map of where the quiet spreads") | A2-0b | A3-0b the blank corner; A3-7e completed and handed over |
| Charizard's "SPREADS?!" register | A1-3 | A3-0b "Is that a lie?", A3-7a "I'M NOT SHOUTING" |
| Tyranitar likes birds | doc 60 | A3-7e card (birds lifting off the snow), Charizard's letter, Act 4 Starly |
| Celebi's "Your lantern is full" | A2-1c | not here; Festival #2 |
| Jirachi asleep | A2-4c | A3-5c dream only, trimmable, nothing reads it |
| `darkrai-verdict`, `yveltal-question` (doc 13) | set here | Act 4 |
| Doc 13's "ask yourself who called you" / "not the first to be called" | A1-7 | A3-6a, the sky of wells: every light an answered wish |
| The Terapagos crown (doc 13) | doc 13 Act 8 | replaced by Alakazam's map (doc 68 §1.3), handed over in A3-7e |

---

## §19 As built: part 1, Movements 0 to 3, and part 2, Movements 4 to 7 (2026-11-03)

### §19.1 Decided by the builder, owner may revisit

- **A3-0a follows the Kecleon dinner when there is one.** It plays on the
  first square entry after the act card; when A2-5e's dinner is due on that
  entry too, the dinner outranks it and plays first. Its "Same time
  Thursday?" variant is gated on the dinner beat. `kecleon-messages` is a
  board quest, not a recorded choice (doc 68 §2.7, built 2026-12-14): its
  second claim records `quest.kecleon-messages`, and the dinner is gated on
  that beat, so the dinner having played is the quest carried both ways.
  The quest opens on Jirachi's day 2, well before the act card. The dinner
  is never due once A3-0a has played, so a save that never carried both
  messages hears the base "…That was nice." instead. A save that played the
  dinner while it stood in on `square.post-intro` (the trade post opened,
  2026-11-18) keeps it.
- **A3-0b requires A3-0a.** If A3-0a is trimmed, A3-0b needs only the act's
  gate.
- **A3-1a, A3-2a, A3-2b, A3-3b and A3-4a are square scenes** (hub beats),
  told over a painting of the place or under an evening tint, because their
  sets do not exist (over black when this was decided; the paintings since
  art pass 1 and the 2026-11-18 upload).
  A3-2a is therefore always played on the player's own save. `personal: true`
  is declared anyway, and enforced on every guest path (§17 Q2).
- **The refusal's middle option is left out** on a save with no
  `well-reply` (the box was closed at the well). A refusal box closed with no
  answer records `door` (the Partner says nothing).
- **The Long Walk's dusk** is the lighting cycle's `dusk` keyframe (19:00 New
  York), read from `ServerClock.now()`, and from the device clock offline.
  The walk is due on the first square entry whose evening (`duskKey`) is
  later than the refusal's. A refusal at noon waits until 19:00 that day; a
  refusal at 21:00 waits until 19:00 the next day. Noctowl's line plays when
  the walk is staged after 21:00.
- **A3-3d is reached from the square.** On each entry after the stash the
  Partner asks whether to climb tonight (`chime-climb-now`, go or later, not
  stored), as Act 2's chase does; a party is told the climb is for two. The
  fight is the `skyreach-bell` story run, and Chime's fall plays `act3.chime`.
- **Chime's quoted line**: the Northern Range line when that guest flag is
  set, otherwise a line the builder wrote ("You were kind to me on every
  road…"). The Sky Tower line is added when that flag is set.
- **The hero's verdict** has no reply lines; the Partner's line follows all
  three (the scene's `after`).
- **A3-4a's nickname** records `keepsake` if the box is closed unanswered.
- **The OVERDUE charter** is declared as a required beat of the epilogue
  campaign while it is planned. If it were optional, nothing would ever hand
  it out once the letter completes the campaign. Part 2 decides when it
  builds the beat.
- **Phione's scene** is written whole by the builder (the doc only lists it).

**Part 2 (Movements 4 to 7, 2026-11-03):**

- **The dragon pick** (`north-dragon`): the first dragon door taken plays its
  scene. A new generic `StoryBeatDef.excludes` makes the rival beat never due
  once one dragon has played (no `not` gate kind needed); the other dungeon is
  free play with the template boss. A3-7c records `north-dragon` from the
  dragon beat that played; Kyurem and the letter read the choice.
- **Completion needs the eight clears**: a new
  `StoryCampaign.completionRequires` gate holds Act 3's completion until
  Temporal Tower, Spacial Rift, World Abyss, The Nightmare, Dark Crater,
  Hidden Land, the picked dragon's dungeon and Vast Ice Mountain are cleared;
  A3-7e's own gate requires them too. Key scenes still count when witnessed
  as a guest; A3-2a stays personal.
- **A3-4b, A3-4e, A3-7a, A3-7c, A3-7e and both epilogue beats are square
  scenes** (hub beats), told over a painting or under a night or dawn
  grade, because their sets do not exist (§14.1). The two epilogue beats
  became the board's on 2026-12-14 (#6490): notices whose buttons play the
  same square scenes (§14.1, "Board"). A3-4b became four board jobs on
  2026-12-15 (#6490, §14.1, "Return jobs"). A3-7e is the square entry after
  Kyurem with priority above everything else, and opens the act card.
- **A3-4c is the guild desk's** (`station` home, never pushed to the square).
- **The act card's last line** points at Act 4 ("Act 4 is waiting. Talk to
  Tyranitar in the square.") only once an Act 4 campaign is registered and
  released; until then it says the story continues in a future update. Act
  2's card now says "Act 3 is waiting. Talk to Alakazam in the square."
- **The charter**: `pay` is offered only with 1,000 Poké in hand; a failed
  payment, or a box closed unanswered, records `leave`. Persian waives the
  fee he named ("I didn't take the fee. Don't tell anyone."). The charter
  plays the entry after the letter and stays required (since 2026-12-14,
  from its board notice once the letter is read).
- **Giratina's question** gets no reply lines: its "Hm. That's what
  everybody says" is the challenge line after any answer. **Darkrai's
  verdict** is asked before the fight (the hero asks) and answered in the
  outro. A closed box: `concede` never; it reads as `condemn` (the outro's
  default).
- **Vow 2** is asked by Arceus as a Keeper choice (`vow-2`: `answered`,
  `both`, `look`); the Partner's three lead-ins are the replies; "There. I
  didn't make that either." opens the challenge.
- **Kyurem has no reward line**: the doc ends on "I'll keep the wind off him."
  and the mountain does not heal (no graypatch wash, so nothing heals).
- **Reshiram notices the truth-ember** when `tao_ember_found` is set (the
  shipped `tao-embers` quest's flag).
- **Regigigas, Shaymin, every revisit, Cresselia's challenge and every reward
  line** are written by the builder (§19.2).
- **Magnemite** stays without a cast row: its §10.2 line is a board notice.
  **Ampharos** uses its `guild` row; Chansey `team`; Whiscash `pond` (heard
  where Whiscash stands, at the Landing).
- **Released**: both campaigns lose `released: false`. Every required beat is
  built; the four beats left `planned` then (Corsola, the Wingull twin,
  Pachirisu, the dreaming star) are trimmable and never required, and were
  built last (below).

**The mid-run encounters (built last, 2026-11-03):**

- **The mechanism.** A beat with a `floor` home is handed out by the
  director only at that floor (`pushAt: []`, never pushed to the square), and
  `floor-encounter.ts` stages it when the floor is built. Nothing is written
  until the beat plays, so a quicksave, a lost run or a run that took the
  stairs past it leaves it due for the next visit: never missable. A
  same-floor rebuild adopts the carried body (a fixed id,
  `boss-story-<name>`); one settled this run is never staged again.
- **Where they stand**: on the free tile of the stairs' room nearest the
  stairs (the A1-5 graypatch's room rule, read from the generator's seeded
  spawn so every client agrees). Not on a separate side room: the floor has
  no authored side rooms, and the stairs' room is the one everybody heading
  down walks through.
- **A mini-boss** is the bound species at the floor's level + 3 with 2.5x HP
  (`BALANCE.storyMiniBoss*`), `isBoss` (never recruited, boss damage and
  status rules), its default moves. The bound line plays once the leader is
  in its room or within 3 tiles; the freed line plays when it falls to
  anyone's blow, followed by a builder's heal-and-home line (an Oran Berry
  shared, then home). No chain-glow overlay: the bound line's narration
  names the chain, as Chime's did.
- **In a party** the run's starter decides, as on a boss floor: the run
  start carries the encounters due on the starter's save
  (`RunStartPayload.storyFloors`), so every member stages the same mini-boss
  on the same floor, and a starter on an older build stages none for anyone.
  Credit follows the guest rules (`guestStoryOutcome`): the starter plays
  the beat; a guest plays it only when it was due on their own save too and
  they did their share of the run. A freed one is dropped from the word, so
  a rejoiner is not told to stage it.
- **The dreaming star (A3-5c)**: the floor music stops as the team enters
  the room; Jirachi's two lines; then ANY emote the player performs counts as
  the wave (the emote wheel has no wave), or after 5 seconds the Partner waves
  "for both of you"; the smile, and the music comes back. It is display only
  (no turn-system entity: nothing to fight, nothing blocks the tile). Played
  per client in a party by the same starter rule.
- **Back home.** A3-0c's notice ends when Corsola is freed or Palkia falls,
  whichever is first. The twins' gossip about Corsola is a `once` notice
  after the freeing (not "for a week": notices have no clock). The two
  Wingull twins' notices are `once` and pinned side by side. Pachirisu's
  "mochi'd" line is a townsfolk line set (two lines, as every set) from its
  freeing until the map (A3-7e), when the square changes register.
- **Key layout**: `story.act3.mochi.<who>.{bound,freed}.N`,
  `story.act3.star-dreaming.*`, the notices under `story.act3.twins-corsola`,
  `story.act3.twin-delivering` and `story.act3.twin-awake`; Pachirisu's
  lines are `story.square.townsfolk.pachirisu.4` and `.5` (the townsfolk key
  rule), with es and ja written as every townsfolk line is.

### §19.2 The lines the builder wrote

The doc's lines are used verbatim wherever it has them. These are the
shipped `en.json` lines that are NOT in the doc, by key, for review.

**The campaign and its nudges**

- `campaign.act3.name`: Not Chosen. Called.
- `campaign.act3.blurb`: Two Keepers are pulling one hour apart, and the bell still will not ring.
- `campaign.act3-epilogue.name`: After the Map
- `campaign.act3-epilogue.blurb`: A letter comes down from the north.
- `campaign.nudge.soul-dew`: The Soul Dew is still wrapped up in your bag. At the café, somebody has poured a second cup and is pretending not to wait.

**A3-0a, the square skips**

- `act3.skips.open.1`: The light over the square jumps. Dusk. Dawn. Dusk. Then the right hour again, as if nothing happened.
- `act3.skips.open.2`: A festival lantern left on Whiscash's pond lights by itself, and goes out.
- `act3.skips.side.0`: Then the tiles slide, a tail's width. When they settle, each Kecleon brother is behind the other's counter, and neither of them moved.
- `act3.skips.back.1`: The square slides back. Each brother is behind his own counter again. Both of them count the till.

**A3-0b, the Refrain**

- `act3.refrain.after.1`: On the Dungeon Gate, the Riven Hours light up.

**A3-1a, Halfturn (told on Halfturn's map since 2026-12-13)**

- `act3.halfturn.open.1`: Lapras carries the team across the river to Halfturn. The ferry reaches the far bank before it has left the near one, and Lapras sighs.
- `act3.halfturn.board.1`: On Halfturn's notice board, a Bronzor has pinned up its measurements. It is still looking for the second that went missing.
- `act3.halfturn.partner.1`: Everything here is a little bit late and a little bit early. …Let's go and find whoever's keeping the time.

**A3-1b, Dialga (beyond the doc's lines), and the revisit**

- `keeper.dialga.first.intro.0`: The top of Temporal Tower is shelves, floor to sky, and on every shelf an hour, ticking its own time. One shelf is empty, and keeps rattling.
- `keeper.dialga.first.outro.0`: On the last blow, every clock in the tower stops for one second. Then they all start again, in time.
- `keeper.dialga.first.reward`: Dialga leaves something on the empty shelf, exactly where it belongs… (1,000 Poké)
- `keeper.dialga.revisit.intro.1`: GRRAAAHN. Nineteen minutes past seven. Correct, for once. Don't touch the shelves.
- `keeper.dialga.revisit.challenge.1`: Hold still. I'll put you back where you go.
- `keeper.dialga.revisit.outro.1`: …Thank you. Nobody says that to a clock either. I am saying it to you.

**A3-1c, Palkia (beyond the doc's lines), and the revisit**

- `keeper.palkia.first.challenge.1`: Hold still. I want to see how many of you fit.
- `keeper.palkia.first.reward`: Palkia folds a little room out of the air and leaves it behind. Something is inside… (1,000 Poké)
- `keeper.palkia.revisit.intro.1`: Gyaaah! Oh. It's you. You're two of you wide today. That's allowed.
- `keeper.palkia.revisit.challenge.1`: Let's see if you still fit.
- `keeper.palkia.revisit.outro.1`: Fine. You fit. Go on, before the room changes its mind.

**Phione, Miracle Sea (optional, comedy: the doc had no lines)**

- `keeper.phione.first.intro.1`: Fi-fi! Waves! You came for the waves?
- `keeper.phione.first.intro.2`: We came because the sea's been… very wavy.
- `keeper.phione.first.intro.3`: MORE waves. Fi-fi! One for you. One for you. One for nobody.
- `keeper.phione.first.intro.4`: Could you maybe… do fewer waves?
- `keeper.phione.first.intro.5`: Fewer waves? …Fi. Okay. One fewer wave. (it adds two)
- `keeper.phione.first.challenge.1`: And one more! Fi-fi!
- `keeper.phione.first.outro.1`: Fi… fi. Wave-tired. You can keep one wave. That one.
- `keeper.phione.first.reward`: The last wave goes out and leaves something shiny on the sand… (1,000 Poké)
- `keeper.phione.first.after.1`: …I think we have to keep the wave now.
- `keeper.phione.revisit.intro.1`: Fi-fi! You came back for the wave!
- `keeper.phione.revisit.challenge.1`: More waves!
- `keeper.phione.revisit.outro.1`: Fi. Keep two this time.

**A3-2a, the Hour Before (told over the `door-of-dusk` painting)**

- `act3.offer.open.1`: The top of Temporal Tower, at dusk, beside the empty shelf that would not stop rattling. Dialga is there. Then the air folds, and Palkia is there too. Each of them holds a glow: Dialga a stopped clock face of light, Palkia a fold of a lane, cobbles and a doorstep, hanging in the air.
- `act3.offer.door.1`: Dialga winds. Palkia opens its hands. Between them a doorway of dusk light opens, and through it is Evensong at thirteen minutes past six: rooftops, the lane, the blue step, and above them a tower of Chimecho.
- `act3.offer.door.2`: The tower begins to play the evening song. The bell in {{partner}}'s paw makes no sound.
- `act3.offer.refusal.ask`: …
- `act3.offer.refusal.ask-opt.well`: I'm staying.
- `act3.offer.shut.1`: {{partner}} reaches up and pushes the door shut. The song stops in the middle of a phrase. The glow goes back to being two halves.
- `act3.offer.close.1`: {{partner}} walks past you to the stairs without a word. You follow.

**A3-2b, the Long Walk**

- `act3.long-walk.open.1`: Dusk. {{partner}} walks ahead of you up the pilgrims' stair to the Skyreach waystation. The bell there rings the evening, and {{partner}} stops and listens to it, all the way to the end.
- `act3.long-walk.chime.0`: Chime is at the waystation, helping Bronzong oil the clapper. It chimes, softly.
- `act3.long-walk.hand.1`: {{partner}} holds the bell out. Chime takes it, and chimes twice.

**A3-3a, the empty post**

- `act3.empty-post.open.1`: Morning. For the first time since you came to town, there is no Chimecho at the party post. The slip box is empty. The town has gathered, which it never does.
- `act3.empty-post.nib.0`: Nib drifts down from the post's roof.

**A3-3b, the stash (told on the hideout set, or over the `hideout` painting)**

- `act3.stash.open.1`: Nib leads you through the back lanes, by day this time, to a door behind the old mill.
- `act3.stash.open.2`: Inside: shelves, floor to ceiling. Every stolen thing, and every one labeled in Nib's round handwriting.
- `act3.stash.give.1`: Sableye gives it back. {{partner}} holds it in both paws.

**A3-3c, the Soul Dew**

- `act3.soul-dew.open.1`: You carry the Soul Dew to the café, wrapped in a cloth Nib labeled KEEP DRY.
- `act3.soul-dew.stay.0`: Latias is at her usual table with the second cup poured, and Latios is in the chair this time.
- `act3.soul-dew.come.0`: Both siblings arrive together, in the middle of an argument about who carries it.
- `act3.soul-dew.chansey.1`: Form 9-L, "Return of Property, Legendary". Sign here, dear. And here. And that one is for the cup.
- `act3.soul-dew.partner.1`: It looks right, back on the table. Like it never left.

**The climb offer (the square, the way into A3-3d)**

- `act3.climb.ask`: Chime's under the bell on the Steps. Tonight?
- `act3.climb.ask-opt.go`: Climb the Steps.
- `act3.climb.ask-opt.later`: Not yet.
- `act3.climb.go.1`: Then we go up. Both of us.
- `act3.climb.later.1`: …Okay. It isn't going anywhere. Neither is the bell.

**A3-3d, under the waystation bell**

- `act3.chime.bell.intro.0`: The waystation at night. Bronzong's bell hangs silent. Chime hangs beneath it, listening up into the bell's mouth.
- `act3.chime.bell.intro.0b`: A faint purple chain of light runs from Chime up into the dark.
- `act3.chime.bell.intro.kind`: You were kind to me on every road we walked. I was so happy I didn't ring once.
- `act3.chime.bell.intro.sky-tower`: On Sky Tower you told me I didn't have to fix everything. I wanted that to be true so much.
- `act3.chime.bell.outro.0`: The chain pulls taut, and draws Chime up into the dark above the bell, slowly. It chimes the whole time.
- `act3.chime.bell.outro.4`: Chime is gone. Bronzong's bell rings once by itself, in the wind. {{partner}} holds their own bell and does not look up.
- `act3.chime.bell.verdict.ask`: Chime…

**A3-4a, Nib**

- `act3.nib.open.1`: In the night, while Chime was being drawn up into the dark above the waystation bell, something reached for the stash behind the mill. A graypatch bloomed between the shelves. Nib stayed in it alone, reading every label out loud, so none of them would go.
- `act3.nib.open.2`: In the morning the town is standing outside the mill. The shelves are intact. Every label is legible. Nib is sitting on the top shelf, and over its head, where a name should be, there is nothing at all.
- `act3.nib.sit.1`: {{partner}} sits down on the floor next to the shelf, and says nothing, which is the right thing.
- `act3.nib.after.1`: Team Rascal joins the town that afternoon, openly. The town takes turns guarding the stash. Nobody can remember the little one's real name, however hard they try. Everybody tries.

**Square chatter (§10.2, written around the doc's lines)**

- `chatter.act3-zangoose-post-slips.1`: Every slip goes back to who wrote it. I've got a list. I'm keeping the list.
- `chatter.act3-zangoose-post-slips.2`: Lists are filed, dear. Bring it to me at the end of the week.
- `chatter.act3-persian-stash-storage.1`: Storage on a thieves' stash is one hundred Poké a shelf, a night.

**Part 2 (Movements 4 to 7, 2026-11-03).** The doc's lines are verbatim
(the stage directions in parentheses kept inline, as part 1). These are the
lines NOT in the doc:

*The campaign, the card and the nudges*

- `campaign.nudge.worst-oath`: Ampharos has polished the guild's lamp twice today. Team Rascal have been seen outside the desk, not going in.
- `campaign.act2.card.next`: Act 3 is waiting. Talk to Alakazam in the square.
- `campaign.act3.card.title`: Act 3: Not Chosen. Called.
- `campaign.act3.card.moment.1`: At the top of the tower, {{partner}} said no to going home.
- `campaign.act3.card.moment.2`: Team Rascal's stash had a label on every lost thing.
- `campaign.act3.card.moment.3`: Alakazam read the road off a mountain, and didn't finish his sentence.

*A3-4b, return to sender*

- `act3.returns.open.1`: Over the next days the stash goes home, one keepsake at a time, each with {{nib}}'s label still on it.
- `act3.returns.open.2`: A ribbon to the Azurill by the fountain. A kite string to nobody who will say whose. A teacup to the café.
- `act3.returns.shell.0`: The last parcel goes down to the pond: a shell with an M scratched on it.
- `act3.returns.after.1`: That one was the hardest label. I didn't know her name either.

These keys went with the montage on 2026-12-15 (#6490). The board jobs say
them as `quest.return-*` (§14.1, "Return jobs"): each job's label, its
owner's one-line payoff, and the shell's outro, which keeps `shell.1` and
the three `after` lines with their speakers named in the line. `shell.0`
became "The last keepsake is home: a shell with an M scratched on it.",
since the shell is handed over in Wish Cave, not at the pond.

*A3-4c, A3-4e*

- `act3.oath.open.1`: At the guild desk, Team Rascal stand in a row. Ampharos clears his throat three times.
- `act3.grief.open.1`: That night, the two of them sit on the hill above the plot, backs to the square, the house behind them.

*A3-4d, Giratina*

- `keeper.giratina.first.intro.0`: The world turns over. Not gray: inverted, the colors wrong, the floor a wall. Things hang in the air on nothing: a kite, a teapot, a swing, a festival lantern from a festival nobody remembers.
- `keeper.giratina.first.intro.8`: {{partner}} has stopped walking. Hanging sideways in the air is a front door with a blue step under it. On the frame, a height chart: two pencil marks, one taller and one small.
- `keeper.giratina.first.outro.0`: On the last blow the world flips back the right way up. The door stays where it hangs.
- `keeper.giratina.first.outro.2`: The door does not answer.
- `keeper.giratina.first.reward`: Something is left on a shelf that isn't there… (1,000 Poké)
- `keeper.giratina.revisit.intro.1`: (a roar played backwards) Morning. Feet. Wipe them.
- `keeper.giratina.revisit.challenge.1`: Out you go. The right way up.
- `keeper.giratina.revisit.outro.1`: Still the right way up. Good. The door's still here. So am I.

*Regigigas, Concealed Ruins (optional; the doc had only the voice sheet)*

- `keeper.regigigas.first.intro.0`: The dots on the ruin walls light up one row at a time, the way the cipher said they would. Something enormous grinds awake behind them.
- `keeper.regigigas.first.intro.1`: (gears grinding awake) THREE. TOGETHER.
- `keeper.regigigas.first.intro.2`: SLEPT. LONG.
- `keeper.regigigas.first.intro.3`: It's reading the walls. Out loud.
- `keeper.regigigas.first.intro.4`: FINISH. WAKING.
- `keeper.regigigas.first.challenge.1`: PUSH. HARDER.
- `keeper.regigigas.first.outro.1`: AWAKE. NOW.
- `keeper.regigigas.first.outro.2`: THANK. YOU.
- `keeper.regigigas.first.reward`: Regigigas sets something down very carefully, the way a giant does… (1,000 Poké)
- `keeper.regigigas.revisit.intro.1`: (gears grinding) AGAIN. GOOD.
- `keeper.regigigas.revisit.challenge.1`: PUSH. HARDER.
- `keeper.regigigas.revisit.outro.1`: STILL. AWAKE.

*A3-5a, Cresselia*

- `keeper.cresselia.first.challenge.1`: Two minutes of moonlight. Hold still. This will sting.
- `keeper.cresselia.first.outro.2`: Behind her, every sleeper in the room turns over at once.
- `keeper.cresselia.first.reward`: Cresselia leaves something on the pillow of the nearest sleeper… (1,000 Poké)
- `keeper.cresselia.revisit.intro.1`: Shaaa… You again. Shoes off. People are sleeping.
- `keeper.cresselia.revisit.challenge.1`: Quietly, please.
- `keeper.cresselia.revisit.outro.1`: An hour of moonlight. Twice a day. No nightmares. That's for you.

*A3-5b, Darkrai*

- `keeper.darkrai.first.verdict.ask`: What do you say to Darkrai?
- `keeper.darkrai.first.challenge.1`: Get out. I'll show you the door.
- `keeper.darkrai.first.reward`: Darkrai leaves something at the edge of the crater, where nobody walks… (1,000 Poké)
- `keeper.darkrai.revisit.intro.1`: Hssss. Get out. …You never do.
- `keeper.darkrai.revisit.challenge.1`: Get out.
- `keeper.darkrai.revisit.outro.1`: Go home. Tell them the crater's still here.

*A3-6a, Arceus*

- `keeper.arceus.first.intro.3`: The night sky over the ruins is full of lights, and each light, close enough, is the round mouth of a well, lit from inside.
- `keeper.arceus.first.outro.2`: Arceus lies down on the ruins and watches the sky until the team has gone.
- `keeper.arceus.first.reward`: Something has been left on the ruins, under the small low light… (1,000 Poké)
- `keeper.arceus.revisit.intro.1`: (the thunder laugh) Oh. You came back. I lost count again.
- `keeper.arceus.revisit.challenge.1`: Gently, please. I'm old.
- `keeper.arceus.revisit.outro.1`: Mm-hm. Still lit.

*Shaymin, Sky Peak Summit (optional; the doc had only the voice sheet)*

- `keeper.shaymin.first.intro.0`: At the summit, a squeak, and a flower pops open right under the hero's foot.
- `keeper.shaymin.first.intro.1`: (a squeak and a flower popping open) Oh! Finally. I have been growing this summit by myself for a month, and nobody has said thank you.
- `keeper.shaymin.first.intro.2`: …Thank you?
- `keeper.shaymin.first.intro.3`: Out loud is a start. Properly is a note. On paper. We'll get there.
- `keeper.shaymin.first.challenge.1`: Hold still. I'm going to give you flowers whether you like it or not.
- `keeper.shaymin.first.outro.1`: There. Flowers. I'll expect the note by Thursday.
- `keeper.shaymin.first.reward`: Shaymin leaves something tucked under a flower, with a little card that says "You're welcome." (1,000 Poké)
- `keeper.shaymin.first.after.1`: Should we… write the note?
- `keeper.shaymin.revisit.intro.1`: (a squeak) You came back. Where's my note?
- `keeper.shaymin.revisit.challenge.1`: Flowers first. Then the note.
- `keeper.shaymin.revisit.outro.1`: Still no note. I'm keeping a list.

*A3-7a, the Observatory*

- `act3.observatory.open.1`: North, past the last road, Team Alakazam has pitched camp in the snow.
- `act3.observatory.doors.1`: The Dungeon Gate has two new doors: Wyvern Hill and Far Amp Plains. Whichever the team takes first is the dragon they ask.

*A3-7b, the dragons*

- `keeper.reshiram.first.intro.ember`: (to the ember Deino carried home) You found the true one. Good. The others were only warm.
- `keeper.reshiram.first.challenge.1`: Show me what's true about you. Exactly.
- `keeper.reshiram.first.reward`: Reshiram leaves something behind, set down exactly square… (1,000 Poké)
- `keeper.reshiram.revisit.intro.1`: Fwoooh. You came back. That's true, at least.
- `keeper.reshiram.revisit.challenge.1`: Exactly, please.
- `keeper.reshiram.revisit.outro.1`: Still true. Go on.
- `keeper.zekrom.first.challenge.1`: Now. Show me something worth believing in!
- `keeper.zekrom.first.reward`: Zekrom leaves something behind, still crackling… (1,000 Poké)
- `keeper.zekrom.revisit.intro.1`: Vrrrzzt. You! Let me tell you about… no. Fight first.
- `keeper.zekrom.revisit.challenge.1`: Something worth believing in!
- `keeper.zekrom.revisit.outro.1`: Worth it. Every time. Vrrzzt.

*A3-7c, A3-7d, A3-7e*

- `act3.charizard-goes.open.1`: Dawn at the camp. Charizard has a pack on.
- `keeper.kyurem.first.challenge.1`: What was I…
- `keeper.kyurem.revisit.intro.1`: (ice cracking) …You. I know you. What was I…
- `keeper.kyurem.revisit.challenge.1`: What was I…
- `keeper.kyurem.revisit.outro.1`: I'm still keeping the wind off. Go on.
- `act3.map.open.1`: The summit. A gray blizzard, and no music: only the wind. Alakazam sits in the snow with his eyes shut, holding the mountain in shape by memory. Gray is creeping up his arms. The mountain is forgetting itself, and it is forgetting him with it.
- `act3.map.grey.1`: The words stop on "about". The gray reaches his face, and he is Silenced the way the places were: all at once. He is gone. The map drops into the snow. The spoon drops beside it.

*§10.1, the epilogue*

- `act3.letter.open.1`: A letter is pinned to the board, in big, careful claw-writing.
- `act3.charter.1`: I'll take payment on the team's behalf. For a small fee. One thousand Poké, and it's filed.
- `act3.charter.short.1`: The team doesn't have 1,000 Poké on them.
- `act3.charter.ask`: Renew Team Alakazam's charter?
- `act3.charter.ask-opt.pay`: Pay it. (1,000 Poké)
- `act3.charter.ask-opt.leave`: Leave it.
- `act3.charter.pay.1`: Filed. Paid in full. …I didn't take the fee. Don't tell anyone.
- `act3.charter.leave.1`: Overdue, then. It can stay overdue. Some things do.

*Square chatter after the map*

- `chatter.act3-ampharos-lamp.1`: (Ampharos lights one more lamp over the guild door than there used to be, and does not say whose.)

*The mid-run encounters (built last, 2026-11-03)*

- `act3.mochi.corsola.bound.0`: Corsola is dragging a sack of shells down the rift. A faint chain of purple light runs from it into the dark.
- `act3.mochi.corsola.freed.0`: The chain of light snaps. Corsola blinks, as if it has just woken up.
- `act3.mochi.corsola.freed.2`: {{partner}} shares an Oran Berry with it. Corsola sets off home to Saltlight, dragging the sack behind it.
- `act3.mochi.wingull.bound.0`: A Wingull glides past with its eyes shut and a parcel in its beak. A faint chain of purple light trails behind it.
- `act3.mochi.wingull.freed.0`: The chain of light snaps. Wingull wakes up mid-flap and lands in a heap.
- `act3.mochi.wingull.freed.2`: {{partner}} shares an Oran Berry with it. Wingull flies home to Saltlight to tell its twin everything, twice.
- `act3.mochi.pachirisu.bound.0`: Pachirisu is hurrying across the crater with an armful of acorns. A faint chain of purple light runs from it into the dark.
- `act3.mochi.pachirisu.freed.0`: The chain of light snaps. Pachirisu sits down hard and looks around.
- `act3.mochi.pachirisu.freed.2`: {{partner}} shares an Oran Berry with it. Pachirisu runs home to the square, already telling everyone on the way.
- `act3.star-dreaming.asleep.0`: In the corner of the room a small star sleeps on a stone, exactly as it slept on the crossroads stone. The music has gone quiet.
- `act3.star-dreaming.wave.1`: {{partner}} waves, for both of you.
- `act3.star-dreaming.smile.1`: The star smiles in its sleep, and the room's music comes back.
- `act3.twins-corsola.notice`: CORSOLA IS SELLING SHELLS AGAIN. Badly. It charged us double and gave us change for a tip we did not leave. Normal Corsola. Report back, guild. Signed, the twins (one of us).
- `act3.twin-delivering.notice`: I was NOT asleep in The Nightmare. I was DELIVERING. It is a job. Signed, the twin who was delivering.
- `act3.twin-awake.notice`: My twin WAS asleep in The Nightmare, and snores, and owes the guild a thank-you. I was awake the whole time. Signed, the other twin (the awake one).
- `square.townsfolk.pachirisu.5`: Mochi'd. Say it. Everybody's saying it. Did you hear? Everybody's saying it.

The bound and freed lines of Corsola, the Wingull twin and Pachirisu, Jirachi's two sleeping lines (the stage direction "(asleep)" kept inline) and Pachirisu's "mochi'd" line (`square.townsfolk.pachirisu.4`) are the doc's, verbatim.

## §20 The owner's dialogue pass (#5072 R53, R54, R56 to R58, R63; 2026-11-29)

The owner's notes, quoted, and what changed for each. Voices are kept; every
changed key changed in en, es and ja together. The scenes above carry the
new lines in place; this section says why.

- **R53, A3-2a "The Hour Before"** ("It would be nice if this dialogue made
  more sense/advanced the plot better since its a long cutscene"). The
  scene now says what it is about and moves the plot. After the quarrel,
  the two Keepers tell the pair what they are fighting over (Dialga a
  town's hour, Palkia its room, `offer.4b–4d`), which also explains the
  square's skipping in A3-0a. Dialga names the town, **Evensong**, and the
  Partner answers to the name in tears (`offer.8`, `8b`). Palkia and Dialga
  say how it went: all at once, at 6:14, when everyone was home, so
  "something knew exactly when to come" (`11b`, `11c`), which A3-3d pays
  with Chime's roll call. The Partner says they were on the way home
  (`11d`). The cost is said to the hero as well (`17b`): no wish, no
  crossing, the hero keeps every memory and the two never meet, and the
  Partner turns to the hero for it (`17c`, the well's question from A2-5d
  asked the other way round). At the end the Keepers say what holding does
  (the square stops skipping) and what is left (whatever took the people
  still has them: find where, then come back for the hour, `26b`, `26c`),
  which is Act 4's errand.
- **R54, A3-4a "Nib"** ("I'm confused in the story as to what is
  happening"). The narration ties the night to Chime's (`nib.open.1`) and
  says the name is gone (`open.2`). Sableye cannot find a name he has yelled
  a thousand times (`nib.3`), and a new block, `nib.taken.1–4`, says what
  happened in the gang's words and the hero's: like the old dear on Canal
  Street (A3-3b), the buyer could not have the stash so it took the one
  thing there with no label, the way it took Evensong; and Nib, brave, says
  it still has everybody else's. Nib tries the nickname on "Till mine comes
  home" (`nib.8`), and the town tries, and fails, to remember (`after.1`).
  The music was R20's (The Other Side, `story-score.config.ts`); nothing new
  is cued. Portrait faces carry the rest (Teary-Eyed, Sad).
- **R56, A3-5b "Darkrai"** ("the dialogue feels a little too vague, if its
  relevant later in the story, it should be notable"). The town in the hills
  is Evensong (`darkrai.first.intro.8`, `8b`); the Partner says it is theirs
  (`9`), and Darkrai tells them to keep saying its name (`9b`); `condemn`'s
  outro names it too. Paid off at A4-5a (each side of the verdict names
  Evensong, `act4.mouth.*.evensong`) and at A4-7c (Darkrai on the hill road
  as the lamps come on, and the Partner: "Darkrai said nobody knew it was
  here. …Everybody knows now.", `act4.evensong.darkrai.1–2`).
- **R57, A3-7b Reshiram (and Zekrom, the other door)** ("this dialogue is
  vague and confusing. Would be nice if there was a little more back and
  forth between characters"). The Partner asks Team Alakazam's question in
  plain words; the dragon answers; the hero ties the cost to Nib's name and
  Evensong (Reshiram) or interrupts the speech that is always interrupted
  (Zekrom); and both say where the road goes: to wherever the quiet takes
  things, so the Partner names what is at the end of it ("…Evensong. Nib's
  name. Chime."). The shared outro names Alakazam and "his loud friend"
  instead of "him" and "the loud one". Charizard's two lines in A3-7c still
  read the pick word for word.
- **R58, A3-7e "The map"** ("alakazam disappearing scene, should be more
  emotional ... and make it more apparent what is happening"). Lines only;
  the staging and music are R18's. Added: the narration says the mountain
  is forgetting him with itself (`map.open.1`), the Partner sees the gray
  (`3c`), Alakazam says it in a haiku (`3d`), the hero offers to hold it
  with him and is told why not (`5b`, `5c`), a haiku for Charizard (`5d`),
  his goodbye to Tyranitar (`7b`) and Tyranitar's "Boss. Stay." (`7c`).
  The narration says he is Silenced "the way the places were" (`grey.1`);
  after, the Partner breaks, the hero says Giratina's word for it, and
  Tyranitar says the boss's "Time to go" in his own two words
  (`after.2–4`). Alakazam's lines stay haiku (R33).
- **R63, Chime's betrayal** ("Chimecho also doesn't seem remorseful for the
  betrayal. Unless I misunderstood the plot. Wasn't there supposed to be a
  betrayal?"). The betrayal is said on every scene that carries it. A3-2b:
  a slip after the promise (`long-walk.9b`). A3-3a: Nib says Chime was
  taking the bell to somebody, and the Partner will not believe it
  (`empty-post.7b`, `7c`). A3-3b: the hero remembers Chime telling Spinda to
  leave the Soul Dew on the counter (A2-2c, the heist), Sableye says who heard
  about the counter, and the Partner says they handed the bell over
  (`stash.16b`, `16c`, `18b`). A3-3d: the Partner names the betrayal,
  Chime owns it ("Yes. I was."), says the hour it gave away (6:14, the hour
  A3-2a holds), the Partner says who was on the step, and Chime apologizes
  before the fight and after it (`chime.bell.intro.2`, `3`, `10b`, `10c`,
  `11b`, `outro.2b`). Act 4: at the Lost and Found Chime apologizes at the
  empty hook and the Partner counts it (doc 71 A4-5b), and at the post its
  first words, with its list back, are the apology by name (doc 71 A4-7b).

**Behavior (decided)**
- The Partner's town is named **Evensong** in Act 3 (A3-2a first), the name
  Act 4 already used. es: "Canto de Vísperas" (the scene ledger's
  "Canto de vísperas", capitalized as a place); ja: 「ゆうべのうた」 (the
  ledger's ゆうべの うた).
- New keys are lettered after the line they follow (`offer.4b`), as R33 did;
  new blocks get a name (`nib.taken`, `act4.mouth.*.evensong`).
- Only changed and added keys were translated; the untouched lines of these
  scenes are still English in es and ja, as before this pass.
- No music cue changed and no new one is asked for.


## §21 The owner's Act 3 story pass: the heroes ask, the Partner's choice is earned (2026-11-29)

The owner, playing the story in the story browser on 2026.11.29+1c3040c
(point numbers are that build's; scenes are named here by chapter id): too
little context, a party too calm about what happens, characters changing
their minds without inner conflict, and moments that are hard to remember
unless a later scene reminds you. Direction for the whole story: the world
is a mystery, some Pokémon know more, and the heroes investigate. Each
scene below now says what it is for, gives the hero or the Partner a
question and an answer, and reminds the player of the earlier moment it
pays off. Hero thoughts use the thought line of #5209 (doc 14 §4a). New
keys are lettered after the line they follow, or a named block. English
only; es and ja keep their old rows (the two changed lines go stale by
computation, the new keys fall back to English).

**A2-5e, Ampharos goes to Saltlight** (point 60). *For:* the second mirror
(two who part without losing anything) and the rule the whole plot turns
on, Latios's "held by one, it hangs by a thread; held by more than one, it
stays" (A2-2d), shown on a lighthouse. New `why` block: the hero asks who
Ampharos is, the Partner tells it (the guild's first lamp, mates once,
letters instead of visits, the lamp out at the second bell every night)
and quotes Latios; the hero thinks the rest. New `watch` block: the hero
guesses they are back together; the close corrects it (`home`: he goes
home, the light holds, "It needed him not to leave it alone").

**Corsola, mochi-bound** (point 62, Spacial Rift 12F). *For:* the first
clue to how the buyer gets things. The Partner knows Corsola from
Saltlight (A2-1a), the hero asks where the shells go, the hero recalls the
twins' notice (A3-0c); freed, Corsola tells of a kind voice and a pink
sweet, the hero ties it to Team Rascal's buyer, and the Partner says
something at the bottom wants things. Paid at A3-3b (paid in mochi) and
A3-3d (Chime ate it).

**After Dialga and after Palkia** (new `talk` blocks). *For:* the Partner's
choice at the top of the tower. After Dialga: the bell turned over "just
checking" (A1), the well's confession (A2-5b), the town's name never said
aloud, and the Partner refusing to hope. After Palkia: the evenings on the
beach before the hero washed up, and the hero quoting the Partner's own
A2-2d words back: not holding on alone.

**A3-2a, The Hour Before** (point 64). *For:* the act's center: the cure
offered and refused because it would undo the two of them. Added: the
hero's wrong guess (one Keeper took the other's half; `4e`, `4f`), the
hero's thought on what the cure would cost them (`17d`) and the Partner
wanting it and not at once (`17e`), and **a staged visit to Evensong**
(`visit`): Dialga lets the pair step into the held hour, the town's dusk
painting comes up over the summit with the pair on the lane under the
tower, and the Partner shows the bakery, the tower's roll call and the
empty blue step. The hero finds the clue Chime pays at A3-3d (who was
listening to the roll call?), and the Partner finds that the first thing
they wanted was to show the hero. Then the song, the threshold and the
refusal as before. The Long Walk (A3-2b) adds the hero's question and the
Partner's answer: "Home used to be a place. I think it's a who now."

*The visit, proposed and built:* a walkable Evensong is a new district
(map, collisions, NPCs, arrivals), several days of map work, and Act 4
already plans the town's return (doc 71 §15 item 14). The `partner-town-dusk`
painting already ships, so the visit is a staged cutscene on it
(`visitEvensong`, `HOUR_BEFORE_VISIT_STAGING`), at no asset cost.

**A3-3a, The empty post** (point 66). *For:* the betrayal lands on the
whole town. The town is on stage: Pachirisu, Magnemite, Kangaskhan,
Chansey, Sentret and Azurill in a half ring at the post where Zangoose
stands (`EMPTY_POST_CROWD`). The hero first suspects Team Rascal (`6b` to
`6d`); Nib says who Chime was taking the bell to and what Chime gave the
buyer (`7d`, `7e`), the town reacts (`7f`, `7g`), and the hero remembers
Chime knowing about the Soul Dew before anyone said (A2-2c, `7h`). Nib
sends them to the mill (`8b`).
- `open.1`: "…The slip box is empty. The town has gathered, which it never does." → "…The slip box is empty. The whole square has gathered around Chime's spot, which it never does, and Zangoose is standing in it."

**A3-3b, The stash.** Why Chime asked for the bell (`16d`, `16e`), and the
Partner's decision said plainly:
- `22`: "(the bell held tight) I've decided." → "(the bell held tight) Then that's where we're going. I want to hear Chime say it. To my face."

**A3-4a, Nib, and A3-4b, Return to sender** (points 69, 70). *Decided:* the
blank nameplate is the forgetting at work (doc 13 §14 rule 4), not a bug.
Now the Partner reaches for the name and cannot find it (`3b`) and the hero
notices the name over its words is gone (`3c`). At the pond the Partner
promises the whole name back and the hero asks where a taken name goes
(`returns.after.2`, `3`), which Giratina answers (A3-4d).

**A3-3c, The Soul Dew** (point 71). *For:* what the buyer takes and what it
costs. New `why` block: Latios left it with Latias when he flew north;
the Partner asks why the buyer wanted it; Latios: what is held has a hold;
the hero recalls Sableye's rule; Latias sees she would have stopped
missing him, Latios that he would have come home to one cup; the hero sees
what Team Rascal saved; the Partner's bell sat on the same shelves. The
Partner's guess closes it (`partner.2`): what took Evensong wanted this.

**A3-7c, Charizard goes** (point 94). *For:* the second mirror's parting,
with a quarrel. Charizard makes Alakazam say the cost (`3b`, `3c`);
Alakazam gives his reasons in haiku (`3e`, `3f`: everything taken is at
the road's end, and eleven years of maps should draw one road back);
Charizard's reason (`3g`: he cannot carry him out of this one); the hero
sees both are right (`3h`); the Partner asks Charizard to help hold it
(`3i`) and hears why he cannot (`3j`, `3k`).

**A3-7e, The map.** Its staging and music are #2053's. Added after the
loss: the hero feels the gray reach for his name, as it took Nib's, and
holds it (`after.2b`); the Partner says it out loud, as Darkrai told them
(`after.2c`).

**Behavior (decided)**
- Nib's ▯▯▯ is the forgetting; characters now notice it on screen.
- The Evensong visit is a held hour: nothing in it moves, and nobody is
  met there. "Someone small" stays unseen (doc 71).
- The hero's reunion with the Partner after Act 4's farewell is A4-6c, the
  Return; this pass does not touch Act 4.

## Open items

Checked against the code on 2026-12-12; the #6493 rows on 2026-12-16.
Act 3 is built (§19); §14.1 lists what the build approximated, and this is
what is still undone. The Long Walk's real-time wait (§15.3) is built, and
the owner kept it on 2026-12-19 (doc 68's Open items, #5072).

- #6487 done **The Vow UI** (item 13): Vow 2 is asked on the Vow page
  (`story-vow-page.ts`, beside the story box), as Vow 1 is; the screen is
  doc 68 §3.4's. The pen sound is a stand-in, the text crawl's blip
  (`vowPen`); generating the real one is Open items' "The Vow pen's
  sound".
- #6490 done **Story on the quest board** (item 15, A3-4b): the return jobs
  are four board jobs since 2026-12-15 (§14.1, "Return jobs"), and
  Charizard's letter and the OVERDUE charter are board notices with actions
  since 2026-12-14 (§14.1, "Board").
- #6493 done **Sets now told over paintings** (items 4, 7, 11, 12): all
  built (§14.1). A3-2a on the Temporal Tower summit set (#6733,
  2026-12-16), A3-3b and A3-4a on the hideout set with the stash panel
  (#6732 and #6730, 2026-12-15), both sets painted and mapped by #6731;
  Giratina's arena turned and inverted (#6727) and the sky of wells drawn
  (#6728), with its online pulses (#6729), all 2026-12-14. What they left
  is the two bullets below.
- none (the owner's upload, a production write; staged in
  `docs/reference/story-sets/`, on `PENDING_UPLOAD` in
  `scripts/assets/asset-refs.ts`) **The hideout set's painting**
  (item 7): `feature/set/hideout.png` is not on the CDN yet, so the square
  still tells A3-3b and A3-4a over the `hideout` painting. Once it answers,
  the key comes off `PENDING_UPLOAD` and the set plays with no code change.
- #6905 #6906 #6907 #6908 #6909 done **A "played today" count** for the
  sky of wells (item 12, §9): doc 13 §9 pulses one light per answerer who
  played today. `GET /api/pmd/population` answers `playedToday` (distinct
  tabs that sent a heartbeat during the game day), and the
  sky pulses for it, falling back to the players online now when the
  server cannot count (#6909, 2026-12-16, `sky-of-wells.ts`,
  `population.ts`).
- #6494 done **Keeper staging** (items 3, 4, 8, 14): Chime's chain glow and
  Heal Bell moveset, Palkia's arrival (a flash and an unfold), Alakazam cut
  off mid-line, and the square's rare repeat stutter until A3-2a, all built
  2026-12-14 (§14.1).
- #6780 done **The act card over the walk home** (item 14): Act 3's card
  opens over Tyranitar walking off the summit painting, not over the
  square, since 2026-12-15 (§14.1, the summit).
- #6495 done **Sound, wired** (item 18): since 2026-12-13. The ticket
  closed with nothing generated; the next bullet generated it.
- #6495 done **Sound, generated** (item 18), with doc 71's: since
  2026-12-20 every loop is on the CDN and its row in `ambience-registry.ts`
  says `shipped: true` (`scripts/assets/cdn-keys.json` records each key),
  held under its scene's music (ducked, never replacing it): the square
  skipping, Halfturn and the Observatory through their beats' score rows
  (`story-score.config.ts`), and Temporal Tower, Spacial Rift (the fabric
  tearing is in that loop), World Abyss, The Nightmare, Dark Crater and
  Hidden Land through their Keeper scenes' `ambience`. The owner generated
  them with `pnpm run generate:story-sound` (every prompt word for word in
  `scripts/audio/story-sound-briefs.ts`, each loop mastered to about
  -25 LUFS) and uploaded them; each file has its row in
  `public/asset-attribution/audio.json`. The blizzard is `summit-wind`,
  shipped too, which nothing claims (its row carries the owner's windy
  track as music, which would replace A3-7e's score), and the town's
  evening through the door of dusk (A3-2a) plays no loop mid-scene by
  design: Evensong's own beat holds that loop.
- #7279 done **The Vow pen's sound** (item 13): one second of soft writing,
  the owner's pick on 2026-12-22 (`vowPen`, `sound/menu/VowPen.mp3`), one at
  a time and just under the text blip's level.
