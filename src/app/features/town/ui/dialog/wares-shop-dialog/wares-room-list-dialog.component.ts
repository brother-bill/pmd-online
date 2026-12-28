import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { LIB_GAME_CHOICE, LibGameButtonDirective, LibGameStepperComponent } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { wareRoomVerdict, type WaresPurchaseCheckRequest } from '@singularity/pmd-contracts';
import { map } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { ORDER_MOST, costOf, missingOf, putOn, withoutSpace, type OrderLine } from '../../../../home/lib/room-order';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { WaresTrackedService } from '../../../../home/services/wares-tracked.service';
import { lookPicture } from '../../../../home/view-3d/rooms/home-looks';
import { PACK_HOME_MOST, lookWare } from '../../../../home/view-3d/rooms/pack-home';
import type { PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import type { CatalogPiece } from '../../../../home/view-3d/rooms/pack-room-decor';
import { roomKinds, sameRoom, wareId, warePrice } from '../../../../home/view-3d/rooms/pack-room-wares';
import { piecePicture } from '../../../../home/view-3d/rooms/pack-yard';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { WaresStockService } from '../../../services/wares-stock.service';

/** The wall or the floor of the room, as it is on show. */
export interface RoomLook {
    readonly kind: 'Wall' | 'Floor';
    readonly id: number;
    readonly name: string;
}

export interface WaresRoomListData {
    readonly room: PackRoomSet;
    readonly name: string;
    readonly catalog: readonly CatalogPiece[];
    readonly looks: readonly RoomLook[];
}

/** One line of the list, whatever is owned and sold today. */
interface Kind {
    readonly ware: string;
    readonly name: string;
    readonly picture: string;
    readonly price: number;
    readonly stands: number;
    /** Null for a wall or a floor, which is bought once. */
    readonly piece: CatalogPiece | null;
}

interface Row extends Kind {
    readonly owned: number;
    /** Why it cannot be bought now, in words; null when it can. */
    readonly closed: string | null;
    /** How many are taken; none is off the list. */
    readonly count: number;
    readonly noSpace: boolean;
}

/**
 * All the furniture of one room of Sudowoodo's shop on a list, to buy in one
 * press (owner 2026-12-27). It starts with what the player does not have yet;
 * nothing is paid before Buy. What is bought and the money are one purchase
 * (`PackHomeService.buyAll`), read again when Buy is pressed.
 */
@Component({
    selector: 'app-wares-room-list-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [...LIB_GAME_CHOICE, LibGameButtonDirective, LibGameStepperComponent, PmdDialogFrameComponent, RoomIconComponent],
    template: `
        <app-pmd-dialog-frame [title]="whole('open')" [subtitle]="data.name" [pinFooter]="true">
            <div pmdDialogHeader class="tools">
                <button type="button" libGameBtn variant="secondary" data-testid="room-list-all" (click)="all()">{{ t('packRooms.aisles.all') }}</button>
                <button type="button" libGameBtn variant="secondary" data-testid="room-list-none" (click)="none()">{{ whole('none') }}</button>
                <button type="button" libGameBtn variant="secondary" class="track" data-testid="room-list-track" [attr.aria-pressed]="tracked.hasDesign(data.room.id)" (click)="track()"><app-room-icon name="track" />{{ t('packRooms.wares.trackRoom') }}</button>
            </div>
            @if (!anyToday()) {
                <p class="note" data-testid="room-list-later">{{ t('packRooms.wares.roomsInfo') }}</p>
            }
            <ul [attr.aria-label]="data.name">
                @for (row of rows(); track row.ware) {
                    <li [attr.data-ware]="row.ware" [class.off]="!row.count">
                        @if (row.closed === null) {
                            <label libGameChoice class="kind">
                                <input #box type="checkbox" libGameCheckbox [checked]="row.count > 0" (change)="tick(row, box.checked)" />
                                <img alt="" width="64" height="64" loading="lazy" [src]="row.picture" />
                                <span class="words">
                                    <span class="name">{{ row.name }}</span>
                                    <span class="facts">{{ factsOf(row) }}</span>
                                    @if (row.noSpace) {
                                        <span class="no">{{ whole('full', { most: number(kindsMost) }) }}</span>
                                    }
                                </span>
                            </label>
                            @if (row.piece) {
                                <lib-game-stepper
                                    [value]="row.count"
                                    (valueChange)="take(row.ware, $event)"
                                    [min]="0"
                                    [max]="most"
                                    [label]="whole('amount', { name: row.name })"
                                    [decreaseLabel]="t('story.storage.qty.less')"
                                    [increaseLabel]="t('story.storage.qty.more')"
                                    [spinbuttonAttrs]="spinbuttonAttrs" />
                            }
                        } @else {
                            <div class="kind closed">
                                <img alt="" width="64" height="64" loading="lazy" [src]="row.picture" />
                                <span class="words">
                                    <span class="name">{{ row.name }}</span>
                                    <span class="facts">{{ factsOf(row) }}</span>
                                    <span class="why">{{ row.closed }}</span>
                                </span>
                            </div>
                        }
                    </li>
                }
            </ul>
            <div pmdDialogFooter class="till">
                <p class="notice" role="status" data-testid="room-list-notice" [class.failed]="failed()">{{ notice() }}</p>
                <p class="sums">
                    <span class="total" data-testid="room-list-total">{{ whole('total', { price: number(total()) }) }}</span>
                    <span data-testid="room-list-money">{{ money() === undefined ? '' : t('packRooms.wares.money', { money: number(money()!) }) }}</span>
                    <span data-testid="room-list-left" [class.no]="short() > 0">{{ money() === undefined ? '' : whole('left', { money: number(money()! - total()) }) }}</span>
                </p>
                <button type="button" libGameBtn class="buy" data-testid="room-list-buy" [attr.aria-disabled]="!canBuy() || null" (click)="buy()"><app-room-icon name="buy" />{{ buyText() }}</button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            app-pmd-dialog-frame { width: 460px; font-size: max(var(--ui-text-floor, 0px), 12px); line-height: 1.35; }
            p, ul { margin: 0; padding: 0; }
            button { line-height: 1.2; --lib-game-btn-min-height: var(--ui-target-min); }
            .tools { display: flex; flex-wrap: wrap; gap: var(--ui-space-2); padding-top: var(--ui-space-2); --room-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 4px 10px; }
            .tools button { font-size: inherit; }
            .track { display: inline-flex; align-items: center; gap: 5px; margin-inline-start: auto; }
            .note { padding-block: var(--ui-space-2); color: var(--pmd-info); }
            li { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 0 var(--ui-space-2); padding-block: 2px; border-bottom: 1px solid rgb(255 255 255 / 0.14); list-style: none; }
            /* The number goes under the words where they would not have half a line's length beside it. */
            .kind { flex: 1 1 15em; min-width: 0; display: flex; align-items: center; gap: var(--ui-space-3); }
            .kind.closed { min-height: var(--lib-game-choice-min-height); padding: 0 0.5em; box-sizing: border-box; }
            img { flex: none; width: 34px; height: 34px; border-radius: 5px; object-fit: contain; background: radial-gradient(circle at 50% 40%, rgb(255 255 255 / 0.22), rgb(255 255 255 / 0.04)); }
            .words { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
            .facts { color: rgb(255 255 255 / 0.8); }
            .why { color: var(--pmd-info); }
            .no { color: var(--pmd-warn); }
            lib-game-stepper { flex: none; }
            .till { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ui-space-2) var(--ui-space-4); padding-top: var(--ui-space-2); }
            .notice { flex: 1 0 100%; color: var(--pmd-ok); }
            .notice:empty { display: none; }
            .notice.failed { color: var(--pmd-warn); }
            .sums { flex: 4 1 12em; display: flex; flex-wrap: wrap; gap: 0 var(--ui-space-4); }
            .total { color: var(--pmd-gold); }
            .buy { flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 110px; font-size: inherit; --room-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 6px 12px; }
        `,
    ],
})
export class WaresRoomListDialogComponent {
    protected readonly data = inject<WaresRoomListData>(DIALOG_DATA);
    protected readonly tracked = inject(WaresTrackedService);
    private readonly homes = inject(PackHomeService);
    private readonly today = inject(WaresTodayService);
    private readonly till = inject(WaresStockService);
    private readonly crashes = inject(CrashReportService);
    private readonly translations = inject(TranslationService);
    protected readonly money = toSignal(inject(SaveService).profileChanges().pipe(map(({ money }) => money)));

    protected readonly most = ORDER_MOST;
    protected readonly kindsMost = PACK_HOME_MOST.wares;
    /** The dialog walk leaves Up and Down to the number (`DialogService`'s arrow owners). */
    protected readonly spinbuttonAttrs = { 'data-pmd-arrow-owner': true } as const;

    /** The furniture first, the biggest before the rest; then the wall and the floor. */
    private readonly kinds: readonly Kind[] = [
        ...roomKinds(this.data.catalog, this.data.room.parts[0].file).map(({ piece, stands }): Kind => ({ ware: wareId(piece), name: piece.label, picture: piecePicture(piece), price: warePrice(piece), stands, piece })),
        ...this.data.looks.map(({ kind, id, name }): Kind => ({ ware: lookWare(kind, id), name, picture: lookPicture(kind, id), price: BALANCE.wallpaperPrice, stands: 1, piece: null })),
    ];
    /** What the save has, never what a developer is lent (`useEveryPiece`). */
    private readonly owned = computed(() => this.homes.home().owned);
    /** What the server's own list does not have for sale, found out by asking. */
    private readonly unsold = signal<ReadonlySet<string>>(new Set());
    private readonly taken = signal<ReadonlyMap<string, number>>(this.missing());

    /** Before what is chosen: a day that ends with the list open closes its rows. */
    private readonly offer = computed(() => this.kinds.map(kind => ({ ...kind, owned: this.owned()[kind.ware] ?? 0, closed: this.closedFor(kind) })));
    protected readonly rows = computed<readonly Row[]>(() => {
        const taken = this.taken();
        const rows = this.offer().map(row => ({ ...row, count: row.closed === null ? taken.get(row.ware) ?? 0 : 0 }));
        const noSpace = withoutSpace(rows.filter(({ count }) => count).map(({ ware }) => ware), this.owned());
        return rows.map(row => ({ ...row, noSpace: noSpace.has(row.ware) }));
    });
    /** Some of the furniture is for sale; walls and floors always are. */
    protected readonly anyToday = computed(() => this.offer().some(({ piece, closed }) => piece && closed === null));
    private readonly order = computed<readonly OrderLine[]>(() => this.rows().filter(({ count }) => count).map(({ ware, count, price }) => ({ ware, count, price })));
    protected readonly total = computed(() => costOf(this.order()));
    protected readonly short = computed(() => Math.max(0, this.total() - (this.money() ?? 0)));
    private readonly crowded = computed(() => this.rows().filter(({ noSpace }) => noSpace).length);
    private readonly buying = signal(false);
    protected readonly canBuy = computed(() => !this.buying() && this.money() !== undefined && this.order().length > 0 && !this.short() && !this.crowded());
    protected readonly buyText = computed(() => {
        if (this.money() === undefined || this.buying()) return this.t('packRooms.wares.buy');
        if (!this.order().length) return this.t('packRooms.decor.none');
        if (this.crowded()) return this.whole('tooMany', { count: this.crowded() });
        return this.short() ? this.t('packRooms.wares.whyNot.money', { short: this.number(this.short()) }) : this.t('packRooms.wares.buy');
    });
    protected readonly notice = signal('');
    protected readonly failed = signal(false);

    constructor() {
        let shown = this.today.day();
        effect(() => {
            const day = this.today.day();
            if (day === shown) return;
            shown = day;
            this.say(this.t('story.shop.wares.changed'), true);
        });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    /** This dialog's own words. */
    protected whole(key: 'open' | 'stands' | 'each' | 'none' | 'amount' | 'total' | 'left' | 'full' | 'tooMany' | 'bought' | 'failed', params?: Record<string, unknown>): string {
        return this.t(`packRooms.wares.whole.${key}`, params);
    }

    protected number(value: number): string {
        return value.toLocaleString(documentLocale());
    }

    protected factsOf({ piece, stands, price, owned }: Row): string {
        const each = piece ? this.whole('each', { price: this.number(price) }) : this.t('packRooms.wares.price', { price: this.number(price) });
        return [...(piece ? [this.whole('stands', { count: stands })] : []), each, this.t('packRooms.wares.have', { count: owned })].join(' · ');
    }

    private closedFor({ ware, piece }: Kind): string | null {
        if (!piece) return this.owned()[ware] ? this.t('packRooms.wares.whyNot.owned') : null;
        return this.today.whyNot(piece) ?? (this.unsold().has(ware) ? this.t('packRooms.wares.whyNot.unsold') : null);
    }

    /** What the player does not have of the room yet; a wall or a floor is theirs to add. */
    private missing(): ReadonlyMap<string, number> {
        return new Map(this.kinds.flatMap(({ ware, stands, piece }) => (piece ? [[ware, missingOf(stands, this.owned()[ware] ?? 0)] as const] : [])));
    }

    protected take(ware: string, count: number): void {
        this.say('');
        this.taken.update(taken => new Map(taken).set(ware, count));
    }

    protected tick({ ware, stands, owned }: Row, on: boolean): void {
        this.take(ware, on ? putOn(stands, owned) : 0);
    }

    /** Everything that is for sale, with the wall and the floor; what is on the list already keeps its number. */
    protected all(): void {
        this.say('');
        this.taken.set(new Map(this.rows().map(({ ware, stands, owned, count }) => [ware, count || putOn(stands, owned)])));
    }

    protected none(): void {
        this.say('');
        this.taken.set(new Map());
    }

    protected track(): void {
        const { room, catalog } = this.data;
        this.tracked.toggleDesign(room.id, sameRoom(catalog, room.parts[0].file));
    }

    private say(text: string, failed = false): void {
        this.notice.set(text);
        this.failed.set(failed);
    }

    protected async buy(): Promise<void> {
        if (!this.canBuy()) return;
        this.buying.set(true);
        this.say('');
        const order = this.order();
        const had = this.owned();
        try {
            const done = await this.sell(order);
            if (done === 'bought') this.say(this.whole('bought', { count: this.number(order.reduce((all, { count }) => all + count, 0)) }));
            else this.say(done === 'changed' ? this.t('story.shop.wares.changed') : this.whole('failed'), true);
        } catch (error) {
            this.crashes.reportRejection('WaresRoomList.buy')(error);
            this.say(this.whole('failed'), true);
        } finally {
            this.settle(had);
            this.buying.set(false);
        }
    }

    /**
     * The server says which day it is, and by the list it and the game share
     * (`WARE_ROOM_TABLE`) that settles every line: its own check is the same
     * rule over the same list, one ware a request, and a room has seventy.
     */
    private async sell(order: readonly OrderLine[]): Promise<'bought' | 'changed' | 'failed'> {
        const dayKey = this.today.day();
        const asked = order.map(({ ware, count, price }): WaresPurchaseCheckRequest => ({ dayKey, itemKey: ware, qty: count, buyPrice: price }));
        const { WARE_ROOM_TABLE } = await import('@singularity/pmd-contracts/ware-rooms');
        const refused = asked.filter(request => !wareRoomVerdict(WARE_ROOM_TABLE, dayKey, request).ok);
        if (refused.length) {
            this.unsold.update(unsold => new Set([...unsold, ...refused.map(({ itemKey }) => itemKey)]));
            return 'changed';
        }
        const verdict = await this.till.check(asked[0]);
        if (verdict === 'stale-day') {
            // Another day there: have the shop follow it.
            this.today.start();
            return 'changed';
        }
        if (verdict !== 'ok') return 'failed';
        const done = await this.homes.buyAll(order, () => this.today.day() === dayKey);
        return done === 'bought' || done === 'changed' ? done : 'failed';
    }

    /** After a purchase, here or in another tab: of what the player has more of now, no more than is still missing. */
    private settle(had: Readonly<Record<string, number>>): void {
        const owned = this.owned();
        this.taken.update(taken => new Map([...taken].map(([ware, count]) => {
            const { stands, piece } = this.kinds.find(kind => kind.ware === ware)!;
            const now = owned[ware] ?? 0;
            return [ware, now === (had[ware] ?? 0) ? count : piece ? Math.min(count, missingOf(stands, now)) : 0];
        })));
    }
}
