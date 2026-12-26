# 107. A reward for taking part in guild night

_Provenance: **approved by the owner on 2026-12-26: yes to all four recommendations in §9.** The wish is
the owner's (2026-12-25): "it would be nice if you get some kind of reward for
doing a guild activity/night together, only those who took part can get the
reward. not sure what kind of reward. maybe poke? 10,000 poke? but we'd need a
way to detect that they achieved it which will require server changes".
Everything else here is an automated job's proposal. **Steps 1 to 6 of §10 are
built, behind a flag that is off.** §10 says how, and where that differs from
the plan. Step 7, the rollout, is open. For the plan, the code was read at
pmd-online `fac82580c`, pmd-shared `4eb1d5c` and api-time `7d47725c`. Guild
night itself is
[doc 102 §4, idea 7](102-guild-fun.md#7-guild-night)._

## §1 In one screen

**On guild night, do one of the five activities with a guildmate, and you each
get 10,000 Poké. Once a week.**

| Part | Recommendation |
|---|---|
| **Taking part** | You and at least one guildmate both finish the same activity during the night (§2) |
| **Which activity** | Any of the five, whatever the leader picked (§2) |
| **"Together"** | You met in Zosma during the night, or were on the same raid (§3) |
| **When** | From 30 minutes before the hour until one hour after the night ends (§4) |
| **The reward** | 10,000 Poké for each player, straight into the save (§5) |
| **How often** | Once a week for each player, whichever Guild they are in (§6) |
| **Server** | One new table, two new routes, one migration. The town server does not change (§7) |

- Pressing "I'll come" earns nothing, and nobody has to press it. Whoever turns
  up and plays earns the reward.
- Whoever is not there loses nothing and hears nothing. No page, line or answer
  says who did not come, or who did.

**The main finding.** For four of the five activities the server knows nothing
today about who played with whom. But the town server already signs a short
pass that says "these two accounts are in the same room right now". It is what
opens a player card. With that pass the server can check that two guildmates
met, with no change to the town server.

**One rule of doc 102 changes.** Its §4 says that no guild idea gives Poké. This
is the one exception, which the owner asked for and approved. The other seven
ideas stay as they are.

## §2 What counts as taking part

At least **two members of the same Guild** finish the **same** activity on the
same night. One guildmate is enough: a small Guild has few people on at once,
and a party holds eight at most. Winning is never needed.

| Activity | You have taken part when | About how long |
|---|---|---|
| **The raid** | You reach the boss in the same party, win or lose | 50 minutes |
| **Spinda's Café** | You work one whole shift together | 4 minutes |
| **Fishing** | You land 10 catches each | 5 minutes |
| **The Colosseum** | You each finish one run, win or lose | 2 to 6 bouts |
| **A home visit** | You are in the same home for 5 minutes, with its owner or with another guest | 5 minutes |

These numbers are first values. They sit in one table, so one can change
without the others. What exactly counts towards each was decided in the build,
and is in §10 under step 5.

- **The raid** may be one a player has already claimed this week. They still
  help, and they still took part.
- **The café's Weekly Shift** does not count, because it is played alone.
- **The Colosseum** has no shared run today. Two guildmates each play their own.
  If watching a friend's run is built one day (doc 64 §8, M2), that can count too.

**Why any of the five.** The leader's pick is a plan, not a test. The raid is at
dungeon level 60, far too hard for a new member. If two others fish that
evening, that is guild night too. It also means that a change of plan at the
last minute costs nobody anything.

## §3 What the server knows, and what is missing

| Activity | What the server has today | What is missing |
|---|---|---|
| **The raid** | Each player's raid run, with the time it began and the party's shared run id (kept 30 days). The prize claim, once a week | That the run reached the boss, for a player who already has this week's prize |
| **Spinda's Café** | A player's best Weekly Shift, which is a solo shift. The Zosma café's crew and orders are held in the town server's memory, never stored, and that café is not open yet | Every shared shift |
| **Fishing** | Nothing about a cast or a catch as such | Everything |
| **The Colosseum** | One Daily Card result a day, for the friends ranking | Every other run, and who was around |
| **A home visit** | The request that fetches a home, which is not kept. A visit inside a party never reaches the server | Everything |

Three more facts matter for all five:

| Fact | Where it is | Is it enough? |
|---|---|---|
| **The night** | The guild night table: the hour, the activity and who said "I'll come" | It keeps no past night and is overwritten when the leader moves it (§4) |
| **Membership** | Who is in the Guild, and since when | Yes |
| **Who is in Zosma** | A town ticket says that an account asked to enter. It says nothing about when it left, where it went or whom it met | No |

### The proposal: two small reports, and the server puts them together

1. **"We met."** When the game sees a guildmate in the same room in Zosma during
   the night, it asks the town server for the pass it already gives out for
   player cards, and sends it to api-time. The pass names both accounts, lasts
   60 seconds, and is signed by the town server, so api-time does not have to
   take the game's word. One pass counts for both players.
2. **"I finished it."** When an activity in §2 is done, the game says which one.
   For the raid, api-time also checks its own records: both players have a raid
   run with the same party run id, begun during the night, and long enough ago
   to have reached the boss (the time a raid claim is already judged by).

The reward is earned when two members of the same Guild have both finished the
same activity, and one of them met the other. A shared raid run counts as
having met.

**What this rests on.** For the café, fishing, the Colosseum and a home visit,
"I finished it" is the game's own word, as it is for a board job today. The
limit of one reward a week (§6) is what keeps that fair.

**Where it does not reach:**

- Two guildmates who never enter Zosma can earn it only by the raid. Guild night
  starts in the square, so most will have met there.
- If Zosma is so full that it has opened a second world, guildmates in different
  worlds have not met until one of them switches.
- The game knows a guildmate in town by the Guild's mark. For a member who hides
  it, the game asks when the two are in one party, or when the other player's
  mark is shown.

### Other ways that were looked at

| Way | Why not |
|---|---|
| Let the town server record who was there and tell api-time | It keeps nothing today, on purpose. It would also not know who fished or visited a home |
| Pay everybody who was in the square at the hour | Standing there is not doing something together |
| Pay only for the raid | The server knows it best, but it leaves out new members and four of the five activities |
| Let the leader say who came | It names people, and it makes one player the judge of the others |

## §4 The window

| When | What happens |
|---|---|
| **30 minutes before the hour** | Meeting and playing begin to count, for those who are early |
| **The night, 3 hours** | As today |
| **One hour after it ends** | What was still going on can be finished. A raid takes about 50 minutes |

- **Time zones.** The night is one moment for everybody, stored as an instant.
  Each player sees it in their own local time, as today. It comes round by New
  York's clock, so it moves by an hour for some players when the clocks change.
  The server's clock decides, never the player's.
- **Which week it belongs to.** The week in which the night starts. The week
  turns on Monday at 02:00 New York time, with the raid. A night that starts
  late on Sunday counts for the old week, even if it ends in the new one.

**If the leader changes the night.** Today it can be changed once in 24 hours.
That stays as it is:

| Change | What it means for the reward |
|---|---|
| Moved to later the same day, before it starts | The new hours count |
| Moved while it is on | Whoever has begun can finish, and a guildmate can still join them until the new hours open (§10). For everybody else the new hours count |
| Stopped while it is on | The same: whoever has begun can finish |
| Moved to another day of the same week | Still one reward for that week |
| Moved to next week | Next week's reward |
| Only the activity changed | Nothing: any of the five counts |

For this the server writes down which night a player's first report belongs to.
Later changes to the guild night table then no longer matter to them.

## §5 The reward

**10,000 Poké for each player who took part. The same for everybody.**

What 10,000 Poké is worth, by what dungeons pay in Poké an hour
([doc 06 §3.10](06-items.md), an estimate that leaves out job rewards and
sales):

| Where the player is | Poké an hour | 10,000 Poké is |
|---|---|---|
| Dungeons 8 to 10 | about 1,600 | 6 hours of play |
| Magma Cavern | about 3,000 | 3 hours 20 minutes |
| Dungeon 40 | about 7,300 | 1 hour 20 minutes |
| Dungeon 61 | about 10,700 | 55 minutes |
| The last dungeons | about 18,500 | 30 minutes |

Beside the other rewards for playing with others, or for the week:

| Reward | What it gives |
|---|---|
| **Guild lamps and pennants** | Pictures only |
| **The raid** | A shiny legendary, and 2,000 Poké in the Post Vault, once a week |
| **The Weekly Trial** | Up to 4,000 Poké in the Post Vault, once a week |
| **Answering an SOS** | 750 Poké in the Post Vault |
| **A five-star board job** | 1,500 Poké |
| **Play Yard and pond tickets** | At most 12 and 10 a day, for decoration. The game counts a Play Yard ticket as 25 Poké, so a full week of them is about 2,100 |
| **Renown** | Looks only, never Poké |

What it buys: one TM (6,000 to 9,000), or the second home loan (9,000). The
fourth home loan is 45,000.

**So 10,000 is a large payment,** more Poké than anything in the table above. It
is a small thanks for a player near the end of the game, and a big one for a new
player, who has earned about as much from all first clears up to dungeon 10.
That is acceptable here: it comes once a week, it cannot be earned alone, and it
gives a Guild a good reason to invite somebody new. The other choice is 5,000.

**Into the save, not the Post Vault.** The Post Vault's Poké is the money
players trade with, and everything the server pays into it moves the prices for
everybody. Poké in the save is the player's own, and it is what the shop, the
bank and the home loans take. It is paid in town, so a player can put it in the
bank before setting out.

**Not chosen:** more for a larger group (it would make a small Guild worth
less), a bonus for the leader, a streak over several weeks (missing one would
cost something), or tickets (at most 22 a day are given today, and they buy
only decoration). A keepsake for the first guild night would be a nice extra
later, but it needs art.

## §6 Who gets it, and how often

- **Once a week for each account,** whichever Guild it is in. The database holds
  this, not only the code: there can be one paid row for each player and week.
- **Two accounts at least,** both members of that Guild when the night began.
  Somebody who joins during the evening can earn it from the next night on. A
  Guild of one can earn it once a second member has joined.
- **Moving the night or changing Guild** never gives a second reward in the same
  week. A player who already has this week's still counts as company for a
  guildmate who does not.
- **A reward that was earned stays earned.** Leaving the Guild, or the Guild
  being disbanded, takes nothing away.
- **An account on hold** earns nothing, as with every other server reward.
- **Two save slots:** the account has one reward a week. It goes to the save
  that is in the square when it is collected.
- **Missing a week costs nothing.** There is no streak and no reminder
  afterwards. The state of the reward is told to the player alone.

## §7 The server's part

### What is stored

One new table, `pmd_guild_night_part`: one row for each player and night, from
their first report. **It needs one migration,** which only adds the table.

| Column | What it holds |
|---|---|
| `user`, `guild`, `nightStartsAt` | Whose, in which Guild, on which night. Unique together. The row stays if the Guild goes |
| `met` | The guildmates the player met that night, by account id |
| `done` | Each activity finished, and when |
| `paidWeek`, `paidPoke`, `paidAt` | The week it was paid for, the amount and the time; empty until earned. **`user` and `paidWeek` are unique together** |
| `collectKey`, `collectedAt` | Which save took it (below) |

Rows that earned nothing are deleted after 30 days, at that player's next
report. Paid rows stay, as raid claims do, and resetting a save does not hand a
week back. Nothing in the table is shown to other players.

### Routes

| Route | What it does |
|---|---|
| `POST /pmd/guilds/mine/night/part` | A report: up to 10 passes ("we met"), an activity ("I finished it"), or both, with the night's `startsAt`. Sending one again changes nothing. When it completes a pair, both players are paid in the same transaction, under the Guild's lock. It answers with the caller's own state |
| `POST /pmd/guilds/night-reward/{id}/collect` | Hands over a reward that was earned. It is not under `mine`, so it also works for somebody who has left the Guild |
| `GET /pmd/guilds/mine` (exists) | Gains an optional `nightReward`: the amount, the caller's state (`open`, `waiting` for a guildmate, or `earned`) and what is ready to collect. It stands beside `membership`, not inside it, for the same reason |

Three new refusals:

| Refusal | Route | When |
|---|---|---|
| `night-not-on` | The report | It is no night of this Guild's, it is outside the window, or the flag is off |
| `joined-too-late` | The report | The player joined after the night began |
| `reward-gone` | The collect | There is no such reward, or it is not this player's |

A pass that names somebody outside the Guild is left out without a word. The
report route has a rate limit of its own, 60 an hour, because the Guild routes'
60 writes an hour are meant for running a Guild.

### How it reaches the save

As a gift of Poké does ([doc 81 §4](81-admin-money-and-item-gifts.md)), since
the save's Poké is the game's to add:

1. In the square the game reads the Guild, as today, and sees a reward ready.
2. It collects it with a key it made up and stored first. The server keeps that
   key and answers whether this save is the one that took it.
3. If so, the game adds the Poké and a receipt in one write to the save. A lost
   answer or a second try finds the receipt and adds nothing.

It happens by itself. There is no button to find, and a player who earned it
while waiting for a guildmate gets it the next time they enter the square.

### Order

**The server first, the game after.** An older server sends no `nightReward`,
and the game then shows nothing about a reward. The server's half sits behind a
feature flag, `pmd.guild_night_reward.enabled`, that starts off. While it is
off, nothing can be earned, and `nightReward` is sent only to a player with a
reward left to collect from before it was turned off. The numbers of §2, §4 and
§5 are in the shared contract, so both sides read the same ones, and the server
alone decides.

The server's support tools count the reward as Poké the server gave, as they do
for a gift, so it never looks like a surprise in a save.

## §8 The words a player reads

Built with these words, and in Spanish and Japanese too. `{{amount}}` is
"10,000".

| Where | Words |
|---|---|
| The Guild's card, under guild night | Do one of these with a guildmate on guild night, and you each get {{amount}} Poké. Once a week. |
| The list below it | The raid: reach the boss together, win or lose. |
| | Spinda's Café: work a whole shift together. |
| | Fishing: land 10 catches each. |
| | The Colosseum: finish a run each, win or lose. |
| | A home visit: spend 5 minutes in the same home. |
| Below the list | Meet up in Zosma first, so we know you came together. |
| Finished, no guildmate has yet | You're done! You get your {{amount}} Poké once a guildmate you met tonight has done it too. |
| Has this week's | You have this week's {{amount}} Poké. |
| Joined during the night | You just joined, so your first reward can come on the next guild night. |
| In the square, when it is collected | Thanks for coming to guild night! You got {{amount}} Poké. |

- The line in the square on the day, and the one at the hour, stay as they are.
- "Waiting" shows only on the night itself. Afterwards the card shows the first
  line again. It never says that a week was missed.
- The line in the square names nobody.

## §9 Questions for the owner

Answered 2026-12-26: the recommendation, all four times.

| # | Question | Recommendation | The other choice |
|---|---|---|---|
| Q1 | Is it 10,000 Poké for everybody, as the one exception to "no guild idea gives Poké" (doc 102 §4)? | **Yes, 10,000.** One TM a week. A big help early, about an hour of play late | 5,000 |
| Q2 | Does only the activity the leader picked count, or any of the five? | **Any of the five.** The raid is too hard for new members, and a change of plan should cost nobody the reward | Only the picked one |
| Q3 | How many must take part? | **Two:** you and one guildmate. Small Guilds can then earn it too | Three |
| Q4 | Is it all right that guildmates must have met in Zosma, except on a raid? | **Yes.** It is the only proof the server can check for itself, and guild night starts in the square anyway | Take the game's word for it, so that a party outside Zosma counts too |

## §10 Build steps

Sizes as in doc 102: **S** is one small ticket, **M** two or three.

| # | Step | Where | Size | After | State |
|---|---|---|---|---|---|
| 1 | The contract: the numbers, `nightReward`, the two routes and their three refusals | pmd-shared | S | the owner's answers | Built |
| 2 | The table and its migration, both routes, the pairing, the clean-up of old rows, the state in `GET /pmd/guilds/mine`, the flag (off) | api-time | M | 1 | Built |
| 3 | The support tools | api-time | S | 2 | Built |
| 4 | The game reports a meeting and a raid | pmd-online | M | 1 | Built |
| 5 | The game reports a café shift, fishing, a Colosseum run and a home visit | pmd-online | M | 4 | Built |
| 6 | The card's lines, collecting in the square, and the words in three languages | pmd-online | M | 1 | Built |
| 7 | The rollout: deploy the server (2 and 3), then the game (4 to 6). The flag stays off until the owner turns it on | all | S | 6 | **Open** |

### Where the build differs from the plan

| The plan | As built |
|---|---|
| The collect route and the clean-up of old rows were step 3 | Both came with the table, in step 2. Step 3 is the support tools alone |
| Two new refusals | Three. `reward-gone` is the collect route's (§7) |
| §2 said how much of each activity is needed, not what counts towards it | Decided in the build (step 5 below) |
| A shift worked together, and a home shared, with a guildmate | The game counts them with anybody. The server then asks that two guildmates met and both finished that activity, not that it was the same shift or the same home |
| A guildmate can join somebody who began a night that was moved | Only until the new hours open, and only if their own game had noted the night before it was moved. Otherwise the game reports the new night, or nothing, though the server would still take the old one |

### What was built

**Step 2** (2026-12-26). `GuildNightRewardService` is the only writer of
`pmd_guild_night_part`.

- There is no timer for the clean-up. A player's own report deletes their rows
  that earned nothing and are over 30 days old.
- A raid counts for two players only when both reported it and both have a run
  with the same party run id, begun inside the window and old enough to have
  reached the boss. One reported too early counts at the next
  report of either player.
- An account on hold is refused, and is paid nothing for what it reported
  before. Its guildmate is still paid. What the account had earned earlier can
  still be collected.

**Step 3** (2026-12-26). The two wealth signals of the support tools and the
scan of a save take a collected reward off, as they do a gift. One that was
earned and not collected is in no save, so they do not count it.

**Step 4 is built** (2026-12-26). An activity calls `GUILD_NIGHT_REPORT.did`;
`GuildNightReportService` adds it up and sends it, and
`GuildNightMeetingsService` asks for the passes. The dungeon reports a raid.

- A report that got no answer is kept on the device and sent again while the
  night counts. A refused one is not.
- A raid is reported each time its boss is reached, because the server looks at
  who was on that run. Any other activity is reported once a night.

**Step 5 is built** (2026-12-26). Each of the other four calls `did` too:

| Activity | Counted | Not counted |
|---|---|---|
| Spinda's Café | Each day a party closes, for every chef who cooked it (`RestaurantScene.payClosedDay`) | The tutorial, the Weekly Shift, a solo kitchen, a spectator, a day that was already settled |
| Fishing | Each catch landed at the pond, a Pokémon or an item (`FishingService`), let go afterwards or not | A Pokémon sent back because storage is full, a catch in a dungeon |
| The Colosseum | Each run won, lost or cashed out, the Daily Card too (`ColosseumRunService`) | A run Marowak calls off |
| A home visit | Each full minute with somebody else on the same plot, yard and rooms alike (`HomeCompanyService`) | A model home, a visit still knocking, the owner being elsewhere |

- Being alone, or leaving the home, starts the minute that was running again.
  Minutes already full stay counted.

**Step 6 is built** (2026-12-26). `GuildNightRewardComponent` is the card's part,
and `GuildNightCollectService` collects.

- The lines stand under guild night on the Guild's own card. A leader or an
  officer sees them before a night is picked too. A member of a Guild with no
  night sees none.
- "Waiting" goes when the window closes, with the card open too.
- The key is kept on the device, for one save slot. It is stored before it is
  sent, and nothing is sent if it could not be stored.
- The game asks again after a lost answer, a reload or a second tab, under the
  same key. The receipt in the save, `guild.night.<id>`, keeps the Poké from
  being added twice.
- Several rewards that are ready are collected together, the oldest first, with
  one thank-you for the sum.

The tests show that a pair is paid once however the reports arrive; that a
player is paid once a week across two Guilds and a moved night; that "I'll come"
with no report pays nothing; that a member who joined after the start is not
paid; that a night moved while it is on still pays whoever had begun; and that a
reward collected twice is added once.

## Open items

- #8007: step 7, the rollout. The server is deployed first, then the game, and the flag stays off until the owner turns it on. Steps 1 to 6 are built.
- none (an idea, not planned): a keepsake for a player's first guild night (§5). It needs art.
