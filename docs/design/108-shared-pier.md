# 108. The shared pier: everyone who is fishing, together

_Provenance: **approved by the owner on 2026-12-26, and built the same day**
(§10 steps 1 to 9; what is left is in the Open items). Written by an automated
job (fleet job 11952, 2026-12-26). The direction is the owner's (2026-12-25):
the pier shows everyone who is fishing, all at once, whether or not they are in
a guild. Everything else here was that job's recommendation, and §11 has the
owner's answers. The numbers in §8 were measured on a sketch, at pmd-online
`fac82580c`. How it is built is doc 44 §13._

## §1 In one screen

- **Everybody in the same Zosma room who is fishing stands on the same pier.**
  So does your party. Being in a guild has nothing to do with it.
- **The pier grows two arms when somebody else is there.** They are the jetty
  the lake already has, turned sideways. Twelve other players fit on them, and
  you always stand in the middle. The rest stand along the shore, so a full
  room of 50 fits.
- **You see them fish:** their own Pokémon, their line in the water, a bite,
  and the Pokémon they caught, held up for everyone.
- **One button, Cheer,** when somebody lands something rare. Emotes and chat
  bubbles show over the angler who sent them.
- **The reel stays yours.** Nobody can take a catch, disturb a line, or see
  what is on another player's hook before it is landed.
- **It costs three small fields.** The relay simulates nothing new.

The pictures of 3 and 12 anglers, on a computer and an upright phone, are in
pull request #3700.

The pictures are the real lake scene at Medium, with made-up anglers. The bar,
the buttons and the labels are a sketch laid over it, not the real ones.

## §2 What happened before

This is what the design started from, and what it replaced.

- **Fishing looks lonely even in a full town.** The pond opens the 3D lake
  over the whole screen, with one Pokémon on the jetty: yours.
- **The pose is sent, and nobody sees it.** Presence carries `fs` (0 nothing, 1
  line out, 2 bite or landed). Only the Square draws it, and the pond moved
  from the Square to the Landing. The Landing's ghosts do not read `fs`.
- **`fs` is too small for a pier.** It goes back to 0 between casts, so an
  angler would blink out. And 2 means both "a bite" and "landed".
- **The rest is ready.** Everyone fishing at the pond is in one room already,
  the Landing's (`south`). Presence keeps flowing while the lake is up: the
  heartbeat is the session's own timer, not the parked 2D scene's.

## §3 Who is on the pier

**Who counts.** Everyone `visibleTownPeers('south')` returns whose lake is open
(§5): strangers in your Zosma room, and your party. A party-mate who is in both
is shown once, by the rule the town already uses. With no world and no party the
lake is exactly today's.

**Where they stand.** You are always at the end of the jetty, and each player's
own screen lays the others out around them. Nobody asks for a spot, so two
players can never want the same one, and **the pier is never full for you.** The
price is that two screens do not match: the friend on your left may see you on
*their* left too (Q2).

| Place | How many | Who |
|---|---|---|
| The middle | 1 | You |
| The two arms | 12, six a side, nearest first | Your party, then whoever has been there longest |
| The shore, both sides of the jetty | up to 37 | Everyone else |

- **A place is kept** until its angler leaves. Nobody is moved while you watch.
  A free place on the arms goes to the first angler on the shore, at their next
  cast.
- **Together that is 50**, a whole world in one room.
- **When not all are drawn** (§8), the count on the bar still says how many are
  fishing, and the list (§7) names them all.

**A small room does not look empty.**

- Alone, there are no arms. The lake is the jetty of today.
- The arms come up with the first other angler, and stay until you leave.
- The first two stand right beside you, one on each side. With three others it
  already reads as a group (see the pictures).
- No made-up anglers fill the gaps. A Pokémon on the pier is always a player.

**The beach shows it too.** On the Landing, the pond's prompt says how many are
fishing, as the café's sign says how many are inside. That is what brings the
second player. Since 2026-12-30 its pier has the two arms as well, six places a
side, and everybody this player sees fishing stands at one of them, in the order
of the lake's own places (`landing-peers.ts`).

## §4 What you see and hear

| Moment | On the pier | Under reduced motion |
|---|---|---|
| Arrives | Stands at a place, rod out | The same |
| Casts | The throw, the bobber flies out | The bobber is simply on the water |
| Waits | Idles, bobber on the swell | The same, on the calm swell |
| Bites | "!" overhead, bobber under | The same, nothing shakes |
| Reels | The line is tight | The same |
| **Lands a Pokémon** | Turns to you and holds it up, its name under theirs | Appears held, no hop |
| Lands an item | The splash, nothing held up | The same |
| Misses | The bobber comes back | It is simply back |
| Leaves | Is gone, and the place is free | The same |

- **Their own Pokémon,** in its own coat, form and look, as in town
  (`peerSpriteVariant`), drawn by `PmdActorBillboards`. A shiny keeps its ✨
  beside the name, so it is never told by color alone. The list's faces use
  `portraitOf`, never the plain species.
- **The catch stays up for 6 seconds** or until their next cast. If the species
  has no sprite, its name shows with no picture. A big one is drawn smaller, at
  most 1.25 tiles wide, so a Milotic does not hide the angler beside it.
- **Names.** A stranger is a pseudonym like "Brave Charizard #4821", and
  twelve of those would cover the water. So a name shows for your party, for
  the three nearest, and for whoever just caught something or spoke (Q5).
  Labels stay inside the screen edge, and a name steps aside for a bubble.

**Small moments that need no typing**

- **Cheer.** When somebody lands a **rare**, **very rare** or **shiny** Pokémon,
  one line says so and a Cheer button is there for 8 seconds. Pressing it makes
  your Pokémon turn to them and hop, with a happy bubble. It is the starter
  emote everyone already has, sent the way emotes are sent now.
- **Emotes and chat bubbles** from another angler show over their Pokémon, for
  as long as in town. The emote wheel opens over the lake, except while you
  reel: hold V, or LB, or tap **Emotes** beside the chat's icon on a phone or
  any touch screen. A tap on the wheel presses nothing under it. A pad button
  you have given the strike, Leave or the camera is theirs alone, so with LB
  given to one of them the wheel opens on V.
- **No bother.** The pier lets one catch per angler through every 5 seconds and
  one "landed a rare" line every 10. Chat keeps its limit of one a second.

**What nobody can do.** There is no action aimed at another player's line. The
species is sent only after it is landed, so a bite says nothing about what bit.
Whether you kept it or let it go is never sent.

## §5 What travels

Three new presence keys, each a plain number or word:

| Key | Values | Meaning |
|---|---|---|
| `fl` | 0 to 6 | 0 not at the lake, 1 at rest, 2 line out, 3 bite, 4 reeling, 5 landed, 6 missed |
| `fc` | a species, or `''` | What is held up. Only while `fl` is 5; `''` for an item |
| `fcs` | 0 or 1 | The held Pokémon is shiny |

- **`fs` stays as it is.** It must not simply get more values: an older game
  refuses a **whole** presence record when `fs` is over 2, so the angler would
  vanish from its town. New keys are safe, because an older game drops a key it
  does not know. The sender keeps sending `fs` beside `fl`.
- **Read strictly.** `parsePresence` takes `fl` as a whole number from 0 to 6 and
  `fcs` as 0 or 1. An unknown `fc` reads as `''` and does not cost the record.
  The lake then shows it only if the species is in the pond's own pools, and
  works out the rarity from its own table. So the field carries no free text and
  no legendary.
- **Always sent, never left out.** The relay merges records and never deletes a
  key, so a new cast sends `fc: ''`, and leaving the lake sends `fl: 0`.
- **A late arrival sees no old news.** A catch counts as new only when `fl` turns
  to 5 while you watch.
- **It can be faked, and that is fine.** A changed game could claim a shiny. It
  gets a cheer and nothing else: no reward reads these fields.

**On the relay**

1. `@singularity/pmd-contracts`: the three keys join `WORLD_PRESENCE_KEYS` and
   `WORLD_PRESENCE_VALUE_SCHEMAS`. `fc` uses the shape `species` has.
2. **The relay is deployed with them, first.** It needs no code of its own: the
   allow-list is the contract. An older relay drops unknown keys without a
   strike, so a wrong order would only hide the anglers, not disconnect anyone.
3. Then the game sends them. No protocol version changes, because old and new
   games read each other.

| Who meets whom | What they see |
|---|---|
| New game, old game | The old one's player is not on the pier. In town, all as today |
| Old game, new game | As today |
| Party with no world | The same three keys, over the party's own link |

**Cheer needs no new message.** It rides `chat` as an emote, so its limits,
mutes and filters are the ones that exist.

**Traffic.** An angler changes phase about five times in a 12-second cast. With
all 50 fishing in one room that is about 1 KB a second for each player, by
estimate. The same crowd walking was measured at 3.8 (doc 50 §5.3).

## §6 Muted and blocked players

- **A muted stranger is not on the pier at all:** no Pokémon, no name, no bubble,
  no catch line, and not in the count. That is the town's own rule ("Mute &
  hide"), through the same function.
- **Blocking mutes as well,** so it covers blocked players.
- **Party members are never hidden,** as in town.
- **Free text** in a bubble follows the Team Talk switch and the word filter.
- Muting someone while you fish takes them off at once. The list (§7) has the
  same Mute & hide button as Who's here, so nobody has to leave to do it.

## §7 For everyone

- **The list.** "Fishing now: 13" on the bar opens a side panel like the Log: each
  angler's face, name and what they are doing, with Invite and Mute & hide. It
  names everyone, drawn or not. Keyboard, pad and touch all reach it, so nothing
  on the pier needs a click on a small moving Pokémon.
- **Screen readers.** The lake's description gains one sentence with the count.
  A quiet live region says rare catches, cheers and chat. Ordinary casts and
  bites of other players are never read out. Your own bite is still the only
  thing said at once.
- **Cheer** has a key, a pad button and a 44 px target, and is never focused by
  itself, so it cannot be pressed by accident while reeling. While you reel, it
  waits until you are done.
- **Nothing flashes,** and nothing is told by color alone: the "!" is a shape,
  the rarity a word, the shiny a ✨.
- **The camera never moves by itself** (doc 44 §1.4). With other anglers there the
  lake only *opens* further out: 12 on a wide screen and 15 on an upright phone,
  where it opens at 9 today. Recenter returns to that. An upright phone shows
  the nearest four or five. Zooming all the way out shows six or seven, and the
  list has the rest.

## §8 Cost, and what each preset draws

Measured on the real scene with a software renderer at the lowest preset (640×360
window, 480×270 drawn, four processors on a shared machine, five seconds a row,
one run, 2026-12-26). This is the slowest case there is. **No real phone was measured.**

| Other anglers | Frames a second | Draw calls |
|---:|---:|---:|
| 0, today's lake | 6.6 | 179 |
| 0, with both arms | 6.6 | 181 |
| 3 | 6.6 | 197 |
| 12 | 7.0 | 242 |
| 49 | 6.4 | 350 |
| 0 again | 6.8 | 179 |

- **Drawing them costs nothing that stands out from the noise.** The water is
  the cost, as doc 44 §9.3 found.
- **Loading them is the real price.** Over 29 species, the two animations an
  angler needs are about 240 KB to download (the middle one; 340 KB at most) and
  about 2 MB of memory. Twelve anglers are 3 MB and 24 MB. A full room is 12 MB
  and 100 MB, which is too much for a small phone.
- **Most of that download is text our asset host sends unpacked.** One Pokémon's
  manifest is 90 KB and would be 3 KB compressed. Turning compression on would
  help every screen in the game, not only this one (§10).

| Video setting | Others drawn | Lines and bobbers |
|---|---|---|
| Software, Low | 12, the arms | The arms |
| Medium | 24 | All drawn |
| High, Ultra | 49, everyone | All drawn |

- The nearest load first, four at a time, after your own Pokémon and the lake. An
  angler whose picture is not in yet is in the list, and is not a gap.
- Rods, bobbers and lines are drawn as a few shared batches, so an angler costs
  about one draw call instead of the five of this sketch.
- Off-screen anglers do not animate.
- `FISHING_3D` holds these counts, beside the lake's other levers.

**Measured again on the built pier** (2026-12-26): one real player on a local
relay, the others as light connections to it, software rendering (960×480
drawn, four shared processors), three runs of three seconds a row. Only the
rows compare; no real phone was measured.

| Drawn | Frames a second | Middle / slow frame | Draw calls | Page memory |
|---|---:|---:|---:|---:|
| You alone | 16.5 | 83 / 100 ms | 32 | 424 MB |
| You and 3 others | 14.1 | 83 / 100 ms | 38 | 436 MB |
| You and 12 others | 13.5 | 83 / 100 ms | 46 | 474 MB |
| You alone again | 14.7 | 83 / 100 ms | 32 | 467 MB |

Four anglers cost at most a frame or two a second here, and part of that is
the machine: alone again was slower than alone.

## §9 Words (English, proposals)

| Where | Words |
|---|---|
| Bar button | Fishing now: {{n}} |
| Panel title | Fishing now |
| Panel, nobody else | Nobody else is fishing right now. |
| Panel row | Ready to cast / Waiting for a bite / Something is biting! / Reeling one in / Caught a {{species}} / It got away |
| Panel, some not drawn | {{n}} more are fishing along the shore. |
| Rare catch line | {{name}} landed a {{species}}! |
| Shiny catch line | {{name}} landed a shiny {{species}}! |
| Button | Cheer |
| Emote wheel, by touch | Emotes |
| After a cheer | You cheer for {{name}}! |
| Screen reader, count | {{n}} others are fishing here. / One other is fishing here. |
| Landing prompt | Whiscash Pond · {{n}} fishing |

## §10 Build steps

Each step leaves the game working. S is a day or less, M two or three.

| # | Step | Where | Size |
|---|---|---|---|
| 1 | The three keys, their bounds and specs | pmd-contracts | S |
| 2 | Relay deployed with step 1 | relay | S |
| 3 | Send and read the keys; `parsePresence`, the pool check | pmd-online | S |
| 4 | Places (`pier-places.ts`, pure): who stands where, kept places, the cap of each preset | pmd-online | S |
| 5 | The arms, and the other anglers with their lines, catches and shadows | pmd-online | M |
| 6 | Names, bubbles and emotes on the pier; muted players gone | pmd-online | M |
| 7 | The Fishing now panel, the count, the screen reader lines | pmd-online | M |
| 8 | Rare catch line, Cheer, the emote wheel over the lake | pmd-online | S |
| 9 | The count on the Landing's prompt | pmd-online | S |
| 10 | Frame rate and memory on two real phones, then the caps of §8 set for good | by hand | S |

**Steps 1 to 9 are built, and `BALANCE.sharedPier` is on.** Off, the game sends
none of the three keys and shows nobody else's lake.

- **Party members** show each other on the pier with nothing else deployed.
- **Strangers in Zosma** need the three keys in the contract on both sides: in
  the library this game is built with (its `WorldRoom` sends only
  `WORLD_PRESENCE_KEYS`), and in the relay that is running. Until both have
  them, a stranger is simply not on the pier (§5).

The browser journey is the third test in `e2e/tests/fishing-3d.spec.ts`, with
staged strangers and no relay. Two real players on a real relay are one step of
`e2e/tests/zosma-party.spec.ts`, skipped while the pinned library lacks the
keys. The rules are unit specs in `features/fishing/`.

**Tried on a local relay** (2026-12-26) with three players on this game and one
on a build from before the pier: the count, the list, a rare catch and its
cheer, chat, Mute & hide, leaving and coming back, and a lost connection of
about 20 seconds during which another player caught a rare and one left. All
were right on every screen. The older game fishes alone and sees the others on
the Landing. On a relay without the keys everybody fishes alone, chat still
arrives, and nobody is disconnected.

Step 5 also gives the arms' shade to the water, and moves the lily pads and the
mooring post out from under them. Turning on compression for the asset host's
JSON is separate and worth doing first; it needs no change in the game.

## §11 Questions for the owner

Answered 2026-12-26: the recommendation, all five times, with two additions.

- **The chat stays usable while fishing**, its panel included, alone or
  together. A bite must stay visible and playable.
- **A new cast puts away the last catch at once**, on the angler's own screen
  and on everyone else's. The 6 seconds of §4 are the longest it stays.

| # | Question | Recommendation | The other way |
|---|---|---|---|
| Q1 | May the pier grow two side arms, made of the jetty model it already has, when others are fishing? | **Yes.** Everyone faces the lake in one row, and nobody hides anybody. | Leave the pier alone and stand everyone on the shore, farther from you. |
| Q2 | Are you always in the middle of your own picture? | **Yes.** The pier is never full for you, and it needs no server work. | Numbered places, the same on every screen. The relay must hand them out, and a full pier turns players away. |
| Q3 | Do others see which Pokémon you caught, held up with its name and a ✨ if it is shiny? | **Yes, for Pokémon only.** Items, size, and keep or let go stay private. | Show only that something was caught. |
| Q4 | Is a cheer something a player presses? | **Yes, one button.** It means more when somebody chose to do it. | Everyone near hops by themselves. |
| Q5 | Whose names show over their heads? | **Your party, the three nearest, and whoever just caught something or spoke.** The list names everyone. | Every name, all the time. With 12 it covers the water. |

## Open items

- #8008: §10 steps 1 to 9 are built and the switch is on. Strangers show once
  the relay and the library this game is built with both carry `fl`, `fc` and
  `fcs` (§10).
- #8005 done: chat while fishing, and a new cast putting away the last catch.
- #8000: the asset host sends its JSON
  uncompressed: `sprites/0258/manifest.json` came as 90,505 bytes on 2026-12-26
  to a request that accepts gzip and brotli, and gzip makes it 3,020.
- #8039: frame rate and memory of a full pier on two real phones, then the
  drawn counts for good (§8, §10 step 10). Until then `FISHING_3D.pier.drawn`
  keeps the careful counts of §8.
