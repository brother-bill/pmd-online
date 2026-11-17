import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatterConditions } from '../../../../shared/config/town/hub-chatter';
import { InteractableRegistry } from '../../../../core/scenes/district-kit/district-interactables';
import type { SquareTownsfolk, TownsfolkLineSet, TownsfolkLook } from './square-pois';
import { townsfolkInteractable, townsfolkLook } from './square-pois';
import { SQUARE_LAYOUT } from './square-layout';
import { HubWorldScene } from './hub-world.scene';

/**
 * `HubWorldScene`'s half of gated townsfolk lines (square-pois.ts): which
 * set a neighbour is stood up with, and what moves mid-visit. Run on the
 * scene's own methods against a stub `this`, the way `square-lighting.spec.ts`
 * drives the square — the sprite load itself is `createTownsfolkOne`'s and
 * the set choice is `square-pois.spec.ts`'s.
 */

vi.mock('phaser', async () => (await import('../../../../../testing/phaser.mock')).phaserModuleMock());

/** Made-up neighbours: no shipped row is gated yet. */
const ROWS = (() => {
    const base = { species: 'Psyduck', dexNo: 54, x: 0, y: 0, facing: 'down' } as const;
    const rows: SquareTownsfolk[] = [
        {
            ...base,
            id: 'psyduck',
            response: {
                kind: 'talk',
                sets: [
                    // Lines only: may take over mid-visit.
                    { requires: { beats: ['act1.lugia'] }, lines: ['lugia.1', 'lugia.2'] },
                    // A new coat: waits for the next visit.
                    {
                        requires: { choice: { id: 'act1.awakening', is: 'calm' } },
                        lines: ['shiny.1', 'shiny.2'],
                        sprite: { variant: { shiny: true } },
                    },
                    { lines: ['plain.1', 'plain.2'] },
                ],
            },
        },
        {
            ...base,
            id: 'latecomer',
            response: {
                kind: 'talk',
                sets: [{ requires: { beats: ['act2.start'] }, lines: ['late.1', 'late.2'] }],
            },
        },
    ];
    return rows;
})();

afterEach(() => vi.restoreAllMocks());

const call = (scene: object, method: string, ...args: unknown[]): unknown =>
    (HubWorldScene.prototype as unknown as Record<string, (...args: unknown[]) => unknown>)[method].apply(
        scene,
        args,
    );

function conditions(over: Partial<ChatterConditions> = {}): ChatterConditions {
    return {
        rankTier: 1,
        beats: new Set(),
        choices: {},
        standing: {},
        weekday: 5,
        visitor: null,
        partySize: 1,
        partySpecies: new Set(['Pikachu']),
        hasCast: true,
        ...over,
    };
}

/** The scene's own fields and seams, and nothing else. */
function stubScene(initial: ChatterConditions) {
    let current = initial;
    let revision = 0;
    const handlers: (() => void)[] = [];
    const interactables = new InteractableRegistry<object>();
    const stood: { id: string; set: TownsfolkLineSet | null }[] = [];
    const scene = {
        hubVisitId: 1,
        layout: SQUARE_LAYOUT,
        townsfolkRows: ROWS,
        scene: { isActive: () => true },
        chatterService: { conditions: async () => current },
        storyState: { revision: () => revision },
        townsfolkLooks: new Map<string, TownsfolkLook>(),
        interactables,
        // BaseScene's frame listener, reduced to the frames a test steps.
        onFrame: (_: string, fn: () => void) => {
            handlers.push(fn);
            return () => undefined;
        },
        addInteractable(def: never, body: object) {
            interactables.add(def, body);
        },
        // The sprite load, reduced to what it records.
        async createTownsfolkOne(row: SquareTownsfolk, set: TownsfolkLineSet | null) {
            stood.push({ id: row.id, set });
            scene.townsfolkLooks.set(row.id, townsfolkLook(row, set));
            scene.addInteractable(townsfolkInteractable(row, set) as never, {});
        },
        refreshTownsfolkLines: () => call(scene, 'refreshTownsfolkLines'),
        watchTownsfolkLines: () => call(scene, 'watchTownsfolkLines'),
    };
    return {
        scene,
        stood,
        set: (next: ChatterConditions) => (current = next),
        write: () => (revision += 1),
        frame: () => handlers.forEach(fn => fn()),
        lines: (id: string) => {
            const def = interactables.get(`npc:HubWorldScene:${id}`);
            return def?.response.kind === 'talk' ? def.response.lines : undefined;
        },
    };
}

/** Let every queued `await` in a refresh run out. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('HubWorldScene townsfolk line sets', () => {
    it('stands each neighbour up with the first set that holds, and nobody whose sets all fail', async () => {
        const calm = conditions({ choices: { 'act1.awakening': 'calm' } });
        const s = stubScene(calm);
        await call(s.scene, 'createTownsfolk');
        expect(s.stood.map(row => row.id)).toEqual(['psyduck']);
        expect(s.stood[0].set?.lines).toEqual(['shiny.1', 'shiny.2']);
        expect(s.scene.townsfolkLooks.get('psyduck')?.variant).toEqual({ shiny: true });
        expect(s.lines('latecomer')).toBeUndefined();
    });

    it('re-picks the lines when the story is written, but never a set with another look', async () => {
        const s = stubScene(conditions());
        await call(s.scene, 'createTownsfolk');
        expect(s.lines('psyduck')).toEqual(['plain.1', 'plain.2']);

        // A choice that would make them shiny: lines and coat wait together.
        s.set(conditions({ choices: { 'act1.awakening': 'calm' } }));
        s.write();
        s.frame();
        await settle();
        expect(s.lines('psyduck')).toEqual(['plain.1', 'plain.2']);

        // A beat whose set keeps the plain coat: the lines move now.
        s.set(conditions({ beats: new Set(['act1.lugia']) }));
        s.write();
        s.frame();
        await settle();
        expect(s.lines('psyduck')).toEqual(['lugia.1', 'lugia.2']);

        // Nobody arrives mid-visit either.
        s.set(conditions({ beats: new Set(['act2.start']) }));
        s.write();
        s.frame();
        await settle();
        expect(s.lines('latecomer')).toBeUndefined();
    });

    it('does not re-read on a frame with no story write', async () => {
        const s = stubScene(conditions());
        await call(s.scene, 'createTownsfolk');
        const read = vi.spyOn(s.scene.chatterService, 'conditions');
        s.frame();
        s.frame();
        expect(read).not.toHaveBeenCalled();
        s.write();
        s.frame();
        s.frame();
        expect(read).toHaveBeenCalledTimes(1);
    });

    it('drops a refresh that lands after the visit ended', async () => {
        const s = stubScene(conditions());
        await call(s.scene, 'createTownsfolk');
        s.set(conditions({ beats: new Set(['act1.lugia']) }));
        const refresh = call(s.scene, 'refreshTownsfolkLines') as Promise<void>;
        s.scene.hubVisitId = 2;
        await refresh;
        expect(s.lines('psyduck')).toEqual(['plain.1', 'plain.2']);
    });
});
