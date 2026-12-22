import { boardEgg, generateDailyBoard, type Mission } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../../shared/config/balance.config';
import { EXCLUSIVE_ITEMS_TABLE } from '../../../../shared/config/exclusive-items/exclusive-item-additions';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import { getItemDef } from '../../../../shared/config/item-registry';
import { boardTreasure } from '../../../../shared/lib/items/board-treasure';
import { boardDust } from './board-dust';
import { boardRecruit } from './board-recruit';

/** The 18 type Dusts, by the table's own 1★ type rows named "Dust". */
const DUSTS = EXCLUSIVE_ITEMS_TABLE.filter(row => row.group === 'type' && row.name.endsWith(' Dust')).map(row => exclusiveItemId(row.name));

/** The board's 16 clients (`CLIENT_SPECIES` in pmd-contracts), by whether a 1★ species item helps them. */
const WITHOUT_ITEMS = [
    'Wooper', 'Shroomish', 'Whismur', 'Budew', 'Buneary', 'Petilil', 'Sunkern', 'Sentret', 'Hoothoot', 'Poochyena', 'Spearow',
];
const WITH_ITEMS = ['Pichu', 'Smoochum', 'Skitty', 'Togepi', 'Azurill'];

/** A 5-star daily find-item notice from a client with no 1★ item. */
function notice(id: string, over: Partial<Mission> = {}): Mission {
    return {
        id,
        kind: 'daily',
        type: 'find-item',
        dungeonId: 'mt-thunder',
        targetFloor: 3,
        client: 'Wooper',
        target: 'oran_berry',
        difficulty: 5,
        reward: { money: 100, rp: 10 },
        ...over,
    };
}

const IDS = Array.from({ length: 20000 }, (_, i) => `daily-2026-${String(1 + (i % 12)).padStart(2, '0')}-${i}`);

/** Every notice of the daily boards of `year`. */
function yearOfBoards(year: number): Mission[] {
    const missions: Mission[] = [];
    for (const day = new Date(Date.UTC(year, 0, 1)); day.getUTCFullYear() === year; day.setUTCDate(day.getUTCDate() + 1)) {
        missions.push(...generateDailyBoard(day.toISOString().slice(0, 10)));
    }
    return missions;
}

/** Doc 88 §5's "???" reward row: a 1★ type Dust on some 5-star jobs. */
describe('boardDust', () => {
    it('pays at the tuned rate on the eligible notices that carry nothing else', () => {
        const eligible = IDS.map(id => notice(id)).filter(n => !boardEgg(n) && !boardTreasure(n));
        const paid = eligible.filter(n => boardDust(n) !== null);
        expect(paid.length / eligible.length).toBeCloseTo(BALANCE.exclusiveItems.boardDustChance, 1);
    });

    it('is any of the 18 type Dusts, evenly, and each is an item the game has', () => {
        expect(DUSTS).toHaveLength(18);
        const counts = new Map<string, number>();
        for (const id of IDS) {
            const dust = boardDust(notice(id));
            if (dust) counts.set(dust, (counts.get(dust) ?? 0) + 1);
        }
        expect([...counts.keys()].sort()).toEqual([...DUSTS].sort());
        const even = [...counts.values()].reduce((sum, n) => sum + n, 0) / DUSTS.length;
        for (const [dust, count] of counts) {
            expect(count, dust).toBeGreaterThan(even * 0.75);
            expect(count, dust).toBeLessThan(even * 1.25);
            expect(getItemDef(dust), dust).toBeDefined();
        }
    });

    it('never pays under 5 stars, on a story quest or on a player rescue', () => {
        for (const id of IDS.slice(0, 2000)) {
            for (const difficulty of [1, 2, 3, 4] as const) expect(boardDust(notice(id, { difficulty }))).toBeNull();
            expect(boardDust(notice(id, { kind: 'story' }))).toBeNull();
            expect(boardDust(notice(id, { kind: 'player-rescue', type: 'rescue', target: 'Pikachu' }))).toBeNull();
        }
    });

    it('pays only for a client whose species has no 1★ item of its own', () => {
        const pays = (client: string) => IDS.slice(0, 500).some(id => boardDust(notice(id, { client })) !== null);
        for (const client of WITHOUT_ITEMS) expect(pays(client), client).toBe(true);
        for (const client of WITH_ITEMS) expect(pays(client), client).toBe(false);
    });

    it('covers every client the board has', () => {
        const clients = new Set(yearOfBoards(2026).map(m => m.client));
        expect([...clients].sort()).toEqual([...WITHOUT_ITEMS, ...WITH_ITEMS].sort());
    });

    it('is never beside an Egg, a treasure or a rescued Pokémon who asks to join', () => {
        const rescues = IDS.map(id => notice(id, { type: 'rescue', target: 'Togepi' }));
        for (const carries of [boardEgg, boardTreasure, boardRecruit]) {
            const carrying = rescues.filter(n => carries(n));
            expect(carrying.length, carries.name).toBeGreaterThan(100);
            for (const n of carrying) expect(boardDust(n), `${carries.name} ${n.id}`).toBeNull();
        }
        // A rescue that carries none of them still can.
        expect(rescues.some(n => boardDust(n) !== null)).toBe(true);
    });

    it("is the notice's own: the same id gives the same answer, wherever the job is", () => {
        for (const id of IDS.slice(0, 500)) {
            const dust = boardDust(notice(id));
            expect(boardDust(notice(id))).toBe(dust);
            expect(boardDust(notice(id, { client: 'Spearow', dungeonId: 'tiny-woods', targetFloor: 1 }))).toBe(dust);
        }
    });

    it('rides on real boards, on their 5-star notices only', () => {
        const carrying = yearOfBoards(2026).filter(m => boardDust(m) !== null);
        expect(carrying.length).toBeGreaterThan(0);
        for (const m of carrying) expect(m.difficulty).toBeGreaterThanOrEqual(5);
    });
});
