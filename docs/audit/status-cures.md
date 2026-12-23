# Status cures: a reason to keep the single-cure berries

Report only. Nothing in the game changed. Written 2026-12-23 at `5843515f3` (the tip of `origin/main` that day).

A player told the owner on Discord (2026-12-23) that the berries which cure one condition are only worth keeping for missions, because the Heal Seed does everything.

**The player is right.** A Heal Seed costs 100 Poké against 60 for a berry, turns up almost as often as any one berry, cures every condition, and fills one bag slot where the five berries fill five. In Explorers of Sky it costs 250 against 30 to 90.

## 1. Recommended set

Build A to E together.

|       | What changes                                                        | Old                                       | New                                                                                                                      |
| ----- | ------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **A** | Heal Seed price (buy / sell)                                        | 100 / 30                                  | **200 / 60**                                                                                                             |
| **A** | Heal Seed weight on floors, in Kecleon's shop and in dungeon stalls | 5                                         | **3** (the Lum Berry's)                                                                                                  |
| **B** | Pecha, Cheri, Chesto, Rawst and Aspear Berry                        | cures its condition                       | cures it, **and the eater can't get that condition again on this floor**                                                 |
| **C** | Lum Berry                                                           | cures everything, the same as a Heal Seed | cures everything, **and the eater can't be put to sleep, poisoned, burned, paralyzed, frozen or confused on this floor** |
| **D** | The five single-cure berries at Spinda's Juice Bar                  | not accepted                              | **+1 IQ each**                                                                                                           |
| **E** | A berry's Info text                                                 | what it cures                             | the same, **plus where else it is used** (section 5)                                                                     |

Prices and weights of the six berries stay as they are: 60 / 15 and weight 6 for the five, 250 / 70 and weight 3 for the Lum Berry.

Why this set:

-   **B is the real fix.** It gives the berries a job the Heal Seed can't do: eat one before the fight. It also repairs two that barely work today. A sleeping or frozen leader loses its turn before it can open the bag, so it can never eat a Chesto Berry for sleep or an Aspear Berry for itself.
-   **B follows Sky.** Sky's Chesto Berry doesn't cure sleep. It keeps the eater awake.
-   **C ends the duplicate.** The Lum Berry costs 2.5 times a Heal Seed for the same cure. The new effect is what the Colosseum's Lum Berry already does.
-   **A alone would not be enough.** One slot of Heal Seeds would still beat five slots of berries. It makes the seed the thing you save, not the thing you always use.
-   **D uses the spares.** It is the player's own idea, and Sky's Juice Bar takes berries too.

What A does to the supply of Heal Seeds:

|                                                | Old                   | New (estimate)        |
| ---------------------------------------------- | --------------------- | --------------------- |
| Found per run, beginner / middle / late / deep | 0.4 / 1.5 / 2.6 / 5.0 | 0.3 / 0.9 / 1.6 / 3.0 |
| On Kecleon's counter on a given day            | 14% to 17%            | 9% to 11%             |

## 2. How often cures turn up, and how often they are needed

### The ticket's numbers

All correct on `origin/main` (`item-registry.ts:1506-1511` and `:1525`). Two details to add: the Pecha Berry also cures bad poison, and the Chesto Berry also cures yawning.

| Item                                | Cures               | Buy / sell | Shop weight | On floors |
| ----------------------------------- | ------------------- | ---------- | ----------- | --------- |
| Heal Seed                           | every bad condition | 100 / 30   | 5           | yes       |
| Lum Berry                           | every bad condition | 250 / 70   | 3           | yes       |
| Pecha, Cheri, Chesto, Rawst, Aspear | one each            | 60 / 15    | 6           | yes       |

### Found in one run

Averages over every dungeon in the band, for a player who picks up every item on every regular floor.

| Band (dungeon level) | Dungeons | Floors | Five berries together | Each berry | Lum Berry | Heal Seed |
| -------------------- | -------- | ------ | --------------------- | ---------- | --------- | --------- |
| Beginner (up to 14)  | 13       | 7      | 3.3                   | 0.5 to 0.8 | 0.3       | 0.4       |
| Middle (15 to 40)    | 27       | 18     | 8.9                   | 1.6 to 2.0 | 0.8       | 1.5       |
| Late (41 to 69)      | 30       | 29     | 18.2                  | 3.3 to 4.0 | 1.6       | 2.6       |
| Deep (70 and up)     | 34       | 57     | 34.7                  | 6.0 to 7.7 | 3.0       | 5.0       |

About 1.5% of floor item tiles are a Heal Seed and about 10% are one of the five berries, in every band. Forest and grass dungeons have more berries, caves have more Heal Seeds, and hot dungeons have more Rawst and Cheri Berries.

### Other sources

| Source                                                                            | Heal Seed             | Each berry            | Lum Berry             |
| --------------------------------------------------------------------------------- | --------------------- | --------------------- | --------------------- |
| Buried in walls, per run if every one is dug up (beginner / middle / late / deep) | 0.5 / 1.3 / 2.2 / 4.2 | never                 | never                 |
| Listed at dungeon stalls, per run (same bands)                                    | 0.1 / 0.4 / 0.6 / 1.1 | 0.1 / 0.5 / 0.8 / 1.3 | 0.1 / 0.2 / 0.4 / 0.7 |
| Kecleon's counter in town, on a given day (lowest to highest rank)                | 14% to 17%            | 17% to 21%            | 9% to 11%             |
| Pelipper's Import stall, on a given day                                           | 0.9%                  | 0.9%                  | 0.9%                  |
| Deposit boxes                                                                     | never                 | never                 | never                 |

A box never holds a cure, because boxes leave out anything found on floors. The three loose items beside the box in a sealed chamber come from the ordinary floor pool. Pecha, Cheri and Chesto Berries are also fished up now and then.

### Needed in one run

Conditions that foes put on the leader, on regular floors, meeting four foes a floor:

| Band     | Poison (Pecha) | Paralysis (Cheri) | Yawn (Chesto) | Burn (Rawst) | **Berry could help** | Asleep | Frozen | Confused |
| -------- | -------------- | ----------------- | ------------- | ------------ | -------------------- | ------ | ------ | -------- |
| Beginner | 0.6            | 0.2               | 0.3           | 0.0          | **1.2**              | 0.3    | 0.1    | 0.5      |
| Middle   | 1.0            | 0.8               | 0.1           | 0.5          | **2.4**              | 0.9    | 0.1    | 1.6      |
| Late     | 2.4            | 2.2               | 0.3           | 0.5          | **5.4**              | 0.4    | 0.1    | 2.3      |
| Deep     | 6.6            | 4.1               | 0.5           | 0.9          | **12.1**             | 4.9    | 3.2    | 4.4      |

What this shows:

-   **Berries are not scarce.** A careful player finds about three times as many as the leader could use, though not always the right kind.
-   **Many conditions aren't worth a turn.** Paralysis ends in 4 to 7 turns, confusion in 7 to 12. Poison costs 2 HP every 20 turns and stops natural healing. All of them end at the stairs.
-   **Sleep and freeze can't be cured by the one who has them.** A Chesto or Aspear Berry only helps when fed or thrown to a teammate. Teammates catch conditions a sixth to a half as often as the leader.
-   **Only the Heal Seed and the Lum Berry cure confusion**, so the seed keeps a job of its own under the recommended set.
-   **Traps add little.** Poison and Slumber Traps together average under 0.2 a floor up to dungeon level 14 and about 0.35 deeper, and only if stepped on.

### How this was measured

-   **Finds:** two seeded runs of all 104 dungeons through the real floor generator (6,822 floors) for the number of items, times the game's own odds for each item (`floorItemTileOdds`).
-   **Needs:** the repository's run simulator (`opening-run-sim.ts`) with the real combat, wild movesets and status code, over 6,299 regular floors. Four teams took turns, three levels above the dungeon and healed on each floor.
-   **How far to trust the needs:** as a rough size, not a promise. The simulator fights in open rooms and has no traps. Meeting twice the foes roughly doubles the numbers. A smaller sample with teams at the dungeon's own level gave up to twice as many in the first two bands and slightly fewer in the last two.

## 3. Explorers of Sky

| Item         | Sky's price | Ours | Sky's effect                          | Ours                      |
| ------------ | ----------- | ---- | ------------------------------------- | ------------------------- |
| Heal Seed    | **250**     | 100  | cures many conditions                 | cures every bad condition |
| Rawst Berry  | 90          | 60   | cures burn                            | the same                  |
| Cheri Berry  | 80          | 60   | cures paralysis                       | the same                  |
| Pecha Berry  | 60          | 60   | cures poison and bad poison           | the same                  |
| Chesto Berry | 30          | 60   | **keeps the eater awake** (Sleepless) | cures sleep and yawning   |
| Aspear Berry | not in Sky  | 60   |                                       | cures freeze              |
| Lum Berry    | not in Sky  | 250  |                                       | cures every bad condition |

-   **Belly:** the same. Each fills it by 5, in Sky and here, and so does the Heal Seed. Belly gives the berries no edge.
-   **Other effects:** none on the Pecha, Cheri or Rawst Berry.
-   **Price gap:** Sky's Heal Seed costs about 3 to 8 times a berry. Ours costs 1.7 times.
-   **On floors:** in the odds taken from the owner's own copy of Sky, a Heal Seed is at least 2% of item tiles on 40 of 1,696 floors. At least one of the four berries is on 497. Lower odds aren't in that list.
-   **Juice Bar:** Sky's takes berries. One French guide gives these four a small max HP gain. A Spanish wiki says the Oran Berry does nothing. No source found gives IQ for them, so +1 IQ would be our own rule.

Sources: Mystery Dungeon Wiki ([berries](https://mobile.mysterydungeonwiki.com/wiki/Explorers_of_Sky:List_of_Berries), [Heal Seed](https://mobile.mysterydungeonwiki.com/wiki/Explorers_of_Sky:Heal_Seed), [Chesto Berry](https://mobile.mysterydungeonwiki.com/wiki/Explorers_of_Sky:Chesto_Berry)), [PokéBip](https://www.pokebip.com/page/jeux-video/pokemon-donjon-mystere-explorateurs-du-ciel/cafe-spinda) and [WikiDex](https://www.wikidex.net/wiki/Cafeter%C3%ADa_Spinda) for the Juice Bar, all read 2026-12-23. Floor odds: `scripts/data/eos-floor-item-odds-ticket-6021.txt`. Bulbapedia's Juice Bar page could not be opened.

## 4. Every option

| Option                             | Old               | New                                  | Verdict                                                                                |
| ---------------------------------- | ----------------- | ------------------------------------ | -------------------------------------------------------------------------------------- |
| Heal Seed dearer                   | 100 / 30          | 200 / 60                             | **Yes (A).** Still under Sky's 250 and our Lum Berry                                   |
| Heal Seed at Sky's price           | 100 / 30          | 250 / 75                             | No. It would cost as much as the better Lum Berry                                      |
| Heal Seed rarer                    | weight 5          | weight 3                             | **Yes (A)**                                                                            |
| Heal Seed off floors               | on floors         | shops and walls only                 | No. It is the only common cure for confusion                                           |
| Berries guard for the floor        | cure only         | cure and guard                       | **Yes (B)**                                                                            |
| Berries also heal                  | cure only         | cure and 25 HP                       | No. A weak Oran Berry, and no help for Chesto or Aspear                                |
| Berries fill more belly            | 5                 | 15                                   | No. Food is already plentiful (`food-supply.md`)                                       |
| Lum Berry guards too               | same as Heal Seed | cure and guard against six           | **Yes (C)**                                                                            |
| Lum Berry cheaper                  | 250 / 70          | 100 / 30                             | No. The two would still be the same item                                               |
| Juice Bar takes berries            | no                | +1 IQ each                           | **Yes (D)**                                                                            |
| Kitchen takes berries from the bag | free crates       | a bonus for stocking it              | No. A shared shift would owe refunds when somebody drops out (`45-restaurant.md` §7.1) |
| More home decorations              | 2 berry baskets   | 4 more: Pecha, Chesto, Rawst, Aspear | Later. A good use for spares, but it needs new art                                     |

**What +1 IQ is worth.** A Gummi gives 1 to 5 IQ for 80 Poké, a Wonder Gummi 15 for 500. A berry at 60 Poké for 1 IQ is never worth buying for this, so only spares go in. A player who drinks every berry found gains about a quarter more IQ a run than from Gummis alone. If that is too much, three berries for 1 IQ makes it under a tenth.

**What the build has to know:**

-   A moves what seeded floors and stalls hold, so it needs a `GENERATOR_VERSION` bump (21 today). The market and gift lists are generated from the item prices and need a fresh run.
-   B and C need a new per-floor guard that ends at the stairs and reaches party members' screens. Today's Sleepless condition won't do: it lasts 10 turns, and a Heal Seed removes it.
-   One story job (Arcanine, Northwind Field) asks the player to deliver a Heal Seed. A makes that seed a little harder to get.

## 5. Can players find out what berries are for?

**Berries from the bag do nothing in the café today.** This differs from the ticket. The dishes in `recipes.config.ts` do use berries, but the kitchen's crates are free and endless, and a shift never touches anyone's bag. The Juice Bar takes only Gummis, vitamins, and Life, Joy and Golden Seeds. So D would be the first café use for a player's own berries.

**Crafting does use them.**

| Berry  | Makes                                                   |
| ------ | ------------------------------------------------------- |
| Pecha  | Dye (with a Cheri Berry), Berry Snack                   |
| Cheri  | Dye (with a Pecha Berry), Power Drink, Red Berry Basket |
| Chesto | Swift Drink                                             |
| Rawst  | Guard Drink                                             |
| Aspear | nothing                                                 |
| Lum    | nothing                                                 |

Dye is the big one: 45 recipes list it as an ingredient.

**The game barely says so.**

| Where                                      | What a player sees today                                                    | What it could say                                                                |
| ------------------------------------------ | --------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| The berry's Info text (bag, shop, storage) | what it cures, +5 belly, what throwing does                                 | "Also used to craft Dye and Berry Snack." and "Spinda's Juice Bar can blend it." |
| Crafting window                            | the ingredients of every recipe, locked ones too, but only recipe by recipe | enough as it is                                                                  |
| Juice Bar                                  | a hint listing what it blends, with no berries                              | add berries to the hint (needs D)                                                |
| Wiki, food and berries table               | what each berry does, no crafting use                                       | the same line as the Info text                                                   |
| Wiki, crafting page                        | how many recipes there are, not what a berry makes                          | covered by the line above                                                        |

The Info text is the place to start: it is where a player decides whether to keep or sell. The line should be built from the recipe list, so it can't go out of date.

One mistake found on the way: the wiki's page on Eggs says "Spinda's Café has no Juice Bar here" (`wiki.content.ts:3090`), but the café's own page describes the Juice Bar.

## Open items

Decided by the owner on 2026-12-23:

-   #7680 done: part A, the Heal Seed at 200 / 60 and weight 3. Measured: a
    floor item is one 0.9% of the time in Sky Tower (1.6% before), 1.2% in
    Solar Cave (2.1%) and 0.7% in Howling Forest (1.4%). Kecleon's counter
    has it on 9% to 10% of days (14% to 17%), and a dungeon stall 7% of the
    time (11%).
-   #7683: parts B, C and E, with a guard that lasts a number of turns and ends
    at the next floor, instead of the whole floor. It also corrects the wiki's
    Egg page.
-   #7684: part D, at three berries for +1 IQ and with a daily limit.
-   none (not recommended for this build, and it needs an art order first): four more berry baskets, for Pecha, Chesto, Rawst and Aspear.
