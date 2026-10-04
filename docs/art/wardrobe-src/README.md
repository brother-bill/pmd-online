# Wardrobe source art (PixelLab, 2026-10-04)

48 accessory pieces generated as 16×16 icons in the style of the dump's item
sprites (`~/pokemon-assets/pipeline/pixellab`, batch `icons_wardrobe_tools`).
They are SOURCE art, not shipped assets: the game draws accessories from the
ASCII `pixels` in `src/app/shared/config/accessories.config.ts` over
`ACCESSORY_PALETTE`, so each piece here is converted into that form (and given
its slot, anchor and per-direction pose) by a ticket, not loaded at runtime.

Names: `Wear_<Piece>.None.png` — hats (Flower_Crown … Leaf_Hat), face
(Round_Glasses … Ski_Goggles, Masquerade, Eyepatch, 3D_Glasses, Snorkel) and
neck/pin (Scarf_Red … Choker, Bowtie_Polka, Medal, Necktie, Flower_Lei,
Clover_Pin, Feather_Pin, Sprout, Cape, Pearl_Necklace, Bell_Collar).
