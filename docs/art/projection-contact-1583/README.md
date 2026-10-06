# Projection contact sheets, before and after #1583 part 3

`pnpm run audit:furniture-projection --only <ids>` against the live CDN on
2026-10-06, before and after the audit's `fix-anchor` verdicts were applied
(doc 56 §1.3, "Applied"). It shows the 16 rows that changed, plus the
Driftwood Table, bench, bed and stove as the non-square rotatable reference.
Those four stop mirroring at rot 1. Their art is the redraw ticket's.

The full sheet is not kept: it is a cache (`node_modules/.cache/projection-contact/`),
and the command regenerates it.

- `before.png`: as shipped by part 2.
- `after.png`: feet, art boxes and the hot spring's 2×1 applied.

## The front-on redraws (#1583, art ticket)

The same command with `--only` set to the 31 redrawn rows
(`docs/art/front-redraw-2026-10-06.json`), before and after the registry
was pointed at their `_Front.None` keys.

- `redraw-before.png`: the old art, with 31 rows marked `new-art`.
- `redraw-after.png`: the redraws. 29 rows are `ok`. The driftwood table and
  the camping tent are still `new-art`, under (e) only: at rot 1 their 2×1
  turns onto 1×2 cells and still draws the 32 px picture.
