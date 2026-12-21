import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from './save.service';
import { PendingGrantStore } from '../grant/pending-grant.store';
import { UnlockLedgerStore } from '../unlock-ledger/unlock-ledger.store';
import { tiersCrossed } from '../../../features/dungeon/lib/progression';
import { DatabaseService } from '../database/database.service';
import { StoryStateService } from '../../../features/story/services/story-state.service';
import { FakeCollection, withFakeLocal } from '../database/database.testing';
import type { PmdProfile } from '../database/database.service';

/**
 * `pmdProfile` is ONE document carrying money, the bank balance, rank points,
 * story flags, the story record, the cast anchors and the settings map — and
 * until this spec existed every one of those was written by a whole-document
 * read-modify-write with an `await` between the read and the upsert and no
 * revision check.
 *
 * Two things go wrong when two of those overlap, and the tests below assert
 * against both:
 *
 *  - RxDB refuses the second upsert, because it was derived from a revision
 *    the first already replaced: `RxError (CONFLICT)` on `pmdProfile/main`.
 *    That is the hard failure that turned the Playwright suite red — 51 of
 *    them across four shards, every one naming this collection.
 *  - Where it does NOT throw, the second write silently wins with a document
 *    built from the stale read, and the first write is simply gone. That is
 *    the worse half: a bought item with the money still in the bag, a story
 *    flag that un-sets itself, a rank award that never happened.
 *
 * Every write now goes through `SaveService.mutateProfile`, which serialises
 * on a promise chain and hands the mutator the document as it is INSIDE the
 * lock — the same shape as `mutateTownRecords` and its spec next door.
 *
 * Measured, not asserted: with the promise chain in `queueProfileWrite`
 * removed and nothing else changed, 12 of the 14 tests below fail. The two
 * that survive are the queue-healing test (it describes the primitive, not
 * the bug) and the named-keys-only test (a lone writer races nobody).
 *
 * The same 12 fail BOTH ways, which is the point:
 *  - with the revision check below live, every one of them throws the exact
 *    `RxError (CONFLICT)` CI reports — on an upsert for the mutation tests,
 *    and on the find-or-insert in `getProfile` for the three fresh-save ones,
 *    which is the 409 the Playwright suite took on every first page load;
 *  - with the revision check relaxed, none of them throws and the rest fail
 *    on their assertions instead: 50 Poke gone from a pair of payouts, both
 *    halves of a double-spend approved out of a balance that covered one,
 *    a 300 bank deposit gone, a marked story beat gone, an RP award gone.
 *
 * That second list is what the browser does whenever the conflict does NOT
 * land, and it is why the tests assert on the stored document rather than
 * merely on the absence of a throw.
 */

/**
 * A collection that behaves like RxDB on the two points that matter: reads
 * and writes take several microtasks, so a second writer genuinely gets to
 * run between another's read and its upsert; and a write is rejected when the
 * document moved under it.
 *
 * With an instant double the race is real but rarely lands, and a test that
 * only sometimes reproduces a bug is not a guard.
 */
class RacyCollection<T extends Record<string, unknown>> extends FakeCollection<T> {
    /** Bumped on every landed write — RxDB's `_rev`, counted rather than hashed. */
    private revisions = new Map<string, number>();
    /** Conflicts seen, for the tests that assert the CI failure by name. */
    conflicts = 0;

    constructor(
        private readonly idKey: string,
        rows: T[] = [],
    ) {
        super(idKey, rows);
    }

    private static async yieldTurns(): Promise<void> {
        for (let i = 0; i < 8; i++) await Promise.resolve();
    }

    private revOf(id: string): number {
        return this.revisions.get(id) ?? 0;
    }

    override findOne(id: string) {
        const inner = super.findOne(id);
        return {
            ...inner,
            exec: async () => {
                await RacyCollection.yieldTurns();
                return inner.exec();
            },
        };
    }

    override async upsert(row: T): Promise<void> {
        const id = String(row[this.idKey]);
        // RxDB's upsert reads the current revision, then writes against it.
        const seen = this.revOf(id);
        await RacyCollection.yieldTurns();
        if (this.revOf(id) !== seen) {
            this.conflicts++;
            throw new Error(
                'RxError (CONFLICT): Document update conflict. When changing a ' +
                    'document you must work on the previous revision\n' +
                    `collection: "pmdProfile"   id: "${id}"`,
            );
        }
        this.revisions.set(id, seen + 1);
        return super.upsert(row);
    }

    override async insert(row: T): Promise<void> {
        await RacyCollection.yieldTurns();
        await super.insert(row);
        this.revisions.set(String(row[this.idKey]), 1);
    }
}

const BASE: PmdProfile = {
    id: 'main',
    teamName: 'Rescue Team',
    quizCompletedAt: null,
    quizNature: null,
    money: 0,
    rankPoints: 0,
    storyFlags: {},
    updatedAt: '2026-09-11T00:00:00.000Z',
};

function setup(seed: Partial<PmdProfile> | null = {}) {
    const profiles = new RacyCollection<PmdProfile & Record<string, unknown>>(
        'id',
        seed === null ? [] : [{ ...BASE, ...seed } as PmdProfile & Record<string, unknown>],
    );
    const collections = withFakeLocal({
        pmdRoster: new FakeCollection('id', []),
        pmdProfile: profiles,
        pmdBag: new FakeCollection('itemId', []),
        pmdStorage: new FakeCollection('itemId', []),
        pmdMissions: new FakeCollection('id', []),
        pmdTownRecords: new FakeCollection('id', []),
        pmdPendingGrants: new FakeCollection('id', []),
    });
    TestBed.configureTestingModule({
        providers: [
            {
                provide: DatabaseService,
                useValue: { collections: async () => collections, listRunStates: async () => [] },
            },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
        ],
    });
    return {
        save: TestBed.inject(SaveService),
        story: TestBed.inject(StoryStateService),
        profiles,
        collections,
        stored: () => profiles.rows[0] as unknown as PmdProfile | undefined,
    };
}

describe('pmdProfile — two writers, one document', () => {
    it('two earnings resolved at once both land, with no conflict', async () => {
        const { save, profiles, stored } = setup({ money: 100 });

        // Both started before either finishes: a Kecleon sale and a mission
        // payout are one dialog apart in the hub.
        await Promise.all([save.earnMoney(50), save.earnMoney(25)]);

        expect(stored()!.money).toBe(175);
        expect(profiles.conflicts).toBe(0);
    });

    it('a collapse penalty and a payout do not clobber each other', async () => {
        const { save, stored } = setup({ money: 1000 });

        // The dungeon's applyCollapsePenalty shape, racing the run payout —
        // the interleaving the failing dungeon-run spec exercises.
        const [lost] = await Promise.all([
            save.mutateProfile(current => {
                const moneyLost = Math.floor(current.money * 0.5);
                return { patch: { money: current.money - moneyLost }, result: moneyLost };
            }),
            save.earnMoney(300),
        ]);

        // Either order is legal; neither writer may vanish. Penalty first:
        // 1000 → 500 → 800. Payout first: 1300 → 650.
        expect([800, 650]).toContain(stored()!.money);
        expect(stored()!.money).toBe(lost === 500 ? 800 : 650);
    });

    it('two purchases racing one balance cannot both succeed', async () => {
        const { save, stored } = setup({ money: 100 });

        // The check and the debit are one mutation, so two buys cannot both
        // read "affordable" — 80 + 80 out of 100 must refuse one.
        const results = await Promise.all([save.spendMoney(80), save.spendMoney(80)]);

        expect(results.filter(Boolean)).toHaveLength(1);
        expect(stored()!.money).toBe(20);
    });

    it('a bank deposit and a shop purchase both come out of the same balance', async () => {
        const { save, stored } = setup({ money: 500, bankMoney: 0 });

        await Promise.all([save.depositMoney(300), save.spendMoney(150)]);

        expect(stored()!.bankMoney).toBe(300);
        expect(stored()!.money).toBe(50);
    });

    it('two story flags set at once both survive', async () => {
        const { save, stored } = setup({ storyFlags: { 'act1-awakening': true } });

        await Promise.all([save.setStoryFlag('board-notice-a'), save.setStoryFlag('board-notice-b')]);

        expect(stored()!.storyFlags).toEqual({
            'act1-awakening': true,
            'board-notice-a': true,
            'board-notice-b': true,
        });
    });

    it('a story beat and a settings write do not erase each other', async () => {
        const { save, story, stored } = setup();

        // Different FIELDS of the same document — the case a whole-document
        // upsert loses even though the two writers never touch a shared key.
        await Promise.all([
            story.markBeat('act1.awakening'),
            save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), patientFishing: true } },
                result: null,
            })),
        ]);

        expect(stored()!.story?.beats).toEqual({ 'spine.act1.awakening': true });
        expect(stored()!.storyFlags['act1-awakening']).toBe(true);
        expect(stored()!.settings?.['patientFishing']).toBe(true);
    });

    it('a beat and a choice recorded at once both stay on the story record', async () => {
        const { story, stored } = setup();

        await Promise.all([
            story.markBeat('act1.awakening'),
            story.setChoice('bell-response', 'kind'),
        ]);

        expect(stored()!.story?.beats).toEqual({ 'spine.act1.awakening': true });
        expect(stored()!.story?.choices).toEqual({ 'spine.bell-response': 'kind' });
    });

    it('two settings maps written at once keep both keys', async () => {
        const { save, stored } = setup({ settings: { simpleReel: true } });

        // FishingService.persistSetting and ChatService.patchSettings spread
        // the SAME map from two services.
        await Promise.all([
            save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), patientFishing: true } },
                result: null,
            })),
            save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), chatMutes: 'abc' } },
                result: null,
            })),
        ]);

        expect(stored()!.settings).toEqual({
            simpleReel: true,
            patientFishing: true,
            chatMutes: 'abc',
        });
    });

    it('an RP award and a payout both count, tier reward included', async () => {
        const { save, stored } = setup({ money: 0, rankPoints: 0 });

        // 120 RP crosses Bronze (rpNeeded 100), which credits 500 Poke. The
        // payout of 100 has to survive that credit, and vice versa.
        const [{ oldRp, newRp, crossed }] = await Promise.all([
            save.awardRp(120),
            save.earnMoney(100),
        ]);

        expect({ oldRp, newRp }).toEqual({ oldRp: 0, newRp: 120 });
        expect(crossed.map(t => t.name)).toEqual(['Bronze']);
        expect(stored()!.rankPoints).toBe(120);
        expect(stored()!.money).toBe(600);
    });

    it('a first-boot profile is created once even with two writers racing', async () => {
        const { save, profiles, stored } = setup(null);

        await Promise.all([save.earnMoney(10), save.setStoryFlag('seen-intro')]);

        expect(profiles.rows).toHaveLength(1);
        expect(stored()!.money).toBe(10);
        expect(stored()!.storyFlags['seen-intro']).toBe(true);
    });

    it('two plain reads on a fresh save do not both insert it', async () => {
        const { save, profiles } = setup(null);

        // `getProfile` is find-or-INSERT, and on a fresh save every reader
        // misses: the hub menu, the sync service and the party session all
        // read the profile on one boot, several inside a single Promise.all.
        // Unqueued, the second insert is a 409 — the same CONFLICT as a
        // racing upsert, thrown one line earlier.
        const [a, b] = await Promise.all([save.getProfile(), save.getProfile()]);

        expect(profiles.rows).toHaveLength(1);
        expect(a.id).toBe('main');
        expect(b.id).toBe('main');
    });

    it('a read and a write on a fresh save agree on one document', async () => {
        const { save, profiles } = setup(null);

        const [read] = await Promise.all([save.getProfile(), save.earnMoney(40)]);

        expect(profiles.rows).toHaveLength(1);
        // The read may legitimately see 0 or 40 depending on order; what it
        // may not do is create a second `main` for the write to lose.
        expect([0, 40]).toContain(read.money);
        expect((profiles.rows[0] as unknown as PmdProfile).money).toBe(40);
    });

    it('a failed write does not wedge the queue behind it', async () => {
        const { save, stored } = setup({ money: 100 });

        await expect(
            save.mutateProfile(() => {
                throw new Error('disk on fire');
            }),
        ).rejects.toThrow('disk on fire');

        await save.updateProfile({ teamName: 'Team Ember' });
        expect(stored()!.teamName).toBe('Team Ember');
        expect(stored()!.money).toBe(100);
    });

    it('a patch only ever moves the keys it names', async () => {
        const { save, stored } = setup({ money: 100 });
        // A patch derived from a snapshot taken BEFORE a sibling wrote is
        // still safe: the merge happens against a fresh read inside the lock.
        const snapshot = await save.getProfile();
        await save.earnMoney(50);
        await save.updateProfile({ teamName: `${snapshot.teamName}!` });

        expect(stored()!.money).toBe(150);
        expect(stored()!.teamName).toBe('Rescue Team!');
    });
});

describe('story reward atomic receipt', () => {
    const flag = 'tutorial-reward-paid';
    it('a failed commit leaves no partial money/RP/latch and retry pays everything', async () => {
        const { save, story, profiles, stored } = setup({ money: 7, rankPoints: 90 });
        vi.spyOn(profiles, 'upsert').mockRejectedValueOnce(new Error('interrupted write'));
        await expect(save.claimStoryReward(flag, 100, 20)).rejects.toThrow('interrupted write');
        expect(stored()).toMatchObject({ money: 7, rankPoints: 90, storyFlags: {} });
        vi.spyOn(TestBed.inject(PendingGrantStore), 'enqueue').mockResolvedValue('queued');
        const crossed = tiersCrossed(90, 110);
        await expect(save.claimStoryReward(flag, 100, 20)).resolves.toEqual({ claimed: true, crossed });
        expect(stored()!.money).toBe(107 + crossed.reduce((sum, tier) => sum + tier.rewardMoney, 0));
        expect(stored()!.rankPoints).toBe(110);
        expect(stored()!.storyFlags[flag]).toBe(true);
        await story.markBeat('act1.tutorial');
        expect(await story.hasBeat('act1.tutorial')).toBe(true);
        expect(stored()!.storyFlags[flag]).toBe(true);
    });
    it('concurrent claims and another payout preserve money/RP exactly once', async () => {
        const { save, profiles, stored } = setup({ money: 7, rankPoints: 90 });
        vi.spyOn(TestBed.inject(PendingGrantStore), 'enqueue').mockResolvedValue('queued');
        const audit = vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
        const result = await Promise.all([save.claimStoryReward(flag, 100, 20), save.claimStoryReward(flag, 100, 20), save.earnMoney(9)]);
        expect(result.slice(0, 2).filter(value => typeof value === 'object' && value.claimed)).toHaveLength(1);
        const crossed = tiersCrossed(90, 110);
        expect(stored()!.money).toBe(116 + crossed.reduce((sum, tier) => sum + tier.rewardMoney, 0));
        expect(stored()!.rankPoints).toBe(110);
        expect(profiles.conflicts).toBe(0);
        expect(audit).toHaveBeenCalledTimes(crossed.length);
    });
    it('a real rank-prize storage failure leaves the rescue retryable until a durable enqueue exists', async () => {
        const { save, stored, collections } = setup({ rankPoints: 90 });
        vi.spyOn(collections.pmdPendingGrants, 'insert').mockRejectedValueOnce(new Error('disk unavailable'));
        await expect(save.claimStoryReward(flag, 100, 20)).rejects.toThrow('disk unavailable');
        const paidMoney = stored()!.money;
        await expect(save.claimStoryReward(flag, 100, 20)).resolves.toEqual({ claimed: false, crossed: [] });
        expect(stored()!.money).toBe(paidMoney);
        expect(stored()!.rankPoints).toBe(110);
        const grants = await TestBed.inject(PendingGrantStore).queued();
        const expected = tiersCrossed(90, 110).flatMap(tier => tier.rewardItems.map(item => `rank:${tier.tier}:${item.itemId}`));
        expect(grants.map(item => item.id)).toEqual(expected);
    });
    it('reloaded paid receipt repairs rank prizes after enqueue interruption without paying or auditing again', async () => {
        const { save, stored } = setup({ money: 7, rankPoints: 90 });
        vi.spyOn(TestBed.inject(PendingGrantStore), 'enqueue').mockRejectedValueOnce(new Error('interrupted enqueue'));
        await expect(save.claimStoryReward(flag, 100, 20)).rejects.toThrow('interrupted enqueue');
        const paid = structuredClone(stored()!);
        expect(paid.storyFlags[flag]).toBe(true);
        TestBed.resetTestingModule();
        // A later RP docking must not erase the original crossed-tier receipt.
        const resumed = setup({ ...paid, rankPoints: 0 });
        const enqueue = vi.spyOn(TestBed.inject(PendingGrantStore), 'enqueue').mockResolvedValue('queued');
        const audit = vi.spyOn(TestBed.inject(UnlockLedgerStore), 'record').mockResolvedValue(undefined);
        await expect(resumed.save.claimStoryReward(flag, 100, 20)).resolves.toEqual({ claimed: false, crossed: [] });
        expect(resumed.stored()!.money).toBe(paid.money);
        expect(resumed.stored()!.rankPoints).toBe(0);
        expect(audit).not.toHaveBeenCalled();
        for (const tier of tiersCrossed(90, 110)) for (const item of tier.rewardItems) {
            expect(enqueue).toHaveBeenCalledWith({ id: `rank:${tier.tier}:${item.itemId}`, ...item, source: 'rank' });
        }
    });
});

describe('pmdProfile — move rank points (doc 87 §5)', () => {
    it('two banks and a payout racing one profile all land, each move capped at rank 5', async () => {
        const { save, profiles, stored } = setup({ money: 10, moveRanks: { tackle: 245, ember: 3 } });

        // A floor advance's bank still in flight when the run's end banks
        // again, beside a payout: the merge happens inside the lock.
        await Promise.all([
            save.bankMoveRankPoints({ tackle: 4, surf: 1 }),
            save.bankMoveRankPoints({ tackle: 4, ember: 2 }),
            save.earnMoney(5),
        ]);

        expect(stored()!.moveRanks).toEqual({ tackle: 250, ember: 5, surf: 1 });
        expect(stored()!.money).toBe(15);
        expect(profiles.conflicts).toBe(0);
        expect(await save.moveRankPoints()).toEqual({ tackle: 250, ember: 5, surf: 1 });
    });

    it('banking nothing writes nothing, and a save with no record reads as no points', async () => {
        const { save, stored } = setup({});
        const before = stored()!.updatedAt;

        await save.bankMoveRankPoints({});

        expect(stored()!.updatedAt).toBe(before);
        expect(stored()!.moveRanks).toBeUndefined();
        expect(await save.moveRankPoints()).toEqual({});
    });
});
