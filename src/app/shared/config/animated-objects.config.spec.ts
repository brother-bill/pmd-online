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
    // The turnarounds of the old furniture: nothing draws them any more. They stay
    // on the CDN, and so in the fixture, until their removal is approved.
    const retiredTurnarounds = new Set(MANIFEST.sheets.map(sheet => sheet.key).filter(key => /^Turn[248]_/.test(key) && !turnaroundSheets.has(key)));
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
        s => realFramesPerRow(s) > 1 && !turnaroundSheets.has(s.key) && !retiredTurnarounds.has(s.key) &&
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
        expect(turnaroundSheets.size + retiredTurnarounds.size).toBeGreaterThan(0);
        for (const key of [...turnaroundSheets, ...retiredTurnarounds]) {
            const sheet = SHEETS.get(key);
            expect(sheet, `${key} is not in objects/manifest.json`).toBeDefined();
            expect(sheet!.rows, key).toBe(1);
            expect([2, 4, 8], key).toContain(sheet!.frames_per_row);
            expect(ANIMATED_OBJECTS[key], `${key} must not animate between directions`).toBeUndefined();
        }
    });

    it('keeps every sheet the CDN has, the retired ones too', () => {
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
     * hand-sized — `Tent` is an 80px square in
     * 3×2 — so they are named here rather than exempted by a vague
     * predicate. Do not add to this list: a new prop derives its footprint.
     */
    const HAND_SIZED = new Set(['sign', 'pot', 'tent', 'fence', 'campfire']);

    // Doc 42 authors new pieces on a 24px grid and draws them at 2/3 scale.
    // Their gameplay footprints predate the artwork and must not grow.
    const AUTHORED_24 = new Set([
        'table', 'chair_wood', 'teaset', 'crate', 'barrel', 'bench', 'bed', 'bidoof_plaque', 'bookshelf',
        'candle', 'clock', 'flowerbed', 'lamp', 'lantern_paper', 'lantern_stone', 'mailbox', 'painting_small',
        'plant_leafy', 'vase', 'weeds', 'window', 'rug_long', 'crafting_table',
        // Doc 58's landed crop is a 24×24 frame displayed at 16×16.
        'crop_bed_reviver',
    ]);

    /**
     * The flower crafts (2026-11-18): PixelLab 32×32 frames drawn at half
     * size on one cell, like the 16px weeds and bouquet-sized pieces beside
     * them. By the frame rule each would be a 2×2 piece, and a bouquet on a
     * table is not.
     */
    const FLOWER_CRAFT_32 = new Set(['weeds_clover']);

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
                !FLOWER_CRAFT_32.has(def.id),
        );
        // 36 of them the twelve new flowers' beds (one 32² stage frame, 2×2).
        expect(derived.length).toBe(44);
        for (const def of derived) {
            const sheet = SHEETS.get(def.baseTexture);
            expect(sheet, `${def.id} → ${def.baseTexture}`).toBeDefined();
            expect(def.footprint, def.id).toEqual({
                w: cells(sheet!.frame_width, MAX_W),
                h: cells(sheet!.frame_height, MAX_H),
            });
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
            // A frame that is not padded to a multiple of 3 is 2/3 to the nearest px.
            const scale = (px: number) => Math.round((px * 2) / 3);
            expect(artSize(def, 0), id).toEqual({ w: scale(frame.w), h: scale(frame.h) });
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
});
