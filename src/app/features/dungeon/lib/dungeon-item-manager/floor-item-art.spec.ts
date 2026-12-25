import type { Scene } from 'phaser';
import MANIFEST from '../../../../../testing/fixtures/objects-manifest.json';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FURNITURE_REGISTRY } from '../../../../shared/config/furniture-registry';
import { EGG_ART } from '../../../../shared/config/egg-art.config';
import { EGG_ITEM_ID, ITEM_REGISTRY, getItemDef } from '../../../../shared/config/item-registry';
import { ITEM_CONFIGS } from '../../../../shared/types/dungeon-item-types';
import { exclusiveItemTexture } from '../../../../shared/config/exclusive-item-art.config';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { itemIconChain } from '../../../../shared/lib/items/item-icon';
import { FLOOR_ART_STRIP_FRAME, floorArtFit, floorItemArt, floorItemImage } from './floor-item-art';

/**
 * The floor draws a furniture piece by the same picture the bag does
 * (phearow's list, "Floor Item Icon for Furniture").
 */
describe('floorItemArt', () => {
    const FLOOR_FURNITURE = Object.values(ITEM_REGISTRY).filter(i => i.category === 'furniture' && i.floorLoot);

    it('gives every furniture piece that drops on a floor its own art, the bag\'s head link', () => {
        expect(FLOOR_FURNITURE.map(i => i.id).sort()).toEqual(['barrel', 'candle', 'crate', 'cushion']);
        for (const item of FLOOR_FURNITURE) {
            const art = floorItemArt(item.id);
            expect(art?.path, item.id).toBe(itemIconChain(item.id)[0]!.path);
            expect(art?.path, item.id).toBe(`objects/${FURNITURE_REGISTRY[item.id]!.baseTexture}.png`);
        }
    });

    it('draws those pieces from art the CDN carries, not from a picture another floor item shares', () => {
        const sheets = new Set(MANIFEST.sheets.map(s => s.image));
        const lootTextures = new Map<string, string[]>();
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (!item.floorLoot || item.category === 'furniture') continue;
            lootTextures.set(item.texture, [...(lootTextures.get(item.texture) ?? []), item.id]);
        }
        for (const item of FLOOR_FURNITURE) {
            const art = floorItemArt(item.id)!;
            expect(sheets.has(art.path.slice('objects/'.length)), item.id).toBe(true);
        }
        // The stand-ins really were other loot's pictures: the Crate was a Gravelerock.
        expect(lootTextures.get(getItemDef('crate')!.texture)).toContain('gravelerock');
        expect(lootTextures.get(getItemDef('candle')!.texture)).toContain('luminous_orb');
    });

    it('keys own art apart from item sprites, and leaves a dungeon item on its sprite', () => {
        expect(floorItemArt('crate')).toEqual({
            key: 'floor-art:objects/Crate_Wood_Front.None.png',
            path: 'objects/Crate_Wood_Front.None.png',
            strip: false,
        });
        expect(floorItemArt('oran_berry')).toBeUndefined();
        expect(floorItemArt('no_such_item')).toBeUndefined();
    });

    it("draws a lookalike's contributed icon on the floor, the bag's head link, and no other item sprite", () => {
        expect(floorItemArt('oren_berry')).toEqual({
            key: 'floor-art:item/Berry_Oren.None.png',
            path: 'item/Berry_Oren.None.png',
            strip: false,
        });
        for (const item of Object.values(ITEM_REGISTRY)) {
            if (item.category === 'furniture') continue;
            const icon = item.icon ?? item.lookalike?.icon;
            const art = floorItemArt(item.id);
            expect(art?.path, item.id).toBe(icon ?? (art ? itemIconChain(item.id)[0]!.path : undefined));
        }
        // The Dropeye Seed has no icon of its own: the floor draws its disguise sprite.
        expect(floorItemArt('dropeye_seed')).toBeUndefined();
    });

    it('marks an animated piece as a strip, as the bag does', () => {
        expect(floorItemArt('flowers_town_1')).toMatchObject({ strip: true });
    });
});

describe('floorArtFit', () => {
    it('contain-fits a still into the item sprite box, aspect kept', () => {
        expect(BALANCE.floorItemArtPx).toBe(16);
        expect(floorArtFit(24, 24, false)).toEqual({ frameWidth: 24, frameHeight: 24, scale: 16 / 24 });
        // The Candle is taller than wide: its height is what fits.
        expect(floorArtFit(24, 27, false)).toEqual({ frameWidth: 24, frameHeight: 27, scale: 16 / 27 });
        expect(floorArtFit(64, 32, false).scale).toBe(16 / 64);
    });

    it('fits a strip by its first square frame', () => {
        expect(floorArtFit(96, 24, true)).toEqual({ frameWidth: 24, frameHeight: 24, scale: 16 / 24 });
    });

    it('does not divide by an empty source', () => {
        expect(floorArtFit(0, 0, false).scale).toBe(1);
    });
});

describe('floorItemImage', () => {
    function sceneWith(loaded: Record<string, { width: number; height: number }>) {
        const frames = new Map<string, Set<string>>();
        const add = vi.fn();
        const scene = {
            textures: {
                exists: (key: string) => key in loaded,
                get: (key: string) => ({
                    source: [loaded[key]],
                    has: (frame: string) => frames.get(key)?.has(frame) ?? false,
                    add: (frame: string, ...rest: number[]) => {
                        add(key, frame, ...rest);
                        frames.set(key, new Set([...(frames.get(key) ?? []), frame]));
                    },
                }),
            },
        };
        return { scene: scene as unknown as Scene, add };
    }

    it('prefers the loaded own art over the item sprite', () => {
        const art = floorItemArt('crate')!;
        const { scene } = sceneWith({ [art.key]: { width: 24, height: 24 }, [getItemDef('crate')!.texture]: { width: 16, height: 16 } });
        expect(floorItemImage(scene, 'crate')).toEqual({ key: art.key, scale: 16 / 24 });
    });

    it('falls back to the item sprite while the own art is not loaded, and to nothing without either', () => {
        const texture = getItemDef('crate')!.texture;
        expect(floorItemImage(sceneWith({ [texture]: { width: 16, height: 16 } }).scene, 'crate')).toEqual({ key: texture, scale: 1 });
        expect(floorItemImage(sceneWith({}).scene, 'crate')).toBeNull();
    });

    it("draws a loaded lookalike icon at 1x, and the counterpart's sprite until then", () => {
        const art = floorItemArt('via_seed')!;
        const texture = getItemDef('via_seed')!.texture;
        expect(floorItemImage(sceneWith({ [art.key]: { width: 16, height: 16 }, [texture]: { width: 16, height: 16 } }).scene, 'via_seed'))
            .toEqual({ key: art.key, scale: 1 });
        expect(floorItemImage(sceneWith({ [texture]: { width: 16, height: 16 } }).scene, 'via_seed')).toEqual({ key: texture, scale: 1 });
    });

    it("draws the Life Seed's own picture, and today's blue seed until it loads or when it fails", () => {
        const art = floorItemArt('life_seed')!;
        expect(art.path).toBe('item/Seed_Life.None.png');
        const blue = { 'Seed_Blue.None': { width: 16, height: 16 } };
        expect(floorItemImage(sceneWith(blue).scene, 'life_seed')).toEqual({ key: 'Seed_Blue.None', scale: 1 });
        expect(floorItemImage(sceneWith({ ...blue, [art.key]: { width: 16, height: 16 } }).scene, 'life_seed')).toEqual({ key: art.key, scale: 1 });
    });

    it("draws the Egg on a floor from EG-8's own icon, the same file the bag shows", () => {
        // The floor loads `item/<texture>.png` (`DungeonItemManager`) and draws
        // the texture by that key; the Egg's is `Egg_Spotted.None`, not PMDO's `Egg.None`.
        const texture = ITEM_CONFIGS[EGG_ITEM_ID]!.texture;
        expect(texture).toBe('Egg_Spotted.None');
        expect(`item/${texture}.png`).toBe(EGG_ART.icon);
        expect(floorItemArt(EGG_ITEM_ID)).toBeUndefined();
        const { scene } = sceneWith({ [texture]: { width: 16, height: 16 } });
        expect(floorItemImage(scene, EGG_ITEM_ID)).toEqual({ key: 'Egg_Spotted.None', scale: 1 });
        expect(floorItemImage(sceneWith({ 'Egg.None': { width: 16, height: 16 } }).scene, EGG_ITEM_ID)).toBeNull();
    });

    it('crops a strip to its first square once, however often it is drawn', () => {
        const art = floorItemArt('flowers_town_1')!;
        const { scene, add } = sceneWith({ [art.key]: { width: 96, height: 24 } });
        const first = floorItemImage(scene, 'flowers_town_1');
        floorItemImage(scene, 'flowers_town_1');
        expect(first).toEqual({ key: art.key, frame: FLOOR_ART_STRIP_FRAME, scale: 16 / 24 });
        expect(add).toHaveBeenCalledOnce();
        expect(add).toHaveBeenCalledWith(art.key, FLOOR_ART_STRIP_FRAME, 0, 0, 0, 24, 24);
    });

    /*
     * An exclusive item (doc 88 §8 EX-7.3) has no `objects/` art, so the
     * floor draws its item sprite, the art table's look, as the bag does.
     * Until EX-1 builds the Red Silk's row, a stand-in drawn the way
     * `exclusive-item-art.spec.ts` holds every real row to is put in place.
     */
    it("draws an exclusive item by its item sprite, the art table's look", () => {
        const id = exclusiveItemId('Red Silk');
        const texture = exclusiveItemTexture('Red Silk');
        expect(texture).toBe('Silk_Red.None');
        const built = ITEM_REGISTRY[id];
        if (!built) ITEM_REGISTRY[id] = { ...getItemDef('oran_berry')!, id, name: 'Red Silk', texture };
        try {
            expect(floorItemArt(id)).toBeUndefined();
            expect(floorItemImage(sceneWith({ [texture]: { width: 16, height: 16 } }).scene, id)).toEqual({ key: texture, scale: 1 });
        } finally {
            if (!built) Reflect.deleteProperty(ITEM_REGISTRY, id);
        }
    });
});
