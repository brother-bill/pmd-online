# Cosmetics placement audit: contact sheets (2026-12-02)

The before and after sheets for the owner's review of the placement audit
(`scripts/audit-cosmetic-placement.ts`). Every cell is the body's Idle frame 0
wearing the top hat and the sunglasses, at 2× (one art pixel is two).

- `worst-20.png`: the twenty species whose default seat missed furthest, one
  case each, in two columns of ten. Each column pair is before | after.
  `worst-20.txt` names them in order, with the miss before and after.
- `starters-a.png`, `starters-b.png`: every partner candidate in all eight
  facings (down first, clockwise), before on the left of the bar and after on
  the right. `starters.txt` names the rows.

Regenerate (the before column drawn by an older checkout):

    git archive <rev> src/app/shared | tar -x -C tmp/legacy
    pnpm run audit:cosmetics -- --sheets docs/art/cosmetic-placement --before tmp/legacy

These are stills for one review, kept here so the pull request can show them.
They belong in the records with the other captures once it is merged.
