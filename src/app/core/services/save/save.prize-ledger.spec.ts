import { TestBed } from '@angular/core/testing';
import {
    PIT_BOSS_INTERVAL,
    RAID_FLOORS,
    UNLOCK_FLAG_REASONS,
    UnlockEventSchema,
    checkUnlockLedger,
    type UnlockLedgerRow,
} from '@singularity/pmd-contracts';
import { SaveService } from './save.service';
import { RegistryService } from '../registry/registry.service';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { DatabaseService } from '../database/database.service';
import { PmdAuthService } from '../auth/pmd-auth.service';
import { fakeDatabaseService } from '../database/database.testing';
import type { PmdProfile } from '../database/database.service';
import { PIT_ID } from '../../../features/dungeon/config/pit-config';

/**
 * Which recruits reach the unlock audit ledger, judged by the server's own
 * check (Sentry 7749663525, 2026-09-24/25: Articuno, Moltres and Suicune, each
 * `prize-floor-impossible`).
 *
 * `addToRoster` used to read a prize off the roster ORIGIN, and `boss` is two
 * things: the Pit's arena prize, and the ordinary revisit recruit a story boss
 * offers. The second has no run, so every one went to the server as a Pit
 * trial with no floor. A prize is now whatever its caller says it won.
 */

const profile: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-01T00:00:00.000Z',
};

function setup() {
    const fake = fakeDatabaseService({ profile: [{ ...profile }] });
    TestBed.configureTestingModule({
        providers: [
            { provide: DatabaseService, useValue: fake.service },
            // Signed out: a claimed prize is queued for the register, never sent.
            { provide: PmdAuthService, useValue: { user: () => null, accountVersion: 0, isSignedIn: () => false, renewSession: async () => false } },
        ],
    });
    return {
        save: TestBed.inject(SaveService),
        registry: TestBed.inject(RegistryService),
        store: TestBed.inject(UnlockLedgerStore),
        rows: fake.collections.pmdUnlockLedger.rows,
        townRecords: fake.collections.pmdTownRecords,
    };
}

/** The recruit rows the outbox would flush. */
function recruits(rows: readonly Record<string, unknown>[]): Record<string, unknown>[] {
    return rows.filter(row => row['kind'] === 'recruit');
}

/** The outbox as the flush sends it and the server stores it → each row's verdict. */
function judged(rows: readonly Record<string, unknown>[]): (string | null)[] {
    // Received now: the rows were stamped on the real clock a moment ago.
    const receivedAt = new Date().toISOString();
    const stored: UnlockLedgerRow[] = rows.map(row => ({
        ...UnlockEventSchema.parse({
            eventId: row['id'],
            kind: row['kind'],
            unlockId: row['unlockId'],
            occurredAt: row['occurredAt'],
            snapshot: row['snapshot'],
        }),
        receivedAt,
    }));
    const verdicts = new Map(checkUnlockLedger(stored).map(v => [v.eventId, v.flaggedReason]));
    return rows.map(row => verdicts.get(String(row['id'])) ?? null);
}

describe('SaveService.addToRoster — which recruits are prizes', () => {
    async function withBaseline() {
        const harness = setup();
        await harness.store.record('baseline', 'baseline', await harness.store.snapshot(profile));
        return harness;
    }

    it('writes no ledger row for an ordinary boss recruit, so nothing is flagged', async () => {
        const { save, rows } = await withBaseline();

        // `maybeRecruitBoss`: origin `boss`, no run, not a prize.
        await save.addToRoster('Articuno', 40, { isBossRecruit: true, origin: 'boss' });

        expect(recruits(rows)).toEqual([]);
        expect(judged(rows)).toEqual([null]);
    });

    it('records a Pit prize on a boss floor with its source and run, and it passes', async () => {
        const { save, rows } = await withBaseline();
        const run = { dungeonId: PIT_ID, floor: PIT_BOSS_INTERVAL, seed: '7' };

        const entry = await save.addToRoster('Moltres', 50, {
            isBossRecruit: true,
            shiny: true,
            toStorage: true,
            origin: 'boss',
            prizeSource: 'pit-trial',
            run,
        });

        const [row] = recruits(rows);
        expect(row).toMatchObject({
            unlockId: entry.id,
            snapshot: { prizeSource: 'pit-trial', run },
        });
        expect(judged(rows)).toEqual([null, null]);
    });

    it('records a raid prize past RAID_FLOORS with its source and run, and it passes', async () => {
        const { save, rows } = await withBaseline();
        const run = { dungeonId: 'raid-2026-W39', floor: RAID_FLOORS, seed: '11' };

        await save.addToRoster('Suicune', 60, {
            isBossRecruit: true,
            shiny: true,
            toStorage: true,
            origin: 'raid',
            prizeSource: 'weekly-raid',
            run,
        });

        expect(recruits(rows)[0]).toMatchObject({ snapshot: { prizeSource: 'weekly-raid', run } });
        expect(judged(rows)).toEqual([null, null]);
    });

    it('still gets a Pit prize with no run flagged — the check is unchanged', async () => {
        const { save, rows } = await withBaseline();

        await save.addToRoster('Moltres', 50, { origin: 'boss', prizeSource: 'pit-trial' });

        expect(judged(rows)).toEqual([null, UNLOCK_FLAG_REASONS.prizeFloorImpossible]);
    });
});

describe('RegistryService.claimPrize — a held prize keeps the source it was won under', () => {
    it('records a claimed Pit prize as a Pit trial on the floor it came off', async () => {
        const { registry, rows } = setup();
        const run = { dungeonId: PIT_ID, floor: PIT_BOSS_INTERVAL * 2, seed: '3' };
        const held = await registry.holdPrize({
            species: 'Moltres',
            level: 50,
            moves: [],
            shiny: true,
            isBossRecruit: true,
            origin: 'boss',
            prizeSource: 'pit-trial',
            run,
        });
        expect((await registry.pendingPrizes())[0].prizeSource).toBe('pit-trial');

        await registry.claimPrize(held.id);

        expect(recruits(rows)[0]).toMatchObject({ snapshot: { prizeSource: 'pit-trial', run } });
        expect(judged(rows)).toEqual([null]);
    });

    it('reads a prize held before the field existed by the only path that could hold it', async () => {
        const { registry, rows, townRecords } = setup();
        const run = { dungeonId: PIT_ID, floor: PIT_BOSS_INTERVAL, seed: '5' };
        // Only the Pit arena ever held a `boss` prize; the revisit recruit is
        // refused at the cap instead.
        await townRecords.insert({
            id: 'main',
            pendingPrizes: [
                {
                    id: 'held-legacy',
                    species: 'Articuno',
                    level: 50,
                    moves: [],
                    shiny: true,
                    isBossRecruit: true,
                    origin: 'boss',
                    run,
                    wonAt: '2026-09-20T00:00:00.000Z',
                },
            ],
        });

        await registry.claimPrize('held-legacy');

        expect(recruits(rows)[0]).toMatchObject({ snapshot: { prizeSource: 'pit-trial', run } });
    });
});
