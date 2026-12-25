import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DatabaseService } from '../../../core/services/database/database.service';
import { fakeDatabaseService } from '../../../core/services/database/database.testing';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SyncService } from '../../../core/services/sync/sync.service';
import { usePacks } from '../../../shared/config/pack-assets';
import { TradeLedgerService } from '../../multiplayer/services/trade-ledger.service';
import type { TradeRow } from '../../multiplayer/lib/trade-protocol';
import { HOME_LOOKS_LOADER, NATURE_CATALOG_LOADER, PACK_ROOM_CATALOG_LOADER } from '../ui/rooms/room-view/room-view.component';
import { PACK_HOME_MOST, emptyPackHome, readPackHome } from '../view-3d/rooms/pack-home';
import type { CatalogPiece } from '../view-3d/rooms/pack-room-decor';
import { BIG_HOME } from '../view-3d/rooms/pack-room';
import { HomeService } from './home.service';
import { PackHomeService } from './pack-home.service';
import { TradeFurnitureLoader, provideTradeFurniture } from './trade-furniture.lazy';

/**
 * A trade of furniture over the real ledger, save and home: a page dies at
 * every write there is, starts again, and nothing is lost or there twice.
 */
const ID = 'AAAAAAAAAAAAAAAAAAAAAA';
const CHAIR = 'pack:1/R1_Chair_1';
const WALL = 'pack:Wall/500';
const ORAN = 'oran_berry';
const listed = (file: number, name: string): CatalogPiece => ({ name, file, label: name, kind: 'x', size: [1, 1, 1], picture: name, repeat: false });
const CATALOG = [listed(1, 'R1_Chair_1'), listed(1, 'R1_Lamp_1')];

type Fake = ReturnType<typeof fakeDatabaseService>;

function player(owned: Record<string, number>, bag: Record<string, number> = {}, home: Record<string, unknown> = {}) {
    const fake = fakeDatabaseService({
        profile: [{ id: 'main', rankPoints: 0, money: 0, storyFlags: {}, updatedAt: '' }],
        bag: Object.entries(bag).map(([itemId, qty]) => ({ itemId, qty })),
        home: [{ id: 'main', tier: 1, placed: [{ ...emptyPackHome(), owned, ...home }], rooms: [], updatedAt: '' }],
    } as never);
    return { fake, page: () => page(fake) };
}

function page(fake: Fake, catalog: readonly CatalogPiece[] = CATALOG) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            provideTradeFurniture(),
            { provide: DatabaseService, useValue: fake.service },
            { provide: TranslationService, useValue: { instant: (key: string) => key } },
            { provide: DialogService, useValue: { open: () => { throw new Error('no dialog here'); } } },
            { provide: SyncService, useValue: { markDirty: () => undefined } },
            { provide: HomeService, useValue: { markDirty: () => undefined } },
            { provide: PACK_ROOM_CATALOG_LOADER, useValue: async () => catalog },
            { provide: NATURE_CATALOG_LOADER, useValue: async () => [listed(9999, 'bush')] },
            { provide: HOME_LOOKS_LOADER, useValue: async () => ({ walls: [{ file: 500, kind: 'paint' }], floors: [{ file: 501, kind: 'wood' }], windows: [] }) },
        ],
    });
    return {
        ledger: TestBed.inject(TradeLedgerService),
        homes: TestBed.inject(PackHomeService),
        furniture: TestBed.inject(TradeFurnitureLoader),
        save: TestBed.inject(SaveService),
    };
}

const holds = (fake: Fake): Record<string, number> => {
    const [home] = fake.collections.pmdHome.rows as unknown as { placed: Record<string, unknown>[] }[];
    const bag = fake.collections.pmdBag.rows as unknown as { itemId: string; qty: number }[];
    return Object.fromEntries([
        ...Object.entries(readPackHome(home.placed).owned).map(([ware, count]) => [`pack:${ware}`, count] as const),
        ...bag.filter(({ qty }) => qty > 0).map(({ itemId, qty }) => [itemId, qty] as const),
    ]);
};
const phase = (fake: Fake): string => (fake.collections.pmdTrades.rows as unknown as { phase: string }[])[0]?.phase;

const giver = (out: TradeRow[], inn: TradeRow[] = []) => ({ id: ID, role: 'requester' as const, phase: 'escrowing' as const, h: 1, out, in: inn, peerKey: 'BBBBBBBBBBB', peerName: 'Ann', peerSpecies: 'pikachu', createdAt: Date.now(), settledAt: null });
const taker = (out: TradeRow[], inn: TradeRow[] = []) => ({ id: ID, role: 'partner' as const, phase: 'committing' as const, h: 1, out, in: inn, peerName: 'Bob', peerSpecies: 'eevee', createdAt: Date.now(), settledAt: null });

/** Every write of these collections counts; the `at`th and all after it fail, as on a page that is gone. `late`: that one itself still lands. */
function dieAt(fake: Fake, at: number, late: boolean): { readonly count: () => number; readonly live: () => void } {
    let writes = 0;
    let dead = true;
    const undo: (() => void)[] = [];
    const guard = (target: object, name: string): void => {
        const holder = target as Record<string, (...args: unknown[]) => Promise<unknown>>;
        const was = holder[name];
        if (typeof was !== 'function') return;
        holder[name] = async function (...args: unknown[]) {
            if (dead && ++writes >= at) {
                if (late && writes === at) await was.apply(this, args);
                throw new Error('the page is gone');
            }
            return was.apply(this, args);
        };
        undo.push(() => { holder[name] = was; });
    };
    guard(fake.collections.pmdHome, 'upsert');
    guard(fake.collections.pmdTrades, 'insert');
    guard(fake.collections.pmdBag, 'upsert');
    return { count: () => writes, live: () => { dead = false; undo.forEach(each => each()); } };
}

describe('furniture in a trade', () => {
    beforeEach(() => usePacks());
    afterEach(() => usePacks(false));

    it('goes from one home to the other, with items, walls and all', async () => {
        const [ann, bob] = [player({ '1/R1_Chair_1': 2, 'Wall/500': 1 }), player({}, { [ORAN]: 3 })];
        const out: TradeRow[] = [[CHAIR, 1], [WALL, 1]];
        const inn: TradeRow[] = [[ORAN, 2]];
        expect(await ann.page().ledger.escrow(giver(out, inn))).toBe('escrowed');
        expect(holds(ann.fake)).toEqual({ [CHAIR]: 1 });
        expect(await bob.page().ledger.commit(taker(inn, out))).toBe('committed');
        expect(holds(bob.fake)).toEqual({ [CHAIR]: 1, [WALL]: 1, [ORAN]: 1 });
        expect(await ann.page().ledger.settle(ID)).toBe(true);
        expect(holds(ann.fake)).toEqual({ [CHAIR]: 1, [ORAN]: 2 });
    });

    it('comes back whole when the other side never took it, once', async () => {
        const ann = player({ '1/R1_Chair_1': 1, 'Wall/500': 1 });
        await ann.page().ledger.escrow(giver([[CHAIR, 1], [WALL, 1]]));
        expect(holds(ann.fake)).toEqual({});
        const { ledger, furniture } = ann.page();
        expect(await ledger.refund(ID)).toBe(true);
        expect(await ledger.refund(ID)).toBe(false);
        await furniture.give(ID, 'back', [['1/R1_Chair_1', 1]]);
        expect(holds(ann.fake)).toEqual({ [CHAIR]: 1, [WALL]: 1 });
    });

    it('refuses what stands in a room by now, and puts the items back', async () => {
        const standing = { rooms: { [BIG_HOME.id]: { pieces: [{ id: 'a', file: 1, name: 'R1_Chair_1', x: 0, y: 0, z: 0, turn: 0, on: null }] } } };
        const ann = player({ '1/R1_Chair_1': 1 }, { [ORAN]: 2 }, standing);
        expect(await ann.page().ledger.escrow(giver([[CHAIR, 1], [ORAN, 2]]))).toBe('escrowRefused');
        expect(holds(ann.fake)).toEqual({ [CHAIR]: 1, [ORAN]: 2 });
        expect(phase(ann.fake)).toBe('refunded');
    });

    it('gives nothing while a room is being furnished, nor without the packs’ lists', async () => {
        const ann = player({ '1/R1_Chair_1': 1 });
        const { homes, ledger, furniture } = ann.page();
        homes.decorating.set(true);
        await furniture.load();
        expect([furniture.pieces(), furniture.decorating()]).toEqual([[], true]);
        expect(await ledger.escrow(giver([[CHAIR, 1]]))).toBe('escrowRefused');
        homes.decorating.set(false);
        expect(await page(ann.fake, []).furniture.take('other', [['1/R1_Chair_1', 1]])).toBe(false);
        expect(holds(ann.fake)).toEqual({ [CHAIR]: 1 });
    });

    it.each(['before', 'after'] as const)('loses and doubles nothing when the page dies just %s any write', async when => {
        const out: TradeRow[] = [[CHAIR, 1], [ORAN, 1]];
        const inn: TradeRow[] = [[WALL, 1]];
        let steps = 0;
        for (let at = 1; at < 30; at++) {
            // One who gives and never hears back, then hears a `take`; and one who takes.
            const [ann, bob] = [player({ '1/R1_Chair_1': 2 }, { [ORAN]: 2 }), player({ 'Wall/500': 1 })];
            const first = ann.page();
            let death = dieAt(ann.fake, at, when === 'after');
            await first.ledger.escrow(giver(out, inn)).then(() => first.ledger.settle(ID)).catch(() => undefined);
            const survived = death.count() < at;
            death.live();
            const again = ann.page();
            await again.ledger.recover();
            const [row] = await again.ledger.rows();
            if (row?.phase === 'escrowed') await again.ledger.settle(ID);
            const settled = row !== undefined && row.phase !== 'refunded';
            expect(holds(ann.fake), `giver, write ${at}`).toEqual(settled ? { [CHAIR]: 1, [ORAN]: 1, [WALL]: 1 } : { [CHAIR]: 2, [ORAN]: 2 });

            const other = bob.page();
            death = dieAt(bob.fake, at, when === 'after');
            await other.ledger.commit(taker(inn, out)).catch(() => undefined);
            const done = death.count() < at;
            death.live();
            const back = bob.page();
            await back.ledger.recover();
            const [his] = await back.ledger.rows();
            expect(holds(bob.fake), `taker, write ${at}`).toEqual(his && his.phase !== 'void' ? { [CHAIR]: 1, [ORAN]: 1 } : { [WALL]: 1 });
            steps = at;
            if (survived && done) break;
        }
        expect(steps).toBeGreaterThan(4);
        expect(steps).toBeLessThan(29);
    });

    it('never stands a piece again that another tab gave away, however often the open room is kept', async () => {
        const ann = player({ '1/R1_Chair_1': 1 });
        const { homes } = ann.page();
        await homes.load();
        await page(ann.fake).ledger.escrow(giver([[CHAIR, 1]]));
        const pieces = [{ id: 'a', file: 1, name: 'R1_Chair_1', x: 0, y: 0, z: 0, turn: 0, on: null }];
        for (let i = 0; i < 2; i++) {
            homes.keepRoom(BIG_HOME.id, { pieces }, ({ file, name }) => `${file}/${name}`);
            await homes.update(home => home);
        }
        const [home] = ann.fake.collections.pmdHome.rows as unknown as { placed: Record<string, unknown>[] }[];
        expect(readPackHome(home.placed)).toMatchObject({ owned: {}, rooms: { [BIG_HOME.id]: { pieces: [] } } });
    });

    it('takes in no piece this game does not know, and no more kinds than a home keeps', async () => {
        const full = Object.fromEntries(Array.from({ length: PACK_HOME_MOST.wares }, (_, i) => [`3/R3_X_${i}`, 1]));
        const { furniture } = player({ ...full, '1/R1_Chair_1': 1 }).page();
        expect(await furniture.stopFor([['1/R1_Chair_1', 1]])).toBeNull();
        expect(await furniture.stopFor([['1/R1_Lamp_1', 1]])).toBe('full');
        expect(await furniture.stopFor([['7/R7_Later_1', 1]])).toBe('unknown');
        expect(await player({}).page().furniture.stopFor([['Wall/500', 1], ['1/R1_Lamp_1', 2]])).toBeNull();
    });

    it('names pieces as the shop does, and a wall by its number once the lists are there', async () => {
        const { furniture } = player({ '1/R1_Chair_1': 1, 'Wall/500': 1 }).page();
        expect(furniture.name('nature/adventure-bush-a')).toBe('bush');
        expect(furniture.name('Wall/500')).toBe('story.trade.furniture.wall');
        await furniture.load();
        expect(furniture.pieces()).toEqual([{ ware: '1/R1_Chair_1', free: 1, name: 'Chair' }, { ware: 'Wall/500', free: 1, name: 'packRooms.home.nth.wall' }]);
        expect(furniture.picture('Wall/500')).toContain('Wall_500');
    });
});
