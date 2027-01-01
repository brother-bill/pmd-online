# 105. Shortcuts on long rescues

_Provenance: **approved by the owner on 2026-12-25, all five recommendations
(§12); every step of §10 is built, and the switch
(`BALANCE.rescueShortcuts.enabled`) is on since 2026-12-26.** Played that day in
real browsers, alone and by two players in one party (§10, "What was played").
Written by an automated job (fleet job 11947). The
owner's rules are in §1, and the owner's answers are in §12. The details
around them are this job's, and the words in §10 are this job's too. The code was read at pmd-online `15ecfd1a7`. The odds come
from a simulation of the rule in §4 (100,000 rescues for each row)._

## §1 The rules this design starts from

The owner set these on 2026-12-25:

- On a rescue in a long dungeon, a team of a high enough rank is **sometimes**
  offered a shortcut at the stairs. It skips 10 to 20 floors.
- Never on a rescue whose target is 20 floors deep or less.
- The team always walks **at least half** of the floors to the rescue. All the
  shortcuts of one run together skip less than half.

## §2 In one screen

- **Where:** both kinds of rescue, a player's SOS and a rescue from the
  bulletin board, with a target on B21F or deeper, in a dungeon the team has
  cleared before.
- **Who:** teams of **Diamond** rank (2,000 rescue points) and up, and since
  2026-12-31 a team of any rank in a dungeon it has cleared **10 times** (§4,
  "By clears").
- **How often:** one roll for every 20 floors above the target. Each comes up
  **25%** of the time at Diamond, and 5 points more for each rank above it, up
  to **50%** at Guildmaster. Every 5 clears after the 10th add 5 points too, up
  to the same 50%.
- **Fixed for each rescue:** the rolls come from the rescue itself. Reloading,
  leaving and coming back, or parking the run never changes them.
- **What it skips:** 10 to 20 floors, landing at least 2 floors above the
  rescue. It never passes a floor where the team still has a job or a story
  scene.
- **The price:** what lies on the skipped floors. No items, no Poké, no EXP
  and no new teammates from them. The rescue pays in full.
- **Co-op:** everybody says yes, or the party takes the ordinary stairs.
  Everybody lands together.
- **Server:** one small change, and it goes live first (§9).

## §3 Which rescues

| Run | Shortcuts? | Why |
|---|---|---|
| A player's SOS, from the board or by code | **Yes** | The case this is for: somebody is waiting |
| A rescue from the bulletin board | **Yes** | The same walk. Since the board points at deep floors (doc 05 §2), it has long ones too |
| Any other job: escort, delivery, outlaw, item | No | The rule is about rescues. Such a job may still be carried on a rescue run (§5) |
| A rescue in a dungeon the team has never cleared | No | See below |
| The Pit, a raid, a seeded run, the dojo, a story run, a dungeon the story has made shorter | No | Those runs have rules of their own |

**Only in a dungeon the team has cleared.** After a rescue the team may stay
and walk on to the boss. In a dungeon it has never cleared, a shortcut would
let it open the next dungeon with up to half of this one never seen. The game
already knows this about a run: a first clear puts the whole party under the
first-clear level cap (`hostFirstClear`). A run under that cap has no
shortcuts, so in co-op every member must have cleared the dungeon.

**How many dungeons this reaches.** 73 of the 104 are longer than 20 floors.
The first is Magma Cavern, the 19th, with 22.

**What "the target" is.** The floor where the fallen team waits
(`rescueTargetFloor`). A team that fell on the boss floor waits on the last
regular floor, so the deepest target in the game is **B98F**.

**With two rescues in one run,** the shortcuts are those of the nearest one
still to be done. When it is finished, the next one's take over. Floors
already skipped keep counting.

## §4 The system

### How often

A flat chance at every staircase does not work. At 5% a staircase, 30% of
rescues to B21F would have a shortcut and 99% of those to B98F. "Sometimes"
would be true only in the middle.

So the rescue gets a few rolls, by its depth:

1. **Rolls:** one for every full 20 floors above the target. B21F to B40F has
   1, B41F to B60F has 2, B61F to B80F has 3, and B81F to B98F has 4.
2. **Chance:** each roll comes up with the chance of the team's rank.
3. **Place:** the way down is split into as many equal stretches as there are
   rolls. A roll that comes up puts a shortcut at the stairs of one floor in
   its own stretch.

| Rank | Rescue points | Each roll | Any shortcut to B30F | To B50F | To B98F |
|---|---|---|---|---|---|
| Normal to Gold, under 10 clears | 0 to 1,999 | none | none | none | none |
| **Diamond** | 2,000 | 25% | 25% | 44% | 68% |
| Super | 4,000 | 30% | 30% | 51% | 76% |
| Ultra | 7,500 | 35% | 35% | 58% | 82% |
| Hyper | 12,000 | 40% | 40% | 64% | 87% |
| Master | 20,000 | 45% | 45% | 70% | 91% |
| Guildmaster | 35,000 | 50% | 50% | 75% | 94% |
| Floors skipped on average, all taken, Diamond to Guildmaster | | | 3 to 6 | 6 to 12 | 13 to 24 |

**Why Diamond.** It is the fifth of ten ranks. A team there has done many
rescues, and the five ranks above it still have something to climb for. Super
and Hyper hand over only Poké today, so better odds are a reward they lack.

### By clears

The owner's second measure (2026-12-31, from a player's suggestion): how often
the team has cleared this very dungeon.

- **10 clears** open its shortcuts below Diamond, at Diamond's 25% a roll.
- **Every 5 more** add 5 points a roll, at every rank, up to 50% in all.

| Clears of the dungeon | Normal to Gold | Diamond | Super | Ultra | Hyper | Master | Guildmaster |
|---|---|---|---|---|---|---|---|
| 1 to 9 | none | 25% | 30% | 35% | 40% | 45% | 50% |
| 10 to 14 | 25% | 25% | 30% | 35% | 40% | 45% | 50% |
| 15 to 19 | 30% | 30% | 35% | 40% | 45% | 50% | 50% |
| 20 to 24 | 35% | 35% | 40% | 45% | 50% | 50% | 50% |
| 25 to 29 | 40% | 40% | 45% | 50% | 50% | 50% | 50% |
| 30 to 34 | 45% | 45% | 50% | 50% | 50% | 50% | 50% |
| 35 and more | 50% | 50% | 50% | 50% | 50% | 50% | 50% |

**How it is built.** One rank is 5 points, and so are 5 clears, so the clears
raise the rank tier the rule is asked about (`shortcutRankTier`, its numbers in
`BALANCE.rescueShortcuts`). The rule itself does not change:

- A rescue under way keeps every shortcut it had, at the same stairs and as
  long. More clears can only add some, as a higher rank does.
- A party is told one tier, that of the player who set out with their clears
  counted. A member on an older version works out the same shortcuts from it.
- The server allows for the most floors a rescue to that depth can skip at any
  rank (§9), so it needs no change and nothing has to go live first.

**What counts.** Every clear that marks the dungeon as cleared, also one made
in somebody else's party, once for each run. A raid, the Pit and a story run
are not clears of a dungeon. The count is in the save
(`PmdTownRecords.dungeonClears`) and goes with it to another device.

**Older clears are not known.** The save only said that a dungeon was cleared,
never how often. The count starts with the update that brings it, and a dungeon
cleared before that starts at 1.

### How far

"Skips 10 floors" means 10 floors the team never sets foot on. A shortcut of
10 at the stairs of B14F lands on B25F, where the stairs land on B15F.

The length is rolled from 10 up to the largest number that keeps all of these:

- 20 floors for one shortcut;
- less than half of the way for the whole run: at most the target divided by 2,
  rounded up, minus 1;
- landing at least **2 floors above** the rescue, so there is always a floor to
  get ready on;
- landing above any floor that may not be passed (§5).

When fewer than 10 are left, there is no shortcut there. At least 5 floors are
walked between two shortcuts.

| Target | Most skipped in one run | Walked at least | Most shortcuts | Stairs that can have one |
|---|---|---|---|---|
| B20F or less | 0 | all | 0 | none |
| B21F | 10 | 11 | 1 | B2F to B8F |
| B30F | 14 | 16 | 1 | B2F to B17F |
| B40F | 19 | 21 | 1 | B2F to B27F |
| B50F | 24 | 26 | 2 | B2F to B37F |
| B60F | 29 | 31 | 2 | B2F to B47F |
| B80F | 39 | 41 | 3 | B2F to B67F |
| B98F | 48 | 50 | 4 | B2F to B85F |

The simulation also ran 297,000 rescues to every target from B1F to B99F, with
random refusals and floors that may not be passed. None broke a rule of §1.

A long shortcut can jump over the place of the next one, which is then never
seen. That is why four in one run is rare: about 1 rescue in 1,000 to B98F,
even at Guildmaster.

### No second roll

- **The rolls are seeded by the rescue's own id**, never by the run or the
  clock. A board job makes a new dungeon each time the team goes in, so rolls
  seeded by the run could be tried again and again at the entrance.
- So a reload, Save & leave, another device, or a second try after a collapse
  all meet the same shortcuts at the same stairs.
- **Everybody on the same rescue meets the same ones**, if their rank allows
  it. Two teams answering one SOS from the board have an equal way down. An SOS
  taken by its code rolls by the code.
- **A higher rank keeps the lower rank's shortcuts and adds more:** the same
  roll is held against a larger chance.
- **Saying no costs nothing.** The offer stands at those stairs until the team
  leaves the floor.
- The rolls use a stream of their own. No fight, floor or item changes.

## §5 Where it may land

| Floor | Rule |
|---|---|
| The rescue's floor | Lands at least 2 above it |
| The boss | Always below the target, so never reached |
| A floor with a story scene due for this team | Lands above it. In co-op, the scenes due for the player who set out |
| A floor with another accepted job, anybody's in the party | Lands above it, so no job is lost by accident |
| A rest floor | Only the Pit has them, and the Pit has no shortcuts |
| A treasure room, bazaar or sealed chamber | Can be skipped. It is part of the price |

The offer comes at the floor's own stairs only. It does not come at a hidden or
sealed staircase, at a pitfall, or while a job on this floor is still open. The
question about an unfinished job comes first, as today.

The floor it lands on is the very floor the team would have reached on foot.
Each floor is built from the run's seed and its own number, not from the floors
before it.

## §6 What the team gives up

One floor of a dungeon past the 30th holds, on average:

- 4 or 5 items and 1 Poké pile (5.5 things on the ground, 22% of them Poké);
- 3 or 4 wild Pokémon on arrival, with their EXP, move rank points and the
  chance that one joins.

Skipped floors also walk no steps for an Egg.

**Is that enough to make it a choice?** Yes, for most teams. Take a 5-star
board rescue to B50F in Dusk Forest, counting only Poké:

| | Walks all 50 | Skips 15 | Skips 24, the most |
|---|---|---|---|
| Poké from the floors | 34,200 | 24,000 | 17,800 |
| The rescue's pay | 10,320 | 10,320 | 10,320 |
| Total | 44,500 | 34,300 | 28,100 |
| For each floor walked | 890 | 980 | 1,080 |

A team that wants loot, EXP or a teammate walks. A team short on food, Reviver
Seeds or time takes the tunnel. For each floor walked, the tunnel pays 10% to
21% more, and in total 23% to 37% less.

**The landing is not a trap.** Wild Pokémon rise only 4 levels from the first
floor of a dungeon to the last, so a team that can walk on can also land.

**The rescue pays in full:** points, Poké, item, thank-you and Post credit.

- Whoever waits is saved sooner, and should not be worth less for it.
- Points for each floor walked stay about where they are. The best case is 46,
  for a 5-star job on B21F with 10 floors skipped. A 5-star job on B5F pays 44
  with nothing skipped (doc 05 §2).
- A cut would need the server to know which floors were walked.

**Not proposed:**

- **A Poké toll.** Rich teams would not feel it, and it punishes the helper.
- **Harder landing floors.** The party's floors are built from the seed alone,
  and a special floor would be another floor to keep in step.

## §7 Co-op

- **Whose rank and clears count:** the player who set out. The tier goes out
  with the run's start, so every member works out the same shortcuts, and a
  member who comes later is told too.
- **When it is offered:** only while every member in the dungeon stands on this
  floor. Nobody is left 20 floors behind.
- **Who decides:** everybody.
  1. The player on the stairs picks the shortcut.
  2. Each other member is asked, with 20 seconds to answer. No answer is a no.
     A member who is down is not asked, and one who goes down with the
     question open is no longer asked.
  3. **All yes:** the party leaves at once and lands together.
  4. **Any no:** the ordinary stairs vote opens, with its 10 seconds, and the
     party goes down one floor. The log does not say who said no. If the
     player on the stairs has left the party by then, the vote opens anyway.
- **Once a floor:** after a no, the party is not asked again on that floor.
- **Landing together:** the party leaves on one word from the floor's host, the
  way it leaves a Pit floor (doc 97 §5.3). A member who is down wakes on the
  new floor with 1 HP, as with any stairs.
- **The messages:** the run's start carries `shortcuts` (the rank tier, the
  floors skipped, the last landing), the question is a vote with `unanimous`
  set, and the word to leave carries `landing`. A member who leaves the party
  before answering is no longer asked. The vote's id names the run, the floor
  and the landing floor, so the asking player's own yes is what tells the
  others.
- **One rule, checked by everybody:** each member works the landing floor out
  for itself before it is asked. One who gets another floor says no without a
  question, so the party takes the stairs, and it is reported. One who may have
  no shortcut on this run (a late joiner who never cleared the dungeon) says no
  too, and that is not an error.
- **If the word to leave never comes:** everybody holds the same yes, so after
  8 seconds each goes by itself, to the same floor.
- **A party that used Save & leave:** whoever set out again is the one whose rank
  and story count. A member who comes back on a new page goes with them, as the
  same run. A member still on the page they left on is never pulled back into it
  (`leftThisSession`) and has to resume from their own board. Their game then
  asks the party first (`ParkedRunParty`): a teammate already in the run is
  followed as after a reload, on the floor they are on by now, under the same
  run id, jobs, rank and floor contents. Two who press Resume at the same moment
  settle it by the lower run id. Every vote named by the run (a shortcut, a boss
  scene's question) needs that one id. The stairs vote goes by the floor and a
  player story's by the story, so those two never did.
- **A run set out on alone that somebody joins:** the rank and the story are
  those of the player who set out, and the joiner is told them, the floors
  skipped and the run's open jobs.
- **Older versions:** a member on an older version would go down one floor while
  the others jump. While such a member is in the party, nothing is offered
  (presence `scv`, `PartySessionService.supportsShortcuts`). This build sends
  1. With the switch off it still does, and answers no at once.

**Why not let the first player decide,** as with a hidden staircase? A treasure
room costs the others nothing. A shortcut takes up to 20 floors of loot and EXP
from each of them.

## §8 What it changes elsewhere

| Thing | What happens |
|---|---|
| **The rescue** | Counts and pays as if walked. An SOS found with its item already taken says so at the stairs, as today |
| **Several rescuers** | Nobody loses to a faster team. Everyone who set out before the first rescue landed is paid in full (doc 100 §4.4) |
| **The day's jobs** | A job on the way is never passed (§5). The day's limits do not change |
| **Receipts** (doc 28) | A Pokémon that joins after the landing gets its receipt as usual. A receipt names the floor it joined on and checks that the species lives there. It never lists the floors before it |
| **Walking on to the boss** | Allowed. It is a repeat clear and pays as one. The crafting haul counts floors walked, not the floor's number |
| **Records** | The clear is recorded as today. Seeded runs, which have boards, have no shortcuts. The results screen gets one line with the floors skipped |
| **Save & leave, or a reload** | The run comes back on its floor, remembers how many floors it skipped, and still may skip less than half in all |
| **A collapse after a shortcut** | The SOS names the floor the team fell on. Its rescuers walk that dungeon from B1F, with shortcuts of their own |
| **Unpaid Kecleon goods** | The shortcut leaves the floor, so it is a theft, as with the stairs |
| **A guest's story credit** (doc 68 §3.8) | Skipped floors are left out of the floors it is a share of, so a shortcut neither earns nor costs credit |
| **Zosma café meal** | Its floors count floors walked, so a shortcut does not eat them up |
| **Dough Seed** | Works on the floor the team lands on |

## §9 Does the server have to change?

**Yes, a little, and first.** The server reads how deep a run went when it looks
at a claim or a receipt, and its rules were written for a team that walks every
floor. An honest team with a shortcut must not look wrong to them.

- The rule of §4 goes into `pmd-contracts` as one pure function, so the game
  and the server share it.
- The server works out from the rescue's id and target the most floors its
  shortcuts could skip, and allows for that many. **The game sends nothing
  new**, so there is nothing to forge, and a rescue with no shortcut is checked
  exactly as today.
- No migration and no new route.

What the server checks is in the maintainers' notes, not here.

## §10 The words, and the steps

### Words

`{{floor}}` is the landing floor. The game has all of these in English, Spanish
and Japanese; the wiki is English only.

| Where | English |
|---|---|
| Title at the stairs | A shortcut! |
| Question | A tunnel opens beside the stairs. It comes out on B{{floor}}F and skips {{count}} floors. You will miss everything on them. |
| Under it | The team you are looking for is on B{{target}}F. |
| Answers | Shortcut to B{{floor}}F / Take the stairs / Stay here |
| Question to the party, title | Take the shortcut? |
| Question to the party | {{name}} found a tunnel to B{{floor}}F. It skips {{count}} floors, and you will miss everything on them. You go only if everybody says yes. |
| Under it | {{seconds}} seconds to answer. No answer means no. |
| Answers | Yes / No, take the stairs |
| Log, for the player who asked | You asked your team about the shortcut. ({{seconds}}s) |
| Log, after a no | Not everybody wants the shortcut. Your team takes the stairs. |
| Log, on landing | You come out on B{{floor}}F. You skipped {{count}} floors. |
| Results screen | Floors skipped by shortcut: {{count}} |
| Rank-up to Diamond, the first time only | You can now find shortcuts on rescues deeper than B20F, in any dungeon you have cleared. |
| Rank-up above Diamond, the first time only | You will find shortcuts on long rescues more often. |
| Wiki | On a rescue deeper than B20F, in a dungeon you have cleared, a team sometimes finds a shortcut at the stairs. It skips 10 to 20 floors. You always walk at least half of the way. |
| Wiki | You find shortcuts from Diamond rank up, or at any rank in a dungeon you have cleared 10 times. There is one chance for every 20 floors above the rescue, and each is 25% to start with. Every rank above Diamond adds 5 points, and so do every 5 clears of that dungeon after the first 10, up to 50%. |
| Wiki | In a party, everybody must have cleared the dungeon, and the rank and clears of the player who set out count. A dungeon you cleared before the game began to count starts at 1 clear. |

**"Stay here" has the focus** when the question opens, as Cancel does at the
stairs today, so a press already on its way does nothing. All three answers
work by keyboard, controller, mouse and touch. The question to a player alone
has no time limit.

### Steps

Seven steps, in this order, behind one switch, on since the last of them.

| Key | What | Size | Needs |
|---|---|---|---|
| `shortcut-rule` | `pmd-contracts`: the rule of §4 as pure functions (the rescue's shortcuts, the length, the most a rescue can skip), its numbers in one table, and fixed test vectors | S | none |
| `shortcut-server` | api-time: its rules allow for that number (§9). Live before the switch | S | `shortcut-rule` |
| `shortcut-run` | The run knows the floors it skipped and where it last landed. One new field on a parked run, with its schema bump and fixture. The floors that may not be passed (§5). The haul and the café meal (§8) | M | `shortcut-rule` |
| `shortcut-stairs` | Alone: the question with three answers, and leaving for any floor. `advanceFloor` counts one floor up in three places today: the floor it builds, the store, and the tileset it compares with | M | `shortcut-run` |
| `shortcut-party` | Co-op (§7): the rank and the skipped floors on the run's start, the question to the party, the landing floor on the host's word, a check that each member's own rule agrees, and older versions | L | `shortcut-stairs` |
| `shortcut-words` | The results line, the rank-up lines, the wiki, Spanish and Japanese | S | `shortcut-party` |
| `shortcut-on` | A playtest alone and in co-op, then the switch | S | all of them |

S is one small pull request with its tests, M is one of ordinary size, and L is
the one to split in two if it grows.

**Tests that matter most:** for every target from B1F to B99F, less than half
is skipped and nothing lands on a floor of §5. A reload meets the same offer.
A party of three lands on one floor after a yes, after a no and after silence.
`combat-replay.golden.spec.ts` stays as it is.

### What was played

On 2026-12-26, in Chromium, against the built game:

- **Two players in one party** (`e2e/tests/rescue-shortcut-party.spec.ts`, kept): a
  no, no answer, a yes, a member who is down, a reload on the landing floor,
  Save & leave and back (each from their own board, and one on a new page), and
  the rescue turned in and paid. After each, both
  stood on the same floor with the same map and the same floors skipped.
- **Alone, at Diamond, to B30F** (a throwaway probe): all three answers, the same
  offer from the door and after a reload on its floor, the landing, Save & leave
  and back, the rescue, the boss, and the results' line.
- **Found and fixed:** a member who reloaded just as a teammate was setting out
  again could be told of the run before its jobs were agreed. They went in
  without the party's rescue, so their own rule said no for everybody
  (`PartyRejoinService.answerWhereabouts`).
- **Not played by a person yet:** a controller and touch on the two questions,
  three or more players, two real networks, and an SOS between two accounts.

## §11 Three examples

These are what the rule gives for three made-up rescue ids. "Missed" is an
average.

### 30 floors, Diamond, alone

An SOS from **B30F** of Electric Maze (30 floors). One roll at 25%. At most 14
floors can be skipped.

| | |
|---|---|
| Walks | B1F to B14F |
| Shortcut at the stairs of **B14F** | Skips 11 floors and lands on **B26F** |
| Walks | B26F to B30F |
| In all | **19 walked, 11 skipped** |
| Missed | About 47 items, 4,600 Poké and 38 wild Pokémon, about a quarter of a level each |
| Paid | 134 rescue points and the item, as if walked |

### 50 floors, Ultra, two players

An SOS from **B50F** of Howling Forest Depths (50 floors). Two rolls at 35%,
and both come up. At most 24 floors can be skipped.

| | They say yes at B16F | One says no at B16F |
|---|---|---|
| Shortcut at **B16F** | Skips 15, lands on **B32F** | They take the stairs to B17F |
| Shortcut at **B29F** | Jumped over, never seen | Both say yes. Skips 13, lands on **B43F** |
| In all | **35 walked, 15 skipped** | **37 walked, 13 skipped** |
| Missed, for each player | About 64 items, 9,300 Poké and half a level | A little less |
| Paid, to each | 206 rescue points and the item | The same |

### 99 floors, Guildmaster, alone

A team fell to the boss of Silent Chasm, on **B99F**. It waits on **B98F**, the
last regular floor, so the way is 98 floors. Four rolls at 50%, and three come
up. At most 48 floors can be skipped.

| | Skips | Lands on | Skipped so far |
|---|---|---|---|
| Shortcut at **B16F** | 12 | **B29F** | 12 |
| Shortcut at **B47F** | 14 | **B62F** | 26 |
| Shortcut at **B78F** | 10 | **B89F** | 36 |
| In all | | | **62 walked, 36 skipped** |

Missed: about 154 items, 30,000 Poké and 126 wild Pokémon. Paid: 379 rescue
points and the item.

**The luckiest case** to B98F skips all 48 and walks 50. At Guildmaster, about
1 rescue in 80 can reach it.

## §12 What the owner decided

Yes to every recommendation (2026-12-25).

| # | Question | Decided | Not taken |
|---|---|---|---|
| Q1 | Which rescues have shortcuts? | **Both kinds**, a player's SOS and the bulletin board's, in dungeons the team has already cleared | Only a player's SOS. Or also dungeons not cleared yet, which lets a team reach a new boss with half the floors unseen |
| Q2 | From which rank? | **Diamond** (2,000 points), with better odds at each rank above | Gold (800), or Ultra (7,500) to keep it rare |
| Q3 | How often? | **25% for every 20 floors at Diamond, up to 50% at Guildmaster.** To B50F that is 44% to 75% of rescues | Half of that: 23% to 44% to B50F |
| Q4 | Is missing the floors the whole price? | **Yes.** The rescue pays in full | Pay less for each floor skipped. That needs more server work |
| Q5 | Who decides in co-op? | **Everybody has to say yes**, and no answer is a no | More than half decide, or the first player on the stairs |

## Open items

- #8010 done: `shortcut-rule`, the rule of §4 in `pmd-contracts`.
- #8018: `shortcut-server`, live before the switch (§9).
- none (`shortcut-run` is built with this line): the skipped floors on the run
  and its parked row, §3's runs and §5's floors in `lib/rescue-shortcut/`, the
  haul and the café meal.
- #8013 done: `shortcut-stairs`, the shortcut for a player alone.
- #8014 done: the party messages of `shortcut-party` (§7).
- #8015 done: the rest of `shortcut-party`: the question and the landing
  (`shortcut-party.ts`), and the rank and the floors skipped on the run's start.
- #8016 done: `shortcut-words`, the results line, the rank-up lines, the wiki,
  Spanish and Japanese.
- #8017 done: `shortcut-on`, the playtest (§10) and the switch.
- none (built with this line): the odds by clears (§4) and the count of clears
  on the save.
- none (proposed, no ticket yet): show the player how often they have cleared a
  dungeon. Nothing but the wiki says that clears count.
