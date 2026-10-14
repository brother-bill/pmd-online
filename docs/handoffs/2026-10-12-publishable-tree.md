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
| Pixel Operator font (Jayvee Enaguas / HarvettFox96) | CC0 1.0 Universal; full licence in `public/fonts/LICENSE.txt` | **In the repo**, `public/fonts/`; replaced the FontStruct font on 2026-10-13 |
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

## Approved release work — 2026-10-13 (ticket 2026 / PR851)

The owner approved all six recommended approaches. This supersedes the
prepare-and-park instruction; there is no repeated decision gate.

### Behaviour (decided)

- Keep the production password gate and its digest unchanged. Do not prepare
  a removal or rotation diff. It remains a soft lock, not authentication.
- Replace the FontStruct font with Pixel Operator and validate the actual
  font metrics and dialog/HUD layout before reporting the swap complete.
- Retain credited PMDO art. Prepare the written clarification below; do not
  describe the tooling's MIT licence as a blanket asset licence.
- Fix the asset pipeline's snapshot serialization so the next uploaded
  `meta/versions.lock.json` carries a repository-relative root. The operator
  performs the live CDN write.
- Preserve all restaurant source originals in the asset workspace, verify
  the copies by file name, count and SHA-256, then remove application copies.
  Remove the four obsolete café-3D captures. Retain lighting and home-editor
  evidence, and leave world-map revision evidence alone.
- Prepare one coordinated history rewrite after source changes land. The
  operator performs the rewrite and publication; this job never force-pushes
  history or changes repository visibility.

### Written clarification for Audino (draft, not sent)

We are preparing PMD Online, a non-commercial Pokémon fan game, for public
beta. We retain PMDO and contributor credits and per-file provenance where
available. Could you clarify which DumpAsset/RawAsset assets may be
redistributed and modified outside PMDO, which terms and attribution apply,
and which assets require permission from another contributor or rights
holder? In particular, can you clarify how DumpAsset's Licenses/LICENSE
applies to original art versus resources credited to the original games?

Our affected CDN groups are dungeon tiles, particles, items, backgrounds,
icons, objects and beams; the recorded PMDO-derived menu/fanfare sounds,
menu cursor and border; and district paintings rendered from PMDO ground
maps. The attribution inventory is `public/asset-attribution/`, including
`manual.json`; `spritebot_credits.txt` records artist credits rather than
establishing permission for every world-art file. We would welcome a written
statement we can link beside those credits, including any exceptions.


Current-tree media inventory (job 2921; bytes, not rounded estimates):

| Group | Files | Bytes | Approved disposition |
|---|---:|---:|---|
| Restaurant originals (`docs/reference/restaurant-art/source/*.png`) | 31 | 15,104,577 | Copy and hash-verify externally before deleting application copies |
| Obsolete café captures (`docs/handoffs/2026-09-25-cafe3d-*.png`) | 4 | 228,744 | Remove |
| Lighting evidence (`docs/handoffs/2026-10-06-town-lighting-*.jpg`) | 13 | 4,879,109 | Retain |
| Home-editor evidence (`docs/art/home-editor-declutter-2026-10-07/*.png`) | 14 | 792,518 | Retain |

### Operator history runbook (prepare only)

Do this once, after the source PRs land, in a dedicated disposable mirror of
**pmd-online**, not the superproject or a working checkout. Freeze writes,
record all branch/tag tips and make an offline backup first. Install
`git-filter-repo` and retain its commit map for the superproject pointer
update. The paths below are case-sensitive and include the raw move source:

```bash
git filter-repo --invert-paths \
  --path docs/faq/dungeon-pokemon.txt \
  --path docs/faq/dungeon.txt \
  --path docs/faq/evolution.txt \
  --path 'docs/faq/iq skill.txt' \
  --path docs/faq/learnset-guide.txt \
  --path docs/faq/level-up-stats.txt \
  --path docs/faq/movelist.txt \
  --path docs/faq/recruitment.txt \
  --path docs/faq/sos.txt \
  --path docs/faq/wondermail.txt \
  --path scripts/data/pmd-eos-moves.raw.txt \
  --path public/fonts/PKMN-Mystery-Dungeon.ttf \
  --path docs/reference/restaurant-art/source/ \
  --path-glob 'docs/handoffs/2026-09-25-cafe3d-*.png' \
  --replace-text ../scrub-expressions.txt \
  --replace-message ../scrub-expressions.txt
```

Use the reviewed `docs/reference/history-scrub/scrub-expressions.txt` outside
both repositories. Match historical password comments by shape, never replace
the common password word globally (it also appears in locale text). Inspect
private values and historical renames without printing them in public logs;
add precise expressions/additional paths to this same invocation as needed.
Keep today's gate and digest. The full coordinated backup/ref verification,
publication, pointer repair and clone recovery runbook is now
`docs/reference/history-scrub/README.md`.

Verify the rewritten refs contain none of the removed paths or literal
values, that the current tree still boots with the unchanged gate, and that
all intended branches/tags survived. Compare the rewritten tip tree with the
approved source tree, allowing only the planned scrub. Do not publish until
these checks and the source checks pass.

Publication rewrites commit IDs, invalidates signatures and requires a
coordinated force update of the affected public refs. It is an operator live
repository action; this runbook deliberately does not execute it. Existing
clones, forks, cached PR diffs and platform caches can retain the old data:
rewriting refs alone does not erase those copies. Coordinate platform cleanup
and tell collaborators to re-clone rather than merge old history back.

The superproject stores pmd-online commit IDs as gitlinks. After publication,
map its current gitlink through filter-repo's commit map and commit a normal
pointer bump. Historical superproject gitlinks will still name old IDs; include
that consequence in the coordinated rewrite plan before removing old objects.
Do not independently rewrite superproject history or force-push its refs.

### Recovery and lane limits (job 2921)

Both saved superproject snapshots (jobs 2856 and 2906) contain only the
pmd-online gitlink update to `729f6778b`, already the checked-out app tip.
There are no additional in-lane file edits to restore. Published app commits
are retained. Merging the available `origin/main` (`c56e0f114`) conflicts in
`THIRD_PARTY_NOTICES.md`; the merge was aborted because this job owns only
this handoff and `src/password-gate.ts`. Resolve that conflict in a lane that
owns the notices, retaining the researched DumpAsset licence qualification
and main's newer per-category provenance.

The font swap, asset preservation/removal, pipeline fix and notices edits
remain implementation work outside this lane, rather than completed work.
The asset pipeline workspace is not mounted here. E2E is left to CI.

### Verification (job 2921)

- `pnpm run lint`: passed; 25 ESLint-rule tests passed, zero failed.
- `pnpm run typecheck`: passed for app and spec projects.
- `pnpm run test`: passed, 839 files / 12,426 tests; jsdom emitted canvas
  getContext warnings, with zero failing tests.
- `git diff --check`: passed. E2E left to CI under the fleet exemption.
- Only this handoff changed; the gate implementation and digest are unchanged.

### Source implementation update (job 2928)

Merged current main (`d9dfa0c93`) without rewriting PR851 history, preserving
newer attribution. The CC0 Pixel Operator swap and metrics/layout overrides
are implemented; 31 archived restaurant originals and four obsolete café3d
captures are removed. Lighting/home-editor evidence is retained. Details and
final focused-check results are in `2026-10-13-release-blockers.md`.

The exact lease names `shared/config/credits.generated.ts`, but the actual
generator target is `shared/lib/credits/credits.generated.ts`. Its prepared
patch needs application outside this lane before the credits validator and
combined release checks can pass. The wiki source list still names the old
font; update it in its own lane. External pipeline/CDN writes, Audino contact,
and the single coordinated history publication remain with the operator.
