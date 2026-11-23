# PMD Online

Mystery Dungeon with your friends, in a browser tab.

PMD Online is an **unofficial, free, non-commercial fan game** inspired by
Pokémon Mystery Dungeon. A party of up to eight players explores dungeons
together, each turn in lockstep, with the players connected peer to peer. It
runs on desktop, on phones with touch controls and with gamepads, in English,
Spanish and Japanese.

It is not an official Pokémon product. Pokémon and all Pokémon characters,
names, designs, sounds and music are the property of **Nintendo, Creatures
Inc., GAME FREAK inc. and The Pokémon Company**. Pokémon Mystery Dungeon was
developed by **Chunsoft (now Spike Chunsoft)**. This project has no
affiliation with any of them and no endorsement from them.

## What is in this repository

- The game client: Angular 21 for the UI, Phaser 4 for the game, and
  [Trystero](https://github.com/dmotz/trystero) for peer-to-peer party play.
  It stores saves locally in RxDB. A small backend in the monorepo keeps the
  shared state that outlives a session. Live play is peer to peer, except
  the public town world, Zosma, whose presence and chat go through a
  WebSocket relay in the monorepo (`apps/pmd-world`, at
  `world.pmd-online.com`) that never simulates the game.
- Design documents, audits and handoffs under `docs/`; [`docs/README.md`](docs/README.md)
  says what each folder is. `STATUS.md` is the project overview.
- **No sprite, tile or music library.** The game loads its art and audio
  from a CDN at run time. The one exception is the game font in
  `public/fonts/`. Credit records for the served art and audio are in
  `public/asset-attribution/`, and the in-game wiki shows them under
  *Credits & asset sources*.

## Building and running

This app is developed as `apps/pmd-online` inside a larger pnpm/Turbo
monorepo and depends on that monorepo's `@singularity/*` packages. From the
monorepo, in `apps/pmd-online/`:

```bash
pnpm run dev          # ng serve on port 4201
pnpm run lint
pnpm run typecheck
pnpm run test         # every unit spec
cd e2e && npx playwright test
```

### The community build (fully offline)

```bash
pnpm run build:community                         # into dist/apps/pmd-online-community
npx ng serve --configuration community --port 4201   # or serve it while you work
```

It has no server, sign-in, crash reporting or online play: those features say
they are not available in this build, and the game is saved in the browser.
Sprites, maps and sounds load from `/assets-local` on the same origin, so put
a copy of the asset tree (the CDN's folder layout) in
`apps/pmd-online/assets-local/` before building (that folder is gitignored).
`e2e/tests/community-build.spec.ts` plays it with every host but localhost
blocked.

`CLAUDE.md` and `AGENTS.md` are the working notes for contributors, human or
agent: the verification checklist, the shared helpers, and the rules the
specs enforce.

Commits are scanned for secrets with gitleaks: `pnpm install` turns on the
pre-commit hook in `.githooks/`, and `bash scripts/gitleaks/install.sh`
installs the pinned gitleaks it runs (`scripts/gitleaks/pin.env`).

Some data tables (`*.generated.ts`) were generated from community reference
guides. The guides are not in the repository. `docs/faq/README.md` says which
ones they are and how to re-run a generator with your own copy.

## License

The **code and text written for this project** are licensed under the
**GNU General Public License v3** (`LICENSE`). It is GPL rather than MIT
because the dungeon floor generator is a modified copy of
[dungeon-mystery](https://github.com/EpicYoshiMaster/dungeon-mystery) by
EpicYoshiMaster, which is GPL-3.0. `NOTICE` has the details.

**That license does not cover third-party material.** The Pokémon sprites
and portraits (PMDCollab / SpriteCollab, CC BY-NC 4.0), the dungeon art from
PMD: Origins, the music and sound effects, the game font (Pixel Operator,
CC0 1.0) and all Pokémon names and game text keep their own owners and terms. Some of those terms forbid commercial use. Several grant no
license at all. [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) lists each
one with its author, license and source. Do not reuse any of it on the
strength of this repository's license.

## Rights holders

If you hold rights in something this project uses and want it credited
differently or removed, please open an issue on this repository and it will
be dealt with promptly. If you would rather not post in public, contact the
repository owner through their GitHub profile.
