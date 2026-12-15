import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import LIVE from '../../../../../testing/fixtures/square-v5.json';
import OBSTACLES from '../../../../../testing/fixtures/hub-obstacles.json';
import { mapReach } from '../../../../../testing/station-reach';
import type { ObstacleFixture, PromptTarget } from '../../../../../testing/station-reach';
import { fakeCrashReports } from '../../../../../testing/fake-crash-reports';
import { InteractableRegistry, isInteractableKey } from '../../../../core/scenes/district-kit/district-interactables';
import { DISTRICT_DEPTHS, DISTRICT_LIGHTING_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { BALANCE } from '../../../../shared/config/balance.config';
import { ACT4_EPILOGUE_CAMPAIGN } from '../../../story/lib/campaigns/act4-epilogue.campaign';
import { HubWorldScene } from './hub-world.scene';
import { SQUARE_LAYOUT, squareV5Layout } from './square-layout';
import type { SquareLayout } from './square-layout';
import { SQUARE_TOWNSFOLK, poiInteractable } from './square-pois';
import { oldWellFootprint, OLD_WELL_ART } from './square-old-well';
import { HUB_DESCRIPTOR } from './square-stations';
import { parseSquareV5Contract } from './square-v5-contract';
import {
    CHALK_STAR_BEAT,
    CHALK_STAR_DEPTH,
    CHALK_STAR_KEY,
    CHALK_STAR_LABEL_KEY,
    CHALK_STAR_LINES,
    CHALK_STAR_LOOK,
    chalkStarInteractable,
    chalkStarPoints,
    chalkStarShown,
    mountChalkStar,
} from './square-chalk-star';

/**
 * The chalk star on the crossroads stone (doc 71 §10, A4-7e): shown from
 * the end of Act 4's epilogue on, drawn where Jirachi slept on every square,
 * offered by the walk-up prompt from ground a player can stand on, and said
 * in words when walked up to.
 */

const LIVE_V5 = squareV5Layout(parseSquareV5Contract(LIVE).contract!, path => path);
const LAYOUTS: readonly SquareLayout[] = [SQUARE_LAYOUT, LIVE_V5];

function readPack(lang: string): Record<string, unknown> {
    return JSON.parse(readFileSync(join(process.cwd(), `public/i18n/${lang}.json`), 'utf8')) as Record<string, unknown>;
}

function lookup(pack: Record<string, unknown>, key: string): unknown {
    return key.split('.').reduce<unknown>(
        (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
        pack,
    );
}

/** A Graphics double that records what was drawn. */
function fakeGraphics() {
    const calls: { method: string; args: unknown[] }[] = [];
    const graphics: Record<string, unknown> = { visible: true, destroyed: false };
    for (const method of ['fillStyle', 'lineStyle', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fillPath', 'strokePath', 'setDepth']) {
        graphics[method] = (...args: unknown[]) => {
            calls.push({ method, args });
            if (method === 'setDepth') graphics['depth'] = args[0];
            return graphics;
        };
    }
    graphics['setVisible'] = (visible: boolean) => {
        graphics['visible'] = visible;
        return graphics;
    };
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

describe('the chalk star: when', () => {
    it("holds on the epilogue's completion beat, the gate every A4-7e piece uses", () => {
        expect(CHALK_STAR_BEAT).toBe(ACT4_EPILOGUE_CAMPAIGN.completionBeat);
        expect(chalkStarShown(new Set([CHALK_STAR_BEAT]))).toBe(true);
        expect(chalkStarShown(new Set(['act4.complete', 'epilogue.names', CHALK_STAR_BEAT]))).toBe(true);
    });

    it('is not drawn before it: a new save, Act 4 done, or the epilogue part-played', () => {
        expect(chalkStarShown(new Set())).toBe(false);
        expect(chalkStarShown(new Set(['act4.complete']))).toBe(false);
        expect(chalkStarShown(new Set(['act4.complete', 'epilogue.names', 'epilogue.post', 'epilogue.evensong']))).toBe(false);
        // Jirachi's Week ending is not it either: the stone is only free then.
        expect(chalkStarShown(new Set(['act2.jirachi-day-7']))).toBe(false);
    });
});

describe('the chalk star: what the prompt says', () => {
    it('is a landmark of the square, named by its own key', () => {
        const row = chalkStarInteractable({ x: 10, y: 20 });
        expect(row.key).toBe(CHALK_STAR_KEY);
        expect(CHALK_STAR_KEY).toBe(`poi:${HUB_DESCRIPTOR.key}:chalk-star`);
        expect(isInteractableKey(row.key)).toBe(true);
        expect(row.label).toEqual({ key: 'story.square.poi.chalk-star.name' });
        expect(CHALK_STAR_LABEL_KEY).toBe('story.square.poi.chalk-star.name');
        expect({ x: row.x, y: row.y }).toEqual({ x: 10, y: 20 });
    });

    it('narrates its two lines with no face, as the square\'s landmarks do', () => {
        const row = chalkStarInteractable({ x: 0, y: 0 });
        expect(row.response).toEqual({
            kind: 'talk',
            lines: ['story.square.poi.chalk-star.1', 'story.square.poi.chalk-star.2'],
            faceSpeaker: false,
        });
        // The same shape `poiInteractable` gives a painted landmark.
        const poi = poiInteractable({ id: 'chalk-star', x: 0, y: 0, nameKey: CHALK_STAR_LABEL_KEY, lines: CHALK_STAR_LINES });
        expect(row).toEqual(poi);
    });

    it('says what the mark is in words, in all three packs (WCAG 1.1.1)', () => {
        for (const lang of ['en', 'es', 'ja']) {
            const pack = readPack(lang);
            for (const key of [CHALK_STAR_LABEL_KEY, ...CHALK_STAR_LINES]) {
                const text = lookup(pack, key);
                expect(typeof text, `${lang}: ${key}`).toBe('string');
                expect((text as string).trim(), `${lang}: ${key}`).not.toBe('');
            }
        }
        const en = readPack('en');
        expect(lookup(en, CHALK_STAR_LINES[0])).toMatch(/star/);
        expect(lookup(en, CHALK_STAR_LINES[0])).toMatch(/chalk/);
    });
});

describe('the chalk star: how it is drawn', () => {
    it('is a five-point star: ten corners, the points on the outer radius, top first', () => {
        const corners = chalkStarPoints();
        expect(corners).toHaveLength(10);
        expect(corners[0].x).toBeCloseTo(0);
        expect(corners[0].y).toBeCloseTo(-CHALK_STAR_LOOK.outerRadius);
        corners.forEach((corner, i) => {
            const radius = i % 2 === 0 ? CHALK_STAR_LOOK.outerRadius : CHALK_STAR_LOOK.innerRadius;
            expect(Math.hypot(corner.x, corner.y), `corner ${i}`).toBeCloseTo(radius);
        });
        // Small: it sits on the stone, inside one walker's 16 px body.
        expect(CHALK_STAR_LOOK.outerRadius * 2).toBeLessThan(16);
    });

    it('is drawn in code with Graphics at the point, chalk white, filled faintly and outlined', () => {
        const { scene, made } = fakeScene();
        const star = mountChalkStar(scene, { x: 536, y: 309 });
        expect(made).toHaveLength(1);
        expect(made[0].options).toEqual({ x: 536, y: 309 });
        expect(star).toBe(made[0].graphics);
        const calls = made[0].calls;
        const of = (method: string) => calls.filter(call => call.method === method).map(call => call.args);
        expect(of('fillStyle')).toEqual([[CHALK_STAR_LOOK.color, CHALK_STAR_LOOK.fillAlpha]]);
        expect(of('lineStyle')).toEqual([[CHALK_STAR_LOOK.lineWidth, CHALK_STAR_LOOK.color, CHALK_STAR_LOOK.lineAlpha]]);
        // One closed path through the ten corners, filled then outlined.
        const path = [...of('moveTo'), ...of('lineTo')].map(([x, y]) => ({ x, y }));
        expect(path).toEqual(chalkStarPoints());
        const methods = calls.map(call => call.method);
        expect(methods.indexOf('beginPath')).toBeLessThan(methods.indexOf('moveTo'));
        expect(methods.slice(-4)).toEqual(['closePath', 'fillPath', 'strokePath', 'setDepth']);
    });

    it('lies on the ground: under the ground light and shadow bands, every prop and every body', () => {
        const { scene, made } = fakeScene();
        mountChalkStar(scene, { x: 0, y: 0 });
        expect(made[0].graphics['depth']).toBe(CHALK_STAR_DEPTH);
        expect(CHALK_STAR_DEPTH).toBe(DISTRICT_DEPTHS.patch);
        expect(CHALK_STAR_DEPTH).toBeGreaterThan(DISTRICT_DEPTHS.below);
        expect(CHALK_STAR_DEPTH).toBeLessThan(DISTRICT_LIGHTING_DEPTHS.groundShadow);
        expect(CHALK_STAR_DEPTH).toBeLessThan(DISTRICT_DEPTHS.prop);
        expect(CHALK_STAR_DEPTH).toBeLessThan(DISTRICT_DEPTHS.actor);
    });
});

/**
 * Everything else the square's walk-up prompt can name on a layout: its
 * stations, the visitor, its landmarks, the whole cast of townsfolk (a
 * superset of any one save's), and v4/v5's sleeper under its tree.
 */
function promptTargets(layout: SquareLayout): PromptTarget[] {
    const v4 = layout.v4?.contract;
    return [
        ...layout.stations.map(station => ({
            key: station.key,
            x: station.x,
            y: station.y,
            ...(station.promptReachPx !== undefined ? { reachPx: station.promptReachPx } : {}),
        })),
        {
            key: 'visitor',
            ...layout.visitorPoint,
            ...(layout.v4 ? { reachPx: BALANCE.squarePromptReachPx.visitor } : {}),
        },
        ...layout.pois.map(poiInteractable).map(row => ({ key: row.key, x: row.x, y: row.y })),
        ...layout.townsfolk(SQUARE_TOWNSFOLK).map(row => ({ key: `townsfolk:${row.id}`, x: row.x, y: row.y })),
        ...(v4?.sleeper ? [{ key: 'sleeper', x: v4.sleeper.x, y: v4.sleeper.y }] : []),
    ];
}

/** The layout's collision, as the scene builds it. */
function reachOf(layout: SquareLayout) {
    if (layout.id === 'shipped') return mapReach(OBSTACLES as ObstacleFixture, layout.descriptor.spawnDefault);
    const contract = layout.v4!.contract;
    const fixture: ObstacleFixture = {
        source: 'feature/hub-world/square-v5/square-v5.json',
        mapWidth: contract.size.width,
        mapHeight: contract.size.height,
        colliders: contract.colliders.map(rect => ({ kind: 'rect' as const, ...rect })),
    };
    // The Old Well's rim, which the scene adds as a solid on v5 (`refreshOldWell`).
    return mapReach(fixture, layout.descriptor.spawnDefault, undefined, [oldWellFootprint(OLD_WELL_ART.h)]);
}

describe('the chalk star: where', () => {
    for (const layout of LAYOUTS) {
        describe(`on the ${layout.id} square`, () => {
            it("stands where Jirachi slept (`SquareLayout.jirachiStone`)", () => {
                const { scene, made } = fakeScene();
                mountChalkStar(scene, layout.jirachiStone);
                expect(made[0].options).toEqual({ x: layout.jirachiStone.x, y: layout.jirachiStone.y });
                const row = chalkStarInteractable(layout.jirachiStone);
                expect({ x: row.x, y: row.y }).toEqual({ ...layout.jirachiStone });
            });

            it('is offered by the walk-up prompt from ground a player can walk to', () => {
                const reach = reachOf(layout);
                const star = chalkStarInteractable(layout.jirachiStone);
                const targets = [...promptTargets(layout), { key: star.key, x: star.x, y: star.y }];
                const spot = reach.promptSpot(star.key, targets);
                expect(spot, `${layout.id}: the star is never offered`).not.toBeNull();
                // Close enough that the prompt reads as being about the star.
                expect(Math.hypot(spot!.x - star.x, spot!.y - star.y)).toBeLessThanOrEqual(24);
                expect(reach.standable(spot!)).toBe(true);
            });

            it('takes no station its spot: each one is still offered where it was', () => {
                const reach = reachOf(layout);
                const before = promptTargets(layout);
                const star = chalkStarInteractable(layout.jirachiStone);
                const after = [...before, { key: star.key, x: star.x, y: star.y }];
                for (const station of layout.stations) {
                    expect(reach.promptSpot(station.key, after), station.key).toEqual(reach.promptSpot(station.key, before));
                }
                expect(reach.promptSpot('visitor', after)).toEqual(reach.promptSpot('visitor', before));
            });
        });
    }
});

/** The scene's own wiring, driven through the prototype (a real HubWorldScene needs a Phaser game). */
describe('HubWorldScene: the chalk star on a square entry', () => {
    const call = (scene: object, method: string, ...args: unknown[]) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: unknown[]) => unknown>)[method].apply(scene, args);

    function makeScene(options: { done: boolean | (() => Promise<boolean>); cutscene?: boolean; layout?: SquareLayout }) {
        const { scene: phaser, made } = fakeScene();
        const crashReports = fakeCrashReports();
        const interactables = new InteractableRegistry();
        const hasBeat = vi.fn(typeof options.done === 'function' ? options.done : async () => options.done as boolean);
        const scene = Object.assign(Object.create(HubWorldScene.prototype) as object, phaser, {
            hubVisitId: 1,
            scene: { isActive: () => true },
            layout: options.layout ?? LIVE_V5,
            storyState: { hasBeat },
            interactables,
            cutsceneFlag: options.cutscene ?? false,
            crashReports,
        }) as Record<string, unknown>;
        return { scene, made, interactables, crashReports, hasBeat, refresh: () => call(scene, 'refreshChalkStar') as Promise<void> };
    }

    it("draws it on Jirachi's spot and offers its prompt once the epilogue is complete", async () => {
        const { scene, made, interactables, hasBeat, refresh } = makeScene({ done: true });
        await refresh();
        expect(hasBeat).toHaveBeenCalledWith(CHALK_STAR_BEAT);
        expect(made).toHaveLength(1);
        expect(made[0].options).toEqual({ ...LIVE_V5.jirachiStone });
        expect(scene['chalkStar']).toBe(made[0].graphics);
        expect(interactables.get(CHALK_STAR_KEY)).toEqual(chalkStarInteractable(LIVE_V5.jirachiStone));
        // Once a visit: a second read draws nothing more.
        await refresh();
        expect(made).toHaveLength(1);
    });

    it('draws nothing before it', async () => {
        const { scene, made, interactables, refresh } = makeScene({ done: false });
        await refresh();
        expect(made).toEqual([]);
        expect(scene['chalkStar']).toBeUndefined();
        expect(interactables.get(CHALK_STAR_KEY)).toBeUndefined();
    });

    it('stands hidden when a story scene holds the square, as the sleepers do', async () => {
        const { made, refresh } = makeScene({ done: true, cutscene: true });
        await refresh();
        expect(made[0].graphics['visible']).toBe(false);
    });

    it('takes it down when the beat is gone (the dev tools reset the story)', async () => {
        let done = true;
        const { scene, made, interactables, refresh } = makeScene({ done: async () => done });
        await refresh();
        done = false;
        await refresh();
        expect(made[0].graphics['destroyed']).toBe(true);
        expect(scene['chalkStar']).toBeUndefined();
        expect(interactables.get(CHALK_STAR_KEY)).toBeUndefined();
    });

    it('draws nothing for a visit that moved on while the beat was read', async () => {
        const { scene, made, refresh } = makeScene({ done: true });
        const read = refresh();
        scene['hubVisitId'] = 2;
        await read;
        expect(made).toEqual([]);
    });

    it('reports a failure as hub/chalk-star and leaves the square standing', async () => {
        const { crashReports, made, refresh } = makeScene({ done: () => Promise.reject(new Error('save closed')) });
        await refresh();
        expect(crashReports.wheres()).toEqual(['hub/chalk-star']);
        expect(made).toEqual([]);
    });

    it('is drawn on the shipped square too', async () => {
        const { made, refresh } = makeScene({ done: true, layout: SQUARE_LAYOUT });
        await refresh();
        const point: MapPoint = SQUARE_LAYOUT.jirachiStone;
        expect(made[0].options).toEqual({ ...point });
    });
});
