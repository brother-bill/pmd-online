import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../testing/fixtures/objects-manifest.json';
import {
    STILLS_READ_AS_STRIPS,
    realFrameSize,
    realFramesPerRow,
} from '../../../testing/objects-manifest-stills';
import { ANIMATED_OBJECTS } from './animated-objects.config';
import { FURNITURE_REGISTRY, furnitureAnimation } from './furniture-registry';
import { HOUSES } from './home/house-registry';
import { artSize } from '../lib/home-draw/furniture-draw';
import { isUnpaddedRedraw } from '../../../testing/front-redraw';
import { CRAFTING_V2_IDS, CRAFTING_V2_PIECES } from '../../../testing/crafting-v2-art';
import { ROOM_SET_FAMILIES } from './furniture-family';
import { FLOWER_STAGE_STRIP_SHEETS, FLOWER_SPECIES, FLOWER_SPECIES_DEFS } from './flower-genetics';
import { FLOWER_STRIP_FRAMES } from './flower-species.config';

/**
 * The animated `objects/` strips, held against the shipped manifest
 * (design doc 30 §3.2, ticket A6).
 *
 * Every number about the art — how many frames a strip has, how big one is —
 * lives on the CDN, and the game reads it at load time rather than carrying a
 * copy. What the game DOES carry is a set of claims about that art: "this
 * sheet animates", "this furniture row is a strip", "this ambient prop is a
 * real key". A claim that goes stale draws nothing, or draws ten frames
 * squashed into one cell, and neither fails loudly at runtime.
 *
 * So this spec is the claim-checker, and it runs both ways: nothing may be
 * declared animated that is not, and nothing animated may be left undeclared
 * (`Campfire` is the reason — it reads like it should animate, the dump gives
 * it a single square, and a hand-written list would have said otherwise).
 *
 * The manifest is frozen by `pnpm run emit:objects-manifest`. Re-run it when
 * the dump is re-cut; if the art changed under the game, this goes red.
 */

/** Per-cell world size the interior set draws a footprint at. */
const CELL_PX = 16;

const SHEETS = new Map(MANIFEST.sheets.map(sheet => [sheet.key, sheet]));

describe('objects/ manifest fixture', () => {
    it('is the shipped object category, not some other dump', () => {
        expect(MANIFEST.category).toBe('object');
        expect(MANIFEST.sheets.length).toBe(MANIFEST.count);
        expect(MANIFEST.sheets.length).toBeGreaterThanOrEqual(89);
    });

    it('describes every sheet consistently with its own geometry', () => {
        for (const sheet of MANIFEST.sheets) {
            // The frame count the game animates on IS width / frame_width.
            // A sheet whose geometry disagrees would build an animation with
            // frames that address nothing in the atlas.
            expect(sheet.frames_per_row, sheet.key).toBe(sheet.width / sheet.frame_width);
            expect(sheet.rows, sheet.key).toBe(sheet.height / sheet.frame_height);
            expect(sheet.rows, sheet.key).toBeGreaterThan(0);
            // …except a single column the pipeline cuts into rows ("vertical
            // strip inferred" — the 24×48 home-style walls, #1583): one
            // picture, so one direction for all its rows.
            const columnCut = sheet.notes.includes('vertical strip inferred');
            expect(sheet.row_directions.length, sheet.key).toBe(columnCut ? 1 : sheet.rows);
        }
    });
});

describe('ANIMATED_OBJECTS (doc 30 §3.2)', () => {
    // Registered turnarounds hold directional views, never playback frames.
    // Read the actual registry, not a key prefix: an unregistered multi-frame
    // sheet still has to be declared animated and cannot silently escape coverage.
    const turnaroundSheets = new Set(Object.values(FURNITURE_REGISTRY).flatMap(
        def => def.turnaround ? [def.turnaround.sheet] : [],
    ));
    // Explicit retained art, not a blanket Turn* exemption: every replacement
    // must be active and both immutable keys must remain in the real manifest.
    const supersededTurnarounds = new Map([
        ['Turn2_kotatsu', {
            replacement: 'Turn2_kotatsu_grounded_oct8', retainedFrames: 2, replacementFrames: 2,
            notes: 'Cardinal views S,E,N,W; front faces south; clockwise quarter turns; centered opaque baseline at y=67.',
        }],
        ['Turn8_driftwood_table', {
            replacement: 'Turn4_driftwood_table_V2', retainedFrames: 8, replacementFrames: 4,
            notes: 'Camera positions S, SE, E, NE, N, NW, W, SW; front faces south; shared opaque baseline at y=66.',
        }],
    ]);
    // A house's door and night-flicker atlas (rows closed / ajar / open) is
    // read by the house renderer through its `visual`, never played as a strip.
    const houseAtlases = new Set(HOUSES.flatMap(house => house.visual ? [house.visual.day, house.visual.night] : []));
    // The starter lines' own house atlases: the same grid, and nothing draws them
    // since every hero has the plain house in 2D (owner 2026-12-21). They stay on
    // the CDN, and so in the fixture, until the owner approves their removal.
    const retiredHouseAtlases = new Set(MANIFEST.sheets.map(sheet => sheet.key).filter(key => /^House_Hero_[A-Za-z]+_V1\.(None|Night)$/.test(key)));
    // A 2:1 still the pipeline slices in two is not a strip to declare a
    // rate for (`objects-manifest-stills.ts`), and neither is a flower's
    // stage strip: the garden draws one frame of it a stage.
    const animatedInManifest = MANIFEST.sheets.filter(
        s => realFramesPerRow(s) > 1 && !turnaroundSheets.has(s.key) && !supersededTurnarounds.has(s.key) &&
            !houseAtlases.has(s.key) && !retiredHouseAtlases.has(s.key) && !FLOWER_STAGE_STRIP_SHEETS.has(s.key),
    );

    it('ships every flower stage strip as five 32² frames, and never plays one (art order §2)', () => {
        expect(FLOWER_STAGE_STRIP_SHEETS.size).toBe(2 * FLOWER_SPECIES.length);
        for (const species of FLOWER_SPECIES) {
            const strip = FLOWER_SPECIES_DEFS[species].stageStrip;
            expect(strip, species).toBeDefined();
            for (const key of [strip!.base, strip!.petals]) {
                expect(SHEETS.get(key), key).toMatchObject({
                    rows: 1, frames_per_row: FLOWER_STRIP_FRAMES.length, frame_width: 32, frame_height: 32,
                });
                expect(ANIMATED_OBJECTS[key], `${key} must not animate`).toBeUndefined();
            }
        }
    });

    it('leaves the house door atlases to the house renderer, unanimated', () => {
        // The plain V2 pair: the one house every hero has in 2D.
        expect([...houseAtlases].sort()).toEqual(['House_Normal_V2.Night', 'House_Normal_V2.None']);
        for (const key of houseAtlases) expect(SHEETS.has(key), key).toBe(true);
        for (const key of [...houseAtlases, ...retiredHouseAtlases]) {
            expect(SHEETS.get(key), key).toMatchObject({ rows: 3, frames_per_row: 4 });
            expect(ANIMATED_OBJECTS[key], `${key} must not animate as a strip`).toBeUndefined();
        }
    });

    it('registers directional strips explicitly, with cardinal views and no playback rate', () => {
        expect(turnaroundSheets.has('Turn4_driftwood_table_V2')).toBe(true);
        for (const key of turnaroundSheets) {
            const sheet = SHEETS.get(key);
            expect(sheet, `${key} is not in objects/manifest.json`).toBeDefined();
            expect(sheet!.rows, key).toBe(1);
            expect([2, 4, 8], key).toContain(sheet!.frames_per_row);
            expect(ANIMATED_OBJECTS[key], `${key} must not animate between directions`).toBeUndefined();
        }
    });

    it('retains superseded directional art without declaring playback or orphaning its replacement', () => {
        // + House_Normal_V2 day/night, then Aquarium/Desk_Study/Shelf_Trophy _Front (2026-10-19),
        // then the 32 hero-house day/night stills and Floor_Tiles.None (2026-11-18),
        // then House_Dome.None and House_Tree.None (2026-11-18),
        // then crafting v2's 33 pieces (2026-11-18),
        // then the flower art order's 34 stage strips (2026-11-18),
        // then the flower crafts' bouquets, wreaths and clover weeds (2026-11-18),
        // then the Hearthside Kitchen set's fourteen sheets (2026-11-24),
        // then the other four approved sets' 37 sheets, uploaded together
        // (2026-11-24: Snug Burrow 10, Chartroom Study 8, Brookstone
        // Washroom 10, Emberglow Parlor 9), whichever set ships first.
        expect(MANIFEST.count).toBe(564);
        for (const [retained, { replacement, retainedFrames, replacementFrames, notes }] of supersededTurnarounds) {
            expect(turnaroundSheets.has(retained), retained).toBe(false);
            expect(turnaroundSheets.has(replacement), replacement).toBe(true);
            for (const [key, frames] of [[retained, retainedFrames], [replacement, replacementFrames]] as const) {
                expect(SHEETS.get(key), key).toMatchObject({
                    key, image: `${key}.png`, json: `${key}.json`,
                    width: frames * 68, height: 68, rows: 1,
                    frames_per_row: frames, frame_width: 68, frame_height: 68,
                    row_directions: ['down'], flip_hint: false,
                });
                expect(ANIMATED_OBJECTS[key], `${key} must not animate`).toBeUndefined();
            }
            expect(SHEETS.get(retained)?.notes).toEqual([notes]);
        }
    });

    it('names only sheets that really are multi-frame strips', () => {
        for (const key of Object.keys(ANIMATED_OBJECTS)) {
            const sheet = SHEETS.get(key);
            expect(sheet, `${key} is not in objects/manifest.json`).toBeDefined();
            expect(sheet!.frames_per_row, `${key} is a single square`).toBeGreaterThan(1);
        }
    });

    it('covers every animated strip the dump ships', () => {
        const declared = new Set(Object.keys(ANIMATED_OBJECTS));
        const missing = animatedInManifest.map(s => s.key).filter(key => !declared.has(key));
        expect(missing, 'animated sheets with no rate declared').toEqual([]);
        expect(declared.size).toBe(animatedInManifest.length);
    });

    it('states a usable rate for each — the dump carries no timing at all', () => {
        expect(MANIFEST.frame_ms).toBeNull();
        for (const [key, spec] of Object.entries(ANIMATED_OBJECTS)) {
            expect(spec.fps, key).toBeGreaterThan(0);
            expect(spec.fps, key).toBeLessThanOrEqual(24);
            expect(typeof spec.loop, key).toBe('boolean');
        }
    });

    it('leaves the one-frame Campfire out: it is a still prop, not a fire', () => {
        expect(SHEETS.get('Campfire.Flip')!.frames_per_row).toBe(1);
        expect(ANIMATED_OBJECTS['Campfire.Flip']).toBeUndefined();
    });

    it('plays the diaries once and everything ambient forever', () => {
        for (const [key, spec] of Object.entries(ANIMATED_OBJECTS)) {
            expect(spec.loop, key).toBe(!key.startsWith('Diary_'));
        }
    });
});

describe('animated furniture rows resolve to a real strip', () => {
    const all = Object.values(FURNITURE_REGISTRY);
    const animated = all.filter(def => def.animated);

    it('ships the ten flower decorations', () => {
        expect(animated.length).toBeGreaterThanOrEqual(10);
        for (const n of [1, 2, 3, 4, 5]) {
            expect(FURNITURE_REGISTRY[`flowers_town_${n}`]?.animated).toBe(true);
            expect(FURNITURE_REGISTRY[`flowers_tropical_${n}`]?.animated).toBe(true);
        }
    });

    it('points every animated row at a multi-frame sheet with a rate', () => {
        for (const def of animated) {
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, `${def.id} → ${def.baseTexture} is not a manifest key`).toBeDefined();
            expect(sheet!.frames_per_row, def.id).toBeGreaterThan(1);
            // The one lookup the loaders use has to agree with the manifest.
            const spec = furnitureAnimation(def);
            expect(spec, `${def.id} has no ANIMATED_OBJECTS entry`).toBeDefined();
            // A strip is played over its whole length: at this rate, one
            // cycle has to read as motion rather than a flicker or a freeze.
            const cycleMs = (sheet!.frames_per_row / spec!.fps) * 1000;
            expect(cycleMs, `${def.id} cycles in ${cycleMs}ms`).toBeGreaterThanOrEqual(400);
            expect(cycleMs, `${def.id} cycles in ${cycleMs}ms`).toBeLessThanOrEqual(4000);
        }
    });

    it('never marks a still prop animated, or an animated prop still', () => {
        for (const def of all) {
            if (!def.baseTexture) continue;
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, `${def.id} → ${def.baseTexture} is not a manifest key`).toBeDefined();
            // A bed on a flower's stage strip is a still drawn one stage at a time.
            const strip = realFramesPerRow(sheet!) > 1 && !FLOWER_STAGE_STRIP_SHEETS.has(def.baseTexture);
            expect(!!def.animated, `${def.id}`).toBe(strip);
        }
    });

    it('names only stills the manifest really does misread as strips', () => {
        // The exception list exists for the pipeline's square-frame slicing
        // (`objects-manifest-stills.ts`). Once a key is re-cut as a still,
        // or stops being a still prop, it has to leave the list.
        for (const key of STILLS_READ_AS_STRIPS) {
            const sheet = SHEETS.get(key);
            expect(sheet, key).toBeDefined();
            expect(sheet!.frames_per_row, `${key} is a still in the manifest now`).toBeGreaterThan(1);
            // A still prop draws it — or nothing names it yet: a redraw on
            // doc 56's new-art list, uploaded before its row is re-pointed.
            // Never a row that animates it.
            const named = all.filter(def => def.baseTexture === key);
            expect(named.every(def => !def.animated), key).toBe(true);
        }
    });

    it('gives each one a draw size its art actually fits', () => {
        // A 40px flower drawn at one cell is a 2.5× squash. ±50% keeps the
        // art readable without pinning the grid to the pixel dimensions of
        // the dump.
        //
        // The measured size is `artSize()`, not the footprint: since D2 (doc
        // 31 §2.3) those are two different numbers, and the one that decides
        // whether a picture is squashed is the one it is DRAWN at. For a row
        // that declares no `art` they are still the same value, which is why
        // this reads as the same rule it was before.
        for (const def of animated) {
            const sheet = SHEETS.get(def.baseTexture)!;
            const art = artSize(def, 0);
            expect(art.w / sheet.frame_width, def.id).toBeGreaterThanOrEqual(0.5);
            expect(art.w / sheet.frame_width, def.id).toBeLessThanOrEqual(1.5);
            expect(art.h / sheet.frame_height, def.id).toBeGreaterThanOrEqual(0.5);
            expect(art.h / sheet.frame_height, def.id).toBeLessThanOrEqual(1.5);
        }
    });
});

describe('still props are sized from their own sheets (doc 31 §4 D1)', () => {
    const all = Object.values(FURNITURE_REGISTRY);

    /**
     * The six original props (doc 22 §8) predate the rule below and were
     * hand-sized — `Chest` is a 40px square in one cell, `Tent` 80px in
     * 3×2 — so they are named here rather than exempted by a vague
     * predicate. Do not add to this list: a new prop derives its footprint.
     */
    const HAND_SIZED = new Set(['chest', 'sign', 'pot', 'tent', 'fence', 'campfire']);

    // Doc 42 authors new pieces on a 24px grid and draws them at 2/3 scale.
    // Their gameplay footprints predate the artwork and must not grow.
    // The thirty PixelLab pieces of 2026-10-04 are authored the same way (on
    // the 24px grid, height padded to a multiple of 3) for rows whose
    // footprints were set while they were placeholders.
    const AUTHORED_24 = new Set([
        'table', 'chair_wood', 'teaset', 'crate', 'barrel', 'bench', 'bell',
        'aquarium', 'banner', 'bed', 'bidoof_plaque', 'bookshelf', 'candle', 'chair_soft', 'clock',
        'cushion', 'fish_mount', 'flowerbed', 'lamp', 'lantern_paper', 'lantern_stone', 'mailbox',
        'painting_large', 'painting_small', 'plant_leafy', 'plant_tall', 'punching_bag', 'rug_round',
        'trophy_shelf', 'card_table', 'chess_table', 'driftwood_table', 'gummi_table', 'vase', 'weeds',
        'well', 'window',
        // Doc 58's landed crop is a 24×24 frame displayed at 16×16.
        'crop_bed_reviver',
        // The 2026-10-04 collection (docs/art/new-furniture-2026-10-04.json),
        // rug_long's real art among it: every row drawn at exactly 2/3.
        'arcade_cabinet', 'bathtub', 'beach_ball', 'beach_lifebuoy', 'beach_sandcastle',
        'beach_shell_lamp', 'beach_surfboard', 'beach_tiki_torch', 'bed_double', 'bookcase_wide',
        'bunk_bed', 'cafe_bread_basket', 'cafe_cake_stand', 'cafe_coffee_machine', 'cafe_cup_stack',
        'cafe_herb_pot', 'cafe_menu_board', 'campfire_set', 'cottage_acorn_lamp',
        'cottage_birdhouse', 'cottage_fern', 'cottage_honey_pot', 'cottage_log_stool',
        'cottage_mushroom_stool', 'craft_barrel_of_wood', 'crystal_cluster', 'crystal_geode',
        'crystal_glow_shroom', 'crystal_lamp', 'crystal_stool', 'crystal_vase', 'desk_study',
        'dining_table', 'dresser', 'explorer_bag', 'explorer_compass', 'explorer_globe',
        'explorer_map', 'explorer_poster', 'explorer_scrolls', 'extra_armchair_leather',
        'extra_bookcase_tall', 'extra_crates', 'extra_desk_writing', 'extra_dresser_small',
        'extra_fireplace_small', 'extra_fireplace_tools', 'extra_globe_blue',
        'extra_grandfather_clock', 'extra_grandfather_clock_2', 'extra_mirror_gold',
        'extra_rug_rolled', 'extra_side_table_lamp', 'extra_succulent', 'extra_teapot',
        'extra_wardrobe_small', 'festival_daruma', 'festival_drum', 'festival_fan',
        'festival_koi_flag', 'festival_lantern_stand', 'festival_wind_chime', 'fireplace',
        'fountain_stone', 'garden_beehive', 'garden_bird_bath', 'garden_lantern_post',
        'garden_scarecrow', 'garden_sunflower', 'garden_wheelbarrow', 'hammock', 'hot_spring',
        'kitchen_counter', 'kotatsu', 'market_stall', 'music_drum', 'music_gramophone',
        'music_guitar', 'music_harp', 'music_stand', 'music_violin', 'piano_upright',
        'picnic_blanket', 'pokeball_bin', 'pokeball_clock', 'pokeball_cushion', 'pokeball_lamp',
        'pokeball_shelf', 'pokeball_stool', 'rug_long', 'sofa_cozy', 'spooky_candelabra',
        'spooky_cauldron', 'spooky_crystal_ball', 'spooky_ghost_lamp', 'spooky_gravestone',
        'spooky_pumpkin', 'tech_console', 'tech_lava_lamp', 'tech_pc', 'tech_radio', 'tech_speaker',
        'tech_tv', 'tent_camping', 'toys_ball_pit', 'toys_blocks', 'toys_kite', 'toys_plush',
        'toys_rocking_horse', 'toys_train', 'wall_calendar', 'wall_guild_tapestry', 'wall_mirror',
        'wall_plant_shelf', 'wall_star_chart', 'wall_wreath', 'wardrobe_closet',
        'winter_candy_cane', 'winter_cocoa', 'winter_pine', 'winter_present', 'winter_snowman',
        'winter_stocking',
        // …and its second batch (docs/art/new-furniture-2026-10-04-b.json).
        'bath_rubber_duck', 'bath_sink', 'bath_toilet', 'bath_towel_rack', 'bed_canopy',
        'doll_bulbasaur', 'doll_charmander', 'doll_eevee', 'doll_jigglypuff', 'doll_mudkip',
        'doll_psyduck', 'doll_squirtle', 'doll_togepi', 'kitchen_fridge', 'kitchen_microwave',
        'kitchen_stove_small', 'pool_table', 'snorlax_beanbag',
        // …and the crafting stations it left for doc 53 (its `ownedBy` rows).
        'anvil', 'crafting_table', 'loom', 'potters_wheel', 'sewing_machine', 'spinning_wheel',
        'tool_rack',
        // …and what those stations make (its `craftedForDoc53` sheets).
        'clay_planter', 'clay_vase', 'cloth_banner', 'fiber_mat', 'glass_lamp', 'iron_lantern',
        'patchwork_quilt_bed', 'plank_shelf', 'plank_table', 'rustic_stool', 'twig_wreath',
        'woven_basket', 'yarn_cushion',
        // Spinda's juice press, a 24×48 sheet given its row by crafting v2.
        'cafe_juice_press',
    ]);

    /**
     * The flower crafts (2026-11-18): PixelLab 32×32 frames drawn at half
     * size on one cell, like the 16px weeds and bouquet-sized pieces beside
     * them. By the frame rule each would be a 2×2 piece, and a bouquet on a
     * table is not.
     */
    const FLOWER_CRAFT_32 = new Set(['bouquet_vase', 'bouquet_wrapped', 'wreath_flower', 'wreath_ribbon', 'weeds_clover']);

    /**
     * The approved whole-room sets' NEW rows (docs/art/furniture-sets-2026-11,
     * `art-order/<set>.json`): authored on the 24px grid and drawn at 2/3 to
     * the nearest px, so a 24×32 base module draws at 16×21. Every row with a
     * set's prefix is one.
     */
    const ROOM_SET_24 = new Set(
        Object.keys(FURNITURE_REGISTRY).filter(id => ROOM_SET_FAMILIES.some(family => id.startsWith(`${family}_`))),
    );

    /** doc 31 §3's ceiling for a sheet: 1×1 to 4×3, art may overhang upward. */
    const MAX_W = 4;
    const MAX_H = 3;

    /** Frame px → cells: ties round DOWN, so a 24px prop is one cell. */
    const cells = (px: number, max: number): number =>
        Math.min(max, Math.max(1, Math.ceil(px / CELL_PX - 0.5)));

    it('derives every D1 still prop footprint from its own frame size', () => {
        // doc 31 §4 D1's rule, checked rather than trusted: a mistyped
        // footprint is a prop drawn at the wrong scale forever, and nothing
        // at runtime complains about it.
        const derived = all.filter(
            def => !def.placeholder && !def.animated && !HAND_SIZED.has(def.id) && !AUTHORED_24.has(def.id) &&
                !CRAFTING_V2_IDS.has(def.id) && !FLOWER_CRAFT_32.has(def.id) && !ROOM_SET_24.has(def.id),
        );
        // 35 since floor_tiles' 32×32 still landed (2026-11-18) on its 2×2,
        // 51 with crafting v2's sixteen starter tents (120² frames, 4×3), and
        // 87 with the twelve new flowers' 36 beds (one 32² stage frame, 2×2).
        expect(derived.length).toBe(87);
        for (const def of derived) {
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, `${def.id} → ${def.baseTexture}`).toBeDefined();
            // Doc 58 §2.6: statues keep their 32² art on an explicit 2×1
            // footprint, with height above the floor rather than a second row.
            if (def.id.startsWith('statue_')) {
                expect(def.footprint, def.id).toEqual({ w: 2, h: 1 });
                continue;
            }
            expect(def.footprint, def.id).toEqual({
                w: cells(sheet!.frame_width, MAX_W),
                h: cells(sheet!.frame_height, MAX_H),
            });
        }
    });

    it('draws the whole-room sets\' new rows at 2/3 of their frames, to the nearest px', () => {
        expect(ROOM_SET_24.size).toBeGreaterThan(0);
        for (const id of ROOM_SET_24) {
            const def = FURNITURE_REGISTRY[id];
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, id).toMatchObject({ rows: 1 });
            expect(realFramesPerRow(sheet!), id).toBe(1);
            const frame = realFrameSize(sheet!);
            expect(artSize(def, 0), id).toEqual({ w: Math.round((frame.w * 2) / 3), h: Math.round((frame.h * 2) / 3) });
        }
    });

    it('draws the flower crafts at half their 32² frames, on one cell', () => {
        for (const id of FLOWER_CRAFT_32) {
            const def = FURNITURE_REGISTRY[id];
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, id).toMatchObject({ frame_width: 32, frame_height: 32, rows: 1 });
            expect(realFramesPerRow(sheet!), id).toBe(1);
            expect(def.footprint, id).toEqual({ w: 1, h: 1 });
            expect(artSize(def, 0), id).toEqual({ w: 16, h: 16 });
        }
    });

    it('draws every newly authored restaurant prop at the specified 24-to-16 grid scale', () => {
        for (const id of AUTHORED_24) {
            const def = FURNITURE_REGISTRY[id];
            const sheet = SHEETS.get(def.baseTexture)!;
            expect(sheet, id).toBeDefined();
            expect(realFramesPerRow(sheet), id).toBe(1);
            expect(sheet.rows, id).toBe(1);
            const frame = realFrameSize(sheet);
            // The 2026-10-06 front-on redraws and the 2026-10 perspective
            // picks are not padded to a multiple of 3, so their art is 2/3
            // to the nearest px.
            const scale = (px: number) => (isUnpaddedRedraw(def.baseTexture) ? Math.round((px * 2) / 3) : (px * 2) / 3);
            expect(artSize(def, 0), id).toEqual({ w: scale(frame.w), h: scale(frame.h) });
        }
    });

    it('fits every crafting v2 piece into its footprint near 2/3, keeping its frame\'s aspect', () => {
        // Cropped to content, so no width is a multiple of 24 and an exact
        // 2/3 would overhang a cell or fall short of two. The width goes to
        // within 4px of the footprint's (projection rule (a)), the height
        // follows the frame, and the scale stays near the standard 2/3.
        for (const { id, sheet, source } of CRAFTING_V2_PIECES) {
            const def = FURNITURE_REGISTRY[id];
            expect(def, id).toBeDefined();
            expect(def.baseTexture, id).toBe(sheet);
            const frame = realFrameSize(SHEETS.get(sheet)!);
            expect(frame, id).toEqual(source);
            const art = artSize(def, 0);
            expect(Math.abs(art.w - def.footprint.w * CELL_PX), id).toBeLessThanOrEqual(4);
            expect(Math.abs(art.w / art.h / (frame.w / frame.h) - 1), id).toBeLessThanOrEqual(0.1);
            expect(art.w / frame.w, id).toBeGreaterThanOrEqual(0.58);
            expect(art.w / frame.w, id).toBeLessThanOrEqual(0.75);
            expect(def.footprint.h, `${id} collides under its base only`).toBe(1);
        }
    });

    it('grows declared art UPWARD, and sideways only as far as the dump does', () => {
        // Upward is the whole point of `art` — a statue is taller than its
        // base, and there is nothing above it to collide with. Sideways is
        // width drawn over the cell next to it, which the editor believes is
        // free and will happily let a player place into.
        //
        // The bound is one cell, not zero, and that is the dump's doing: a
        // PMD object sheet pads its frame around the tile it stands on (a
        // 32² frame on a 16px base), and `dungeon-object-manager.ts` has
        // always drawn those frames at native size on a 24px tile. Doc 31
        // §3's "never sideways" is the spec for art somebody DRAWS; this is
        // the bound for art that already exists.
        for (const def of all) {
            if (!def.art) continue;
            expect(def.art.w, `${def.id} art is more than a cell wider than its base`)
                .toBeLessThanOrEqual((def.footprint.w + 1) * CELL_PX);
            expect(def.art.h, def.id).toBeGreaterThan(0);
        }
    });

    it('sizes the statues to the full 32² their sheets draw', () => {
        // doc 31 §4 D1's stated exception, and D2's fix for it: one cell of
        // floor, two cells of picture.
        for (const id of ['statue_guild', 'statue_dungeon', 'statue_friend']) {
            const def = FURNITURE_REGISTRY[id];
            const sheet = SHEETS.get(def.baseTexture)!;
            expect(def.art, id).toEqual({ w: sheet.frame_width, h: sheet.frame_height });
            expect(def.art!.h, id).toBeGreaterThan(def.footprint.h * CELL_PX);
        }
    });
});
