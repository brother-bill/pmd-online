import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { HubWorldScene } from './hub-world.scene';
import type { PmdRunState } from '../../../../core/services/database/database.service';
import type { ConfirmData } from '../../../../shared/components/dialog/confirm-dialog/confirm-dialog.component';
import { DUNGEON_REGISTRY, type DungeonDef } from '../../../../shared/config/dungeon-registry';
import { PIT_ID } from '../../../../shared/config/pit-config';

/**
 * A new entry while an unfinished run exists offers the old run first
 * (Discord report 2026-12-09). The gate resumed a run parked in the dungeon
 * it opened, but set out into any OTHER one without a word, with the whole
 * bag still parked in the first run and an empty home bag in hand.
 *
 * Three answers: Resume (the parked run, by its own path, and nothing new
 * starts), Set out (the new run; the parked one keeps its row and bag), or
 * the frame's close / Escape (neither).
 */

const PARKED_DEF = DUNGEON_REGISTRY[0];
const TARGET_DEF = DUNGEON_REGISTRY.find(def => def.id !== PARKED_DEF.id)!;

function parked(over: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: PARKED_DEF.id,
        dungeonId: PARKED_DEF.id,
        runSeed: 4242,
        floorNumber: 3,
        belly: 60,
        inventory: [
            { itemKey: 'oran_berry', count: 6 },
            { itemKey: 'reviver_seed', count: 2 },
        ],
        status: 'active',
        updatedAt: '2026-12-09T22:00:00.000Z',
        ...over,
    } as PmdRunState;
}

function gateHub(states: PmdRunState[], answer: boolean | undefined) {
    const asked: ConfirmData[] = [];
    const cleared: string[] = [];
    const hub = Object.assign(Object.create(HubWorldScene.prototype) as object, {
        bagExtras: { moveOnSetOut: async () => undefined },
        db: {
            listRunStates: async () => states,
            clearRunState: async (id: string) => { cleared.push(id); },
        },
        storyState: { hasBeat: async () => false },
        storyText: (key: string, params?: Record<string, string>) => (params ? `${key} ${JSON.stringify(params)}` : key),
        runDisplayName: (id: string) => `<${id}>`,
        dialogService: {
            ask: (data: ConfirmData, config: { disableClose?: boolean }) => {
                asked.push(data);
                // Closable, so the frame's X and Escape answer neither
                expect(config.disableClose).toBe(false);
                return { ref: { closed: of(answer) }, answer: Promise.resolve(answer === true) };
            },
        },
        session: { isActive: () => false, hasCompany: () => false },
        launchFrozenRun: vi.fn(async () => undefined),
        launchFrozenPit: vi.fn(),
        launchFrozenRaid: vi.fn(async () => undefined),
        launchStoryRun: vi.fn(async () => undefined),
        claimedRescueSeed: vi.fn(async () => null),
        storyDirector: { bossBeatAt: async () => null },
        guildRegistry: { requestRunNumber: async () => 'no-answer' },
        gatheringLine: { during: (work: Promise<unknown>) => work },
        run: { startRun: vi.fn(), setCoatSalt: vi.fn(), runSeed: () => 1, runInstanceId: () => 'run', startPitRun: vi.fn(), applyStoryDescent: vi.fn(), rerollFloorContents: vi.fn(), hasPinnedSeed: () => false },
        settleFloorBoosts: vi.fn(async () => undefined),
        layoutSeeds: { takeFresh: vi.fn(async () => ({ publicSeed: 1, layoutSeed: 1, layoutSource: 'offline' })) },
        signalCarriedRescues: vi.fn(),
        changeScene: vi.fn(async () => undefined),
    }) as Record<string, ReturnType<typeof vi.fn> & Record<string, ReturnType<typeof vi.fn>>>;
    const call = <A extends unknown[]>(name: string, ...args: A) =>
        (HubWorldScene.prototype as unknown as Record<string, (...a: A) => Promise<unknown>>)[name].apply(hub, args);
    return { hub, asked, cleared, call };
}

describe('a new entry while an unfinished run exists', () => {
    it('asks first, naming the run, its floor and its bag, and Resume goes back into it and starts nothing new', async () => {
        const state = parked();
        const { hub, asked, call } = gateHub([state], true);

        await call('launchRun', TARGET_DEF as DungeonDef);

        expect(asked).toHaveLength(1);
        expect(asked[0].body).toBe(
            `story.hub.parked.unfinished.body ${JSON.stringify({ dungeon: `<${PARKED_DEF.id}>`, floor: '3', count: '8' })}`,
        );
        expect(asked[0].confirmLabel).toContain('story.hub.parked.unfinished.resume');
        expect(asked[0].cancelLabel).toContain('story.hub.parked.unfinished.proceed');
        // On Set out, what the player had just chosen (owner 2026-12-27)
        expect(asked[0].defaultTo).toBe('cancel');
        expect(hub['launchFrozenRun']).toHaveBeenCalledExactlyOnceWith(PARKED_DEF, state, false);
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
    });

    it('Set out starts the new run and leaves the parked one, bag and all, on the board', async () => {
        const { hub, cleared, call } = gateHub([parked()], false);

        await call('launchRun', TARGET_DEF as DungeonDef);

        expect(hub['launchFrozenRun']).not.toHaveBeenCalled();
        expect(hub['run']['startRun']).toHaveBeenCalledOnce();
        expect(cleared).toEqual([]);
    });

    it('a fresh run settles its floor boosts, and a rescue takes none: it walks the fallen team\'s floors (doc 88 §8, EX-6d)', async () => {
        const fresh = gateHub([], undefined);
        await fresh.call('launchRun', TARGET_DEF as DungeonDef);
        expect(fresh.hub['settleFloorBoosts']).toHaveBeenCalledOnce();

        const rescue = gateHub([], undefined);
        rescue.hub['claimedRescueSeed'].mockResolvedValue({ seeds: { publicSeed: 7, layoutSeed: 7, layoutSource: 'offline' } });
        await rescue.call('launchRun', TARGET_DEF as DungeonDef);
        expect(rescue.hub['run']['startRun']).toHaveBeenCalledOnce();
        expect(rescue.hub['settleFloorBoosts']).not.toHaveBeenCalled();
    });

    it('closing the question starts neither', async () => {
        const { hub, call } = gateHub([parked()], undefined);

        await call('launchRun', TARGET_DEF as DungeonDef);

        expect(hub['launchFrozenRun']).not.toHaveBeenCalled();
        expect(hub['run']['startRun']).not.toHaveBeenCalled();
    });

    it('the Pit asks the same, and a parked Pit run is offered from a dungeon gate by its own path', async () => {
        const { hub, call } = gateHub([parked()], undefined);
        await call('launchPit');
        expect(hub['run']['startPitRun']).not.toHaveBeenCalled();

        const pit = parked({ id: PIT_ID, dungeonId: PIT_ID });
        const fromPit = gateHub([pit], true);
        await fromPit.call('launchRun', TARGET_DEF as DungeonDef);
        expect(fromPit.asked[0].body).toMatch(/^story\.hub\.parked\.unfinished\.body_pit /);
        expect(fromPit.asked[0].defaultTo).toBe('cancel');
        expect(fromPit.hub['launchFrozenPit']).toHaveBeenCalledExactlyOnceWith(pit);
    });

    it('asks nothing when the only parked run is in the dungeon the gate opened (that one is resumed, as before), or awaits rescue', async () => {
        expect(await gateHub([parked()], true).call('offerUnfinishedRunFirst', PARKED_DEF.id)).toBe(false);
        const sos = gateHub([parked({ status: 'awaiting-rescue' })], true);
        expect(await sos.call('offerUnfinishedRunFirst', TARGET_DEF.id)).toBe(false);
        expect(sos.asked).toEqual([]);
    });

    it('a parked run this build cannot resume is not offered: the board hands its bag back instead', async () => {
        const { asked, call } = gateHub([parked({ id: 'gone', dungeonId: 'no-such-dungeon' })], true);
        expect(await call('offerUnfinishedRunFirst', TARGET_DEF.id)).toBe(false);
        expect(asked).toEqual([]);
    });
});
