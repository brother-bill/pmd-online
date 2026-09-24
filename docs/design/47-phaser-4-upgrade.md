# 47 — Phaser 4: what upgrading would cost, and whether to

_Provenance: **written by a fleet job as a proposal**, not by the owner —
architect job #1244 (epic 29, ticket #768), 2026-09-24, from the owner's ask
the same day ("launch an investigative epic for upgrading the Phaser 3 engine
to Phaser 4 for the pmd-online game. It supposedly makes debugging easier in
the long run"). **Investigation only: nothing under `src/` changes in main.**
The measurement branch in §4 was local and is not published (owner's call,
2026-09-24); this document is its record. The calls that are the owner's are
in §10 with a recommendation each; a recommendation is not an approval._

All code references were read on pmd-online main @ `f95f664c` (2026-09-24; singularity @ `ee1533f5`). Phaser
source references are to tag `v4.2.1` of `phaserjs/phaser` unless marked v3
(v3 = the installed `node_modules/phaser` 3.90.0).

---

_(sections being written — see the commits that follow)_
