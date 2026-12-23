# Personality quiz: Standard or Long

Owner, 2026-12-02: the first-play quiz and the retake at the Quiz Tent ask
first whether the player wants the standard quiz or a longer one. The longer
one must stay as faithful to the original as the standard one is.

![The length choice, Standard holding the cursor](personality-quiz-length.png)

## How the quiz works (unchanged by this)

The code is `features/story/scenes/personality-quiz/`: `game-config.ts` holds
the data, `quiz-sitting.ts` the rules, and the scene asks the questions.

- **Pool.** 64 questions (ids 0 to 63, text in `personality_quiz.questions`
  in all three packs), with 2 to 4 answers each, 171 answers in all.
- **Points.** Each answer adds 4 or 2 points to one to four natures
  (`QUIZ_CONFIG.scoring`). Nothing else scores.
- **Questions asked.** Standard asks 10: a Fisher-Yates shuffle of the pool
  on `Math.random`, cut to the first 10. No question repeats in a sitting.
- **Threshold or early finish.** None. A sitting always asks its full count,
  and no nature "wins early" by reaching a total.
- **Result.** The nature with the highest total. A tie goes to the nature
  listed first in `nature_to_pokemon` (Hardy, Docile, Brave, Jolly, Impish,
  Naive, Timid, Hasty, Sassy, Calm, Relaxed, Lonely, Quirky, Quiet, Rash,
  Bold), because a later nature must score strictly more to take the lead.
- **Gender.** There is no gender question. The starter is always the first
  column of `nature_to_pokemon` for the winning nature (the male column of
  the original's table).

## Against the original games

The pool, the points and the starter table are Explorers of Time and
Darkness's (by way of the open-source quiz this one was patched from,
github.com/Nrosa01/pmd-quiz-online), not Rescue Team's, which has its own
questions and its own table.

| | Explorers of Time / Darkness | This game |
|---|---|---|
| Pool | 64 questions | the same 64 |
| Awards | 4 or 2 a nature, plus 1 to four natures from the gender question | 4 or 2; no gender question |
| Asked | eight drawn at random (nine in some write-ups), then the gender question | 10 drawn at random, no gender question |
| Threshold or early finish | none described in the sources below | none |
| Tie-break | not described in the sources below | the earlier nature in the table |
| Starter | nature x gender, a two-column table | nature, first column always |

- **Starter table.** 12 of the 16 rows match Time/Darkness's table exactly.
  Four differ: Jolly's second column is Eevee (Munchlax there), Hasty's first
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

## Starters outside the table

**A deviation from Explorers of Sky** (owner, 2026-12-06, on a players'
request). "Neither, let me choose" opens the table's nineteen starters and
Klefki, which no Explorers game offers as a starter. Klefki is an extra
there and nowhere else:

- **Not in any nature's pair.** `nature_to_pokemon` is untouched, so no quiz
  result suggests Klefki, and the scoring, the balanced question draw and the
  fairness simulation (`QUIZ_HERO_SPECIES`) still cover the nineteen alone.
- **The lists.** `QUIZ_STARTER_SPECIES` is still the table's nineteen.
  `EXTRA_STARTER_SPECIES` holds the extras (`['Klefki']`), and
  `CHOOSABLE_STARTER_SPECIES` (both, A to Z) is what the grid shows and what
  `isQuizStarter` accepts (`quiz-sitting.ts`).
- **What an extra hero gets.** It carries no nature, like any pick outside
  the verdict's pair, so the Guild Register files no quiz mint for it. Its
  gender is rolled once from the species' ratio, because the table never
  names it (`starter-gender.ts`). Its home is the regular tent and house,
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

- **Standard is unchanged.** `quiz-sitting.spec.ts` keeps a verbatim copy of
  the scene's code from before the choice, and holds Standard to it: the
  same ten questions from the same random stream (500 seeds), and the same
  nature and total for the same answers (5,000 random sittings), with
  pinned verdicts besides, a three-way tie included.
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

`scripts/quiz-length-table.ts`, 20,000 seeded sittings a cell. The random
player picks every answer uniformly. The consistent player answers as one
nature would: on each question the answer worth the most to that nature,
and a random one where no answer names it. Its column is how often the quiz
names the nature that player leans to.

| Nature | random, standard (10) | random, long (25) | consistent, standard (10) | consistent, long (25) |
|---|---:|---:|---:|---:|
| Hardy | 6.9% | 4.3% | 42.0% | 64.3% |
| Docile | 7.9% | 5.8% | 48.5% | 76.5% |
| Brave | 9.3% | 8.2% | 46.4% | 76.5% |
| Jolly | 8.2% | 7.3% | 44.3% | 70.7% |
| Impish | 6.8% | 6.3% | 39.3% | 69.2% |
| Naive | 10.1% | 12.0% | 54.7% | 88.1% |
| Timid | 6.3% | 6.2% | 52.8% | 87.1% |
| Hasty | 5.1% | 4.5% | 33.6% | 60.6% |
| Sassy | 4.9% | 4.1% | 27.8% | 49.4% |
| Calm | 2.9% | 1.9% | 21.3% | 35.5% |
| Relaxed | 2.1% | 1.2% | 18.6% | 32.5% |
| Lonely | 9.1% | 13.7% | 60.6% | 93.5% |
| Quirky | 4.3% | 4.2% | 30.2% | 55.5% |
| Quiet | 2.3% | 1.6% | 24.8% | 51.2% |
| Rash | 5.4% | 6.7% | 36.2% | 70.7% |
| Bold | 8.4% | 12.0% | 56.2% | 91.6% |
| mean | 6.25% | 6.25% | 39.8% | 67.1% |

- Every nature is reachable at both lengths, by either player.
- Long does what its line says: a player who leans one way is named for it
  67% of the time on average, against 40% at Standard, and more often for
  every one of the sixteen.
- Random answers spread a little less evenly at Long: the natures with the
  most points on offer in the pool (Lonely, Bold, Naive) gain, and the ones
  with the fewest (Relaxed, Calm, Quiet) fall to 1 to 2%. That is the
  original pool's own weighting showing through more answers, not a change
  to it.
