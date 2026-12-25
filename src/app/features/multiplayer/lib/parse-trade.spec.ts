import { usePacks } from '../../../shared/config/pack-assets';
import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { FURNITURE_REFUNDS, FURNITURE_SWAPS } from '../../../shared/config/furniture-swaps.config';
import { LINK_BOX_ITEM_ID, POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID } from '../../../shared/config/item-registry';
import { parseTradeMessage } from './parse';
import { TRADE_LIMITS, type TradeMessage } from './trade-protocol';

const ID = 'abcdefghijklmnopqrstu_';
const RK = 'ABCDEFGHIJ-';
const MAX_ROWS = BALANCE.trade.maxRows;
const STACK = BALANCE.itemStackCap;

const messages: TradeMessage[] = [
    { k: 'ask', id: ID, v: 1 },
    { k: 'ans', id: ID, r: 'accept' },
    { k: 'ans', id: ID, r: 'decline' },
    { k: 'ans', id: ID, r: 'busy' },
    { k: 'offer', id: ID, rev: 1, rows: [['oran_berry', 3], ['wood', 12]] },
    { k: 'offer', id: ID, rev: 0, rows: [] },
    { k: 'ready', id: ID, h: 123456, rk: RK },
    { k: 'unready', id: ID },
    { k: 'cancel', id: ID },
    { k: 'give', id: ID, h: 0 },
    { k: 'take', id: ID, h: 4294967295, rk: RK },
    { k: 'void', id: ID, rk: RK },
    { k: 'fin', id: ID },
];

/** Nine distinct tradeable stackables: one more than a side may hold. */
const NINE = [
    'oran_berry', 'sitrus_berry', 'lum_berry', 'pecha_berry', 'cheri_berry',
    'chesto_berry', 'rawst_berry', 'aspear_berry', 'leppa_berry',
];

const offer = (rows: unknown, rev: unknown = 1): unknown => ({ k: 'offer', id: ID, rev, rows });

describe('parseTradeMessage', () => {
    it.each(messages)('round-trips $k and strips fields the wire does not define', message => {
        expect(parseTradeMessage({ ...message, from: 'forged', playerId: 'x', qty: 1e9 })).toEqual(message);
    });

    it('covers every kind the protocol declares', () => {
        expect(new Set(messages.map(m => m.k))).toEqual(new Set(
            ['ask', 'ans', 'offer', 'ready', 'unready', 'cancel', 'give', 'take', 'void', 'fin'],
        ));
    });

    it('refuses malformed roots and unknown kinds', () => {
        for (const raw of [null, undefined, [], '', 1, true, {}, { k: 'give' }, { k: 'pay', id: ID }]) {
            expect(parseTradeMessage(raw)).toBeNull();
        }
        for (const message of messages) {
            for (const k of [undefined, null, '', 'ASK', 'gift', 1]) {
                expect(parseTradeMessage({ ...message, k })).toBeNull();
            }
        }
    });

    it('carries the sender’s room for goods, and drops a bad one without refusing the message', () => {
        const carriers = messages.filter(m => m.k === 'ask' || m.k === 'ans' || m.k === 'offer');
        for (const message of carriers) {
            for (const room of [0, 7, BALANCE.partyGoods.itemsPerDay]) {
                expect(parseTradeMessage({ ...message, room })).toEqual({ ...message, room });
            }
            for (const room of [-1, 1.5, BALANCE.partyGoods.itemsPerDay + 1, NaN, '7', null]) {
                expect(parseTradeMessage({ ...message, room })).toEqual(message);
            }
        }
    });

    it('requires every field', () => {
        for (const message of messages) {
            for (const field of Object.keys(message)) {
                const raw = { ...message } as Record<string, unknown>;
                delete raw[field];
                expect(parseTradeMessage(raw), `${message.k}.${field}`).toBeNull();
            }
        }
    });

    it('takes only a fixed-length base64url trade id', () => {
        for (const id of [
            '', 'a'.repeat(TRADE_LIMITS.idChars - 1), 'a'.repeat(TRADE_LIMITS.idChars + 1),
            `${'a'.repeat(21)}+`, `${'a'.repeat(21)}/`, `${'a'.repeat(20)}==`, `${'a'.repeat(21)} `,
            `${'a'.repeat(21)}é`, 22, null, ['a'.repeat(22)],
        ]) {
            for (const message of messages) {
                expect(parseTradeMessage({ ...message, id }), `${message.k} ${String(id)}`).toBeNull();
            }
        }
    });

    it('takes only a fixed-length base64url reply key', () => {
        for (const rk of ['', 'a'.repeat(10), 'a'.repeat(12), `${'a'.repeat(10)}=`, `${'a'.repeat(10)}+`, 11, null]) {
            for (const message of messages.filter(m => 'rk' in m)) {
                expect(parseTradeMessage({ ...message, rk }), `${message.k} ${String(rk)}`).toBeNull();
            }
        }
    });

    it('takes only version 1 of ask, and only the three answers', () => {
        for (const v of [0, 2, '1', null, true]) {
            expect(parseTradeMessage({ k: 'ask', id: ID, v })).toBeNull();
        }
        for (const r of ['yes', 'ACCEPT', '', 1, null]) {
            expect(parseTradeMessage({ k: 'ans', id: ID, r })).toBeNull();
        }
    });

    it('takes rev and h only as non-negative safe integers', () => {
        for (const bad of [-1, 1.5, NaN, Infinity, -Infinity, Number.MAX_SAFE_INTEGER + 1, '1', null]) {
            expect(parseTradeMessage(offer([], bad)), `rev ${String(bad)}`).toBeNull();
            for (const message of messages.filter(m => 'h' in m)) {
                expect(parseTradeMessage({ ...message, h: bad }), `${message.k}.h ${String(bad)}`).toBeNull();
            }
        }
        expect(parseTradeMessage(offer([], Number.MAX_SAFE_INTEGER))).not.toBeNull();
        expect(parseTradeMessage({ k: 'give', id: ID, h: Number.MAX_SAFE_INTEGER })).not.toBeNull();
    });

    describe('offer rows', () => {
        it(`holds at most maxRows (${MAX_ROWS}) rows`, () => {
            const rows = NINE.map(itemId => [itemId, 1]);
            expect(parseTradeMessage(offer(rows.slice(0, MAX_ROWS)))).not.toBeNull();
            expect(parseTradeMessage(offer(rows.slice(0, MAX_ROWS + 1)))).toBeNull();
        });

        it('refuses every old piece of furniture the art packs\' replaced, from a build that still offers it', () => {
            for (const [itemId] of [...FURNITURE_SWAPS, ...FURNITURE_REFUNDS]) {
                expect(parseTradeMessage(offer([['oran_berry', 1], [itemId, 1]])), itemId).toBeNull();
            }
            expect(parseTradeMessage(offer([['crafting_table', 1]]))).not.toBeNull();
        });

        it('refuses a repeated item id', () => {
            expect(parseTradeMessage(offer([['oran_berry', 1], ['oran_berry', 2]]))).toBeNull();
        });

        it('bounds qty from 1 to stackCapFor(item) × maxRows', () => {
            expect(parseTradeMessage(offer([['oran_berry', STACK * MAX_ROWS]]))).not.toBeNull();
            expect(parseTradeMessage(offer([['oran_berry', STACK * MAX_ROWS + 1]]))).toBeNull();
            // A held item does not stack: one per slot, so maxRows of them.
            expect(parseTradeMessage(offer([['power_band', MAX_ROWS]]))).not.toBeNull();
            expect(parseTradeMessage(offer([['power_band', MAX_ROWS + 1]]))).toBeNull();
            for (const qty of [0, -1, 1.5, NaN, Infinity, '3', null, undefined]) {
                expect(parseTradeMessage(offer([['oran_berry', qty]])), String(qty)).toBeNull();
            }
        });

        it('refuses a row that is not exactly [itemId, qty]', () => {
            for (const row of [
                ['oran_berry'], ['oran_berry', 1, 'x'], { 0: 'oran_berry', 1: 1 }, 'oran_berry', null,
                [1, 'oran_berry'],
            ]) {
                expect(parseTradeMessage(offer([row])), JSON.stringify(row)).toBeNull();
            }
            for (const rows of [null, {}, 'rows', 3]) {
                expect(parseTradeMessage(offer(rows))).toBeNull();
            }
        });

        it('refuses the WHOLE message for one unknown or untradeable item', () => {
            for (const bad of [
                'not_an_item', 'constructor', '__proto__', '',
                POKE_MONEY_ITEM_ID, SEALED_KEY_ITEM_ID, LINK_BOX_ITEM_ID, 'hammer', 'watering_can',
            ]) {
                expect(parseTradeMessage(offer([['oran_berry', 1], [bad, 1]])), bad).toBeNull();
            }
        });
    });

    it('survives a mutated-field fuzz: never throws, and anything it accepts is a fixed point', () => {
        const rng = mulberry32(0x7ade);
        const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rng() * xs.length)];
        const junk: unknown[] = [
            undefined, null, true, 0, -1, 1, 1.5, NaN, Infinity, 2 ** 53, '', 'x', ID, RK, 'oran_berry',
            [], {}, [['oran_berry', 1]], [['key', 1]], [['oran_berry', 0]], ['oran_berry', 1],
            NINE.map(i => [i, 1]), { k: 'give' }, 'a'.repeat(5000),
        ];
        const fields = ['k', 'id', 'v', 'r', 'rev', 'rows', 'h', 'rk', 'extra'];
        for (let i = 0; i < 5000; i++) {
            const raw: Record<string, unknown> = { ...pick(messages) };
            for (let n = 1 + Math.floor(rng() * 3); n > 0; n--) {
                const field = pick(fields);
                if (rng() < 0.2) delete raw[field];
                else raw[field] = pick(junk);
            }
            if (Array.isArray(raw['rows']) && rng() < 0.5) {
                const rows = [...(raw['rows'] as unknown[])];
                rows[Math.floor(rng() * (rows.length + 1))] = [pick(['oran_berry', 'wood', 'key', 'nope']), pick(junk)];
                raw['rows'] = rows;
            }
            const parsed = parseTradeMessage(raw);
            if (parsed !== null) {
                expect(parseTradeMessage(parsed)).toEqual(parsed);
                expect(JSON.parse(JSON.stringify(parsed))).toEqual(parsed);
            }
        }
    });

    it('takes a piece of the packs’ home as a row only where the packs are on, and says who trades furniture', () => {
        const offer = (row: string, qty = 1) => parseTradeMessage({ k: 'offer', id: ID, rev: 1, rows: [[row, qty]] });
        expect(offer('pack:1/R1_Chair_1')).toBeNull();
        usePacks();
        try {
            expect(offer('pack:1/R1_Chair_1')).toEqual({ k: 'offer', id: ID, rev: 1, rows: [['pack:1/R1_Chair_1', 1]] });
            expect(offer('pack:Wall/155', 99)).not.toBeNull();
            for (const [row, qty] of [['pack:Wall/155', 100], ['pack:Wall/155', 0], ['pack:Window/1', 1], ['pack:1/../x', 1], ['pack:constructor', 1]] as const) expect(offer(row, qty), row).toBeNull();
        } finally {
            usePacks(false);
        }
        const ask = { k: 'ask', id: ID, v: 1 };
        expect(parseTradeMessage({ ...ask, pf: 1 })).toEqual({ ...ask, pf: 1 });
        for (const pf of [0, true, '1', 2]) expect(parseTradeMessage({ ...ask, pf })).toEqual(ask);
    });
});
