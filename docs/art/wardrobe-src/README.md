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

Crafting v2 (2026-11-18) added ten more from the same generator, against the
style references in `docs/art/orders/2026-11-18-crafting-art-order.md`:
Pecha_Scarf, Defense_Scarf, Power_Band, Special_Band, Zinc_Band, XRay_Specs,
Insomniscope (each a held item's look only, so its piece id ends in `-look`),
Guild_Badge, Explorer_Hat and Ribbon_Bow.

The flower crafts (2026-11-18) added Bloom_Crown, a ring of leaves set with
red blooms, crafted from picked flowers. It is a second crown beside
Flower_Crown, which keeps its own look and recipe.
