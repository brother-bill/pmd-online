import { describe, expect, it } from 'vitest';
import MANIFEST from '../../../../testing/fixtures/objects-manifest.json';
import { realFramesPerRow } from '../../../../testing/objects-manifest-stills';
import { FLOWER_STAGE_STRIP_SHEETS } from '../../config/flower-genetics';
import { FURNITURE_REGISTRY } from '../../config/furniture-registry';
import { EGG_ART } from '../../config/egg-art.config';
import { EGG_ITEM_ID, ITEM_REGISTRY, getItemDef, isLookalike } from '../../config/item-registry';
import { EXCLUSIVE_ITEM_ART, exclusiveItemTexture } from '../../config/exclusive-item-art.config';
import { exclusiveItemId } from '../../config/exclusive-items/exclusive-item-id';
import { SWATCH_LIST } from '../../config/swatch-registry';
import { hasItemIcon, itemIconChain } from './item-icon';

/**
 * The item-icon chain (owner request 2026-10-04): a furniture piece's bag
 * icon is its own `objects/` art, and the generic `item/` sprite it used to
 * share with thirty other pieces is only the fallback behind it.
 */
/** Waiting for their own icons (`PENDING_UPLOAD`). */
const UNDRAWN = ['wellspring_mask', 'hearthflame_mask', 'cornerstone_mask', 'rusted_sword', 'rusted_shield', 'dna_splicers', 'n_solarizer', 'n_lunarizer'];

describe('itemIconChain', () => {
    const FURNITURE = Object.values(FURNITURE_REGISTRY);
    const SHEETS = new Map(MANIFEST.sheets.map(s => [s.key, s]));

    it('draws a still prop from its own object frame, then its item sprite', () => {
        // Bookshelf and Lantern shared a dungeon-item stick before this.
        const bookshelf = getItemDef('bookshelf')!;
        expect(itemIconChain('bookshelf')).toEqual([
            { path: 'objects/Bookshelf_Small_Front.None.png', strip: false },
            { path: `item/${bookshelf.texture}.png`, strip: false },
        ]);
        expect(itemIconChain('lantern_paper')[0]).toEqual({
            path: 'objects/Lantern_Paper.None.png',
            strip: false,
        });
    });

    it('marks an animated prop as a strip, so only frame 0 shows', () => {
        const [own, fallback] = itemIconChain('flowers_town_1');
        expect(own).toEqual({ path: 'objects/Flowers_Town_1.Flip.png', strip: true });
        expect(fallback).toEqual({ path: `item/${getItemDef('flowers_town_1')!.texture}.png`, strip: false });
    });

    it('tries every furniture row\'s own picture first: none is a placeholder now', () => {
        // The last one, floor_tiles, got its art on 2026-11-18.
        expect(FURNITURE.filter(f => f.placeholder).map(f => f.id)).toEqual([]);
        for (const f of FURNITURE) {
            if (FLOWER_STAGE_STRIP_SHEETS.has(f.baseTexture)) continue;
            expect(itemIconChain(f.id)[0]?.path, f.id).toBe(`objects/${f.baseTexture}.png`);
        }
    });

    it('draws a bed on a flower stage strip by its seed icon: no one frame of the strip is the plant', () => {
        const beds = FURNITURE.filter(f => FLOWER_STAGE_STRIP_SHEETS.has(f.baseTexture));
        // The art order's twelve new breeds, three beds each.
        expect(beds).toHaveLength(36);
        for (const f of beds) expect(itemIconChain(f.id), f.id).toEqual([{ path: `item/${f.itemTexture}.png`, strip: false }]);
    });

    it('leaves a dungeon item exactly as it was', () => {
        expect(itemIconChain('oran_berry')).toEqual([
            { path: `item/${getItemDef('oran_berry')!.texture}.png`, strip: false },
        ]);
    });

    it("draws the Egg in the bag from EG-8's own icon, the registry's texture, and nothing of PMDO's", () => {
        expect(getItemDef(EGG_ITEM_ID)!.texture).toBe('Egg_Spotted.None');
        expect(itemIconChain(EGG_ITEM_ID)).toEqual([{ path: EGG_ART.icon, strip: false }]);
        expect(itemIconChain(EGG_ITEM_ID).some(icon => icon.path === 'item/Egg.None.png')).toBe(false);
    });

    it("draws a lookalike from its contributed icon, with its counterpart's sprite behind it", () => {
        const drawn = Object.values(ITEM_REGISTRY).filter(def => def.lookalike?.icon);
        expect(drawn.map(def => def.id).sort()).toEqual([
            'dough_seed', 'gone_pebble', 'gravelyrock', 'mix_elixir', 'oren_berry',
            'reviser_seed', 'slip_seed', 'via_seed', 'wander_gummi',
        ]);
        expect(itemIconChain('oren_berry')).toEqual([
            { path: 'item/Berry_Oren.None.png', strip: false },
            { path: 'item/Berry_Oran.None.png', strip: false },
        ]);
        for (const def of drawn) {
            expect(def.lookalike!.icon, def.id).toMatch(/^item\/[A-Za-z0-9_]+\.None\.png$/);
            expect(def.lookalike!.icon, def.id).not.toBe(`item/${def.texture}.png`);
        }
        // A lookalike nobody drew keeps its disguise sprite alone.
        const undrawn = Object.values(ITEM_REGISTRY).filter(def => isLookalike(def) && !def.lookalike?.icon);
        expect(undrawn.map(def => def.id).sort()).toEqual(['dropeye_seed', 'gaggle_specs', 'no_slip_cap', 'yray_specs']);
        for (const def of undrawn) expect(itemIconChain(def.id)).toEqual([{ path: `item/${def.texture}.png`, strip: false }]);
        expect(itemIconChain('plain_seed')).toEqual([{ path: `item/${getItemDef('plain_seed')!.texture}.png`, strip: false }]);
    });

    it("draws the Life Seed's own picture, with the blue seed behind it, and gives only the undrawn masks, Zygardite, Rusted Sword and Shield and fusion tools another `icon`", () => {
        expect(itemIconChain('life_seed')).toEqual([
            { path: 'item/Seed_Life.None.png', strip: false },
            { path: 'item/Seed_Blue.None.png', strip: false },
        ]);
        // Registry order: the Zygardite stands right after the masks.
        expect(Object.values(ITEM_REGISTRY).filter(def => def.icon).map(def => def.id))
            .toEqual(['life_seed', ...UNDRAWN.slice(0, 3), 'zygardite', ...UNDRAWN.slice(3)]);
        // Its icon waits on `PENDING_UPLOAD` (doc 114 §10); the green stone stands in.
        expect(itemIconChain('zygardite').map(icon => icon.path)).toEqual(['item/Mega_Zygardite.None.png', 'item/Stone_Green.None.png']);
    });

    it('asks for a mask’s, a Rusted item’s or a fusion tool’s own icon and for no stand-in, so a bag shows its "?" until it is drawn (doc 109 §11 and §12, doc 113 §10)', () => {
        const bare = Object.values(ITEM_REGISTRY).filter(def => !def.texture);
        expect(bare.map(def => def.id)).toEqual(UNDRAWN);
        for (const def of bare) {
            const path = `item/${def.name.replace(' ', '_')}.None.png`;
            expect(itemIconChain(def.id)).toEqual([{ path, strip: false }]);
        }
    });

    it('has nothing for an id the registry does not know', () => {
        expect(itemIconChain('no_such_item')).toEqual([]);
        expect(hasItemIcon('no_such_item')).toBe(false);
        expect(hasItemIcon('oran_berry')).toBe(true);
    });

    it('draws a sheet swatch from its strip and leaves an atlas swatch on its section icon', () => {
        const sheet = SWATCH_LIST.find(s => s.id === 'swatch_floor_tidepool')!;
        expect(itemIconChain(sheet.id)[0]).toEqual({ path: 'objects/Sea_Cradle.None.png', strip: true });
        const atlas = SWATCH_LIST.find(s => s.art.kind === 'atlas')!;
        expect(itemIconChain(atlas.id)).toEqual([
            { path: `item/${getItemDef(atlas.id)!.texture}.png`, strip: false },
        ]);
    });

    it('gives every furniture row with art an object link, and keeps its item sprite behind it', () => {
        for (const def of FURNITURE) {
            const chain = itemIconChain(def.id);
            expect(chain.at(-1), def.id).toEqual({ path: `item/${def.itemTexture}.png`, strip: false });
            expect(chain.length, def.id).toBe(def.placeholder || FLOWER_STAGE_STRIP_SHEETS.has(def.baseTexture) ? 1 : 2);
        }
    });

    /*
     * The crop is "a square as tall as the strip", which is frame 0 only
     * when the strip is ONE row of SQUARE frames — and a still must be one
     * frame, or contain-fitting it would draw the whole sheet. Held against
     * the committed manifest fixture, for every link that is on the CDN.
     */
    it('only ever crops a one-row strip of square frames, and never crops a still', () => {
        const ids = [...FURNITURE.map(f => f.id), ...SWATCH_LIST.map(s => s.id)];
        let checked = 0;
        for (const id of ids) {
            const own = itemIconChain(id)[0];
            if (!own?.path.startsWith('objects/')) continue;
            const key = own.path.slice('objects/'.length, -'.png'.length);
            const sheet = SHEETS.get(key);
            // Five sheet swatches name D5 exports the CDN does not carry yet;
            // they 404 and fall back, which the component handles.
            if (!sheet) continue;
            checked++;
            if (own.strip) {
                expect(sheet.rows, id).toBe(1);
                expect(sheet.frame_width, id).toBe(sheet.frame_height);
                expect(sheet.frames_per_row, id).toBeGreaterThan(1);
            } else {
                // `realFramesPerRow`: a 2:1 still the manifest slices in two
                // (objects-manifest-stills.ts) is still one picture here.
                expect(sheet.rows * realFramesPerRow(sheet), id).toBe(1);
            }
        }
        expect(checked).toBeGreaterThan(50);
    });

    /*
     * An exclusive item (doc 88 §8 EX-7.3) has no art of its own beyond the
     * item sprite its row names, and that row's `texture` comes from the
     * art table (`exclusive-item-art.spec.ts`). So its whole chain is the
     * table's key: nothing under its bag id (furniture, a swatch, the Egg)
     * may put another picture ahead of it. Until EX-1 builds a row, a
     * stand-in drawn the way the guard holds it to is put in place for the
     * read and taken out again.
     */
    it("ends an exclusive item's chain at its table key, the only link", () => {
        let checked = 0;
        for (const art of EXCLUSIVE_ITEM_ART) {
            const id = exclusiveItemId(art.name);
            // A bag id another row already holds is the guard's list, not this.
            if (ITEM_REGISTRY[id] && ITEM_REGISTRY[id].exclusive?.eosName !== art.name) continue;
            expect(withExclusiveRow(art.name, () => itemIconChain(id)), art.name).toEqual([
                { path: art.key, strip: false },
            ]);
            checked++;
        }
        expect(checked).toBeGreaterThan(900);
        expect(withExclusiveRow('Red Silk', () => itemIconChain('red_silk'))).toEqual([
            { path: 'item/Silk_Red.None.png', strip: false },
        ]);
    });
});

/**
 * Reads with the exclusive item's registry row in place: the real one once
 * EX-1 has built it, else a stand-in whose `texture` is the table's, as the
 * guard holds every real row to.
 */
function withExclusiveRow<T>(eosName: string, read: () => T): T {
    const id = exclusiveItemId(eosName);
    if (ITEM_REGISTRY[id]) return read();
    ITEM_REGISTRY[id] = { ...getItemDef('oran_berry')!, id, name: eosName, texture: exclusiveItemTexture(eosName) };
    try {
        return read();
    } finally {
        Reflect.deleteProperty(ITEM_REGISTRY, id);
    }
}
