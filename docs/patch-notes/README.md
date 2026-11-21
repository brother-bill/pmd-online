# Patch notes — the backfill

Everything in this folder was **written after the fact**, in September 2026,
from the development history: commit messages, merged pull requests, the
dated "Completed" sections of `STATUS.md`, and the design docs and handoffs
those point at. Nobody wrote patch notes while the game was being built, and
the game should not open its patch-notes page on an empty list, so these
reconstruct what a player would have noticed, period by period, from the
first commit (2024-11-25) to the last release before the notes began.

**From the first tagged release onward, GitHub Releases on
`brother-bill/pmd-online` are the source, not this folder.** A release is a
deploy: singularity's **Build Site Images** (`build-sites.yml`,
`site=pmd-online`, dispatched from `main` or a `hotfix/*` branch) cuts the
`YYYY.MM.DD+<sha7>` tag and drafts its GitHub Release
(`scripts/pmd-release.mjs`), and once Flux has rolled the image out,
**Sites Deployed** (`sites-deployed.yml`) publishes the draft, rewritten for
players, as the patch notes. Do not add new notes here — this folder is
finished once it has been published.

The release train this folder was written under (singularity
`guidelines/workflow/release-train.md`, superseded 2026-09-29) is gone:
nothing merges to `develop` (frozen at the tag `archive/develop-final`), and
there is no release PR or `deploy-plan` any more. The periods and
version strings below describe how the backfill was cut, in that train's
terms, and stay as they were.

## What a note is

One markdown file per period, named `<tag>.md`:

```yaml
---
tag: 2026.09.12+ccd41da # the release train's version string
date: 2026-09-12 # the tag's date
pmdSha: 4291691d… # the pmd-online commit the tag is created at
pmdShaBeforeScrub: 6a1f0c2e… # monthly notes only: the same commit before the 2026-10-17 history rewrite, which the tag's sha7 names
singularitySha: ccd41dab… # release notes only
sha7Source: singularity # or pmd-online — see below
period: release # or the month, e.g. 2025-01
previousTag: 2026.09.04+37431dc # the note before; this one covers everything since
title: 'September 12, 2026 — …'
source: backfill
internal: true # optional: engine/infrastructure-only period
short: true # optional: one or two small changes
---
```

The body is player-facing: `## Added` / `## Changed` / `## Fixed`, 80–250
words, no commit hashes, file paths, ticket numbers or internal names.
Periods with nothing a player could see get a short `internal: true` note
instead, and a release that shipped one or two small fixes is marked
`short: true` and says just that — padding it to 80 words would not be
honest.

### The periods

-   **One note per calendar month, 2024-11 through 2026-08**, pinned to the
    last pmd-online commit of the month (by committer date, UTC). Months with
    no commits at all — 2024-12, 2025-03, 2025-04, 2025-10, 2026-04 — have no
    note, because there is nothing to pin one to.
-   **One note per singularity release from 2026-09-04 onward** — the
    `Merge pull request #N from brother-bill/develop` commits on singularity's
    `main` — pinned to the `apps/pmd-online` pointer that commit records. A
    release that did **not** move the pointer shipped no game change, so it
    has no note of its own: its content, if any, is the next note that did
    move it. (The train's own rule for such releases is "delete the draft if
    there is nothing to tell players".) Eight releases fell into that case:
    singularity #145, #153, #190, #205, #208 (same pointer as #143), #258 and
    #260 (as #210), #317 (as #314).
    The August 2026 note covers everything up to the pointer the September
    releases before 2026-09-04 still recorded.
-   **The last note is singularity #409 (2026-09-23).** pmd-online commits
    merged after the pointer it records belong to the next release, whose
    draft the tagger writes (then the release train's, since 2026-09-29 the
    deploy's cut in `build-sites.yml`): it finds the previous release by the
    _singularity_ sha7 in the tag name, so once these tags exist its range
    starts exactly where this folder stops.

### The version string

`YYYY.MM.DD+<sha7>`, exactly the release train's, and still the tag's shape
today (where the sha7 now names the singularity commit being deployed).
For a **release** in this folder, sha7 is
the singularity release commit and the date is its UTC committer date — the
tag the tagger would have produced had it existed. The **monthly** notes
predate the train and have no singularity commit to name, so their sha7 is
the pmd-online commit the note is pinned to, and the date is that commit's;
`sha7Source: pmd-online` records that. The two cannot be confused by the
tagger: it looks a previous release up by _singularity_ sha7, which a
monthly tag never carries.

## Checking the notes

```bash
pnpm run validate:patch-notes   # frontmatter, tags, shas, word counts, vocabulary
pnpm run test:patch-notes       # the same, plus the scripts' own unit tests
```

## Publishing (the owner, once)

Agents hold no GitHub write credential, so publishing is a command for the
owner to run with their own `gh` login, from `apps/pmd-online/`:

```bash
node scripts/patch-notes/publish-backfill.mjs --dry-run   # the plan; creates nothing
node scripts/patch-notes/publish-backfill.mjs             # tag + publish every note
```

Oldest first, for each note it creates the tag at `pmdSha` and a
**published** GitHub Release titled and bodied from the note, with one line
appended saying it was written after the fact. It is idempotent: a tag that
already exists at the same commit is reused, a release that already exists is
skipped (`--update` rewrites it from the note, and publishes it if it was a
draft), and a tag that exists at a _different_ commit is never moved — that
note is reported as a conflict and left alone. "Latest" is only given to the
newest note, and only if no release cut at a deploy has been published yet.

Once they are published, **api-time's healing sync imports them** the same
way it mirrors every published release on pmd-online (keyed by `tag_name`) —
there is nothing else to run.
