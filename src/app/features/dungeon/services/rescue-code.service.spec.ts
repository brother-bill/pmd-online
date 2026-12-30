import { TestBed } from '@angular/core/testing';
import { RescueCodeService, dexNoForSpecies } from './rescue-code.service';
import { rescueCodeFrom, rescueJobIdFrom, rescueRewardRp } from './rescue.service';
import { DatabaseService } from '../../../core/services/database/database.service';
import type { PmdRunState } from '../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../core/services/database/database.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from './dungeon-run.service';
import { ProgressService } from '../../../core/services/progress/progress.service';
import { SaveService, type MissionAcceptance } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { RescueOfferEscrowService } from '../../../core/services/save/rescue-offer-escrow.service';
import { RescueService } from './rescue.service';
import type { RescueJob } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../shared/config/dungeon-registry';
import { encodeRescueCode } from '../lib/rescue-code/rescue-code';
import { fingerprintFloor } from '../../../../testing/floor-fingerprint';
import type { Mission } from '@singularity/pmd-contracts';
import { LayoutSeedService, type LayoutSeedRefusal } from './layout-seed.service';
import { offlineSeeds, saltedSeeds, type RunSeeds } from '../../../shared/lib/run-seeds/run-seeds';

/** The stand-in server's layout seed for a public seed: any number but the seed itself. */
const layoutFor = (publicSeed: number) => (publicSeed ^ 0x5a5a5a5a) | 0;

/**
 * The offline rescue loop (doc 16 tier 3): mint an SOS, take it on from a
 * second save, hand back an all-clear, bring the team home — with no board,
 * no account and no server anywhere in it.
 */

const MT_THUNDER = getDungeonById('mt-thunder')!;

function runState(overrides: Partial<PmdRunState> = {}): PmdRunState {
    return {
        id: MT_THUNDER.id,
        dungeonId: MT_THUNDER.id,
        runSeed: 0x13572468,
        floorNumber: 4,
        belly: 60,
        inventory: [{ itemKey: 'oran_berry', count: 2 }],
        status: 'awaiting-rescue',
        updatedAt: '2026-09-21T00:00:00.000Z',
        ...overrides,
    };
}

/** A save with a run parked, missions accepted, and a progress row. */
function harness(
    seed: {
        states?: PmdRunState[];
        unlocked?: number;
        /** Accepted mission docs already on the save. */
        carried?: PmdMissionDoc[];
        /** The live scene: the square (can launch) unless told otherwise. */
        inTown?: boolean;
        /** A run already under way (a floor, not the square). */
        runActive?: boolean;
        /** What the board answers a withdrawal with (null: unreachable). */
        cancelAnswer?: Partial<RescueJob> | null;
        /** The player's own rescues, as the board lists them. */
        mine?: Pick<RescueJob, 'id' | 'status'>[];
        /** Whether taking an offer back actually brings it home. */
        offerComesBack?: boolean;
        /** What the server says about a salted code: its layout seed (the default), or a refusal. */
        layout?: 'answers' | LayoutSeedRefusal;
    } = {},
) {
    const states = [...(seed.states ?? [])];
    const missions: Mission[] = [];
    const unlocked = seed.unlocked ?? 104;
    let acceptResult: MissionAcceptance = 'accepted';

    const db = {
        listRunStates: async () => states.map(s => ({ ...s })),
        getProgress: async () => ({ highestUnlockedIndex: seed.unlocked ?? 104 }),
        saveRunState: async (state: Omit<PmdRunState, 'id' | 'updatedAt'>) => {
            const next = { ...state, id: state.dungeonId, updatedAt: 'now' } as PmdRunState;
            const at = states.findIndex(s => s.dungeonId === state.dungeonId);
            if (at >= 0) states[at] = next;
            else states.push(next);
        },
    };
    const statusAtHold: string[] = [];
    const save = {
        acceptMission: async (mission: Mission) => {
            if (acceptResult === 'accepted') missions.push(mission);
            return acceptResult;
        },
        getMissions: async () => [...(seed.carried ?? [])],
        /** A wallet on its way into an SOS goes the rest of the way before the thaw. */
        holdSosWallets: vi.fn(async () => { statusAtHold.push(...states.map(s => s.status)); }),
        setStoryFlag: async () => undefined,
    };
    const progress = {
        whenLoaded: async () => undefined,
        isUnlocked: (id: string) => (getDungeonById(id)?.index ?? Infinity) <= unlocked,
    };
    // The run service's seed pin, for real: the launch below reads it the
    // way `launchRun` → `startRun` does, so a spec sees the seed the run
    // would actually have been started on.
    let pinned: number | RunSeeds | null = null;
    const run = {
        isActive: () => seed.runActive ?? false,
        pinNextRunSeed: (next: number | RunSeeds | null) => (pinned = next),
    };
    /** Every run the square was asked to launch, with the seed it would take. */
    const launches: { dungeonId: string; seed: number | RunSeeds | null }[] = [];
    // The server's salt, as `LayoutSeedService.resolveCode` answers: an
    // offline code is its own layout seed, a salted one asks.
    const layoutSeeds = {
        salts: () => true,
        resolveCode: vi.fn(async (code: { seed: number; offline: boolean }): Promise<RunSeeds | LayoutSeedRefusal> => {
            if (code.offline) return offlineSeeds(code.seed);
            const layout = seed.layout ?? 'answers';
            return layout === 'answers' ? saltedSeeds(code.seed, layoutFor(code.seed)) : layout;
        }),
    };
    const square = {
        openDebugRun: async (dungeonId: string) => {
            launches.push({ dungeonId, seed: pinned });
            pinned = null;
            return true;
        },
    };
    const scenes = { getCurrentScene: () => ((seed.inTown ?? true) ? square : { scene: {} }) };
    const dialogs = { closeAll: vi.fn() };
    // The board's side of an SOS that is also on the Rescue Post.
    const rescue = {
        listMine: async () => seed.mine ?? [],
        cancel: vi.fn(async (id: number) =>
            seed.cancelAnswer === null ? null : ({ id, status: 'cancelled', ...seed.cancelAnswer } as RescueJob),
        ),
    };
    const rescueOffers = {
        setOffer: vi.fn(async (state: Pick<PmdRunState, 'id'>, choice: unknown) => {
            if (choice !== null || seed.offerComesBack === false) return 'not-owned';
            const at = states.findIndex(s => s.id === state.id);
            states[at] = { ...states[at], rescueRewardItem: null };
            return 'offered';
        }),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            RescueCodeService,
            { provide: DatabaseService, useValue: db },
            { provide: SaveService, useValue: save },
            { provide: ProgressService, useValue: progress },
            { provide: DungeonRunService, useValue: run },
            { provide: SceneService, useValue: scenes },
            { provide: DialogService, useValue: dialogs },
            { provide: RescueService, useValue: rescue },
            { provide: RescueOfferEscrowService, useValue: rescueOffers },
            { provide: PmdAuthService, useValue: { accountVersion: 1 } },
            { provide: LayoutSeedService, useValue: layoutSeeds },
        ],
    });
    return {
        codes: TestBed.inject(RescueCodeService),
        rescue,
        rescueOffers,
        states,
        statusAtHold,
        missions,
        launches,
        dialogs,
        pinned: () => pinned,
        layoutSeeds,
        refuseWith: (result: typeof acceptResult) => (acceptResult = result),
    };
}

describe('SOS codes', () => {
    it('mints a code for a frozen run and reads it back whole', () => {
        const { codes } = harness();
        const code = codes.sosCodeFor(runState(), 'Lucario')!;
        const reading = codes.read(code);
        expect(reading.ok).toBe(true);
        if (!reading.ok) return;
        expect(reading.code.kind).toBe('sos');
        expect(reading.dungeon.id).toBe(MT_THUNDER.id);
        expect(reading.code.floor).toBe(4);
        expect(reading.seed).toBe(0x13572468);
        expect(reading.speciesName).toBe('Lucario');
        expect(reading.pretty).toMatch(/^[^-]{5}-[^-]{5}-[^-]{5}-[^-]{5}$/);
    });

    it('survives a leader with no species on file', () => {
        const { codes } = harness();
        const reading = codes.read(codes.sosCodeFor(runState(), null)!);
        expect(reading.ok && reading.speciesName).toBeNull();
    });

    it('refuses a dungeon a code cannot name (the pit, a bout)', () => {
        const { codes } = harness();
        expect(codes.sosCodeFor(runState({ dungeonId: 'the-pit' }))).toBeNull();
    });

    it('clamps a boss-floor collapse onto a floor that exists', () => {
        const { codes } = harness();
        // Tiny Woods is three floors; a collapse on the boss floor reports 4.
        const code = codes.sosCodeFor(
            runState({ dungeonId: 'tiny-woods', floorNumber: 99 }),
            'Bidoof',
        )!;
        const reading = codes.read(code);
        expect(reading.ok && reading.code.floor).toBe(4);
    });
});

describe('taking on a rescue from a code', () => {
    function sos(overrides: Partial<PmdRunState> = {}, species = 'Lucario') {
        const { codes } = harness();
        return codes.sosCodeFor(runState(overrides), species)!;
    }

    it('accepts as a mission whose id IS the code', async () => {
        const code = sos();
        const kit = harness();
        const reading = kit.codes.read(code);
        expect(reading.ok).toBe(true);
        if (!reading.ok) return;

        expect(await kit.codes.acceptSosCode(reading)).toBe('accepted');
        const mission = kit.missions[0];
        expect(rescueCodeFrom(mission.id)).toBe(reading.normalized);
        // …and is NOT mistaken for a board job, which has a numeric id
        expect(rescueJobIdFrom(mission.id)).toBeNull();
        expect(mission.kind).toBe('player-rescue');
        expect(mission.type).toBe('rescue');
        expect(mission.dungeonId).toBe(MT_THUNDER.id);
        expect(mission.target).toBe('Lucario');
        expect(mission.reward.rp).toBe(rescueRewardRp(mission.targetFloor));
        // Paid the same ladder a board rescue pays
        expect(mission.reward.item).toBeTruthy();
        // The thank-you only exists on the board path — nothing to settle here
        expect(mission.reward.bonusItem).toBeUndefined();
    });

    // Player report 2026-12-15: every rescue stood on B5F at most.
    it.each([
        ['sky-tower', 17, 17],
        ['silent-chasm', 40, 40],
        // A boss-floor collapse (Tiny Woods is three floors) stands on the last regular floor.
        ['tiny-woods', 4, 3],
    ])('puts the marker of a %s code for floor %i on B%iF', async (dungeonId, floorNumber, expected) => {
        const code = sos({ dungeonId, floorNumber }, 'Rayquaza');
        const kit = harness();
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(reading.code.floor).toBe(floorNumber);
        expect(await kit.codes.acceptSosCode(reading)).toBe('accepted');
        expect(kit.missions[0].targetFloor).toBe(expected);
        expect(kit.missions[0].reward.rp).toBe(rescueRewardRp(expected));
    });

    it('will not send you somewhere you have not unlocked', async () => {
        const code = sos();
        const kit = harness({ unlocked: 1 });
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('locked');
        expect(kit.missions).toHaveLength(0);
    });

    it('will not let you rescue yourself', async () => {
        const frozen = runState();
        const kit = harness({ states: [frozen] });
        const code = kit.codes.sosCodeFor(frozen, 'Lucario')!;
        const reading = kit.codes.read(code);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('own-run');
    });

    it('takes on nobody else\'s rescue while a team of your own waits for one, a Pit run saved beside it or not', async () => {
        const down = runState({ id: 'tiny-woods', dungeonId: 'tiny-woods', floorNumber: 2, runSeed: 9 });
        const pit = runState({ id: 'the-pit', dungeonId: 'the-pit', floorNumber: 1050, runSeed: 7, status: 'active' });
        for (const states of [[down], [pit, down]]) {
            const kit = harness({ states });
            const reading = kit.codes.read(sos());
            if (!reading.ok) throw new Error('unreadable');
            expect(await kit.codes.acceptSosCode(reading)).toBe('sos');
            expect(kit.missions).toHaveLength(0);
        }
        // Any other saved run stands in nobody's way
        const kit = harness({ states: [pit, { ...down, status: 'active' }] });
        const reading = kit.codes.read(sos());
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('accepted');
    });

    it('passes the save layer’s own refusals straight through', async () => {
        const code = sos();
        const kit = harness();
        for (const refusal of ['full', 'rescues-full'] as const) {
            kit.refuseWith(refusal);
            const reading = kit.codes.read(code);
            if (!reading.ok) throw new Error('unreadable');
            expect(await kit.codes.acceptSosCode(reading)).toBe(refusal);
        }
    });

    it('refuses an all-clear code offered as a job', async () => {
        const kit = harness();
        const aok = encodeRescueCode({
            kind: 'a-ok',
            dungeonIndex: MT_THUNDER.index,
            floor: 4,
            seed: 1,
        });
        const reading = kit.codes.read(aok);
        if (!reading.ok) throw new Error('unreadable');
        expect(await kit.codes.acceptSosCode(reading)).toBe('wrong-kind');
    });
});

describe('the all-clear brings the team home', () => {
    it('thaws the exact run the code names', async () => {
        const frozen = runState({ rescueCode: 'X'.repeat(20), rescueJobId: null });
        const kit = harness({ states: [frozen] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(frozen, 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');

        // The rescuer's client mints the reply from the SOS it took on
        const aok = kit.codes.aokCodeFor(sos.code, 'Pikachu')!;
        const reading = kit.codes.read(aok);
        if (!reading.ok) throw new Error('unreadable');
        expect(reading.code.kind).toBe('a-ok');
        expect(reading.speciesName).toBe('Pikachu');

        expect(await kit.codes.redeemAokCode(reading)).toBe('revived');
        const revived = kit.states.find(s => s.dungeonId === MT_THUNDER.id)!;
        expect(revived.status).toBe('active');
        // Everything the run was carrying survives the thaw
        expect(revived.inventory).toEqual(frozen.inventory);
        expect(revived.floorNumber).toBe(frozen.floorNumber);
        expect(revived.runSeed).toBe(frozen.runSeed);
    });

    it('names a salted run by its public seed, never its layout seed (doc 87 §9.2.3)', async () => {
        const frozen = runState({ runSeed: layoutFor(0x2468), publicSeed: 0x2468, layoutSource: 'salted', rescueJobId: null });
        const kit = harness({ states: [frozen] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(frozen, 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        expect(sos.code.seed).toBe(0x2468);
        expect(sos.code.offline).toBe(false);
        // The rescuer cannot take on its own run, matched by the same seed.
        expect(await kit.codes.acceptSosCode(sos)).toBe('own-run');
        // An offline code on the same number is another run's floors.
        const offline = kit.codes.read(
            encodeRescueCode({ kind: 'a-ok', dungeonIndex: MT_THUNDER.index, floor: 4, seed: 0x2468, offline: true }),
        );
        if (!offline.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(offline)).toBe('no-match');
        const aok = kit.codes.read(kit.codes.aokCodeFor(sos.code, 'Pikachu')!);
        if (!aok.ok) throw new Error('unreadable');
        expect(aok.code.offline).toBe(false);
        expect(await kit.codes.redeemAokCode(aok)).toBe('revived');
    });

    it('does not thaw a run from a different seed', async () => {
        const kit = harness({ states: [runState()] });
        const stranger = kit.codes.read(
            encodeRescueCode({
                kind: 'a-ok',
                dungeonIndex: MT_THUNDER.index,
                floor: 4,
                seed: 999,
            }),
        );
        if (!stranger.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(stranger)).toBe('no-match');
        expect(kit.states[0].status).toBe('awaiting-rescue');
    });

    it('does not thaw a run that is merely parked', async () => {
        const kit = harness({ states: [runState({ status: 'active' })] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(runState(), 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        const aok = kit.codes.read(kit.codes.aokCodeFor(sos.code, 'Pikachu')!);
        if (!aok.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(aok)).toBe('no-match');
    });

    it('takes nothing off the board for a code-only SOS', async () => {
        const frozen = runState({ rescueCode: 'X'.repeat(20), rescueJobId: null });
        const kit = harness({ states: [frozen] });
        expect(await kit.codes.redeemAokCode(aokFor(kit, frozen))).toBe('revived');
        expect(kit.rescue.cancel).not.toHaveBeenCalled();
    });

    it('refuses an SOS code offered as an all-clear', async () => {
        const kit = harness({ states: [runState()] });
        const sos = kit.codes.read(kit.codes.sosCodeFor(runState(), 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        expect(await kit.codes.redeemAokCode(sos)).toBe('wrong-kind');
    });
});

/** The all-clear a rescuer's client mints for `frozen`'s SOS. */
function aokFor(kit: ReturnType<typeof harness>, frozen: PmdRunState) {
    const sos = kit.codes.read(kit.codes.sosCodeFor(frozen, 'Lucario')!);
    if (!sos.ok) throw new Error('unreadable');
    const aok = kit.codes.read(kit.codes.aokCodeFor(sos.code, 'Pikachu')!);
    if (!aok.ok) throw new Error('unreadable');
    return aok;
}

describe('an all-clear for an SOS that is also on the board', () => {
    // A board post hands out its code too (#5694 item 5), so a friend can
    // answer it while the job is still up for anyone to claim.
    const board = (overrides: Partial<PmdRunState> = {}) =>
        runState({ rescueJobId: 42, rescueCode: 'X'.repeat(20), collapseSettlementId: 'settle-1', ...overrides });

    // Owner 2026-12-23 (#7710): the thawed run holds the wallet until it is
    // resumed (doc 05 section 4's table, S04).
    it.each([
        ['a board SOS', board({ walletAtCollapse: 200 })],
        ['a code-only SOS', board({ rescueJobId: null, walletAtCollapse: 200 })],
    ])('S04 thaws %s with the wallet still in it', async (_label, frozen) => {
        const kit = harness({ states: [frozen] });
        expect(await kit.codes.redeemAokCode(aokFor(kit, frozen))).toBe('revived');
        expect(kit.statusAtHold).toEqual(['awaiting-rescue']);
        expect(kit.states[0]).toMatchObject({ status: 'active', walletAtCollapse: 200, collapseSettlementId: 'settle-1' });
    });

    it('takes the board job down, then thaws the run', async () => {
        const kit = harness({ states: [board()] });
        expect(await kit.codes.redeemAokCode(aokFor(kit, board()))).toBe('revived');
        expect(kit.rescue.cancel).toHaveBeenCalledWith(42);
        const thawed = kit.states[0];
        expect(thawed.status).toBe('active');
        // The job is gone from the board, so the run no longer points at it
        expect(thawed.rescueJobId).toBeNull();
        expect(thawed.inventory).toEqual(board().inventory);
    });

    it('brings an offered thank-you home before the thaw', async () => {
        const frozen = board({ rescueRewardItem: 'reviver_seed' });
        const kit = harness({ states: [frozen] });
        expect(await kit.codes.redeemAokCode(aokFor(kit, frozen))).toBe('revived');
        expect(kit.rescueOffers.setOffer).toHaveBeenCalledWith(expect.objectContaining({ id: frozen.id }), null, expect.any(Function));
        expect(kit.states[0]).toMatchObject({ status: 'active', rescueRewardItem: null });
    });

    it('keeps the run frozen when the offer did not come back', async () => {
        const frozen = board({ rescueRewardItem: 'reviver_seed' });
        const kit = harness({ states: [frozen], offerComesBack: false });
        expect(await kit.codes.redeemAokCode(aokFor(kit, frozen))).toBe('board-unreachable');
        expect(kit.states[0]).toMatchObject({ status: 'awaiting-rescue', rescueRewardItem: 'reviver_seed' });
    });

    it('changes nothing when the board cannot be reached', async () => {
        const kit = harness({ states: [board()], cancelAnswer: null });
        expect(await kit.codes.redeemAokCode(aokFor(kit, board()))).toBe('board-unreachable');
        expect(kit.states[0]).toMatchObject({ status: 'awaiting-rescue', rescueJobId: 42 });
    });

    it('changes nothing when the board would not withdraw it', async () => {
        const kit = harness({ states: [board()], cancelAnswer: { status: 'claimed' } });
        expect(await kit.codes.redeemAokCode(aokFor(kit, board()))).toBe('board-unreachable');
        expect(kit.states[0].status).toBe('awaiting-rescue');
    });

    it('leaves a board rescue to Accept & return', async () => {
        const kit = harness({ states: [board()], cancelAnswer: { status: 'rescued' } });
        expect(await kit.codes.redeemAokCode(aokFor(kit, board()))).toBe('board-rescued');
        expect(kit.states[0]).toMatchObject({ status: 'awaiting-rescue', rescueJobId: 42 });
        expect(kit.rescueOffers.setOffer).not.toHaveBeenCalled();
    });
});

describe('mission codes: a run on a shared seed', () => {
    /** An accepted mission doc, as `SaveService.getMissions` returns one. */
    function carried(id: string, dungeonId: string): PmdMissionDoc {
        return {
            id,
            boardDate: '2026-09-28',
            missionJson: { id, dungeonId } as Record<string, unknown>,
            status: 'accepted',
            progress: {},
            acceptedAt: '2026-09-28T00:00:00.000Z',
        };
    }

    function missionReading(kit: ReturnType<typeof harness>, dungeonId = MT_THUNDER.id, seed = 0x2c0ffee) {
        const reading = kit.codes.read(kit.codes.missionCodeFor(dungeonId, seed)!);
        if (!reading.ok) throw new Error(`unreadable: ${reading.error}`);
        return reading;
    }

    it('mints through the standard encoder: floor 1, no species, the seed given', () => {
        const kit = harness();
        const code = kit.codes.missionCodeFor(MT_THUNDER.id, -987654321)!;
        const reading = kit.codes.read(code);
        expect(reading.ok).toBe(true);
        if (!reading.ok) return;
        expect(reading.code.kind).toBe('mission');
        expect(reading.dungeon.id).toBe(MT_THUNDER.id);
        expect(reading.code.floor).toBe(1);
        expect(reading.code.species).toBe(0);
        expect(reading.seed).toBe(-987654321);
    });

    it('will not mint for somewhere a code cannot name', () => {
        expect(harness().codes.missionCodeFor('the-pit', 1)).toBeNull();
    });

    it('rolls seeds in the range a fresh run rolls', () => {
        const { codes } = harness();
        for (let i = 0; i < 50; i++) {
            const seed = codes.freshMissionSeed();
            expect(Number.isInteger(seed)).toBe(true);
            expect(seed).toBeGreaterThanOrEqual(0);
            expect(seed).toBeLessThanOrEqual(0x7fffffff);
        }
    });

    it('gives two different saves the same floors', () => {
        // The issuer's save: early in the chain, one run parked elsewhere.
        const issuer = harness({ unlocked: 20, states: [runState({ dungeonId: 'tiny-woods', status: 'active' })] });
        const code = issuer.codes.missionCodeFor(MT_THUNDER.id, 0x51ab1e)!;
        // The friend's save: everything open, nothing in common.
        const friend = harness({ unlocked: 104 });
        const a = issuer.codes.read(code);
        const b = friend.codes.read(code);
        if (!a.ok || !b.ok) throw new Error('unreadable');
        expect(b.dungeon.id).toBe(a.dungeon.id);
        expect(b.seed).toBe(a.seed);
        for (const floor of [1, 2]) {
            expect(fingerprintFloor(b.dungeon.id, floor, b.seed)).toEqual(
                fingerprintFloor(a.dungeon.id, floor, a.seed),
            );
        }
    });

    it('starts the run through the square, on the server’s layout seed for the code’s, and drops the pin', async () => {
        const kit = harness();
        const reading = missionReading(kit);
        expect(await kit.codes.startMissionRun(reading)).toBe('started');
        expect(kit.launches).toEqual([{ dungeonId: MT_THUNDER.id, seed: saltedSeeds(0x2c0ffee, layoutFor(0x2c0ffee)) }]);
        // Every dialog closes before the handoff, as the hub's own do.
        expect(kit.dialogs.closeAll).toHaveBeenCalledTimes(1);
        expect(kit.pinned()).toBeNull();
    });

    it('plays an offline code as its own layout seed (doc 87 §9.2.3)', async () => {
        const kit = harness({ layout: 'seed-unreachable' });
        const reading = kit.codes.read(kit.codes.missionCodeFor(MT_THUNDER.id, 0x2c0ffee, true)!);
        if (!reading.ok) throw new Error('unreadable');
        expect(reading.code.offline).toBe(true);
        expect(await kit.codes.startMissionRun(reading)).toBe('started');
        expect(kit.launches).toEqual([{ dungeonId: MT_THUNDER.id, seed: offlineSeeds(0x2c0ffee) }]);
    });

    it('refuses a salted code by name when the server gives no layout seed, before any dialog closes', async () => {
        for (const refusal of ['seed-unreachable', 'seed-retired'] as const) {
            const kit = harness({ layout: refusal });
            expect(await kit.codes.startMissionRun(missionReading(kit))).toBe(refusal);
            expect(kit.launches).toHaveLength(0);
            expect(kit.dialogs.closeAll).not.toHaveBeenCalled();
            expect(kit.pinned()).toBeNull();
        }
    });

    it('mints offline codes in a build that cannot salt them', () => {
        const kit = harness();
        kit.layoutSeeds.salts = () => false;
        const reading = kit.codes.read(kit.codes.missionCodeFor(MT_THUNDER.id, 5)!);
        expect(reading.ok && reading.code.offline).toBe(true);
    });

    it('drops the pin even when the square declines to launch', async () => {
        const kit = harness();
        const reading = missionReading(kit);
        const square = TestBed.inject(SceneService).getCurrentScene() as unknown as {
            openDebugRun: (id: string) => Promise<boolean>;
        };
        square.openDebugRun = async () => false;
        await kit.codes.startMissionRun(reading);
        expect(kit.pinned()).toBeNull();
    });

    it('will not start a run in a dungeon this save has not reached', async () => {
        const kit = harness({ unlocked: MT_THUNDER.index - 1 });
        expect(await kit.codes.startMissionRun(missionReading(kit))).toBe('locked');
        expect(kit.launches).toHaveLength(0);
        expect(kit.dialogs.closeAll).not.toHaveBeenCalled();
    });

    it('says why, for every run the hub would refuse or re-seed', async () => {
        const cases: [Parameters<typeof harness>[0], string][] = [
            [{ runActive: true }, 'in-run'],
            [{ inTown: false }, 'not-in-town'],
            [{ states: [runState({ dungeonId: 'tiny-woods' })] }, 'sos'],
            [{ states: [runState({ status: 'active' })] }, 'parked'],
            [{ carried: [carried('player-rescue-code-ABCDE', MT_THUNDER.id)] }, 'rescue-here'],
            [{ carried: [carried('player-rescue-42', MT_THUNDER.id)] }, 'rescue-here'],
        ];
        for (const [save, refusal] of cases) {
            const kit = harness(save);
            expect(await kit.codes.startMissionRun(missionReading(kit))).toBe(refusal);
            expect(kit.launches).toHaveLength(0);
        }
        // A rescue carried somewhere ELSE does not stand in the way.
        const elsewhere = harness({ carried: [carried('player-rescue-42', 'tiny-woods')] });
        expect(await elsewhere.codes.startMissionRun(missionReading(elsewhere))).toBe('started');
    });

    it('a team the board has seen rescued is not waiting: the square is asked, and only its own dungeon still refuses', async () => {
        const fallen = (dungeonId: string) => runState({ id: dungeonId, dungeonId, rescueJobId: 7 });
        for (const status of ['open', 'claimed', 'rescued'] as const) {
            const kit = harness({ states: [fallen('tiny-woods')], mine: [{ id: 7, status }] });
            expect(await kit.codes.startMissionRun(missionReading(kit))).toBe(status === 'rescued' ? 'started' : 'sos');
            expect(kit.launches).toHaveLength(status === 'rescued' ? 1 : 0);
        }
        const same = harness({ states: [fallen(MT_THUNDER.id)], mine: [{ id: 7, status: 'rescued' }] });
        expect(await same.codes.startMissionRun(missionReading(same))).toBe('parked');
    });

    it('refuses to start a run from a code that is not a mission', async () => {
        const kit = harness();
        const sos = kit.codes.read(kit.codes.sosCodeFor(runState(), 'Lucario')!);
        if (!sos.ok) throw new Error('unreadable');
        expect(await kit.codes.startMissionRun(sos)).toBe('wrong-kind');
        expect(kit.launches).toHaveLength(0);
    });

    it('rejects a corrupted mission code with a message', () => {
        const kit = harness();
        const code = kit.codes.missionCodeFor(MT_THUNDER.id, 77)!;
        const typo = code.slice(0, 4) + (code[4] === 'Z' ? 'Y' : 'Z') + code.slice(5);
        const reading = kit.codes.read(typo);
        expect(reading.ok).toBe(false);
        if (reading.ok) return;
        expect(reading.error).toBe('checksum');
        expect(reading.message.length).toBeGreaterThan(10);
    });

    it('names a dungeon this game does not have, with its number', () => {
        const kit = harness();
        const past = DUNGEON_REGISTRY.length + 5;
        const reading = kit.codes.read(
            encodeRescueCode({ kind: 'mission', dungeonIndex: past, floor: 1, seed: 1 }),
        );
        expect(reading.ok).toBe(false);
        if (reading.ok) return;
        expect(reading.error).toBe('unknown-dungeon');
        expect(reading.params).toEqual({ index: past });
    });
});

describe('the outbox of codes still to send', () => {
    it('keeps them across reads and forgets them when sent', () => {
        const { codes } = harness();
        codes.rememberAok({ code: 'A'.repeat(20), dungeonId: 'mt-thunder', floor: 4, rescued: 'Lucario' });
        codes.rememberAok({ code: 'B'.repeat(20), dungeonId: 'tiny-woods', floor: 2, rescued: null });
        expect(codes.outbox().map(e => e.code)).toEqual(['B'.repeat(20), 'A'.repeat(20)]);
        codes.forgetAok('B'.repeat(20));
        expect(codes.outbox().map(e => e.code)).toEqual(['A'.repeat(20)]);
    });

    it('never doubles an entry', () => {
        const { codes } = harness();
        const entry = { code: 'C'.repeat(20), dungeonId: 'mt-thunder', floor: 1, rescued: null };
        codes.rememberAok(entry);
        codes.rememberAok(entry);
        expect(codes.outbox()).toHaveLength(1);
    });
});

describe('species numbers', () => {
    it('maps names to national dex numbers and back through a code', () => {
        expect(dexNoForSpecies('Pikachu')).toBe(25);
        expect(dexNoForSpecies('Lucario')).toBe(448);
        expect(dexNoForSpecies('Not A Pokemon')).toBe(0);
        expect(dexNoForSpecies(null)).toBe(0);

        const { codes } = harness();
        for (const name of ['Bulbasaur', 'Celebi', 'Rayquaza', 'Zacian', 'Miraidon']) {
            const code = codes.sosCodeFor(runState(), name)!;
            const reading = codes.read(code);
            expect(reading.ok && reading.speciesName).toBe(name);
        }
    });
});
