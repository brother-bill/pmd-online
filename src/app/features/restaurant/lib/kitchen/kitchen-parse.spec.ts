import { KitchenBot } from './kitchen-bot';
import type { KitchenSetup, KitchenState } from './kitchen-machine';
import { initKitchen, stepKitchen } from './kitchen-machine';
import { STROKE_GAP_MAX } from './kitchen-work';
import {
    parseCkBye,
    parseCkFrame,
    parseCkHello,
    parseCkHist,
    parseCkHistReq,
    parseCkIntent,
    parseCkSnap,
    parseCkSnapReq,
    parseKitchenIntent,
    parseKitchenSetup,
    parseKitchenState,
    parseTickInput,
} from './kitchen-parse';

/**
 * The `ck*` parse gate (doc 45 §3.3, §8.1): every well-formed payload
 * survives a JSON round trip unchanged, and every malformed one is DROPPED —
 * never partially delivered, never thrown.
 */

const SETUP: KitchenSetup = {
    seed: 7,
    blueprintId: 'diner',
    menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
    chefs: [
        { peer: 'aaa', species: 'Pikachu' },
        { peer: 'bbb', species: 'Chikorita' },
    ],
};

const wire = <T>(value: T): unknown => JSON.parse(JSON.stringify(value));

/** A mid-service state with customers, orders and items in hand. */
function busyState(): KitchenState {
    let s = initKitchen(SETUP);
    const bot = new KitchenBot();
    for (let i = 0; i < 1500; i++) s = stepKitchen(s, bot.plan(s));
    return s;
}

describe('kitchen-parse — intents and frames', () => {
    it('accepts every intent kind and refuses anything else', () => {
        for (const intent of [
            { kind: 'mv', d: 0, x: 0, y: 0 },
            { kind: 'mv', d: 8, x: 6000, y: 3000 },
            { kind: 'mv', d: 3, x: 0, y: 0, f: 4 },
            { kind: 'mv', d: 3, x: 0, y: 0, r: 1 },
            { kind: 'mv', d: 2, x: 0, y: 0, f: 1, r: 1 },
            { kind: 'ia', c: 25 },
            { kind: 'wk', on: 1, c: 37 },
            { kind: 'wk', on: 0, c: 37 },
            { kind: 'wk', on: 2, c: 37 },
            { kind: 'st', c: 37, d: 1, g: 0 },
            { kind: 'st', c: 37, d: 5, g: STROKE_GAP_MAX },
        ]) {
            expect(parseKitchenIntent(wire(intent))).toEqual(intent);
        }
        for (const bad of [
            null, 7, 'mv', [], {},
            { kind: 'fly' },
            { kind: 'mv', d: 9, x: 0, y: 0 },
            { kind: 'mv', d: 1.5, x: 0, y: 0 },
            { kind: 'mv', d: 1, x: -1, y: 0 },
            { kind: 'mv', d: 1, x: 1e9, y: 0 },
            { kind: 'mv', d: 1, x: 0 },
            { kind: 'mv', d: 3, x: 0, y: 0, f: 0 },
            { kind: 'mv', d: 3, x: 0, y: 0, f: 9 },
            { kind: 'mv', d: 3, x: 0, y: 0, f: '4' },
            // A sprint is 1 or absent, and a stop is never one.
            { kind: 'mv', d: 3, x: 0, y: 0, r: 0 },
            { kind: 'mv', d: 3, x: 0, y: 0, r: true },
            { kind: 'mv', d: 0, x: 0, y: 0, r: 1 },
            { kind: 'ia', c: -1 },
            { kind: 'ia', c: 24 * 14 },
            { kind: 'ia', c: '25' },
            { kind: 'wk', on: 3, c: 1 },
            { kind: 'wk', on: true, c: 1 },
            // A stroke is up or down only, and its gap is bounded (§16.2).
            { kind: 'st', c: 1, d: 3, g: 5 },
            { kind: 'st', c: 1, d: 0, g: 5 },
            { kind: 'st', c: 1, d: 1, g: -1 },
            { kind: 'st', c: 1, d: 1, g: STROKE_GAP_MAX + 1 },
            { kind: 'st', c: 1, d: 1, g: 2.5 },
            { kind: 'st', c: 1, d: 1 },
            { kind: 'st', d: 1, g: 5 },
        ]) {
            expect(parseKitchenIntent(bad)).toBeNull();
        }
    });

    it('parses tick inputs, chef and host, and refuses a hybrid', () => {
        const chef = { c: 1, q: 12, i: { kind: 'ia', c: 25 } };
        const host = { h: { kind: 'park', c: 3 } };
        expect(parseTickInput(wire(chef))).toEqual(chef);
        expect(parseTickInput(wire(host))).toEqual(host);
        expect(parseTickInput({ h: { kind: 'hostChanged', to: 'peer-b' } })).toEqual({
            h: { kind: 'hostChanged', to: 'peer-b' },
        });
        expect(parseTickInput({ ...chef, h: host.h })).toBeNull();
        expect(parseTickInput({ c: 4, q: 1, i: { kind: 'ia', c: 1 } })).toBeNull();
        expect(parseTickInput({ c: 0, q: -1, i: { kind: 'ia', c: 1 } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'park', c: 9 } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'hostChanged', to: '' } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'explode' } })).toBeNull();
    });

    it("parses the Zosma café's guest inputs field by field (doc 75 §3.5)", () => {
        const guest = { h: { kind: 'guest', o: 'a1_B-', dish: 'oran_stew', sp: 'Mr. Mime' } };
        const gone = { h: { kind: 'guestGone', o: 'a1_B-' } };
        expect(parseTickInput(wire(guest))).toEqual(guest);
        expect(parseTickInput(wire(gone))).toEqual(gone);
        expect(parseTickInput({ h: { ...guest.h, o: '' } })).toBeNull();
        expect(parseTickInput({ h: { ...guest.h, o: 'x'.repeat(17) } })).toBeNull();
        expect(parseTickInput({ h: { ...guest.h, o: 'no spaces' } })).toBeNull();
        expect(parseTickInput({ h: { ...guest.h, dish: 'rare_candy' } })).toBeNull();
        expect(parseTickInput({ h: { ...guest.h, sp: '' } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'guest', o: 'a1', dish: 'oran_stew' } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'guestGone', o: 7 } })).toBeNull();
    });

    it("parses Dev tools' devSpawn and devClose, and refuses a malformed spawn (#4264 item 13)", () => {
        const one = { h: { kind: 'devSpawn', order: ['oran_stew'] } };
        const pair = { h: { kind: 'devSpawn', order: ['apple_slices', ''] } };
        const close = { h: { kind: 'devClose' } };
        expect(parseTickInput(wire(one))).toEqual(one);
        expect(parseTickInput(wire(pair))).toEqual(pair);
        expect(parseTickInput(wire(close))).toEqual(close);
        // Nobody, three, an unknown dish, a non-string, a missing order: refused.
        expect(parseTickInput({ h: { kind: 'devSpawn', order: [] } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'devSpawn', order: ['', '', ''] } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'devSpawn', order: ['rare_candy'] } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'devSpawn', order: [7] } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'devSpawn', order: 'oran_stew' } })).toBeNull();
        expect(parseTickInput({ h: { kind: 'devSpawn' } })).toBeNull();
    });

    it('parses ckIntent and refuses a bad run id, sender or seq', () => {
        const ok = { run: 'ck1a2b', from: 2, seq: 1, i: { kind: 'wk', on: 1, c: 37 } };
        expect(parseCkIntent(wire(ok))).toEqual(ok);
        expect(parseCkIntent({ ...ok, run: 'nope' })).toBeNull();
        expect(parseCkIntent({ ...ok, run: 'ck' + 'a'.repeat(20) })).toBeNull();
        expect(parseCkIntent({ ...ok, from: 4 })).toBeNull();
        expect(parseCkIntent({ ...ok, seq: 0 })).toBeNull();
        expect(parseCkIntent({ ...ok, i: { kind: 'ia' } })).toBeNull();
    });

    it('parses ckFrame with its optional watermarks and hash', () => {
        const bare = { run: 'ck7', s: 3, t: 40, in: [] };
        const full = {
            run: 'ck7',
            s: 4,
            t: 41,
            in: [{ c: 0, q: 5, i: { kind: 'mv', d: 3, x: 400, y: 900 } }, { h: { kind: 'resume', c: 1 } }],
            w: { 0: 5 },
            h: 4031222105,
        };
        expect(parseCkFrame(wire(bare))).toEqual(bare);
        expect(parseCkFrame(wire(full))).toEqual(full);
        expect(parseCkFrame({ ...bare, in: [{ c: 0 }] })).toBeNull();
        expect(parseCkFrame({ ...bare, in: Array.from({ length: 65 }, () => ({ h: { kind: 'park', c: 0 } })) })).toBeNull();
        expect(parseCkFrame({ ...bare, w: { 9: 1 } })).toBeNull();
        expect(parseCkFrame({ ...bare, w: { '0.5': 1 } })).toBeNull();
        expect(parseCkFrame({ ...bare, w: [] })).toBeNull();
        expect(parseCkFrame({ ...bare, h: -1 })).toBeNull();
        expect(parseCkFrame({ ...bare, h: 2 ** 32 })).toBeNull();
        expect(parseCkFrame({ ...bare, t: 1.5 })).toBeNull();
        expect(parseCkFrame({ ...bare, in: undefined })).toBeNull();
    });

    it('parses the small control payloads', () => {
        expect(parseCkHello({})).toEqual({});
        expect(parseCkHello({ run: 'ck7', s: 3, q: 9 })).toEqual({ run: 'ck7', s: 3, q: 9 });
        expect(parseCkHello({ run: 7 })).toBeNull();
        // The sprint capability: 1, or an older build (anything else reads as none).
        expect(parseCkHello({ run: 'ck7', sp: 1 })).toEqual({ run: 'ck7', sp: 1 });
        expect(parseCkHello({ run: 'ck7', sp: true })).toEqual({ run: 'ck7' });
        expect(parseCkHello(null)).toBeNull();
        expect(parseCkBye({})).toEqual({});
        expect(parseCkBye({ run: 'ck7' })).toEqual({ run: 'ck7' });
        expect(parseCkBye({ run: '' })).toBeNull();
        expect(parseCkSnapReq({ run: 'ck7' })).toEqual({ run: 'ck7' });
        expect(parseCkSnapReq({})).toBeNull();
        expect(parseCkHistReq({ run: 'ck7', from: 10 })).toEqual({ run: 'ck7', from: 10 });
        expect(parseCkHistReq({ run: 'ck7', from: -1 })).toBeNull();
    });

    it('parses a history page only when it is one service, in order', () => {
        const frames = [0, 1, 2].map(s => ({ run: 'ck7', s: 10 + s, t: 10 + s, in: [] }));
        expect(parseCkHist(wire({ run: 'ck7', frames }))).toEqual({ run: 'ck7', frames });
        expect(parseCkHist({ run: 'ck7', frames: [frames[0], frames[2]] })).toBeNull();
        expect(parseCkHist({ run: 'ck8', frames })).toBeNull();
        expect(
            parseCkHist({ run: 'ck7', frames: Array.from({ length: 401 }, (_, s) => ({ run: 'ck7', s, t: s, in: [] })) }),
        ).toBeNull();
    });
});

describe('kitchen-parse — the lobby start', () => {
    it('round-trips a full setup and refuses unknown content', () => {
        const full: KitchenSetup = {
            ...SETUP,
            assists: { patience: 3, speed: 2, burn: 1 },
            appliances: ['second_stove', 'kecleon_knife'],
            special: 'oran_stew',
            species: ['Fomantis', 'Wingull'],
            serviceSeconds: 60,
            countdownSeconds: 0,
        };
        expect(parseKitchenSetup(wire(full))).toEqual(full);
        expect(parseKitchenSetup(wire(SETUP))).toEqual(SETUP);
        for (const bad of [
            { ...SETUP, blueprintId: 'moon_base' },
            { ...SETUP, menu: [] },
            { ...SETUP, menu: ['apple_slices', 'apple_slices'] },
            { ...SETUP, menu: ['apple_slices', 'rare_candy'] },
            { ...SETUP, menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle', 'dream_juice', 'gummi_salad', 'lum_soup'] },
            { ...SETUP, chefs: [] },
            { ...SETUP, chefs: [...SETUP.chefs, ...SETUP.chefs] },
            { ...SETUP, chefs: [SETUP.chefs[0], SETUP.chefs[0]] },
            { ...SETUP, assists: { patience: 4, speed: 0, burn: 0 } },
            { ...SETUP, appliances: ['jetpack'] },
            { ...SETUP, special: 'rare_candy' },
            { ...SETUP, serviceSeconds: 5000 },
            { ...SETUP, seed: 1.5 },
        ]) {
            expect(parseKitchenSetup(wire(bad))).toBeNull();
        }
    });
});

describe('kitchen-parse — snapshots', () => {
    const state = busyState();

    it('round-trips a live mid-service state exactly', () => {
        expect(state.customers.length + state.orders.length).toBeGreaterThan(0);
        expect(parseKitchenState(wire(state))).toEqual(state);
        expect(parseCkSnap(wire({ run: 'ck7', frameSeq: 1500, state }))).toEqual({
            run: 'ck7',
            frameSeq: 1500,
            state,
        });
    });

    /** Apply `mutate` to a wire copy and expect the snapshot to be refused. */
    function refuses(mutate: (s: Record<string, any>) => void): void {
        const copy = wire(state) as Record<string, any>;
        mutate(copy);
        expect(parseKitchenState(copy)).toBeNull();
    }

    it('refuses a malformed shape anywhere in the state', () => {
        refuses(s => (s['tick'] = -1));
        refuses(s => (s['phase'] = 'brunch'));
        refuses(s => (s['blueprintId'] = 'moon_base'));
        refuses(s => (s['menu'] = ['apple_slices', 'rare_candy']));
        refuses(s => (s['appliances'] = ['jetpack']));
        refuses(s => (s['special'] = 'rare_candy'));
        refuses(s => (s['clock'] = { start: 10, lastOrders: 5, end: 20 }));
        refuses(s => (s['chefs'] = []));
        refuses(s => (s['chefs'][0].x = 1.5));
        refuses(s => (s['chefs'][0].move = 9));
        refuses(s => delete s['chefs'][0].parked);
        refuses(s => s['cells'].pop());
        refuses(s => (s['cells'][0].c = s['cells'][1].c));
        refuses(s => (s['cells'][0].worker = 7));
        refuses(s => (s['items'] = []));
        refuses(s => (s['items'][Object.keys(s['items'])[0]].kind = 'sword'));
        refuses(s => (s['customers'] = [{ id: 1, phase: 'dancing' }]));
        refuses(s => (s['schedule'][0].order = ['rare_candy']));
        refuses(s => (s['schedule'][0].size = 3));
        refuses(s => (s['score'].combo = 99));
        refuses(s => (s['score'].perDish = { rare_candy: 1 }));
        refuses(s => (s['seen'] = { 5: 1 }));
        refuses(s => (s['nextArrival'] = 10_000));
    });

    it("round-trips a sprinting chef, and refuses a sprint that is not 1 or a standing chef's", () => {
        let s = initKitchen({ ...SETUP, countdownSeconds: 1 });
        while (s.phase !== 'service') s = stepKitchen(s, []);
        s = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'mv', d: 3, x: 0, y: 0, r: 1 } }]);
        expect(s.chefs[0].run).toBe(1);
        expect(parseKitchenState(wire(s))).toEqual(s);
        const copy = wire(s) as Record<string, any>;
        copy['chefs'][0].run = 2;
        expect(parseKitchenState(copy)).toBeNull();
        const standing = wire(s) as Record<string, any>;
        standing['chefs'][0].move = 0;
        expect(parseKitchenState(standing)).toBeNull();
    });

    it('refuses dangling, duplicated or cyclic item references — the reducer trusts them', () => {
        const [first] = Object.keys(state.items).map(Number);
        refuses(s => (s['chefs'][0].held = 99_999));
        refuses(s => {
            s['chefs'][0].held = first;
            s['chefs'][1].held = first;
        });
        refuses(s => {
            // An item inside itself.
            s['items'][first].contents = [first];
        });
        refuses(s => (s['nextId'] = 1));
        refuses(s => (s['chefs'][0].work = 0));
        refuses(s => (s['orders'] = [{ ...(s['orders'][0] ?? {}), table: 0 }]));
    });

    it("round-trips a service with Zosma café guests, and refuses a forged guest record (doc 75 §3.5)", () => {
        let s = initKitchen({ ...SETUP, countdownSeconds: 1 });
        while (s.phase !== 'service') s = stepKitchen(s, []);
        s = stepKitchen(s, [{ h: { kind: 'guest', o: 'g1', dish: 'oran_stew', sp: 'Pikachu' } }]);
        for (let i = 0; i < 20; i++) s = stepKitchen(s, []);
        expect(s.guests).toEqual([expect.objectContaining({ o: 'g1', st: 'in' })]);
        expect(s.customers.some(g => g.guest === 'g1')).toBe(true);
        expect(parseKitchenState(wire(s))).toEqual(s);

        const copy = (mutate: (raw: Record<string, any>) => void) => {
            const raw = wire(s) as Record<string, any>;
            mutate(raw);
            return parseKitchenState(raw);
        };
        expect(copy(raw => (raw['guests'][0].st = 'dancing'))).toBeNull();
        expect(copy(raw => (raw['guests'][0].dish = 'wonder_parfait'))).toBeNull();
        expect(copy(raw => raw['guests'].push({ ...raw['guests'][0] }))).toBeNull();
        expect(copy(raw => (raw['customers'].find((g: { guest?: string }) => g.guest).guest = 'bad id'))).toBeNull();
        // Only a one-day service seats guests.
        expect(copy(raw => (raw['guests'] = 'x'))).toBeNull();
    });

    it('never throws, whatever it is handed', () => {
        for (const junk of [undefined, null, 0, '', [], {}, { items: null }, { cells: 'x' }]) {
            expect(() => parseKitchenState(junk)).not.toThrow();
            expect(parseKitchenState(junk)).toBeNull();
        }
    });
});
