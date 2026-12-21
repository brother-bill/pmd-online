import PERSPECTIVE_BASELINE from '../../../../docs/art/perspective-redraw-2026-10/acceptance/baseline-registry.json';
import PERSPECTIVE_PICKS from '../../../../docs/art/perspective-redraw-2026-10/shortlist.json';
import { BALANCE } from './balance.config';
import {
    FURNITURE_REGISTRY,
    PERCH_ROW_IDS,
    allowedRotations,
    furniturePrice,
    getFurnitureDef,
    nextRotation,
    rotatedFootprint,
} from './furniture-registry';
import { ITEM_REGISTRY } from './item-registry';
import {
    MAX_SWATCH_FPS,
    SWATCH_LIST,
    isSheetSwatch,
    swatchForRef,
    swatchRef,
    unlockedSwatches,
} from './swatch-registry';
import type { SwatchDef } from './swatch-registry';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import { WARES_ART_CATEGORIES, waresCategory } from './shops/shop.config';
import { CRAFT_STATIONS } from './craft-recipes.config';
import NEW_FURNITURE from '../../../../docs/art/new-furniture-2026-10-04.json';
import NEW_FURNITURE_B from '../../../../docs/art/new-furniture-2026-10-04-b.json';
import PROJECTION_AUDIT from '../../../../docs/art/furniture-projection-audit.json';
import OBJECTS_MANIFEST from '../../../testing/fixtures/objects-manifest.json';
import { artSize, propDrawBox, shadowBox, turnedFrame } from '../lib/home-draw/furniture-draw';
import { furniture3dKind, turnaroundFrame } from '../lib/home-layout/furniture-3d-kind';
import { surfaceSlotsOf } from '../lib/home-layout/placement';
import { isGardenPiece } from '../lib/home-snapshot/placement-pose';
import { roomModelId } from './model-registry';
import { JUDGED_SIDE_FACE, isBoxCandidate } from '../../features/home/lib/projection-audit';
import { FRONT_REDRAWS, landedArt, shippedFrontRedraw } from '../../../testing/front-redraw';
import { CRAFTING_V2_PIECES, STARTER_TENT_IDS } from '../../../testing/crafting-v2-art';
import { WEEDS_CLOVER_FURNITURE_ID, WEEDS_FURNITURE_ID } from './flower-genetics';

describe('furniture registry (doc 22 §5.1/§8)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    it('carries the launch catalogue of ~40 placeable pieces', () => {
        expect(all.length).toBeGreaterThanOrEqual(40);
    });

    it('ships the six real CDN props with a baseTexture and no placeholder flag', () => {
        for (const id of ['chest', 'sign', 'pot', 'tent', 'fence', 'campfire']) {
            const def = getFurnitureDef(id);
            expect(def, `${id} missing`).toBeDefined();
            expect(def!.placeholder).toBeUndefined();
            expect(def!.baseTexture).not.toBe('');
        }
    });

    it('gives every art-less row an empty baseTexture so the audit skips it', () => {
        for (const def of all) {
            if (def.placeholder) expect(def.baseTexture, def.id).toBe('');
            else expect(def.baseTexture, def.id).not.toBe('');
        }
    });

    it('keys ids, names and footprints consistently', () => {
        for (const [key, def] of Object.entries(FURNITURE_REGISTRY)) {
            expect(def.id).toBe(key);
            expect(def.nameKey).toBe(`story.home.furniture.${key}`);
            expect(def.label.length).toBeGreaterThan(0);
            expect(def.footprint.w).toBeGreaterThan(0);
            expect(def.footprint.h).toBeGreaterThan(0);
        }
    });

    it('prices every piece from a BALANCE band', () => {
        for (const def of all) {
            const { buy, sell } = furniturePrice(def);
            expect(buy).toBe(BALANCE.furniturePriceBand[def.size].buy);
            expect(sell).toBe(BALANCE.furniturePriceBand[def.size].sell);
            expect(buy).toBeGreaterThan(sell);
        }
    });

    it('makes every piece an unstackable furniture-category ItemDef', () => {
        for (const def of all) {
            const item = ITEM_REGISTRY[def.id];
            expect(item, `${def.id} has no ItemDef`).toBeDefined();
            expect(item.category).toBe('furniture');
            expect(item.stackable).toBe(false);
            expect(item.effect.kind).toBe('none');
        }
    });

    it('keeps furniture RARE in floor loot even when it is a common shop row', () => {
        for (const def of all) {
            if (!def.floorLoot) continue;
            expect(def.lootWeight, `${def.id} needs a lootWeight`).toBeDefined();
            expect(def.lootWeight!).toBeLessThan(def.shopWeight);
        }
    });

    it('rotates footprints on the odd quarter-turns only', () => {
        const bed = getFurnitureDef('bed')!;
        expect(rotatedFootprint(bed, 0)).toEqual({ w: 2, h: 3 });
        expect(rotatedFootprint(bed, 1)).toEqual({ w: 3, h: 2 });
        expect(rotatedFootprint(bed, 2)).toEqual({ w: 2, h: 3 });
        expect(rotatedFootprint(bed, 3)).toEqual({ w: 3, h: 2 });
    });

    it('cycles rotation only through the orientations a piece actually has', () => {
        const lamp = getFurnitureDef('lamp')!; // rotations: 1
        expect(allowedRotations(lamp)).toEqual([0]);
        expect(nextRotation(lamp, 0)).toBe(0);

        const pot = getFurnitureDef('pot')!; // rotations: 2
        expect(allowedRotations(pot)).toEqual([0, 1]);
        expect(nextRotation(pot, 1)).toBe(0);

        const bed = getFurnitureDef('bed')!; // rotations: 4
        expect(allowedRotations(bed)).toEqual([0, 1, 2, 3]);
        expect(nextRotation(bed, 3)).toBe(0);
    });

    it('unlocks the dump stills and the three statues as real art (doc 31 D1)', () => {
        // 50 at D1 (6 originals + 10 flower strips + 34 unlocked), the three
        // D3 carpets, and D4's five Wild flower variants (doc 31 §2.1) —
        // every one of them real art on the CDN.
        // Doc 42's café batch adds eight more: seven stills (September 25)
        // and the animated `stove` strip. On 2026-10-04 thirty placeholders
        // (weeds among them) got PixelLab art, and later that day rug_long
        // did too, with the 122-piece collection beside it — leaving
        // floor_tiles as the only labelled primitive until its own art
        // landed on 2026-11-18, which left none. The second batch's
        // eighteen (dolls, bathroom, kitchen and three large pieces) followed,
        // and the seven crafting stations of doc 53 §4 (2026-10-05), then the
        // thirteen pieces they make (doc 53 §10). Doc 58's Reviver crop bed
        // (H58-G1) now uses its landed crop sprite (H58-GA). Crafting v2
        // (2026-11-18) added the art order's 33 pieces, the sixteen starter
        // tents, the juice press and the signal tile. The flower art order
        // (2026-11-18) added the twelve new breeds' 36 beds, and the flower
        // crafts their two bouquets, two wreaths and the clover weeds. The
        // Hearthside Kitchen set (2026-11-24) added its fourteen NEW rows,
        // the Brookstone Washroom set its ten, the Chartroom Study set its eight,
        // the Snug Burrow set its ten and the Emberglow Parlor set its nine.
        // Doc 30 A6's last two strips added the two diaries and the snowy
        // assembly post (2026-12-21).
        const real = all.filter(def => !def.placeholder);
        expect(real.length).toBe(405);
        expect(all.filter(def => def.placeholder).map(def => def.id)).toEqual([]);
        for (const id of [
            'flowerpot_pink', 'flowerpot_white', 'hedge',
            'stump_chair', 'stump_chair_indoors', 'stump_table', 'stump_table_indoors',
            'logs_small', 'logs_large', 'logs_stacked', 'trunk_small', 'trunk_large',
            'tree_town', 'berry_basket_blue', 'berry_basket_red',
            'block_blank', 'block_guild', 'block_vault', 'chest_open', 'storage_box',
            'mission_board', 'sign_crossroads', 'tent_plain', 'house_normal',
            'fairy_ring', 'tile_compass', 'tile_rescue', 'tile_reset', 'tile_shop',
            'tile_switch', 'tile_wonder',
            'statue_guild', 'statue_dungeon', 'statue_friend',
        ]) {
            const def = getFurnitureDef(id);
            expect(def, `${id} missing`).toBeDefined();
            expect(def!.placeholder, id).toBeUndefined();
            expect(def!.baseTexture, id).not.toBe('');
            // Still squares, not strips — `prop()`, never `animatedProp()`.
            expect(def!.animated, id).toBeUndefined();
        }
    });

    it('keeps the real Reviver crop bed craft-only and waterable in the yard', () => {
        const def = getFurnitureDef('crop_bed_reviver')!;
        expect(def).toMatchObject({
            baseTexture: 'Crop_Reviver.None', art: { w: 16, h: 16 },
            footprint: { w: 1, h: 1 }, layer: 'floor', rotations: 1,
            walkable: true, interact: 'water', outdoors: true, yardOnly: true,
            category: 'plants', source: 'craft', shopWeight: 0,
            itemTexture: 'Seed_Yellow.None', size: 'medium',
        });
        expect(def.placeholder).toBeUndefined();
        expect(def.feet ?? 0).toBe(0);
        expect(furniturePrice(def).sell).toBe(210);
        expect(furniture3dKind(def)).toBe('floor-decal');
        const audit = PROJECTION_AUDIT.rows.find(row => row.id === def.id)!;
        expect(audit.frame).toEqual({ w: 24, h: 24 });
        expect(audit.verdict.kind).toBe('ok');
    });

    it('keeps every footprint inside the 4×3 ceiling doc 31 §3 states', () => {
        // The yard is 8×4 and the smallest room 8×6, so a piece wider than
        // this places nowhere — which is a catalogue row you can buy and
        // never put down, the worst failure this table has.
        for (const def of all) {
            expect(def.footprint.w, def.id).toBeLessThanOrEqual(4);
            expect(def.footprint.h, def.id).toBeLessThanOrEqual(4);
            expect(Math.min(def.footprint.w, def.footprint.h), def.id).toBeLessThanOrEqual(3);
        }
    });

    it('files every piece on a Wares shelf, and leaves Wallpaper to the swatches', () => {
        // The ART shelves: the counter's Emotes tab sells no furniture and
        // never will (doc 23 §11.4), so holding it to "something is filed
        // here" would be holding it to the wrong promise.
        const shelves = new Set(WARES_ART_CATEGORIES.map(c => c.key));
        const used = new Set<string>();
        for (const def of all) {
            expect(shelves.has(def.category), `${def.id} → ${def.category}`).toBe(true);
            // `wallpaper` is the swatch registry's shelf; a furniture row on
            // it would be unreachable behind 198 swatches.
            expect(def.category, def.id).not.toBe('wallpaper');
            used.add(def.category);
        }
        // Every tab the counter renders has something that can land on it —
        // an always-empty tab is a promise the shop cannot keep.
        for (const shelf of shelves) {
            if (shelf === 'wallpaper') continue;
            expect(used.has(shelf), `nothing is filed under ${shelf}`).toBe(true);
        }
    });

    it('routes swatches to the Wallpaper and Floor shelves by section', () => {
        for (const swatch of SWATCH_LIST) {
            expect(waresCategory(swatch.id), swatch.id).toBe(
                swatch.section === 'wall' ? 'wallpaper' : 'floor',
            );
        }
        expect(waresCategory('oran_berry')).toBeUndefined();
    });

    it('never lets a yard-only piece be barred from the yard', () => {
        for (const def of all) {
            if (def.yardOnly) expect(def.outdoors, def.id).toBe(true);
        }
        expect(getFurnitureDef('house_normal')!.yardOnly).toBe(true);
    });

    it('only lets a CARPET carry room effects, and only a walkable one', () => {
        // doc 31 §2.2: carpets are `'rug'`-layer rows. Effects are a
        // property of the room's SURFACES — the wallpaper, the floor and the
        // rugs on it — so a sofa that changed the music would make every
        // placement an effect decision (`room-effects.ts`'s resolver only
        // looks at rugs, and a row it never reads is a dead declaration).
        for (const def of all) {
            if (!def.effects) continue;
            expect(def.layer, def.id).toBe('rug');
            expect(def.walkable, def.id).toBe(true);
        }
        // …and the three D3 carpets are there, one per declared footprint.
        const carpets = all.filter(def => def.id.startsWith('carpet_'));
        expect(carpets.length).toBe(3);
        expect(carpets.map(c => `${c.footprint.w}x${c.footprint.h}`).sort()).toEqual([
            '2x2',
            '3x2',
            '3x3',
        ]);
        for (const carpet of carpets) {
            expect(carpet.animated, carpet.id).toBe(true);
            expect(carpet.category, carpet.id).toBe('rugs');
        }
    });

    it('lands every 2026-10-04 piece on the art the JSON says is on the CDN', () => {
        // docs/art/new-furniture-2026-10-04.json is the list the art came
        // with: the asset key, and the exact draw size (source px × 2/3).
        // Stations with an `ownedBy` belong to the crafting ticket, and the
        // JSON's `tent` was already the original six's, hence `tent_camping`.
        const rowId = (proposed: string) => (proposed === 'tent' ? 'tent_camping' : proposed);
        // A piece the 2026-10-06 front-on redraw replaced is on that art.
        const ours = NEW_FURNITURE.pieces.filter(piece => !('ownedBy' in piece));
        expect(ours.length).toBe(123);
        for (const piece of ours) {
            const def = getFurnitureDef(rowId(piece.proposedId));
            expect(def, piece.proposedId).toBeDefined();
            const landed = landedArt(piece.asset, piece.art);
            expect(def!.baseTexture, def!.id).toBe(landed.asset);
            expect(def!.art, def!.id).toEqual(landed.art);
            expect(def!.source, def!.id).toBe('wares');
            expect(def!.shopWeight, def!.id).toBeGreaterThan(0);
            // The sheet's width IS the footprint's: 24px a cell, drawn at 16.
            expect(def!.footprint.w * 24, def!.id).toBe(piece.sourcePx.w);
        }
    });

    it('lands the crafting stations on their `ownedBy` art, as workshop pieces (doc 53 §4)', () => {
        // The JSON's `ownedBy` rows were left for the crafting ticket: the
        // six stations and the Tool Rack, live on the CDN since 2026-10-04,
        // so real art and never `placeholder`.
        const stations = NEW_FURNITURE.pieces.filter(piece => 'ownedBy' in piece);
        expect(stations.map(piece => piece.proposedId).sort()).toEqual([
            'anvil',
            'crafting_table',
            'loom',
            'potters_wheel',
            'sewing_machine',
            'spinning_wheel',
            'tool_rack',
        ]);
        for (const piece of stations) {
            const def = getFurnitureDef(piece.proposedId);
            expect(def, piece.proposedId).toBeDefined();
            const landed = landedArt(piece.asset, piece.art);
            expect(def!.baseTexture, def!.id).toBe(landed.asset);
            expect(def!.art, def!.id).toEqual(landed.art);
            expect(def!.placeholder, def!.id).toBeUndefined();
            expect(def!.footprint.w * 24, def!.id).toBe(piece.sourcePx.w);
            expect(def!.category, def!.id).toBe('workshop');
            // Never a daily roll: the table is the workshop shelf's, and the
            // rest are a recipe's.
            expect(def!.shopWeight, def!.id).toBe(0);
            expect(def!.floorLoot, def!.id).toBeUndefined();
            expect(def!.source, def!.id).toBe(def!.id === 'crafting_table' ? 'wares' : 'craft');
        }
        // One row per station kind, and the rack is decor.
        const kinds = stations.map(piece => getFurnitureDef(piece.proposedId)!.station).filter(Boolean);
        expect(new Set(kinds).size).toBe(kinds.length);
        expect([...kinds].sort()).toEqual([...CRAFT_STATIONS].sort());
        expect(getFurnitureDef('tool_rack')!.station).toBeUndefined();
        expect(getFurnitureDef('tool_rack')!.layer).toBe('wall');
        expect(getFurnitureDef('crafting_table')!.footprint).toEqual({ w: 2, h: 1 });
    });

    it('lands every piece of the second batch on its art, the crafted ones as craft-only rows', () => {
        // docs/art/new-furniture-2026-10-04-b.json, by the same rules. Its
        // `craftedForDoc53` sheets are the crafted pieces of doc 53 §10,
        // which `craft-recipes.config.spec.ts` holds to their recipes.
        expect(NEW_FURNITURE_B.pieces.length).toBe(18);
        for (const piece of NEW_FURNITURE_B.pieces) {
            const def = getFurnitureDef(piece.proposedId);
            expect(def, piece.proposedId).toBeDefined();
            const landed = landedArt(piece.asset, piece.art);
            expect(def!.baseTexture, def!.id).toBe(landed.asset);
            expect(def!.art, def!.id).toEqual(landed.art);
            expect(def!.source, def!.id).toBe('wares');
            expect(def!.shopWeight, def!.id).toBeGreaterThan(0);
            expect(def!.footprint.w * 24, def!.id).toBe(piece.sourcePx.w);
        }
        for (const def of all.filter(def => def.id.startsWith('doll_'))) {
            expect(def.category, def.id).toBe('statues');
            expect(def.footprint, def.id).toEqual({ w: 1, h: 1 });
            expect(def.interact, def.id).toBeUndefined();
        }
        const crafted = new Set(Object.keys(NEW_FURNITURE_B.craftedForDoc53));
        // Historical batches retain their acquisition keys; follow later redraws.
        const landedCrafted = new Set([...crafted].map(asset => landedArt(asset, { w: 0, h: 0 }).asset));
        expect(crafted.size).toBe(13);
        const rows = all.filter(def => landedCrafted.has(def.baseTexture));
        expect(rows).toHaveLength(13);
        for (const def of rows) expect(def.source, def.id).toBe('craft');
    });

    it('never offers a wall piece for the yard, and lets you walk on every rug', () => {
        // A wall piece outdoors places nowhere (`indoors-only`), and a
        // `surface` row outdoors would need a host the yard cannot give it.
        for (const def of all) {
            if (def.layer === 'wall') expect(def.outdoors, def.id).toBeUndefined();
            if (def.layer === 'rug') expect(def.walkable, def.id).toBe(true);
        }
    });

    it('lands the flower crafts on their art: two bouquets on a table, two wreaths on a wall, clover weeds', () => {
        // docs/art/orders/2026-11-18-flower-craft-art.md. Every sheet is a 32²
        // frame on the CDN, drawn at half size on one cell.
        const pieces: Record<string, { sheet: string; layer: string; icon: string }> = {
            bouquet_vase: { sheet: 'Bouquet_Vase.None', layer: 'surface', icon: 'Bouquet.None' },
            bouquet_wrapped: { sheet: 'Bouquet_Wrapped.None', layer: 'surface', icon: 'Bouquet.None' },
            wreath_flower: { sheet: 'Wreath_Flower.None', layer: 'wall', icon: 'Flower_Wreath.None' },
            wreath_ribbon: { sheet: 'Wreath_Ribbon.None', layer: 'wall', icon: 'Flower_Wreath.None' },
        };
        for (const [id, { sheet, layer, icon }] of Object.entries(pieces)) {
            const def = getFurnitureDef(id)!;
            expect(def, id).toBeDefined();
            expect({ sheet: def.baseTexture, layer: def.layer, icon: def.itemTexture }, id).toEqual({ sheet, layer, icon });
            expect(def.footprint, id).toEqual({ w: 1, h: 1 });
            expect(def.art, id).toEqual({ w: 16, h: 16 });
            expect(def.source, id).toBe('craft');
            expect(def.shopWeight, id).toBe(0);
            expect(def.outdoors, id).toBeUndefined();
            // Crafting one beats selling its blooms (doc 53 §7): small, not decor.
            expect(def.size, id).toBe('small');
            expect(OBJECTS_MANIFEST.sheets.find(entry => entry.key === sheet), id)
                .toMatchObject({ frame_width: 32, frame_height: 32 });
        }
        // The clover patch is the weeds' twin: the same kind of row, its own
        // art, never sold, and in the garden's cell rules.
        const weeds = getFurnitureDef(WEEDS_FURNITURE_ID)!;
        const clover = getFurnitureDef(WEEDS_CLOVER_FURNITURE_ID)!;
        expect(clover.baseTexture).toBe('Weeds_Clover.None');
        for (const key of ['footprint', 'layer', 'rotations', 'walkable', 'outdoors', 'category', 'size', 'source', 'shopWeight', 'interact'] as const) {
            expect(clover[key], key).toEqual(weeds[key]);
        }
        expect(clover.nameKey).toBe('story.home.furniture.weeds_clover');
    });

    it('lets no row declare `pickup`: a ground pickup is a camp anchor, never furniture (#3303 step 6)', () => {
        const declaring = all.filter(def => def.interact === 'pickup').map(def => def.id);
        expect(declaring).toEqual([]);
    });

    describe('crafting v2 (doc 53 §15, the 2026-11-18 art order)', () => {
        const v2 = CRAFTING_V2_PIECES.map(piece => getFurnitureDef(piece.id)!);
        const extras = [...STARTER_TENT_IDS, 'cafe_juice_press', 'tile_signal'].map(id => getFurnitureDef(id)!);

        it('gives every delivered sheet, the tents, the press and the signal tile a craft-only row', () => {
            expect(v2).toHaveLength(33);
            expect(extras).toHaveLength(18);
            for (const def of [...v2, ...extras]) {
                expect(def, 'missing row').toBeDefined();
                expect(def.source, def.id).toBe('craft');
                expect(def.shopWeight, def.id).toBe(0);
                expect(def.floorLoot, def.id).toBeUndefined();
                expect(OBJECTS_MANIFEST.sheets.some(sheet => sheet.key === def.baseTexture), def.id).toBe(true);
            }
        });

        it('files each piece where the order says, with only the verbs it names', () => {
            const byCategory = (category: string) => v2.filter(def => def.category === category).map(def => def.id);
            expect(byCategory('statues').filter(id => id.startsWith('trophy_'))).toHaveLength(5);
            expect(byCategory('wall-art').sort()).toEqual(['expedition_map_wall', 'guild_banner_wigglytuff']);
            expect(byCategory('storage').sort())
                .toEqual(['apple_display', 'gummi_jar_shelf', 'kecleon_wares_crate', 'treasure_chest_deluxe']);
            expect(Object.fromEntries(v2.filter(def => def.interact).map(def => [def.id, def.interact])))
                .toEqual({
                    treasure_chest_deluxe: 'chest', outlaw_board: 'read',
                    // The follow-ups (2026-11-18): a bell to ring, a rock for storage, two pieces to read.
                    chimecho_bell_stand: 'ring', kangaskhan_rock: 'storage',
                    expedition_map_wall: 'read', pelipper_post_box: 'read',
                });
            for (const def of v2.filter(def => def.layer === 'wall')) expect(def.outdoors, def.id).toBeUndefined();
        });

        it('stands each piece on its footprint: feet on the bottom row, overhang upward only', () => {
            const origin = { x: 0, y: 0 };
            for (const def of [...v2, ...extras]) {
                const placed = { x: 1, y: 1, rot: 0 } as const;
                const box = propDrawBox(def, placed, origin);
                if (def.layer !== 'wall') {
                    expect(box.y - box.feet, def.id).toBe((placed.y + def.footprint.h) * 16);
                    expect(box.bottomRow, def.id).toBe(placed.y + def.footprint.h - 1);
                }
                expect(box.w, def.id).toBeLessThanOrEqual(def.footprint.w * 16 + 4);
                expect(box.h, def.id).toBeGreaterThanOrEqual(def.layer === 'object' ? def.footprint.h * 16 : 0);
            }
        });

        it('makes the starter tents yard pieces to sleep in, on their 120² sheets drawn at 64', () => {
            for (const id of STARTER_TENT_IDS) {
                const def = getFurnitureDef(id)!;
                expect(def.footprint, id).toEqual({ w: 4, h: 3 });
                expect(def.art, id).toEqual({ w: 64, h: 64 });
                expect(def.yardOnly && def.outdoors, id).toBe(true);
                expect(def.interact, id).toBe('sleep');
            }
            const signal = getFurnitureDef('tile_signal')!;
            expect(signal.animated).toBe(true);
            expect(signal.walkable).toBe(true);
            expect(signal.layer).toBe('floor');
        });

        it('passes the projection audit, but for six pieces rule (d) reads as standing on a corner', () => {
            // The five starter statues on a round plinth (a lens-shaped base,
            // which rule (d)'s silhouette test cannot tell from a corner) and
            // the deluxe chest, which is drawn corner-on: a redraw to ask the
            // operator for. `new-art` keeps today's art on screen.
            const audited = new Map(PROJECTION_AUDIT.rows.map(row => [row.id, row]));
            const notOk = [...v2, ...extras].filter(def => audited.get(def.id)?.verdict.kind !== 'ok').map(def => def.id);
            expect(notOk.sort()).toEqual([
                'statue_chikorita', 'statue_cyndaquil', 'statue_eevee', 'statue_riolu', 'statue_totodile',
                'treasure_chest_deluxe',
            ]);
            for (const id of notOk) {
                expect(audited.get(id)!.findings.map(finding => finding.rule), id).toEqual(['angled']);
            }
        });
    });

    it('only lets surface pieces sit on something and only tables be tables', () => {
        for (const def of all) {
            if (def.surfaceSlots !== undefined) {
                expect(def.surfaceSlots, def.id).toBeGreaterThan(0);
                expect(def.layer, def.id).toBe('object');
            }
            if (def.table) expect(def.layer, def.id).toBe('object');
        }
    });
});

describe('small decor on a top (#4859, perch rows)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    it('marks exactly the rows PERCH_ROWS names', () => {
        expect(all.filter(def => def.perch).map(def => def.id).sort()).toEqual([...PERCH_ROW_IDS].sort());
        for (const id of PERCH_ROW_IDS) expect(getFurnitureDef(id), id).toBeDefined();
    });

    it("holds every perch row to the owner's rule (Q5): small 1×1 decor with a model, not a seat, a garden piece or a station", () => {
        for (const id of PERCH_ROW_IDS) {
            const def = getFurnitureDef(id)!;
            expect(def.layer, id).toBe('object');
            expect(def.footprint, id).toEqual({ w: 1, h: 1 });
            expect(['decor', 'small'], id).toContain(def.size);
            expect(roomModelId(id), id).not.toBeNull();
            expect(def.category, id).not.toBe('seating');
            expect(def.interact, id).toBeUndefined();
            expect(def.station, id).toBeUndefined();
            expect(def.table, id).toBeUndefined();
            expect(def.walkable, id).toBeUndefined();
            expect(def.yardOnly, id).toBeUndefined();
            expect(isGardenPiece(id), id).toBe(false);
            // A piece that is itself a top does not go on one.
            expect(surfaceSlotsOf(def), id).toBe(0);
        }
    });

    it('takes in the kinds the rule names: dolls, trophies, globes, plush, table lamps and the clay vase', () => {
        // Every doll and every trophy (the trophy shelf is their host, not one of them).
        const named = /^(doll|trophy)_(?!shelf$)/;
        for (const def of all) {
            if (named.test(def.id)) expect(def.perch, def.id).toBe(true);
        }
        for (const id of ['explorer_globe', 'extra_globe_blue', 'toys_plush', 'lamp', 'glass_lamp', 'clay_vase']) {
            expect(getFurnitureDef(id)!.perch, id).toBe(true);
        }
    });

    it('gives a top to every standing table, desk, counter, bookcase and shelf', () => {
        // The side table's top is its own lamp's (`FURNITURE_3D_HEIGHTS.notTables`).
        const named = /(^|_)(table|desk|counter|bookcase|bookshelf|shelf)(_|$)/;
        for (const def of all) {
            if (def.layer !== 'object' || !named.test(def.id) || def.id === 'extra_side_table_lamp') continue;
            expect(surfaceSlotsOf(def), def.id).toBeGreaterThan(0);
        }
        // A shelf counts its top only: one slot a cell, never the shelves inside its art.
        for (const id of ['extra_bookcase_tall', 'chart_bookcase_corner', 'gummi_jar_shelf']) {
            const def = getFurnitureDef(id)!;
            expect(def.surfaceSlots, id).toBe(def.footprint.w * def.footprint.h);
        }
    });
});

describe('the projection audit, applied (doc 56 §1.2, ticket #1583)', () => {
    const all = Object.values(FURNITURE_REGISTRY);
    const audited = new Map(PROJECTION_AUDIT.rows.map(row => [row.id, row]));
    const RERUN = 'stale docs/art/furniture-projection-audit.json: run `pnpm run audit:furniture-projection` and commit it';

    // Ticket #1672's accepted 68px frames, measured from the live PNGs.
    // The whole square frame is scaled so its S opaque width occupies 32px,
    // as on the Driftwood pilot; the 2D front art and footprints stay put.
    it.each([
        { id: 'bed', sha256: 'c91b54d60fad67f33f3bb0bf6ca4e07d441f3529f8cd382f25b6347041c51a60', base: 'Bed_Wood.None', front: { w: 32, h: 36 }, opaqueWidth: 44, footprint: { w: 2, h: 3 } },
        { id: 'bunk_bed', sha256: '3ccc55805e6d96318fd819b89ddcbbe91c6a0403e7301821b88cc5fe31b01695', base: 'Bunk_Bed_Front.None', front: { w: 32, h: 33 }, opaqueWidth: 41, footprint: { w: 2, h: 2 } },
        { id: 'bench', sha256: '54210926cebf0e204050ac39a146fd4d4659ac3172cedea5a9d659678f62d390', base: 'Bench_Wood.None', front: { w: 32, h: 16 }, opaqueWidth: 50, footprint: { w: 2, h: 1 } },
        { id: 'sofa_cozy', sha256: '3055dd4005466a265fc2d941d8a1344b22e1dcfeff65d16266210d14cb4c522f', base: 'Sofa_Cozy_Front.None', front: { w: 32, h: 16 }, opaqueWidth: 55, footprint: { w: 2, h: 1 } },
        { id: 'bed_double', sha256: '37076c1d9dcb407045101c7b20499d6d59e951cc66ab7ff749837cf76823165c', base: 'Bed_Double_Front.None', front: { w: 32, h: 45 }, opaqueWidth: 43, footprint: { w: 2, h: 2 } },
        { id: 'bed_canopy', sha256: '68b23996872f60291565a171ca1e5bd3a40c31f9628e5178380ea2a4b43f9e96', base: 'Bed_Canopy_Front.None', front: { w: 32, h: 55 }, opaqueWidth: 34, footprint: { w: 2, h: 2 } },
        { id: 'patchwork_quilt_bed', sha256: 'bfe94c2e23fa3ba809d9e91e185903115d2859249ec129bf43063b029527a08e', base: 'Crafted_Patchwork_Bed.None', front: { w: 32, h: 22 }, opaqueWidth: 41, footprint: { w: 2, h: 1 } },
        { id: 'bathtub', sha256: '27a01e96ecbc69f1c067afdb011d5a9b5b5aaa759a84ad8a7afec348ddf032c0', base: 'Bathtub_Front.None', front: { w: 32, h: 18 }, opaqueWidth: 56, footprint: { w: 2, h: 1 } },
        { id: 'snorlax_beanbag', sha256: '2a9c41dd551e394393591d030870fdfbf2803b84d0622141c9672a22e5c90dbd', base: 'Snorlax_Beanbag.None', front: { w: 32, h: 30 }, opaqueWidth: 47, footprint: { w: 2, h: 1 } },
        { id: 'kotatsu', sha256: '2e6b8cb133f7216d1139a0ba726d4b1743d5365b56cddea2bf1639515d769bd8', base: 'Kotatsu.None', front: { w: 32, h: 20 }, opaqueWidth: 51, footprint: { w: 2, h: 1 } },
    ])('wires batch-1 $id with four views and unchanged front art', ({ id, sha256, base, front, opaqueWidth, footprint }) => {
        const def = getFurnitureDef(id)!;
        const frames = id === 'kotatsu' ? 2 : 4;
        const sheet = id === 'kotatsu' ? 'Turn2_kotatsu_grounded_oct8' : `Turn${frames}_${id}`;
        const size = Math.round(68 * 32 / opaqueWidth * 2) / 2;
        expect(def.turnaround).toEqual({ sheet, art: { w: size, h: size }, frames: def.turnaround!.frames });
        expect(def.turnaround!.frames).toHaveLength(frames);
        expect(def.turnaround?.feet ?? 0).toBe(0);
        expect(def.footprint).toEqual(footprint);
        expect(def.rotations).toBe(4);
        expect(allowedRotations(def)).toEqual([0, 1, 2, 3]);
        expect(nextRotation(def, 3)).toBe(0);
        expect(def.baseTexture).toBe(base);
        expect(artSize(def, 0)).toEqual(front);
        expect(turnedFrame(def, 0)).toBeNull();
        // Each turned view is the frame declared facing where the model faces (`furniture-facing.spec.ts`).
        const view = (rot: 1 | 2 | 3) => {
            const { frame, flipX } = turnaroundFrame(def.turnaround!.frames, rot, def.facing);
            return { frame, flipX };
        };
        for (const rot of [1, 2, 3] as const) {
            expect(turnedFrame(def, rot)).toEqual(view(rot));
            expect(view(rot).flipX).toBe(frames === 2 && rot >= 2);
        }
        // Use the shipped row, not a stripped-down fixture: adding turned art
        // must leave existing placements and their floor contact unchanged.
        const origin = { x: 7, y: 11 };
        for (const rot of [0, 1, 2, 3] as const) {
            const placed = { x: 2, y: 3, rot };
            const rotated = rot % 2 === 1 ? { w: footprint.h, h: footprint.w } : footprint;
            const contactY = origin.y + (placed.y + rotated.h) * 16;
            const box = propDrawBox(def, placed, origin);
            expect(box.x).toBe(origin.x + (placed.x + rotated.w / 2) * 16);
            expect(box.y - box.feet).toBe(contactY);
            expect(box.bottomRow).toBe(placed.y + rotated.h - 1);
            expect(shadowBox(def, placed, origin).y).toBe(contactY - 2);
            if (rot === 0) {
                expect({ w: box.w, h: box.h, sheet: box.sheet, feet: box.feet }).toEqual({
                    ...front, sheet: base, feet: def.feet ?? 0,
                });
                expect(box.frame).toBeUndefined();
            } else {
                expect(box.sheet).toBe(sheet);
                expect(box.frame).toBe(`turnaround-${view(rot).frame}`);
                expect(box.flipX).toBe(view(rot).flipX);
                expect(box.feet).toBe(0);
            }
        }
        const row = audited.get(id)!;
        expect(['live CDN manifest', 'staging manifest']).toContain(PROJECTION_AUDIT.source);
        expect(row.turnaround?.manifest).toEqual(OBJECTS_MANIFEST.sheets.find(sheet => sheet.key === def.turnaround!.sheet));
        expect(row.turnaround?.manifest).toMatchObject({
            key: sheet, image: `${sheet}.png`, json: `${sheet}.json`,
            width: frames * 68, height: 68, frame_width: 68, frame_height: 68, frames_per_row: frames,
        });
        expect(row.turnaround?.sha256).toBe(sha256);
        expect(row.turnaround?.frames).toHaveLength(frames);
        expect(row.turnaround?.frames[0].opaque.w).toBe(opaqueWidth);
        for (const frame of row.turnaround?.frames ?? []) {
            expect(frame.opaque.y + frame.opaque.h).toBe(68);
            expect(frame.feetEmptyPx).toBe(0);
        }
        expect(row.kind3d).toBe('turnaround');
        expect(row.rotations).toBe(4);
        expect(row.findings.filter(finding => finding.rule === 'one-box')).toEqual([]);
    });

    // Published Oct 8 batch-2 pixels; all views share a bottom-edge baseline.
    it.each([
        { id: 'chair_soft', frames: 4, canvas: 56, size: 23.5, opaqueWidth: 38, sha256: 'eeefa2e0627f1018ec941a7697880ce198a238e26e4480b4a40f4b2669318225', base: 'Chair_Soft.None', front: { w: 16, h: 18 }, footprint: { w: 1, h: 1 } },
        { id: 'chair_wood', frames: 4, canvas: 56, size: 36, opaqueWidth: 25, sha256: '790d3ff4361932436e1f102dbf52374676e6c7c52cc3b01aef4297c7cfa23bb8', base: 'Chair_Wood.None', front: { w: 16, h: 24 }, footprint: { w: 1, h: 1 } },
        { id: 'extra_armchair_leather', frames: 4, canvas: 56, size: 27, opaqueWidth: 33, sha256: '093c5aa6c6d4d63f37e6678caa8677db577609f5b7755e6901699bba03b9a3ad', base: 'Extra_Armchair_Leather.None', front: { w: 16, h: 18 }, footprint: { w: 1, h: 1 } },
        { id: 'toys_rocking_horse', frames: 4, canvas: 56, size: 31, opaqueWidth: 29, sha256: '2d2e1d1044a5e98331812b6a35460d0b8243fb3b74c029e14bd7a12dcb3b30ac', base: 'Toys_Rocking_Horse.None', front: { w: 16, h: 16 }, footprint: { w: 1, h: 1 } },
        { id: 'hammock', frames: 2, canvas: 68, size: 42.5, opaqueWidth: 51, sha256: 'ec3f2254f823433b5053af670cecadb909e52fb40de84209a2277e760aecb5f7', base: 'Hammock.None', front: { w: 32, h: 26 }, footprint: { w: 2, h: 1 } },
        { id: 'spinning_wheel', frames: 4, canvas: 56, size: 19.5, opaqueWidth: 46, sha256: 'ad6280c1d8a9162055b1ed37f56e96b6346646577b28470aaecbb1c8b01cea91', base: 'Craft_Spinning_Wheel.None', front: { w: 16, h: 18 }, footprint: { w: 1, h: 1 } },
        { id: 'potters_wheel', frames: 4, canvas: 56, size: 26.5, opaqueWidth: 34, sha256: '5bf90812f247517ccd080a0982213ec5d99daf9c1ebfc77876cdd7445fb418bb', base: 'Craft_Potters_Wheel.None', front: { w: 16, h: 18 }, footprint: { w: 1, h: 1 } },
        { id: 'anvil', frames: 2, canvas: 56, size: 21.5, opaqueWidth: 42, sha256: '544252047144e1d54a81f645b4b92025c96b76d5407a4b6f450c199b145c7211', base: 'Craft_Anvil.None', front: { w: 16, h: 18 }, footprint: { w: 1, h: 1 } },
        { id: 'loom', frames: 4, canvas: 68, size: 54.5, opaqueWidth: 40, sha256: 'd9656fd3e4ebfee64d8912aada1a250d5da275961eed1ca311c4239c536084a9', base: 'Loom_Front.None', front: { w: 32, h: 33 }, footprint: { w: 2, h: 1 } },
        { id: 'sewing_machine', frames: 4, canvas: 56, size: 19.5, opaqueWidth: 46, sha256: '9de5fbeb84cb7fc0dc56ac852d84b408d7a8d7c098338569e09c5ab56362387b', base: 'Craft_Sewing_Machine_Front.None', front: { w: 16, h: 22 }, footprint: { w: 1, h: 1 } },
        { id: 'bath_toilet', frames: 4, canvas: 56, size: 36, opaqueWidth: 25, sha256: '29f547b7a9458fa53a27aa6599d37ef924eabeb94d14787efc8a42d68895c4f4', base: 'Bath_Toilet.None', front: { w: 16, h: 22 }, footprint: { w: 1, h: 1 } },
    ])('wires batch-2 $id with four views and unchanged front art', ({ id, frames, canvas, size, sha256, base, front, opaqueWidth, footprint }) => {
        const def = getFurnitureDef(id)!;
        const sheet = `Turn${frames}_${id}_oct8`;
        expect(size).toBe(Math.round(canvas * front.w / opaqueWidth * 2) / 2);
        expect(def.turnaround).toEqual({ sheet, art: { w: size, h: size }, frames: def.turnaround!.frames });
        expect(def.turnaround!.frames).toHaveLength(frames);
        expect(def.turnaround?.feet ?? 0).toBe(0);
        expect(def.footprint).toEqual(footprint);
        expect(def.rotations).toBe(4);
        expect(allowedRotations(def)).toEqual([0, 1, 2, 3]);
        expect(nextRotation(def, 3)).toBe(0);
        expect(def.baseTexture).toBe(base);
        expect(artSize(def, 0)).toEqual(front);
        expect(turnedFrame(def, 0)).toBeNull();
        // Each turned view is the frame declared facing where the model faces (`furniture-facing.spec.ts`).
        const view = (rot: 1 | 2 | 3) => {
            const { frame, flipX } = turnaroundFrame(def.turnaround!.frames, rot, def.facing);
            return { frame, flipX };
        };
        for (const rot of [1, 2, 3] as const) {
            expect(turnedFrame(def, rot)).toEqual(view(rot));
            expect(view(rot).flipX).toBe(frames === 2 && rot >= 2);
        }
        // Use the shipped row, not a stripped-down fixture: adding turned art
        // must leave existing placements and their floor contact unchanged.
        const origin = { x: 7, y: 11 };
        for (const rot of [0, 1, 2, 3] as const) {
            const placed = { x: 2, y: 3, rot };
            const rotated = rot % 2 === 1 ? { w: footprint.h, h: footprint.w } : footprint;
            const contactY = origin.y + (placed.y + rotated.h) * 16;
            const box = propDrawBox(def, placed, origin);
            expect(box.x).toBe(origin.x + (placed.x + rotated.w / 2) * 16);
            expect(box.y - box.feet).toBe(contactY);
            expect(box.bottomRow).toBe(placed.y + rotated.h - 1);
            expect(shadowBox(def, placed, origin).y).toBe(contactY - 2);
            if (rot === 0) {
                expect({ w: box.w, h: box.h, sheet: box.sheet, feet: box.feet }).toEqual({
                    ...front, sheet: base, feet: def.feet ?? 0,
                });
                expect(box.frame).toBeUndefined();
            } else {
                expect(box.sheet).toBe(sheet);
                expect(box.frame).toBe(`turnaround-${view(rot).frame}`);
                expect(box.flipX).toBe(view(rot).flipX);
                expect(box.feet).toBe(0);
            }
        }
        const row = audited.get(id)!;
        expect(['live CDN manifest', 'staging manifest']).toContain(PROJECTION_AUDIT.source);
        expect(row.turnaround?.manifest).toEqual(OBJECTS_MANIFEST.sheets.find(sheet => sheet.key === def.turnaround!.sheet));
        expect(row.turnaround?.manifest).toMatchObject({
            key: sheet, image: `${sheet}.png`, json: `${sheet}.json`,
            width: frames * canvas, height: canvas, frame_width: canvas, frame_height: canvas, frames_per_row: frames,
        });
        expect(row.turnaround?.sha256).toBe(sha256);
        expect(row.turnaround?.frames).toHaveLength(frames);
        expect(row.turnaround?.frames[0].opaque.w).toBe(opaqueWidth);
        for (const frame of row.turnaround?.frames ?? []) {
            expect(frame.opaque.y + frame.opaque.h).toBe(canvas);
            expect(frame.feetEmptyPx).toBe(0);
        }
        expect(row.kind3d).toBe('turnaround');
        expect(row.rotations).toBe(4);
        expect(row.findings.filter(finding => finding.rule === 'one-box')).toEqual([]);
    });

    it('records both grounded kotatsu silhouettes while preserving its geometry and front-art finding', () => {
        const def = getFurnitureDef('kotatsu')!;
        const row = audited.get('kotatsu')!;
        expect(def.turnaround).toEqual({ sheet: 'Turn2_kotatsu_grounded_oct8', art: { w: 42.5, h: 42.5 }, frames: ['S', 'W'] });
        expect(row.turnaround?.frames).toEqual([
            { index: 0, opaque: { x: 8, y: 25, w: 51, h: 43 }, feetEmptyPx: 0 },
            { index: 1, opaque: { x: 9, y: 29, w: 49, h: 39 }, feetEmptyPx: 0 },
        ]);
        // The repair supplies the turned views; rot 0 still draws Kotatsu.None.
        expect(row.sheet).toBe('Kotatsu.None');
        expect(row.findings).toEqual([
            { rule: 'angled', detail: 'side face, judged on the contact sheet: drawn corner-on' },
        ]);
        expect(row.verdict).toEqual({
            kind: 'new-art', reason: '(d) angled: side face, judged on the contact sheet: drawn corner-on',
        });
    });

    it('records the bed floor face from the original live pixels without changing its front', () => {
        const bed = getFurnitureDef('bed')!;
        const row = audited.get('bed')!;
        expect(bed.floorTop).toEqual({ x: 6, y: 24, w: 36, h: 12 });
        expect(row.floorTop).toEqual({
            crop: bed.floorTop, sourceSha256: '04b3d52c59f2a6276310633a0cb6dc7d8b2f3db241f07387358967bbc8f8e0e5', opaquePixels: 432,
            draw: { x: 0, y: 0, w: 32, h: 48 },
        });
        expect(row.art).toEqual({ w: 32, h: 36 });
        expect(row.findings).toEqual([]);
    });

    it('leaves no fix-anchor verdict unapplied: every row is ok or new art', () => {
        // A `fix-anchor` is a save-safe change somebody has not made yet.
        // `new-art` rows keep their art until the redraw lands.
        const pending = PROJECTION_AUDIT.rows.filter(row => row.verdict.kind !== 'ok' && row.verdict.kind !== 'new-art');
        expect(pending.map(row => `${row.id}: ${JSON.stringify(row.verdict)}`)).toEqual([]);
        expect(PROJECTION_AUDIT.summary.fixAnchor).toBe(0);
    });

    it('is the audit of THIS registry, so the verdicts above are about the rows that ship', () => {
        expect([...audited.keys()], RERUN).toEqual(all.map(def => def.id));
        for (const def of all) {
            const row = audited.get(def.id)!;
            // `kind3d` is doc 58 §2.4's column: a row given a `boxTop` or a
            // turnaround is not a card any more, and the JSON has to say so.
            const drawn = {
                footprint: def.footprint,
                rotations: def.rotations,
                art: artSize(def, 0),
                sheet: def.baseTexture,
                kind3d: furniture3dKind(def),
            };
            const { footprint, rotations, art, sheet, kind3d } = row;
            expect({ footprint, rotations, art, sheet, kind3d }, `${def.id}: ${RERUN}`).toEqual(drawn);
            // Doc 58 §2.4: a measured cut for every box candidate, and only for them.
            expect('boxTopProposed' in row, `${def.id}: ${RERUN}`).toBe(isBoxCandidate(def));
        }
    });

    it('writes on each box row the cut the audit measured (doc 58 §2.3)', () => {
        // `boxTop` is confirmed on the contact sheet, never typed in: a row
        // whose number differs from the measurement was not cut by the rule.
        for (const def of all) {
            if (def.boxTop === undefined) continue;
            const row = audited.get(def.id)!;
            expect('boxTopProposed' in row && row.boxTopProposed, `${def.id}: ${RERUN}`).toBe(def.boxTop);
        }
    });

    it('drops by `feet` only what a standing PNG can carry: half px steps, never a wall piece', () => {
        for (const def of all) {
            for (const feet of [def.feet, def.artRot?.feet]) {
                if (feet === undefined) continue;
                expect(feet, def.id).toBeGreaterThan(0);
                expect(Number.isInteger(feet * 2), def.id).toBe(true);
                expect(def.layer, `${def.id} hangs; it has no feet`).not.toBe('wall');
            }
        }
    });

    it('gives a turned view only to a rotatable non-square piece, on art the CDN lists', () => {
        // A square piece mirrors (`propDrawBox`); a one-rotation piece never
        // turns. `rotatedTexture` is a still, loaded beside the base sheet.
        const keys = new Set(OBJECTS_MANIFEST.sheets.map(sheet => sheet.key));
        for (const def of all) {
            if (!def.artRot && !def.rotatedTexture) continue;
            expect(def.rotations, def.id).toBeGreaterThan(1);
            expect(def.footprint.w, def.id).not.toBe(def.footprint.h);
            if (!def.rotatedTexture) continue;
            expect(def.artRot, `${def.id}: a rotatedTexture needs its artRot box`).toBeDefined();
            expect(def.animated, def.id).toBeUndefined();
            expect(keys.has(def.rotatedTexture), `${def.id} → ${def.rotatedTexture}`).toBe(true);
        }
    });

    it('lands the 2026-10-06 front-on redraws: new key, 2/3 of the source, declared footprint changes', () => {
        // docs/art/front-redraw-2026-10-06.json: 31 pieces of the new-art
        // list redrawn front-on and uploaded under new keys, so the old key
        // keeps serving a rollback.
        const sheets = new Map(OBJECTS_MANIFEST.sheets.map(sheet => [sheet.key, sheet]));
        expect(FRONT_REDRAWS).toHaveLength(31);
        for (const piece of FRONT_REDRAWS) {
            const def = getFurnitureDef(piece.id)!;
            expect(def, piece.id).toBeDefined();
            // A later perspective pick may supersede the redraw (the dining table, 2026-10-16).
            const shipped = shippedFrontRedraw(piece);
            expect(def.baseTexture, piece.id).toBe(shipped.asset);
            expect(all.filter(row => row.baseTexture === piece.replaces).map(row => row.id), piece.replaces).toEqual([]);
            const sheet = sheets.get(shipped.asset);
            expect({ w: sheet?.width, h: sheet?.height }, shipped.asset).toEqual(piece.sourcePx);
            expect(def.art, piece.id).toEqual(piece.art);
            expect(piece.art, piece.id).toEqual({
                w: Math.round((piece.sourcePx.w * 2) / 3),
                h: Math.round((piece.sourcePx.h * 2) / 3),
            });
            const footprintChange = piece.footprint;
            if (footprintChange) {
                expect(def.footprint, piece.id).toEqual(footprintChange.to);
            }
            // Redrawn front-on, so no longer judged to show a side face.
            expect(JUDGED_SIDE_FACE[piece.id], piece.id).toBeUndefined();
        }
    });

    it.each(['statue_guild', 'statue_dungeon', 'statue_friend'])('gives %s two cells with unchanged art and a clear projection audit', id => {
        const def = getFurnitureDef(id)!;
        expect(def.footprint).toEqual({ w: 2, h: 1 });
        expect(def.art).toEqual({ w: 32, h: 32 });
        expect(def.rotations).toBe(1);
        expect(allowedRotations(def)).toEqual([0]);
        const row = PROJECTION_AUDIT.rows.find(row => row.id === id);
        expect(row).toBeDefined();
        expect(row?.footprint).toEqual(def.footprint);
        expect(row?.art).toEqual(def.art);
        expect(row?.findings).toEqual([]);
        expect(row?.verdict).toEqual({ kind: 'ok' });
    });

    it('passes the projection audit on every redraw, with four-way box views', () => {
        const driftwood = getFurnitureDef('driftwood_table')!;
        expect(driftwood.footprint).toEqual({ w: 2, h: 2 });
        expect(driftwood.rotations).toBe(4);
        const tent = getFurnitureDef('tent_camping')!;
        expect(tent.footprint).toEqual({ w: 2, h: 2 });
        expect(tent.rotations).toBe(2);
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (def.boxTop !== undefined) expect(def.rotations, def.id).toBe(4);
        }
        for (const piece of FRONT_REDRAWS) {
            const row = audited.get(piece.id)!;
            expect(row.findings, piece.id).toEqual([]);
            expect(row.verdict, piece.id).toEqual({ kind: 'ok' });
        }
    });
});

describe('swatch registry (doc 22 §5.3)', () => {
    const atlasSwatches = SWATCH_LIST.filter(s => s.art.kind === 'atlas');
    const sheetSwatches = SWATCH_LIST.filter(
        (s): s is SwatchDef & { art: { kind: 'sheet'; sheet: string; fps: number } } =>
            s.art.kind === 'sheet',
    );

    it('offers a wallpaper and a floor per distinct dungeon atlas', () => {
        const atlases = new Set(DUNGEON_REGISTRY.map(d => d.tileset));
        expect(atlasSwatches.length).toBe(atlases.size * 2);
        expect(atlasSwatches.filter(s => s.section === 'wall').length).toBe(atlases.size);
        expect(atlasSwatches.filter(s => s.section === 'floor').length).toBe(atlases.size);
    });

    it('gates every swatch on clearing the dungeon it remembers', () => {
        expect(unlockedSwatches(new Set())).toEqual([]);

        // Tiny Woods has no animated fill, so its clear still unlocks the
        // static pair and nothing else — the assertion this had before D3.
        const first = DUNGEON_REGISTRY[0];
        const unlocked = unlockedSwatches(new Set([first.id]));
        expect(unlocked.length).toBe(2);
        expect(
            unlocked.every(s => s.art.kind === 'atlas' && s.art.tileset === first.tileset),
        ).toBe(true);
        expect(unlocked.map(s => s.section).sort()).toEqual(['floor', 'wall']);
    });

    it('hands a shared atlas to the EARLIEST dungeon that uses it', () => {
        for (const swatch of atlasSwatches) {
            const tileset = swatch.art.kind === 'atlas' ? swatch.art.tileset : '';
            const earliest = DUNGEON_REGISTRY.find(d => d.tileset === tileset)!;
            expect(swatch.dungeonId, swatch.id).toBe(earliest.id);
        }
    });

    // ─── the animated shape (doc 31 §2.2, D3) ───

    it('ships animated swatches for both sections, gated like the rest', () => {
        expect(sheetSwatches.length).toBeGreaterThanOrEqual(6);
        expect(sheetSwatches.some(s => s.section === 'wall')).toBe(true);
        expect(sheetSwatches.some(s => s.section === 'floor')).toBe(true);
        for (const swatch of sheetSwatches) {
            // Unlocked by a real dungeon, exactly like a static theme — an
            // animated wall is a nicer wall, never a second kind of thing.
            expect(
                DUNGEON_REGISTRY.some(d => d.id === swatch.dungeonId),
                `${swatch.id} names a dungeon that does not exist`,
            ).toBe(true);
            expect(swatch.art.sheet.length, swatch.id).toBeGreaterThan(0);
            expect(swatch.art.fps, swatch.id).toBeGreaterThan(0);
            expect(swatch.art.fps, swatch.id).toBeLessThanOrEqual(MAX_SWATCH_FPS);
        }
    });

    it('gives every animated swatch the still twin of its own dungeon', () => {
        // The fallback is what makes the D5 pipeline upload a no-deploy
        // change (swatch-registry.ts's header). A row that fell back to some
        // OTHER dungeon's walls would be a theme that changes when the art
        // lands, which is the one thing the fallback exists to avoid.
        for (const swatch of sheetSwatches) {
            const dungeon = DUNGEON_REGISTRY.find(d => d.id === swatch.dungeonId)!;
            const ref = swatchRef(swatch);
            expect(isSheetSwatch(ref), swatch.id).toBe(true);
            expect((ref as { tileset?: string }).tileset, swatch.id).toBe(dungeon.tileset);
        }
    });

    it('finds the row a stored ref came from, for both shapes', () => {
        // How a room's EFFECTS are found again: the save carries the art,
        // not the id (doc 22 §4), and a visitor resolves from the snapshot.
        for (const swatch of [...sheetSwatches, ...atlasSwatches.slice(0, 4)]) {
            expect(swatchForRef(swatch.section, swatchRef(swatch))?.id).toBe(swatch.id);
        }
        // Another section's ref is a different swatch, never this one.
        const floor = atlasSwatches.find(s => s.section === 'floor')!;
        expect(swatchForRef('wall', swatchRef(floor))?.id).not.toBe(floor.id);
        expect(swatchForRef('floor', undefined)).toBeUndefined();
    });

    it('never declares a room effect that is not cosmetic', () => {
        // The one rule doc 31 §2.2 states twice: room effects are ambience,
        // music, a mood tag and a tint. If a fifth field ever appears here,
        // this is where somebody has to argue for it.
        for (const swatch of SWATCH_LIST) {
            if (!swatch.effects) continue;
            expect(Object.keys(swatch.effects).sort(), swatch.id).toEqual(
                Object.keys(swatch.effects)
                    .filter(k => ['ambience', 'bgm', 'mood', 'light'].includes(k))
                    .sort(),
            );
        }
    });

    it('prices every swatch flat from BALANCE', () => {
        for (const swatch of SWATCH_LIST) {
            const item = ITEM_REGISTRY[swatch.id];
            expect(item, `${swatch.id} has no ItemDef`).toBeDefined();
            expect(item.buyPrice).toBe(BALANCE.wallpaperPrice);
            expect(item.sellPrice).toBe(BALANCE.swatchSellPrice);
            // Never in the daily roll — the whole owned shelf is always there
            expect(item.shopWeight).toBe(0);
        }
    });
});


describe('perspective redraw preserves saved placements', () => {
    it.each(PERSPECTIVE_BASELINE)('retains $id footprint and floor contact', baseline => {
        const def = getFurnitureDef(baseline.id)!;
        expect(def.footprint).toEqual(baseline.footprint);
        const pick = PERSPECTIVE_PICKS.find(row => row.id === baseline.id)!;
        if (pick.file === null) {
            expect(def.baseTexture).toBe(baseline.sheet);
            expect(artSize(def, 0)).toEqual(baseline.art);
            expect(def.rotations).toBe(baseline.rotations);
            expect(furniture3dKind(def)).toBe(baseline.kind3d);
        }
        for (const rot of ([0, 1, 2, 3] as const).filter(value => allowedRotations(def).includes(value))) {
            const placed = { x: 2, y: 3, rot };
            const box = propDrawBox(def, placed, { x: 0, y: 0 });
            expect(box.y - box.feet).toBe((placed.y + rotatedFootprint(def, rot).h) * 16);
        }
    });

    it.each([
        { id: 'driftwood_table', sheet: 'Turn4_driftwood_table_V2', width: 48, canvas: 68, fit: 32, frames: 4 },
        { id: 'stump_table', sheet: 'Turn2_stump_table', width: 54, canvas: 96, fit: 48, frames: 2 },
        { id: 'stump_table_indoors', sheet: 'Turn2_stump_table_indoors', width: 61, canvas: 96, fit: 48, frames: 2 },
    ])('fits $id south view to its existing display width', ({ id, sheet, width, canvas, fit, frames }) => {
        const def = getFurnitureDef(id)!;
        const size = Math.round(canvas * fit / width * 2) / 2;
        expect(def.turnaround).toEqual({ sheet, art: { w: size, h: size }, frames: def.turnaround!.frames });
        expect(def.turnaround!.frames).toHaveLength(frames);
        expect(OBJECTS_MANIFEST.sheets.find(row => row.key === sheet)).toMatchObject({
            frame_width: canvas, frame_height: canvas, frames_per_row: frames,
        });
        if (frames === 2) expect(allowedRotations(def)).toEqual([0]);
        else {
            expect(turnedFrame(def, 1)).toEqual({ frame: 1, flipX: false });
            expect(turnedFrame(def, 2)).toEqual({ frame: 2, flipX: false });
            expect(turnedFrame(def, 3)).toEqual({ frame: 3, flipX: false });
        }
    });
});

describe('declared native top-source padding', () => {
    it('activates no production row while original art remains held', () => {
        expect(Object.values(FURNITURE_REGISTRY).filter(def => Object.prototype.hasOwnProperty.call(def, 'boxTopSourceInset')).map(def => def.id)).toEqual([]);
    });

    it('requires nonnegative integral source rows on object boxes whenever a future row declares it', () => {
        for (const def of Object.values(FURNITURE_REGISTRY)) {
            if (def.boxTopSourceInset === undefined) continue;
            expect(Number.isSafeInteger(def.boxTopSourceInset), def.id).toBe(true);
            expect(def.boxTopSourceInset, def.id).toBeGreaterThanOrEqual(0);
            expect(def.layer, def.id).toBe('object');
            expect(furniture3dKind(def), def.id).toBe('box');
            expect(def.boxTop, def.id).toBeDefined();
        }
    });
});
