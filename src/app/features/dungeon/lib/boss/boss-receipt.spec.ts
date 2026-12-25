import { ReceiptRequestItemSchema } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID, isPitBossFloor, pitSegmentDef } from '../../../../shared/config/pit-config';
import { STORY_DESCENTS } from '../../../story/config/story-descents.config';
import { bossReceiptAsk, isPitReceiptFloor, nextPitReceiptFloor } from './boss-receipt';

/** Which bosses and Pit prizes the Guild Register is asked about (doc 28 §3.1.16). */
const NUMBER = crypto.randomUUID();
const pit = { dungeonId: PIT_ID, entryKind: 'pit', numberKey: NUMBER } as const;
const prize = (floor: number) => ({ species: pitSegmentDef(floor).boss.species, shiny: true, floor, slot: 0 });

describe('the prize of a Pit trial', () => {
    it.each([100, 200, 300, 400, 1000, 2500, 100_000])('floor %i has a receipt, and the request takes it', floor => {
        expect(isPitBossFloor(floor)).toBe(true);
        expect(isPitReceiptFloor(floor)).toBe(true);
        const ask = bossReceiptAsk(pit, prize(floor));
        expect(ask).toEqual({ kind: 'pit', floor, gender: null });
        expect(ReceiptRequestItemSchema.safeParse({ ...ask, entryId: 'one', runKey: crypto.randomUUID() }).success).toBe(true);
    });

    it.each([50, 150, 350, 1050])('floor %i has none', floor => {
        expect(isPitBossFloor(floor)).toBe(true);
        expect(isPitReceiptFloor(floor)).toBe(false);
        expect(bossReceiptAsk(pit, prize(floor))).toBeNull();
    });

    it('names the next floor whose shiny can be registered, with no last one', () => {
        expect([50, 150, 350, 950, 2450].map(nextPitReceiptFloor)).toEqual([100, 200, 400, 1000, 2500]);
    });

    it('has none on a run with no number', () => {
        expect(bossReceiptAsk({ ...pit, numberKey: undefined }, prize(100))).toBeNull();
    });

    it('is the guardian the catalog names, on every 100th floor of the whole cycle and past it', () => {
        for (let floor = 100; floor <= 5200; floor += 100) {
            expect(bossReceiptAsk(pit, prize(floor)), `floor ${floor}`).not.toBeNull();
        }
    });
});

describe('a boss that joins', () => {
    const run = (dungeonId: string, numberKey: string | undefined = NUMBER) => ({ dungeonId, numberKey });
    const met = (id: string, shiny: boolean, slot = 0) => {
        const { boss, floors } = getDungeonById(id)!;
        return { species: boss.species, shiny, floor: floors + 1, slot };
    };

    it('has a receipt in every dungeon, in the coat it was fought in', () => {
        for (const { id, boss } of DUNGEON_REGISTRY) {
            const group = (boss.count ?? 1) > 1;
            expect(bossReceiptAsk(run(id), met(id, true)), id).toEqual({ kind: 'boss', slot: 0, shiny: true, gender: null });
            expect(bossReceiptAsk(run(id), met(id, false)), id).toEqual(group ? null : { kind: 'boss', slot: 0, shiny: false, gender: null });
        }
    });

    it('a shiny without a number has none, and a plain one does', () => {
        const unnumbered = { dungeonId: 'mt-thunder' };
        expect(bossReceiptAsk(unnumbered, met('mt-thunder', true))).toBeNull();
        expect(bossReceiptAsk(unnumbered, met('mt-thunder', false))).toMatchObject({ shiny: false });
    });

    it('a group\'s shiny goes by its place in the group', () => {
        const { count } = getDungeonById('tiny-woods')!.boss;
        expect(count).toBeGreaterThan(1);
        expect(bossReceiptAsk(run('tiny-woods'), met('tiny-woods', true, 1))).toMatchObject({ slot: 1 });
        expect(bossReceiptAsk(run('tiny-woods'), met('tiny-woods', true, count))).toBeNull();
    });

    it('a story descent\'s shiny stands on a floor the catalog does not list, and has none', () => {
        for (const { dungeonId, floors } of STORY_DESCENTS) {
            const boss = met(dungeonId, true);
            expect(floors + 1, dungeonId).not.toBe(boss.floor);
            expect(bossReceiptAsk(run(dungeonId), { ...boss, floor: floors + 1 }), dungeonId).toBeNull();
        }
    });

    it('a raid, a dojo bout and a story run ask for nothing, nor does a dungeon the catalog does not have', () => {
        for (const entryKind of ['raid', 'dojo', 'story'] as const) {
            expect(bossReceiptAsk({ ...run('mt-thunder'), entryKind }, met('mt-thunder', false))).toBeNull();
        }
        expect(bossReceiptAsk(run('nowhere'), met('mt-thunder', false))).toBeNull();
    });
});
