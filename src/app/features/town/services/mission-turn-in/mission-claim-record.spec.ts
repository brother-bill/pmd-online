import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { PmdMissionClaimSchema, PmdSaveBlobSchema, gameDayKey } from '@singularity/pmd-contracts';
import type { Mission, PmdMissionClaim } from '@singularity/pmd-contracts';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdMissionDoc } from '../../../../core/services/database/database.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { FakeDatabaseService } from '../../../../core/services/sync/restore-db.testing';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import type { NewEgg } from '../../../../shared/lib/records/egg-records';
import { EggService } from '../egg.service';
import type { EggReceipt } from '../egg.service';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { MissionPayoutService } from './mission-payout.service';

/**
 * The claim record (doc 82 §9): what a turn-in paid, on the mission doc.
 *
 * Over the real `SaveService` (an in-memory database with the real restore
 * barrier) and the real payout: the record lands in the SAME write as the
 * flip to `claimed`, so no reader ever sees one without the other; it rides
 * the save blob out and back in through the contract's parse; and a flip
 * the state machine refuses writes none, so the turn-in that lost a race
 * never overwrites the winner's.
 */

/** Today, so the load-time pruner keeps the claimed doc (`staleClaimedBoardJobs`). */
const TODAY = gameDayKey(new Date());

const DAILY: Mission = {
    id: `daily-${TODAY}-1`,
    kind: 'daily',
    type: 'find-item',
    dungeonId: 'tiny-woods',
    targetFloor: 3,
    client: 'Pichu',
    target: 'oran_berry',
    difficulty: 2,
    reward: { money: 120, rp: 20, item: 'max_elixir' },
};

const EGG: NewEgg = { id: `mission:${DAILY.id}:egg`, species: 'Pichu', gender: 'M', floor: 3 };

function completedDoc(mission: Mission = DAILY): PmdMissionDoc {
    return {
        id: mission.id,
        boardDate: TODAY,
        missionJson: mission as unknown as Record<string, unknown>,
        status: 'completed',
        progress: { found: true },
        acceptedAt: `${TODAY}T08:00:00.000Z`,
    };
}

describe('the mission claim record (doc 82 §9)', () => {
    let db: FakeDatabaseService;
    let save: SaveService;
    let sync: SyncService;
    let payout: MissionPayoutService;
    let eggAnswer: EggReceipt;

    beforeEach(async () => {
        db = new FakeDatabaseService();
        eggAnswer = 'storage';
        TestBed.configureTestingModule({
            providers: [
                new FakePartyGoods().provider(),
                { provide: DatabaseService, useValue: db },
                { provide: ItemGrantService, useValue: { grant: async () => undefined } },
                { provide: EggService, useValue: { receive: async () => eggAnswer } },
                { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
                { provide: TranslationService, useValue: { instant: (key: string) => key } },
            ],
        });
        vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
        save = TestBed.inject(SaveService);
        sync = TestBed.inject(SyncService);
        // The payout's checkpoint arms a push timer; nothing here pushes.
        vi.spyOn(sync, 'markDirty').mockImplementation(() => undefined);
        payout = TestBed.inject(MissionPayoutService);
        await save.updateProfile({ teamName: 'Team Record', money: 0, rankPoints: 0 });
        await db.store['pmdMissions'].insert(completedDoc() as unknown as Record<string, unknown>);
    });

    afterEach(() => TestBed.resetTestingModule());

    const stored = async (id = DAILY.id) =>
        (await save.getMissions()).find(doc => doc.id === id);

    it('lands in the same write as the flip, with what the turn-in paid', async () => {
        // Every write the doc takes, as a live query hears it.
        const seen: Pick<PmdMissionDoc, 'status' | 'claim'>[] = [];
        const watch = db.store['pmdMissions'].findOne(DAILY.id).$.subscribe(doc => {
            const row = doc?.toJSON() as PmdMissionDoc | undefined;
            if (row) seen.push({ status: row.status, claim: row.claim });
        });
        const before = Date.now();
        const payment = await payout.pay({ id: DAILY.id }, DAILY, {
            bonusItem: 'oran_berry',
            treasure: 'gold_ribbon',
            egg: EGG,
            via: 'board',
            vaultPoke: 60,
        });
        watch.unsubscribe();
        expect(payment).not.toBeNull();

        // No write ever showed the flip without its record, or a record
        // before the flip.
        expect(seen.length).toBeGreaterThan(1);
        for (const write of seen) expect(write.status === 'claimed').toBe(write.claim !== undefined);

        const doc = await stored();
        expect(doc?.status).toBe('claimed');
        const claim = doc?.claim;
        expect(claim).toEqual({
            at: expect.any(String),
            via: 'board',
            money: 120,
            rp: 20,
            rewardItemIds: ['max_elixir', 'oran_berry', 'gold_ribbon'],
            egg: 'storage',
            vaultPoke: 60,
        });
        expect(Date.parse(claim?.at ?? '')).toBeGreaterThanOrEqual(before - 1);
        // The contract's own shape, as the server will read it.
        expect(PmdMissionClaimSchema.safeParse(claim).success).toBe(true);
    });

    it("names a top-rank notice's type Dust after the job's own item (doc 88 §5)", async () => {
        await payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, dust: 'grass_dust', via: 'board' });

        const claim = (await stored())?.claim;
        expect(claim?.rewardItemIds).toEqual(['max_elixir', 'grass_dust']);
        expect(PmdMissionClaimSchema.safeParse(claim).success).toBe(true);
    });

    it('records zeros and no items for "points only", and no egg for a duplicate', async () => {
        eggAnswer = 'duplicate';
        await payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, egg: EGG, via: 'arrival' });
        expect((await stored())?.claim).toEqual({
            at: expect.any(String), via: 'arrival', money: 120, rp: 20, rewardItemIds: ['max_elixir'],
        });

        const rescue: Mission = { ...DAILY, id: `daily-${TODAY}-2`, reward: { money: 80, rp: 15, item: 'max_elixir' } };
        await db.store['pmdMissions'].insert(completedDoc(rescue) as unknown as Record<string, unknown>);
        await payout.pay({ id: rescue.id }, rescue, { bonusItem: 'oran_berry', treasure: null, pointsOnly: true, via: 'board' });
        expect((await stored(rescue.id))?.claim).toEqual({ at: expect.any(String), via: 'board', money: 0, rp: 15, rewardItemIds: [] });
    });

    it('survives an export and import of the save blob', async () => {
        await payout.pay({ id: DAILY.id }, DAILY, { bonusItem: 'oran_berry', treasure: null, egg: EGG, via: 'arrival', vaultPoke: 60 });
        const claim = (await stored())?.claim;
        expect(claim).toBeDefined();

        const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
        expect(wire.missions?.find(doc => doc.id === DAILY.id)?.claim).toEqual(claim);

        await save.resetMissions();
        expect(await stored()).toBeUndefined();
        await save.importBlob(wire);
        expect(await stored()).toMatchObject({ status: 'claimed', claim });
    });

    it('keeps a claimed doc with no record, from before v1 or a server that stripped it', async () => {
        await payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, via: 'board' });
        const wire = PmdSaveBlobSchema.parse(JSON.parse(JSON.stringify(await sync.buildSaveBlob())));
        const stripped = {
            ...wire,
            missions: wire.missions?.map(({ claim: _claim, ...doc }) => doc),
        };
        await save.importBlob(PmdSaveBlobSchema.parse(stripped));
        const doc = await stored();
        expect(doc?.status).toBe('claimed');
        expect(doc && 'claim' in doc).toBe(false);
    });

    it('writes none when the flip is refused', async () => {
        const record: PmdMissionClaim = { at: `${TODAY}T09:00:00.000Z`, via: 'board', money: 1, rp: 1, rewardItemIds: [] };

        // Not completed yet: accepted → claimed is no move.
        const accepted = { ...completedDoc({ ...DAILY, id: `daily-${TODAY}-3` }), status: 'accepted' as const };
        await db.store['pmdMissions'].insert(accepted as unknown as Record<string, unknown>);
        expect(await save.setMissionStatus(accepted.id, 'claimed', record)).toBe(false);
        expect((await stored(accepted.id))?.claim).toBeUndefined();

        // Already claimed: the first turn-in's record stays.
        await payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, via: 'board' });
        const first = (await stored())?.claim;
        expect(await save.setMissionStatus(DAILY.id, 'claimed', { ...record, via: 'arrival' })).toBe(false);
        expect((await stored())?.claim).toEqual(first);

        // A record is only ever for the flip to `claimed`.
        const other = { ...completedDoc({ ...DAILY, id: `daily-${TODAY}-4` }), status: 'accepted' as const };
        await db.store['pmdMissions'].insert(other as unknown as Record<string, unknown>);
        expect(await save.setMissionStatus(other.id, 'completed', record)).toBe(true);
        expect((await stored(other.id))?.claim).toBeUndefined();
    });

    it('two turn-ins at once leave one record, the paying one\'s', async () => {
        const [board, arrival] = await Promise.all([
            payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, via: 'board' }),
            payout.pay({ id: DAILY.id }, DAILY, { bonusItem: null, treasure: null, via: 'arrival' }),
        ]);
        // Exactly one of them flipped the doc, and the record is its own.
        expect([board, arrival].filter(paid => paid !== null)).toHaveLength(1);
        expect((await stored())?.claim?.via).toBe(board ? 'board' : 'arrival');
    });
});
