# Making the tree publishable — 2026-10-12

Job: before `brother-bill/pmd-online` goes public, give the tree a README,
licence and notices, and remove third-party guide text, the plaintext gate
password and the owner's machine paths. History is left alone; a separate
operator tool rewrites it.

## What changed

- **Third-party text out.** `docs/faq/*.txt` (ten GameFAQs guides, 8.8 MB,
  with authors' names and emails; `wondermail.txt` forbids reproduction) and
  `scripts/data/pmd-eos-moves.raw.txt` (a hand-pasted web reference) are
  deleted. `docs/faq/` is gitignored apart from its new `README.md`, which
  lists every guide: file name, title, version, author, and the generator
  that reads it. Contact details are left out.
- **Generators read a local copy.** `scripts/faq-source.ts` resolves a guide
  from `docs/faq/` or `$PMD_FAQ_DIR`, and fails with a message saying how to
  get one. All six generators (`recruit`, `iq`, `learnset`, `evolution`,
  `move`, `spawn-tables`) use it. They were re-run with the deleted files
  supplied through `PMD_FAQ_DIR`, and the output was **byte-identical**. The
  one exception is the move table's header line, which now names
  `docs/faq/pmd-eos-moves.raw.txt` (the raw file moved there with the guides).
- **No plaintext password.** The gate's doc comment and its spec named the
  password. Both now say it is written nowhere. The SHA-256 digest is
  unchanged.
- **No owner paths.** `generate-asset-attribution.ts` now passes the CDN
  stamp through `scripts/assets/repo-relative.ts`. `root` becomes `.`, paths
  under it lose the prefix, and any other absolute path fails the capture.
  That has a node:test spec. `public/asset-attribution/versions.lock.json`
  was regenerated from the live CDN stamp, which was byte-equal to the
  committed copy, through that function: only `root` changed.
  `src/public-files.spec.ts` fails on any absolute filesystem path in
  `public/`. I put the old `/home/...` root back temporarily and the spec
  failed on it. Also fixed: the two `docs/reference/restaurant-art/pipeline/*.patch`
  headers (`a/`/`b/` paths now), and one handoff that named the owner's
  memory folder.
- **Licence files.** `LICENSE` (GPL-3.0 text from gnu.org), `NOTICE`,
  `THIRD_PARTY_NOTICES.md`, `README.md`, and `"license": "GPL-3.0-only"` in
  `package.json`. The `dungeon-mystery/README.md` now carries the GPL
  modification notice (§5a). The wiki's credits section names every guide
  author and dungeon-mystery, and cites `docs/faq/README.md` and
  `THIRD_PARTY_NOTICES.md` as its sources.

## Licence inventory (read from each upstream, 2026-10-12)

| Upstream | Licence | How it is used |
|---|---|---|
| EpicYoshiMaster/dungeon-mystery | GPL-3.0 | **Code**, vendored and modified (`shared/lib/dungeon-mystery/`) |
| EpicYoshiMaster/pokemon-dungeoneer | GPL-3.0 | Thanked. No code is included |
| UsernameFodder/pmdsky-debug, SkyTemple/dungeon-eos | GPL-3.0 | dungeon-mystery's own sources |
| PMDCollab/SpriteCollab | CC BY-NC 4.0 | Sprites and portraits (CDN) |
| audinowho/PMDODump | MIT (tooling) | Pipeline source |
| audinowho/DumpAsset, PMDCollab/RawAsset | **No licence file** | World art, some SFX (CDN) |
| RogueCollab/RogueEssence, PMDCollab/PMDC | MIT | Not used. Only PMDO's assets are |
| pkmn/ps, smogon/damage-calc, smogon/pokemon-showdown | MIT | npm |
| Angular, NgRx, ngx-translate, Phaser, three, Trystero, Sentry | MIT | npm |
| RxDB, RxJS, posthog-js | Apache-2.0 | npm |
| PKMN Mystery Dungeon font (David Fens) | FontStruct Non-Commercial License (from the font's metadata) | **In the repo**, `public/fonts/` |
| Soundtrack | Rights holders. No licence | CDN |

## Behaviour (decided)

- **GPL-3.0-only, not MIT.** The owner's rule: MIT, unless an upstream whose
  CODE we incorporate is copyleft. dungeon-mystery is GPL-3.0, and about 6.9k
  lines of it ship in the game bundle. I chose "-only" rather than
  "-or-later" because upstream names version 3 and does not say "or later".
- The guides are **not** replaced with summaries. The generated tables are
  facts (rates, PP, learnsets) and stay. The 464 move descriptions read as
  the original game's own text, so they stay too, labelled in
  THIRD_PARTY_NOTICES as the rights holders' and outside the GPL grant.
- Code comments and design docs that cite `docs/faq/<file>:<line>` were left
  as they are. They now point at a local copy that `docs/faq/README.md`
  identifies. Rewriting ~40 citations would not have made them more useful.
- The copyright line reads "the PMD Online contributors", so no personal
  name goes into the public tree.
- The README sends rights holders to GitHub issues, or the owner's GitHub
  profile for a private request. The tree records no other contact.

## Questions for the owner

1. **The gate password.** The committed digest is SHA-256 of a dictionary
   word, so anyone reading the public source recovers it in seconds. Rotate
   it before the repo goes public, or drop the gate. (Rotating is a
   credential action, so I left it alone.)
2. **The font.** `public/fonts/PKMN-Mystery-Dungeon.ttf` is in the tree under
   the "FontStruct Non-Commercial License", whose redistribution terms I could
   not read: FontStruct's page requires sign-in. Keep it in the public repo,
   or serve it from the CDN like the other assets?
3. **DumpAsset / RawAsset have no licence file.** By default that means no
   reuse licence for PMDO's world art. Ask Audino / PMDCollab for terms, or
   accept the risk as for the rest of the fan-asset stack?
4. **A private rights-holder contact** (an email address) for the README, if
   you want one in public.
5. **The live CDN stamp** (`assets.tahatime.com/meta/versions.lock.json`)
   still serves the absolute `root`. Fixing it is a change to the asset
   pipeline's upload, outside this repo. Proposed as a ticket.

## Not done here

- History is unchanged. The deleted guides and the old path are still in
  past commits, for the operator's history tool.
- Screenshots in `docs/` show Pokémon art. They are listed in
  THIRD_PARTY_NOTICES, not removed.
