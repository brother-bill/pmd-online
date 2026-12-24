# Giratina's arena: as it is, and three clearer versions

2026-12-24, from the player feedback "so bad for visibility". The owner
chooses before anything changes in the game: versions A, B and C are mock-ups
painted over the real fight, and only "Now" is what players see today.

Each sheet shows the same moment four times: Charmander (the leader), Pikachu
and Dragonite against Giratina. The desktop is 1600x900 and the phone 390x844,
held upright.

| Sheet | What it shows |
|---|---|
| [1](1-desktop.jpg), [2](2-phone.jpg) | The fight at rest, desktop and phone |
| [3](3-grid-desktop.jpg), [4](4-grid-phone.jpg) | The grid, while Face is held |
| [5](5-by-the-wall-desktop.jpg) | By the west wall, where the door hangs |
| [6](6-turned-90-desktop.jpg) | The view turned 90°, from two thirds of Giratina's HP |
| [7](7-turned-180-desktop.jpg), [8](8-turned-180-phone.jpg) | The view turned 180°, from one third |

## What makes it hard to read today

- The whole picture is turned negative, the fighters too. Pikachu is blue, the
  team's yellow circles are blue, and Giratina's black shadow is white, so the
  colors that tell friend from foe on every other floor are wrong here.
- The floor is almost white, with a busy pattern in blues close to the team's.
- Once the view turns, every fighter lies on its side, then stands on its head.

## The versions

All three keep the turning view and the things that hang in the air. In all
three the fighters, their shadows, the grid and the damage numbers keep their
true colors, and the fighters stay upright when the view turns.

| | Floor | Walls and hanging things | Edge | Grid |
|---|---|---|---|---|
| **A** | As now | As now | As now | Its usual thin red |
| **B** | Pale gray-blue, the pattern softened, still inverted | Dark walls, the things dimmed | White line | Dark lines |
| **C** | Mid violet, the pattern softened, no longer inverted | Dark walls, the things dimmed | Pale gold line | White lines |

How far each mark stands out from the floor's average color (contrast ratio;
1 is invisible, and 3 is the accessibility guideline for shapes):

| | Team circle, outer | Team circle, inner | Foe's shadow |
|---|---|---|---|
| Now | 5.2 (blue) | 3.0 (blue) | 1.2 (white) |
| A | 1.4 | 2.5 | 17.5 |
| B | 1.2 | 1.5 | 10.4 |
| C | 4.5 | 2.6 | 2.7 |

C is the recommendation: it is the only one where the team's circles and
Giratina's shadow both stand out in their own colors, though the shadow is
just under the guideline. What it gives up is the inverted floor; the walls
and the hanging things stay inverted.

`scripts/capture-inverted-arena.cjs` takes the stills again; its `LOOKS` hold
each version's colors.
