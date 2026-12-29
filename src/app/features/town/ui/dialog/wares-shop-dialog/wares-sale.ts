import { Injectable, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslationService } from '@singularity/ngx-utils';
import { wareRoomVerdict, type WareBand, type WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { map } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import type { OrderLine } from '../../../../home/lib/room-order';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { PACK_HOME_MOST } from '../../../../home/view-3d/rooms/pack-home';
import { roomLabel } from '../../../../home/view-3d/rooms/pack-room';
import { numberedLabel } from '../../../../home/view-3d/rooms/pack-room-decor';
import { waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { WaresStockService } from '../../../services/wares-stock.service';
import type { PlainWare } from './wares-plain-list.component';

/** What Buy buys. */
export interface Ware {
    readonly id: string;
    readonly name: string;
    readonly price: number;
    /** Why it is not sold now, in words. */
    readonly closed: string | null;
}

/** A ware on its way to the plain list, before what the player has is known. */
export interface ListedWare extends Pick<Ware, 'id' | 'name' | 'price'> {
    /** The room of the pack it is of the set of. */
    readonly file: number;
    /** '' where it is not known. */
    readonly size: string;
}

/**
 * Sudowoodo's till: the one way a piece of today's furniture is sold, from
 * the shop that is walked round and from the quick shop's list. Every sale
 * asks the server first. Provided by the dialog that sells (`providers`), so
 * each has its own last word on how a purchase went.
 */
@Injectable()
export class WaresSale {
    private readonly today = inject(WaresTodayService);
    private readonly homes = inject(PackHomeService);
    private readonly till = inject(WaresStockService);
    private readonly crashes = inject(CrashReportService);
    private readonly translations = inject(TranslationService);
    readonly money = toSignal(inject(SaveService).profileChanges().pipe(map(({ money }) => money)));

    readonly buying = signal(false);
    /** How the last purchase went. */
    readonly notice = signal('');
    /** What was not bought is not said in the color of what was. */
    readonly failed = signal(false);
    readonly purse = computed(() => {
        const money = this.money();
        return money === undefined ? '' : this.text('packRooms.wares.money', { money: money.toLocaleString(documentLocale()) });
    });

    private readonly names = signal<readonly ListedWare[]>([]);
    /** Today's furniture as the server's list has it, which needs no file of the packs; empty until `readNames`. */
    readonly onSale = computed<readonly ListedWare[]>(() => this.names().filter(({ file, id }) => this.today.rooms().includes(file) && !this.today.neverSold(id)));
    /** The same in words, by the names the server knows it by. */
    readonly named = computed<readonly PlainWare[]>(() => this.listed(this.onSale()));

    /** What day it is, and what the player owns: before anything is sold. */
    start(): void {
        this.today.start();
        this.homes.load().catch(this.crashes.reportRejection('WaresShop.home'));
    }

    /** The list `named` is read from: false when it did not come. */
    async readNames(): Promise<boolean> {
        if (this.names().length) return true;
        try {
            const { WARE_ROOM_TABLE } = await import('@singularity/pmd-contracts/ware-rooms');
            this.names.set(WARE_ROOM_TABLE.rooms.flatMap(({ file, wares }) => Object.entries(wares).flatMap(([band, names]) => names.map(name => ({ id: `${file}/${name}`, file, name: numberedLabel(name), price: BALANCE.furniturePriceBand[band as WareBand].buy, size: '' })))));
            return true;
        } catch (error) {
            this.crashes.reportRejection('WaresShop.table')(error);
            return false;
        }
    }

    /** Wares as the plain list has them, room by room. */
    listed(wares: readonly ListedWare[]): readonly PlainWare[] {
        return wares.map(({ id, file, name, price, size }) => {
            const set = waresRoom(file);
            return {
                id, name, price, size,
                room: set ? roomLabel((key, params) => this.text(key, params), set) : '',
                priceText: this.cost(price),
                owned: this.homes.owned()[id] ?? 0,
                refusal: this.refusalOf({ id, name, price, closed: null }),
            };
        }).sort((a, b) => a.room.localeCompare(b.room, documentLocale(), { numeric: true }) || a.name.localeCompare(b.name, documentLocale(), { numeric: true }));
    }

    cost(price: number): string {
        return this.text('packRooms.wares.price', { price: price.toLocaleString(documentLocale()) });
    }

    /** Why a ware cannot be bought now, in words ('' while that is not known yet); null when it can. */
    refusalOf(ware: Ware): string | null {
        const money = this.money();
        if (money === undefined || this.buying()) return '';
        if (ware.closed) return ware.closed;
        if (this.homes.fullFor(ware.id)) return this.text('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares.toLocaleString(documentLocale()) });
        return money < ware.price ? this.text('packRooms.wares.whyNot.money', { short: (ware.price - money).toLocaleString(documentLocale()) }) : null;
    }

    /** Nothing is said of a purchase any more. */
    hush(): void {
        this.notice.set('');
        this.failed.set(false);
    }

    /** Every sale of one ware, from the room and from the plain list. */
    async sell(what: Omit<Ware, 'closed'> & Partial<Pick<Ware, 'closed'>>): Promise<void> {
        const ware: Ware = { closed: null, ...what };
        if (this.refusalOf(ware) !== null) return;
        this.buying.set(true);
        this.notice.set('');
        this.failed.set(true);
        try {
            // Before any Poké moves, as at the counter: only the server's yes sells.
            const verdict = await this.till.check({ dayKey: this.today.day(), itemKey: ware.id, qty: 1, buyPrice: ware.price });
            if (verdict !== 'ok') {
                // Another day there: have the shop follow it.
                if (verdict === 'stale-day') this.today.start();
                this.notice.set(verdict === 'stale-day' ? this.text('story.shop.wares.changed') : this.text('packRooms.wares.failed', { name: ware.name }));
                return;
            }
            const bought = await this.homes.buy(ware.id, ware.price);
            this.failed.set(!bought);
            this.notice.set(this.text(bought ? 'packRooms.wares.bought' : 'packRooms.wares.failed', { name: ware.name }));
        } catch (error) {
            this.crashes.reportRejection('WaresShop.buy')(error);
            this.notice.set(this.text('packRooms.wares.failed', { name: ware.name }));
        } finally {
            this.buying.set(false);
        }
    }

    /**
     * A whole list in one press: all of it, or nothing (`PackHomeService.buyAll`).
     *
     * The server says which day it is, and by the list it and the game share
     * (`WARE_ROOM_TABLE`) that settles every line: its own check is the same
     * rule over the same list, one ware a request, and a room has seventy.
     * `unsold`: what that list does not have for sale.
     */
    async sellAll(order: readonly OrderLine[]): Promise<{ readonly done: 'bought' | 'changed' | 'failed'; readonly unsold: readonly string[] }> {
        const dayKey = this.today.day();
        const asked = order.map(({ ware, count, price }): WaresPurchaseCheckRequest => ({ dayKey, itemKey: ware, qty: count, buyPrice: price }));
        const { WARE_ROOM_TABLE } = await import('@singularity/pmd-contracts/ware-rooms');
        const unsold = asked.filter(request => !wareRoomVerdict(WARE_ROOM_TABLE, dayKey, request).ok).map(({ itemKey }) => itemKey);
        if (unsold.length) return { done: 'changed', unsold };
        const verdict = await this.till.check(asked[0]);
        if (verdict === 'stale-day') {
            // Another day there: have the shop follow it.
            this.today.start();
            return { done: 'changed', unsold };
        }
        if (verdict !== 'ok') return { done: 'failed', unsold };
        const done = await this.homes.buyAll(order, () => this.today.day() === dayKey);
        return { done: done === 'bought' || done === 'changed' ? done : 'failed', unsold };
    }

    private text(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }
}
