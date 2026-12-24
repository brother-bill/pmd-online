import type * as Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, type FurnitureDef } from '../../../shared/config/furniture-registry';
import { flowerStripKeysFor } from '../lib/flower-strip';
import { propKey } from './interior-set';
import { PlacedArtLoader, placedSheets } from './placed-art';

const defs: readonly FurnitureDef[] = Object.values(FURNITURE_REGISTRY);
const still = defs.find(def => def.baseTexture && !def.animated && !def.rotatedTexture && !def.turnaround && !flowerStripKeysFor(def.id))!;
const turning = defs.find(def => !def.animated && def.turnaround && /^Turn[248]_/.test(def.turnaround.sheet))!;
const flower = defs.find(def => flowerStripKeysFor(def.id))!;
const at = (...ids: string[]) => ids.map(furnitureId => ({ furnitureId }));

/** A scene whose loader brings what the CDN has, when it is told to finish. */
function setup(cdn: (path: string) => boolean = () => true) {
    const here = new Set<string>();
    const queued: [string, string][] = [];
    const heard = new Map<string, Set<() => void>>();
    const on = (name: string, call: () => void) => void heard.set(name, (heard.get(name) ?? new Set()).add(call));
    const off = (name: string, call: () => void) => void heard.get(name)?.delete(call);
    const say = (name: string) => [...heard.get(name) ?? []].forEach(call => call());
    const image = vi.fn((key: string, url: string) => void queued.push([key, url]));
    const scene = {
        textures: { exists: (key: string) => here.has(key) },
        load: { state: 0, image, start: vi.fn(), once: on, off },
        events: { on, off },
    } as unknown as Phaser.Scene;
    const finish = () => {
        for (const [key, url] of queued.splice(0)) if (cdn(url)) here.add(key);
        say('complete');
    };
    return { art: new PlacedArtLoader(scene, path => `cdn/${path}`), image, finish, leave: () => say('shutdown') };
}

describe('the pictures of what stands in a place', () => {
    it('are those of the pieces there, each once, turned views and a flower\'s strips with them', () => {
        expect([...placedSheets(at(still.id, still.id))]).toEqual([[propKey(still), still.baseTexture]]);
        expect(placedSheets(at(turning.id)).get(propKey(turning, 1))).toBe(turning.turnaround!.sheet);
        const strips = flowerStripKeysFor(flower.id)!;
        expect([...placedSheets(at(flower.id)).keys()]).toEqual(expect.arrayContaining([strips.base, strips.petals]));
        expect(placedSheets(at('no-such-piece')).size).toBe(0);
    });

    it('take a supported strip over the older side picture, and an unsupported one not', () => {
        for (const prefix of ['Turn2', 'Turn4', 'Turn8', 'Turn3', 'Other']) {
            const id = `placed-${prefix}`;
            const def = FURNITURE_REGISTRY[id] = { ...turning, id, rotatedTexture: 'Legacy_Side.None', turnaround: { ...turning.turnaround!, sheet: `${prefix}_fixture` } };
            try {
                expect(placedSheets(at(id)).get(propKey(def, 1)), prefix).toBe(/[248]$/.test(prefix) ? `${prefix}_fixture` : 'Legacy_Side.None');
            } finally {
                delete FURNITURE_REGISTRY[id];
            }
        }
    });

    it('leave an animated piece to the sheet atlas', () => {
        for (const def of defs.filter(row => row.animated)) expect(placedSheets(at(def.id)).has(propKey(def)), def.id).toBe(false);
    });

    it('are fetched once, and tell whoever drew without them', async () => {
        const { art, image, finish } = setup();
        const first = art.load(at(still.id));
        expect(image.mock.calls).toEqual([[propKey(still), `cdn/objects/${still.baseTexture}.png`]]);
        finish();
        expect(await first).toBe(true);
        expect(await art.load(at(still.id))).toBe(false);
        expect(await art.load([])).toBe(false);
        expect(image).toHaveBeenCalledOnce();
    });

    it('are not asked for again where the CDN has none', async () => {
        const { art, image, finish } = setup(() => false);
        const first = art.load(at(still.id));
        finish();
        expect(await first).toBe(false);
        expect(await art.load(at(still.id))).toBe(false);
        expect(image).toHaveBeenCalledOnce();
    });

    it('end quietly when the place is left meanwhile, and are asked for on the next visit', async () => {
        const { art, image, leave } = setup();
        const first = art.load(at(still.id));
        leave();
        expect(await first).toBe(false);
        void art.load(at(still.id));
        expect(image).toHaveBeenCalledTimes(2);
    });
});
