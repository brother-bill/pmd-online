import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessoryFit } from '@singularity/pmd-contracts';

import { DungeonScene } from './dungeon.scene';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system';
import { PMDAnimationDriver } from '../../../shared/lib/pokemon-sprite/pmd-animation-driver';
import { formatAccessoryLook, parseAccessoryLook } from '../../../shared/config/accessories.config';
import type { PmdRosterEntry } from '../../../core/services/database/database.service';

/**
 * The player's own Pokémon wear their nudges underground (parent #7316): the
 * leader's look binding hands its nudges to the body AND to presence (one
 * look string, so a teammate's ghost of this leader wears them too), and a
 * party ally is dressed with its saved look, nudges and all.
 *
 * Private methods are driven through `DungeonScene.prototype[...].call` over
 * a hand-built stand-in, as `roster-coat.spec.ts` and `mega-stone-off.spec.ts`
 * do.
 */
type Call = (...args: unknown[]) => unknown;
const method = (name: string): Call =>
    (DungeonScene.prototype as unknown as Record<string, Call>)[name];

const HAT_FIT: AccessoryFit = { hat: { x: 2, y: -1, rotation: 15, layer: 'behind' } };
const IDS = ['straw-hat'];

function entry(overrides: Partial<PmdRosterEntry> = {}): PmdRosterEntry {
    return {
        id: 'r1',
        species: 'Pikachu',
        dexNo: 25,
        level: 20,
        xp: 0,
        moves: ['Thunder Shock'],
        heldItem: null,
        partySlot: 0,
        ...overrides,
    } as PmdRosterEntry;
}

afterEach(() => vi.restoreAllMocks());

describe("the dungeon leader's look binding", () => {
    /**
     * The binding is `initTurnSystem`'s first wait. The stand-in applies the
     * saved look as the real `AppearanceService.bind` does, then stops the
     * build there: everything after it is the floor build, not under test.
     */
    const STOP = new Error('the floor build is not under test');

    function leaderScene() {
        const setAccessories = vi.fn();
        const updateLocalStatus = vi.fn();
        let apply: ((ids: string[], fit: AccessoryFit) => void) | undefined;
        const bind = vi.fn(async (_scene: unknown, _rosterId: string, applyLook: typeof apply) => {
            apply = applyLook;
            applyLook!(IDS, HAT_FIT);
            throw STOP;
        });
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            player: { driver: { setAccessories } },
            leaderEntry: entry(),
            appearance: { bind },
            session: { updateLocalStatus },
        }) as DungeonScene;
        const build = () => method('initTurnSystem').call(scene, 4, 4, false) as Promise<void>;
        return { build, bind, setAccessories, updateLocalStatus, apply: () => apply! };
    }

    it('draws the leader with its nudges and sends them in presence', async () => {
        const { build, bind, setAccessories, updateLocalStatus } = leaderScene();

        await expect(build()).rejects.toBe(STOP);

        expect(bind).toHaveBeenCalledWith(expect.anything(), 'r1', expect.any(Function));
        expect(setAccessories).toHaveBeenCalledWith(IDS, HAT_FIT);
        const sent = updateLocalStatus.mock.calls.at(-1)![0] as { accessories: string };
        expect(sent.accessories).toBe(formatAccessoryLook(IDS, HAT_FIT));
        // The look string a teammate reads back is the same look.
        expect(parseAccessoryLook(sent.accessories)).toEqual({ ids: IDS, fit: HAT_FIT });
    });

    it('a wardrobe save mid-floor re-dresses the leader and presence, a cleared nudge included', async () => {
        const { build, apply, setAccessories, updateLocalStatus } = leaderScene();
        await expect(build()).rejects.toBe(STOP);

        apply()(IDS, {});

        expect(setAccessories).toHaveBeenLastCalledWith(IDS, {});
        expect(updateLocalStatus).toHaveBeenLastCalledWith({ accessories: 'straw-hat' });
    });
});

describe('a party ally is dressed with its saved look', () => {
    /** A stand-in that runs the real `spawnAllyEntity` (as `mega-stone-off.spec.ts`). */
    function allyScene(look: { ids: string[]; fit: AccessoryFit }) {
        const setAccessories = vi.spyOn(PMDAnimationDriver.prototype, 'setAccessories').mockReturnValue([]);
        vi.spyOn(PMDAnimationDriver.prototype, 'initSprites').mockReturnValue({ sprite: {}, shadow: {} } as never);
        vi.spyOn(PMDAnimationDriver.prototype, 'ensureAnimations').mockImplementation(() => undefined);
        vi.spyOn(PMDAnimationDriver.prototype, 'setIdle').mockImplementation(() => undefined);
        const getLook = vi.fn(async () => look);
        const scene = Object.assign(Object.create(DungeonScene.prototype), {
            entityGrid: new EntityGrid(),
            allyCarry: new Map(),
            allyRoster: new Map(),
            pokemonLoader: { loadPokemon: vi.fn(async () => ({})) },
            appearance: { getLook },
            session: { isActive: () => false },
            playerAdapter: { id: 'player', stats: createEntityStats('Pikachu', 20), moves: ['Thunder Shock'] },
            dungeonTurnStore: { addMessage: vi.fn() },
            crashReports: { reportRejection: () => (error: unknown) => { throw error; } },
        }) as unknown as { entityGrid: EntityGrid };
        return { scene, setAccessories, getLook };
    }

    it("reads the ally's own look by roster id and puts its nudges on the body", async () => {
        const { scene, setAccessories, getLook } = allyScene({ ids: IDS, fit: HAT_FIT });

        await method('spawnAllyEntity').call(scene, entry({ id: 'ally-1', partySlot: 1 }), { x: 1, y: 1 });

        expect(getLook).toHaveBeenCalledWith('ally-1');
        expect(setAccessories).toHaveBeenCalledWith(IDS, HAT_FIT);
        expect(scene.entityGrid.getAllAllies()).toHaveLength(1);
    });

    it('an ally with no nudge is dressed exactly as before', async () => {
        const { scene, setAccessories } = allyScene({ ids: IDS, fit: {} });

        await method('spawnAllyEntity').call(scene, entry({ id: 'ally-1', partySlot: 1 }), { x: 1, y: 1 });

        expect(setAccessories).toHaveBeenCalledWith(IDS, {});
    });
});
