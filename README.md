# PMD Online

**Play it now, free, in your browser: [pmd-online.com](https://pmd-online.com/)**

[How to play](https://pmd-online.com/guide/) · [Player wiki](https://pmd-online.com/wiki/contents/) · [About](https://pmd-online.com/about/)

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

## Run it

```bash
git clone --recurse-submodules https://github.com/brother-bill/pmd-online.git
cd pmd-online
corepack pnpm install
# put the asset pack in assets-local/ (see "Assets" below)
corepack pnpm dev     # http://localhost:4201
```

That is the whole setup, plus the asset pack: Node 22 (`.nvmrc`) with Corepack, which brings the
pnpm version `package.json` names. Corepack is the one supported way to get
pnpm, so every command here is written `corepack pnpm …`, and no script needs
a `pnpm` on PATH: a script that runs other scripts starts the same pnpm that
started it (`scripts/run-scripts.mjs`). A global install of that pnpm version
works too; drop the `corepack` prefix. This directory is its own pnpm workspace
with its own lockfile. The shared libraries it compiles (`libs/kit`, the
Angular UI kit and auth client, and `libs/pmd-shared`, the API contracts and
capture helpers) are git submodules inside it, read from source; clone
without `--recurse-submodules` and `git submodule update --init` fetches them.
Their URLs in `.gitmodules` are relative, so they come over the same scheme
(HTTPS or SSH) as your clone. A clone from before that change runs
`git submodule sync --recursive` once.
The same commands work where it is developed, as `apps/pmd-online` inside a
larger monorepo.

### Assets

The game's sprites, maps and sounds are not in this repository, and the dev
build does not load them from the project's CDN. `corepack pnpm dev` serves
them from a folder on your machine, at `/assets-local` on the dev server's
own origin (`scripts/dev.mjs`):

- **`assets-local/`** in this directory (gitignored), or anywhere else with
  `PMD_ASSETS_DIR=/path/to/assets corepack pnpm dev`. A symlink works.
- **Where a copy comes from:** the maintainers share a packed copy of the
  full asset tree, the folder layout the game reads (`sprites/`,
  `tilesets/`, `sound/`, `meta/` and the rest). Ask the maintainer for it
  in a direct message, not in an issue or pull request: the pack is shared
  privately, never through GitHub. It is a `pmd-assets-<date>.tar.gz`. Unpack it into
  `assets-local/` (`mkdir -p assets-local && tar -xzf pmd-assets-<date>.tar.gz -C assets-local`;
  `tar` ships with Windows 10 and later, macOS and Linux) and you are done.
  A newer pack replaces it the same way. The credit records for everything in it are in
  `public/asset-attribution/`, and the art and audio keep their own licenses
  ([`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)), so do not
  republish the pack.
- **No folder yet?** The dev server still starts and says so: menus and
  dialogs work, the art does not. Until the CDN stops answering other
  sites, you can borrow it for one browser with
  `http://localhost:4201/?assets=https://assets.tahatime.com` (an empty
  `?assets=` clears it). That is temporary; the CDN is meant for
  pmd-online.com only.

With no server behind `/api`, the dev build plays as a guest. The title
screen and the town load with no error on screen. The dev server answers
`/api` reads with the app's own `index.html` and writes with a 404, the game
takes both as "no server", and the browser console logs the 404. The e2e
build has no server either, and its tests play Tiny Woods and a save that
survives a reload. Zosma does not appear at all, because the dev build sets
no `worldUrl`.

The checks, from this directory:

```bash
corepack pnpm run lint
corepack pnpm run typecheck
corepack pnpm run test         # every unit spec
corepack pnpm run build        # the production build, into dist/apps/pmd-online
corepack pnpm run validate:content
corepack pnpm run e2e:build && (cd e2e && npx playwright test)
```

### The community build (fully offline)

```bash
corepack pnpm run build:community                # into dist/apps/pmd-online-community
npx ng serve --configuration community --port 4201   # or serve it while you work
```

It has no server, sign-in, crash reporting or online play: those features say
they are not available in this build, and the game is saved in the browser.
Sprites, maps and sounds load from `/assets-local` on the same origin, so put
the asset pack ("Assets" above) in `assets-local/` before building (that
folder is gitignored).
`e2e/tests/community-build.spec.ts` plays it with every host but localhost
blocked.

`CLAUDE.md` and `AGENTS.md` are the working notes for contributors, human or
agent: the verification checklist, the shared helpers, and the rules the
specs enforce.

Commits are scanned for secrets with gitleaks: `corepack pnpm install` turns
on the pre-commit hook in `.githooks/`, and `bash scripts/gitleaks/install.sh`
installs the pinned gitleaks it runs (`scripts/gitleaks/pin.env`).

Some data tables (`*.generated.ts`) were generated from community reference
guides. The guides are not in the repository. `docs/faq/README.md` says which
ones they are and how to re-run a generator with your own copy.

## Running your own copy

The production services behind pmd-online.com only work for pmd-online.com.
Sign-in, the server and the world relay refuse every other origin now, and
the asset CDN and crash reporting (our Sentry project) will too once their
own guards land. A copy served from anywhere else cannot use them, even if it
keeps our addresses. Pick one of these:

- **The community build** (above). It needs no server and uses none of ours.
- **Your own services.** Replace every value in the table below in
  `src/environments/environment.prod.ts` (`pnpm run build`), and in
  `src/environments/environment.ts` too if you sign in under
  `pnpm run dev`.

| Setting | Ours | Why it does not work elsewhere | Put instead |
|---|---|---|---|
| `googleClientId` | Our Google OAuth web clients. `environment.ts` and `environment.e2e.ts` share a dev client; the production build has its own. | Google refuses a client ID on an origin missing from that client's authorized JavaScript origins, and our server refuses an ID token sent from an origin it does not list. | The ID of your own OAuth web client from the Google Cloud Console, with your origin as an authorized JavaScript origin. Your server must check ID tokens against it. Leave it empty and sign-in is off. |
| `apiBaseUrl` | `/api`, which on pmd-online.com is proxied to our server. That server is not in this repository. | It sets session cookies for our origin only, and its CORS policy does not list yours. | The base URL of your own server, if you have one that serves the same API. Leave it empty and every online feature (sign-in, cloud saves, friends, the market, rescues, parties, Zosma) says it is not available instead of trying. |
| `sentryDsn`, `sentryTunnel` | Our Sentry project's public DSN, and `/api/pmd/issues`, the tunnel on our server that forwards reports to that project. | Your crashes would land in our issue stream and use up our quota. Sentry's allowed domains and an Origin check on that tunnel are being set to refuse them. | Your own Sentry project's DSN, and a tunnel of your own or `''` to send straight to Sentry. Leave both empty and crash reports stay in the browser console. |
| `worldUrl` | `wss://world.pmd-online.com`, the Zosma relay. Its world list is `GET /worlds` on the same host over https. | The relay refuses a foreign Origin (403), and it admits a player only with a single-use ticket that our server signs for one of our signed-in players. | The address of your own relay. The relay is `apps/pmd-world` in the monorepo, not in this repository, and it needs a server that issues tickets for it. Leave it empty and Zosma does not appear at all. |
| `assetBaseUrl` | `https://assets.tahatime.com`, our asset CDN, in the production and e2e builds. The dev build already uses `/assets-local` ("Assets" above). | It is our bucket and our bandwidth, and it serves third-party art under our name. Requests from pages on other origins are to be blocked. | Your own copy of the asset tree, laid out like the CDN, on a host you control, or `/assets-local` on your own origin as the community build does. If you ship the service worker, update the `cdn-front-door` URLs in `ngsw-config.json` too. |
| `repositoryUrl` | `''` | Not one of our services. | Your fork's https URL, if you want Settings → Credits to link to it. |

Some other pieces are not set in the environment files:

- **The Content Security Policy is not in this repository.** We serve ours as a
  response header from the monorepo's deploy config. Write your own, and
  put your own hosts in its `connect-src`.
- **TURN credentials come from our server** (`GET /api/pmd/turn-credentials`). Your
  server has to hand out credentials for a TURN server of yours, or
  parties form only between players who can reach each other directly.
- **Party signaling uses public Nostr relays that are not ours**
  (`PARTY_SIGNALING_RELAYS` in
  `src/app/features/multiplayer/config/signaling.config.ts`). You may keep
  them or list your own.

The assets carry their own licenses, and some of them forbid commercial use
or grant no license at all. Read [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)
before hosting a copy of any of them.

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
