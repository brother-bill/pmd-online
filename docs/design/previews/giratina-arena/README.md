# Giratina's arena: version C as built, and the versions it was chosen from

2026-12-24, from the player feedback "so bad for visibility". The owner chose
C, the violet floor with the fighters upright in their own colors.

## As built

Pictures of the game itself: [desktop](built-desktop.jpg) and
[phone, held upright](built-phone.jpg). Each shows the fight at rest, the grid
while Face is held, the west wall, and the view turned 90° and 180° by
Giratina's own HP.

Beyond the mock-up, what hangs over a head (a status badge, a damage number, a
chat bubble) stands upright too, and the camera keeps the leader clear of the
move bar when the view turns 180°. Move effects still turn with the view, as
before. `scripts/capture-inverted-arena.cjs` takes these again.

## The versions

Versions A, B and C here are mock-ups painted over the real fight, and "Now"
is what players saw until then.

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

### What made it hard to read

- The whole picture is turned negative, the fighters too. Pikachu is blue, the
  team's yellow circles are blue, and Giratina's black shadow is white, so the
  colors that tell friend from foe on every other floor are wrong here.
- The floor is almost white, with a busy pattern in blues close to the team's.
- Once the view turns, every fighter lies on its side, then stands on its head.

### What each changed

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

C was the recommendation: it is the only one where the team's circles and
Giratina's shadow both stand out in their own colors, though the shadow is
just under the guideline. What it gives up is the inverted floor; the walls
and the hanging things stay inverted.
