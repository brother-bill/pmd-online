# One coordinated pmd-online history scrub

Owner approved 2026-10-13. Operator executes after source font/media changes
land and the combined batch passes. This worker has not rewritten or pushed
history, written the CDN, contacted Audino, or changed visibility.

Freeze pmd-online merges and fleet publication, drain active jobs and preserve
unpublished commits. The freeze spans ref capture through pointer repair and
clone recovery. Keep a private offline mirror with all original objects and
refs, and a second disposable bare clone for the rewrite. Record branch/tag
names and SHAs immediately before the freeze; recheck upstream refs before
publication so no intervening commit gets overwritten. Counts from earlier
handoffs are historical, not the publication inventory.

## Rewrite in the disposable clone only

Capture the checked main SHA/tree and all branch/tag refs outside the clone.
Fetch all heads and tags; never publish `refs/pull/*` or use `push --mirror`.
Inspect historical renames: filter-repo does not follow them. Add additional
historical names to this same invocation if found. Copy the reviewed
`scrub-expressions.txt` out of the working repository first.

```bash
git filter-repo --invert-paths \
  --path-glob 'docs/faq/*.txt' \
  --path scripts/data/pmd-eos-moves.raw.txt \
  --path public/fonts/PKMN-Mystery-Dungeon.ttf \
  --path docs/reference/restaurant-art/source/ \
  --path-glob 'docs/handoffs/2026-09-25-cafe3d-*.png' \
  --replace-text ../scrub-expressions.txt \
  --replace-message ../scrub-expressions.txt
```

The expression file replaces historical password comments by shape, not the
password word everywhere: a global literal replacement would corrupt locale
text. It also removes private home paths. Inspect commit/tag messages
privately for any other occurrences and include precise expressions before
this one pass. Keep today's gate and digest unchanged. Do not rewrite the
superproject history. Keep the new Pixel Operator font/licence, restaurant
pipeline sidecars and all lighting/home-editor evidence.

## Verification before publication

- Map every saved branch/tag tip through `filter-repo/commit-map`; verify
  ref names/counts, tag objects and peeled targets. Record invalidated commit
  and annotated-tag signatures. Retain commit/ref maps privately.
- Scan all rewritten reachable objects and messages for removed paths and
  private values. Check historical renames as well as current names. Avoid
  printing private values into logs. Run `git fsck --full`.
- Rewritten main must have the identical tree to the approved source main:
  the font/media were removed before the scrub, and current public files
  must already be sanitized. A difference is a stop condition to inspect.
- Verify the original mirror independently and prove an old superproject
  gitlink resolves there. The restaurant archive is separately preserved at
  `pokemon-assets/archive/pmd-restaurant-source-20261013` (31 files,
  15,104,577 bytes, operator hash-verified before source deletion).

## Publication and recovery (operator)

Filter-repo removes the remote intentionally. Restore it only in this
**disposable scrub clone**, never in fleet/shared worktrees. Once the frozen
remote inventory still matches the recorded refs, publish all rewritten
heads/tags in one coordinated window:

```bash
git remote add origin https://github.com/brother-bill/pmd-online.git
git push --force origin 'refs/heads/*:refs/heads/*' 'refs/tags/*:refs/tags/*'
```

Repair the superproject's current pmd-online pointer using the commit map in
one normal pointer-bump commit, without rewriting its history. Old gitlinks
still point at old SHAs; document private mirror recovery for historical
checkout, bisect and rollback. Tags keep their names but acquire new object
IDs; verify release attachments still resolve as intended.

Retire old fleet worktrees/clones and re-clone from the rewritten remote.
Do not merge or pull old history into new clones. Export remaining unpublished
work as reviewed patches before retirement and replay onto the new main.
Verify a fresh recursive checkout at the repaired superproject pointer before
unfreezing publication. Keep private backups and maps throughout recovery.

GitHub's read-only PR refs and cached diffs may retain removed material.
Operator prepares the coordinated GitHub Support cleanup request with
old/new commit IDs and affected paths/PRs. Sending it requires the owner's
explicit approval of the exact destination and text; the earlier history-scrub
approval does not authorize external account messages. After an approved
request is sent, verify Support's response and cached views. A force update
alone does not purge those refs. No visibility change is part of this worker's task. Do not delete recovery snapshot refs here.

## External communication safeguard — 2026-10-14

The owner requires approval of the exact destination and text before any
public comment, issue, review, email/social message, licence outreach or
GitHub Support contact from the owner's account. Read-only research and
authorized development PR creation/editing remain allowed. Audino's reply
is recorded in `../../asset-attribution.md`; no public acknowledgement or
new outreach is authorized by this runbook.
