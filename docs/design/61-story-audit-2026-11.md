# 61 — Story audit, November 2026: the story as shipped, the placeholder map, continuity, direction

_Provenance: **written by an automated job as a writeup**, 2026-11-01, from the
owner's brief the same day: "I want to do a writeup/audit on the entire
acts/story lines of the game. I want to do another pass on everything we
implemented. I am not sure we are heading in the right direction with the
story so I need to see it some more." Docs only; no gameplay code changed.
Everything below was read from the source at the time of writing: the seven
story docs (13, 14, 15, 20, 35, 05, 60), `public/i18n/en.json`, the two
campaigns under `features/story/lib/campaigns/`, `boss-encounters.config.ts`,
the cutscenes under `features/dungeon/scenes/` and `features/town/scenes/hub-world/`, the
beach scene, `story-quests.ts`, `hub-chatter.ts`, `daily-visitor.ts`,
`square-pois.ts`, `regions.config.ts` and the specs beside them. Claims about
what plays are from code reading and the unit and e2e specs, not from a
fresh browser session; where a spec proves a claim it is named._

**Status (2026-11-03): historical, answered.** This is a dated writeup; its
body is kept as written. The owner answered §4.4 on 2026-11-03: the thesis
stays; the eight acts condense to four (Option B), written up in
[doc 68](68-four-act-spine.md) (Act 2 approved 2026-11-03; continuity check in its §1.3), with a first
campaign of roughly 30 to 40 dungeons and a reachable ending; not every
legendary is used and the dex-order Keeper gauntlet is a fallback; work goes
one act at a time with owner approval, Act 2's playout next; the Square
Remembers plays in registry order (charter, then chat badge and plot, then
pond after Frosty Forest, then yard after Mt. Thunder, then post); only
English is required for new acts. The doc drift in §3.1 and §3.5 was fixed in
the docs themselves on 2026-11-03; the code items in §5 are still open. One
correction to §3.5: two of doc 60's six tic collisions are fixed (C4, C5),
not three. One to §2.4: a generic notice list does exist
(`features/town/config/board-notices.ts`, the town's notices); only the wrongness
posting is hand-rolled.

_Four docs share the number 61 now. This one keeps the number the ticket
gave it; the other three are the zone-ambience contract and its two proof
pages._

**How to read this.** §1 is the part the owner asked for: the story a new
player actually meets today, told in order, as a treatment rather than a
checklist. §2 is where the guardian template plays instead of a scene. §3 is
where the code, the docs and the text disagree with each other. §4 lays out
where the docs say the story is going, and three honest options, and ends in
the questions only the owner can answer. §5 is the backlog those answers
would unlock. The appendix is the ledger of every beat, choice and flag the
story writes and who reads it.

**The one-paragraph verdict.** Act 1 is built, keyed in three languages, and
plays end to end: a beach, a tutorial rescue, a town that remembers itself
piece by piece, five dungeons behind one door and four more behind those,
five bespoke Keeper scenes and a grieving finale. It is warm, funny and short. What it is not, yet, is
the story docs 13 and 20 describe. The premise those docs are built on (the
Silence, the Refrains, the toll, the wish at the well, Pecharunt) is spoken
nowhere in the shipped text except one campaign blurb a player never sees.
After Lugia the story simply stops: there is no Act 2 campaign, no second
act's keys, and the 94 dungeons past Surrounded Sea open on clears and
rank, each with the Bidoof template as its guardian. The docs disagree with
the code in a dozen places, three of them about whether Moltres plays at all
(it does). So the honest state is: a finished prologue, a nine-act outline,
and a gap between them that no ticket currently owns.

---

## §1 The story as shipped

### §1.0 What the game claims the story is

The only place the game states its premise in one line is the campaign
list, which the player does not see outside the developer story browser:

> **Wake Up.** "Somebody wished, and you answered. Nobody has explained it
> since."
> **The Square Remembers.** "The town used to be bigger. Kangaskhan has the
> paperwork."

Those two sentences are an accurate summary of what is built, and the first
is also a fair description of the problem: nobody has explained it since,
including the game.

### §1.1 The beach

Black screen. Five narrator lines, each after its sound: waves; wind that
"doesn't let up"; something far away crying out, then nothing (the lost
child, heard before we meet it); two clock ticks, "Something is counting. It
has been for a long time"; and a reach for a memory that finds nothing. No
music. The quiz has already happened, so the player knows what they look
like but the character does not.

The cover lifts on a beach at dusk, painted at runtime (sky, sun, glints,
sand; the commissioned painting is still owed). The hero lies face down. The
Partner ambles in along the wet sand, stops, and hurries over: "Whoa.
There's a {{player}} on my beach." The hero wants five more minutes. The
Partner informs them they have had them.

What follows is the whole relationship in twenty lines. The hero turns to
the sea and says "…Whoa"; the Partner says it does that every evening. The
hero does not know their name, does not know anything, "It's all just…
blank." The Partner's diagnosis: "The sea must've rinsed your head out." Then
the Partner names themself ("See? Easy. That's how names work") and names
the hero after the species they are looking at, "so that's you now." The
hero does not say thank you. "You were going to."

Nobody says "human." Nobody says "wish." The Partner is brash, kind and in a
hurry, and treats the amnesia as an inconvenience rather than a mystery.
This is the voice doc 60 wrote down ("I've decided"), and it is the best
thing in the act.

Then Smeargle runs down the beach from town: "Please, somebody help! My
child went into Tiny Woods!" Four lines of worry, the Partner's "We can look
together," and the choice: "Let's go." / "I'd rather not." The refusal has
no exit. The Partner guilts the player three times, escalating ("……… We're
not going anywhere until you say yes"), the parent begs, and the choice
returns until it is yes. On yes, the three run off the west edge together
and the scene cuts straight to Tiny Woods B1F. (The plea answer is not
saved; nothing downstream knows how many times you said no.)

### §1.2 Tiny Woods, the tutorial

The tutorial floors teach turns, levels, Belly, Oran Berries, Reviver Seeds,
facing, and the co-op clock, all as Partner tips. The memory room is the one
story beat inside: a Smeargle child walking a small square of leaves. "Did
you come to help me finish?" It has been putting leaves in a circle, "I
think I was counting them. But I don't remember starting. Was it morning
when I came here?" The narrator: "You try to remember your own morning.
Nothing comes back." The child asks if it can leave the circle like this;
the Partner says of course. The run ends there.

This room is doing real work. It is the game's first graypatch in all but
name (a creature mid-task that has lost the start of the task) and it
rhymes with the hero's own blank. It is also almost invisible: seven lines,
no music change, no visual treatment, and nothing afterward refers to it.

### §1.3 Home, and the deed

The player does not see the square first. They arrive at a plot at the end
of the west road, where the Smeargle family is waiting: reunion, apology
("I didn't notice the time passing"), gratitude, a gift of money, rank
points and starter crafting materials, and the child's "I'll come and visit
your camp!" The family walks off down the road. Then the Partner's welcome:
"Make yourself at home! It's a tent. Luxury is a state of mind." Town is
down the road to the right. "Then we take on the world! Mysteries of the
universe, your missing memories—the lot." The hero: if the memories are
hiding under the bed, we check there first. "Deal. You, me, and absolutely
no sensible limits."

(For saves from before the tutorial existed, the plot is still granted by
Persian in the square, a seven-line scene about potential, canvas and
interest. That scene also runs for new saves as the `square.plot` beat after
the charter, so a new player hears Persian hand over a plot they already
live on. See §3.)

### §1.4 The first guardian: two Bidoof

Tiny Woods' boss floor plays the shared guardian template straight, and
that is the joke the owner asked to keep (2026-10-13). The team walks into
the empty boss room; a white flash kills the music; the hero looks left and
right; whiteout, and a Bidoof is there. "Who are you. Why are you here!" "I
am Bidoof! The guardian of this place." The hero is polite ("Greetings, sir.
I have come here to explore this place"). Three boxes of dots. "NO! I don't
believe you! You have come here to destroy me!" The fight music comes in
under a Bidoof shouting "SILENCE! YOU DARE TRESPASS HERE!", "YOU WILL PAY
FOR YOUR INSOLENCE", a roar, and "PREPARE TO PERISH" over a stripe wipe.

After the win the Bidoof come around in three more boxes of dots. "Alright
let's be friends! Can I join your team?!" "What? You tried killing me just
now..." "That's in the past buddy! Here, have my life savings." Then the
act's first and only ripple choice: **Take it (1,000 Poké)** or **Refuse.
Keep your savings, Bidoof.** Take: the Bidoof becomes a golden chest, the
hero walks up, "Well alrighty then..." Refuse: "You REFUSE? Then I shall
INVEST it! You will not regret this, business associate. The returns will
be LEGENDARY."

**What the choice changes.** Two ambient exchanges in the square, and
nothing else. Take: Chimecho and green Kecleon, "Hey, everyone, it's the
business partner! …They have a fund. There's a jar and everything." Refuse:
Chansey and Persian, "They handed a whole life's savings back to a Bidoof,
dear. Unprompted." "…Financially, that is a catastrophe." "I have filed it
as a credit. I decided." The gating is backwards: the fund and the jar
belong to the Bidoof who was refused and chose to invest, but that exchange
fires on **take** (doc 60 §7 R1 reported this on 2026-10-13; it is still
there). _(Fixed 2026-11-18: that exchange fires on `refuse`, Chansey's
third line is "Form 12-C, dear: a credit. Filed.", and `take` has its own
exchange, Persian and green Kecleon on the robbed Bidoof.)_ Mew's quiz also asks what Bidoof called the treasure, which is the
one place the game later remembers this scene.

### §1.5 Team Alakazam

Back in the square after the clear, a witness at the Register (Chansey if
she is standing there, otherwise Kangaskhan or Persian reading Chansey's
lines) gasps: "That's Team Alakazam! THE Team Alakazam — gold rank!" Three
figures flash in at the gate under Team Charm's theme and walk and talk.
Alakazam: "…So this is the town by Tiny Woods." Charizard: "You hauled us
across the region to look at a BEGINNER dungeon?" Tyranitar: "Quiet.
Listen. …No birds."

Alakazam turns to the player: you're the team that just cleared Tiny Woods.
"Before you ever set foot in it, that forest had gone silent. No birdsong.
No wind. A forest does not simply stop." Then the line the act hangs on:
"The forest remembers its song. Stay together while you seek your memories;
silence like that spreads." Charizard: "Hold on — SPREADS?! You can't just
say that and—" Alakazam: "Time to go." Double flash, gone. The witness:
"…They didn't even sign the guest book."

Forty seconds, in voice, and the first and only time a character says the
word "silence" to the player. It is lowercase and nobody explains it, which
doc 20's rule 11 ("verbs, not weather") would call correct. But it is also
the last we hear of Team Alakazam in the shipped game, apart from an
Alakazam who sits at the yard's chess table and a different Alakazam in the
daily visitor pool who talks about Wobbuffet's quiz.

### §1.6 The Lampkeepers' Guild

The guild desk, before this: "Mm. New faces. The Guild opens its books once
the town has seen what you can do." After Alakazam the desk owes the
induction, and if the player does not find it within one more square
visit, Ampharos comes to them ("catches up with {{player}} by the well, out
of breath, carrying a ledger he did not need to bring"; there is no well in
the square, see §3).

The scene is pure bureaucratic sincerity. Sentret buries the team in forms
R-1, R-2 and incident form W-4 "in case anything un-happens to you," and a
pen that always comes back. The Partner: "Do we need ALL the forms for
jobs?" "Yes." A white flash far too dramatic for the room, and Ampharos:
"NEW LAMPS FOR THE GUILD!! …Apologies. The entrance is the best part of this
job. I am the Lampkeeper. I keep the lamps. The title is very literal." Then
the one piece of lore the act delivers on purpose: "Long before anyone
rescued anyone, this guild kept the named things of the world LIT. A lamp
for every name. We still light them." The oath, call and echo: "While one
lamp is lit— nothing lit is lost." "Good. You said it like you meant it.
Most new teams giggle." The Partner, aside: "(I didn't giggle. I ALMOST
giggled.)" A Lampkeeper's Badge, and the Partner drags the hero to the
board: "I saw one about apples!"

The interior is a primitive-drawn placeholder with an on-screen label
saying so. The lines carry it anyway. This beat is also the keystone of the
whole town: every Charter feature (chat, pond, yard, dojo, plot, post,
café) is gated on it, which is why doc 35 made it the one beat that walks
to the player.

### §1.7 The Square Remembers

The second campaign runs beside the first from here, and it is the most
complete piece of storytelling in the game because it is the one with a
cast that wants things.

- **The charter.** Ampharos finally asks Kangaskhan for the founding ledger
  he has "been meaning to ask after for — mm. Eleven years." "Kangaskhan.
  The guild's ledger. You have it." "Mm." "Third shelf. It was never lost,
  dear. It was waiting to be asked for." The Town Charter lists "every place
  a Lampkeepers' town keeps lit. …We've been keeping fewer of them than we
  ought. I'd like that corrected. Slowly." The Team Log opens on a page of
  places marked Remembered or Forgotten, each with a hint in its NPC's
  voice.
- **The plot** (Persian; see §1.3).
- **The chat badge.** Ampharos at the desk: "Lampkeepers talk to each
  other. That's the whole trick." If the player does not come, it is
  pressed into their paw in the square: "I had a speech. You are being
  spared it."
- **The pond**, down at the Landing after Frosty Forest. The gray lifts off
  the water; Whiscash surfaces because the player pulled his Old Rod out of
  Tiny Woods. "This pond was the town's story-well once. Travelers traded
  catches and tales at my bank. Then I lost my lines — fishing lines, story
  lines. All of them." A jab at Manaphy ("Water that only glows has never
  held a secret worth catching"), and the ask: six lost lines, drifting out
  there.
- **The yard**, on the Guild Grounds after Mt. Thunder. Munchlax: "You
  found the yard. Nobody ever finds the yard." A Bidoof losing at gummis,
  an Alakazam at the chess table, and "if there's nobody around? Sit down
  anyway. I'll play you. I ALWAYS play you."
- **The post.** Pelipper, postal regulation seven-C, a vault that things
  go into and never come back out of.
- **The café** and **the dojo** open on their own gates with closed and
  hint lines in voice (Marowak: "I am not a game, whatever Munchlax tells
  you").

Each remembering posts a notice on the board in that character's voice, and
the Charter page is the player's map of what is still gray. This is doc 19
§2 built as written. Nothing in it mentions the hero's memories, the
Partner's bell, or the silence; the town's forgetting and the hero's
forgetting are never put in the same sentence.

### §1.8 The doors after Tiny Woods

Clearing Tiny Woods opens five dungeons at once in the Hometown Wilds:
Frosty Forest, Mt. Thunder, Mt. Blaze, Western Cave and Buried Relic.
Clearing the first three of those (or reaching Bronze rank) opens two
more things together: the Crater Dare, a challenge route holding Lightning
Field and Deep Dark Crater, and the Sealed Coast region, whose first two
doors are Northwind Field and Surrounded Sea. The player chooses the order
inside each step; Act 1's finale is the Sealed Coast's second dungeon. Here
is what each door holds the first time through.

**Frosty Forest, Articuno.** No fight. The Partner braces ("Easy. I think
this is where we fight"), and Articuno declines: "Please do not. I have just
swept the path, and I would like it to stay swept." A grudge in one line:
"Zapdos leaves scorch marks. Moltres calls those scorch marks an
improvement." Then it reads the player's own progress back to them, which
mountains are still uncleared and that the Sealed Coast opens after both,
and leads the party out: "Walk behind me, please." This is the one place the
progression web is narrated, and it is done by a Keeper with a broom.

**Mt. Thunder, Zapdos.** The template. Zapdos, with Bidoof's lines, "I am
Zapdos! The guardian of this place," "PREPARE TO PERISH," life savings. On
floor 3 of the same dungeon, the first graypatch: the music stops dead
rather than fading, a gray wash sits over one room, the Partner gets a "…",
and on the way out, after two seconds of silence, one line: "…I didn't say
anything just now. Neither did you. Did you notice that?" Nothing follows
it. By design.

**Mt. Blaze, Moltres (and Zapdos).** Two legendary birds mid-argument. "I am
the legendary of this region. It is MY mountain!" "A mountain is a pile of
rocks. I am Zapdos. People look UP when I arrive." The Partner: "Two
legendary birds. One very small argument." The party votes a side. Zapdos
leaves either way ("I have a whole sky to be elsewhere in!"), and Moltres
fights either way, delighted if you picked it ("Now I shall defeat you, to
prove it to the doubters") and furious if you did not ("ZAPDOS?! On MY
mountain?!"). The outro remembers the side. **This scene is live.** The
ticket's brief, the comment in the encounter table and doc 15's scene index
all say it is parked behind a missing story-state dependency; the boss
floor has passed that dependency since 2026-10-13, and the e2e
`boss-arena-ambience.spec.ts` sides with Moltres, reads the recorded choice
and reaches the fight. A party whose peers cannot vote gets the template
instead (§2).

**Western Cave, Mewtwo.** The music dies before the reveal; Mewtwo does not
walk in, it is simply there. "Stop. That is close enough. I felt you three
floors down. A small, loud mind — carrying something that is not yours."
Then the hook: "Your human memories are missing. Yet you remember how to
answer a friend. Interesting. You are not the first to be called. Ask
yourself who called you." The screen holds a breath in silence. "No answer.
Then I will test the answer you are. Stand." After the fight it is the most
talkative Keeper: it remembers every face of who made it, "That memory is
the one thing I own"; "Crossing here cost you your memories. Missing does
not mean destroyed"; go to the sea, its Keeper can show you what
remembering together can save; "When you find who called you — return." A
quiet 1,000 Poké, and the Partner: "…Did it just give us homework?"

This is the only scene that says "human," the only one that says
"crossing," and the one that frames the mystery doc 13 §2 promised. It is
also where the shipped story is most honest about what it is withholding.

**Buried Relic, Mew.** "An exam! Three questions. Much less sweeping up
afterward. My serious cousin in the cave prefers the other kind of
examination. I like choices." The party votes quiz or fight; the quiz is
three seeded questions, half of them about the player's own story (where
you woke, what Bidoof called the treasure, which woods held your first
battle, what you could remember) and half type matchups. Three right: "You
may pass. Keep this for a day when remembering is harder," and a Reviver
Seed. One wrong: "Oh dear. Time for the practical exam," and the fight,
followed by the template outro and chest.

**Lightning Field, Deep Dark Crater, Northwind Field: Raikou, Entei,
Suicune.** The template, three times (the first two as the Crater Dare
route, the third as the Sealed Coast's first door). The beasts arc on the
board gives
these dungeons their only voice: Growlithe fetching a crackling relic for
grandpa, grandpa Arcanine rescued from the crater ("Hrmph. I was FINE"),
and tainted spring water carried into the north wind coming back smelling
of rain, "So the legends live." Nothing in the dungeons acknowledges the
quests; Raikou shouts about insolence over Growlithe's relic.

**Surrounded Sea, Lugia.** The finale. Silence instead of a boss approach;
the whole arena under a gray wash; the camera pans across empty water. Lugia
is found facing away, singing two notes to the sea over "Farther Away…".
The Partner: "It's singing to the sea, over and over. Like it's afraid to
stop." Lugia turns, roars: "I am Lugia. I keep the sea's song. The water
forgets its waves. I sing so it will not disappear. Hush, small song. I
cannot lose another verse. You will not leave? Then I will drive you away."
After the fight, sad: "…I heard only my own song. I mistook yours for
danger. I feared losing the sea. Singing alone, I forgot to hear its
answer. You woke me. Now the water answers, and we sing together." To the
hero: "Your song has missing verses too. I cannot return your human
memories. But you can make new memories while you seek them. Remember with
your friend; help the other Keepers do the same." A flash, the gray lifts
over three seconds under "Heartwarming," and the Partner closes the act:
"The waves are back. Your past is still missing, but I'm still here. We'll
find it together. I've decided."

`act1.complete` is stamped. The cultivator Psyduck in the square moves to
his second set of proverbs, and at Master rank Whiscash and Manaphy will
claim the team carried Lugia out on their back ("It is what happened
emotionally"). That is everything Act 1's ending changes.

### §1.9 Between dungeons

Two small scenes and one board posting sit between the doors.

**The bell**, on the hill above town, the evening after Mt. Blaze. The
Partner takes out a bell. "…It doesn't ring. It's supposed to. It's a bell.
That's the entire idea of a bell. It went quiet a while ago. I take it out
some evenings and turn it over, like maybe the sound fell out and I can put
it back. …I just like checking." The hero's one tone choice of the act:
ask whose it is ("…Someone small's. …Not tonight, okay? Some stories need
the whole day and all my courage"), wait quietly ("You're good at quiet.
Most Pokémon aren't"), or sit closer ("…Yeah. Okay. This is better"). "I've
decided this bell will ring again. And I haven't forgotten my promise about
your memories. …Day nineteen, by the way. I keep count. …No reason." The
bell is a 🔔 glyph. The choice is recorded and nothing reads it.

**The canceled escort**, on the bulletin board after the bell. A pinned
note: "ESCORT WANTED — Looking for a team to walk me home, down the old
road past the Relic. I know the way. I'd just rather not walk it alone
these days. — D." The next board open replaces it: "CANCELED — I remember
the road home. But where it stood, there's nothing. Sorry for the trouble.
— D." Then it is gone. A "Talk to your partner" button offers two lines:
"The road is gone, but someone remembers it. Your lost memories aren't all
of you. I promised we'd find your past together." If the board goes
unopened the note gets read aloud in the square instead.

**The Anthony neighbor.** Snubbull, in the square, every visit: "Hey. Is
your name Anthony?" Yes earns "AKHTOOP."; no earns "Best of luck." Then: "I
want one quiet day without an Anthony. Just one." and "We don't say that
name here. Anthony. …Now look what you've made me do." A save that said yes
to the old beach question hears "You told somebody your name was Anthony. I
heard. We're not doing that again." Nobody ever explains Anthony, which is
the rule.

### §1.10 The board as a storyteller

Twenty-six hand-authored quests sit on the board across the rank bands. In
the Hometown Wilds they are the connective tissue the cadence rule counts:
the Whismur siblings (a lost sibling in Tiny Woods, then a feather-shaped
charm under Frosty Forest), Magnemite's outlaw Poochyena on Mt. Thunder
("BZZT. Justice ratio improving. BZZT."), Torchic walked up Mt. Blaze ("I
promise I won't slow you down. Much."), and the beasts arc above. The rest
reach into later regions: the Ruin Scholars' Regi cipher ("SEALED WHEN
THREE STAND APART … WAKE WHEN THREE STAND TOGETHER"), a thousand-year wish
offering, a missing second at Temporal Tower, a patient who will not wake,
a letter forty years late, two storm genies, a truth-flame, a Tapu's
offering, a vigil under Lunala's wing, and Absol's ledger with a last page
you are "almost entirely sure" you did not read.

They are all two lines in and two lines out, in a brisk, warm voice, and
some are very good (the canyon letter; the nine-day sentence). Three things
to know about them as story: none of them sets a flag anything reads
(appendix); several pre-spend characters the spine was saving (Uxie,
Mesprit and Azelf speak as quest clients at rank 1 with the lake trio's
mystery vocabulary, two acts before doc 13 planned their reveal); and the
first Whismur quest is a Tiny Woods rescue of a lost sibling, which is the
tutorial again with the names changed, and its intro references beating
the Bidoof gang before the gang need have been beaten.

### §1.11 The ambient town

Fifteen station NPCs, eight square townsfolk plus the cultivator's circle
and the Anthony neighbor, thirty-odd Guild Grounds and Landing townsfolk,
and a daily visitor with one of twenty-four personas. The chatter layer is
thirty-four entries of bickering (Kecleon's eighty versus seventy-five, Persian's lamp
receipts filed under L, Manaphy picked up by Croagunk, Chimecho's one slip
of paper) and a rank-band readout that moves from "New. They'll be gone by
the rains" to the Lugia legend. It is deterministic per day, interruptible,
logged in the Team Log, and the best-realized part of doc 20. The visitors
each have a greeting, a want and an opinion; a handful of those opinions
(Lucario: "Light doesn't summon anything — it only stops things being lost";
Alakazam: "that's the trouble with knowing how things end") are quietly the
most on-theme lines in the game.

### §1.12 Where the player is left

After Lugia the gate lists the rest of the Sealed Coast (Ho-Oh's Mt.
Faraway, Celebi's Purity Forest, the Aegis Caves and on) and eight regions
beyond it, each with a one-line rumor, each opening on clears or rank. Every guardian from
dungeon 11 to dungeon 104 is a Bidoof in a different body. Mewtwo's
homework ("find who called you") is never picked up. The bell is never
mentioned again. "Day nineteen" is never counted again. The square keeps
remembering its own places, and that thread does finish, but nothing marks
its finishing either (`square.complete` is stamped and nothing reads it).

That is the whole of the story as shipped. It is a good first hour.

---

## §2 The placeholder map

"The template" is `GUARDIAN_TEMPLATE` in `boss-encounters.config.ts`: the
Bidoof confrontation and the life-savings chest with the species name
swapped in. Its revisit use is by design everywhere (owner, 2026-10-13). Its
first-visit use is the map below.

### §2.1 Boss floors

| # | Dungeon | Guardian | First visit | Revisit | Notes |
|---|---|---|---|---|---|
| 1 | Tiny Woods | Bidoof ×2 | **Template, on purpose** (the joke) + the savings choice | Template | Keep |
| 2 | Frosty Forest | Articuno | Bespoke: guide, no fight | Template | Revisit is the first time the player fights Articuno, under Bidoof's lines |
| 3 | Mt. Thunder | Zapdos | **Template** | Template | Zapdos already has a voice on Mt. Blaze; no scene here |
| 4 | Mt. Blaze | Moltres | Bespoke quarrel vote, **live** | Template | Stale "parked" comment; see §3.1 |
| 5 | Western Cave | Mewtwo | Bespoke | Template | |
| 6 | Buried Relic | Mew | Bespoke quiz; **fight path ends in the template outro** (chest gag after Mew's exam) | Template | |
| 7 | Lightning Field | Raikou | **Template** | Template | Beasts quest 1 targets this dungeon |
| 8 | Deep Dark Crater | Entei | **Template** | Template | Beasts quest 2 |
| 9 | Northwind Field | Suicune | **Template** | Template | Beasts quest 3 |
| 10 | Surrounded Sea | Lugia | Bespoke finale | Template | |
| 11–104 | everything else | 94 Keepers | **Template** | Template | No row in the table; `bossEncounter()` returns the default |

Three more cases always play the template regardless of the row: raids
(they borrow a dungeon's id for its tileset), the pit, and **any party run
where a peer does not support party votes**. In that last case the bespoke
scene is swapped for the template before it starts, and if support drops
mid-scene the player sees the whole bespoke intro and then the template
intro on top of it (`boss-floor.ts`, the `PartyVoteUnsupportedError`
recovery). Also: a party's first-or-revisit is the host's, so a guest who
has never met Mewtwo can get the template because the host has.

### §2.2 Placeholder art, props and sets

| Where | What stands in | Source of truth |
|---|---|---|
| The beach | Runtime-painted sky, sea and sand (`paintPlaceholderBeach`) | doc 15 A1-1: commissioned painting pending |
| Guild interior | Primitive set with the on-screen label "PLACEHOLDER SET — guild interior (needs Tiled map)" | doc 15 A1-4 |
| The bell | A 🔔 text glyph | `vignette-bell-cutscene.ts`: 16px sprite does not exist |
| Graypatch (Lugia's sea, the Mt. Thunder room) | A flat gray rectangle at 0.4 alpha, tweened out | `dungeon.scene.ts` `setGraypatch`: "whole-arena desaturation stand-in" |
| The guildmaster | Ampharos, labeled "Guildmaster placeholder species" in code | doc 15 A1-4 |
| Cold-open sounds | Battle one-shots picked by name (surf, wind, a Sing at 0.15) | code comment: "not yet heard in place"; no ambient loops in the asset set |
| Mt. Blaze's native painting | Falls back to tiles when the painting fails | e2e covers the fallback |

### §2.3 Placeholder and repeated copy

- `story.act1.tutorial.return.placeholder` ("You brought my child back
  safely, thank you!") is a key literally named placeholder. It is defined
  in `tutorial-lines.ts` and never spoken; the keyed reunion plays instead.
  Two more tutorial keys are defined and never spoken:
  `floor-entry.partner` and `retry.parent`.
- Persian's "Interest is only the world remembering it lent you something"
  is spoken verbatim twice: in the plot grant (`home.persian.tier0.7`) and in
  the chatter entry `persian-interest`. A new player can hear both in one
  afternoon.
- The guardian template's dots: three boxes of thirty periods before the
  snap and three more in the outro, on every guardian, every revisit, every
  raid. The gag is the house style for one Bidoof; by the fortieth Keeper it
  is a loading bar.
- The template's text is the only story text with no end punctuation
  ("I am {{species}}! The guardian of this place", "I do not wish to harm
  you"), a leftover of its pre-i18n life.
- Chatter reuses Chansey's "dear" in Kangaskhan's mouth and Munchlax's
  "best of three" joke twice (yard notice and the `munchlax-rematch`
  exchange).
- The daily visitor pool contains Alakazam, Charizard and Tyranitar as three
  unrelated personas (an Alakazam who praises Wobbuffet's quiz, a Charizard
  who "walks into dungeons like everyone else," a Tyranitar who stopped
  apologizing for weather), while Team Alakazam's three are the only
  recurring named cast the spine has. A player who meets the visitor
  Alakazam the morning after the sighting has met two Alakazams with two
  personalities.
- Quest dialogue is in the pre-pipeline shape: a speaker name typed into the
  string ("Whismur: \"M-my little sibling…\"") with no portrait and no
  emotion, two boxes each way. Doc 14 §2 item 7 (the `StoryLine[]` upgrade)
  is still open.

### §2.4 Systems the docs count on that are placeholders or absent

- **Keeper moods** (doc 13 §11, the six-template layer that was to make
  template bosses stop feeling copy-pasted): not built. There is one
  template and one enum-less table.
- **Vow UI and the Team Log's story page** (doc 13 §8 "the game visibly
  writing the answer down"): not built. The Team Log has a Charter page and
  an Overheard page; no "What you said at the lake."
- **`witnessed`** on the story record (doc 14 decision 2, doc 20 §6):
  declared, defaulted, never written.
- **Standing** (doc 20 §7 class 2): `ChatterRequires.standing` is read;
  nothing writes one. `visitor` and `partyHasSpecies` are also declared
  conditions no chatter entry uses, and `weekday` is used once (market day).
- **The story browser** (Settings → Developer) knows the eighteen campaign
  beats by name (`story-dev-catalog.ts`) and can jump to any of them on a
  throwaway slot, but has no catalog of choices: it shows only the choices
  a save has already recorded. Its game overview omits the square
  townsfolk, the points of interest and the chatter layer from its NPC
  list, so the surfaces with the most lines are the ones the tool cannot
  review.
- **Board notices as a kind**: the wrongness posting is a bespoke pinned
  note on the daily board, not doc 13 §7's notice system; the Square's
  "remembered" notices are feature-ledger text.
- **Mid-floor scripted rooms**: one injected room exists (the graypatch);
  the registry hook `dungeon+floor → event` is the one `floor` home in the
  campaign and nothing else uses it.
- **A well.** Doc 13 puts the wish at "the old well in Pokémon Square" and
  doc 13 §10 makes the Well an always-interactable station; the induction
  summons says Ampharos catches up "by the well." The square's points of
  interest are a crossroads stone, a walled grove, a moat, a mailbox, a
  standing stone, a stump and a river. There is no well.

---

## §3 Continuity and drift

### §3.1 Code versus docs

| Claim | Where it is made | What the code does | Which is stale |
|---|---|---|---|
| Moltres is parked until the scene gets a story-state dependency | the ticket brief; `boss-encounters.config.ts:88`; doc 15's A1-6a row ("story-state binding and table activation pending") | `boss-floor.ts:643` passes `storyState`; `bossEncounterScript` resolves `firstWithStory` on a solo first visit; e2e `boss-arena-ambience.spec.ts` plays it to the fight and reads the recorded choice | Comment and doc. The unit spec `boss-encounters.config.spec.ts` lists Mt. Blaze among the template dungeons and never passes `storyState`, so it proves the stale reading rather than the live one |
| The director is "not yet wired into the scenes" | doc 35 §9 | `hub-world.scene.ts` switches on the due beat id; the boss floor, the Landing, the Guild Grounds and the plot all raise moments | Doc 35 §9 |
| Act 1 is nine scenes and the awakening fires on first hub entry | doc 35 §1 | Twelve beats in `ACT1_CAMPAIGN` (tutorial, home arrival and the two-part wrongness added); the awakening is the beach | Doc 35 §1 |
| The square's cold open asks "Is your name Anthony?" | doc 13's Act 1 table, doc 60 §2 (the Partner's grudge is Anthony) | Retired 2026-10-13; the question belongs to Snubbull; the Partner never says the word | Docs 13 and 60. The Partner's grudge now exists only in the bible |
| Mewtwo says "small one"; Lugia's last line is "…Listen." | doc 60 §6 C4, C5 | `mewtwo.hook.1` has no "small one"; `lugia.aftermath.6` is the Partner's line and has no "Listen" (fixed 2026-10-14, `ec63d3c9`) | Doc 60 |
| Mewtwo is "the Keeper, Act 1 end" | doc 60 §3 | Lugia is the act finale (doc 13, doc 15, the code) | Doc 60 |
| `bidoof-business-partner` fires on `take` | `hub-chatter.ts:607` | The fund and jar are the refused Bidoof's; doc 60 R1 says flip it | Code (a known bug, 19 days old). **Fixed 2026-11-18**: it fires on `refuse`, and `bidoof-savings-taken` is the `take` entry |
| The hero renders as "You"; no `{{partner}}` interpolation | doc 13 §13, doc 14 §1 gap table | Both shipped; every Act 1 line interpolates | Docs 13 and 14 |
| Munchlax is the Play Together station, Xatu runs the quiz tent | doc 20 §4.1, doc 13 §10 | Chimecho runs Play Together, Munchlax the yard, Wobbuffet the quiz, Xatu the appraisal | Docs 13 and 20 |
| The first wrongness posting needs "dungeon 6 unlocked" | doc 15 A1-8 | The campaign gates it on `act1.vignette-bell` (Mt. Blaze cleared) because the gate union cannot say "unlocked"; the board keeps its own index check | Both are true at once; the doc should say so |
| The pond unlocks on "charter + Frosty Forest"; the yard on "charter + Mt. Thunder" | `square.campaign.ts` | The Landing plays the pond on `isRemembered('pond')` (first graypatch + Tiny Woods, or Bronze); the yard board plays on the beat alone; the chat badge is handed out before the charter when the desk is walked into. Each file admits its mismatch in a comment ("Kept until the owner says which order is meant") | Nobody has decided; see §4.5 |
| `square.complete` closes the thread | doc 35 §6.3 | Stamped only through `played()`; the post intro and any directly marked pond, yard or chat beat skip the completion check, and nothing reads the beat anyway | Latent |
| "The visitor has no sprite in the square yet" | `hub-chatter.ts` comment on `requires.visitor`; doc 20 §5 | `hub-world.scene.ts` draws the day's visitor as a station and speaks its three lines; 24 personas in `daily-visitor.ts` (the README says 26) | Comment and doc 20 |
| The Cosmog seed quest carries the star-child "up Sky Peak" toward its own dungeon | doc 13 Act 5 (Cosmog found at Sky Peak 7th Pass, #60) | `cosmog-first-light` escorts it to `sky-peak-summit` (#35, Shaymin's dungeon) | A lore nit either way |

### §3.2 Text versus premise

The vocabulary doc 13 is built on, counted across every English line a
player can read:

| Word | Doc 13 | Shipped text |
|---|---|---|
| the Silence (capitalized, as a thing) | the premise | never; "silence" lowercase once, Alakazam |
| Refrain | every Keeper holds one | never |
| toll | the Act 2 reveal | never |
| Keeper | the legendaries | three times, all Mewtwo and Lugia |
| wish, well | the inciting event | the campaign blurb, and a summons line about a well that does not exist |
| Pecharunt, the Binding Chain | the antagonist | never |
| graypatch | the Silence's footprint | a key name only; no character says it |
| Lampkeeper, lamp, lit | the guild | fourteen times; the one piece of premise that landed |

The shipped Act 1 therefore tells a different, smaller story than the one
the docs describe: a hero with no memories, a friend with a silent bell, a
guild that lights lamps for named things, a forest that went quiet, and a
sea that forgot its waves. That smaller story is coherent on its own. It is
not yet the story of a wish, a toll, or a chain, and nothing in it would
break if those three never arrived.

### §3.3 Choices that lead nowhere, and flags nobody reads

- `awakening-anthony`: retired with the square cold open; only read as the
  Snubbull legacy line. Still in the Act 1 reset scope. Dead.
- `square-anthony-name`: written and read by the same NPC. Closed loop.
- `bell-response`: written by the vignette; no reader. A tone choice is
  allowed to be line-local (doc 13 §8), but the choice is also persisted,
  which suggests it was meant to echo.
- `mt-blaze-quarrel`: read only by its own outro. Articuno's grudge line
  ("Moltres calls those scorch marks an improvement") is the obvious reader
  and does not read it.
- `bidoof-savings`: two chatter readers, gated backwards (fixed
  2026-11-18, with a third reader for `take`); Mew's quiz
  question about the treasure does not vary on it.
- The plea's yes/no count: not persisted at all.
- The twenty-seven quest flags (`whismur_arc_started` … `ruin_ledger_recovered`):
  each is written on claim and read only as the next quest's prerequisite
  within its own chain. No cutscene, chatter entry or Keeper reads any of
  them by name. The `absol-ledger` ripple doc 13 §8 marks as "✅ coded" is a
  flag with no payoff.
- The wrongness "Talk to your partner" button is one-shot: the beat is
  marked on the visit that shows the cancellation, so a player who closes
  the board without clicking never gets the two lines. It also reads the
  Partner straight from the profile rather than through `cast()`, the one
  story surface that does.
- `act1.complete`: read by the cultivator circle and by the Lugia legend
  chatter. Not by the gate, the regions, the board or any NPC who was in
  the act.
- `witnessed`: never written. `standing`: never written.

### §3.4 Tone and voice drift inside the shipped text

- The Partner is one voice in the beach, bell, Mewtwo and Lugia scenes,
  and a slightly different, more earnest one in the tutorial tips and the
  wrongness reply ("Your lost memories aren't all of you"). The earnest
  lines are the ones added on 2026-10-14 to "connect the memory
  promises"; they read as a note from the writers' room rather
  than the character. The promise is now restated five times (beach leave
  line, bell close, Mewtwo after, wrongness reply, Lugia aftermath 6), which
  is at least three more than a brash motormouth would.
- Mewtwo and Lugia are the two Keepers written under doc 20's rules
  ("Interesting"; the song vocabulary) and they work. Articuno, Mew and
  Moltres are written as comedy first and have no grief or dread in them,
  which is fine for H-tier, but it means the act's register is comedy,
  comedy, comedy, comedy, Mewtwo, comedy, comedy, comedy, comedy, Lugia.
  Doc 13 §12 rule 6 ("comedy is placed, not sprinkled") is not what shipped;
  the sad beats are two in ten.
- The quest voice ("Whismur: …") and the cutscene voice are visibly from
  different years. Players will notice the board is older than the town.
- Species doubling: Smeargle is the tutorial parent, the tutorial child and
  a square painter; Sentret is the guild clerk and a square lookout;
  Alakazam is a celebrity, a chess player and a visitor; Psyduck is the
  cultivator and three students; Bidoof is the first boss, a yard gummi
  player and the visitor pool's cousin. None of these is wrong in a PMD
  game, but the bible's "no two characters share a tic" rule has a species
  cousin: no two named characters should share a sprite without the game
  knowing.

### §3.5 Which docs are stale, in one line each

- **Doc 13**: §6's act tables are superseded by doc 20 but still carry the
  Anthony cold open and index bands; §10's hub events are half replaced by
  the chatter layer and half (the Well, Rascal, Nib, the festival) unbuilt;
  §13's "hero renders as You" is wrong. Needs a provenance pass marking what
  shipped.
- **Doc 14**: the gaps table lists five things that have since shipped
  (choices, keyed dialog, partner names) beside eight that have not; the
  build order no longer describes the order anything was built in.
- **Doc 15**: correct on the beach and the square; the A1-6a Moltres row
  and the A1-7b/A1-10 "browser release verification pending" rows are
  stale (the e2e suite covers them).
- **Doc 20**: right about the diagnosis, right about the chatter layer,
  wrong about three station NPCs, and its "blocking gap" (the story record
  not surviving a cloud restore) should say whether M-A closed it.
- **Doc 35**: §1 and §9 describe the state before the director was wired;
  §4's table is still exactly the shipped patience numbers.
- **Doc 60**: three of the six tic collisions are fixed and the table still
  lists them; R1 (the Bidoof gate) is still open and should be the next
  ticket; the Partner's Anthony grudge is now an orphan. _(2026-11-18: R1
  and the four remaining collisions, C1, C2, C3 and C6, are closed.)_
- **Doc 05**: accurate; its "26 coded quests" is the right number.

---

## §4 Direction

### §4.1 Where the docs say the story is going

Three documents point the same way, each adding a layer:

- **Doc 13** (owner, July): eight acts in dex order; Act 2 "The Toll" is
  Ho-Oh, Celebi, the Regi cipher, the first Lantern Festival, Team Rascal's
  intro, Kyogre and Groudon, Rayquaza naming the Silence, Jirachi on wells,
  Deoxys, two Partner vignettes, and the lake trio ending in Azelf's first
  vow. Twelve ripple choices across the game; three vows; the unbinding of
  Pecharunt; the farewell and the return.
- **Doc 20 / doc 21** (an automated job's proposal, September): keep every beat, unhook
  them from the dungeon index, hang them on regions and threads with gates;
  rewrite every Keeper under "wants something small, dislikes somebody,
  opinions before omens"; make two ripples open real optional branches
  (Rascal versus Magnemite); add a continuous ambient town layer. The
  regions and gates shipped. The threads are declared with inert story
  gates (`act2.rayquaza-summons`, `act3.the-road-north`) so each region
  opens by clears or rank instead.
- **Doc 35** (owner, September): the story pushes itself at the player;
  the story is a registry of campaigns so Act 2, a side campaign, or DLC is
  content rather than a refactor. The registry shipped. The first real
  post-Act-1 campaign is "a separate content ticket" that has not been
  filed.

Put together, the plan is: Act 2 on the Sealed Coast and the Spine of the
Sky as a third campaign gated on `act1.complete`, written under doc 20's
voice rules, with H-tier Keepers on a mood template that does not exist yet
and S-tier scenes for Rayquaza, Jirachi and the lake trio, plus a festival
helper and the vow UI. The README's milestone M-J ("Threads on the web")
has been marked "Not built" since 2026-10-13.

### §4.2 What the shipped act actually commits the story to

Before choosing, it is worth being clear what Act 1 has promised a player,
because that is the only contract that costs anything to break:

1. The hero lost their memories crossing here, is not the first to be
   called, and someone called them (Mewtwo).
2. Missing does not mean destroyed; remembering together can save a place
   (Mewtwo, Lugia).
3. The Partner has a bell that went quiet, belonged to "someone small," and
   counts the days (the hill).
4. A forest went silent and silence spreads (Alakazam); a road can be
   remembered by someone and still be gone (the board); a room can be
   quiet in a way you only notice afterward (the graypatch).
5. The guild lights a lamp for every name, and nothing lit is lost.
6. The town used to be bigger and remembers itself when watched.

That is a complete set of hooks for doc 13's story, and also a complete set
for a smaller one. Nothing shipped names a villain, a wish, a world-ending
stake, or a goodbye.

### §4.3 Three options

**Option A: stay the course, and write Act 2 as doc 13 drew it.**

Build the third campaign (`act2`) on regions 2 and 3: Ho-Oh as Lugia's
mirror, Celebi's one foreboding line, the festival with the blank lantern,
Team Rascal's heist, Rayquaza naming the Silence and the toll, Jirachi on
wells, and the lake trio ending in Azelf's vow. Rewrite the Keeper lines
under doc 20's rules as they are written.

- *Costs*: roughly fifteen dungeons of content: three S scenes (Rayquaza,
  Jirachi, the trio as one), five or six H scenes, two vignettes, one
  festival E scene with a new helper, one board arc, the vow UI and Team
  Log page, a Keeper mood template, the Rascal cast (four new NPC sprites
  in the square), and the en/es/ja for all of it. The lake-trio quests
  already on the board have to be rewritten or moved, since they spend
  Uxie's voice at rank 1. Order of magnitude: Act 1 took from July to
  mid-October with the pipeline being built underneath it; Act 2 on the
  finished pipeline is plausibly six to eight weeks of automated content work
  if the owner writes or approves the scene briefs up front.
- *Keeps*: everything. Act 1 is written to be this story's prologue.
- *Risk*: the thing the owner is unsure about is the direction, and this
  option spends the most before the direction is tested. It also commits
  to a 104-dungeon cadence of which ten are written; at Act 1's pace the
  ending is years out, and the ending is where the thesis pays.

**Option B: compress the spine to four acts over the ten regions, and make
the ending reachable.**

Keep the premise, the villain and the ending, but cut the eight-act plan
to four: Wake Up (shipped), The Toll (Sealed Coast + Spine of the Sky,
ending in the lake trio's vow), The Dimming (the middle five regions as one
act, with Giratina's hometown door, Darkrai's verdict, Arceus's sky of
wells and the Alakazam loss as its four S scenes), and The Silent Chasm
(the last two regions: Calyrex's crossing, the Loyal Three, Ogerpon,
Pecharunt). Everything between those tentpoles is H-tier or template.
Roughly ten S scenes instead of twenty-six; the twelve ripples cut to six.

- *Costs*: a doc 13 §6 rewrite the owner signs; the same pipeline work as
  A (mood template, vow UI, festival helper); fewer scenes in total. Some
  beats the owner wrote go (Hoopa, Necrozma as a reversal, Meltan's
  callback, the UB refugee camp as a full arc) or become a line in a
  template.
- *Keeps*: Act 1 untouched; the thesis, the bell, the farewell, the
  return; every shipped system. The ending becomes something a player can
  reach in a season rather than a year.
- *Risk*: the owner's July doc is dense on purpose, and compressing it is a
  taste decision only the owner can make. The middle act would lean hard
  on the Keeper mood template, which has to be good.

**Option C: re-aim the story around the town, and demote the spine to a
thread.**

Take the part that works best (The Square Remembers: a cast with wants,
places coming back, notices in voice, the Charter as a map) and make it the
shape of the whole game: each region is a place that has forgotten
something, with its own small cast, its own charter of three to five
rememberings, and its Keeper as a resident rather than a boss gate. The
hero's memories and the Partner's bell run as one long thread across all
of it, paid off per region in a vignette, with Pecharunt kept as an
optional finale or dropped. Keepers talk like neighbors; the template
becomes a first-meeting scene with the region's want in it.

- *Costs*: a new story doc replacing doc 13 §6 and most of doc 20 §3's
  Keeper rewrite; per-region cast and i18n (the cheapest content the game
  has, by the chatter layer's evidence); the mood template still, but as
  "a Keeper you have to be introduced to" rather than six moods. The vow UI
  and festival helper are optional.
- *Keeps*: every shipped scene and system; the whole town layer, which
  becomes the model instead of the side thread; the quest board as is.
- *Risk*: it is a different game emotionally. The farewell and the return
  are the thesis's proof, and this option can keep them only as an
  epilogue. It also plays to the automated jobs' strength (lines, tables,
  chatter) and away from staged S scenes, which may or may not be the
  trade the owner wants.

A fourth, smaller move is compatible with all three and is in §5 regardless:
finish Act 1's own placeholder map (Zapdos, Raikou, Entei, Suicune get a
first-visit scene; the template loses its dots on revisits) so that the
prologue is complete whichever way the rest goes.

### §4.4 What this writeup does not decide

No option above is chosen here. The questions below are the ones whose
answers change what gets written next, and they are the owner's.

1. **Is the thesis still the thesis?** Doc 13's one sentence: "the
   difference between love that binds and love that lets go," paid by a
   farewell and a return. Yes keeps A or B. No, or "not sure," points at C
   or at a pause.
2. **How long should the main story be, in dungeons?** Ten are written.
   The regions tile 104. If the answer is "a player should see the ending
   within the first thirty or forty," that is B. If it is "all 104, in
   order," that is A.
3. **Who writes the scene briefs?** Act 1's good scenes (beach, Alakazam,
   guild, Lugia) came from the owner's playout doc. Act 1's weaker text
   (quest lines, the earnest promise restatements) came without one. If
   the owner will not be writing Act 2's playout, the plan should budget
   for H-tier tables rather than S-tier scenes, which is B or C.
4. **Does the Keeper gauntlet stay?** Every legendary as a boss in dex
   order is "settled" in docs 20 and 21. It is also the single largest
   source of template placeholders (94 of them). Confirming it means
   funding the mood template; loosening it (some Keepers as residents,
   escorts or quiz-givers, as Articuno and Mew already are) is the door to
   C.
5. **The Square Remembers order.** Three gates disagree (pond, yard, chat
   badge; §3.1). Which is meant: the registry's (charter first), or the
   feature ledger's?

### §4.5 Decisions this writeup made on its own

- The Moltres row is reported as live, on the strength of the code and the
  e2e, not as parked. No code was changed to match; the stale comment and
  the unit spec that never passes story state are backlog items.
- Nothing was edited in docs 13, 14, 15, 20, 35 or 60 to fix the drift in
  §3; each fix is listed in §5 so the owner can approve the batch.

---

## §5 Backlog proposal

One line each. Greenlighting a line files the ticket.

**Fix now (no direction needed)**

1. ~~`bidoof-savings` chatter gate flip and Chimecho's line moved to the
   Bidoof (doc 60 R1), with a `take` entry about robbing a Bidoof.~~ Done
   2026-11-18 (Chimecho's line on 2026-11-03), with doc 60's C1, C2, C3
   and C6 copy fixes.
2. Delete the stale "Retain the template" comment on the Mt. Blaze row;
   extend `boss-encounters.config.spec.ts` to pass `storyState` and assert
   the first visit is the Moltres scene; update doc 15 A1-6a.
3. `square.complete`: route the post intro and the three direct square
   writes through `played()` or re-run the completion check after a direct
   mark, so the thread can close.
4. Remove `awakening-anthony` from the live choice set (keep the legacy
   read); drop the three never-spoken tutorial keys or wire them.
5. Doc refresh batch: doc 35 §1/§9, doc 60 §6 (C4, C5 fixed; Mewtwo is not
   the act end), doc 13 §13, doc 14 §1 gap table, doc 20 §4.1 station
   names; add a "shipped" column to doc 13 §6's Act 1 table.
6. Persian's interest line: keep it in the chatter and give the plot grant
   a different last line.
7. Daily visitor pool: rename or recast the visitor Alakazam, Charizard and
   Tyranitar, or make them explicitly the team off duty.
8. Whismur quest 1: require `tiny-woods` cleared (the intro says the
   Bidoof gang was beaten), or rewrite the intro.
9. The guardian template on revisits: drop the dots to one box each way
   and add end punctuation; keep the first-visit Tiny Woods text exactly.

**Act 1 bespoke scenes (compatible with every direction)**

10. Mt. Thunder first visit: Zapdos, written to pay off Articuno's scorch
    marks and read `mt-blaze-quarrel` when Mt. Blaze was first.
11. Lightning Field, Deep Dark Crater, Northwind Field: one H-tier scene
    each for Raikou, Entei and Suicune that reads the beasts arc's flags
    (grandpa, the relic, the water), so three quests finally land in the
    dungeons they are about.
12. Buried Relic fight path: a Mew outro instead of the chest gag.
13. Articuno's revisit: a one-line variant intro ("You again. The path was
    swept.") before the template fight, as the first revisit exception.
14. The bell as a sprite, the guild interior as a Tiled set, the beach
    painting; one art ticket each (doc 42's queue).

**Direction-dependent (file after §4.4 is answered)**

15. A Keeper mood template with per-species line tables (doc 13 §11), the
    precondition for A and B and useful under C.
16. The Act 2 campaign module, gate `act1.complete`, with the playout doc
    first (doc 15's format) and the lake-trio quests rewritten or moved.
17. The vow flourish and Team Log story page (doc 13 §8 decision 3).
18. The festival scene helper and Lantern Festival #1 (doc 13 Act 2).
19. Team Rascal and Nib: four sprites in the square, the heist, the
    mailbox (doc 20 §4.3).
20. A well in the square, or a doc change that moves the wish somewhere
    the square has.
21. If C: a per-region "charter" campaign template generalizing
    `square.campaign.ts`, with one pilot region (the Sealed Coast).
22. If B: the doc 13 §6 compression pass as an owner session, then the
    README's M-J re-scoped to the four acts.

---

## Appendix: the story ledger

### A. Beats

| Beat | Written by | Read by |
|---|---|---|
| `act1.awakening` | beach (director) | beach routing, menu, square |
| `act1.tutorial` | plot thanks (direct mark) | beach routing, quest board (`tutorialSettled`) |
| `home.arrival` | plot welcome (direct) | plot, Play cold start |
| `act1.bidoof` | boss floor (director) | campaign completion |
| `act1.alakazam-sighting` | square (director); also flag `team-alakazam-intro` | guild induction gate |
| `act1.guild-induction` | guild desk (director) | every town feature; square campaign gate; cultivator students |
| `act1.first-graypatch` | Mt. Thunder floor 3 (director) | pond feature gate (via ledger) |
| `act1.vignette-bell` | square (director) | wrongness gate |
| `act1.mewtwo` | boss floor (director) | campaign completion |
| `act1.wrongness-posted` / `act1.wrongness-1` | bulletin board | partner talk option |
| `act1.lugia` | boss floor (director) | Lugia legend chatter |
| `act1.complete` | boss floor direct + director stamp | cultivator circle, Lugia legend chatter |
| `square.charter` | square (director) | plot, chat badge, pond, yard, post gates; two chatter entries |
| `square.chat-intro` | guild desk | chat feature |
| `square.plot` | square (director) | home arrival gate, west road |
| `square.pond` | Landing | pond feature |
| `square.yard` | Guild Grounds | yard feature |
| `square.post-intro` | Landing (direct) | post feature |
| `square.complete` | director stamp only | nothing |
| `act2.rayquaza-summons`, `act3.the-road-north` | nothing | region and dungeon gates (inert) |

### B. Choices

| Choice | Options | Written by | Read by |
|---|---|---|---|
| `bidoof-savings` | take, refuse | Tiny Woods first outro | three chatter entries (gated backwards until 2026-11-18: two on `refuse`, one on `take`) |
| `bell-response` | ask, wait, sit-closer | hill vignette | nothing |
| `mt-blaze-quarrel` | moltres, zapdos | Mt. Blaze intro (party vote) | Mt. Blaze outro |
| `square-anthony-name` | no, yes | Snubbull | Snubbull |
| `awakening-anthony` | (retired) | nothing | Snubbull legacy line |
| `tutorial-plea` | go, no | not persisted | the plea loop |

### C. Quest flags

All twenty-seven quest flags are written on claim and read only as the next
quest's prerequisite inside their own chain. Chains: whismur (2), beasts
(3), lake guardians (3), regi cipher (3), loyal three (2), genie (2); the
other eleven quests are single. No cutscene, chatter entry, Keeper scene or
townsfolk line reads any of them.

## Open items

- none (a dated writeup, answered 2026-11-03: its §5 backlog was folded into
  doc 68's four-act spine and the Act 3 and Act 4 playouts, docs 70 and 71,
  and what is still undone is under their Open items).
