# Personality quiz: Standard or Long

Owner, 2026-12-02: the first-play quiz and the retake at the Quiz Tent ask
first whether the player wants the standard quiz or a longer one. The longer
one must stay as faithful to the original as the standard one is.

![The length choice, Standard holding the cursor](personality-quiz-length.png)

## How the quiz works

The code is `features/story/scenes/personality-quiz/`: `game-config.ts` holds
the data, `quiz-sitting.ts` the rules, and the scene asks the questions.

- **Pool.** 64 questions (ids 0 to 63, text in `personality_quiz.questions`
  in all three packs), with 2 to 4 answers each, 171 answers in all.
- **Points.** Each answer adds 4 or 2 points to one to four natures
  (`QUIZ_CONFIG.scoring`). Nothing else scores.
- **Questions asked.** Standard asks 10, in a balanced draw (owner,
  2026-12-02; `pickQuizQuestions`). For each slot, 12 questions
  (`BALANCE.quizDrawCandidates`) are drawn at random from those not yet
  asked, and the one that leaves the points on offer most even across the
  sixteen natures is asked. No question repeats in a sitting.
- **Threshold or early finish.** None. A sitting always asks its full count,
  and no nature "wins early" by reaching a total.
- **Result.** The nature with the highest total. A tie goes to one of the
  tied natures at random (owner, 2026-12-02; `leadingNature`), so a nature's
  place in the table gives it no advantage.
- **Starter.** The nature offers three Pokémon, both of its pair and then its
  newcomer ("Generation 5 to 9 starters" below), and the player picks which one
  they are, or opens the full list with "None of these, let me choose".
- **Gender.** There is no gender question. The nature gives each Pokémon one
  to start on (`starter-gender.ts`): the pair's first is male, its second
  female, and the newcomer what its row says. The player can change it on
  "Start as …?" ("Male or female" below).
- **A retake's result leads the team** (2026-12-27, a player's report that the
  town kept drawing the old starter). `completeQuiz` makes the new starter the
  leader, the old leader takes the slot it came from, and a Town look is
  ended, so the town draws the result at once and after a reload. The story's
  hero is still the first quiz's starter. Leader and Town look can both be
  changed back at Chansey.

## Against the original games

The pool, the points and the starter table are Explorers of Time and
Darkness's (by way of the open-source quiz this one was patched from,
github.com/Nrosa01/pmd-quiz-online), not Rescue Team's, which has its own
questions and its own table.

| | Explorers of Time / Darkness | This game |
|---|---|---|
| Pool | 64 questions | the same 64 |
| Awards | 4 or 2 a nature, plus 1 to four natures from the gender question | 4 or 2; no gender question |
| Asked | eight drawn at random (nine in some write-ups), then the gender question | 10 in a balanced random draw, no gender question |
| Threshold or early finish | none described in the sources below | none |
| Tie-break | not described in the sources below | one of the tied natures, at random |
| Starter | nature x gender, a two-column table | nature; the player picks either column, and the column gives the gender the choice starts on |

- **Starter table.** It is Explorers of Sky's, row for row. 12 of the 16
  rows match Time/Darkness's table exactly. Four differ: Jolly's second column is Eevee (Munchlax there), Hasty's first
  is Shinx (Skitty there), Sassy's first is Riolu (Meowth there), and Relaxed
  is Phanpy / Vulpix (Munchlax / Meowth there).
- **Point table.** The answers spot-checked against the Mystery Dungeon
  wiki's list carry the same awards (for example the heavy suitcase: Hardy 4
  and Brave 2 / Docile 2 / Bold 4 and Sassy 2). The wiki's highest possible
  total per nature, with the gender question's 1s added to ours, matches ours
  for 9 natures and differs for 7 (Naive, Hardy, Impish, Calm, Rash, Sassy,
  Quiet) by 2 to 9 points, so a few awards in our table probably differ from
  the cartridge's. That is not audited question by question here; changing
  it would change Standard's results, so it is a separate decision.

Sources: Mystery Dungeon Franchise Wiki, "Explorers TD: Personality Test";
Bulbapedia, "Personality Quiz (Mystery Dungeon)" (search summary; the page
itself refused automated reads).

## Male or female

The owner, 2026-12-23, for a player who wanted a female Shinx: "Yes, let's add
an option for neither, let me choose". Until then every gender came from the
nature (owner, 2026-12-02), so a Shinx was always male.

| | Computer | Phone |
|---|---|---|
| Confirm step | ![Male and Female beside Yes on a computer](personality-quiz-gender-computer.png) | ![Male and Female beside the question on a phone](personality-quiz-gender-phone.png) |

- **Where.** On "Start as …?", for every species that can be either gender:
  after "None of these, let me choose" since 2026-12-23, and on the nature's
  three cards since 2026-12-27 (a player's report that the quiz never asked).
  The first quiz, a reload on the choice and a retake all open the same
  dialog. All 35 can be either today. A species with one gender, or none,
  would show no choice.
- **What is preselected.** The gender the tile shows: the nature's own for its
  three, else the gender most of the species' rows give it, else one roll from
  the species' ratio. Yes alone keeps it.
- **What a change does.** It shows beside the question, and on the card and
  the tile after Choose again.
- **The list stays put.** The confirm step is as tall as the hint and Back it
  replaces, so choosing never changes how many tiles a page holds.
- **How it is saved.** The dialog's result carries `genderChosen` when the
  player was asked. The scene then keeps the gender if the species can have it
  (`keptStarterGender`), and works any other out by the rule.
- **The Partner's gender** is still random.

## Starters outside the table

**A deviation from Explorers of Sky** (owner, 2026-12-06, on a players'
request). "None of these, let me choose" opens the table's nineteen starters,
the fifteen newcomers and Klefki, which no Explorers game offers as a starter. Klefki is an extra
there and nowhere else:

- **Not in any nature's pair.** `nature_to_pokemon` is untouched, so no quiz
  result suggests Klefki, and the scoring, the balanced question draw and the
  fairness simulation (`QUIZ_HERO_SPECIES`) still cover the nineteen alone.
- **The lists.** `QUIZ_STARTER_SPECIES` is still the table's nineteen,
  `NEWCOMER_STARTER_SPECIES` the fifteen newcomers.
  `EXTRA_STARTER_SPECIES` holds the extras (`['Klefki']`), and
  `CHOOSABLE_STARTER_SPECIES` (all 35, A to Z) is what the grid shows and what
  `isQuizStarter` accepts (`quiz-sitting.ts`).
- **What an extra hero gets.** It carries no nature, like any pick outside
  the verdict's three, so the Guild Register files no quiz mint for it. The
  gender its tile starts on is rolled once from the species' ratio, because the
  table never names it (`starter-gender.ts`); the player can change it. Its home is the regular tent and house,
  as every hero's is in 2D; no starter needs home art (doc 56 §3).
- **Adding another.** Add the species to `EXTRA_STARTER_SPECIES`. It must
  already have a sprite and portrait on the CDN. The specs that walk the grid
  and the first run (`starter-choice-dialog.component.spec.ts`,
  `onboarding-resume.spec.ts`) then cover it with no further work.

## The two lengths

| | Standard | Long |
|---|---|---|
| Questions | 10 | 25 |
| Pool, points, tie-break | as above | the same |
| Threshold or early finish | none | none (there is none to scale) |
| Repeats | none | none (25 of 64, drawn without replacement) |

The only number that scales is the count, because the quiz has no threshold
or early finish. A Long sitting drawn from the same random stream as a
Standard one asks the same first ten questions and then fifteen more.

- **The scoring is unchanged.** `quiz-sitting.spec.ts` holds the points to a
  copy of the scene's code from before the choice: the same answers give the
  same totals. The draw and the tie-break are not the old ones (both changed
  on 2026-12-02, above), and the spec pins the new ones.
- **The choice** is the quiz's own answer menu, before the first question:
  Standard first with the cursor and focus on it, Long below. Arrow keys or
  the pad move, Enter, Space or A picks, a tap picks. The box under the menu
  says the line for the row the cursor is on. Text in en, es and ja under
  `personality_quiz.modes`.
- **Not a setting.** Nothing about the length is saved. The one exception is
  a reload in the middle of the first-play quiz: the tab's session storage
  holds the picked length until the sitting ends, and Play after the reload
  goes straight into a quiz of that length (from its first question, as a
  reload always did). A tent retake stores nothing, because a reload there
  puts the player back in town.

## Nature spread

`scripts/quiz-length-table.ts`, 20,000 seeded sittings a cell, run again on
2026-12-23 with the balanced draw. The random player picks every answer
uniformly. The consistent player answers as one nature would: on each
question the answer worth the most to that nature, and a random one where no
answer names it. Its column is how often the quiz names the nature that
player leans to.

| Nature | random, standard (10) | random, long (25) | consistent, standard (10) | consistent, long (25) |
|---|---:|---:|---:|---:|
| Hardy | 7.7% | 7.6% | 66.0% | 98.2% |
| Docile | 5.9% | 5.7% | 57.9% | 98.1% |
| Brave | 5.0% | 5.7% | 49.4% | 94.6% |
| Jolly | 5.9% | 5.5% | 49.7% | 90.8% |
| Impish | 5.4% | 5.8% | 47.5% | 93.9% |
| Naive | 8.7% | 8.3% | 69.9% | 98.3% |
| Timid | 7.4% | 6.5% | 78.1% | 99.4% |
| Hasty | 5.3% | 5.6% | 46.4% | 90.1% |
| Sassy | 3.6% | 4.2% | 31.6% | 80.0% |
| Calm | 4.2% | 4.6% | 33.6% | 83.8% |
| Relaxed | 4.3% | 4.7% | 36.0% | 85.1% |
| Lonely | 10.6% | 9.6% | 86.1% | 99.9% |
| Quirky | 6.3% | 6.5% | 54.1% | 94.1% |
| Quiet | 4.4% | 4.4% | 53.5% | 95.5% |
| Rash | 6.1% | 6.2% | 55.3% | 94.6% |
| Bold | 9.1% | 9.2% | 73.9% | 99.4% |

- Every nature is within half to double the even 6.25% at both lengths
  (0.58x to 1.69x at Standard, 0.67x to 1.53x at Long). The uniform draw it
  replaced ran from 0.23x to 2.45x at Long.
- Long does what its line says: a player who leans one way is named for it
  more often than at Standard, for every one of the sixteen.

## Generation 5 to 9 starters

_Provenance: written by a fleet job (2026-12-23) from the owner's brief and
the owner's note of 2026-12-22. Only what is under "Decided" is decided._

Built on 2026-12-23: all four steps under "What the build has to cover". The
third card and the longer list (step 3) wait on two things before they ship:

- **The owner's yes to the pictures** (Decided 1), below.
- **A backend deploy.** `pmd-online.com/api/version` said `e273296`
  (2026-12-22) when this was checked on 2026-12-23. The `pmd-contracts` that
  commit pins has no newcomer table, so that server answers a newcomer's
  registration with a 400. Singularity's `main` pins one that has it. Deploy
  api-time from there first, and read `/api/version` again before the client
  ships.

| | Three cards | The full list |
|---|---|---|
| Phone, upright | ![Three cards on a phone](personality-quiz-newcomers-cards-phone.png) | ![The full list on a phone](personality-quiz-newcomers-list-phone.png) |
| Computer | ![Three cards on a computer](personality-quiz-newcomers-cards-computer.png) | ![The full list on a computer](personality-quiz-newcomers-list-computer.png) |

The owner, 2026-12-22: "What about
starters from the other generations too? gen 7 8 9? they are likely missing
more sprites/animations so we need to make sure before we proceed. but it
would be nice to also base the quiz on those. [...] we can always use
fallbacks for starters missing that."

So each nature's pair gets one newcomer beside it, from the fifteen first
partners of generations 5 to 9. The questions, the points, the draw, the
tie-break and today's pairs, their order and their genders stay as they are.

### Decided

The owner's answers, 2026-12-22.

1. **How they are offered: a third card** beside the nature's two (the
   owner's note keeps the brief's recommendation). The owner sees pictures
   of it on a phone and on a computer before it ships.
2. **The table: approved as written**, all 16 rows, genders included. It is
   the one under "The table" below.
3. **Who is in: all fifteen** (the owner's note). None is left out, because
   none is missing a basic animation. Axew stays a partner only (the
   recommendation, kept).
4. **Partners: Chespin joins `PARTNER_CANDIDATES`** (the recommendation,
   kept). The nine of generations 7 to 9 are starters only; nothing here
   makes them partners.
5. **A missing animation uses the fallbacks** listed under "Sprites". Nobody
   waits for art.

### The table

Approved by the owner, 2026-12-22. Newcomers are matched to the quiz's own
words for each nature (`personality_quiz.nature_descriptions`), because that
is what the player reads just before the cards. "Quiz" quotes that text,
"Pokédex" and "announced as" quote the official text (sources below).

| Nature | Today's pair (M / F) | Newcomer | Gender | Reason |
|---|---|---|---|---|
| Hardy | Torchic / Treecko | Popplio | M | Quiz: "You work toward your goals steadily". Pokédex: "famous for being a hard worker"; "It takes daily practice". |
| Docile | Charmander / Bulbasaur | Quaxly | F | Quiz: laughed at "for being so earnest". Announced as "earnest and tidy". |
| Brave | Pikachu / Charmander | Oshawott | M | Quiz: "not afraid to keep moving forward in the face of danger". Pokédex: "In response to an attack, it retaliates immediately by slashing." |
| Jolly | Totodile / Eevee | Grookey | M | Quiz: "You're always making others around you laugh." Pokédex: "it has more and more fun, and its rhythm becomes livelier". |
| Impish | Piplup / Chimchar | Tepig | M | Quiz: "You really like to play a lot! And you enjoy eating a lot!" Pokédex: "a ravenous glutton"; "sometimes it gets too excited" and burns its berries. |
| Naive | Chimchar / Skitty | Grookey | F | Quiz: "What a strong sense of curiosity you have!" and an artistic spirit. Announced as "full of boundless curiosity"; it drums. |
| Timid | Cyndaquil / Turtwig | Sobble | M | Quiz: "a little shy", and a "great benefit in being cautious". Pokédex: "a very cautious Pokémon". Announced as "a bit timid". |
| Hasty | Shinx / Pikachu | Scorbunny | F | Quiz: "you're always moving around so fast". Announced as "always running about, bursting with energy". |
| Sassy | Riolu / Totodile | Snivy | F | Quiz: "You like to keep your distance from groups". Pokédex: "It prefers to avoid groups." |
| Calm | Chikorita / Cyndaquil | Rowlet | M | Quiz: "compassionate and considerate". Pokédex: "It feels relaxed in tight, dark places" and nestles into its Trainer's jacket. The weakest match of the sixteen. |
| Relaxed | Phanpy / Vulpix | Fuecoco | F | Quiz: "You don't rush or stress yourself out". Announced as "laid-back", a Pokémon "that does things at its own pace". |
| Lonely | Bulbasaur / Mudkip | Litten | F | Quiz: "a Lonely and solitary type", who keeps it to themselves. Pokédex: "It doesn't allow its emotions to be easily seen. [...] It prefers solitude." |
| Quirky | Squirtle / Piplup | Sprigatito | M | Quiz: "you follow your desires", "you change so quickly". Announced as "capricious" and "attention-seeking". |
| Quiet | Treecko / Chikorita | Froakie | F | Quiz: "you analyze information before making decisions" and keep your feelings to yourself. Pokédex: "Beneath its happy-go-lucky air, it keeps a watchful eye on its surroundings." |
| Rash | Mudkip / Torchic | Fennekin | F | Quiz: "a rash and hasty type". Pokédex: "This Pokémon gets worked up easily." |
| Bold | Turtwig / Squirtle | Chespin | M | Quiz: "you aren't fazed", "you'll be the last one standing". Pokédex: "even a direct hit from a truck wouldn't faze it". |

- **Spread.** Fifteen species, sixteen natures: everybody has a row, and
  Grookey has two, because its official text fits both Jolly and Naive.
- **Genders.** Each nature keeps the gender the brief proposed for it: eight
  male, eight female, Grookey one of each. All fifteen species can be either
  (one in eight is female in the wild).
- **How often each is offered.** A newcomer is offered whenever its nature
  wins, so its share is the nature's in the table above: from Snivy's 3.6% to
  Litten's 10.6% at Standard, and Grookey 14.6% from two natures. That is
  0.58x to 1.69x of even, inside the bar today's starters are held to.
- **No nature offers three of one type.**

**What changed from the brief's table, and why.** Its reasons were written
from memory. Four rows stand: Brave Oshawott, Sassy Snivy, Quiet Froakie and
Rash Fennekin. With fifteen species instead of six, most rows had to change
anyway, but these reasons did not hold up:

| The brief's reason | What the sources say |
|---|---|
| Chespin is curious, gets into trouble, ignores small details (Impish, Naive, Relaxed) | Not in any of its four Pokédex texts, which are only about its shell and quills. The shell line is the quiz's Bold. |
| Froakie is Timid | It is watchful, not shy: its carefree look "is an act intended to fool its enemies". |
| Snivy is haughty | Not in the Pokédex. It is "very intelligent and calm" and avoids groups, which is the quiz's Sassy, so the row stands for another reason. The quiz's Calm is about kindness, so the word alone does not make it Calm. |
| Tepig charges in (Bold) | It "can deftly dodge" and is "more nimble than it looks". Its appetite and excitement are confirmed, and are the quiz's Impish. |
| Fennekin keeps others away with its heat (Lonely) | It "intimidates opponents" with hot air, in battle. Nothing says it wants to be alone. |

**How the later Mystery Dungeon games matched them.** Neither gives a nature
to copy.

- **Gates to Infinity has no quiz.** The player picks the hero and the
  partner outright from Pikachu, Snivy, Oshawott, Tepig and Axew.
- **Super Mystery Dungeon has a quiz but no natures.** It asks eight
  questions; the sixth picks the player's species and the seventh the
  partner's, by single answers about tastes (a favorite cake or view, a kind
  of music). This is from search summaries of Bulbapedia's walkthrough: the
  page itself, and Project Pokémon's, refused automated reads, so the exact
  answers are not cited here.

### Sprites

Read on 2026-12-23 from the CDN's sprite and portrait manifests and from
SpriteCollab itself (its `tracker.json` and each `AnimData.xml`). The two
agree: the only names SpriteCollab has and the CDN does not are its
`CopyOf` aliases, which are not separate drawings.

**All fifteen have Idle, Walk, Attack, Hurt, Sleep and Hop, plain and
shiny**, so all fifteen are in and today's cutscenes (which stage the hero in
Idle, Walk, Sleep and Hop) need no fallback for any of them. So do both later
stages of every line, which matters because the hero evolves.

"Full" below means every animation an emote row names except Appeal, Shake
and Dance, the registry's rare shelf.

| Dex | Starter | Basics and Hop, plain / shiny | Plain sheet | Shiny sheet | Rare ones it has |
|---|---|---|---|---|---|
| 0495 | Snivy | yes / yes | full | full | Appeal |
| 0498 | Tepig | yes / yes | full | full | none |
| 0501 | Oshawott | yes / yes | full | full | none |
| 0650 | Chespin | yes / yes | full | full | none |
| 0653 | Fennekin | yes / yes | full | full | none |
| 0656 | Froakie | yes / yes; Hurt has no `left` row | full | full | none |
| 0722 | Rowlet | yes / yes | full | full | Shake |
| 0725 | Litten | yes / yes | full | full | none |
| 0728 | Popplio | yes / yes | full | full | none |
| 0810 | Grookey | yes / yes; Hurt has no `down-right` row | full | **short** (12) | none |
| 0813 | Scorbunny | yes / yes | full | full | none |
| 0816 | Sobble | yes / yes | full | full | none |
| 0906 | Sprigatito | yes / yes | full | full | Appeal |
| 0909 | Fuecoco | yes / yes | full | **short** (14) | none |
| 0912 | Quaxly | yes / yes | full | **short** (12) | Appeal, both coats |

What plays instead:

| Missing | On | Plays instead |
|---|---|---|
| Appeal | everyone but Snivy, Sprigatito and Quaxly | Pose; Swing on a shiny Grookey |
| Shake | everyone but Rowlet | Rotate |
| Dance (and Twirl) | all fifteen | Rotate |
| Pose | shiny Grookey, shiny Quaxly | Swing |
| Eat | shiny Grookey, shiny Quaxly | Idle |
| Nod, DeepBreath, Sit, LookUp | shiny Grookey, Fuecoco, Quaxly | Idle |
| Cringe, Trip, Faint | shiny Grookey, Fuecoco, Quaxly | Hurt |
| Laying, EventSleep, Wake | shiny Grookey, Fuecoco, Quaxly | no emote or current hero scene asks for these first; Sleep, which they stand in for, is there |
| Hurt facing `left` | Froakie | its `down-left` row (`drawn-direction.ts`) |
| Hurt facing `down-right` | Grookey | its `right` row |

The emote rows are each emote's own chain (`emote-registry.ts`). A cutscene
that asks for an animation the sheet lacks uses `ANIMATION_FALLBACKS` (Idle,
Eat and Sleep only), and past that the driver's Idle, then Walk. So a future
cutscene with a hero-only animation should name its own chain, as the emotes
do: a shiny Grookey, Fuecoco or Quaxly hero would otherwise just stand there.
A shiny sheet never borrows from the plain one.

**Portraits.** All fifteen have the sixteen standard emotions, plain and
shiny, except **shiny Quaxly, which has only Normal**. A shiny Quaxly hero
keeps its shiny Normal face for every emotion (`pickPortraitFace`: the coat
outranks the emotion).

### What the build has to cover

For #7551, #7552 and #7553, whose briefs were written for six species; all
of it applies to the fifteen. In this order:

1. The contract (`pmd-contracts`): the newcomer table, the dex numbers and
   Chespin on the partner list. The server has to be running it before the
   client offers a newcomer.
2. The client's data: the table, the genders, the register filing, the homes.
   Nothing a player sees changes yet. Built: `nature_to_newcomer`
   (`game-config.ts`), read through `quizNewcomer` (`quiz-sitting.ts`).
3. The third card and the longer full list, with the pictures for the owner.
4. Chespin as a partner in the client. It needs only the first.

What each part involves:

- **The table.** A newcomer and its gender per nature, beside
  `nature_to_pokemon` and `NATURE_STARTERS` (`pmd-contracts`), not inside the
  pairs: the pairs stay pinned to Explorers of Sky's. The scoring and the
  draw are not touched.
- **Gender.** `starterGender` answers a nature's own newcomer with the
  table's gender. A newcomer in the full list starts on the gender its
  rows lean to, and Grookey, with one of each, on the roll. The nature's
  own newcomer is `starterGender`'s last argument: the scene and the dialog
  both pass it, or a Naive Grookey's card would show a roll.
- **The dialog.** Three cards, the newcomer third and marked suggested in the
  full list, which grew from 20 to 35. The cards stand side by side, or one
  under the other where the dialog is under 480px wide (an upright phone).
  The list's tiles share out the box they are in: on a computer at least four
  columns and three rows, three pages, from 1280x720 to 2560x1440 and at
  1024x768. On an upright phone the names are the dialog title's size and the
  types and "Suggested for you" the story box's, on the cards and in the list,
  which is two columns and ten a page at 390x844.
  "Suits these two" and "The two Pokémon..." became three in en, es and ja,
  and "Neither, let me choose" became "None of these, let me choose" (en and
  ja; the Spanish already fits three).
- **The register.** `isStarterForNature` accepts the newcomer, still one row
  per nature (doc 28 §3). `REGISTER_SPECIES_DEX` has a row for each of
  the fifteen. `starter-mint.ts` asks `isStarterForNature`
  what is a quiz starter, so a newcomer or anything evolved from one is filed.
- **Homes.** None of the fifteen lines has a themed tent or house, so they
  stand the plain ones. That needs no list: `STARTER_HOMES_AWAITING_ART` went
  with the home rebuild (2026-12-22), and a line with no theme gets the plain
  tent and house (`starter-home.config.ts`).
- **Chespin as a partner.** `PARTNER_CANDIDATES` in `pmd-contracts` and
  `partner-registry.ts`, and the specs that pin the list
  (`friend-area.spec.ts` names every partner's area).

### Sources

Read on 2026-12-23.

- Pokédex texts: every English entry of the fifteen species in the main
  games, through PokéAPI (`pokeapi.co/api/v2/pokemon-species/<dex>`).
- Announcement texts, as quoted in search results for press coverage; the
  official game sites refused automated reads or are gone. Grookey and
  Scorbunny: Twinfinite
  (`twinfinite.net/2019/02/pokemon-sword-shield-three-starters-what-are/`). Sobble: the Pokémon Company's own post. Sprigatito, Fuecoco and
  Quaxly: PokéBeach, "Pokemon Scarlet and Pokemon Violet Announced!" (2022),
  and the coverage beside it.
- Gates to Infinity: Nintendo Life's review ("Gone are the obfuscating
  personality quizzes from past installments").
- Super Mystery Dungeon: Bulbapedia, "Walkthrough: Pokémon Super Mystery
  Dungeon/Chapter 0" (search summaries only). That it has a personality test
  and Gates to Infinity does not: Mystery Dungeon Franchise Wiki,
  "Pkmn:Personality Test".
- Sprites: `assets.tahatime.com/sprites/<id>/manifest.json` and
  `/portraits/<id>/manifest.json`; `github.com/PMDCollab/SpriteCollab`.
