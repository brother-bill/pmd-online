import { describe, expect, it, vi } from 'vitest';
import { Subject } from 'rxjs';
import en from '../../../../../../public/i18n/en.json';
import es from '../../../../../../public/i18n/es.json';
import ja from '../../../../../../public/i18n/ja.json';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { InteractableRegistry, isInteractableKey } from '../../../../core/scenes/district-kit/district-interactables';
import { districtPropDepth } from '../../../../core/scenes/district-kit/district-plumbing';
import { LANTERN_DIALOG } from '../../../../core/dialogs/lantern.dialog';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LANTERN_PALETTE } from '../../../story/lib/lantern-flame';
import { lanternWallRows, type LanternWallRow } from '../../../story/lib/lantern-wall';
import { townsfolkLanterns } from '../../../story/config/lantern-townsfolk.config';
import { BLEND_ADD } from '../../../story/scenes/story-lanterns';
import { HubWorldScene } from './hub-world.scene';
import { HUB_DESCRIPTOR } from './square-stations';
import {
    LANTERN_WALL_ART,
    LANTERN_WALL_KEY,
    LANTERN_WALL_LABEL_KEY,
    LANTERN_WALL_LINES,
    LANTERN_WALL_LOOK,
    LANTERN_WALL_PLACE,
    LANTERN_WALL_PLACES,
    LANTERN_WALL_POINT,
    lanternWallFootprint,
    lanternWallGlow,
    lanternWallInteractable,
    lanternWallPromptPoint,
    lanternWallSlots,
    mountLanternWall,
} from './square-lantern-wall';
import { LANTERN_WALL_SHEET } from './square-lantern-wall-crescent';

/**
 * The lantern wall in the square (doc 92 §2.1, §2.4, §2.5): its spot, its
 * prompt, its drawn lanterns (no words, yours ribboned), its night light,
 * and the square's wiring: up from the first festival, the panel on `[E]`.
 */

function lookup(pack: unknown, key: string): unknown {
    return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], pack);
}

const TOWN = townsfolkLanterns({ act2: true, act4: false, savings: null, kecleonDinner: false });
const own = (word: string): LanternWallRow => ({ kind: 'own', text: { kind: 'word', word: word as never } });
const other = (word: string): LanternWallRow => ({ kind: 'other', text: { kind: 'word', word: word as never } });

/** A Graphics double that records what was drawn. */
function fakeGraphics() {
    const calls: { method: string; args: unknown[] }[] = [];
    const graphics: Record<string, unknown> = { destroyed: false, alpha: 1 };
    for (const method of [
        'fillStyle', 'lineStyle', 'beginPath', 'moveTo', 'lineTo', 'strokePath', 'fillRect', 'strokeRect',
        'fillTriangle', 'fillCircle',
    ]) {
        graphics[method] = (...args: unknown[]) => {
            calls.push({ method, args });
            return graphics;
        };
    }
    graphics['setDepth'] = (depth: number) => Object.assign(graphics, { depth });
    graphics['setBlendMode'] = (blendMode: number) => Object.assign(graphics, { blendMode });
    graphics['setAlpha'] = (alpha: number) => Object.assign(graphics, { alpha });
    graphics['destroy'] = () => {
        graphics['destroyed'] = true;
    };
    return { graphics, calls };
}

function fakeScene() {
    const made: { options: unknown; graphics: Record<string, unknown>; calls: { method: string; args: unknown[] }[] }[] = [];
    const scene = {
        add: {
            graphics: (options: unknown) => {
                const { graphics, calls } = fakeGraphics();
                made.push({ options, graphics, calls });
                return graphics;
            },
        },
    };
    return { scene: scene as unknown as Phaser.Scene, made };
}

describe('the lantern wall: where and what it says', () => {
    it('is a landmark of the square, named by its own key, its prompt in front of the frame', () => {
        expect(isInteractableKey(LANTERN_WALL_KEY)).toBe(true);
        expect(LANTERN_WALL_KEY).toBe(`poi:${HUB_DESCRIPTOR.key}:lantern-wall`);
        const def = lanternWallInteractable();
        expect(def).toMatchObject({ key: LANTERN_WALL_KEY, ...lanternWallPromptPoint(), label: { key: LANTERN_WALL_LABEL_KEY } });
        // In front: north of the frame's foot, on the plaza side.
        expect(def.y).toBeLessThan(lanternWallFootprint().y);
        expect(Math.abs(def.x - LANTERN_WALL_POINT.x)).toBeLessThan(LANTERN_WALL_ART.w / 2);
    });

    it("stands in today's place until the owner picks another", () => {
        expect(LANTERN_WALL_PLACE).toBe('plaza');
        expect(LANTERN_WALL_POINT).toEqual({ x: 461, y: 376 });
    });

    it('names itself and says what it is in all three packs', () => {
        for (const pack of [en, es, ja]) {
            expect(typeof lookup(pack, LANTERN_WALL_LABEL_KEY)).toBe('string');
            for (const line of LANTERN_WALL_LINES) expect(typeof lookup(pack, line)).toBe('string');
        }
    });

    it("has a foot no wider than its frame, on the frame's feet line", () => {
        const foot = lanternWallFootprint();
        expect(foot.x).toBeGreaterThanOrEqual(LANTERN_WALL_POINT.x - LANTERN_WALL_ART.w / 2);
        expect(foot.x + foot.w).toBeLessThanOrEqual(LANTERN_WALL_POINT.x + LANTERN_WALL_ART.w / 2);
        expect(foot.y + foot.h).toBe(LANTERN_WALL_POINT.y);
    });
});

describe('the lantern wall: the drawn lanterns (doc 92 §2.5)', () => {
    it("hangs yours first with a ribbon, the town's after, at most two strings of five", () => {
        const rows = lanternWallRows({ own: { word: 'blue-step', writtenAt: '', dayKey: '2026-12-16' }, townsfolk: TOWN, server: null });
        const slots = lanternWallSlots(rows);
        expect(slots).toHaveLength(LANTERN_WALL_LOOK.slots);
        expect(slots[0].own).toBe(true);
        expect(slots.slice(1).every(slot => !slot.own)).toBe(true);
        // Two strings: the first five on the upper one, the next on the lower.
        expect(new Set(slots.slice(0, 5).map(slot => slot.dy)).size).toBe(1);
        expect(slots[5].dy).toBeGreaterThan(slots[0].dy);
        // Inside the frame.
        for (const slot of slots) expect(Math.abs(slot.dx)).toBeLessThan(LANTERN_WALL_ART.w / 2);
    });

    it("draws a blank lantern as white paper (Jirachi's)", () => {
        const slots = lanternWallSlots([other('blank'), other('dusk')]);
        expect(slots.map(slot => slot.blank)).toEqual([true, false]);
    });

    it('centers a lone lantern, and spreads a string of them evenly', () => {
        expect(lanternWallSlots([own('dusk')])[0].dx).toBe(0);
        const three = lanternWallSlots([own('dusk'), other('dream'), other('bell')]).map(slot => slot.dx);
        expect(three[1]).toBe(0);
        expect(three[0]).toBe(-three[2]);
    });

    it('draws no words: paper, ink strokes, the ribbon and the glow, and nothing that writes text', () => {
        const { scene, made } = fakeScene();
        const slots = lanternWallSlots([own('dusk'), other('blank'), other('dream')]);
        const art = mountLanternWall(scene, slots);
        expect(made.map(entry => entry.options)).toEqual([{ ...LANTERN_WALL_POINT }, { ...LANTERN_WALL_POINT }]);
        expect(art.frame).toBe(made[0].graphics);
        expect(art.glow).toBe(made[1].graphics);
        const fills = made[0].calls.filter(call => call.method === 'fillStyle').map(call => call.args[0]);
        expect(fills).toContain(LANTERN_PALETTE.color);
        expect(fills).toContain(LANTERN_PALETTE.blank);
        expect(fills).toContain(LANTERN_WALL_LOOK.ribbon);
        // One ribbon: yours.
        expect(made[0].calls.filter(call => call.method === 'fillTriangle')).toHaveLength(1);
        // One glow a lantern, added light.
        expect(made[1].calls.filter(call => call.method === 'fillCircle')).toHaveLength(3);
        expect(made[1].graphics['blendMode']).toBe(BLEND_ADD);
        // Y-sorted as a prop on its feet line, the glow just over the paper.
        expect(made[0].graphics['depth']).toBe(districtPropDepth(LANTERN_WALL_POINT.y));
        expect(made[1].graphics['depth']).toBeGreaterThan(made[0].graphics['depth'] as number);
    });

    it('is lit at dusk and night and dark by day', () => {
        const day = BALANCE.lanternWall.dayGlow;
        expect(lanternWallGlow(0, day)).toBe(day);
        expect(lanternWallGlow(1, day)).toBe(1);
        expect(lanternWallGlow(0.5, day)).toBeCloseTo(day + (1 - day) / 2);
        expect(lanternWallGlow(2, day)).toBe(1);
        expect(day).toBeLessThan(0.5);
    });
});

/** The scene's own wiring, driven through the prototype (a real HubWorldScene needs a Phaser game). */
describe('HubWorldScene: the lantern wall', () => {
    const call = (scene: object, method: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

    function makeScene(options: { stands: boolean | (() => Promise<boolean>); own?: string }) {
        const { scene: phaser, made } = fakeScene();
        const crashReports = fakeCrashReports();
        const interactables = new InteractableRegistry();
        const solids: { destroyed: boolean }[] = [];
        const frameListeners: (() => void)[] = [];
        const closed = new Subject<string | null>();
        const openDialog = vi.fn(() => ({ closed }));
        const wallStands = vi.fn(typeof options.stands === 'function' ? options.stands : async () => options.stands as boolean);
        let emissiveStrength = 0;
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, phaser, {
            hubVisitId: 1,
            scene: { isActive: () => true },
            interactables,
            crashReports,
            dialogBusy: false,
            cutsceneFlag: false,
            dialogService: { openDialog },
            lanternWall: {
                wallStands,
                own: async () => (options.own ? { word: options.own, writtenAt: '', dayKey: '2026-12-16' } : null),
                townsfolk: async () => TOWN,
                cachedWall: () => null,
            },
            outdoorLightingFrame: () => ({ emissiveStrength }),
            onFrame: (_event: string, fn: () => void) => {
                frameListeners.push(fn);
                return () => frameListeners.splice(frameListeners.indexOf(fn), 1);
            },
            addSolidRect: () => {
                const solid = { destroyed: false, destroy: () => (solid.destroyed = true) };
                solids.push(solid);
                return solid;
            },
            isUiCaptured: () => false,
        }) as Record<string, unknown>;
        return {
            scene,
            made,
            interactables,
            crashReports,
            solids,
            frameListeners,
            openDialog,
            closed,
            night: (strength: number) => (emissiveStrength = strength),
            refresh: () => call(scene, 'refreshLanternWall') as Promise<void>,
        };
    }

    it('stands from the first festival on: the frame, its foot, its prompt and its light', async () => {
        const h = makeScene({ stands: true, own: 'blue-step' });
        await h.refresh();
        expect(h.made).toHaveLength(2);
        expect(h.solids).toHaveLength(1);
        expect(h.interactables.get(LANTERN_WALL_KEY)).toEqual(lanternWallInteractable());
        expect(h.frameListeners).toHaveLength(1);
        expect(h.made[1].graphics['alpha']).toBe(BALANCE.lanternWall.dayGlow);
        h.night(1);
        h.frameListeners[0]();
        expect(h.made[1].graphics['alpha']).toBe(1);
        // Nothing changed: a second read draws nothing more.
        await h.refresh();
        expect(h.made).toHaveLength(2);
    });

    it('stands as the crescent moon once its sheet is here, its label clear over it', async () => {
        const h = makeScene({ stands: true, own: 'blue-step' });
        const images: { name: string }[] = [];
        const image = (_x: number, _y: number, _key: string, name: string) => {
            const made = new Proxy({ name } as Record<string, unknown> & { name: string }, {
                get: (target, key) => (key in target ? target[key as string] : () => made),
            });
            images.push(made);
            return made;
        };
        const lit = vi.fn();
        Object.assign(h.scene, {
            add: { image },
            assetUrl: (path: string) => path,
            load: {},
            textures: { exists: () => true, get: () => ({ has: () => true }) },
            effectiveReducedMotion: () => false,
            registerLightingArt: lit,
        });
        await h.refresh();
        // Nothing drawn in code; the moon, three lanterns of a cord's two halves and two papers, one ribbon.
        expect(h.made).toEqual([]);
        expect(images.map(made => made.name).filter(name => name === 'ribbon')).toHaveLength(1);
        expect(images).toHaveLength(1 + 3 * 4 + 1);
        expect(lit).toHaveBeenCalledTimes(images.length);
        expect(h.solids).toHaveLength(1);
        const { frame } = LANTERN_WALL_SHEET;
        const target = h.interactables.targets().find(entry => entry.key === LANTERN_WALL_KEY)!;
        expect(target.y - target.labelLiftPx!).toBeLessThan(LANTERN_WALL_POINT.y - (frame.h - frame.shadow));
        // Nothing changed: a second read stands nothing more.
        await h.refresh();
        expect(images).toHaveLength(14);
    });

    it('stands in another of its places when it is moved, its foot and its prompt with it, and nothing left behind', async () => {
        const h = makeScene({ stands: true });
        const feet: unknown[] = [];
        const addSolidRect = h.scene['addSolidRect'] as (rect: unknown) => unknown;
        h.scene['addSolidRect'] = (rect: unknown) => (feet.push(rect), addSolidRect(rect));
        await h.refresh();
        for (const place of ['south-road', 'bank-corner'] as const) {
            await call(h.scene, 'moveLanternWall', place);
            const at = LANTERN_WALL_PLACES[place];
            expect(h.made.at(-1)!.options).toEqual({ ...at });
            expect(feet.at(-1)).toEqual(lanternWallFootprint(at));
            expect(h.interactables.get(LANTERN_WALL_KEY)).toEqual(lanternWallInteractable(LANTERN_WALL_ART.h, at));
            expect(h.solids.filter(solid => !solid.destroyed)).toHaveLength(1);
        }
    });

    it('stands nowhere before it', async () => {
        const h = makeScene({ stands: false });
        await h.refresh();
        expect(h.made).toEqual([]);
        expect(h.interactables.get(LANTERN_WALL_KEY)).toBeUndefined();
    });

    it('is taken down, light and foot and prompt, when the beat is gone (the dev tools reset the story)', async () => {
        let stands = true;
        const h = makeScene({ stands: async () => stands });
        await h.refresh();
        stands = false;
        await h.refresh();
        expect(h.made.every(entry => entry.graphics['destroyed'])).toBe(true);
        expect(h.solids[0].destroyed).toBe(true);
        expect(h.frameListeners).toEqual([]);
        expect(h.interactables.get(LANTERN_WALL_KEY)).toBeUndefined();
    });

    it('draws nothing for a visit that moved on while the save was read', async () => {
        const h = makeScene({ stands: true });
        const read = h.refresh();
        h.scene['hubVisitId'] = 2;
        await read;
        expect(h.made).toEqual([]);
    });

    it('reports a failure as hub/lantern-wall and leaves the square standing', async () => {
        const h = makeScene({ stands: () => Promise.reject(new Error('save closed')) });
        await h.refresh();
        expect(h.crashReports.wheres()).toEqual(['hub/lantern-wall']);
        expect(h.made).toEqual([]);
    });

    it("[E] opens the wall's panel, holds the square until it closes, then draws the wall again", async () => {
        const h = makeScene({ stands: true });
        await h.refresh();
        expect(await call(h.scene, 'interactWith', LANTERN_WALL_KEY)).toBe(true);
        expect(h.openDialog).toHaveBeenCalledWith(LANTERN_DIALOG, { data: { mode: 'wall' } });
        expect(h.scene['dialogBusy']).toBe(true);
        // The player wrote one: the wall is drawn again with it.
        (h.scene['lanternWall'] as { own: () => Promise<unknown> }).own = async () => ({ word: 'dusk', writtenAt: '', dayKey: '2026-12-16' });
        h.closed.next('dusk');
        h.closed.complete();
        await vi.waitFor(() => expect(h.made).toHaveLength(4));
        expect(h.scene['dialogBusy']).toBe(false);
        expect(h.made[0].graphics['destroyed']).toBe(true);
    });

    it('[E] opens nothing over a dialog or a story scene', async () => {
        const h = makeScene({ stands: true });
        await h.refresh();
        h.scene['dialogBusy'] = true;
        expect(await call(h.scene, 'interactWith', LANTERN_WALL_KEY)).toBe(false);
        expect(h.openDialog).not.toHaveBeenCalled();
    });
});
