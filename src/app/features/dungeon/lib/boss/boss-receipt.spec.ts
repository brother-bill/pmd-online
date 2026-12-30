import { PIT_ORDER_DAILY, ReceiptRequestItemSchema } from '@singularity/pmd-contracts';
import { DUNGEON_REGISTRY, getDungeonById } from '../../../../shared/config/dungeon-registry';
import { PIT_ID, isPitBossFloor, pitFloorDef, pitSegmentDef } from '../../../../shared/config/pit-config';
import { STORY_DESCENTS } from '../../../story/config/story-descents.config';
import { bossReceiptAsk, isPitReceiptFloor, nextPitReceiptFloor, nextPitReceiptPrize, pitMiniReceiptAsk } from './boss-receipt';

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

    it.each([{}, { pitDay: '2026-12-29', pitRule: PIT_ORDER_DAILY }])('the next one is named as the run of order %j meets it, and has a receipt', order => {
        for (const below of [0, 50, 99, 100, 350, 5150]) {
            const next = nextPitReceiptPrize(below, order);
            expect(next).toEqual({ species: pitFloorDef(next.floor, order).boss.species, floor: nextPitReceiptFloor(below) });
            expect(bossReceiptAsk({ ...pit, ...order }, { ...next, shiny: true, slot: 0 }), `below ${below}`).not.toBeNull();
        }
    });

    it('has none on a run with no number', () => {
        expect(bossReceiptAsk({ ...pit, numberKey: undefined }, prize(100))).toBeNull();
    });

    it('is the guardian the catalog names, on every 100th floor of the whole cycle and past it', () => {
        for (let floor = 100; floor <= 5200; floor += 100) {
            expect(bossReceiptAsk(pit, prize(floor)), `floor ${floor}`).not.toBeNull();
        }
    });

    it.each(['2026-12-27', '2026-12-28', '2027-01-04'])('is the guardian met on a run of the order of %s, as the contract lays it', pitDay => {
        const order = { pitDay, pitRule: PIT_ORDER_DAILY };
        const met = (floor: number) => ({ ...prize(floor), species: pitFloorDef(floor, order).boss.species });
        const floors = Array.from({ length: 52 }, (_, i) => (i + 1) * 100);
        for (const floor of floors) {
            expect(bossReceiptAsk({ ...pit, ...order }, met(floor)), `floor ${floor}`).toEqual({ kind: 'pit', floor, gender: null });
        }
        // The day's order is not the main quest's, whose guardian is refused where they differ
        const moved = floors.filter(floor => met(floor).species !== prize(floor).species);
        expect(moved.length).toBeGreaterThan(0);
        for (const floor of moved) expect(bossReceiptAsk({ ...pit, ...order }, prize(floor)), `floor ${floor}`).toBeNull();
    });
});

describe('a mini boss of the Pit', () => {
    it.each([true, false])('is asked about by name and floor, shiny %s, and the request takes it', shiny => {
        const ask = pitMiniReceiptAsk(pit, { species: 'Dwebble', shiny, floor: 10 });
        expect(ask).toEqual({ kind: 'pit-mini', floor: 10, species: 'Dwebble', shiny, gender: null });
        expect(ReceiptRequestItemSchema.safeParse({ ...ask, entryId: 'one', runKey: crypto.randomUUID() }).success).toBe(true);
    });

    it('has none on a run with no number, nor anywhere but in the Pit', () => {
        const met = { species: 'Dwebble', shiny: true, floor: 10 };
        expect(pitMiniReceiptAsk({ ...pit, numberKey: undefined }, met)).toBeNull();
        expect(pitMiniReceiptAsk({ numberKey: NUMBER }, met)).toBeNull();
    });
});

describe('a boss that joins', () => {
    const run = (dungeonId: string, numberKey: string | undefined = NUMBER) => ({ dungeonId, numberKey });
    const met = (id: string, shiny: boolean, slot = 0) => {
        const { boss, floors } = getDungeonById(id)!;
        return { species: boss.species, shiny, floor: floors + 1, slot };
    };

    it('has a receipt in every dungeon, in the coat and on the floor it was fought', () => {
        for (const { id, boss } of DUNGEON_REGISTRY) {
            const group = (boss.count ?? 1) > 1;
            const { floor } = met(id, true);
            expect(bossReceiptAsk(run(id), met(id, true)), id).toEqual({ kind: 'boss', slot: 0, shiny: true, floor, gender: null });
            expect(bossReceiptAsk(run(id), met(id, false)), id).toEqual(group ? null : { kind: 'boss', slot: 0, shiny: false, floor, gender: null });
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

    it('a story descent\'s has one on the descent\'s last floor, in either coat, and the request takes it', () => {
        for (const { dungeonId, floors } of STORY_DESCENTS.filter(descent => !descent.crew)) {
            for (const shiny of [true, false]) {
                const boss = { ...met(dungeonId, shiny), floor: floors };
                const ask = bossReceiptAsk(run(dungeonId), boss);
                expect(ask, dungeonId).toEqual({ kind: 'boss', slot: 0, shiny, floor: floors, gender: null });
                expect(ReceiptRequestItemSchema.parse({ ...ask, entryId: 'one', runKey: NUMBER }), dungeonId).toMatchObject({ floor: floors });
                // `floors` counts the boss's own floor: the ones beside it hold no boss
                for (const floor of [floors - 1, floors + 1]) expect(bossReceiptAsk(run(dungeonId), { ...boss, floor }), `${dungeonId} ${floor}`).toBeNull();
            }
            expect(bossReceiptAsk({ dungeonId }, { ...met(dungeonId, true), floor: floors }), dungeonId).toBeNull();
        }
    });

    it('a descent fought against a crew has none, and the same dungeon at its full depth does', () => {
        const crews = STORY_DESCENTS.filter(descent => descent.crew);
        expect(crews).not.toEqual([]);
        for (const { dungeonId, floors } of crews) {
            for (const shiny of [true, false]) {
                expect(bossReceiptAsk(run(dungeonId), { ...met(dungeonId, shiny), floor: floors }), dungeonId).toBeNull();
                expect(bossReceiptAsk(run(dungeonId), met(dungeonId, shiny)), dungeonId).not.toBeNull();
            }
        }
    });

    it('a raid, a dojo bout and a story run ask for nothing, nor does a dungeon the catalog does not have', () => {
        for (const entryKind of ['raid', 'dojo', 'story'] as const) {
            expect(bossReceiptAsk({ ...run('mt-thunder'), entryKind }, met('mt-thunder', false))).toBeNull();
        }
        expect(bossReceiptAsk(run('nowhere'), met('mt-thunder', false))).toBeNull();
    });
});
