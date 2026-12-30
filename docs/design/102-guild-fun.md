# 102. Guilds: eight ideas to make a guild fun to be in

_Provenance: **approved by the owner on 2026-12-24, all eight ideas in this
order** (fleet job 11570). The owner asked for it the same day: "We need the guild to feel
more fun to use". Those words are the only owner decision here. Nothing is
built yet. "Today" was read in pmd-online `a10ba2007`
and in the guild contract of `libs/pmd-shared` `879bb77`. api-time's own code
was not in this checkout, so what the server does is taken from that contract._

## §1 In one screen

**The finding:** joining a guild is the last thing a guild gives you to do.
A member sees one line on their own player card and a page on a board. They
cannot talk to the guild, see who is around, or do anything together. No
other player can see that they belong to one.

| # | Idea | In one line | Size | Server | Migration |
|---|---|---|---|---|---|
| **1** | **Your Guild's corner in the hall** | Your banner on the wall, your guildmates' Pokémon on the floor | M | No | No |
| **2** | **Five lamps a week** | Five different members each light one lamp. All lit, and the banner gains a pennant | L | Yes | Yes |
| **3** | **A Guild channel, and who is around** | Talk to the guild from anywhere in Zosma | L | Yes | No |
| 4 | Guildmates' calls for help come first | A guildmate's SOS stands at the top of the rescue board | S | Yes | No |
| 5 | Wear the Guild's mark | The emblem and tag on your card and by your name in town | M | Yes | No |
| 6 | The home of the week | One member's home is the one to visit, in turn | M | Yes | No |
| 7 | Guild night | One evening a week, and who is coming | M | Yes | Yes |
| 8 | The Guild's book | A page a week of what the guild did | M | Yes | No |

Sizes: **S** is one small ticket in each place it touches, **M** two or
three tickets, **L** four or more.

**Recommended:** the four small repairs of §3, then idea 1, then 2, then 3.
Idea 1 needs nothing from the server and gives every later idea a place to
be seen.

### Questions for the owner

| # | Question | Recommendation | The other choice |
|---|---|---|---|
| Q1 | Which ideas get built? | **1, 2 and 3, in that order,** with 4 beside them because it is small | Idea 1 alone first, and see whether guilds use the room more |
| Q2 | Is the corner right for "no separate guild hall" (§2)? Each player sees their own guild's corner in the one shared hall | **Yes.** It is one spot in the Lampkeepers' room, not a room of its own | The corner shows a different guild from the roll each day, the same for everybody |
| Q3 | May members type in the Guild channel, or only use Quick Chat? | **Type, with the channel off until a member turns it on,** as Friends chat works | Quick Chat only at first |

## §2 What a guild is today

**What a member can do.** At the Guild Roll, the right-hand board in the
Lampkeepers' hall, a player can read the list of guilds, open a guild's card,
ask to join, invite a friend, found a guild, promote, demote, remove, leave
and report ([doc 87 §6](87-guild-redesign.md#6-player-guilds)).

| Part | Today |
|---|---|
| **Size** | Up to 30 members: a leader, up to 4 officers, members. One guild for each account |
| **Emblem** | Built from 8 shapes, 12 symbols and 12 colors, in its own pixel art. Seen on the roll, on the guild's card and on your **own** player card |
| **On other players' cards** | Nothing. The server's player card carries no guild (`playerCardGuild` in `player-card.model.ts`) |
| **In town** | Nothing over a member's Pokémon. The guild hall is not one of Zosma's rooms, so players outside your party never see you there |
| **Chat** | None. Chat has Team, Town and Friends ([doc 84](84-chat-channels.md)) |
| **Perks** | None. A guild also owns nothing: no bank, no storage, no points |
| **The card's facts** | How many members hold each badge, rescues, raid rewards claimed |
| **Who is around** | Nothing. The roster has name, role and team name |
| **On the server** | 15 routes under `/pmd/guilds` and `/pmd/admin/guilds`: the roll, the card, requests, roles, rename, leave, and an admin's name reset and disband |

**The owner's decisions these ideas keep** (doc 87 §0.1 and §6.2): there is
no separate guild hall, a guild has no shared bank or storage, and nothing
ranks guilds by numbers a player's game reports.

### What players asked for

This job could not open the ticket board, so this list comes from the
tickets that pull requests and design docs quote. A guild ticket that has no
pull request is missing here.

| Who | What they said | State |
|---|---|---|
| A player on the wiki (#6144) | Ampharos should lead the guild, and "having a guild game like the PMD Sky game" | Built: the hall, the stairs and Sentry Duty |
| Another player (#6144) | Guilds that players run themselves | Built: the Guild Roll |
| A player on Discord (#7037) | "my previous rescues don't count, and I made one since I founded my guild but I didn't increase the guild count" | Fixed: every paid board rescue counts |
| A player's in-game report (#7241) | Could not found a guild, and was not told why | Fixed: the reason is shown |
| The owner (#7504) | The list of guilds took too much room | Fixed: the grid |

Two of the five are players trying to **do** something with their guild: to
found it, and to see their own rescues show up in it. That second one is the
clearest wish here. People want what they did to be visible to the guild.

## §3 Four small repairs first

These are not ideas. They are gaps found while reading, and each one makes a
guild feel dead.

| Gap | Today | Repair |
|---|---|---|
| **Nobody hears about an invite** | An invite, a request to join, and its answer show only at the board in the hall. A player who never walks there never knows | One line on entering the square, once for each invite or answer |
| **A leader cannot rename the guild** | The server has allowed it once a week from the start. The game has no button for it | The button |
| **An emblem is for life** | The tag, the emblem and "Open to new players" are set when founding, and no route changes them | One server route and an Edit page. No migration |
| **An admin cannot reset a tag** | An admin's reset covers the name only. A bad tag can only be answered by disbanding the guild | The same reset for the tag. **This has to come before idea 5** |

**As built (the first three, game half, 2026-12-25;
pictures in #3637):**

- **The line.** On entering the square, for a signed-in player who can reach
  the hall: an invite, a request to join (its leader and officers), or the
  answer to the player's own request. One line at a time, an answer first;
  several invites or requests share one. While another notice is up it keeps
  for the next entry, and what the player read at the Guild Roll is not said
  again. Players they blocked or muted are never named.
- **An answer is worked out here.** The server names what is pending, not
  what was answered, so the game remembers the requests it saw waiting. A
  request that is gone is a yes if the player is in that Guild, and a no if
  they are in none. What was said is kept in the save, so another device does
  not repeat it.
- **Rename and Edit** are on the leader's own Guild's card, with the founding
  form's fields. In the week after a rename, the card says the day it can be
  renamed again in place of the button. Saving with nothing changed sends
  nothing, so it never spends the week's rename.

## §4 The ideas, best first

**What holds for all eight:**

- **No power.** Nothing here gives an item, Poké, rank points, a stat or a
  shop. A player with no guild misses company and decoration, never strength.
  **One approved exception** (owner, 2026-12-26): taking part in guild night
  with a guildmate gives each of the two 10,000 Poké, once a week
  ([doc 107](107-guild-night-reward.md)). The other seven ideas keep the rule.
- **No contest.** No idea ranks guilds, or members inside one.
- **No blame.** The game never says who did not take part, or how long
  somebody has been away. One exception (owner, 2026-12-24, asked for by a
  player): the member list on a Guild's own card says when each member was
  last online, to its members only.
- **Small guilds count.** Every goal fits the guild's own size.

### 1. Your Guild's corner in the hall

![Sketch of the hall from above: the guild's banner beside the Guild Roll, and four members' Pokémon standing on the floor below it](102-guild-fun/1-corner.png)

**What a member sees and does.** Walk down the stairs, and the right side of
the Lampkeepers' hall is yours. Your guild's banner hangs beside the Guild
Roll. Up to four guildmates' lead Pokémon stand under it, a new four each
day. Walk up to one, and it says whose it is and offers their player card
and a visit to their home, if it is open to you. A guildmate who really is
in the room with you, in your party, takes the place of their stand-in.
Each player sees their own guild's corner. Without a guild, it is empty
floor.

**Why it is still fun in the second week.** The faces change every day, and
with what people play. You learn that Noor is "the Totodile". It is also
where the lamps and pennants of idea 2 hang, so the corner fills up.

**What it can reuse.** The game already receives everything it needs: "my
guild" answers with the emblem, the tag, and each member's name, role and
lead species. The room, walk-up prompts, townsfolk that stand and face you,
the emblem's art, player cards and home visits all exist.

**Size:** M. **Server:** no. **Migration:** no. One optional field later
("played this week", a yes or no) would let it prefer members who are
around.

### 2. Five lamps a week

![Sketch of the guild's card: five lamps, three lit by named members, and the banner with a row of pennants](102-guild-fun/2-lamps.png)

**What a member sees and does.** Five unlit lamps go up on Monday. You light
one by doing any **one** thing on a short list: turn in a board job, answer
an SOS from the board, or clear the week's raid. It carries your name and
what you did. **You can light only one a week,** so a full
row takes five different people. When the last one is lit, a pennant naming that week's
raid boss goes up under the banner for good.

**Why it is still fun in the second week.** One easy thing is enough, so a
new player matters exactly as much as the strongest. There is nothing to
grind. The raid has twelve bosses in turn, so there are twelve pennants to
collect and always one you do not have. A missed week costs nothing: there
is no streak to break.

**What it can reuse.** The server already stores board jobs, paid rescues
and raid claims for each account, with their dates. The weekly clock is the
raid's. Lamps suit the Lampkeepers.

**The size of the row (a proposal):** half the members who played in the
last two weeks, at least two and at most five, fixed on Monday. A guild of
one gets no lamps, only a line about inviting a friend.

**Size:** L. **Server:** yes, to count the lamps and keep finished weeks.
**Migration:** yes, one table with a row for each guild and week.

**As built (game half, 2026-12-25; [pictures](previews/guild-lamps/README.md)):**

- The lamps stand near the top of the Guild's own card, under guild night: who
  lit each one and with what, then how to light yours. A dark lamp says only
  "Not lit". The list of ways goes once your lamp is lit or the row is full.
- Only members see the lamps. The pennants are on every Guild's card, each
  with its boss's name.
- In the hall the lamps hang from the beam over the Guild Roll, and the
  pennants on two cords of six under the banner. They are scenery: the banner
  opens the card, which says it all in words.
- The card names the boss whose pennant this week is for. When that pennant
  already hangs there from an earlier rotation, the card says so.
- A lamp lit by somebody who has left stays lit, as "A past member".
- A Guild of one reads that a row takes two. A Guild founded during the week
  reads that its lamps go up on Monday.

### 3. A Guild channel, and who is around

![Sketch: the chat box with a fourth channel, Guild, and the roster saying where each member is](102-guild-fun/3-chat.png)

**What a member sees and does.** The chat box gains a fourth channel, Guild,
beside Team, Town and Friends. A line reaches every guildmate in Zosma,
whichever map or world they are on, or out in a dungeon. The roster says in
words who is around: "In the square", "Out exploring", "Played this week".

**Why it is still fun in the second week.** This is the idea that turns
names into people. A raid gets asked about, somebody says yes, and a new
member gets a hello.

**What it can reuse.** Friends chat, nearly whole: the channel switch, the
town server's way of reaching an account in any world, the signed list of
who may talk to whom, the word filter, reporting, blocking and muting. The
server would sign one more fact, the guild a player is in.

**Size:** L. **Server:** yes, api-time and the town server. **Migration:**
no, since no message is stored. It starts after Friends chat is live.

**As built (game half, 2026-12-25):**

- **The channel** is off until the player turns on "Guild channel" in
  Settings, under Friends chat. It is the switch's last option, and is there
  only for a member of a Guild in Zosma, once the town server has said who is
  around. Its lines go in the one transcript under the word Guild, with no
  bubble, since words over a Pokémon read as said to the square. Nothing is
  kept, on the server or the device.
- **Names** come from the Guild's roster, which is read again for a sender it
  does not have. Somebody the roster still does not name is not shown.
- **A line nobody heard** says "No guildmate was around to hear this." under
  it, and never why.
- **When the channel goes away** with Guild picked, nothing is sent until the
  player picks another, as for Friends.
- **A press on a guildmate's line** offers Mute, Report line and Block. A block
  works at once on this device, both ways once the server has the new list.
- **The roster says one thing about each member,** in the member list of the
  player's own Guild: where they are ("In the square", "In town", "Out
  exploring", "Around now"), else "Played this week", else when they were last
  online. The first two are known only between members who both have the
  channel on. A member nothing is known about has no line, and none says that
  somebody has not played.
- With the channel off, a line under the roster says where to turn it on.
- On a phone held upright, all four channels at once take the room of the
  panel's title.

### 4. Guildmates' calls for help come first

**What a member sees and does.** When a guildmate's team goes down and they
post an SOS, it stands at the top of your rescue board with the guild's
emblem and the words "Your guildmate". In the hall's corner (idea 1), their
Pokémon carries a small flag.

**Why it is still fun in the second week.** Rescue is what this game is
about, and a rescue means more when you know who is stuck. Somebody goes
down every week.

**What it can reuse.** The rescue board, its thank-you gifts, and the
friends-only SOS, which already tells the server to look at who is asking.

**Size:** S. **Server:** yes, one mark on each SOS. **Migration:** no.

**As built (the rescue board, 2026-12-25):**

- Guildmates' calls stand above everybody else's. Inside each of the two
  groups the order is the board's own, as before: the reward still there, an
  offered item, the shallower floor, the soonest to close.
- Rescue codes and your own SOS keep their place above the list of calls.
- A guildmate's call pays what any other pays.
- A server that sends no mark leaves the board as it was. If the Guild itself
  cannot be read, the words stand without the emblem.

### 5. Wear the Guild's mark

**What a member sees and does.** Your guild's emblem and tag stand on your
player card for everybody to see, and beside your name in Zosma. Meet a
guildmate, and their name also says "Guildmate". Click a stranger's emblem
to open their guild's card and ask to join. A switch hides your own mark.

**Why it is still fun in the second week.** Seeing your emblem on a stranger
in the square is a small surprise that keeps happening. It is also how
guilds find new members without advertising in chat.

**What it can reuse.** The emblem's 24-pixel art, the player card's guild
line, which shows only on your own card today, and the town server's stamped
names.

**Size:** M. **Server:** yes: the player card, and a stamped mark in the
town ticket. **Migration:** no.

**As built (game half, 2026-12-25):**

- By a name in town: the emblem, then "Noor [WMCW]", and "Guildmate" at the
  end for one of your own Guild. In the square, the districts, the regions,
  the café and the Stadium.
- On another player's card the Guild is a button: it opens that Guild's own
  card on the Guild Roll, where one asks to join. In town, a click on the
  player opens their card, as before. The emblem over a head is too small to
  be a target of its own.
- The switch is on your own player card, "Show my Guild to other players". It
  is on until a member turns it off, and it covers the card and the name
  together. Your own card names your Guild either way.
- Only the server puts a mark on anybody. The game never sends its own, and it
  reads none off what a party-mate's game says: a party-mate shows theirs
  while both are in Zosma.
- In Zosma a changed mark needs a new town session, as a new display name
  does. The game takes one by itself at the next safe spot.
- Hiding the mark and being in no Guild look the same to everybody else.
- Until the server sends the mark, nothing shows and there is no switch.

### 6. The home of the week

**What a member sees and does.** Each week one member's home is the guild's
home of the week. The banner stands at its gate, and the hall's corner
offers "Visit Kit's home". The turn passes by itself. Nobody votes. Below
it is a list of every guildmate's open home, with "changed since your last
visit" on the ones that have.

**Why it is still fun in the second week.** It is a different home every
week, and a kind reason to tidy yours before your turn. Decorating has had
no audience, and this is one.

**What it can reuse.** Home visits, home uploads with their dates, and the
emblem.

**Size:** M. **Server:** yes, one route: the open homes of my guild.
**Migration:** no, since the week's number picks the turn.

**As built (game half, 2026-12-25; [pictures](previews/guild-homes/README.md)):**

- The hall's banner says "Home of the week: Kit" while the Guild has no night
  (idea 7), and opens the Guild's own
  card, where Visit home stands beside Kit's name with the other open homes
  below. Until the homes are known the banner says the Guild's name.
- Only homes open to **everyone** take a turn, so every member is shown the
  same home. A friends-only home is in the list for its owner's friends and
  never has the week. A closed home is not mentioned.
- The homes keep one fixed order and the week's number picks from it. With
  two or more open it is another home each week. A door opened or shut in the
  middle of a week can move the turn, because nothing is stored.
- In your own week it says so, with nothing to visit.
- "Changed since your last visit" is remembered on the device, from visits
  that set out from a guildmate's card or this list.
- **The banner at the gate** (2026-12-29; `node scripts/capture-guild-corner.cjs --gate` takes its pictures).
  A camp has no gate of its own, so it stands by the road in, near the road
  sign. It is the hall's banner on a wooden post, one picture in the 2D and the
  3D camp. Only members of that Guild see it: on a visit to the home of the
  week, on a party-mate's own plot in their week, and on their own plot in
  their own week. It is scenery: nothing to press, nothing solid and no words,
  since the hall and the Guild's card say whose week it is.

### 7. Guild night

**What a member sees and does.** The leader or an officer picks one evening
a week and one thing to do from a short list: the raid, Spinda's Café,
fishing, the Colosseum or a home visit. Every member sees it in their own
local time, on the corner's banner and once on entering the square that day,
and can press "I'll come". At the hour, everybody who said so sees "Guild
night has started in the square".

**Why it is still fun in the second week.** A habit is the best reason to
come back. A small guild is empty most of the day, and one shared hour is
when it is not.

**What it can reuse.** Every activity on the list, Zosma as the meeting
place, party invites in the square, and the game's weekly clock. Parties
hold eight, so a bigger night splits into several.

**The reward** (owner, approved 2026-12-26). Two guildmates who met and both
finished the same activity on the night get 10,000 Poké each, once a week. Any
of the five counts, whatever was picked. Saying "I'll come" earns nothing. It is
the one idea here that gives Poké, and [doc 107](107-guild-night-reward.md) has
the rules.

**Size:** M. **Server:** yes, the evening and who is coming. **Migration:**
yes, one small table. The reward adds a table and a migration of its own.

**As built (game half, 2026-12-25):**

- Guild night is the first section of the Guild's own card: the day and time
  in the player's own time zone, what the guild will do, the portraits and
  names of who is coming, and one button, "I'll come" or "I can't come after
  all". It names nobody else and counts nothing. With no night a member sees
  no section.
- The leader and officers pick it on a page of its own: a weekday, a time on
  a quarter hour and one of the five things to do. It starts on Friday at
  20:00, or on the night the guild has. Changing only what to do keeps the
  evening, and everybody who said they are coming.
- After a change, Pick and Stop stay in reach and say when the next change
  may be. Stop asks first, because it takes the day's one change.
- The hall's banner says "Guild night: Friday at 8:00 PM" in place of the home
  of the week, which stays on the card.
- **On the day** (the player's own calendar day), entering the square says
  what tonight is, once a night, to every member.
- **At the hour**, whoever said "I'll come" sees that it has started, wherever
  they are in the game. Entering the square while it is on says it too, if
  they have not seen it. Nobody else hears that it has started.
- Both lines wait for another notice to go, and the second for a tab somebody
  is looking at. What was said is remembered on the device.
- A weekday a week or more ahead carries its date.

**The reward, as built (both halves, 2026-12-26; behind a server flag that is
off):**

- Under the night, the card says how to earn it, or where the player stands. It
  says it to that player alone, and never names who took part or who did not.
- It is collected by itself on entering the square, with one line of thanks.
- While the flag is off nobody can earn it, and the card is as above.

### 8. The Guild's book

**What a member sees and does.** A book on the corner's floor, with a page
for each week, in the game's own words: "Ren joined." "Ana and Bo cleared
the raid: Rayquaza." "Noor answered two calls for help." "All five lamps
were lit." Members' portraits stand beside the lines.

**Why it is still fun in the second week.** One page is dull, and ten pages
are a story. It is also the answer to the player in §2 who wanted to see
their rescues land in the guild.

**What it can reuse.** Join dates, rescues, raid claims, and idea 2's
finished weeks. The sentences are fixed and translated, as in the dungeon
log.

**Size:** M. **Server:** yes, one route that reads a week. **Migration:**
no, as long as a page is worked out from what is already stored.

**As built (game half, 2026-12-25):**

- The book lies open on the rug before the stone seat, bound in the Guild's
  first color with a ribbon of its second. The same drawing heads the dialog.
- It opens on this week. The two arrows, Page Up and Page Down or the pad's
  triggers turn it, from the week the Guild was founded to this one.
- A page has, in this order: who founded the Guild (its first page only), who
  joined, one line for each member who answered calls for help, who cleared
  the raid, and the lamps once all were lit. It says no day: a member's
  rescues are added up over the week. The lines keep the server's order, by
  day and then by account, never by a count.
- A page with nothing on it says "This page is blank." and no more.
- Only current members are named, never one the player has blocked or muted.
  A line that would name nobody is left out.
- The book is there only once this week's page has been read. With a server
  that has no such route, or with no connection, the rug is empty and nothing
  is said. A page that cannot be read while the book is open says so, with Try
  again.

## §5 What is not proposed

| Not proposed | Why |
|---|---|
| A guild bank or shared storage | Decided against in doc 87 §6.2: a second way to hand goods around, outside the checked market |
| Guild levels, or perks such as more Poké | Power for being in a guild, and pressure on those who are not |
| A guild ranking, or guild against guild | It rewards the largest guild, not the one that plays together |
| A room of its own for each guild | The owner decided there is one hall. Idea 1 is the home that fits that |
| A message of the day, or a guild description | Free text from one person, kept and shown to strangers, which somebody would have to moderate |

## Open items

The owner approved all of these on 2026-12-24.

- #7803 done (idea 1): the Guild's corner in the hall.
- #7806, #7807 (idea 2; one migration): five lamps a week. The game half is built. It shows nothing until api-time sends `lamps` and `pennants`.
- #7813, #7808 (idea 3; after Friends chat, #7144): a Guild channel, and who is around. The game half is built, against pmd-shared `3b92792c`. It shows nothing until the town server and api-time have their halves.
- #7804, #7805 (idea 4): guildmates' calls for help first. The rescue board is built. The small flag on a guildmate's Pokémon in the hall's corner is not: a call says that a guildmate posted it, never which one.
- #7809 (idea 5; after the tag reset): the Guild's mark on cards and in town. The game half is built. It shows nothing until the player card carries `guild`, the relay stamps presence `gm` from the town ticket, and `GET /pmd/guilds/mine` says `markShown`.
- #7814 (idea 6): the home of the week. The game half is built. It shows nothing until api-time answers `GET /pmd/guilds/mine/homes`. The banner at the home's gate is built, and waits for the same answer.
- #7810 (idea 7; one migration): Guild night. Both halves are built. The game shows nothing from a server that sends no `night`.
- #8007 (idea 7's reward; one migration): built, behind a flag that is off. The rollout is left ([doc 107 §10](107-guild-night-reward.md#10-build-steps), step 7).
- #7811 (idea 8): the Guild's book. The game half is built, against pmd-shared `4eb1d5c`. There is no book until api-time answers `GET /pmd/guilds/mine/book`.
- #7802 (§3): the server's half of the repairs. Until api-time answers `PATCH /pmd/guilds/mine/settings`, saving the Edit page says the Guild Roll is not available right now.
- #7812 done (§3): the line in the square, Rename and Edit.
- #7816, #7817 done (owner, from a player, 2026-12-24): when each guildmate was last online, beside the team name on the Guild's own card. It shows nothing until api-time sends the times.
