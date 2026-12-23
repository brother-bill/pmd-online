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
import { BALANCE } from '../../../shared/config/balance.config';
import type { PendingPrize } from '../../../shared/lib/registry/registry-types';
import { PIT_ID } from '../../../shared/config/pit-config';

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
        roster: fake.collections.pmdRoster,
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
        // Those builds held only the Pit arena's `boss` prize; a revisit
        // recruit held on 2026-12-22 says `prizeSource: null`.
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

describe('RegistryService.claimPrize — a held recruit that is no prize (doc 93 §5.3)', () => {
    /** A row as the save holds it: a wild or a guardian is not held any more, but one already held stays. */
    const row = (over: Partial<PendingPrize>): PendingPrize => ({
        id: 'held-shiny',
        species: 'Pikachu',
        level: 40,
        moves: ['Peck'],
        shiny: true,
        isBossRecruit: false,
        origin: 'wild',
        prizeSource: null,
        wonAt: '2026-12-22T00:00:00.000Z',
        ...over,
    });

    it.each([
        { origin: 'boss', species: 'Articuno', isBossRecruit: true },
        { origin: 'wild', species: 'Pikachu', isBossRecruit: false },
        { origin: 'pond', species: 'Magikarp', isBossRecruit: false },
    ] as const)('stores a shiny $origin recruit under its own origin and writes no ledger row', async recruit => {
        const { registry, rows, roster, townRecords } = setup();
        await townRecords.insert({ id: 'main', pendingPrizes: [row(recruit)] });

        const claimed = await registry.claimPrize('held-shiny');

        expect(claimed).toMatchObject({ ...recruit, level: 40, moves: ['Peck'], shiny: true, partySlot: -1 });
        expect(roster.rows).toHaveLength(1);
        expect(roster.rows[0]).toMatchObject({ species: recruit.species, origin: recruit.origin, shiny: true });
        expect(recruits(rows)).toEqual([]);
        expect(await registry.pendingPrizes()).toEqual([]);
    });

    it('holds a pond catch with "no prize" said out loud: absent would read as legacy', async () => {
        const { registry } = setup();
        await registry.holdPrize({
            species: 'Magikarp',
            level: 5,
            moves: [],
            shiny: true,
            isBossRecruit: false,
            origin: 'pond',
            prizeSource: null,
        });
        expect((await registry.pendingPrizes())[0].prizeSource).toBeNull();
    });

    it('hands a Spinda over with the spots it was seen with', async () => {
        const { registry, roster, townRecords } = setup();
        await townRecords.insert({ id: 'main', pendingPrizes: [row({ species: 'Spinda', spotSeed: 0x2c05_809a })] });

        expect((await registry.claimPrize('held-shiny'))?.spotSeed).toBe(0x2c05_809a);
        expect(roster.rows[0]['spotSeed']).toBe(0x2c05_809a);
    });

    it('stays held while the roster is at the cap', async () => {
        const { registry, rows, roster, townRecords } = setup();
        for (let i = 0; i < BALANCE.rosterCap; i++) {
            await roster.insert({ id: `kept-${i}`, species: 'Pidgey', partySlot: -1 });
        }
        const held = row({ species: 'Articuno', isBossRecruit: true, origin: 'boss' });
        await townRecords.insert({ id: 'main', pendingPrizes: [held] });

        expect(await registry.claimPrize('held-shiny')).toBeNull();

        expect(await registry.pendingPrizes()).toEqual([held]);
        expect(roster.rows).toHaveLength(BALANCE.rosterCap);
        expect(recruits(rows)).toEqual([]);
    });
});
