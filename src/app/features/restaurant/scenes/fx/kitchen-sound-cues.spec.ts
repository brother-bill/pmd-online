import {
    KITCHEN_SFX,
    isKitchenSfxKey,
    kitchenSfxKey,
    kitchenSfxPath,
    queueKitchenSfx,
    type KitchenSfx,
    type KitchenSfxRow,
    type KitchenSfxRows,
} from '../../config/kitchen-sfx.config';
import { BATTLE_SFX_KEYS } from '../../../../shared/config/battle-sfx-keys';
import { BALANCE } from '../../../../shared/config/balance.config';
import { UI_SFX_VOLUME } from '../../../../shared/config/ui-sfx.config';
import { gridOf, initKitchen, stepKitchen } from '../../lib/kitchen/kitchen-machine';
import type { KitchenItem, KitchenState } from '../../lib/kitchen/kitchen-machine';
import type { StationKind } from '../../lib/kitchen/kitchen-grid';
import type { TickInput } from '../../lib/kitchen/kitchen-protocol';
import { kitchenSoundCues } from './kitchen-sound-cues';

/**
 * The kitchen's ten sounds (doc 45 §5.4, #873, #6477): the table, which
 * key each one plays under today, and
 * which of them the room makes between two states — off the real Diner, a
 * real press where one is cheap, a hand-edited next state where the machine
 * would take a service to get there.
 */

const R = BALANCE.restaurant;
const W = 24;
const U = R.cellUnits;
const at = (x: number, y: number) => y * W + x;

function quiet(): KitchenState {
    const s = initKitchen({
        seed: 20260923,
        blueprintId: 'diner',
        menu: ['apple_slices', 'oran_stew', 'sitrus_sizzle'],
        chefs: [
            { peer: 'aaa', species: 'Pikachu' },
            { peer: 'bbb', species: 'Eevee' },
        ],
        countdownSeconds: 0,
    });
    s.schedule = [];
    return s;
}

const grid = (s: KitchenState) => gridOf(s);
const stationOf = (s: KitchenState, kind: StationKind) => grid(s).stations.findIndex(st => st.kind === kind);
const addItem = (s: KitchenState, item: Omit<KitchenItem, 'id'>): number => {
    const id = s.nextId++;
    s.items[id] = { id, ...item } as KitchenItem;
    return id;
};
const cues = (prev: KitchenState, next: KitchenState, self = 0) => kitchenSoundCues(grid(next), prev, next, self);

const IDS = Object.keys(KITCHEN_SFX) as KitchenSfx[];
const REPLACED: readonly KitchenSfx[] = ['chop', 'sizzle', 'boilBubble', 'pour', 'plateClink', 'wash', 'orderBell'];
/** The table with the chop's own sound on the CDN. */
const CHOP_SHIPPED: KitchenSfxRows = {
    ...KITCHEN_SFX,
    chop: { key: 'EVT_Kitchen_Chop', shipped: true, volume: KITCHEN_SFX.chop.volume },
};

function queuedKeys(rows?: KitchenSfxRows, cached: (key: string) => boolean = () => false): [string, string][] {
    const queued: [string, string][] = [];
    queueKitchenSfx({ audio: (key, url) => queued.push([key, url]) }, path => `cdn/${path}`, cached, rows);
    return queued;
}

describe('KITCHEN_SFX (ticket #6477)', () => {
    it('plays ten distinct sounds the CDN carries, at the UI mix levels', () => {
        const keys = IDS.map(id => kitchenSfxKey(id));
        expect(keys).toHaveLength(10);
        expect(new Set(keys).size).toBe(10);
        const levels: number[] = Object.values(UI_SFX_VOLUME);
        for (const id of IDS) {
            const key = kitchenSfxKey(id);
            expect(kitchenSfxPath(key)).toBe(`sound/battle/${key}.mp3`);
            expect(BATTLE_SFX_KEYS, id).toContain(key);
            expect(levels).toContain(KITCHEN_SFX[id].volume);
            expect(isKitchenSfxKey(key)).toBe(true);
        }
        expect(isKitchenSfxKey('menuSelect')).toBe(false);
    });

    it('replaces seven sounds and keeps the happy, the cross and the doneness ones (owner, 2026-12-22)', () => {
        expect(IDS.filter(id => !REPLACED.includes(id))).toEqual(['customerHappy', 'customerCross', 'doneness']);
        for (const id of REPLACED) expect(KITCHEN_SFX[id].key, id).toMatch(/^EVT_Kitchen_[A-Z][A-Za-z_]+$/);
        expect(kitchenSfxKey('customerHappy')).toBe('_UNK_DUN_Twinkle');
        expect(kitchenSfxKey('customerCross')).toBe('EVT_Emote_Complain_2');
        expect(kitchenSfxKey('doneness')).toBe('DUN_Metronome');
    });

    it('queues an unshipped row under its stand-in alone: its own key is never asked for', () => {
        const queued = queuedKeys();
        expect(queued).toHaveLength(IDS.length);
        for (const id of IDS) {
            const row: KitchenSfxRow = KITCHEN_SFX[id];
            if (row.shipped) continue;
            expect(queued, id).toContainEqual([row.standIn, `cdn/sound/battle/${row.standIn}.mp3`]);
            expect(queued.map(([key]) => key), id).not.toContain(row.key);
            expect(isKitchenSfxKey(row.key), id).toBe(false);
        }
    });

    it('queues and answers for a shipped row under its own key, its stand-in dropped', () => {
        const queued = queuedKeys(CHOP_SHIPPED);
        expect(kitchenSfxKey('chop', CHOP_SHIPPED)).toBe('EVT_Kitchen_Chop');
        expect(queued).toHaveLength(IDS.length);
        expect(queued).toContainEqual(['EVT_Kitchen_Chop', 'cdn/sound/battle/EVT_Kitchen_Chop.mp3']);
        expect(queued.map(([key]) => key)).not.toContain('DUN_Cut');
        expect(isKitchenSfxKey('EVT_Kitchen_Chop', CHOP_SHIPPED)).toBe(true);
        expect(isKitchenSfxKey('DUN_Cut', CHOP_SHIPPED)).toBe(false);
    });

    it('queues only what the audio cache does not already hold', () => {
        const held = kitchenSfxKey('chop');
        const queued = queuedKeys(undefined, key => key === held);
        expect(queued).toHaveLength(IDS.length - 1);
        expect(queued.map(([key]) => key)).not.toContain(held);
    });
});

describe('kitchenSoundCues', () => {
    it('says nothing when nothing changed', () => {
        const s = quiet();
        expect(cues(s, s)).toEqual([]);
    });

    it('boils a pot the moment its first ingredient goes in on the stove (a real press)', () => {
        const s = quiet();
        s.chefs[0].x = 7 * U + U / 2;
        s.chefs[0].y = 2 * U + U / 2;
        s.chefs[0].held = addItem(s, { kind: 'ing', itemId: 'oran_berry', via: [], progress: 0 });
        const press: TickInput = { c: 0, q: 1, i: { kind: 'ia', c: at(7, 1) } };
        const next = stepKitchen(s, [press]);
        expect(cues(s, next)).toEqual(['boilBubble']);
        // …and not again while it keeps cooking.
        expect(cues(next, stepKitchen(next, []))).toEqual([]);
    });

    it('sizzles a pan that starts frying', () => {
        const s = quiet();
        const pan = grid(s).stationAt[at(8, 1)];
        const next = structuredClone(s);
        const panItem = next.items[next.cells[pan].holds[0]];
        panItem.contents = [addItem(next, { kind: 'ing', itemId: 'sitrus_berry', via: [], progress: 0 })];
        expect(cues(s, next)).toEqual(['sizzle']);
    });

    it('sizzles a steak set straight on a bare stove (#4264 item 3, a real press)', () => {
        const s = initKitchen({ seed: 20260923, blueprintId: 'diner', menu: ['steak'], chefs: [{ peer: 'aaa', species: 'Pikachu' }], countdownSeconds: 0 });
        s.schedule = [];
        s.chefs[0].x = 8 * U + U / 2;
        s.chefs[0].y = 2 * U + U / 2;
        s.chefs[0].held = addItem(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 });
        const next = stepKitchen(s, [{ c: 0, q: 1, i: { kind: 'ia', c: at(8, 1) } }]);
        expect(cues(s, next)).toEqual(['sizzle']);
        expect(cues(next, stepKitchen(next, []))).toEqual([]);
    });

    it('ticks as a steak crosses into each doneness band — and not while it sits inside one', () => {
        const s = quiet();
        const pan = grid(s).stationAt[at(8, 1)];
        const panItem = s.items[s.cells[pan].holds[0]];
        panItem.contents = [addItem(s, { kind: 'ing', itemId: 'steak', via: [], progress: 0 })];
        const [rare, medium, well] = R.doneness['steak'].bandSeconds.map(sec => sec * R.tickHz);
        const cooked = (progress: number) => {
            const next = structuredClone(s);
            next.items[panItem.id].progress = progress;
            return next;
        };
        expect(cues(cooked(rare - 1), cooked(rare))).toEqual(['doneness']);
        expect(cues(cooked(rare), cooked(rare + 1))).toEqual([]);
        expect(cues(cooked(medium - 1), cooked(medium))).toEqual(['doneness']);
        expect(cues(cooked(well - 1), cooked(well))).toEqual(['doneness']);
        expect(cues(cooked(well), cooked(medium + 1 + (well - medium) / 2))).toEqual([]);
    });

    it('hears another chef’s knife and a held knife, but not this client’s own strokes (those sound on the press)', () => {
        const s = quiet();
        const board = stationOf(s, 'board');
        const ing = addItem(s, { kind: 'ing', itemId: 'apple_red', via: [], progress: 0 });
        s.cells[board].holds = [ing];
        s.cells[board].worker = 1;
        const next = structuredClone(s);
        next.items[ing].progress = 4;
        expect(cues(s, next)).toEqual(['chop']);

        // Chef 0 holding Work (no knife state): heard from the state.
        s.cells[board].worker = 0;
        next.cells[board].worker = 0;
        expect(cues(s, next)).toEqual(['chop']);

        // Chef 0 chopping by strokes: already heard at the stroke edge.
        next.chefs[0].stroke = { grip: 1, d: 1, g: -1, at: 0, q: [] };
        expect(cues(s, next)).toEqual([]);
    });

    it('washes, clinks and pours', () => {
        const s = quiet();
        const sink = stationOf(s, 'sink');
        const rack = stationOf(s, 'rack');
        s.cells[sink].count = 2;

        const washing = structuredClone(s);
        washing.cells[sink].worker = 0;
        expect(cues(s, washing)).toEqual(['wash']);

        const washed = structuredClone(washing);
        washed.cells[sink].count = 1;
        washed.cells[rack].count += 1;
        expect(cues(washing, washed).sort()).toEqual(['plateClink', 'wash']);

        const poured = structuredClone(s);
        addItem(poured, { kind: 'mix', vessel: 'pot', contents: [], progress: 0 });
        expect(cues(s, poured)).toEqual(['pour']);
    });

    it('rings for an order taken, and hears the customers', () => {
        const s = quiet();
        const table = grid(s).tables[0];
        const order = { id: 900, group: 1, table, dish: 'oran_stew', placed: 0, served: false, pay: 0, tip: 0 };
        const ordered = structuredClone(s);
        ordered.orders = [order];
        expect(cues(s, ordered)).toEqual(['orderBell']);

        const served = structuredClone(ordered);
        served.orders = [{ ...order, served: true, pay: 10 }];
        expect(cues(ordered, served)).toEqual(['customerHappy']);

        const group = {
            id: 1,
            phase: 'ordered' as const,
            members: [],
            table,
            patience: 100,
            patienceMax: 100,
            timer: 0,
            angry: false,
        };
        const waiting = structuredClone(s);
        waiting.customers = [group];
        const cross = structuredClone(waiting);
        cross.customers = [{ ...group, patience: 1 }];
        expect(cues(waiting, cross)).toEqual(['customerCross']);
        const stormed = structuredClone(cross);
        stormed.customers = [{ ...group, phase: 'leaving', table: -1, patience: 0, angry: true }];
        expect(cues(cross, stormed)).toEqual(['customerCross']);
    });

    it('does not diff stations across a new grid', () => {
        const s = quiet();
        const next = structuredClone(s);
        next.cells = next.cells.slice(1);
        expect(() => cues(s, next)).not.toThrow();
    });
});
