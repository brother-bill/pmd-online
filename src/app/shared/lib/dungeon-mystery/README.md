# dungeon-mystery (vendored, modified)

This folder is a modified copy of **dungeon-mystery** by EpicYoshiMaster, a
TypeScript port of Pokémon Mystery Dungeon: Explorers of Sky's floor generator:
https://github.com/EpicYoshiMaster/dungeon-mystery

dungeon-mystery is licensed under the **GNU General Public License v3**
(https://github.com/EpicYoshiMaster/dungeon-mystery/blob/main/LICENSE; the
same text is the `LICENSE` file at this repository's root). Because this
game includes and builds on it, PMD Online as a whole is distributed under
GPL-3.0 too. See `NOTICE` and `THIRD_PARTY_NOTICES.md` at the root.

Modified by the PMD Online contributors since 2025-01-26 (first import). Since then it
has been seeded from the game's own RNG stream so a party generates the same
floor, and its river and lake amounts scale with dungeon level through
`balance.config`. `git log` on this folder records each change. The upstream commit this copy started from was
not recorded.

Upstream credits its own sources: pmdsky-debug
(https://github.com/UsernameFodder/pmdsky-debug, GPL-3.0), SkyTemple's
dungeon-eos (https://github.com/SkyTemple/dungeon-eos, GPL-3.0) and End45's
map-generation notes.
