import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { isInteractableKey, type DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { LANTERN_DIALOG } from '../../../../core/dialogs/lantern.dialog';
import { lightingAtMinute } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingTarget } from '../../../../shared/lib/lighting/lighting.types';
import { townsfolkLanterns } from '../../../story/config/lantern-townsfolk.config';
import { LandingScene } from './landing.scene';
import { SOUTH_DESCRIPTOR } from './landing-stations';
import {
    LANTERN_WALL_KEY,
    LANTERN_WALL_LABEL_KEY,
    LANTERN_WALL_LINES,
    LANTERN_WALL_POINT,
    lanternWallFootprint,
    lanternWallInteractable,
    lanternWallPromptPoint,
} from './landing-lantern-wall';
import { CRESCENT_LOOK, CRESCENT_PATH, DRAWN_WALL_SLOTS, drawnWallLook } from './landing-lantern-wall-looks';
import { LandingLanternWall } from './landing-lantern-wall-stand';

/**
 * The lantern wall on the Landing (doc 92 §2.1, §2.4): what it says, when it
 * stands, which look it wears, and the panel on `[E]`. Its place is
 * `landing-lantern-wall-reach.spec.ts`, its art and light
 * `landing-lantern-wall-art.spec.ts`.
 */

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

const TOWN = townsfolkLanterns({ act2: true, act4: false, savings: null, kecleonDinner: false });

describe('the lantern wall: what it says', () => {
    it('is a landmark of the Landing, named by its own key, its label clear over its top', () => {
        expect(isInteractableKey(LANTERN_WALL_KEY)).toBe(true);
        expect(LANTERN_WALL_KEY).toBe(`poi:${SOUTH_DESCRIPTOR.key}:lantern-wall`);
        const { w, h, shadow } = CRESCENT_LOOK.frame;
        const def = lanternWallInteractable(w, h - shadow);
        expect(def).toMatchObject({ key: LANTERN_WALL_KEY, ...lanternWallPromptPoint(), label: { key: LANTERN_WALL_LABEL_KEY } });
        expect(def.y).toBeLessThan(lanternWallFootprint().y);
        expect(def.y - def.labelLiftPx!).toBeLessThanOrEqual(LANTERN_WALL_POINT.y - (h - shadow));
    });

    it('names itself and says what it is in all three packs, and no pack still puts it in the square', () => {
        for (const pack of [en, es, ja]) {
            expect(typeof lookup(pack, LANTERN_WALL_LABEL_KEY)).toBe('string');
            for (const line of [...LANTERN_WALL_LINES, 'story.lanterns.offer.whiscash', 'story.lanterns.wall.intro']) {
                const text = lookup(pack, line);
                expect(typeof text, line).toBe('string');
                expect(text, line).not.toMatch(/square|Old Well|plaza|Viejo Pozo|広場|いど/);
            }
        }
    });
});

/** A chainable stand-in for whatever Phaser object is made. */
function thing(record: Record<string, unknown>): Record<string, unknown> {
    record['destroyed'] = false;
    const made: Record<string, unknown> = new Proxy(record, {
        get: (target, key) => (key in target ? target[key as string] : () => made),
    });
    record['destroy'] = () => (record['destroyed'] = true);
    return made;
}

function makeHost(options: { stands?: () => Promise<boolean>; own?: string; crescent?: boolean; minute?: number } = {}) {
    const images: Record<string, unknown>[] = [];
    const solids: { destroyed: boolean }[] = [];
    const listeners: ((time: number) => void)[] = [];
    const interactables = new Map<string, DistrictInteractable>();
    const graded: unknown[] = [];
    const crashReports = fakeCrashReports();
    const painted = vi.fn();
    const known = new Set<string>(options.crescent ? [CRESCENT_LOOK.texture] : []);
    const requested: string[] = [];
    const failed: ((file: { key: string }) => void)[] = [];
    let own = options.own;
    let here = true;
    const load = {
        image: (key: string, url: string) => {
            requested.push(url);
            // The sheet is not on the CDN.
            queueMicrotask(() => failed.forEach(fn => fn({ key })));
        },
        on: (_event: string, fn: (file: { key: string }) => void) => failed.push(fn),
        once: () => load,
        off: () => load,
        start: () => undefined,
        isLoading: () => false,
    };
    const scene = {
        add: { image: (_x: number, _y: number, key: string, frame?: string) => {
            const made = thing({ key, frame });
            images.push(made);
            return made;
        } },
        assetUrl: (path: string) => path,
        load,
        textures: {
            exists: (key: string) => known.has(key),
            get: () => ({ has: () => true, setFilter: () => undefined, getSourceImage: () => ({}) }),
            remove: (key: string) => known.delete(key),
            createCanvas: (key: string) => {
                known.add(key);
                const pixels = { data: new Uint8ClampedArray(4) };
                const context = { fillStyle: '', fillRect: painted, drawImage: () => undefined, getImageData: () => pixels, putImageData: () => undefined };
                return { getContext: () => context, refresh: () => undefined, setFilter: () => undefined };
            },
        },
        time: { now: 0, delayedCall: () => undefined },
    };
    const wall = new LandingLanternWall({
        scene: scene as unknown as Phaser.Scene,
        wall: {
            wallStands: options.stands ?? (async () => true),
            own: async () => (own ? { word: own as never, writtenAt: '', dayKey: '2026-12-16' } : null),
            townsfolk: async () => TOWN,
            cachedWall: () => null,
        },
        painting: 'painting',
        crashReports,
        visit: () => () => here,
        frame: () => lightingAtMinute(options.minute ?? 13 * 60),
        reducedMotion: () => true,
        stagedNight: () => false,
        grade: (target: LightingTarget) => graded.push(target.sprite),
        onUpdate: listener => {
            listeners.push(listener);
            return () => listeners.splice(listeners.indexOf(listener), 1);
        },
        addSolid: () => {
            const solid = { destroyed: false, destroy: () => (solid.destroyed = true) };
            solids.push(solid);
            return solid;
        },
        addInteractable: def => interactables.set(def.key, def),
        removeInteractable: key => interactables.delete(key),
    });
    return {
        wall, images, solids, listeners, interactables, graded, crashReports, painted, requested,
        write: (word: string) => (own = word),
        leave: () => (here = false),
        standing: () => images.filter(image => !image['destroyed']),
    };
}

describe('the lantern wall: when it stands', () => {
    it('stands as the crescent once its sheet is here: three lanterns, its foot, its prompt, and one listener for its light', async () => {
        const h = makeHost({ own: 'blue-step', crescent: true });
        await h.wall.refresh();
        expect(h.wall.stands).toBe(true);
        expect(h.painted).not.toHaveBeenCalled();
        expect(h.images.filter(image => /^(red|blank)$/.test(String(image['frame'])))).toHaveLength(3);
        expect(h.solids).toHaveLength(1);
        expect(h.listeners).toHaveLength(1);
        const { w, h: height, shadow } = CRESCENT_LOOK.frame;
        expect(h.interactables.get(LANTERN_WALL_KEY)).toEqual(lanternWallInteractable(w, height - shadow));
        // The town's night grades the moon, not what gives light.
        expect(h.graded).toContain(h.images[0]);
        expect(h.images.filter(image => String(image['frame']).endsWith('-lit')).some(image => h.graded.includes(image))).toBe(false);
        // Nothing changed: a second read stands nothing more.
        const made = h.images.length;
        await h.wall.refresh();
        expect(h.images).toHaveLength(made);
    });

    it('stands in the same place drawn in code while the sheet is not here, up to ten lanterns on it', async () => {
        const h = makeHost({ own: 'blue-step' });
        await h.wall.refresh();
        expect(h.requested).toEqual([CRESCENT_PATH]);
        expect(h.painted).toHaveBeenCalled();
        expect(h.images[0]['key']).toBe(drawnWallLook(0).texture);
        expect(h.images.filter(image => /^(red|blank)$/.test(String(image['frame'])))).toHaveLength(Math.min(DRAWN_WALL_SLOTS, TOWN.length + 1));
        expect(h.solids).toHaveLength(1);
        expect(h.interactables.get(LANTERN_WALL_KEY)).toMatchObject(lanternWallPromptPoint());
    });

    it('stands nowhere before the first festival', async () => {
        const h = makeHost({ stands: async () => false });
        await h.wall.refresh();
        expect(h.images).toEqual([]);
        expect(h.interactables.size).toBe(0);
        expect(h.wall.stands).toBe(false);
    });

    it('is taken down, light and foot and prompt, when the beat is gone (the dev tools reset the story)', async () => {
        let stands = true;
        const h = makeHost({ stands: async () => stands, crescent: true });
        await h.wall.refresh();
        stands = false;
        await h.wall.refresh();
        expect(h.standing()).toEqual([]);
        expect(h.solids[0].destroyed).toBe(true);
        expect(h.listeners).toEqual([]);
        expect(h.interactables.size).toBe(0);
    });

    it('is drawn again with a lantern just written', async () => {
        const h = makeHost({ crescent: true });
        await h.wall.refresh();
        const before = h.standing().length;
        h.write('dusk');
        await h.wall.refresh();
        expect(h.solids.map(solid => solid.destroyed)).toEqual([true, false]);
        // Yours has a ribbon, by day and lit.
        expect(h.standing()).toHaveLength(before + 2);
    });

    it('draws nothing for a player who left, or for a wall taken down, while the save was read', async () => {
        const left = makeHost({ crescent: true });
        const reading = left.wall.refresh();
        left.leave();
        await reading;
        expect(left.images).toEqual([]);

        const down = makeHost({ crescent: true });
        const again = down.wall.refresh();
        down.wall.takeDown();
        await again;
        expect(down.images).toEqual([]);
    });

    it('reports a failure as landing/lantern-wall and leaves the shore standing', async () => {
        const h = makeHost({ stands: () => Promise.reject(new Error('save closed')) });
        await expect(h.wall.refresh()).resolves.toBeUndefined();
        expect(h.crashReports.wheres()).toEqual(['landing/lantern-wall']);
        expect(h.images).toEqual([]);
    });
});

/** The scene's own wiring, driven through the prototype (a real LandingScene needs a Phaser game). */
describe('LandingScene: the lantern wall', () => {
    const call = (scene: object, method: string, ...args: unknown[]) =>
        (LandingScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

    function makeScene() {
        const closed = new Subject<string | null>();
        const openDialog = vi.fn(() => ({ closed }));
        const lanternStand = { stands: true, refresh: vi.fn(async () => {}), takeDown: vi.fn() };
        const scene = Object.assign(Object.create(LandingScene.prototype) as object, {
            scene: { isActive: () => true },
            crashReports: fakeCrashReports(),
            dialogBusy: false,
            cutsceneFlag: false,
            dialogService: { openDialog },
            lanternStand,
            isUiCaptured: () => false,
        }) as Record<string, unknown>;
        return { scene, openDialog, closed, lanternStand };
    }

    it("[E] opens the wall's panel, holds the map until it closes, then draws the wall again", async () => {
        const h = makeScene();
        expect(await call(h.scene, 'interactWith', LANTERN_WALL_KEY)).toBe(true);
        expect(h.openDialog).toHaveBeenCalledWith(LANTERN_DIALOG, { data: { mode: 'wall' } });
        expect(h.scene['dialogBusy']).toBe(true);
        expect(h.lanternStand.refresh).not.toHaveBeenCalled();
        h.closed.next('dusk');
        h.closed.complete();
        await vi.waitFor(() => expect(h.lanternStand.refresh).toHaveBeenCalledOnce());
        expect(h.scene['dialogBusy']).toBe(false);
    });

    it('[E] opens nothing over a dialog or a story scene', async () => {
        const h = makeScene();
        h.scene['dialogBusy'] = true;
        expect(await call(h.scene, 'interactWith', LANTERN_WALL_KEY)).toBe(false);
        expect(h.openDialog).not.toHaveBeenCalled();
    });
});
