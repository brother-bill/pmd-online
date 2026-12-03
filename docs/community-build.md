# The community build, on a local asset pack

The community build is the game with no server behind it: no account, no
sign-in, no crash reporting, no online play, and the save kept in the
browser. It is `ng build --configuration community`
([`environment.community.ts`](../src/environments/environment.community.ts)),
and it loads every sprite, tile and sound from `/assets-local` on its own
origin instead of from the project's CDN. This page walks a builder from a
clone to a game running on a local asset pack: the maintainers' pack, or one
built from the public upstream art with the asset tools, **pmd-asset-tools**,
a separate repository that is not public yet.

## What you need

- This app's checkout (`git clone --recurse-submodules`), with Node 22 and
  Corepack (below).
- A checkout of pmd-asset-tools, with Python 3 and [uv](https://docs.astral.sh/uv/)
  for the pack command.
- Disk space for the two upstream checkouts the asset tools fetch,
  [SpriteCollab](https://github.com/PMDCollab/SpriteCollab) and
  [PMDODump](https://github.com/audinowho/PMDODump), and for the pack.

## 1. Get an asset pack

**The maintainers' pack** is the quickest: a packed copy of the full asset
tree, the same one the dev server reads. Ask the maintainer for it in a
direct message (README.md, "Assets"), unpack it into `assets-local/`, and go
to step 2.

**Or build your own** from the public upstream art, once pmd-asset-tools is
public. From a pmd-asset-tools checkout:

```bash
# Fetch SpriteCollab and PMDODump at the commits the version lock pins
python3 pipeline/bin/upstream.py fetch
python3 pipeline/bin/upstream.py status     # each checkout against its pin

# Ingest them into a pack in the served layout, in out/community-pack/
uv run --locked pipeline/bin/community-pack
```

`community-pack` fetches the pinned upstreams itself if they are missing,
runs the ingest and writes the pack in the same folder layout the game reads
(`sprites/<id>/manifest.json`, `tilesets/<Name>/dungeon-atlas.png`,
`item/<name>.png`, `objects/manifest.json` and so on). Name categories after
it to build only those, for example
`uv run --locked pipeline/bin/community-pack item icon bg`.

It never reads or writes the project's CDN and uploads nothing. The pack is
yours, on your disk.

## 2. Build the game (in this app)

The app is its own pnpm workspace: a clone of this repository with its
submodules (`libs/kit` and `libs/pmd-shared`, the `@singularity/*` libraries
it compiles from source; [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md),
"Libraries the game is built with") builds on its own. From the clone:

```bash
corepack pnpm install

# Put the pack where the community build serves it from (the folder is gitignored).
# The maintainers' pack: unpack it there. Your own build:
mkdir -p assets-local
cp -R <pmd-asset-tools>/out/community-pack/. assets-local/

corepack pnpm run build:community      # into dist/apps/pmd-online-community
```

The same commands work in `apps/pmd-online` inside the monorepo it is
developed in. A clone made without `--recurse-submodules` needs
`git submodule update --init` before the install.

## 3. Play

Serve the folder the build wrote with any static file server that falls back
to `index.html` for unknown paths, or serve the community configuration
while you work:

```bash
pnpm exec ng serve --configuration community --port 4201
# then open http://localhost:4201
```

The community configuration copies `assets-local/` into the build
([`angular.json`](../angular.json), the `community` configuration's `assets`),
so the game finds the pack at `/assets-local` on the same origin and nothing
else needs configuring.

**Trying a new pack without rebuilding.** Serve the pack from the asset
tools and point the running game at it:

```bash
# In pmd-asset-tools
PMD_STAGING_DIR=out/community-pack pipeline/bin/serve-staging.sh   # http://localhost:8788
```

Then open `http://localhost:4201/?dev&assets=http://localhost:8788`. The
community build is a production build, so the asset override needs the
`?dev` flag (the dev server does not); [asset-cdn.md](asset-cdn.md#pointing-the-game-somewhere-else-assets)
has the rules, including how the override persists and how to clear it.

## What a community build lacks, and why

A pack holds what the asset tools make from SpriteCollab and PMDODump. Much
of what the project's own CDN serves is in neither repository: some of it is
material from the original games that this project has no license to pass
on, and some was made for this project. None of it is in a community pack.
[THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) and
[asset-attribution.md](asset-attribution.md) carry the source and terms of
each item below.

| Missing | What it is on the CDN | Why it is not in a pack | What the game does without it |
|---|---|---|---|
| Music and jingles (`sound/<game>/`) | Tracks from Red/Blue Rescue Team, Explorers of Sky and Rescue Team DX, the title and quiz themes among them | The original games' rights holders; no license. Not in either upstream | Plays no music: a track that fails to load settles quietly ([`music.service.ts`](../src/app/core/services/music/music.service.ts)) |
| Menu, fanfare and battle sound effects (`sound/menu/`, `sound/fanfare/`, `sound/battle/`) | Files byte-identical to PMDO's DumpAsset | Hand-managed on the CDN; the ingest makes no `sound/` category, and no reuse license is established for PMDO's sound effects | No sound effects |
| The Stadium's song (`sound/custom/stadium-rave.mp3`) | A production-library cue | A library license this project does not hold | No song in the Stadium |
| The title paintings (`feature/main-menu/1.png` to `6.png`) | Rescue Team DX's main-menu artwork | The original game's rights holders; no license | The title and main menu have no painting behind them ([`title.scene.ts`](../src/app/shell/scenes/title/title.scene.ts) draws one only when it loaded) |
| The title films (`video/title-intro-*`, `video/title-screen-*`) | The intro and the title loop, which show the title paintings and the town square | Made for this project from material above | No intro film: [`title-video.service.ts`](../src/app/core/services/title-video/title-video.service.ts) settles on a load error instead of waiting for one |
| The town square painting (`feature/hub-world/`) | Pokémon Square, ripped from Red Rescue Team | The original game's rights holders; no license | Not verified |
| Zone paintings (`feature/zone/`) | The friend areas and boss arenas, captured from Red/Blue Rescue Team | The original game's rights holders; no license | Not verified |
| District paintings (`feature/district/`) | The town districts, rendered from PMDO's ground maps | Rendered and placed by hand, not made by the ingest | Not verified |
| The boot wordmark and other `feature/ui/` and `ui/` images | Hand-managed art, among them the menu border | Hand-managed; not made by the ingest | The loading screen falls back to its inline wordmark; others not verified |
| 3D models (`models/`) | The camp, the flowers and the furniture sets, made with Tripo3D for this project | Made for this project; not in either upstream | Each 3D view keeps its own placeholder drawing ([`pmd-model-library.ts`](../src/app/shared/lib/three/pmd-model-library.ts)) |
| Art generated for this project (PixelLab furniture, crafting stations, tents and item icons in `objects/` and `item/`; the café art in `feature/cafe/`) | Listed in THIRD_PARTY_NOTICES.md, "Generated art" | Made for this project; not in either upstream | Not verified |

Two more things a community build does not have, because it has no server:
online features (accounts, the Guild Register, the Post Vault, the daily
board, Zosma and P2P parties, whose public signaling relays stay closed)
say they are not available in this build, and crash reports stay in the
browser console.

The game also keeps a few things in this repository rather than on the
CDN, and those are in every build: the fonts in `public/fonts/`, the maps in
`public/maps/`, the tab icons, and the 3D decoders the build copies from
three.js.

## What is tested, and what is not

`e2e/tests/community-build.spec.ts` builds the community configuration and
plays a new game to the first floor in a browser that can reach nothing but
localhost, and asserts that no request tried to leave. It serves
`/assets-local` from a copy of the **CDN's** files, not from a pack built by
the asset tools, so it proves the build talks to nobody. It does not prove
that the game plays on a pack built from the upstreams alone; the "Not
verified" rows above are the parts of that nobody has checked yet.
