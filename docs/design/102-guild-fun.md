# 102. Guilds: eight ideas to make a guild fun to be in

_Provenance: **a proposal, nothing in it is approved** (fleet job 11570,
2026-12-24). The owner asked for it the same day: "We need the guild to feel
more fun to use". Those words are the only owner decision here. **Nothing is
built without the owner's yes.** "Today" was read in pmd-online `a10ba2007`
and in the guild contract of `libs/pmd-shared` `879bb77`. api-time's own code
was not in this checkout, so what the server does is taken from that contract
and from [doc 100](100-fair-play.md), which did read it._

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

## §4 The ideas, best first

**What holds for all eight:**

- **No power.** Nothing here gives an item, Poké, rank points, a stat or a
  shop. A player with no guild misses company and decoration, never strength.
- **No contest.** No idea ranks guilds, or members inside one.
- **No blame.** The game never says who did not take part, or how long
  somebody has been away.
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

**How it could be abused.** Little. Names are already filtered. The lead
species comes from the player's save, so an edited save could show a
legendary there, which hurts nobody. A muted or blocked player is never
drawn. The stand-in shows the ordinary form and colors, because the card
carries only the species.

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

**How it could be abused.** Extra accounts could light lamps, and the server
takes a board job or a rescue largely on the game's word (doc 100 §2). That
is why the prize is a picture only your own guild's members and visitors to
its card see. It cannot be sold, traded or ranked. Only things done after
joining count, so nobody can be hired for an evening's old rescues. The
fixed row means a leader gains nothing by removing quiet members.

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

**How it could be abused.** This is the idea with real risk: up to 30 people
who may not know each other, in a game children play.

- Off until the member turns it on, as Friends chat is.
- Every line is filtered, and can be reported. A blocked player is not heard,
  in either direction.
- A removed member stops hearing it within 15 minutes, which is how long the
  server's signed list lasts, and at once when their own game refreshes it.
- "Who is around" shows only members who turned the channel on. It gives
  words, never a clock time or a last-seen date.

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

**How it could be abused.** Guildmates could take turns fainting for the
reward. The server's limits already cover that, and they do not change: five
paid rescues a day, and a limit for each pair of players. **No guild-only
SOS:** hiding a call from everybody else would leave stranded players
waiting longer.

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

**How it could be abused.**

- A tag with a hidden meaning gets a far larger audience. So the admin's tag
  reset (§3) ships first, and the emblem's report button stays.
- Tags are not unique, so two guilds can share one. The emblem and the full
  name are always one press away.
- The mark comes from the server, never from a player's own game, so nobody
  can wear a guild they are not in.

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

**How it could be abused.** Hardly. A closed home stays closed and its turn
is skipped. A friends-only home stays friends-only, guildmate or not. There
is nothing to type, so the only message is furniture.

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

**Size:** M. **Server:** yes, the evening and who is coming. **Migration:**
yes, one small table.

**How it could be abused.** The activity and the hour come from lists, so
there is nothing to write. It changes at most once a day, so it cannot be
used to nag. The list shows who is coming, never who is not. It is worth
building only when idea 3 lets people talk on the night.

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

**How it could be abused.** It says what members did, so only members can
read it. It names days and never hours. A member who leaves disappears from
it, as their rescues already leave the card.

## §5 What is not proposed

| Not proposed | Why |
|---|---|
| A guild bank or shared storage | Decided against in doc 87 §6.2: a second way to hand goods around, outside the checked market |
| Guild levels, or perks such as more Poké | Power for being in a guild, and pressure on those who are not |
| A guild ranking, or guild against guild | It rewards the largest guild and extra accounts. The server cannot check what it would rank (doc 100 §2) |
| A room of its own for each guild | The owner decided there is one hall. Idea 1 is the home that fits that |
| A message of the day, or a guild description | Free text from one person, kept and shown to strangers, which somebody would have to moderate |

## Open items

No ticket exists for any of these yet. Each waits for the owner's answer to
§1.

- none (idea, not approved: §4, idea 1) your Guild's corner in the hall.
- none (idea, not approved: §4, idea 2; one migration) five lamps a week.
- none (idea, not approved: §4, idea 3; after Friends chat, #7144) a Guild channel,
  and who is around.
- none (idea, not approved: §4, idea 4) guildmates' calls for help first.
- none (idea, not approved: §4, idea 5; after the tag reset of §3) the Guild's
  mark on cards and in town.
- none (idea, not approved: §4, idea 6) the home of the week.
- none (idea, not approved: §4, idea 7; one migration) Guild night.
- none (idea, not approved: §4, idea 8) the Guild's book.
- none (small repairs, not approved: §3) a notice for invites and answers;
  the leader's rename button; changing the tag, the emblem and "Open to new
  players"; an admin's tag reset.
