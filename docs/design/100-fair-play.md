# 100. Fair play online: every way one player's edited save reaches another player, and the smallest root fixes

_Provenance: **approved by the owner on 2026-12-22, all 11 steps in §7's
order (§7.1).** First written as doc 97 by fleet job 11102 on 2026-12-22 (ticket #7153). The owner
answered "not yet" the same day and asked for a fuller study, job 11130
rewrote it under this number (97, 98 and 99 are taken), and job 11158 recorded
the approval and added §1.10. Nothing here is built. Every server fact was read in the code: api-time `5e46d57f`, pmd-contracts `ed9e6ee`, pmd-online
`e491c950f`, brobot `46abe8b`, and the Minecraft server's `minecraft-monday`
`master`. Line numbers are from those commits and will drift. A bare file
name in a server citation is under api-time's `src/app-modules/pmd/`. **This repository is public**, so this document says
what can happen and who it hurts, and not how to do it. The how, with the
exact line of each missing check, is in the maintainers' private record,
`records/pmd-online/audit/2026-12-fair-play-gaps.md`, under the same path
numbers (P1 to P31)._

> **Owner (2026-12-21, #7153):** "We need to work towards making our online
> service more fair and rewarding for players who don't cheat. But we can't
> rely on updates like this to bandage fix larger issues in this domain."

> **Owner (2026-12-22, on the first draft):** "We need this to be more
> thorough. Aren't we planning on making a way for pokemon to be registered
> more often? If players can game that system, or if players load in a bunch
> of items and money, can't they go online and purchase things or influence
> the market/drop items for other players that can kill the economy? There
> are likely many other examples that can leak into affecting other players."

## In one screen

**The owner's questions, answered from the code:**

| Question | Answer |
|---|---|
| Can a player load in money and buy on the market? | **No.** The Post Vault has its own wallet, and only the server puts Poké in it. No route takes Poké, items or Pokémon from a save (§1.2). |
| Can they sell edited items or Pokémon there? | **No.** Only goods the server made can be listed. Today **no Pokémon can be listed at all**, registered or not. |
| Can they still hurt the market? | **Yes, more slowly.** The server pays vault Poké for board, rescue and raid claims it cannot check. About 17 accounts claiming the most every day could buy out the whole Kecleon Import stall, every day (§1.9). |
| Can they drop items for other players? | **Yes, today, with nothing but an edited save.** The goods end up in the other player's real save. They cannot reach the market from there. They can spoil that player's game and make an honest save look edited (§1.3, §1.4). |
| What can a registered fake do? | **It can go to the Minecraft server**, where other players meet it. A seal vouches for the species and the coat. The level and the moves come from the save. This is the worst path found, and **easier registering would widen it directly** (§1.1). |

**What is new since the first draft.** That draft covered 8 surfaces. This one
lists 31 paths, and three things changed the order:

1. **Minecraft and Twitch are the open doors**, and the first draft missed them.
2. **Party play pushes goods and results into honest saves**, and the player
   on the receiving end is the one our save checks would then flag.
3. **An economy flood would be hard to see today.** The figures exist, and
   nothing adds them up.

**Recommended (§7):** watch the economy, close the doors to the other games,
stop rewards that take from somebody, make a ban count everywhere, and give
the party its own rules. Then match paid claims to runs, limit the stall, and only then
make registering easier, under the five rules of §4.6.

## §1 Every path, one by one

**Needs** says what it takes: **S**, an edited save and the ordinary game;
**M**, a modified game; **A**, extra accounts. "Server can tell" is about
api-time.

### §1.1 Registering a Pokémon, and what a registered fake can then do

**How a Pokémon gets registered today.** The server decides the species (or
checks it against a fixed list) and always decides the coat. It takes the
event itself, a clear or a recruit, on the game's word.

| Source | Limit today | Where |
|---|---|---|
| Quiz starter, partner | 16 starters and 1 partner in each of 2 save slots | `pmd.service.ts:3066-3097`, `:3106-3132` |
| Wild recruit | 3 a run, 8 a day | `acquisition/acquisition.service.ts:381-412` |
| Egg | One for each board notice that carries one, a day later. A board carries one every other day on average, 3 at most | `pmd.service.ts:3221-3286` |
| Weekly raid | 1 a week, always the shiny legendary | `pmd.service.ts:3148-3190` |
| Brought from Twitch (brobot) or Minecraft | **No daily limit** | `transfer/brobot-transfer.service.ts:178`, `minecraft/travel/minecraft-travel.service.ts:283-315` |
| A gift from an admin | By hand | `gifts/gifts.service.ts:534-549` |

**The planned easier registering.** I searched every design doc, the private
records, the open pull requests and the recent branches of the game, api-time
and pmd-contracts. No written plan to register Pokémon more often exists
there. (The fleet board is not readable from this job, so a ticket may say
more.) The nearest things are doc 28's quote from the owner, "we can later
add a way for users to verify their client side pokemon", whose one design
was withdrawn (doc 28 §3.1.12) because a save cannot be its own evidence, and
the `event` source, which has no design. So this document does not judge a
plan. It gives the rules any such plan must keep (§4.6).

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P1** | **Sent to Minecraft** | S | Send a registered Pokémon there at a level and with moves it never earned. The raid's legendary can be one of them, every week | **Minecraft players:** battles, trades, and how rare a legendary is. Other players can own it from then on | Partly: every send is stored with its level. Nothing checks it | Check the moves against what the species can learn, cap the level a first visit arrives at, and limit sends a day (§4.5) |
| **P2** | **Sent back to Twitch (brobot)** | S | The same, for a Pokémon that came from brobot | **Twitch players:** battles, and the leaderboard, which sorts by level | Partly: the ledger has the level before and after | The same helper as P1 |
| **P3** | **From Minecraft into the register** | nothing | Not cheating: any Minecraft Pokémon can be registered, as many as you like. It goes around the 8 a day | Nobody today. It makes "registered" mean less wherever a seal is trusted | Yes: its source is stored | One daily limit for all sources together (§4.6) |
| **P4** | **Listed on the market** | – | **Closed.** Every source files its Pokémon with the player, never in the vault, and nothing moves one across (§1.2) | – | – | Keep it closed. If the owner wants Pokémon on the market, the server makes new ones in the vault, under their own limit |
| **P5** | **A Dojo seat** | S | Nothing yet: every seat is refused until the public key ships (§2.8). After that, a registered fake can sit, with a save's level and moves | A lost friendly bout. Level sync takes the level away; nothing is paid by the loser | Partly | None for the level. Check the moves with P1's helper |
| **P6** | **The Colosseum** | S | Win prizes with an edited team | **Nobody.** It is one player against the computer, and its prizes stay in the save | – | None |
| **P7** | **Traded to a party member** | – | **Closed.** Party trades carry items only (doc 54) | – | – | Keep it closed |

**The loop that would matter most is closed at both ends:** a Pokémon that
left PMD for Minecraft cannot come back on another account (the deposit is
refused, `minecraft-travel.service.ts:908`), and nothing registered can enter
the vault. Opening either end opens the loop.

### §1.2 The Post Vault market, parcels and the Kecleon stall

**The wall holds.** Every route that raises a vault balance takes it from a
server payment or from another vault row. A test lists every route and fails
when one could take goods from a save (`market/no-save-to-vault.spec.ts:283`).
A listing needs a Pokémon already in the vault
(`market/market.service.ts:206-212`), and each of the places that create one
files it with the player: `pmd.service.ts:3309`,
`acquisition/acquisition.service.ts:506`, `gifts/gifts.service.ts:536`,
`transfer/brobot-transfer.service.ts:178`, `minecraft-travel.service.ts:293`.

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P8** | **Buy with edited money** | – | **Closed.** Save money is not vault money | – | – | Keep it closed |
| **P9** | **Sell edited items** | – | **Closed.** A bag item has no way in | – | – | Keep it closed |
| **P10** | **Unearned vault Poké** | M | Claim board notices, rescues and the raid without playing them, up to about 11,700 vault Poké a day for each account (about 6,550 before 2026-12-28), and buy real goods with it | **Everybody who shops:** prices and stock | Partly: every payment is stored, and none says whether a run stood behind it | Match each paid claim to a run (§4.3) |
| **P11** | **Empty the Kecleon stall** | nothing | One account with enough vault Poké can buy every unit of every item: the limit counts purchases, not units (doc 24 §5 item 8), and the stock is one pool for everybody | **Everybody who shops that day** | Yes | A limit on units of one item an account can buy in a day (§4.7) |
| **P12** | **Pool many accounts into one** | A | Send plain vault Poké by parcel, 10 a day, with no fee and no price limit | Whoever then competes with that account | Yes: every parcel is in the ledger | The sale's 5% fee on plain Poké, and count it in the audit |
| **P13** | **Bigger limits from a false rank** | S | A forged rank raises your stall slots and your stall purchases a day (`market/import-stall.service.ts:238-244`) | Slightly, whoever shops | Partly | P11's limit removes most of the point |

### §1.3 Handing things over: drops, throws, trades, gifts, thank-yous

None of these reach the market. All of them reach another player's **save**.

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P14** | **Dropping or throwing an item in a dungeon** | S | Give a party member anything from an edited bag. A caught throw goes straight into their bag. After the run it is in their save | The receiver: their game loses its point, and their save looks edited (P20) | Only the save that results | The party's floor follows the trade rules (§4.8): goods a trade refuses cannot change hands on the floor either |
| **P15** | **Party trades** | S | Trade goods from an edited bag, up to 8 kinds at a time | The same. You can also lose what you put on the table, which you saw first (doc 54 §5) | No | A daily limit on what one player takes in from others |
| **P16** | **A rescue's thank-you and offered item** | S | Attach any known item, or up to 1,000 Poké, that was never owned. 10 SOS calls a day | The same, one item at a time | Yes: the server stores each gift (`pmd.service.ts:2886-2940`) and says it cannot know whether it was owned | Allow only what a trade allows |
| **P17** | **Parcels and player gifts** | – | **Closed.** Parcels carry vault goods only. Gifts come from an admin only; no player can send one | – | – | Keep it closed |

### §1.4 Party play: one player hosts, the others receive

A party has no server in it. One member's game decides what happened on the
floor and the others follow (doc 10, doc 55).

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P18** | **EXP, clears, drops and money from a false host** | M; an edited, overleveled team does it with S | Level a teammate fast, or hand them clears, first-clear rewards and unlocks | The receiver, as P14. A registered Pokémon's false level then travels (P1) | Only the save that results | The receiving game accepts only foes, levels and results that floor could have |
| **P19** | **A job finished for you** | M | End a board notice or a rescue you accepted, before you did it. Your own game then reports it to the server | **An honest account holds a paid claim for work it did not do** | **No**, and a run record would not help: the run is real | Your own game records a job only when it saw the job done |
| **P20** | **Making an honest save look edited** | S | Hand over enough goods, money or EXP that our save checks flag the receiver | **The receiver, if a reviewer cannot tell.** Flags refuse nothing, but a person reads them | **No**: nothing records where goods came from | A log of what came from other players, shown to the reviewer |
| **P21** | **Taking the floor's loot** | M | Pick up items the others were walking to | **Teammates lose floor loot** | No | The host checks the distance, as it does for drops |
| **P22** | **Recruits from a false host** | M | Show a teammate a Pokémon that is not on that floor | Nobody. It joins unregistered: the server checks the species against the floor, and a shiny shown in a dungeon is never registered | Yes | None |

### §1.5 Raids, boards, seeded runs and guilds

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P23** | **The rescue reward** | M | Complete an SOS first, without the rescue. The first completion takes the reward | **A rescuer already in the dungeon loses the reward they were earning** | Partly | Pay every rescuer who had set out (§4.4) |
| **P24** | **The raid prize in a party** | M | One party member wins the legendary, and no server says who already has one. So a cheater can win it again | **A teammate who cleared the raid goes home without it** and must run it again | No | Everyone who cleared gets their own. The server already pays one a week an account |
| **P25** | **The weekly board (seeded runs)** | M | Report a depth never reached | Everybody below it, by one place. The top ten wait for a review | Partly: pace and reports | Review now; replay only when §4.9 says so |
| **P26** | **Guilds** | A | **An edited save changes nothing here.** A guild has no bank, no shares, no rank, no points and no founding cost. Extra accounts can push a guild up the list, which sorts by size, or crowd another guild's requests | Honest guilds: being seen, and being joined | Yes | Sort by members seen lately, and count applications apart from invites |

### §1.6 Homes, café and bets

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P27** | **Homes and yard plots** | S | Show furniture never bought (`pmd.service.ts:3621-3648`), or get a plot without paying: the price is taken by the game, not the server | **Nobody.** A visitor cannot take, place or change anything. A plot refund pays save Poké only (`plots/plots.service.ts:81-88`, `:130-132`) | Partly | None, while a refund stays out of the vault |
| **P28** | **Café shares and spar bets** | M | Overstate or spoil a party kitchen's takings, or call the wrong winner of a bout | A crewmate's pay for one shift; a bettor's stake, up to 1,000 save Poké. No money moves between players: the house pays. Bets need open Dojo seats, so none run today | No | None, while the stakes stay save Poké. Never vault Poké |

### §1.7 The town, names and lists

| # | Path | Needs | What a cheater can do today | Who is hurt | Server can tell | Smallest fix |
|---|---|---|---|---|---|---|
| **P29** | **What others see of you** | S | Show a rank, a level, clears, a species or a coat you do not have | Nobody loses anything. A real rank and a real shiny mean less. The player's name cannot be forged | Partly | Badges the server counts itself (§6) |
| **P30** | **What others read from you** | M | Put unfit words in a name others read | **Whoever reads it.** Chat, guild names and player names are already covered | Yes, once reported | The chat filter on every name the server hands out |
| **P31** | **Lists, votes and seats** | A | Extra accounts can vote on comments and patch notes, hang extra lanterns, hold the Zosma café, fill a world's 50 seats, or send false reports | A nuisance. A false report does nothing until a person reads it | Partly | Count votes from accounts a week old, and set the café's account-age rule, which is already built |

### §1.8 Looked at, and closed

- **Sudowoodo Wares:** its stock is worked out from the date, for each player
  alone (`wares/wares-stock.service.ts:73-78`). Edited money empties nobody's
  shelf.
- **Casino, fishing, crafting, the Pit:** the player's own save only.
- **A Pokémon copied by restoring an old save:** the server drops a
  registered Pokémon that has left, or that belongs to somebody else
  (`pmd.service.ts:1737-1770`). An unregistered copy stays in the forger's
  own game.
- **A save file given to a friend:** the friend gets what a save editor would
  give them, and none of the registered Pokémon.
- **Player stories:** nothing is published until an admin approves it.
- **The Minecraft raid's own prize:** decided by the Minecraft server, which
  does not believe a PMD claim.

### §1.9 What an economy flood would look like, and what we would see

**There are two economies, and only one is shared.** Save Poké buys from
shops whose prices never move, so a player with millions changes nobody
else's prices. Vault Poké is the shared one.

**How fast it could come.** The most one account can claim in a day,
on average, against what the shared stall holds:

| | Vault Poké a day |
|---|---|
| Rescues, 5 at 750 | 3,750 |
| The whole daily board, from 2026-12-28 (average of 730 days; 2,366 before) | 7,519 |
| The raid, spread over a week | 286 |
| The coin flip, on average | 150 |
| **One account, everything** | **about 11,700** |
| **The Kecleon stall's whole stock** (average of 730 days from 2026-12-22; 12,210 to 603,825) | **202,145** |
| Its dearest item, on the middle day | 9,750 |

So one account that claims everything can buy the stall's dearest item every
day. About 17 of them could empty the stall every day, and one that saved for
18 days could empty it once. Before 2026-12-28 it was every second day, about
31 accounts and a month: from that day the board's jobs reach as deep as their
dungeons and pay by depth (doc 05 §2). An honest player who does all of it is
paid the same, but the whole board is now about 195 floors of walking a day,
where it was 35: what differs is the number of accounts and the time it takes.

**It would arrive in this order:**

1. The stall sells out soon after it opens at 02:00 New York time.
2. Player listings of anything useful sell at once, at the highest price
   allowed. The limit is three times the reference price, so prices cannot
   run away: goods would run short instead.
3. Honest players find the shop empty and their savings worth less. Sellers
   do well, buyers do not.
4. Vault Poké gathers in a few accounts, by parcel.
5. In Minecraft, sooner than any of that: level 100 legendaries for trade.

**What we would see today: very little.** The audit is an admin page that looks
at accounts, one at a time, when somebody opens it (doc 24 §5 item 12,
`market/market-audit.service.ts:54-62`). No figure covers the whole economy.

**What to watch, once a day** (the pattern exists: the save size check,
`save-headroom/save-headroom.service.ts`, logs, alerts and draws a graph):

| Figure | What a flood does to it |
|---|---|
| Vault Poké paid out, by source, for each active player | Rises with no more players |
| Vault Poké destroyed by the stall and the fees | Falls behind what is paid out |
| When the stall sold out, and how many accounts bought it | Earlier, and fewer |
| Share of sales at the highest price allowed | Rises |
| Share of all vault Poké held by the top ten accounts | Rises |
| Plain Poké sent by parcel, and who receives it | Many to one |
| Share of paid claims with no run behind them (§4.3) | Rises |
| Pokémon registered, by source, and the levels sent to Minecraft | Jumps |

**What we can do about it today:** close the whole market with one switch
(`market/market-guard.service.ts:63`, `:87`), or freeze one account's trading.
**What we cannot do:** stop one source of payments, or take back Poké that
was paid by mistake. The ledger knows every payment, so both are small
additions (§7, steps 1 and 4).

### §1.10 What our own unusual-activity list says

The owner asked, with the approval, to look at the unusual activity already
flagged in production, "like someone who has 1 billion poke dollars". An
admin sees it as a chip on each player and as a review queue of save scans.
**Every flag asks a person to look, and none of them does anything by
itself.** This table says what can set each one off. The counts from
production go into the private review (§7, step 1), never here and never with
a player's name.

| What is flagged | An honest cause | A bug of ours | A path that explains it |
|---|---|---|---|
| Far more money than the rank suggests, or a sudden jump (`wealth-above-rank-ceiling.ts`, `wealth-jump.ts`, and the scan's money and bank gains) | A long casino night, a big sale, a withdrawal from the vault | A reward paid twice | An edited save; goods or Poké handed over in a party (P14, P15, P18, P20) |
| A level, EXP, unlocks or a roster that grew too fast (`level-implausible.ts`, `roster-growth.ts`, the scan's gains) | A long time offline and one sync; many Pokémon arriving from the vault, Twitch or Minecraft | A merge of two devices that counts something twice | An edited save; a false or an overleveled host (P18) |
| An item stack over the limit, an item few others hold that many of, or an item the game does not have (`item-over-cap.ts`, `item-unknown.ts`, the scan) | A save from before the limits | **Our item list is older than the game**, which has happened twice; duplicate rows | An edited save; hand-overs (P14 to P16) |
| A bag carried into a dungeon that the last save does not explain (`loadout-unexplained.ts`) | A trade or a purchase just before setting out; a save that failed to sync | A save that is pushed late | An edited save; a trade seconds earlier (P15) |
| A Pokémon marked registered with no record, a raid prize with no claim, a shiny with no record (`registered-without-register-row.ts`, `raid-prize-unclaimed.ts`, `shiny-unverified.ts`) | Pokémon from before the register; a raid prize sent in after its week had ended, which the server then never registers | A seal that stays after a withdrawal or a move between accounts | An edited save; P24. None of these can leave the save |
| A record with no Pokémon in the save (`register-row-not-in-roster.ts`) | A save not synced yet, or a release on another device | – | None |
| Impossible values, or a stamp that does not verify (the scan) | Hard to find one | A save written by two builds | An edited save |
| Unlocks out of order (`unlock-ledger-flagged.ts`) | A wrong clock, or an offline queue sent late | – | An edited save |
| Market flags, or a wallet that does not match its ledger (`market-flags.ts`, `vault-wallet-delta.ts`) | Friends who trade a lot. A wallet mismatch has none | **A wallet mismatch is always ours** | P10 to P12, for the first only |
| A seeded run reported by others (`seeded-run-reported.ts`) | A good player, and a sore loser | – | P25; false reports (P31) |

The rule files are under `admin-signals/rules/`, and the scan's reasons are in
pmd-contracts `save-scan.ts`.

**The player with a billion Poké.** At the fastest rate the save check allows
anybody (330,356 Poké an hour, pmd-contracts `save-plausibility.ts`), a billion
takes about 3,000 hours without a break. The dearest thing a shop buys sells
for 1,500, one at a time, so it would take over 660,000 sales. The casino's
largest bet is 50,000, so it would take 20,000 more wins than losses. **So it is
an edited save or a bug of ours, not a good player.** The saved history tells
the two apart: one jump, or a gain that repeats in the same amount.

**Does it hurt anybody?** Not by itself. That money cannot reach the market
(P8), and no shop's price moves with it (§1.9). It can become goods from a shop
that are then handed to a party (P14, P15). It also makes honest rank and
wealth look small.

## §2 What the server checks today

**Verifies** means the server knows it from its own rows or clock.
**Bounds** means it limits how much or how fast. **Flags** means a person
sees it and nothing is refused. **Believes** means it takes the client's
word.

### §2.1 Daily board (`POST /pmd/board/complete`)

| | What | Where |
|---|---|---|
| Verifies | The board is today's or yesterday's, by the server's clock | `pmd.service.ts:1943-1948`, `game-clock.ts:46-49` |
| Verifies | The notice is on that board, and its reward is the server's own roll | `pmd.service.ts:1959-1962`, `:1973-1979` |
| Verifies | One completion per account, board and notice | `pmd.service.ts:1950-1957`, `:1982-2001` |
| Bounds | The dungeon is within the synced save's unlocks, a field the client writes | `pmd.service.ts:1967-1971`, `save-fields.ts:38-43` |
| Believes | **That a run happened.** The request has only a date and a notice id (pmd-contracts `mission.ts:221-224`) | `pmd.service.ts:1935-1939` |

A first completion mints 25% of the notice's money as vault Poké, and one
item at four stars and up (`market/post-credit.service.ts:75-94`).

### §2.2 Rescues (`POST /pmd/rescues/:id/complete`)

| | What | Where |
|---|---|---|
| Verifies | The rescuer is not the poster, and holds a live claim | `pmd.service.ts:2611-2612`, `:2711-2716` |
| Verifies | One reward per SOS, decided in one transaction | `pmd.service.ts:2725-2744` |
| Bounds | At least a minute between claim and completion | `pmd.service.ts:2717-2722`, `rescue-balance.ts:63` |
| Bounds | 5 paid credits a game day | `rescue-balance.ts:40`, `market/post-credit.service.ts:246-262` |
| Bounds | A daily and a weekly cap, per pair of players in either direction, on completions that earn points or credit | `rescue-farming.ts:19`, `:27`, `:62-67`; `pmd.service.ts:2746-2749` |
| Bounds | 3 open SOS calls a poster, 10 new ones a day | `rescue-balance.ts:47`, `:54`; `pmd.service.ts:2412-2433` |
| Believes | **That the rescuer reached the floor.** The completion carries nothing about the run | `pmd.service.ts:2698` |
| Believes | **That the SOS is real.** The poster sends the dungeon, the floor and the seed | `pmd.service.ts:2356-2367`, `:2386-2391` |

### §2.3 Market and parcels

| | What | Where |
|---|---|---|
| Verifies | Goods and Poké exist: only the seller's own vault rows can be listed. A raid or recruit Pokémon is minted to the roster, so it cannot be | `market/market.service.ts:202-214`, `pmd.service.ts:3307-3309` |
| Verifies | Two buyers cannot both get one listing | `market/market.service.ts:309-316` |
| Verifies | Import stock and price are the server's, one pool for everyone | `market/import-stall.service.ts:130-140` |
| Bounds | Prices, stall size, listings and Import buys a day | `market/market.service.ts:176-187`, `market/import-stall.service.ts:238-244` |
| Flags | Mint rate, wash trades, circular chains and wallet mismatches. The audit never freezes | `market/market-audit.service.ts:26-45`, `:107-126` |
| Sanctions | A person can freeze an account's trading | `market/market-audit.service.ts:176-198`, `market/vault.service.ts:572-576` |

### §2.4 Party play and party trades

Nothing, by design. A trade, a drop, a throw and everything a host decides are
peer to peer, and api-time has no route for them (doc 54 §5). What enters a
bag this way is seen only by the save scan (§2.7), and it cannot reach the
market.

### §2.5 Weekly raid (`POST /pmd/raid/claim`)

| | What | Where |
|---|---|---|
| Verifies | The week is the current one, by the server's clock | `pmd.service.ts:3148-3154` |
| Verifies | The boss is that week's, and the coat is the server's roll | `pmd.service.ts:3155-3166` |
| Verifies | One claim a week. Releasing the Pokémon does not give it back | `pmd.service.ts:3175-3185`, `:3304-3336` |
| Believes | **That the raid was cleared**, or entered | `pmd.service.ts:3148` |

The raid is also the one paid claim with no run row at all. The game already
asks for a run grant when a raid starts and names it as a raid
(`run-grant-entry.ts`, pmd-contracts `RUN_ENTRY_KINDS`, `acquisition.ts:56`).
api-time does not read that field yet: it looks the raid's id up in the
dungeon catalog and refuses it (`acquisition/acquisition.service.ts:178-182`).

### §2.6 Wild recruits and the run record

| | What | Where |
|---|---|---|
| Verifies | The coat and gender (server rolls) and the dex number (catalog) | `acquisition/acquisition.service.ts:399-436` |
| Verifies | When the run was opened, by the server's receipt | `acquisition/acquisition.service.ts:196-210` |
| Bounds | 3 recruits a run, 8 a day, one shiny a day | `acquisition/acquisition.service.ts:381-412` |
| Bounds | Floor N no sooner than (N − 1) × 15 seconds after the run opened, and never a floor above the last one | `acquisition/acquisition.service.ts:355-368` |
| Bounds | The species lives on that floor | `acquisition/acquisition.service.ts:370-379` |
| Flags | The bag carried in, against the last save | `acquisition/acquisition.service.ts:270-292` |
| Believes | The fight, the recruit roll and the yes | `acquisition/acquisition.service.ts:121-128` |

**This is the record the other claims lack.** Every signed-in expedition asks
for a `pmd_acquisition_run` row on its first floor, rescues included, because
a rescue is an expedition into the stranded team's dungeon. The row
holds the account, the dungeon and the server's time. It is kept for 14 days
after its 12-hour window (`acquisition/acquisition.service.ts:551-576`).
Nothing but recruits reads it.

### §2.7 Seeded runs, saves and sanctions

| | What | Where |
|---|---|---|
| Verifies | One daily attempt, the right week, and the start time | `seeded/seeded.service.ts:127-164` |
| Bounds | The pace: 15 seconds a floor from the start | `seeded/seeded.service.ts:279-283` |
| Believes | **The depth**, the turns and the outcome | `seeded/seeded.service.ts:202-232` |
| Flags | The top ten ranks read "pending review" until an admin clears them, and any row can be reported | `seeded/seeded-public-board.service.ts:94-97`, `:173-216` |
| Sanctions | An admin can remove an attempt from the public board | `seeded/seeded-review.service.ts:140-151`, `seeded/seeded-public-board.service.ts:41` |
| Not used yet | The daily's team check, written and called by nothing (doc 87 §5.3.1) | `seeded/seeded-team-check.ts:79-90` |
| Bounds | Impossible save values are pulled back into range | `save-scan/save-clamp.interceptor.ts:36-42` |
| Verifies | A registered Pokémon in a save keeps its species, coat and gender | `pmd.service.ts:1780-1793`, `registry-mirror.ts:84-93` |
| Flags | Every changed save is scanned, and a flag refuses nothing | `pmd.service.ts:1070-1078`, `save-scan/save-scan.service.ts:51-56` |
| Flags | Player reports, for a person to read | `reports/player-reports.service.ts:89-127` |
| Sanctions | A person can ban an account from online play | `online-standing/online-standing.service.ts:108-124` |

### §2.8 The Dojo

**Doc 62 is still right: every production player-versus-player seat is
refused.** `PMD_REGISTRY_PUBLIC_KEY` is `''` in the pmd-contracts this was
read from (`attestation.ts:45`). An empty key makes `verifyAttestation` answer
`no-key` (`attestation.ts:164`), and the game checks every seat with it
(`dojo-seal.ts:217-222`).

**The fix is written and waits for a merge.** pmd-shared pull request #113
fills in the public half, which the owner derived on 2026-12-19. It is open
and ready to merge, and it needs a backend deploy and then a game deploy. The
first draft of this document missed it and called this an operator step. The
server's half is ready: it signs with a key production cannot start without
(`registry-key.service.ts:59-64`), and it binds the statement to the player's
device (`pmd.service.ts:3430-3475`). This document creates and prints no key.

What a seat would vouch for: species and coat are the server's.
Level and moves are the last synced save's, so a forged level passes, and
level sync is what makes it harmless (doc 25 §5.1).

### §2.9 Moving to Minecraft and to brobot

| | What | Where |
|---|---|---|
| Verifies | The Pokémon is this account's, registered, and in its team: not on the market, not withdrawn, not already away | `minecraft-travel.service.ts:736-748`, `:942-954` |
| Verifies | Species, coat and gender are the register's. IVs on a first visit are the server's draw | `minecraft-travel.service.ts:757-763`, pmd-contracts `travel.ts:631-636` |
| Verifies | One Pokémon is in one place: no copy by canceling, by an old save, or by another account | `minecraft-travel.service.ts:843-858`, `:908`; `pmd.service.ts:1737-1770` |
| Verifies | Only a Pokémon from brobot goes back to brobot | `transfer/brobot-transfer.service.ts:315-319` |
| Bounds | The level is 1 to 100 | pmd-contracts `travel.ts:645`, `:736` |
| Believes | **The level and the moves**, from the last save | `pmd.service.ts:1811-1812`, pmd-contracts `travel.ts:319-330` |
| Flags | A level far past the save's progress, for some sources | `admin-signals/rules/level-implausible.ts:10-16` |

### §2.10 Thank-yous, homes, plots, guilds and cards

| | What | Where |
|---|---|---|
| Verifies | One thank-you an SOS, to the rescuer who won it, of a known item or 1 to 1,000 Poké | `pmd.service.ts:576-588`, `:2886-2940` |
| Believes | **That the sender owned it** | `pmd.service.ts:2858-2866` |
| Verifies | Who owns a plot, and whether they may decorate it | `plots/plots.service.ts:90-102` |
| Believes | That the plot was paid for, and the furniture owned | `plots/plots.service.ts:58`, `pmd.service.ts:3621-3648` |
| Verifies | A guild's members, roles and limits, with no word from a save | `guilds/guilds.service.ts:165`, `:475-485` |
| Verifies | The player's name, join date, registered count and badges on a card | `world/world-card.service.ts:125-138`, `badges/player-badges.service.ts:42-65` |
| Believes | The team name, rank and leader on a card | `pmd.service.ts:3502-3517` |

## §3 The gaps, ranked by harm to honest players

| # | Gap | Paths | Harm | Root cause |
|---|---|---|---|---|
| 1 | A forged level and moveset leaves PMD for a world other people play in | P1, P2 | Everyone on the Minecraft server and in Twitch battles. It cannot be called back once traded | **F** |
| 2 | A reward goes to one player, on somebody's word | P23, P24 | A named player loses a reward they were earning | **A**, **B** |
| 3 | Vault Poké is paid for runs nobody recorded, and nothing limits what it buys | P10, P11, P12 | Everybody who uses the market | **A**, **G** |
| 4 | A party's results and goods land in honest saves | P14, P15, P16, P18, P19, P20 | The receiver: a spoiled game, and a save or a claim that looks like cheating | **H** |
| 5 | An economy flood would not be seen, or undone | §1.9 | Everybody, for longer | **G** |
| 6 | A market freeze, an online ban and a board removal are three separate tools, each used by hand | all | Slower help for the players an account has already cost something | **E** |
| 7 | The weekly board ranks a depth the client reports | P25 | A place, for everyone below | **C** |
| 8 | Floor loot, names, lists and seats | P21, P26, P30, P31 | A nuisance | **H**, or many accounts |
| 9 | Dojo seats are closed | P5 | Everybody loses a feature | **D** |
| 10 | A forged save, home or card | P6, P27, P28, P29 | The forger's own game | Accepted (doc 09) |

**The root causes:**

- **A. Paid claims do not point at a run.** The server keeps a run record for
  wild recruits (§2.6), and three paid claims never read it.
- **B. The rule makes players rivals.** A rescue and a party raid pay one
  winner, so a false claim takes from somebody. The daily board pays everyone
  their own copy, so a false claim there takes nothing directly.
- **C. The server cannot see inside a run.** With a perfect run record, depth
  is still the client's word (doc 87 §3).
- **D. A finished change was never merged** (§2.8).
- **E. Standing is kept per feature, not per account.**
- **F. "Registered" is read as "earned".** The seal vouches for the species.
  The doors to the other games trust the whole Pokémon.
- **G. Nobody looks at the economy as a whole.** Limits are per claim and per
  purchase. No figure and no alert covers what all accounts do together.
- **H. A party believes its members.** That is right for a game among
  friends. It is wrong for what is written into a save or reported to the
  server in your name.

## §4 The options

### §4.1 Weighed

| Option | What it stops | What a modified client can still do | Cost to honest, offline and guest players | Build | Migrations |
|---|---|---|---|---|---|
| **1. One run record.** Board, rescue and raid claims must match a run the server recorded | Claims with no run, in the wrong dungeon, or faster than the floors could be walked. Many claims at once, because one account's runs take turns | Open runs, wait, and claim. The daily limits in §1.9 do not fall | Honest online: nothing. **Offline: the local reward stays, the Post credit does not** (§4.3). Guests: nothing | Small to medium | One |
| **2. Replay an input log** (doc 87 §5.4) | A false depth or clear, wherever a log exists | Play by script: the log would be legal | Honest: a run on an old build cannot be checked. Offline: no log, no reward. Guests: nothing | Large: "a project the size of doc 55" | One or more |
| **3. Tighter bounds and pace only** | The fastest forgeries | The same claims, a little later | **Falls on honest players first:** a strong team on an easy floor is quick | Small | None |
| **4. Review and sanctions only** | Repeat offenders, after the harm | Everything, until somebody looks, and again on a new account | Honest: a flag can be wrong, so a person must read each | Small | None |
| **5. Change the rule so a false claim takes nothing** | P23 and P24 at the root | Collect its own capped reward, as now | Only better | Small | None |
| **6. Check a Pokémon at the door out of PMD** | P1 and P2 | Send an honest-looking Pokémon of a species it really registered | Honest: a first visit to Minecraft arrives at level 50 at most. Its PMD level is kept | Small | None |
| **7. The party's own rules, in each player's game** | P14, P18, P19, P21, for everyone whose own game is unmodified | Anything among players who all run a modified game, which hurts only them | Honest: a few goods can no longer be handed over on the floor | Medium: game only | None |
| **8. Make the save itself trusted** (the server keeps every item and every level) | Nearly everything in §1 | – | Offline play and guests end, or split off into a second kind of save | Very large: a different game | Many |

### §4.2 What this recommends

**6, 5 and 4's sanctions joined into one check; then 7 and 1; with a daily look at
the economy from the first day.** 3 is used only where recorded data says
where the bound should be. 2 waits for a reason (§4.9). 8 is not recommended:
the market's wall already gives what 8 would, for the goods that are shared.

- **Do not trust saves more. Guard the places where a save touches somebody
  else.** There are few of them, and §1 names each one.
- **The honest limit.** After all of this, a patient cheater can still collect
  one honest player's daily maximum for each account. What changes is that it
  takes nothing directly from another player, it leaves a record, it shows up in
  a daily figure, and one decision by a person ends it everywhere.

### §4.3 The run record, in detail

- **The server finds the run. The client names nothing new.** For a claim in
  dungeon D, api-time adds up the account's recorded time in D since the
  claim could first have been worked on (the board's day, the rescue's claim,
  the raid week). It needs (floor − 1) × the pace. Old builds keep working,
  because they already open runs.
- **Runs take turns.** A run's time ends when the account opens its next one.
  A parked run that is resumed opens a new row, and the two add up.
- **One run backs one rescue.** Two SOS calls have two seeds, so they are two
  runs.
- **api-time learns the run's kind** (`entryKind`), so a raid gets a row.
  The game already sends it (§2.5). Raid, Pit, story and Dojo runs open no
  recruit slots, as the contract says.
- **The verdict is stored on the claim**, not as a link, because run rows are
  deleted after 14 days.
- **It watches before it refuses.** Every claim gets its verdict from the
  first day, and nothing is refused. A source is switched on only once at
  least 98% of its claims, from accounts with no open signal, match a run
  over 14 days. Below that, the misses are honest players, and the miss is
  fixed first.

**When a source is switched on**, a claim with no matching run:

| Claim | What still happens | What does not |
|---|---|---|
| Board | The notice is completed and pays its local money, points and item | The Post credit |
| Rescue | **The stranded player is sent home**, always | The Post credit |
| Raid | The week stays open, so the raid can be run again online | The registered legendary and the vault Poké |

**What that costs an honest player** who was offline for a whole run and then
turned the notice in online: a Post credit they get today. The game asks for
the run again while the run lasts (`run-grant-retry.ts`), so this needs a
connection that never came back before the run ended. The game says so in
words when it happens. The 98% rule is there to size this loss before anybody
pays it.

### §4.4 Rewards that take from nobody, and one standing check

- **Rescue pay stops being a race (P23).** A rescuer who had set out before
  the first rescue landed is paid in full when they finish: the Post credit
  and the SOS's item. The first rescuer still gets the thank-you, because the
  stranded player sends one. A rescuer who claims after the first rescue
  still earns points only, as the board already tells them. Each account's
  limits (5 a day, and the limit for a pair of players) are unchanged. This
  changes #6019's "several rescuers, one reward".
- **A party raid pays everyone who cleared it (P24).** Each player's game
  claims its own copy, and the server already allows one a week an account.
  The prize draw goes away. A veteran who helps a friend no longer risks taking
  the friend's prize.
- **One standing check in front of every server reward.** A person's decision
  (a ban, or a market freeze) is read in one place by the Post credits, the
  raid claim, the Weekly Trial's grant, travel to other games, guilds and the
  public board. **Flags still decide nothing**: a person looks first. A
  decision reversed by mistake is made good with a gift, which the admin
  tools already send.
- **A way to take back vault Poké.** An admin correction that writes a new
  ledger row and never edits an old one (doc 24 §5 item 6 already plans
  reversals that way).

### §4.5 The doors to Minecraft and Twitch

- **Moves:** a move the species, or anything it evolved from, can never learn
  stays behind. pmd-contracts already has the table and the check, written
  for admin gifts (`gift-catalog.ts:101-125`). If PMD teaches a move that
  table lacks, the ticket adds it first. With no moves left, Minecraft
  gives it the moves of its level.
- **Level, Minecraft:** a first visit arrives at level 50 at most. A Pokémon
  that was there before never comes back lower than it left. Its PMD level is
  untouched. The travel code already takes such a cap
  (pmd-contracts `travel.ts:574`, `:644`); it is set to 100.
- **Level, Twitch:** no limit. A Pokémon goes back at its PMD level, and brobot
  keeps the higher of its two levels (owner, 2026-12-22).
- **How many:** 10 sends a day to each game.
- **What this does not stop:** a cheater still sends a real species, with
  moves it could have, at level 50. The legendary from an unplayed raid stays
  possible until raids are matched to runs (§4.3).
- **Already there:** the ledger holds every send with its level, so an admin
  can list the unlikely ones. Taking one out of Minecraft is the Minecraft
  server's to do.

### §4.6 Five rules for easier registering

Whatever form it takes, more registering is safe if it keeps these:

1. **A seal says which Pokémon it is, never how strong it is.** Everything
   that leaves PMD passes §4.5 first. **So the doors come before the plan.**
2. **No way from a team into the vault, ever.** If registered Pokémon should
   be sold one day, the server makes new ones in the vault, with their own
   limit.
3. **One daily limit for all repeatable sources together:** wild recruits,
   Eggs, and first arrivals from Minecraft and Twitch. 12 a day to start,
   with wild recruits still at 8. A starter, a partner, the raid and a gift
   do not count.
4. **Each use says which sources it accepts.** The source is already stored
   and shown. A tournament could take only Pokémon caught in PMD.
5. **A save is never its own evidence.** If the owner wants a player's older
   Pokémon to count, they get a second, lesser seal: "filed by its trainer".
   It opens Dojo spars, where level sync makes them fair. It never travels to
   another game and never reaches the market. It leaves out legendaries and
   shinies.

### §4.7 The market's own limits

- **At most 3 units of one item from the Kecleon stall per account per day.**
  Each row holds 3 to 12. Today one buyer can take them all.
- **Plain Poké in a parcel pays the sale's 5% fee**, and the fee is destroyed
  like the others. A swap of goods stays free. A friend sent 1,000 Poké gets
  950.

### §4.8 The party's own rules

Each player's own game enforces these, so they protect every honest player
whatever the others run:

- **The floor follows the trade rules** (doc 54): tools, key items, Eggs,
  exclusive items and Poké cannot be handed over by dropping or throwing. The
  same list covers a rescue's thank-you. An item of that kind that is dropped
  stays on the dropper's own floor.
- **At most 50 items a day taken from other players**, all ways together. Past
  that, an item stays on the floor.
- **Your job is done when your game saw it done.**
- **The host checks the distance** before it gives somebody a floor item, as
  it already does for a drop.
- **A foe must fit its floor**, in species and level, before it pays EXP.
- **"Received from other players"**: a short list of who gave what, kept with
  the save and shown to a reviewer beside a flag. It is a hint, not proof: a
  cheater can write one too.

### §4.9 When replay becomes worth building

Not now. Start it when one of these is true:

1. Somebody wants to pay for a **place** on a board. Doc 87 §6 already rules
   that out until replay exists.
2. The weekly board's review queue is more than an admin reads for two weeks
   running (doc 87 §5.4's own test).

The Weekly Trial is the first target: its team, bag and floors are the
server's, and its input log is already uploaded and kept
(`seeded/seeded.service.ts:228-229`). Expeditions would be last. They bring
the player's own team and bag from a save the server does not control.

## §5 The floor-state proof does not fit

Doc 24 §2.3 proposed that a rescuer send its `floorStateHash` sequence, for
the server to compare with the poster's recorded run. It cannot work:

- **There is no recorded run to compare with.** An SOS carries the dungeon,
  floor, seed, team name and leader (pmd-contracts `rescue.ts:117-132`), and
  api-time stores nothing else about the run (`pmd.service.ts:2386-2391`).
- **The two would differ even when both are honest.** The hash mixes in who
  is on the floor, where they stand, their HP and the items taken
  (`floor-state.ts:2086`). A rescuer is another team on the same map.
- **It proves nothing about who computed it.** It is a 32-bit check the
  client works out from its own state, made to notice two party screens
  drifting apart. The game sends it only in a party.

**Where it does belong:** where it is, catching party desync. If replay is
ever built, the server's own engine can compare its floor state with the
log's at each floor, to find where the two part. That is a debugging aid,
and the replay is the proof.

The other half of doc 24's proposal, a "clear token" made from the run's
seed, fails for the same reason: the client holds the seed.

## §6 Making honest play more rewarding

A fair service that only refuses things is not a better one. The rule for
every reward here: **it must take nothing from anybody if a cheater gets it
too.** So: no prizes for rank, nothing that can be sold, and records that
build up over weeks.

| | What | Why it rewards honest play | State |
|---|---|---|---|
| 1 | **Every rescuer who set out gets paid** (§4.4) | Today, a rescuer can finish a hard run and be told somebody was quicker | Proposed here |
| 2 | **Everyone who clears a party raid gets the prize** (§4.4) | Today, helping a friend can cost you, or them, the legendary | Proposed here |
| 3 | **Weekly Trial seals** (doc 87 §10) | A big weekly goal, paid by depth on your own attempt | Approved, #7234 |
| 4 | **Service badges on the player card** | Helping and turning up are visible to everyone you meet, and a save cannot forge them | Proposed here |
| 5 | **The Dojo opens** (§2.8) | Sparring other players with Pokémon you really have | Waiting for pmd-shared #113 |
| 6 | **The game says what a claim paid, and why** | "No Post credit: this run was played offline" instead of a number that is quietly missing | Proposed here |

**The badges, as proposed:** `rescue-regular` for 25 rescues of 15 different
players, `board-regular` for a notice turned in on 30 different game days,
and `raid-veteran` for ten different raid weeks. They cannot be sold or
traded, and the server works them out from its own rows. They count from the
day the run record ships. A patient cheater can earn one, and nobody loses
anything when they do.

**Not proposed:** a bonus for "trusted" accounts. It would pay for a clean
flag history, and flags have innocent causes: P20 is one of them.

## §7 Recommended order

| Step | What | Closes | Who | Depends on |
|---|---|---|---|---|
| **1. See it** | The daily economy figures and an alert (§1.9). **A review of what production already flags** (§1.10; added by the owner with the approval): each kind counted, then explained by a path, an honest cause or a bug of ours. And one read-only query: how many recent claims already match a run (private record, §7) | Gap 5 | api-time; an operator supplies the read-only figures | — |
| **2. The doors out** | Moves, level and daily limit to Minecraft and Twitch (§4.5) | P1, P2 | pmd-contracts, then api-time | — |
| **3. Rewards that take from nobody** | Rescue pay, and the party raid prize (§4.4) | P23, P24 | api-time; pmd-online | — |
| **4. One standing check** | A ban or a freeze counts everywhere, and vault Poké can be taken back (§4.4) | Gap 6 | api-time | — |
| **5. The party's rules** | §4.8, and the same list for thank-yous | P14 to P16, P18 to P21 | pmd-contracts, pmd-online, api-time | — |
| **6. The run record** | Run kinds, the match, the verdict on each claim, watching only. **One migration** | P10 | pmd-contracts, then api-time | — |
| **7. The market's limits** | §4.7 | P11, P12, P13 | pmd-contracts, then api-time, then pmd-online | — |
| **8. Names and lists** | The filter on names, the guild list and requests, votes (§1.7) | P26, P30, P31 | api-time | — |
| **9. Words and badges** | §6 rows 4 and 6, and the admin's view of a claim's run | P29 | pmd-contracts, api-time, pmd-online, client-time | 6 |
| **10. Switch on, source by source** | The raid first (its legendary travels), then rescues, then the board. A switch for each, no deploy | P1's last part, P10 | An operator, on §4.3's 98% rule | 6, 9 and 14 days |
| **11. Easier registering** | The one daily limit (§4.6 rule 3) first, then whatever the owner plans, under the five rules | P3 | api-time, and the plan's own design | **2** |

**The Dojo** needs no step of this plan. Merging pmd-shared #113 and two
deploys open it, and nothing here makes that less safe: a loser pays nothing.

**Steps 2, 3 and 4 are small, need no migration, and stop the harm that
cannot be undone.** Steps 1 to 5 can be built at the same time.

**How this fits approved work, without redoing it:**

- **The Weekly Trial (#7234)** keeps its own attempt record, which is already
  a run record of the same kind. Step 4 adds one line to its grant. Its
  ticket already reports real floor times, and that is the data to set the
  pace from, for both.
- **Roster rows (#7237)** move `roster` out of the save. Travel reads a
  registered Pokémon's level from the register's copy, which #7237 keeps
  filling, so step 2 does not wait for it.
- **The rest of SR-8** (doc 87 §5.3.1) is unchanged. It decides which daily
  rows may be public, and step 4 applies to that board too.
- **Migrations go one at a time.** Step 6's waits for whichever of #7234's,
  #7237's and SR-8's is open. They touch different tables, so the order among
  them does not matter.
- **Minecraft's daily arrivals limit (step 11)** needs a new refusal the
  Minecraft server's mod must understand first. The mod is in its own
  repository, `minecraft-monday`.

**The build tickets.** The board takes at most ten tickets from one run, so
steps 1 to 5 are filed one by one, and the tenth is a planning ticket that
files steps 6 to 11 from briefs already written. Every brief, with its files,
its tests and what it waits for, is in the private
`records/pmd-online/audit/2026-12-fair-play-tickets.md`.

| Step | Key | Where | What | Waits for | Migration |
|---|---|---|---|---|---|
| 1 | `fair-signal-review` | docs and records | The review of §1.10, with the operator's figures | the figures | No |
| 1 | `fair-economy-watch` | api-time | The daily figures, the flags counted by kind, a graph and an alert | — | No |
| 2, 4 | `fair-contracts` | pmd-contracts | The travel check, and the correction's ledger kind | — | No |
| 2 | `fair-travel` | api-time | The check on both doors, and the daily limit | `fair-contracts` | No |
| 3 | `fair-rescue-pay` | api-time | Rescue pay | — | No |
| 3 | `fair-raid-prize` | pmd-online | Everyone who cleared claims their own | — | No |
| 4 | `fair-standing` | api-time | The one check, and the correction | `fair-contracts`, `fair-rescue-pay` | No |
| 5 | `fair-party-goods` | pmd-online | What can be handed over or sent as thanks, how much, and the received log | — | No |
| 5 | `fair-party-results` | pmd-online | A job your own game saw done, distance, and foes that fit the floor | `fair-party-goods`, `fair-raid-prize` | No |
| 6 to 11 | `fair-later-steps` | planning | Files the tickets below | — | No |
| 6 | `fair-run-record` | api-time | The run record and each claim's verdict, watching only, with a switch for each source, off | `fair-rescue-pay`, `fair-standing` | **Yes, one** |
| 7, 9, 11 | `fair-contracts-2` | pmd-contracts | The stall and parcel limits, why a claim paid nothing, the raid's "no run" refusal, the badge ids, the daily limit's refusal, the server's thank-you list | `fair-contracts` | No |
| 7 | `fair-market-limits` | api-time | §4.7 | `fair-contracts-2` | No |
| 8 | `fair-names` | api-time | The filter on names, the guild list and requests, votes | — | No |
| 9 | `fair-badges` | api-time | The three badges, from matched claims | `fair-run-record`, `fair-contracts-2` | No |
| 7, 9 | `fair-client` | pmd-online | What a claim paid and why, the badges, the stall's limit and the parcel fee in words | `fair-market-limits`, `fair-run-record` | No |
| 4, 9 | `fair-admin` | client-time | A claim's run, the match rates, the received log, the correction, the flags by kind, the economy graph | `fair-run-record`, `fair-economy-watch`, `fair-standing` | No |
| 10 | `fair-switch-on` | an operator | One source at a time, on §4.3's rule | `fair-run-record`, `fair-client`, `fair-admin`, 14 days | No |
| 11 | `fair-seal-limit` | api-time | One daily limit for all sources. **Last** | `fair-travel`, `fair-contracts-2`, `fair-switch-on` | No |

### §7.1 Owner decision

- **2026-12-22, on the first draft (doc 97): not yet.** "We need this to be
  more thorough" (quoted in full at the top). Answered by §1, §1.9, §4.5 to
  §4.8 and the new order.
- **2026-12-22, on this version: YES, all 11 steps in this order.** Easier
  registering stays last. The owner added: "While we work on this system, it
  would be a good idea to look at the unusual activity flagged in production
  for our players. We can figure out other issues people come up with, like
  someone who has 1 billion poke dollars." That review is part of step 1
  (§1.10). The operator supplies read-only figures, and no player is named in
  this public repository.
- The alternative that was not chosen: steps 1 to 4 only.

## §8 Behavior (decided)

These are this job's calls within the plan. The owner can overrule any.

- A first visit to Minecraft arrives at level 50 at most; 10 sends a day to each
  game (§4.5).
- At most 3 units of one stall item, 50 items a day from other players, and
  12 registered a day from the repeatable sources (§4.6 to §4.8). Each number
  is a setting, and step 1's figures may move it before it is switched on.
- The server finds the matching run. No claim names one (§4.3).
- A stranded player is always sent home, whatever the verdict on the
  rescuer's claim (§4.3).
- Every source is watched before it refuses, and switched on at a 98% match
  rate over 14 days (§4.3).
- Flags never stop a reward. Only a person's decision does (§4.4).
- Badges count from the day the run record ships, never backwards (§6).

## Open items

- #7153 The build tickets of §7, approved 2026-12-22 and filed under #7153 by
  job 11158. Each writes its id here when it starts.
- #7153 Step 1's review of what production flags waits for the operator's
  read-only figures (private record, §11). §1.10 has the causes, not the counts.
- #7153 Step 1's query: how many honest claims already match a run. It
  decides nothing alone, but a low number means step 6 fixes the miss before
  anything else.
- #7153 The plan for easier registering is not written anywhere this job
  could read. Whoever designs it starts from §4.6, and step 2 ships first.
- #7153 Not checked, because the answers are not in any code read here:
  whether anybody has used any of these paths, which switches are on in
  production, and whether Pokémon breed on the Minecraft server. Bred ones
  would be new Pokémon to PMD.
- none (pmd-shared pull request #113 is the work) The registry public key
  that opens Dojo seats (§2.8).
- none (not proposed: §4.9 says what would start it) Replaying input logs on
  the server, doc 87 §5.4's phase 4.
- none (doc 87's Open items own it) The pace rule's number, from the weekly
  attempts' recorded floor times. Step 6's run record can use the same
  figure.
