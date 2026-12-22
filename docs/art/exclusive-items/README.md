# Exclusive item art: the inventory and the files to source

Doc 88 §8 EX-7, step 1 (#7097). The table is
`src/app/shared/config/exclusive-item-art.config.ts`; this page is the list
of files the CDN lacked, and how the table was built. All 46 were exported from
the owner's Explorers of Sky and uploaded on 2026-12-22. Nothing here is
drawn by us: the owner's rule is to follow Explorers of Sky faithfully, and
no placeholder art is made.

## What Explorers of Sky draws

EoS draws every item with one of its 64 item sprites in one of 16 palettes.
Both ids sit in its item table, `BALANCE/item_p.bin`
(`eos-exclusive-item-sprites.generated.ts`, written by
`pnpm run generate:exclusive-item-art` from a local copy; docs/faq/README.md
says where to get it). The art itself is `items.itm.img`, entry 1022 of
`DUNGEON/dungeon.bin`, which SkyTemple reads and exports.

Its 906 exclusive items use 97 (sprite, palette) pairs on 34 sprites, so most
items share a look. Every Dust is one pale blue pouch, every Gem one gold gem,
every Globe one pink orb, and the 94 Scarves share one scarf. Only the Silks
differ by type. "Tinted per type" (doc 88's first sketch of EX-7) is not what
EoS does, so the table does not do it either.

The Fairy family (doc 88 §2.5) follows the same pattern. The Fairy Dust, Gem
and Globe take the shared Dust, Gem and Globe. The Pixie Silk takes the Silk
sprite in EoS palette 14, a magenta no EoS Silk uses, named after PMDO's Fairy
gummi (`Gummi_Magenta`). That makes 98 looks for 910 items.

## How a look gets its key

The CDN's `item/` folder mirrors PMDO's item sprites, `<Shape>_<Tint>.None.png`.
All 286 of them were compared with EoS's 97 looks, pixel for pixel:

- **PMDO's file, where PMDO has the look.** It must be the same sprite (an
  identical outline) in a tint within a mean of 14 per color channel of EoS's
  palette, and no other look may be closer to that file. PMDO's Silks, its
  redraws of EoS's, sit between 5 and 13.5. Twelve files are pixel for pixel
  EoS's. 52 looks are on the CDN this way, and they draw 572 of the 910 items.
- **A new file otherwise**, named in the same pattern: PMDO's word for the
  sprite where PMDO ships it in other tints, else EoS's noun for it, with `_2`
  where PMDO already uses that noun for a different sprite (as PMDO's own
  `Scarf_2`). Those 46 keys were on `PENDING_UPLOAD`
  (`scripts/assets/asset-refs.ts`) until their upload on 2026-12-22 (#7097).
  They draw the
  other 338 items. Nothing draws an exclusive item yet: EX-1 builds the
  registry rows from `exclusiveItemTexture`, and decides what an item shows
  while its file is missing.

PMDO names some EoS sprites differently, so a few keys read oddly. EoS's
Fang is PMDO's `Claw_*` and its Claw is `Fang_*`. Dust is `Sack_*`, Dew is
`Bottle_*`, Card is `Tag_*`, Bow is `Band_*`, the exclusive Scarf is
`Scarf_2_*` and Dress is `Cape_*`. The key is a file name, and the table
records EoS's own noun beside it.

Each look records where its shape and its tint came from:

| Source | Meaning |
|---|---|
| `eos` | EoS's own sprite or palette; PMDO has no file for it |
| `pmdo` | PMDO's file of the same sprite, or of the same sprite and tint |
| `name` | PMDO's Silk in the color EoS's Silk is named for (Red Silk is `Silk_Red`) |
| `addition` | this game's Fairy family; set on the four Fairy rows |

## The file format

Every file, new or old, is the same format:

- **16 × 16 px**, measured from the IHDR header of `item/Scarf_Green.None.png`
  (and `item/Egg_Spotted.None.png` was drawn to 16 × 16 to match). All 286
  PMDO files on the CDN are 16 × 16 (276 RGBA, 10 paletted).
- **PNG, 8-bit RGBA** (color type 6), the background fully transparent.
- **The art is EoS's item sprite in EoS's palette**, the pair in the second
  column below (`<sprite>/<palette>`). SkyTemple's item sprite export gives
  any sprite in any palette.
- Uploaded to the CDN at exactly the key in the first column. Then run
  `pnpm run audit:asset-refs -- --write` and take the key off
  `PENDING_UPLOAD`; the audit fails until both are done.

## The 46 files uploaded on 2026-12-22

Shape and tint are EoS's noun for the sprite and the color word in the key.
"From" is the shape's source, then the tint's.

| Key | EoS sprite/palette | Shape, tint | From | Items | Used by |
|---|---|---|---|---|---|
| `item/Belt_Purple.None.png` | 58/7 | Belt, Purple | pmdo / eos | 1 | Dragon Sash |
| `item/Belt_Red.None.png` | 58/6 | Belt, Red | pmdo / eos | 1 | Dark Choker |
| `item/Bottle_Blue.None.png` | 35/4 | Dew, Blue | pmdo / eos | 1 | Munch-Drool |
| `item/Brooch_Gold.None.png` | 47/3 | Brooch, Gold | eos / eos | 12 | Heart Brooch, Luck Brooch, Trust Brooch, AI Brooch, Spike Brooch, Old Brooch, Eager Brooch, Snow Brooch, Bal-Brooch, Clam-Brooch, Block Brooch, Image Brooch |
| `item/Cape_White.None.png` | 57/2 | Dress, White | pmdo / eos | 1 | Cover Armor |
| `item/Charm_DarkBlue.None.png` | 28/2 | Charm, DarkBlue | eos / eos | 11 | Ivy-Crest, Charme-Crest, Wartor-Crest, Raichu Crest, Quila-Crest, Feral-Crest, Marsh-Crest, Grotle Crest, Monfer-Crest, Prin-Crest, Don-Crest |
| `item/Charm_Gray.None.png` | 28/11 | Charm, Gray | eos / eos | 12 | Venus-Seal, Chariz-Seal, Blasto-Seal, Bayleef Seal, Typhlo-Seal, Scept-Seal, Blazi-Seal, Swamp-Seal, Tort-Seal, Infern-Seal, Empol-Seal, Nine-Seal |
| `item/Charm_Yellow.None.png` | 28/3 | Charm, Yellow | eos / eos | 21 | Volt Charm, Coin Charm, Shiny Charm, Nimble Charm, Tummy Charm, Valor Charm, Steel Charm, Wavy Charm, Evolve Charm, Bouncy Charm, Muscle Charm, Kiss Charm, Jolt Charm, Fount Charm, Stream Charm, Grin Charm, Fall Charm, River Charm, Rouse Charm, Easy Charm, Lucky Charm |
| `item/Crystal_Pink.None.png` | 29/4 | Shard, Pink | pmdo / eos | 1 | Fallen Star |
| `item/Fang_Gray.None.png` | 39/10 | Claw, Gray | pmdo / eos | 3 | Air Blade, Grass Blade, Aqua Blade |
| `item/Hair_Brown.None.png` | 33/1 | Hair, Brown | eos / eos | 12 | Pichu Hair, Pikachu Hair, Raichu Hair, Cynda-Hair, Quila-Hair, Torchic Hair, Delcat-Hair, Chim-Hair, Monfer-Hair, Infern-Hair, Wiggly-Hair, Nine-Hair |
| `item/Hat_Blue.None.png` | 43/0 | Hat, Blue | eos / eos | 3 | Copy Mask, Deceit Mask, Protect Mask |
| `item/Hat_Gold.None.png` | 43/3 | Hat, Gold | eos / eos | 8 | Leafy Hat, Ember Cap, Guard Hat, Slowpoke Hat, Kabuto Hat, King Cap, Kelp Hat, Chilly Hat |
| `item/Hat_Gray.None.png` | 43/11 | Hat, Gray | eos / eos | 4 | Iron Helmet, Crag Helmet, Hard Helmet, Skull Helmet |
| `item/Hat_Yellow.None.png` | 43/13 | Hat, Yellow | eos / eos | 10 | Firm Hat, Diglett Hat, Psyduck Hat, Murkrow Hat, Ludicolo Hat, Seedot Hat, Sensing Hat, Cacturne Hat, Magic Hat, Probo-Hat |
| `item/Heart_2_Pink.None.png` | 42/4 | Heart, Pink | eos / eos | 5 | Fiery Heart, Water Heart, Pure Heart, Volt Heart, Wind Heart |
| `item/Horn_DarkBlue.None.png` | 38/2 | Horn, DarkBlue | eos / eos | 1 | Pierce Drill |
| `item/Horn_Tan.None.png` | 38/8 | Horn, Tan | eos / eos | 2 | Tort-Horn, Empol-Horn |
| `item/Key_LightBlue.None.png` | 16/12 | Key, LightBlue | pmdo / eos | 1 | Mime Key |
| `item/Leaf_Green.None.png` | 41/3 | Leaf, Green | eos / eos | 1 | Lucky Leaf |
| `item/Medal_Gray.None.png` | 6/11 | Medal, Gray | eos / eos | 2 | Heroic Medal, Dream Coin |
| `item/Orb_LightPurple.None.png` | 15/7 | Globe, LightPurple | pmdo / eos | 4 | Typhlo-Gasp, Snorlax Gasp, Drifloo-Gasp, Drifbli-Gasp |
| `item/Rock_2_Blue.None.png` | 49/6 | Rock, Blue | eos / eos | 32 | Blue Jewel, Marine Cache, Grass-Guard, Water-Guard, Blazing Rock, Swirl Rock, Forest Ore, Sprout Rock, Sea Ore, Starry Ore, Moon Rock, Slumber Rock, Buddy Rock, Happy Rock, Ovation Rock, Honey Rock, Calming Rock, Voltaic Rock, Erupt Ore, Vulcan Rock, Surfer Rock, Cheer Rock, Cloud Rock, Endure Rock, Swimmer Rock, Rescue Rock, Cute Ore, Amity Rock, Valiant Rock, Pledge Rock, Waft Rock, Sunset Rock |
| `item/Rock_2_Gold.None.png` | 49/5 | Rock, Gold | eos / eos | 18 | White Gem, Fiery Gem, Aqua Gem, Grass Gem, Thunder Gem, Icy Gem, Fight Gem, Poison Gem, Earth Gem, Sky Gem, Psyche Gem, Guard Gem, Stone Gem, Shadow Gem, Dragon Gem, Dark Gem, Metal Gem, Fairy Gem |
| `item/Rock_2_Purple.None.png` | 49/13 | Rock, Purple | eos / eos | 8 | Purple Jewel, Dawn Jewel, Mud Jewel, Moon Jewel, Dusk Jewel, Ember Jewel, Dragon Jewel, Wave Jewel |
| `item/Rock_2_Red.None.png` | 49/4 | Rock, Red | eos / eos | 7 | Red Jewel, Insight Rock, Ambush Rock, Frozen Ore, Drain Rock, Bulwark Rock, Star Rock |
| `item/Rock_2_White.None.png` | 49/0 | Rock, White | eos / eos | 5 | White Jewel, Hot Pebble, Smile Pebble, Prim Pebble, Mimic Pebble |
| `item/Rock_2_Yellow.None.png` | 49/9 | Rock, Yellow | eos / eos | 1 | Yellow Jewel |
| `item/Scarf_2_Blue.None.png` | 37/0 | Scarf, Blue | pmdo / eos | 27 | Pep Sash, Rock Sash, Ice Sash, Steel Sash, Solar Sash, Storm Sash, Burst Sash, Glare Sash, King Sash, Rugged Sash, Super Sash, Exeggu-Sash, Pinsir Sash, Tempest Sash, Cryptic Sash, Stern Sash, Vigor Sash, Ponder Sash, Carva-Sash, Sooty Sash, Desert Sash, Strong Sash, Cower Sash, Guts Sash, Stench Sash, Builder Sash, Unlucky Sash |
| `item/Seed_Pink.None.png` | 14/4 | Seed, Pink | pmdo / eos | 1 | Cherubi Seed |
| `item/Silk_Clear.None.png` | 40/2 | Silk, Clear | pmdo / eos | 1 | Clear Silk |
| `item/Silk_Magenta.None.png` | 56/14 | Silk, Magenta | pmdo / addition | 1 | Pixie Silk |
| `item/Silk_Violet.None.png` | 56/13 | Silk, Violet | pmdo / eos | 4 | Aqua Mantle, Wish Mantle, Aloft Mantle, Awe Mantle |
| `item/Slab_Yellow.None.png` | 46/9 | Shield, Yellow | pmdo / eos | 1 | Solid Shield |
| `item/Song_Blue.None.png` | 7/0 | Song, Blue | eos / eos | 7 | Lapras Song, Jiggly-Song, Smooch-Song, Jynx Song, Chansey Song, Blissey Song, Phione Song |
| `item/Specs_Gray.None.png` | 13/11 | Specs, Gray | pmdo / eos | 2 | Sunglasses, Red Glasses |
| `item/Tail_Brown.None.png` | 26/1 | Tail, Brown | eos / eos | 3 | Eevee Tail, Riolu Tail, Vulpix Tail |
| `item/Tail_2_White.None.png` | 36/15 | Tail, White | eos / eos | 3 | Plusle Tail, Minun Tail, Wynaut Tail |
| `item/Tooth_White.None.png` | 50/0 | Tooth, White | eos / eos | 3 | Bidoof Tooth, Biba-Tooth, Pachi-Tooth |
| `item/Torc_Blue.None.png` | 54/7 | Torc, Blue | eos / eos | 9 | Power Bangle, Flame Bangle, BubbleBangle, Blast Bangle, Drain Bangle, Swamp Bangle, Volt Bangle, Nice Bangle, Metal Bangle |
| `item/Torc_Gold.None.png` | 54/5 | Torc, Gold | eos / eos | 64 | Plant Torc, Volt Torc, Volcano Torc, Blaze Torc, Marsh Torc, Forest Torc, Friend Torc, Burning Torc, Screw Torc, Fake Torc, Meteor Torc, Pidgeot Torc, Sandy Torc, Impact Torc, Mankey Torc, Predict Torc, Psychic Torc, Victree-Torc, Geodude Torc, Rocky Torc, Magne-Torc, Buddy Torc, Fight Torc, North Torc, Shell-Torc, Marowak Torc, Recover Torc, Ditto Torc, Kabu-Torc, Noctowl Torc, Shine Torc, Cotton Torc, Quag-Torc, Quartz Torc, Horn Torc, Frost Torc, Good Earring, Great Torc, Nose-Torc, Iron Torc, Punish Torc, Thorned Torc, Lunaton-Torc, Claydol Torc, Kecleon Torc, Ominous Torc, Perish Torc, Walrein Torc, Deep Torc, Reli-Torc, Luvdisc Torc, Beldum Torc, Meta-Torc, Regret Torc, Kricke-Torc, Vespi-Torc, Gastro-Torc, Ching-Torc, Mirror Torc, Croa-Torc, Lumi-Torc, Snowy Torc, Rhyperi-Torc, Gallant Torc |
| `item/Torc_Gray.None.png` | 54/0 | Torc, Gray | eos / eos | 2 | Heal Pendant, Pooch-Collar |
| `item/Torc_LightBlue.None.png` | 54/6 | Torc, LightBlue | eos / eos | 2 | Water Float, Float Aid |
| `item/Torc_Red.None.png` | 54/4 | Torc, Red | eos / eos | 3 | Heat Armlet, Red Armlet, Ruin Armlet |
| `item/Torc_Silver.None.png` | 54/10 | Torc, Silver | eos / eos | 14 | Life Ring, Terra Ring, Searing Ring, Ancient Ring, Guard Ring, Comet Ring, Snooze Ring, Cruel Ring, Current Ring, Coal Ring, Draft Ring, Faith Ring, Emit Ring, Ravage Ring |
| `item/Wing_LightBlue.None.png` | 44/12 | Wing, LightBlue | eos / eos | 3 | Scizor Wing, Togetic Wing, Togek-Wing |

## Two ways to source them

- **One file per shape and tint (recommended): 46 files.** 31 are the 15
  shapes PMDO does not have (Brooch, Charm, Hair, Hat, Heart_2, Horn, Leaf,
  Medal, Rock_2, Song, Tail, Tail_2, Tooth, Torc and Wing). 15 are new tints of
  shapes PMDO already ships (`Specs_Gray`, `Seed_Pink`, `Orb_LightPurple`,
  `Key_LightBlue`, `Crystal_Pink`, `Bottle_Blue`, `Scarf_2_Blue`, `Fang_Gray`,
  `Silk_Clear`, `Silk_Violet`, `Silk_Magenta`, `Slab_Yellow`, `Cape_White`,
  `Belt_Red` and `Belt_Purple`). Each is one export of EoS's sprite in EoS's
  palette, uploaded as it is. It matches how every other `item/` key works,
  and the game tints nothing at run time.
- **One base per shape, tints baked offline: 15 bases.** The 31 new-shape
  files would come from 15 base sprites, recolored by a script. The 15 new
  tints of PMDO's shapes would be recolors of the PMDO file already on the
  CDN. The script would need EoS's 16 item palettes committed, and PMDO's
  files are recolored RGBA, not indexed, so a recolor of one would only
  approximate EoS's palette. The CDN would still hold the same 46 files.

Both come from the same place, EoS's item sprite sheet, and an export there
gives any sprite in any palette at no extra cost. So the choice does not
change what the owner has to find, and the first model is the one the table
uses: 46 exports, no baking step, every color EoS's own.

## The files already on the CDN (52)

| Key | EoS sprite/palette | Shape, tint | From | Items |
|---|---|---|---|---|
| `item/Specs_LightBlue.None.png` | 13/12 | Specs, LightBlue | pmdo / pmdo | 2 |
| `item/Specs_Yellow.None.png` | 13/13 | Specs, Yellow | pmdo / pmdo | 1 |
| `item/Orb_Brown.None.png` | 15/1 | Globe, Brown | pmdo / pmdo | 3 |
| `item/Orb_Yellow.None.png` | 15/3 | Globe, Yellow | pmdo / pmdo | 2 |
| `item/Orb_Pink.None.png` | 15/4 | Globe, Pink | pmdo / pmdo | 18 |
| `item/Orb_LightBlue.None.png` | 15/12 | Globe, LightBlue | pmdo / pmdo | 4 |
| `item/Tag_Purple.None.png` | 27/13 | Card, Purple | pmdo / pmdo | 13 |
| `item/Tag_White.None.png` | 27/14 | Card, White | pmdo / pmdo | 78 |
| `item/Crystal_Yellow.None.png` | 29/3 | Shard, Yellow | pmdo / pmdo | 3 |
| `item/Crown_Yellow.None.png` | 31/5 | Crown, Yellow | pmdo / pmdo | 2 |
| `item/Crown_Gray.None.png` | 31/10 | Crown, Gray | pmdo / pmdo | 2 |
| `item/Claw_White.None.png` | 32/0 | Fang, White | pmdo / pmdo | 37 |
| `item/Claw_Gray.None.png` | 32/10 | Fang, Gray | pmdo / pmdo | 2 |
| `item/Sack_LightBlue.None.png` | 34/7 | Dust, LightBlue | pmdo / pmdo | 21 |
| `item/Sack_Gray.None.png` | 34/10 | Dust, Gray | pmdo / pmdo | 1 |
| `item/Bottle_LightBlue.None.png` | 35/3 | Dew, LightBlue | pmdo / pmdo | 4 |
| `item/Bottle_Gray.None.png` | 35/10 | Dew, Gray | pmdo / pmdo | 6 |
| `item/Bottle_DarkBlue.None.png` | 35/12 | Dew, DarkBlue | pmdo / pmdo | 6 |
| `item/Bottle_Purple.None.png` | 35/13 | Dew, Purple | pmdo / pmdo | 1 |
| `item/Scarf_2_Tan.None.png` | 37/3 | Scarf, Tan | pmdo / pmdo | 11 |
| `item/Scarf_2_White.None.png` | 37/11 | Scarf, White | pmdo / pmdo | 10 |
| `item/Scarf_2_LightBlue.None.png` | 37/12 | Scarf, LightBlue | pmdo / pmdo | 94 |
| `item/Scarf_2_Orange.None.png` | 37/14 | Scarf, Orange | pmdo / pmdo | 17 |
| `item/Fang_White.None.png` | 39/0 | Claw, White | pmdo / pmdo | 42 |
| `item/Silk_White.None.png` | 40/0 | Silk, White | pmdo / name | 1 |
| `item/Silk_Gold.None.png` | 40/5 | Silk, Gold | pmdo / name | 1 |
| `item/Silk_Purple.None.png` | 40/8 | Silk, Purple | pmdo / name | 1 |
| `item/Silk_Silver.None.png` | 40/10 | Silk, Silver | pmdo / pmdo | 1 |
| `item/Silk_Black.None.png` | 40/11 | Silk, Black | pmdo / name | 1 |
| `item/Silk_Brown.None.png` | 40/12 | Silk, Brown | pmdo / name | 1 |
| `item/Silk_Sky.None.png` | 40/14 | Silk, Sky | pmdo / name | 1 |
| `item/Slab_Gray.None.png` | 46/10 | Shield, Gray | pmdo / pmdo | 1 |
| `item/Band_Pink.None.png` | 52/4 | Bow, Pink | pmdo / pmdo | 109 |
| `item/Band_Green.None.png` | 52/10 | Bow, Green | pmdo / pmdo | 5 |
| `item/Silk_Red.None.png` | 56/0 | Silk, Red | pmdo / name | 1 |
| `item/Silk_Yellow.None.png` | 56/2 | Silk, Yellow | pmdo / name | 19 |
| `item/Silk_Blue.None.png` | 56/4 | Silk, Blue | pmdo / name | 1 |
| `item/Silk_Green.None.png` | 56/6 | Silk, Green | pmdo / name | 1 |
| `item/Silk_Orange.None.png` | 56/7 | Silk, Orange | pmdo / name | 1 |
| `item/Silk_Grass.None.png` | 56/8 | Silk, Grass | pmdo / name | 1 |
| `item/Silk_Gray.None.png` | 56/10 | Silk, Gray | pmdo / name | 1 |
| `item/Silk_Royal.None.png` | 56/12 | Silk, Royal | pmdo / name | 1 |
| `item/Silk_Pink.None.png` | 56/15 | Silk, Pink | pmdo / name | 1 |
| `item/Cape_Red.None.png` | 57/4 | Dress, Red | pmdo / pmdo | 2 |
| `item/Cape_Gray.None.png` | 57/10 | Dress, Gray | pmdo / pmdo | 7 |
| `item/Cape_Brown.None.png` | 57/12 | Dress, Brown | pmdo / pmdo | 1 |
| `item/Cape_Orange.None.png` | 57/15 | Dress, Orange | pmdo / pmdo | 12 |
| `item/Belt_Brown.None.png` | 58/1 | Belt, Brown | pmdo / pmdo | 13 |
| `item/Belt_LightBlue.None.png` | 58/12 | Belt, LightBlue | pmdo / pmdo | 4 |
| `item/Belt_White.None.png` | 58/15 | Belt, White | pmdo / pmdo | 1 |
| `item/Thorn_Brown.None.png` | 59/1 | Twig, Brown | pmdo / pmdo | 2 |
| `item/Thorn_Green.None.png` | 59/10 | Twig, Green | pmdo / pmdo | 1 |
