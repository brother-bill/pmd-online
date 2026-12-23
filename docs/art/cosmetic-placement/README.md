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

- `eyewear-six.png` (2026-12-03, the lens cuts): Pikachu, Squirtle, Riolu,
  Phanpy, Eevee and Charmander, two rows each, all eight facings (down
  first, clockwise), wearing only the sunglasses at 3×: the row before the
  lens cuts (the #2148 checkout, its own seats), then after.
- `eyewear-others.png`: every other eyewear piece on Pikachu, one row each,
  after: round, star, heart, goggles, 3D, nerd, masquerade, ski goggles,
  snorkel, X-Ray Specs, Insomniscope, then the monocle and the eyepatch.

The diagonal facings in these sheets' "after" cells are superseded: after
the owner's review of 2026-12-03 glasses on a diagonal draw as before the
placement audit again (hats took their measured seats back on 2026-12-21), which is the "before" cells of `starters-a.png`
and `starters-b.png` (not `eyewear-six.png`, whose before row is #2148's own
seats) (`docs/pokemon-accessories.md`, "Diagonals"). The sides, front and
back are as shown.

Regenerate (the before column drawn by an older checkout):

    git archive <rev> src/app/shared | tar -x -C tmp/legacy
    pnpm run audit:cosmetics -- --sheets docs/art/cosmetic-placement --before tmp/legacy
    pnpm run audit:cosmetics -- --only 0025,0007,0447,0231,0133,0004 --before tmp/legacy \
        --gallery 0025,0007,0447,0231,0133,0004 --before-row --look sunglasses \
        --out docs/art/cosmetic-placement/eyewear-six.png
    pnpm run audit:cosmetics -- --only 0025 --gallery 0025 --look-rows \
        --look round-glasses,star-glasses,heart-glasses,goggles,3d-glasses,nerd-glasses,masquerade,ski-goggles,snorkel,xray-specs-look,insomniscope-look,monocle,eyepatch \
        --out docs/art/cosmetic-placement/eyewear-others.png

These are stills for one review, kept here so the pull request can show them.
They belong in the records with the other captures once it is merged.
