import { Injectable, computed, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { ORDER_MOST, costOf, missingOf, withoutSpace } from '../../../../home/lib/room-order';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER } from '../../../../home/services/pack-lists';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { NO_LOOKS, lookPicture, type HomeLooks } from '../../../../home/view-3d/rooms/home-looks';
import { lookWare } from '../../../../home/view-3d/rooms/pack-home';
import { roomLabel } from '../../../../home/view-3d/rooms/pack-room';
import type { CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import { roomKinds, wareId, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { piecePicture } from '../../../../home/view-3d/rooms/pack-yard';
import { WaresCounter, type CounterSale } from './wares-counter';
import { WaresSale } from './wares-sale';

export const QUICK_TABS = ['furniture', 'outfits', 'emotes', 'ground', 'seeds', 'sell', 'buyback'] as const;
export type QuickTab = (typeof QUICK_TABS)[number];
/** The counter's shelf behind a tab. */
const SHELVES = { outfits: 'wardrobe', emotes: 'emotes', ground: 'ground', seeds: 'plants' } as const;

/** What is ticked is bought, sold, or bought back: a list for each, and one press for the list that is open. */
export type QuickWay = 'buy' | 'sell' | 'buyback';

/** The place in the furniture tab where the walls and floors are; a room is its file's number. */
export const LOOKS_ROOM = 'looks';
export type QuickRoomId = number | typeof LOOKS_ROOM;

export interface QuickRoom {
    readonly id: QuickRoomId;
    readonly name: string;
    /** The first thing in it. */
    readonly picture: string;
}

/** One thing in the shop, whatever it is. */
export interface QuickWare {
    readonly id: string;
    readonly name: string;
    readonly price: number;
    /** How many the player has. */
    readonly owned: number;
    /** The most of it in one purchase; 0 for what is chosen in a window of its own. */
    readonly most: number;
    /** Why it cannot be taken at all, in words; null when it can. */
    readonly closed: string | null;
    /** The packs' picture of it; null for a ware the counter draws. */
    readonly picture: string | null;
    /** The packs' own piece, which can be seen in 3D; null for all else. */
    readonly piece: { readonly file: number; readonly name: string } | null;
    /** Its size or its room, in a few words; '' for none. */
    readonly facts: string;
}

type Taken = ReadonlyMap<string, number>;
interface Line { readonly ware: QuickWare; readonly count: number }
/** How the last press went: what of it was done, and what was not and why. */
export interface QuickOutcome {
    readonly way: QuickWay;
    readonly done: readonly Line[];
    readonly left: readonly (Line & { readonly why: string })[];
}

/**
 * Sudowoodo's quick shop (owner 2026-12-29): everything the walk-in shop
 * sells and buys, as lists to tick, with one press to pay for all of it.
 *
 * It has no till of its own. Furniture, walls and floors go as one purchase,
 * all or nothing, by the shop's own `WaresSale.sellAll`; the rest is bought
 * from the counter (`WaresCounter`), one copy after another. So a press can
 * stop part way, and `outcome` then has exactly what was bought.
 */
@Injectable()
export class QuickWares {
    readonly sale = inject(WaresSale);
    readonly counter = inject(WaresCounter);
    private readonly homes = inject(PackHomeService);
    private readonly today = inject(WaresTodayService);
    private readonly crashes = inject(CrashReportService);
    private readonly translations = inject(TranslationService);
    private readonly loadPieces = inject(PACK_ROOM_CATALOG_LOADER);
    private readonly loadLooks = inject(HOME_LOOKS_LOADER);

    /** The list the furniture is read from did not come. */
    readonly missing = signal(false);
    readonly tab = signal<QuickTab>('furniture');
    readonly way = computed<QuickWay>(() => {
        const tab = this.tab();
        return tab === 'sell' || tab === 'buyback' ? tab : 'buy';
    });
    private readonly catalog = signal<readonly CatalogPiece[]>([]);
    private readonly looks = signal<HomeLooks>(NO_LOOKS);
    private readonly taken = signal<Readonly<Record<QuickWay, Taken>>>({ buy: new Map(), sell: new Map(), buyback: new Map() });

    /** How many of a piece stand in its room, and how big it is: known once the packs' list is here. */
    private readonly kinds = computed(() => new Map(this.today.rooms().flatMap(file => roomKinds(this.catalog(), file).map(({ piece, stands }) => [wareId(piece), { piece, stands }] as const))));

    private readonly furniture = computed<ReadonlyMap<QuickRoomId, readonly QuickWare[]>>(() => {
        const owned = this.homes.owned();
        const kinds = this.kinds();
        const rooms = new Map<QuickRoomId, QuickWare[]>();
        for (const { id, name, price, file } of this.sale.onSale()) {
            const known = kinds.get(id);
            const has = owned[id] ?? 0;
            const picture = id.slice(id.indexOf('/') + 1);
            const ware: QuickWare = {
                id, name, price, owned: has, most: ORDER_MOST, closed: null,
                picture: piecePicture({ file, picture }),
                piece: { file, name: known?.piece.name ?? picture },
                facts: known ? this.text('packRooms.wares.whole.stands', { count: known.stands }) : '',
            };
            rooms.set(file, [...(rooms.get(file) ?? []), ware]);
        }
        // The biggest first, as they are seen in the room; by name until the sizes are known.
        const place = new Map([...kinds.keys()].map((id, at) => [id, at]));
        for (const wares of rooms.values()) wares.sort((a, b) => (place.get(a.id) ?? 0) - (place.get(b.id) ?? 0) || b.price - a.price || a.name.localeCompare(b.name, documentLocale(), { numeric: true }));
        const looks = ([['Wall', 'wall', this.looks().walls], ['Floor', 'floor', this.looks().floors]] as const).flatMap(([kind, word, all]) => all.map(({ file }, at): QuickWare => {
            const id = lookWare(kind, file);
            const has = owned[id] ?? 0;
            return {
                id, name: this.text(`packRooms.home.nth.${word}`, { number: at + 1 }), price: BALANCE.wallpaperPrice, owned: has, most: 1,
                // One roll papers every room.
                closed: has ? this.text('packRooms.wares.whyNot.owned') : null,
                picture: lookPicture(kind, file), piece: null, facts: '',
            };
        }));
        return rooms.set(LOOKS_ROOM, looks);
    });

    /** Today's rooms, then the walls and floors. */
    readonly rooms = computed<readonly QuickRoom[]>(() => {
        // The walls are there first, and would be gone from again.
        if (!this.sale.onSale().length && !this.missing()) return [];
        const furniture = this.furniture();
        const rooms = this.today.rooms().flatMap((file): QuickRoom[] => {
            const set = waresRoom(file);
            const [first] = furniture.get(file) ?? [];
            return set && first ? [{ id: file, name: roomLabel((key, params) => this.text(key, params), set), picture: first.picture ?? '' }] : [];
        });
        const [wall] = this.looks().walls;
        return wall ? [...rooms, { id: LOOKS_ROOM, name: this.text('packRooms.wares.looks'), picture: lookPicture('Wall', wall.file) }] : rooms;
    });
    private readonly chosenRoom = signal<QuickRoomId | null>(null);
    /** The room on show: the one chosen while the shop has it, else the first. */
    readonly room = computed<QuickRoom | null>(() => {
        const rooms = this.rooms();
        return rooms.find(({ id }) => id === this.chosenRoom()) ?? rooms[0] ?? null;
    });

    private counted(shelf: Exclude<QuickTab, 'furniture' | 'sell' | 'buyback'>): readonly QuickWare[] {
        return this.counter.on(SHELVES[shelf]).map(entry => {
            const window = shelf === 'ground';
            return {
                id: entry.itemKey, name: this.counter.nameOf(entry.itemKey), price: entry.buyPrice,
                owned: this.counter.carried().get(entry.itemKey) ?? 0,
                most: window ? 0 : this.counter.isMany(entry) ? ORDER_MOST : 1,
                closed: entry.qty > 0 ? null : this.text('story.shop.grid.soldOut'),
                picture: null, piece: null, facts: '',
            };
        });
    }

    private readonly shelves = computed<Readonly<Record<Exclude<QuickTab, 'furniture'>, readonly QuickWare[]>>>(() => ({
        outfits: this.counted('outfits'), emotes: this.counted('emotes'), ground: this.counted('ground'), seeds: this.counted('seeds'),
        sell: this.counter.sellable().map(({ itemId, qty, stickyQty, sellPrice }) => ({
            id: itemId, name: this.counter.nameOf(itemId), price: sellPrice, owned: qty, most: qty - stickyQty,
            closed: qty > stickyQty ? null : this.text('story.shop.grid.allStuck'), picture: null, piece: null, facts: '',
        })),
        // Each copy kept has a price of its own: one of a kind at a time.
        buyback: this.counter.returnable().map(({ itemId, qty, price }) => ({
            id: itemId, name: this.counter.nameOf(itemId), price, owned: this.counter.carried().get(itemId) ?? 0, most: 1,
            closed: null, picture: null, piece: null, facts: this.text('story.shop.grid.buyback_qty', { count: qty }),
        })),
    }));

    /** What is on show. */
    readonly shown = computed<readonly QuickWare[]>(() => {
        const tab = this.tab();
        if (tab !== 'furniture') return this.shelves()[tab];
        const room = this.room();
        return room ? this.furniture().get(room.id) ?? [] : [];
    });

    /** All that can be bought, by its id. */
    private readonly wares = computed<Readonly<Record<QuickWay, ReadonlyMap<string, QuickWare>>>>(() => {
        const byId = (wares: readonly QuickWare[]) => new Map(wares.map(ware => [ware.id, ware]));
        const { outfits, emotes, seeds, sell, buyback } = this.shelves();
        return { buy: byId([...[...this.furniture().values()].flat(), ...outfits, ...emotes, ...seeds]), sell: byId(sell), buyback: byId(buyback) };
    });

    private linesOf(way: QuickWay): readonly Line[] {
        const wares = this.wares()[way];
        // A day that ends with the shop open takes what is gone off the list.
        return [...this.taken()[way]].flatMap(([id, count]) => {
            const ware = wares.get(id);
            const now = Math.min(count, ware?.closed === null ? ware.most : 0);
            return ware && now > 0 ? [{ ware, count: now }] : [];
        });
    }
    /** What is ticked, of the list that is open. */
    readonly lines = computed(() => this.linesOf(this.way()));
    private readonly counts = computed(() => new Map(this.lines().map(({ ware: { id }, count }) => [id, count])));
    /** How many things that is, every copy counted. */
    readonly copies = computed(() => this.lines().reduce((all, { count }) => all + count, 0));
    readonly total = computed(() => costOf(this.lines().map(({ ware: { price }, count }) => ({ price, count }))));
    /** How many Poké are missing for it. */
    readonly short = computed(() => (this.way() === 'sell' ? 0 : Math.max(0, this.total() - (this.sale.money() ?? 0))));
    /** What of it a home has no space for. */
    readonly noSpace = computed(() => (this.way() === 'buy' ? withoutSpace(this.lines().flatMap(({ ware }) => (isPack(ware) ? [ware.id] : [])), this.homes.home().owned) : new Set<string>()));
    readonly busy = signal(false);
    readonly ready = computed(() => !this.busy() && this.sale.money() !== undefined && this.lines().length > 0 && !this.short() && !this.noSpace().size);
    readonly outcome = signal<QuickOutcome | null>(null);

    /** Ticked on a tab, for the number beside its name. */
    ticked(tab: QuickTab): number {
        if (tab === 'ground') return 0;
        if (tab === 'sell' || tab === 'buyback') return this.linesOf(tab).length;
        const lines = this.linesOf('buy');
        if (tab === 'furniture') return lines.filter(({ ware }) => isPack(ware)).length;
        const here = new Set(this.shelves()[tab].map(({ id }) => id));
        return lines.filter(({ ware }) => here.has(ware.id)).length;
    }

    countOf({ id }: QuickWare): number {
        return this.counts().get(id) ?? 0;
    }

    start(): void {
        this.sale.start();
        void this.read();
        // Pictures, numbers and sizes: the shop sells without them.
        this.loadPieces().then(pieces => this.catalog.set(pieces), () => undefined);
        this.loadLooks().then(looks => this.looks.set(looks), () => undefined);
    }

    async read(): Promise<void> {
        this.missing.set(false);
        this.missing.set(!(await this.sale.readNames()));
    }

    goTo(room: QuickRoomId): void {
        this.chosenRoom.set(room);
    }

    take({ id, most }: QuickWare, count: number): void {
        this.outcome.set(null);
        this.change(this.way(), taken => taken.set(id, Math.min(count, most)));
    }

    toggle(ware: QuickWare): void {
        this.take(ware, this.countOf(ware) ? 0 : 1);
    }

    untick(): void {
        this.outcome.set(null);
        this.change(this.way(), taken => taken.clear());
    }

    /** The whole room on show is ticked, as many of each as `toTake` says. */
    readonly wholeRoom = computed(() => this.toTake().length > 0 && this.toTake().every(({ ware, count }) => this.countOf(ware) >= count));

    /** What of the room on show the player does not have yet; all of it over again for one who has it all. */
    private toTake(): readonly Line[] {
        const kinds = this.kinds();
        const wares = this.shown().filter(({ closed }) => closed === null);
        const room = wares.map(ware => ({ ware, count: kinds.get(ware.id)?.stands ?? 1 }));
        const missing = room.map(({ ware, count }) => ({ ware, count: missingOf(count, ware.owned) })).filter(({ count }) => count);
        return missing.length ? missing : room;
    }

    /** Tick everything in the room on show, or untick it when it all is. */
    takeRoom(): void {
        this.outcome.set(null);
        const lines = this.toTake();
        const off = this.wholeRoom();
        this.change('buy', taken => { for (const { ware, count } of lines) taken.set(ware.id, off ? 0 : Math.max(taken.get(ware.id) ?? 0, count)); });
    }

    private change(way: QuickWay, edit: (taken: Map<string, number>) => void): void {
        this.taken.update(all => {
            const taken = new Map(all[way]);
            edit(taken);
            return { ...all, [way]: taken };
        });
    }

    /** Pay for all that is ticked, or sell it. */
    async settle(): Promise<void> {
        if (!this.ready()) return;
        this.busy.set(true);
        this.outcome.set(null);
        const way = this.way();
        const lines = this.lines();
        const done: Line[] = [];
        const left: (Line & { why: string })[] = [];
        try {
            const packs = lines.filter(({ ware }) => isPack(ware));
            if (packs.length) {
                const why = await this.buyPacks(packs);
                if (why === null) done.push(...packs);
                else left.push(...packs.map(line => ({ ...line, why })));
            }
            for (const line of lines) {
                if (isPack(line.ware)) continue;
                const { sold, why } = await this.trade(way, line);
                if (sold) done.push({ ...line, count: sold });
                if (sold < line.count) left.push({ ...line, count: line.count - sold, why });
            }
        } finally {
            // What is still wanted stays ticked.
            this.taken.update(all => ({ ...all, [way]: new Map(left.map(({ ware, count }) => [ware.id, count])) }));
            this.outcome.set({ way, done, left });
            this.busy.set(false);
            this.counter.settle();
        }
    }

    /** Null when it was bought, else why not. */
    private async buyPacks(lines: readonly Line[]): Promise<string | null> {
        try {
            const { done } = await this.sale.sellAll(lines.map(({ ware: { id, price }, count }) => ({ ware: id, count, price })));
            return done === 'bought' ? null : this.text(done === 'changed' ? 'story.shop.wares.changed' : 'packRooms.wares.whole.failed');
        } catch (error) {
            this.crashes.reportRejection('QuickWares.furniture')(error);
            return this.text('packRooms.wares.whole.failed');
        }
    }

    /** One copy after another, until one is refused. */
    private async trade(way: QuickWay, { ware: { id }, count }: Line): Promise<{ readonly sold: number; readonly why: string }> {
        const one = (): Promise<CounterSale> => (way === 'sell' ? this.counter.sellOne(id) : way === 'buyback' ? this.counter.returnOne(id) : this.counter.buyOne(id));
        for (let sold = 0; sold < count; sold++) {
            try {
                const result = await one();
                if (!result.ok) return { sold, why: result.why || this.text('packRooms.wares.whyNot.unsold') };
            } catch (error) {
                this.crashes.reportRejection('QuickWares.trade')(error);
                return { sold, why: this.text('packRooms.wares.quick.error') };
            }
        }
        return { sold: count, why: '' };
    }

    number(value: number): string {
        return value.toLocaleString(documentLocale());
    }

    private text(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}

/** A piece, a wall or a floor of the packs, which the home keeps and the shop's till sells. */
function isPack({ picture }: QuickWare): boolean {
    return picture !== null;
}
