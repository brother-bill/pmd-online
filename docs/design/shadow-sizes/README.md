# Shadows and circles by the Pokémon's size (owner 2026-12-24)

![Caterpie, Pikachu, Diglett, Dragonite and Kyogre in Tiny Woods: above as the player's team, below as wild ones](dungeon.png)

Tiny Woods at 4x: Caterpie, Pikachu, Diglett, Dragonite and Kyogre, above as
the player's team, below as wild ones. The bodies are the game's own, drawn
by `PMDAnimationDriver`.

| Size | Black shadow | Side's circle | Orange circle inside |
|---|---|---|---|
| small | 8 px | 14 px | 8 px |
| medium | 14 px | 22 px | 14 px |
| large | 22 px | 30 px | 22 px |
| very large | 22 px | 44 px | 36 px |

The sizes are `src/app/shared/config/shadow-sizes.generated.ts`
(`pnpm run sync:shadow-sizes`), the widths and colors
`src/app/shared/config/entity-shadow.config.ts`, and the drawing
`src/app/shared/lib/pokemon-sprite/shadow-art.ts`. A shadow the body covers
stays covered: Diglett's, and a wild Caterpie's.
