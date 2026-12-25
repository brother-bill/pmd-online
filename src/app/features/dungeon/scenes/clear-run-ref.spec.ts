/**
 * The run reference a dungeon clear is recorded with says whether the run was
 * a party's (`UnlockRunRef.party`).
 *
 * A guest follows the host into a dungeon their own save may not have opened,
 * so the unlock ledger's check needs the word to read that clear as ordinary
 * play. Each case runs the scene's REAL settlement (`returnToHub`) over the
 * REAL `DungeonRunService`, then puts the recorded reference to the contract's
 * own check, on a save whose ledger never saw the dungeon open.
 */
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { of } from 'rxjs';
import {
    checkUnlockLedger,
    UNLOCK_FLAG_REASONS,
    UnlockRunRefSchema,
    type UnlockFlagReason,
    type UnlockLedgerRow,
    type UnlockRunRef,
} from '@singularity/pmd-contracts';
import { DungeonScene } from './dungeon.scene';
import { DungeonRunService } from '../services/dungeon-run.service';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import { resetGameplayRng, setGameplayRng } from '../../../shared/lib/util/rng';
import { useRecruitReceipts } from '../../../../testing/recruit-receipts-switch';

// Not about registering: `recruit-yes-reload.spec.ts` and `register-list-wiring.spec.ts` are.
useRecruitReceipts(false);

const DUNGEON = getDungeonById('frosty-forest')!;
const SEED = 42;
const FLOOR = 3;
const SOLO_REF = { dungeonId: DUNGEON.id, floor: FLOOR, seed: String(SEED) };

/** Clear the dungeon `run` is in, and return the reference the clear was recorded with. */
async function clearedRunRef(run: DungeonRunService): Promise<UnlockRunRef> {
    const recordClear = vi.fn((_def: { id: string }, _run?: UnlockRunRef) => Promise.resolve());
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        run,
        progress: { isCleared: () => true },
        progression: { recordClear },
        townRecords: { recordFoodRestock: vi.fn(async () => undefined) },
        storyDirector: { recordFullClear: vi.fn(async () => undefined) },
        db: { saveGeneration: 0, clearRunState: vi.fn() },
        auth: { accountVersion: 0, isSignedIn: () => false },
        persistLeader: vi.fn(async () => undefined),
        collectPartySummary: () => [],
        crashReports: { reportRejection: () => () => undefined },
        dungeonTurnStore: {
            endReason: () => 'clear', endCause: () => null, inventory: () => [], floorNumber: () => FLOOR, belly: () => 100,
            shopTheftValue: () => 0, runMoney: () => 0, unpaidItems: () => [],
        },
        grants: { grant: vi.fn(async () => undefined) },
        crafting: { load: vi.fn(async () => new Set<string>()), learn: vi.fn(async () => []) },
        activeMissions: [], foundMissionItems: new Set(), missionClientSprites: new Map(),
        saveService: {
            claimStoryReward: vi.fn(async () => ({ claimed: true, crossed: [] })), getMissions: vi.fn(async () => []),
            settleRunBag: vi.fn(async () => ({ toBag: [], toStorage: [], owed: [], moneyLost: 0, rpLost: 0 })),
            unstickAll: vi.fn(async () => 0),
        },
        syncService: { pushSnapshot: vi.fn() },
        cleanupTurnSystem: vi.fn(), refundUnsentItems: vi.fn(), changeScene: vi.fn(),
        dialogService: { open: vi.fn(() => ({ closed: of(undefined) })) },
    });
    Object.assign((scene as unknown as { bossFloor: object }).bossFloor, {
        bossPassedWithoutFight: true,
        maybeRecruitBoss: vi.fn(async () => undefined),
    });
    setGameplayRng(() => 0.5);
    try {
        await (scene as unknown as { returnToHub(): Promise<void> }).returnToHub();
    } finally {
        resetGameplayRng();
    }
    expect(recordClear).toHaveBeenCalledExactlyOnceWith(DUNGEON, expect.anything());
    return recordClear.mock.calls[0][1]!;
}

/** What the ledger's check says of that clear, on a save that only ever opened Tiny Woods. */
function verdictOf(run: UnlockRunRef): UnlockFlagReason | null {
    const row = (kind: UnlockLedgerRow['kind'], unlockId: string, at: string, ref?: UnlockRunRef): UnlockLedgerRow => ({
        eventId: `ev-${kind}`, kind, unlockId, occurredAt: at, receivedAt: at,
        snapshot: {
            clearedIds: [], unlockedIds: ['tiny-woods'], regionIds: [], beats: [], rankPoints: 0,
            ...(ref ? { run: ref } : {}),
        },
    });
    const verdicts = checkUnlockLedger([
        row('baseline', 'baseline', '2026-12-01T10:00:00.000Z'),
        row('dungeon-clear', run.dungeonId, '2026-12-01T11:00:00.000Z', UnlockRunRefSchema.parse(run)),
    ]);
    return verdicts.find(verdict => verdict.eventId === 'ev-dungeon-clear')!.flaggedReason;
}

describe('the run reference of a dungeon clear', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('says a party clear was a party\'s, and the check reads it as ordinary play', async () => {
        run.notePartyPresence(true);
        run.startRun(DUNGEON, SEED);
        run.markFollowingParty();

        const ref = await clearedRunRef(run);
        expect(ref).toStrictEqual({ ...SOLO_REF, party: true });
        expect(verdictOf(ref)).toBeNull();
    });

    it('leaves the flag out of a solo clear, which still needs its own unlock', async () => {
        run.startRun(DUNGEON, SEED);

        const ref = await clearedRunRef(run);
        expect(ref).toStrictEqual(SOLO_REF);
        expect(verdictOf(ref)).toBe(UNLOCK_FLAG_REASONS.clearWithoutUnlock);
    });

    it('says so for a rejoined party run, even when the link drops again before the clear', async () => {
        // A reload: a new page's run service, which has heard no party yet.
        // The follow puts this player back in their own parked run, and the
        // first peer's presence arrives once that run is under way.
        run.startRun(DUNGEON, SEED);
        run.setResume({ floor: FLOOR, belly: 80, inventory: [] });
        run.markFollowingParty();
        run.notePartyPresence(true);
        run.notePartyPresence(false);

        const ref = await clearedRunRef(run);
        expect(ref).toStrictEqual({ ...SOLO_REF, party: true });
        expect(verdictOf(ref)).toBeNull();
    });

    it('does not carry the flag from a finished party run into the next solo one', async () => {
        run.notePartyPresence(true);
        run.startRun(DUNGEON, SEED);
        await clearedRunRef(run);
        run.notePartyPresence(false);

        run.startRun(DUNGEON, SEED);
        expect(await clearedRunRef(run)).toStrictEqual(SOLO_REF);
    });
});
