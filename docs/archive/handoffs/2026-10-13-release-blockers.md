# Public-beta release blockers for the owner — 2026-10-13

## Source implementation — job 2928

All six recommended approaches were approved on 2026-10-13; those decisions
are settled. The source implementation supersedes the historical research below.
Future external messages still require approval of their exact destination and
text under the owner's 2026-10-14 communication safeguard.
Published PR851 history is preserved: merged `origin/main` at
`d9dfa0c93a4d1958fa0cc78fbe877f4c677bc713`, retaining its newer zone,
painting and audio provenance alongside the researched DumpAsset caveat.
The three recovery snapshots contain only already-retained app gitlinks.

### Behavior (decided)

- Production password gate and digest stay unchanged.
- Ship the unmodified CC0 Pixel Operator regular face under the existing
  `Pokemon-MD` family alias. Full license and download/hash provenance ship
  beside it. Remove the FontStruct font from the current tree.
- Actual hhea and OS/2 typo metrics are 1300 / -300 / 72 over 1600,
  with USE_TYPO_METRICS set: **1.045 em**, correcting the earlier candidate
  estimate of 1.0 which omitted line gap. The cmap helper now counts only
  nonzero glyph mappings. Spanish Latin characters are covered.
- Preserve the former cap height with CSS `size-adjust: 88.8888888889%`
  (8/9); actual glyph advances and normal line boxes in the helper account
  for it. Explicit heading, counter, rhythm title, rejoin banner and version-caption
  boxes use 1.045 × 8/9 (0.9288888889). Reserve 34 design px below the main menu for the version
  plate. Below 600 CSS px, the quiz uses 18px authored text for questions
  and answers; the existing magnification floor, 24px tap targets and
  scrolling remain. The arithmetic tests derive these overrides from CSS.
- Retain conservative es/ja fallback heading boxes (emoji/kana still need
  fallback), plus the two existing English annotations for ampersand/em dash.
  The tests pin those exceptions rather than permit new needless markings.
- Remove 31 restaurant originals (15,104,577 bytes), after the operator's
  copy and hash verification at `pokemon-assets/archive/pmd-restaurant-source-20261013`.
  Remove the four obsolete café3d captures (228,744 bytes). Keep all lighting
  and home-editor evidence. Published sheets and pipeline sidecars stay.
- Keep credited PMDO-original graphics under the specific noncommercial
  reuse terms clarified in [Audino's 2026-10-14 reply](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871).
  See `../asset-attribution.md` for the separate Audino, SpriteCollab and
  SilverDeoxys563 terms and the remaining third-party/per-file boundaries.
  This supersedes the pending-clarification status; no contact from this
  reconciliation task.
- The operator installed the repository-relative stamp helper at the actual
  `ingest.sh` staging publication point. The live CDN stamp was normalized to
  `root: "."`; a read-only check on 2026-10-14 confirmed it. The local
  baseline keeps its absolute root. One coordinated history scrub remains
  unfinished; see `../reference/history-scrub/README.md`.

### Operator reconciliation — 2026-10-14

PR851 landed as `bbebe05bf0e02a47c70487274aa22ff02780946c`, including the
actual generated credits at `src/app/shared/lib/credits/credits.generated.ts`
and the Pixel Operator citation in `src/app/features/wiki/wiki.content.ts`.
Job 2928 originally leased the nonexistent `src/app/shared/config/credits.generated.ts`
path; the operator corrected the real source before merge, validated generated
credits, and removed the obsolete credits/wiki patch files. These are completed
source changes, not outstanding patch-application instructions.

PR907 (`29613916a4a3d37b3d084f06dcf13759ab350fff`) recorded
[Audino's dated clarification](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871)
in the attribution and release documentation. Preserve its separate Audino,
SpriteCollab and SilverDeoxys563 terms; it assigns no blanket rights to unrelated
game art or music and does not specify a version for Audino's own CC-BY-NC grant.

The coordinated history scrub and retained-reference cleanup remain operator
work after the final combined gate and a drained fleet/merge-publication freeze.
Keep private backups, prove the rewritten main tree is unchanged, repair the
superproject pointer normally, and verify clone recovery. GitHub Support
submission requires the owner's approval of the exact destination and text;
no Audino reply or acknowledgment is authorized. The owner's deployment and
shared-metadata publication hold remains in force.

### Historical worker validation — job 2928

- Focused run: 58 files / 1,279 tests passed; the scale spec initially had
  a malformed assertion loop, corrected and rerun: 179 tests passed. Total
  final passing focused evidence: 59 files / 1,458 tests. Earlier genuine
  failures (quiz height and page-rail width) were fixed in the shipped styles
  and effective font metrics, without tolerance increases or skipped tests.
- Cached `pnpm run lint`: passed, including 25 ESLint-rule tests. Uncached
  `NODE_OPTIONS=--max-old-space-size=6144 pnpm exec eslint . --no-cache`
  also passed. Its initial run without the script’s heap setting aborted
  with V8 out-of-memory; the correctly bounded rerun completed with exit 0.
  Final changed-file uncached lint passed too.
- Incremental `pnpm run typecheck`: app and spec projects passed after the
  final font/style/spec edits.
- Python pipeline helper: 4 unittest cases passed.
- `pnpm run validate:credits`: FAILED, expected stale unleased runtime target;
  `git apply --check docs/reference/asset-pipeline/credits-generated.patch`
  passed in that worker snapshot. The operator corrected the real generated
  source before PR851 merged; this historical failure is resolved.
- `git diff --check`: passed. Full Angular units/build and browser
layout verification remain the operator's combined-batch gates. The existing
desktop/phone browser probes now explicitly require the Pixel Operator file
to load before measuring layout; they were not run in this fleet worker.

Checked final font/layout input fingerprint (SHA-256 over ordered path, NUL,
bytes, NUL for the font, styles, config/spec, metrics helper and browser probe
in the worker snapshot):
`41e8eb8821c6fabe3cbaf2b309f1b2cb4201249e901fd65346500bfd579c9766`.
No source inputs changed within that worker snapshot after these checks; later
operator fixes and combined-tree validation have their own evidence.

## Historical pre-approval evidence

The following scan records why the approved work was needed. Its original
recommendations and proposed follow-up steps are historical, not new gates.

**Item 1, the production password gate: decided 2026-10-13, it STAYS.** No
diff that removes or rotates it has been prepared, and none is in this
branch. Note for item 5: the gate keeps its digest, and that digest is the
SHA-256 of a dictionary word. Scrubbing the plaintext from history therefore
hides nothing from someone who reads `GATE_HASH` and tries a wordlist. It is
in the scrub because it costs nothing there.

## What this branch commits

- This document. It is the gate text.
- `docs/archive/handoffs/2026-10-13-font-candidate.png`: the font comparison (item 2).
- `docs/reference/asset-pipeline/`: the pipeline fix for item 4, with its tests.
- `docs/reference/history-scrub/scrub-expressions.txt`: the `--replace-text`
  file for item 5.
- `THIRD_PARTY_NOTICES.md`: two rows corrected to match what upstream says
  (item 3's DumpAsset license and item 2's license clauses), and
  `credits.generated.ts` regenerated from it (`validate:credits` passes).

That was the research-only stage; the source implementation above now changes the font and removes approved media.

---

## 2. Font license: recommend REPLACE

**What the file says.** `public/fonts/PKMN-Mystery-Dungeon.ttf`, name table:
copyright "Copyright David Fens 2013", designer "David Fens", description
"“PKMN Mystery Dungeon” was built with FontStruct", license description
"FontStruct Non-Commercial License", license URL empty, designer URL
`http://fontstruct.com/fontstructions/show/877600`. It has 80 glyphs. It
lacks `/ á í ó ú ñ ¿ ¡ × ·`; of the accented letters it has only `é`.

**Which license that is.** It is FontStruct's own EULA, not Creative
Commons. FontStruct's license chart, linked from
<https://fontstruct.com/faq/5/licensing_legal_questions/an_overview_of_licensing>,
gives "FontStruct Non-commercial" a row of its own (redistribute: no;
commercial use: no). The CC BY-NC rows are separate. FontStruct's
announcement of 2013-07-05
(<https://fontstruct.com/news/2013/07/05/new-licensing-options/>): "both
FontStruct licenses prohibit redistribution of the downloads by anyone apart
from the designing FontStructor … people may not … offer your FontStruction
for download from their website without your permission."

The operative text is the *FontStruct Non-Commercial Software End User
License Agreement 1.0*. It was read at <https://fontstruct.com/licenses/demo/8>,
and the §2.3 and §2.6 sentences were re-fetched from that page to check them:

> **2.3** You may not sell, rent, license, sublicense, distribute,
> redistribute, give-away or make available (in any other way) the Font
> Software alone or as part of any collection, product or service to any
> third party.
>
> **2.6** You may not make the Font Software accessible on a web server in
> order to enable a web browser to render the content of Websites using the
> respective Font Software.
>
> **2.2** Neither the Font Software, nor any of its individual components or
> any Work, may be used by You for any form of profit-making or otherwise
> commercial projects, without express prior written permission from the
> Font Designer.

§2.4 also forbids modifying it (no subsetting, no renaming). §3 requires a
public Work to credit the designer, the font's title and its source URI.
There is no share-alike term.

The font's own page (`/fontstructions/show/877600`) and its license page
both redirect to a sign-in, and the Wayback Machine was down (429, then
503). The designer's own note on the page is therefore unread. The font is
dated 2013, after FontStruct introduced this license in July 2013.

**Why replace.** The license forbids the two things the game does. Keeping
the `.ttf` in a public repository breaks §2.3. Serving it from `/fonts/` for
the browser to render breaks §2.6. Moving it to the CDN is still §2.6. Being
non-commercial does not help, and neither does a credit in the notices,
because neither clause depends on them. The GPL is beside the point: the
font was never under it. The only way to keep the font is David Fens's
written permission, and the only contact is the FontStruct profile behind
the sign-in.

**Candidate: Pixel Operator** (regular, `PixelOperator.ttf`, version
2018.10.04-1) by Jayvee Enaguas (HarvettFox96).
- License: **CC0 1.0 Universal**. The bundled `LICENSE.txt` says so, and so
  does the font's name table (ID 13 "Creative Commons Zero (CC0) 1.0").
- Source: <https://www.dafont.com/pixel-operator.font>. The download's sha256
  starts `8d805274eaf2` (full value under "For the follow-up job" below).
- 238 glyphs, including every Latin and Spanish character above.
- The runner-up is Pixelify Sans (OFL 1.1, Google Fonts). It covers the same
  characters but is chunkier, and further from the PMD look.

![Current font vs Pixel Operator](2026-10-13-font-candidate.png)

The picture shows four sample lines in each font, at 32 px and 16 px. Pillow
draws a box where a glyph is missing; in the game, CSS falls back to another
face there instead. So the boxes in the current font's rows are exactly the
characters that already render in a fallback face today. Neither font has
`💰`.

**What a replacement involves (not prepared).** It is not a one-line swap.
Today's line metrics are the current font's: `UI_FONT_LINE_HEIGHT` (0.625)
is that font's `(576+64)/1024`, and Pixel Operator's ratio is
`(1300+300)/1600 = 1.0`. The cap height also differs (9 px against 8 at the
same size). A follow-up job would:
1. Add the file and point the `Pokemon-MD` `@font-face` at it (the family
   name can stay).
2. Re-derive `UI_FONT_LINE_HEIGHT` and `src/testing/ui-font-metrics.ts`.
3. Reconsider the `:lang(es)` fallback-face rule, since Spanish no longer
   needs a fallback face.
4. Re-run the two layout probes in `ui-scale-probe.spec.ts`.
5. Change the font's rows in `THIRD_PARTY_NOTICES.md` and `README.md`.

Removing the old `.ttf` from the tree leaves it in history, so its path goes
into the item 5 rewrite.

## 3. PMDO world art: what was known on 2026-10-13

The following preflight scan and recommendation are retained as dated
research, not the current permission status. [Audino replied on 2026-10-14](https://github.com/audinowho/PMDODump/issues/560#issuecomment-6160797871),
confirming credited noncommercial graphics reuse without individual
recontact and distinguishing his CC-BY-NC maps/setpieces, SpriteCollab's
credited CC-BY-NC custom sprites/portraits, and SilverDeoxys563's prior
credited-use permission. The current distinctions and unresolved per-file
and third-party rights are recorded in `../asset-attribution.md`.

**Upstream, at the commits the CDN stamp pins:**

- **PMDODump** (`6fdf9e26`), [LICENSE](https://github.com/audinowho/PMDODump/blob/6fdf9e260298479a67841440d9a502e2cfe7a8b8/LICENSE):
  MIT, "Copyright (c) Audino 2021". It covers "this software and associated
  documentation files" and names no assets. The README places the repository
  as tooling: "This repository contains only code that builds the data used
  in PMDO … DumpAsset: Contains the full asset data for PMDO. RawAsset:
  Contains unconverted graphics."
- **DumpAsset** (`7e04e2ae`) has no root `LICENSE`, so GitHub's license API
  returns 404. But [`Licenses/LICENSE`](https://github.com/audinowho/DumpAsset/blob/7e04e2aefb582c0936bd1fdaa3d4995b829edf40/Licenses/LICENSE)
  exists, and the 2026-10-12 inventory missed it. It reads: "Pokémon Mystery
  Dungeon: Origins / Software Copyright Audino 2021 / This software is
  provided free of charge, and permission is given to copy, redistribute, or
  modify (including reverse-engineer) its contents. Some assets in the game
  are from other sources; see the credits in the README for more details."
  - `README.txt`'s "[CREDITS AND ATTRIBUTIONS]" says: "For modifications of
    this software, these attributions are not to be removed."
  - It credits Chunsoft (PMD Red/Blue/Time/Darkness/Sky resources);
    Creatures (Ranger: Guardian Signs); Nintendo, Creatures and GAME FREAK
    (Pokémon RSE/DP); Falcom (Zwei!!); Lurils ("custom map edits");
    SilverDeoxys563 (trap graphics); Rao Kurai (custom sprites, music).
  - Its pointer to `sprite_credits.txt` is a 404.
- **RawAsset** (`7ab5fafd`): no LICENSE, COPYING or README at the root. The
  folders the CDN reads (`Tile/`, `TileDtef/`, `Object/`, `Item/`, `Icon/`,
  `BG/`, `Beam/`, `Particle/`) contain only PNGs, with no credits.
  `spritebot_credits.txt` is in both RawAsset (280 lines) and DumpAsset (264
  lines). It is a three-column artist directory with the header
  "Name	Discord	Contact" (first rows: CHUNSOFT, Audino), and contains no
  license text.
- **SpriteCollab's** `spritebot_credits.txt` is different. It opens: "All
  custom graphics not originating from official PMD games are licensed under
  Attribution-NonCommercial 4.0 International". It covers sprites and
  portraits only, not world art.
- **PMDC** is MIT, with no asset terms. The PMDO wiki's
  [Credits](https://wiki.pmdo.pmdcollab.org/Credits) page is empty.
  [Resources for Mods](https://wiki.pmdo.pmdcollab.org/Resources_for_Mods)
  speaks to modders only: "If you use something that wasn't [in PMDO], you
  **must** credit the artist in your mod."
- **Contact.** The only one found is in the credit tables: Audino,
  <https://github.com/audinowho>, plus a Discord user ID. No email address,
  and no statement anywhere about reusing PMDO's art outside PMDO.

So DumpAsset grants reuse of PMDO's "contents", but excludes material "from
other sources", and that includes the Chunsoft tiles. RawAsset, where most
categories come from, grants nothing. And no per-file record separates
PMDO's own art from rips of the games.

**Every CDN category that derives from it:**

| CDN path | Upstream | From PMDO? |
|---|---|---|
| `tilesets/` | RawAsset `TileDtef/` (`genAtlasV2.js`) | Yes |
| `particle/` | RawAsset `Particle/` | Yes |
| `item/` | RawAsset `Item/` | Yes |
| `bg/` | RawAsset `BG/` (25 PNGs, byte-identical) | Yes |
| `icon/` | RawAsset `Icon/` | Yes |
| `objects/` | RawAsset `Object/` (89 PNGs) | Yes |
| `beam/` | RawAsset `Beam/<Name>/` | Yes |
| `feature/district/` | RawAsset `Tile/` paintings + DumpAsset `Data/Ground/*.rsground` (`rsground-to-tiled.py`) | Yes: `north-v3`, `south`, `beach-waves`, `forest`, `canyon`, `cliff`, `snow`, `snow-above`, `garden`, `spring`, `spring-anim`, `cavestop`. Not `restaurant-facade` (operator-generated) |
| `public/maps/*.json` (in the repo, 13 Tiled maps) | Collision, exits, NPCs and props converted from PMDO `.rsground` | Yes (`square.json` is unclear) |
| `ui/Cursor.png` | Byte-identical to DumpAsset `Content/UI/Cursor.png` | Yes |
| `sound/menu/{Select,Confirm,Cancel,Speak}.ogg`, `sound/fanfare/{Item,NewArea}.ogg` | Byte-identical to DumpAsset `Content/Sound/…` | Yes (copies; the underlying author is unknown) |
| `sound/battle/*.ogg` (~759), including the 9 café stand-ins | "PMDODump rip", DumpAsset `Content/Sound/Battle/` | Yes |
| `feature/hub-world/5327.png` (the square), `ui/menu-border/MenuBorder-0.png`, `feature/main-menu/1-6.png`, `feature/personality-quiz/*.png` | Not recorded | Unknown (the square is in PMDO's style) |
| `sprites/`, `portraits/` | SpriteCollab, CC BY-NC 4.0 | No (separate repo and license) |
| `sound/{explorers_of_sky,rescue_team_dx,blue_rescue_team}/`, quiz music | Soundtrack rips | No (the games' rights holders) |

Sources: `docs/asset-pipeline.md:17-23`, `public/asset-attribution/manual.json`
(entries `feature/district/*`, `ui/Cursor.png`, `sound/*`),
`public/asset-attribution/audio.json`, `docs/design/32-town-districts.md:36-65`,
`docs/design/33-the-west.md:25-45`.

**Unknowns.**
- Whether DumpAsset's grant reaches RawAsset's art at all.
- Which RawAsset tiles and objects are PMDO-original and which are rips.
- Who made `5327.png`, `MenuBorder-0.png`, the menu and quiz paintings, and
  the menu theme.
- Whether the "dirty" PMDODump and RawAsset checkouts the stamp records
  changed any shipped art.

**Recommendation: accept the risk and ask.** Treat PMDO's art as the
SpriteCollab art is already treated: credited, non-commercial, removable on
request. And ask Audino (GitHub, or the PMDO Discord) in writing whether
PMDO's art may be reused in a non-commercial fan game, and which of it is
theirs to grant. The alternative is to hold the beta until an answer comes,
and nothing promises one. The notices now state the DumpAsset grant
accurately (it had said there was no license file).

## 4. The CDN stamp's absolute `root`: fix prepared

`https://assets.tahatime.com/meta/versions.lock.json` still serves
`"root": "/home/<owner>/pokemon-assets"`. It is the only absolute path in the
file, and the rest is identical to the copy the game ships. `snapshot.py` is
not on the fleet box, so the fix is kept in this repo for the operator to
copy into the pipeline: `docs/reference/asset-pipeline/repo_relative.py`.
- It is the Python twin of `scripts/assets/repo-relative.ts`. `root` becomes
  `.`, paths under it lose the prefix, and any other absolute path raises an
  error.
- 4 unittest cases (`python3 -m unittest discover -s docs/reference/asset-pipeline`).
- Fed today's live stamp, its output is **byte-identical** to
  `public/asset-attribution/versions.lock.json`.
- That folder's `README.md` has the hook for `snapshot.py`. Only the
  `staging/meta/` copy is filtered; the local baseline keeps its absolute
  path. It also has a one-command fix for the live file that needs no asset
  re-upload.

That command is a write to the production bucket plus a cache purge, so it
waits for the owner. Without it, the path stays live until the next upload.

## 5. History scrub: command prepared, NOT run

**What history holds** (in `brother-bill/pmd-online`, which is private and
has 0 forks):

| What | Paths | Commits |
|---|---|---|
| GameFAQs guides (8.8 MB) | `docs/faq/{dungeon-pokemon,dungeon,evolution,iq skill,learnset-guide,level-up-stats,movelist,recruitment,sos,wondermail}.txt` | Added in early history, deleted in `7bfa5c85` |
| Hand-pasted move reference | `scripts/data/pmd-eos-moves.raw.txt` | Deleted in `7bfa5c85` |
| The gate password in plaintext | Two comment lines, in `src/password-gate.ts` and `src/password-gate.spec.ts` | `1254b263` (2026-07-23) to `7bfa5c85` |
| The owner's machine path `/home/<owner>/pokemon-assets` | `public/asset-attribution/versions.lock.json` (`dd90c6c7`), `docs/reference/restaurant-art/pipeline/{pixelize,sheet}.patch` headers (`07957b37`) | Cleaned in `7bfa5c85` |
| The owner's memory folder `-home-<owner>-singularity/memory/` | One handoff (`22cfcc29`) | Cleaned in `7bfa5c85` |

The password is a common English word that also appears throughout
`public/i18n/*.json`. So the scrub rewrites the two comment lines by their
shape and never touches the word itself.
`docs/reference/history-scrub/scrub-expressions.txt` names neither the
password nor the user name. The `/home/someone/` and `/home/gallery/`
strings in specs and a projectpokemon URL are left alone.

**The command** (the operator runs it; git ≥ 2.36 and `pip install git-filter-repo`):

```bash
# 0. Freeze pmd-online: pause the fleet runner and merges until step 5.
# 1. An untouched backup, kept private: it is what old superproject pointers resolve to.
git clone --mirror https://github.com/brother-bill/pmd-online.git pmd-online-pre-scrub.git
# 2. A working copy holding branches and tags only (no refs/pull/*, which cannot be pushed).
git clone --bare https://github.com/brother-bill/pmd-online.git pmd-online-scrub.git
cd pmd-online-scrub.git
git fetch origin '+refs/heads/*:refs/heads/*' '+refs/tags/*:refs/tags/*'
# 3. Rewrite. Add a --path line for anything items 2 and 6 decide to drop (see below).
git filter-repo \
  --invert-paths \
  --path-glob 'docs/faq/*.txt' \
  --path scripts/data/pmd-eos-moves.raw.txt \
  --path public/fonts/PKMN-Mystery-Dungeon.ttf \
  --path docs/reference/restaurant-art/source/ \
  --path-glob 'docs/handoffs/2026-09-25-cafe3d-*.png' \
  --replace-text <path-to>/docs/reference/history-scrub/scrub-expressions.txt
# 4. Verify: every line prints 0, and the tip tree equals today's main.
git log --all --format= --name-only | grep -cE '^docs/faq/.*\.txt$|pmd-eos-moves\.raw\.txt'
git log --all -p | grep -E '/home/[a-z]+/pokemon-assets|-home-[a-z]+-singularity' | grep -vc '/home/someone/'
git log --all -p | grep -cE 'SHA-256 of the current password \("|// "[a-z]+" — update this hash'
# 5. Publish (filter-repo removed the remote on purpose). NOT --mirror.
git remote add origin https://github.com/brother-bill/pmd-online.git
git push --force origin 'refs/heads/*:refs/heads/*' 'refs/tags/*:refs/tags/*'
# 6. The new main for the superproject's pointer:
awk -v old="$(git -C ../pmd-online-pre-scrub.git rev-parse main)" '$1==old {print $2}' filter-repo/commit-map
```

**Dry run (2026-10-13, on a local bare clone, nothing pushed):**
- Ran in 10 s.
- 2,420 of 2,556 commits got new SHAs: in effect, all of them.
- Step 4's three checks each printed 0. (`/home/someone/` is the specs' placeholder.)
- The rewritten `main`'s tree is **byte-identical** to the live `main`
  (`c98f2ff1`).
- The pack went from 72.9 to 71.5 MiB. The guides compress well, so the
  rewrite cleans the repo but does not slim it.

**Consequences:**
- **Every SHA changes.** All 565 branches and 71 tags are force-pushed.
  - The tags keep their names (`YYYY.MM.DD+<superproject sha7>`), and the
    GitHub Releases follow the names.
  - Most branches are stale `fleet/*`. Deleting the merged ones before step 2
    shrinks what is exposed and what has to be pushed.
- **`refs/pull/*` cannot be rewritten.** GitHub holds 852 of them, read-only.
  They keep the old commits, and so the guides, the password and the path,
  reachable on github.com, including once the repo is public.
  - Removing them takes a request to GitHub Support (their "remove sensitive
    data" process purges PR refs and cached views) before visibility is
    flipped.
  - The other route is to push the rewritten history to a NEW repository and
    make that one public. That costs the issues, PRs, releases, webhooks,
    settings and the repo-scoped tokens, and every URL that names the repo.
  - Recommendation: rewrite in place plus a Support request.
- **Superproject.** 556 superproject commits record a pmd-online gitlink, and
  after the rewrite none of them exists on GitHub. So `git submodule update`
  fails ("not our ref") on any superproject commit older than the rewrite.
  - That breaks a rollback deploy, `git bisect` across the boundary, and old
    worktrees.
  - The deploy workflow's tag lookup (`deploy-sites.yml`, "Look up the
    pmd-online release tag") warns "tag disagrees with the pointer" if an old
    superproject commit is redeployed.
  - Going forward, ONE pointer-bump commit to the step-6 SHA is enough. The
    superproject's own history is NOT rewritten: that would be a second
    force-push, of the monorepo.
  - The private `pmd-online-pre-scrub` mirror is how old pointers stay
    resolvable: point a checkout's submodule URL at it.
- **Every existing clone is stale:** fleet worktrees, the operator's
  checkouts, and the 71 local `refs/fleet/unsaved/*`. Open PRs need
  rebasing onto the new `main`. Re-clone everything; a pull mixes the two
  histories back together.
- **Not covered:** commit metadata. Commits carry the author's personal email
  address, and the scrub does not touch it. Adding `--mailmap <file>` in step
  3 would rewrite it in the same pass, if wanted.

**Recommendation:** run it ONCE, after items 2 and 6 are decided, so the old
font and any dropped media go into the same rewrite (`--path
public/fonts/PKMN-Mystery-Dungeon.ttf`, `--path docs/reference/restaurant-art/source`,
…). A second rewrite repeats every consequence above.

## 6. Unreferenced media in `docs/`: 19.6 MB in 54 files

These are the files whose name appears in no text file in the repository
(re-checked today). The four `world-map-art` revision backdrops on
2026-10-12's list are now named by a file, so they are dropped from it, and
eight of the home-editor captures are named in their README.

| Files | Count | Size | What they are | Suggest |
|---|---|---|---|---|
| `docs/reference/restaurant-art/source/*.png` | 31 | 14.40 MB | Imagegen originals of the café furniture. Largest: `facade-v1.png` 1.78 MB, `chair-wood-v1.png` 0.96, `plate-stack-v1.png` 0.85, `plate-dirty-v1.png` 0.80, `plate-clean-v1.png` 0.76, `stove-strip-v2.png` 0.71, `stove-strip-v1.png` 0.66, `chopping-board-v1.png` 0.64, `juice-press-v1.png` 0.60, `serving-pass-v1.png` 0.58; the rest 0.16–0.51 each. The published sheets are on the CDN; the README says only "`source/` preserves the originals" | Drop (or move to the asset workspace) |
| `docs/handoffs/2026-10-06-town-lighting-*.jpg` | 13 | 4.65 MB | Night-lighting evidence, named only by a glob in `2026-10-06-town-lighting.md` | Keep |
| `docs/art/home-editor-declutter-2026-10-07/{after-*-controls-*,after-*-first-visit}.png` | 6 | 0.33 MB | Captures beside the 8 the README names | Keep |
| `docs/handoffs/2026-09-25-cafe3d-{front,side}-{day,night}.png` | 4 | 0.22 MB | Captures of the 3D café, removed in #719 | Drop |

Dropping a file from the tree does not shrink a clone; only the item 5
rewrite does.

## Recorded candidate download

- Pixel Operator: <https://www.dafont.com/pixel-operator.font>
  (`dl.dafont.com/dl/?f=pixel_operator`), `PixelOperator.ttf`, sha256
  `8d805274eaf227855147153182a96a86ff395ddbc7d2d378095af8831b764a3e`.
