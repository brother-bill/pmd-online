import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessoryFit } from '@singularity/pmd-contracts';

import { PlotScene } from './plot.scene';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { homeResidentSnap, type HomeResidentSnap } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { RoomLayout } from '../../../shared/lib/home-layout/placement';

/**
 * A house's residents wear their nudges (parent #7316): an owned resident is
 * dressed from its saved look (`AppearanceService.getLook`), and a visited
 * resident from the host's snapshot, which carries the look and its nudge
 * tokens (`HomeResidentSnap.fit`). A visitor never reads an appearance of
 * its own for somebody else's resident.
 *
 * Driven through the real `spawnResidents` over a hand-built stand-in, as the
 * dungeon specs drive their scene (`roster-coat.spec.ts`).
 */
const spawnResidents = (PlotScene.prototype as unknown as {
    spawnResidents(this: unknown, room: RoomLayout): Promise<void>;
}).spawnResidents;

const ROOM: RoomLayout = { id: 'main', w: 8, h: 6, placed: [] };
const HAT_FIT: AccessoryFit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };

function spriteStub() {
    const sprite = { setDepth: vi.fn(), setAlpha: vi.fn(), destroy: vi.fn() };
    sprite.setDepth.mockReturnValue(sprite);
    sprite.setAlpha.mockReturnValue(sprite);
    return sprite;
}

function residentScene(opts: {
    visited?: HomeResidentSnap[];
    owned?: { id: string; species: string; shiny?: boolean }[];
    looks?: Record<string, { ids: string[]; fit: AccessoryFit }>;
}) {
    const setAccessories = vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
    vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockImplementation(
        () => ({ sprite: spriteStub(), shadow: spriteStub() }) as never,
    );
    vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
    const getLook = vi.fn(async (id: string) => opts.looks?.[id] ?? { ids: [], fit: {} });
    const residentSprites = new Map<string, unknown>();
    const scene = Object.assign(Object.create(PlotScene.prototype) as object, {
        stagingGeneration: 1,
        lotView: () => null,
        visits: {
            snapshot: () => (opts.visited ? { tier: 1, residents: opts.visited } : null),
        },
        residentsService: {
            residents: async () => opts.owned ?? [],
            capacityFor: () => 6,
        },
        editor: { tier: () => 1 },
        scene: { isActive: () => true },
        interiorOpen: true,
        houseSet: {},
        houseOrigin: { x: 0, y: 0 },
        roomEffects: {},
        residentCells: (_room: RoomLayout, count: number) =>
            Array.from({ length: count }, (_, x) => ({ x, y: 1 })),
        appearance: { getLook },
        pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
        residentSprites,
        idleResident: vi.fn(),
        startResidentWander: vi.fn(),
    });
    return { scene, setAccessories, getLook, residentSprites };
}

afterEach(() => vi.restoreAllMocks());

describe("a house's residents wear their nudges (parent #7316)", () => {
    it('an owned resident is dressed from its saved look, nudges and all', async () => {
        const { scene, setAccessories, getLook, residentSprites } = residentScene({
            owned: [{ id: 'r-eevee', species: 'Eevee' }, { id: 'r-bidoof', species: 'Bidoof' }],
            looks: { 'r-eevee': { ids: ['straw-hat'], fit: HAT_FIT } },
        });

        await spawnResidents.call(scene, ROOM);

        expect(getLook).toHaveBeenCalledWith('r-eevee');
        expect(getLook).toHaveBeenCalledWith('r-bidoof');
        expect(setAccessories).toHaveBeenNthCalledWith(1, ['straw-hat'], HAT_FIT);
        expect(setAccessories).toHaveBeenNthCalledWith(2, [], {});
        expect(residentSprites.size).toBe(2);
    });

    it("a visited resident is drawn with the host's look and nudges, never a look read here", async () => {
        const { scene, setAccessories, getLook, residentSprites } = residentScene({
            visited: [
                homeResidentSnap({ species: 'Eevee', shiny: true }, ['straw-hat'], HAT_FIT),
                // A snapshot from before nudges: the pieces on their own seats.
                { species: 'Pichu', shiny: false, accessories: ['gold-pendant'] },
                // And from before looks at all: bare.
                { species: 'Bidoof', shiny: false },
            ],
        });

        await spawnResidents.call(scene, ROOM);

        expect(getLook).not.toHaveBeenCalled();
        expect(setAccessories).toHaveBeenNthCalledWith(1, ['straw-hat'], HAT_FIT);
        expect(setAccessories).toHaveBeenNthCalledWith(2, ['gold-pendant'], {});
        expect(setAccessories).toHaveBeenNthCalledWith(3, [], {});
        expect(residentSprites.size).toBe(3);
    });
});
