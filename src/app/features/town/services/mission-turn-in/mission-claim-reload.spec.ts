import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import type { Mission } from '@singularity/pmd-contracts';
import { DatabaseService } from '../../../../core/services/database/database.service';
import type { PmdMissionDoc, PmdProfile } from '../../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../../core/services/database/database.testing';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PendingGrantStore } from '../../../../core/services/grant/pending-grant.store';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { UnlockLedgerStore } from '../../../../core/services/unlock-ledger/unlock-ledger.store';
import { tiersCrossed } from '../../../../shared/lib/rank/rank-engine';
import { rankTierPaidFlag } from '../../../../shared/lib/rank/rank-rewards';
import { EggService } from '../egg.service';
import { FakePartyGoods } from '../../../../../testing/fake-party-goods';
import { MissionPayoutService } from './mission-payout.service';

/**
 * A turn-in that dies part way pays once across the reload (doc 82 §6).
 *
 * `MissionPayoutService.pay` runs: the items, owed by grant id → ONE profile
 * commit (`SaveService.claimMissionReward`: money, rank points, the crossed
 * tiers' money and the receipt) → the status flip → the receipt's clear. The
 * table below kills the turn-in after each step (the next step throws, as a
 * closed tab would stop it), then "reloads": a fresh SaveService and payout
 * over the rows the dead one left, and the next entry turns in again. Every
 * row ends with the job claimed, the money, rank points and tier money paid
 * once, each item owed once, and no receipt left behind.
 */

const MISSION: Mission = {
    id: 'daily-2026-12-17-2',
    kind: 'daily',
    type: 'find-item',
    dungeonId: 'tiny-woods',
    targetFloor: 3,
    client: 'Pichu',
    target: 'oran_berry',
    difficulty: 2,
    reward: { money: 120, rp: 20, item: 'max_elixir' },
};

/** Ten points short of a tier, so the job's 20 crosses at least one. */
const START_RP = 90;
const START_MONEY = 7;
const CROSSED = tiersCrossed(START_RP, START_RP + MISSION.reward.rp);
const TIER_MONEY = CROSSED.reduce((sum, tier) => sum + tier.rewardMoney, 0);

const PROFILE: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    quizCompletedAt: null,
    quizNature: null,
    money: START_MONEY,
    rankPoints: START_RP,
    storyFlags: { 'story.seen': true },
    updatedAt: '2026-12-17T00:00:00.000Z',
};

function completedDoc(id = MISSION.id, mission: Mission = MISSION): PmdMissionDoc {
    return {
        id,
        boardDate: '2026-12-17',
        missionJson: mission as unknown as Record<string, unknown>,
        status: 'completed',
        progress: { found: true },
        acceptedAt: '2026-12-17T08:00:00.000Z',
    };
}

interface Rows {
    profile: PmdProfile[];
    missions: PmdMissionDoc[];
    pendingGrants: Record<string, unknown>[];
    unlockLedger: Record<string, unknown>[];
}

/** One session (a page load) over `rows`: what the last one left stored. */
function session(rows: Rows) {
    const db = fakeDatabaseService(structuredClone(rows) as never);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            new FakePartyGoods().provider(),
            { provide: DatabaseService, useValue: db.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            // The items are owed through the real pending-grant store, so a
            // second turn-in finds them already owed by id.
            {
                provide: ItemGrantService,
                useFactory: () => {
                    const store = TestBed.inject(PendingGrantStore);
                    return { grant: (g: { id: string; itemId: string; source?: string }) => store.enqueue(g) };
                },
            },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: DialogService, useValue: { open: () => ({ closed: of(undefined) }) } },
            { provide: EggService, useValue: { receive: async () => 'bag' } },
        ],
    });
    const audit = vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
    const save = TestBed.inject(SaveService);
    const rowsNow = (): Rows => ({
        profile: db.collections.pmdProfile.rows as unknown as PmdProfile[],
        missions: db.collections.pmdMissions.rows as unknown as PmdMissionDoc[],
        pendingGrants: db.collections.pmdPendingGrants.rows,
        unlockLedger: db.collections.pmdUnlockLedger.rows,
    });
    return {
        save,
        payout: TestBed.inject(MissionPayoutService),
        audit,
        rows: rowsNow,
        profile: () => rowsNow().profile[0],
        status: (id = MISSION.id) => rowsNow().missions.find(doc => doc.id === id)?.status,
        receipts: () => Object.keys(rowsNow().profile[0]?.storyFlags ?? {}).filter(flag => flag.startsWith('claim:')),
        owed: () => rowsNow().pendingGrants.map(row => row['id']),
    };
}

const FRESH: Rows = { profile: [PROFILE], missions: [completedDoc()], pendingGrants: [], unlockLedger: [] };
const turnIn = (payout: MissionPayoutService) => payout.pay({ id: MISSION.id }, MISSION, { bonusItem: null, treasure: null, dust: 'grass_dust', via: 'board' });

/** The step a turn-in dies in front of: that call throws, as a closed tab stops it. */
type Kill = 'claimMissionReward' | 'setMissionStatus' | 'clearMissionClaimReceipts';

function expectPaidOnce(s: ReturnType<typeof session>): void {
    expect(s.status()).toBe('claimed');
    expect(s.profile().money).toBe(START_MONEY + MISSION.reward.money + TIER_MONEY);
    expect(s.profile().rankPoints).toBe(START_RP + MISSION.reward.rp);
    expect(s.profile().storyFlags['story.seen']).toBe(true);
    expect(s.owed().filter(id => id === `mission:${MISSION.id}:reward`)).toHaveLength(1);
    expect(s.owed().filter(id => id === `mission:${MISSION.id}:exclusive`)).toHaveLength(1);
    for (const tier of CROSSED) {
        for (const item of tier.rewardItems) {
            expect(s.owed().filter(id => id === `rank:${tier.tier}:${item.itemId}`)).toHaveLength(1);
        }
    }
}

describe('a mission turn-in across a reload (doc 82 §6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('crosses a tier with money, so every row below tests the tier money too', () => {
        expect(CROSSED.length).toBeGreaterThan(0);
        expect(TIER_MONEY).toBeGreaterThan(0);
    });

    it('an uninterrupted turn-in pays once, shows its rank-ups and leaves no receipt', async () => {
        const s = session(FRESH);
        const payment = await turnIn(s.payout);

        expect(payment?.crossed).toEqual(CROSSED);
        expectPaidOnce(s);
        expect(s.receipts()).toEqual([]);
        expect(s.audit).toHaveBeenCalledTimes(CROSSED.length);
        // A second press finds the job claimed: nothing more.
        expect(await turnIn(s.payout)).toBeNull();
        expectPaidOnce(s);
    });

    // Doc 82 §6's table, the local half (step 1, the server's word, is the
    // caller's and idempotent on the server).
    it.each<{ dies: string; kill: Kill; next: 'pays' | 'replays' | 'nothing' }>([
        { dies: 'after the items (2)', kill: 'claimMissionReward', next: 'pays' },
        { dies: 'after the profile commit (3)', kill: 'setMissionStatus', next: 'replays' },
        { dies: 'after the status flip (4)', kill: 'clearMissionClaimReceipts', next: 'nothing' },
    ])('dies $dies: the next entry pays exactly once ($next)', async ({ kill, next }) => {
        const first = session(FRESH);
        vi.spyOn(first.save, kill).mockRejectedValueOnce(new Error('tab closed'));
        await expect(turnIn(first.payout)).rejects.toThrow('tab closed');
        const left = structuredClone(first.rows());
        const firstAudits = first.audit.mock.calls.length;

        const second = session(left);
        const payment = await turnIn(second.payout);

        if (next === 'nothing') {
            // The job is claimed: nothing to claim, and the ceremony went
            // with the tab, as the board's own outro does (doc 82 §3).
            expect(payment).toBeNull();
        } else {
            // A replay adds nothing and still shows the rank-ups it owes.
            expect(payment?.crossed).toEqual(CROSSED);
        }
        expectPaidOnce(second);
        // The receipts are gone: cleared by the turn-in, or by the load-time
        // sweep the second session's first mission read ran.
        expect(second.receipts()).toEqual([]);
        // An audit row per tier, written by the claim that paid and never again.
        expect(firstAudits + second.audit.mock.calls.length).toBe(CROSSED.length);
    });

    it('a turn-in killed twice, after the commit and again after the flip, still pays once', async () => {
        const first = session(FRESH);
        vi.spyOn(first.save, 'setMissionStatus').mockRejectedValueOnce(new Error('tab closed'));
        await expect(turnIn(first.payout)).rejects.toThrow('tab closed');

        const second = session(structuredClone(first.rows()));
        vi.spyOn(second.save, 'clearMissionClaimReceipts').mockRejectedValueOnce(new Error('tab closed'));
        await expect(turnIn(second.payout)).rejects.toThrow('tab closed');
        expect(second.receipts()).not.toEqual([]);

        const third = session(structuredClone(second.rows()));
        expect(await turnIn(third.payout)).toBeNull();
        expectPaidOnce(third);
        expect(third.receipts()).toEqual([]);
    });

    it('two turn-ins racing over one job (the board and the square) pay once', async () => {
        const s = session(FRESH);
        const [a, b] = await Promise.all([turnIn(s.payout), turnIn(s.payout)]);

        expect([a, b].filter(payment => payment !== null)).toHaveLength(1);
        expectPaidOnce(s);
        expect(s.receipts()).toEqual([]);
    });

    it('a points-only rescue goes through the same commit: rank points once, no money', async () => {
        const rescue: Mission = { ...MISSION, id: 'player-rescue-42', kind: 'player-rescue', type: 'rescue', reward: { money: 0, rp: 20 } };
        const rows: Rows = { ...FRESH, missions: [completedDoc(rescue.id, rescue)] };
        const first = session(rows);
        vi.spyOn(first.save, 'setMissionStatus').mockRejectedValueOnce(new Error('tab closed'));
        const pay = (payout: MissionPayoutService) =>
            payout.pay({ id: rescue.id }, rescue, { bonusItem: 'oran_berry', treasure: null, dust: 'grass_dust', pointsOnly: true, via: 'board' });
        await expect(pay(first.payout)).rejects.toThrow('tab closed');

        const second = session(structuredClone(first.rows()));
        const payment = await pay(second.payout);

        expect(payment).toEqual({ itemIds: [], itemNames: [], crossed: CROSSED, egg: null });
        expect(second.status(rescue.id)).toBe('claimed');
        expect(second.profile().money).toBe(START_MONEY + TIER_MONEY);
        expect(second.profile().rankPoints).toBe(START_RP + rescue.reward.rp);
        expect(second.owed().filter(id => String(id).startsWith('mission:'))).toEqual([]);
        expect(second.receipts()).toEqual([]);
    });
});

describe('SaveService.claimMissionReward (doc 82 §6)', () => {
    afterEach(() => TestBed.resetTestingModule());

    const FLAGS = ['quest.reshiram.home', 'quest.reshiram.outro'];

    it('writes money, rank points, tier money, the flags and the receipts in one commit', async () => {
        const s = session(FRESH);
        const claim = await s.save.claimMissionReward(MISSION.id, { money: 50, rp: 20, flags: FLAGS });

        expect(claim).toEqual({ claimed: true, crossed: CROSSED });
        expect(s.profile()).toMatchObject({ money: START_MONEY + 50 + TIER_MONEY, rankPoints: START_RP + 20 });
        expect(s.profile().storyFlags).toEqual({
            'story.seen': true,
            [FLAGS[0]]: true,
            [FLAGS[1]]: true,
            [`claim:${MISSION.id}`]: true,
            ...Object.fromEntries(CROSSED.map(tier => [`claim:${MISSION.id}:rank:${tier.tier}`, true])),
            // The tier's pay-once record, in the same commit as its money.
            ...Object.fromEntries(CROSSED.map(tier => [rankTierPaidFlag(tier.tier), true])),
        });
        // The claim is not the flip: the doc waits for `setMissionStatus`.
        expect(s.status()).toBe('completed');
    });

    it('a replay after a reload adds nothing, flags included, and returns the tiers the first claim recorded', async () => {
        const first = session(FRESH);
        await first.save.claimMissionReward(MISSION.id, { money: 50, rp: 20, flags: FLAGS });
        const paid = structuredClone(first.profile());

        // A later RP docking must not change which tiers the replay shows.
        const second = session({ ...structuredClone(first.rows()), profile: [{ ...paid, rankPoints: 0 }] });
        expect(await second.save.claimMissionReward(MISSION.id, { money: 50, rp: 20, flags: [...FLAGS, 'other'] })).toEqual({
            claimed: false,
            crossed: CROSSED,
        });
        expect(second.profile()).toMatchObject({ money: paid.money, rankPoints: 0 });
        expect(second.profile().storyFlags['other']).toBeUndefined();
        expect(second.audit).not.toHaveBeenCalled();
    });

    it.each(['accepted', 'claimed'] as const)('refuses a %s doc, writing nothing', async status => {
        const s = session({ ...FRESH, missions: [{ ...completedDoc(), status }] });
        expect(await s.save.claimMissionReward(MISSION.id, { money: 50, rp: 20, flags: FLAGS })).toBeNull();
        expect(s.profile()).toEqual(PROFILE);
    });

    it('refuses a missing doc, writing nothing', async () => {
        const s = session({ ...FRESH, missions: [] });
        expect(await s.save.claimMissionReward(MISSION.id, { money: 50, rp: 20 })).toBeNull();
        expect(s.profile()).toEqual(PROFILE);
    });

    it("clears one job's receipts and keeps another's", async () => {
        const other = completedDoc('daily-2026-12-17-3');
        const s = session({ ...FRESH, missions: [completedDoc(), other] });
        await s.save.claimMissionReward(MISSION.id, { money: 0, rp: 20 });
        await s.save.claimMissionReward(other.id, { money: 0, rp: 1 });

        await s.save.clearMissionClaimReceipts(MISSION.id);

        expect(s.receipts()).toEqual([`claim:${other.id}`]);
    });

    it('the load-time sweep keeps the receipt of a job still completed', async () => {
        const first = session(FRESH);
        await first.save.claimMissionReward(MISSION.id, { money: 0, rp: 20 });

        const second = session(structuredClone(first.rows()));
        await second.save.getMissions();

        expect(second.receipts()).toContain(`claim:${MISSION.id}`);
    });

    it('the load-time sweep clears receipts of a claimed or missing job in one write, and writes no profile into an empty save', async () => {
        const stale = {
            [`claim:${MISSION.id}`]: true,
            [`claim:${MISSION.id}:rank:2`]: true,
            'claim:gone-job': true,
        };
        const s = session({
            ...FRESH,
            profile: [{ ...PROFILE, storyFlags: { ...PROFILE.storyFlags, ...stale } }],
            missions: [{ ...completedDoc(), status: 'claimed' }],
        });
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        await s.save.getMissions();
        warn.mockRestore();
        expect(s.profile().storyFlags).toEqual(PROFILE.storyFlags);

        const empty = session({ ...FRESH, profile: [] });
        await empty.save.getMissions();
        expect(empty.rows().profile).toEqual([]);
    });
});
