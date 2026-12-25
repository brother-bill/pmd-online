import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameSearchComponent,
    LibInfoTipComponent,
    LibRovingToolbarItemDirective,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { NO_LOOKS, type HomeLooks } from '../../../../home/view-3d/rooms/home-looks';
import { changeRoom, homePart, paint } from '../../../../home/view-3d/rooms/home-plan';
import { BIG_HOME, DESIGN_ROOMS, PACK_ROOM_LOCAL_GAME, planOf, type Keeper, type PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import { DECOR_IDLE, catalogEntry, type CatalogPiece, type DecorState } from '../../../../home/view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../../home/view-3d/rooms/pack-room-stage';
import { WARES_ROOMS, alike, sameRoom, shopFloor, wareId, warePrice, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { PACK_HOME_MOST, lookWare } from '../../../../home/view-3d/rooms/pack-home';
import { LeftOffService } from '../../../../home/services/left-off.service';
import { RoomSyncService } from '../../../../home/services/room-sync.service';
import { WaresStockService } from '../../../services/wares-stock.service';
import { WaresTrackedService } from '../../../../home/services/wares-tracked.service';
import { LookPickerComponent } from '../../../../home/ui/rooms/look-picker/look-picker.component';
import { PanelSectionComponent } from '../../../../home/ui/rooms/panel-section/panel-section.component';
import { PanelSplitComponent } from '../../../../home/ui/rooms/panel-split/panel-split.component';
import { PieceGridComponent } from '../../../../home/ui/rooms/piece-grid/piece-grid.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { RoomSwitcherComponent } from '../../../../home/ui/rooms/room-switcher/room-switcher.component';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER, RoomViewComponent, roomLabel, type RoomPress } from '../../../../home/ui/rooms/room-view/room-view.component';
import { WareAislesComponent } from '../../../../home/ui/rooms/ware-aisles/ware-aisles.component';
import { WareBarComponent, type ChosenWare } from '../../../../home/ui/rooms/ware-bar/ware-bar.component';

/** This dialog's own words. */
type Text =
    | 'title' | 'talk' | 'back' | 'desk.keeper' | 'desk.helper' | 'trackRoom' | 'trackedRooms' | 'next' | 'keys' | 'shelves' | 'choose' | 'alikeBack' | 'noneTracked' | 'looksInfo' | 'todayInfo' | 'roomsInfo' | 'roomsOnly' | 'elsewhere' | 'forSale'
    | 'shelf.today' | 'shelf.rooms' | 'shelf.tracked';
const SHELF_TEXTS: Readonly<Record<Shelf, Text>> = { today: 'shelf.today', rooms: 'shelf.rooms', tracked: 'shelf.tracked' };
const DESK_TEXTS: Readonly<Record<Keeper, Text>> = { keeper: 'desk.keeper', helper: 'desk.helper' };
const KEEPERS: readonly Keeper[] = ['keeper', 'helper'];

type Shelf = 'today' | HelperShelf;
/** What Bonsly has; today's shop is Sudowoodo's own. */
const HELPER_SHELVES = ['rooms', 'tracked'] as const;
type HelperShelf = (typeof HELPER_SHELVES)[number];

/** A wall or a floor tried on the room the buyer is in. */
interface Tried {
    readonly kind: 'Wall' | 'Floor';
    readonly id: number;
}

/** A piece is turned to be seen from every side; nothing of it is kept. */
const TURNS: readonly { readonly act: 'turnLeft' | 'turnRight'; readonly icon: HudIconName; readonly label: string }[] = [
    { act: 'turnLeft', icon: 'turn-left', label: 'packRooms.decor.act.turnLeft' },
    { act: 'turnRight', icon: 'turn-right', label: 'packRooms.decor.act.turnRight' },
];

/** A shop's rooms are the pack's own, and nothing in them is changed. */
const UNTOUCHED: PackRoomStageDeps['kept'] = { read: () => null, write: () => undefined };

/**
 * Sudowoodo's Wares, a shop to walk round like any other (owner asks
 * 2026-12-21, 2026-12-22 and 2026-12-24). There is nothing but the shop at
 * first. A piece pressed is taken up to be turned, with a small card that
 * says what it is and sells it. Sudowoodo has the list of today's shop;
 * Bonsly, who helps, has the showrooms and what is tracked. Closing goes
 * one step back, and out of the shop only from the shop itself.
 *
 * One rule says what can be bought: all that stands in the shop today, and
 * the walls and floors, which are tried on the room the buyer is in.
 */
@Component({
    selector: 'app-wares-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        HudIconComponent,
        LibGameButtonDirective,
        LibGameSearchComponent,
        LibInfoTipComponent,
        LibRovingToolbarItemDirective,
        LibToolTipDirective,
        LookPickerComponent,
        PanelSectionComponent,
        PanelSplitComponent,
        PieceGridComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdTabStripComponent,
        RoomIconComponent,
        RoomSwitcherComponent,
        RoomViewComponent,
        WareAislesComponent,
        WareBarComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('title')" size="screen" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>

            @if (!allowed) {
                <p class="note" role="status" data-testid="wares-locked">{{ text('packRooms.locked') }}</p>
            } @else {
                <div class="layout">
                    <app-panel-split place="wares" [shut]="!desk()">
                        <div splitStage class="middle">
                            <app-room-view [name]="label(room())" [keysLabel]="t('next')" [keysText]="t('keys')" [kept]="kept" [quiet]="card() && phone()" (decor)="onDecor($event)" (pressed)="onPress($event)" (entered)="within.set($event)">
                                @if (decor().chosen) {
                                    <div roomViewTools class="acts" role="group" [attr.aria-label]="piece()?.label ?? null">
                                        @for (turn of turns; track turn.act) {
                                            <button
                                                type="button"
                                                libGameBtn
                                                variant="secondary"
                                                libRovingToolbarItem
                                                [attr.data-act]="turn.act"
                                                [attr.aria-label]="text(turn.label)"
                                                [libTooltip]="text(turn.label)"
                                                libTooltipPosition="above"
                                                (click)="view()?.stage?.decorate(turn.act)">
                                                <app-hud-icon [name]="turn.icon" />
                                            </button>
                                        }
                                        @if (action(); as act) {
                                            <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-act="use" [attr.aria-label]="useText(act)" [libTooltip]="useText(act)" libTooltipPosition="above" (click)="usePiece()">
                                                <app-room-icon name="use" />
                                            </button>
                                        }
                                    </div>
                                }
                            </app-room-view>
                            @if (!inShop()) {
                                <app-room-switcher [rooms]="rooms" [selected]="room()" (picked)="enter($event)" />
                            } @else if (!desk()) {
                                <div class="desks" role="group" [attr.aria-label]="t('shelves')">
                                    @for (who of keepers; track who) {
                                        <button type="button" libGameBtn variant="secondary" class="row desk" [attr.data-desk]="who" (click)="talk(who)"><app-room-icon name="talk" />{{ t(deskTexts[who]) }}</button>
                                    }
                                </div>
                            }
                            @if (card()) {
                                <app-ware-bar class="card" [card]="true" [piece]="piece()" [ware]="chosenWare()" [canBuy]="refusal() === null" [notice]="notice()" [failed]="failed()" [purse]="purse()" (bought)="buy()" (alike)="likeIt()" (left)="putBack()" />
                            }
                        </div>
                        <div splitPanel class="panel">
                            <div class="line">
                                <button #back type="button" libGameBtn variant="secondary" class="row" data-testid="wares-back" (click)="stepBack()"><app-hud-icon name="chevron-left" />{{ t('back') }}</button>
                                @if (desk() === 'keeper') {
                                    <button type="button" libGameBtn variant="secondary" class="row end" data-testid="wares-ask" (click)="ask()"><app-room-icon name="talk" />{{ t('talk') }}</button>
                                }
                            </div>
                            @if (desk() === 'helper') {
                                <app-pmd-tab-strip [tabs]="tabs()" [selected]="shelf()" [ariaLabel]="t('desk.helper')" (selectedChange)="open($event)" />
                            }
                            @if (shelf() !== 'tracked') {
                                <lib-game-search class="search" data-testid="wares-search" [label]="text('packRooms.decor.search')" labelHidden [placeholder]="text('packRooms.decor.search')" [clearLabel]="text('packRooms.clearSearch')" [value]="query()" (valueChange)="search($event)" />
                            }
                            @switch (shelf()) {
                                @case ('today') {
                                    <div class="line sale">
                                        <app-room-icon name="buy" /><span role="status" data-testid="wares-about">{{ left() }}</span>
                                        <lib-info-tip [label]="text('packRooms.about', { name: t('shelf.today') })"><p>{{ t('todayInfo') }}</p></lib-info-tip>
                                    </div>
                                    <app-ware-aisles #aisles searchless looks place="today" [query]="query()" (queryChange)="query.set($event)" [catalog]="offered()" [chosen]="piece()?.picture ?? null" [note]="noteFor" (picked)="show($event)">
                                        @if (aisles.open() === 'looks') {
                                            <div class="scroll" appPmdDialogScroll>
                                                <app-panel-section icon="walls" [label]="text('packRooms.home.walls')" [info]="t('looksInfo')">
                                                    <span panelSectionEnd class="price">{{ lookPrice }}</span>
                                                    <app-look-picker kind="Wall" [label]="text('packRooms.home.walls')" [looks]="walls()" [chosen]="triedOf('Wall')" (picked)="tryOn('Wall', $event)" />
                                                </app-panel-section>
                                                <app-panel-section icon="floor" [label]="text('packRooms.home.floor')">
                                                    <span panelSectionEnd class="price">{{ lookPrice }}</span>
                                                    <app-look-picker kind="Floor" [label]="text('packRooms.home.floor')" [looks]="floors()" [chosen]="triedOf('Floor')" (picked)="tryOn('Floor', $event)" />
                                                </app-panel-section>
                                            </div>
                                        }
                                        <button aislesNone type="button" libGameBtn variant="secondary" class="row" data-testid="wares-elsewhere" (click)="open('rooms', true)"><app-room-icon name="view" />{{ t('elsewhere') }}</button>
                                    </app-ware-aisles>
                                }
                                @case ('rooms') {
                                    <div class="line">
                                        <app-room-icon name="view" /><span data-testid="wares-about">{{ t('roomsOnly') }}</span>
                                        <lib-info-tip [label]="text('packRooms.about', { name: t('shelf.rooms') })"><p>{{ t('roomsInfo') }}</p></lib-info-tip>
                                        @if (!like() && roomHere(); as here) {
                                            <button type="button" libGameBtn variant="secondary" class="row end" data-testid="wares-track-room" [attr.aria-pressed]="tracked.hasDesign(here.id)" (click)="trackRoom(here)"><app-room-icon name="track" />{{ t('trackRoom') }}</button>
                                        }
                                    </div>
                                    @if (like()) {
                                        <button type="button" libGameBtn variant="secondary" class="row" data-testid="wares-alike-back" (click)="like.set(null)">
                                            <app-hud-icon name="chevron-left" /> {{ t('alikeBack') }}
                                        </button>
                                        <app-piece-grid [pieces]="listed()" [chosen]="piece()?.picture ?? null" [note]="noteFor" [later]="isLater" (picked)="show($event)" />
                                    } @else {
                                        <app-ware-aisles searchless place="rooms" [here]="listed()" [query]="query()" (queryChange)="query.set($event)" [catalog]="catalog() ?? []" [chosen]="piece()?.picture ?? null" [note]="noteFor" [later]="isLater" (picked)="show($event)" />
                                    }
                                }
                                @default {
                                    @if (designs().length) {
                                        <div class="designs" role="group" [attr.aria-label]="t('trackedRooms')" appPmdDialogScroll>
                                            @for (each of designs(); track each.id) {
                                                <button type="button" libGameBtn variant="secondary" class="row" [attr.data-design]="each.id" [attr.aria-pressed]="design() === each.id" (click)="design.set(design() === each.id ? null : each.id)">{{ each.text }}</button>
                                            }
                                        </div>
                                    }
                                    @if (listed().length) {
                                        <app-piece-grid place="tracked" [pieces]="listed()" [chosen]="piece()?.picture ?? null" [note]="noteFor" [later]="isLater" (picked)="show($event)" />
                                    } @else {
                                        <p class="note" role="status">{{ t('noneTracked') }}</p>
                                    }
                                }
                            }
                        </div>
                    </app-panel-split>
                    @if (desk()) {
                    <app-ware-bar [piece]="piece()" [ware]="chosenWare()" [canBuy]="refusal() === null" [hint]="note()" [notice]="notice()" [failed]="failed()" [purse]="purse()" (bought)="buy()" (alike)="likeIt()" />
                    }
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .layout { display: flex; flex-direction: column; gap: var(--ui-space-2); height: 100%; min-height: 0; }
            .middle { flex: 1 1 auto; position: relative; display: flex; min-width: 0; min-height: 0; }
            .panel { flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--ui-space-2); min-width: 0; min-height: 0; }
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { .panel { flex: none; } }
            .search { display: flex; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .row { display: flex; align-items: center; justify-content: center; gap: 6px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; --room-icon-size: 15px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            .desks { position: absolute; top: var(--ui-space-3); left: var(--ui-space-3); display: flex; flex-direction: column; align-items: flex-start; gap: 4px; }
            .desk { background-color: rgb(8 14 34 / 0.88); }
            /* Under the piece that was taken up, and clear of the row of buttons along the foot. */
            .card { position: absolute; z-index: 3; right: var(--ui-space-3); bottom: calc(var(--ui-target-min) * 2 + 16px); width: min(46%, 420px); }
            @media (max-aspect-ratio: 1/1) { .card { left: var(--ui-space-3); width: auto; } }
            .line { display: flex; align-items: center; gap: 5px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .end { margin-inline-start: auto; }
            .line { min-height: var(--ui-target-min); }
            .sale { color: var(--pmd-ok); }
            .scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            .designs { flex: 0 1 auto; max-height: 40%; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
            /* The chosen piece's own, apart from the camera's. */
            .acts { display: flex; gap: 3px; margin-inline-end: 4px; padding-inline-end: 7px; border-inline-end: 1px solid rgb(255 215 106 / 0.6); }
            .price { color: var(--pmd-gold); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
        `,
    ],
})
export class WaresShopDialogComponent {
    private readonly leftOff = inject(LeftOffService);
    private readonly loadPieces = inject(PACK_ROOM_CATALOG_LOADER);
    private readonly loadLooks = inject(HOME_LOOKS_LOADER);
    private readonly translations = inject(TranslationService);
    /** Whoever of the party is in the same room is seen here, with what they open, light and turn. */
    private readonly together = inject(RoomSyncService);
    private readonly leaving = inject(DestroyRef);

    private readonly dialogs = inject(DialogService);
    private readonly injector = inject(Injector);
    protected readonly phone = inject(PmdPointerMediaService).phone;

    private readonly homes = inject(PackHomeService);
    private readonly crashes = inject(CrashReportService);
    private readonly save = inject(SaveService);
    private readonly money = toSignal(this.save.profileChanges().pipe(map(({ money }) => money)));

    protected readonly allowed = packsOn();
    protected readonly kept = UNTOUCHED;
    protected readonly turns = TURNS;
    private readonly counter = inject(WaresStockService);
    protected readonly today = inject(WaresTodayService);
    protected readonly tracked = inject(WaresTrackedService);
    protected readonly tabs = computed<readonly PmdTab<Shelf>[]>(() => {
        const marked = this.wanted();
        const badges: Partial<Record<Shelf, number>> = { tracked: marked.length || undefined };
        return HELPER_SHELVES.map(key => ({ key, label: this.t(SHELF_TEXTS[key]), badge: badges[key] }));
    });
    /** The rooms to look round one by one. */
    protected readonly rooms = WARES_ROOMS;
    /** The shop as it stands today. */
    private readonly shop = computed(() => shopFloor(this.today.rooms()));

    protected readonly keepers = KEEPERS;
    protected readonly deskTexts = DESK_TEXTS;
    /** Who the buyer talks to, whose list is beside the shop; null while they walk round. */
    protected readonly desk = signal<Keeper | null>(null);
    protected readonly shelf = signal<Shelf>('today');
    protected readonly room = signal<PackRoomSet>(this.shop());
    /** What was taken up is told on a card over the picture. */
    protected readonly card = computed(() => !this.desk() && this.chosenWare() !== null);
    /** The piece others like it are listed for, in place of the departments. */
    protected readonly like = signal<CatalogPiece | null>(null);
    protected readonly inShop = computed(() => !!this.room().parts[0].stock);
    protected readonly query = signal('');
    protected readonly tried = signal<Tried | null>(null);
    /** The floor as the buyer has papered it; gone once they leave it. */
    private papered: PackRoomSet | null = null;
    private readonly looks = signal<HomeLooks>(NO_LOOKS);
    protected readonly walls = computed(() => this.looks().walls.map(({ file }, i) => ({ id: file, name: this.nth('wall', i) })));
    protected readonly floors = computed(() => this.looks().floors.map(({ file }, i) => ({ id: file, name: this.nth('floor', i) })));
    protected readonly offered = computed(() => (this.catalog() ?? []).filter(piece => this.today.isOnSaleToday(piece)));
    /** Until the shop has other things. */
    protected readonly left = signal('');
    /** Counts what was used: a lamp switched on offers Light off next. */
    private readonly used = signal(0);
    protected readonly action = computed(() => {
        this.used();
        const { piece } = this.decor();
        return piece ? this.view()?.stage?.actionOf(piece.id) ?? null : null;
    });
    protected readonly decor = signal<DecorState>(DECOR_IDLE);
    protected readonly catalog = signal<readonly CatalogPiece[] | null>(null);
    /** The room of the shop the buyer is in. */
    protected readonly within = signal<number | null>(null);
    /** The files whose furniture is on show here: the room's, or in the hall the whole floor's. */
    protected readonly files = computed(() => {
        const [{ file, stock }] = this.room().parts;
        const here = stock?.[this.within() ?? 0];
        return here ? [here] : stock ? Object.values(stock) : [file];
    });
    /** What the player is after, of what is sold. */
    private readonly wanted = computed(() => (this.catalog() ?? []).filter(piece => !piece.repeat && this.tracked.wants(piece)));
    protected readonly piece = computed(() => {
        const { piece } = this.decor();
        return piece ? catalogEntry(this.catalog() ?? [], piece) ?? null : null;
    });
    protected readonly listed = computed<readonly CatalogPiece[]>(() => {
        const catalog = this.catalog() ?? [];
        switch (this.shelf()) {
            case 'today': return this.offered();
            // What the player is after comes first.
            case 'rooms': {
                const like = this.like();
                if (like) return alike(catalog, like);
                return this.files().flatMap(file => sameRoom(catalog, file)).sort((a, b) => Number(this.tracked.wants(b)) - Number(this.tracked.wants(a)));
            }
            case 'tracked': return this.designs().find(({ id }) => id === this.design())?.pieces ?? this.wanted();
        }
    });
    /** Under a piece in the lists: its price where it can be bought, else in how many days; a prize never can, nor what is only made. */
    protected readonly noteFor = (piece: CatalogPiece): string =>
        this.today.neverSold(wareId(piece)) ?? (this.today.isOnSaleToday(piece) ? warePrice(piece).toLocaleString(documentLocale()) : this.text('packRooms.wares.inDays', { days: this.today.daysUntil(piece) ?? '' }));
    protected readonly isLater = (piece: CatalogPiece): boolean => !this.today.isOnSaleToday(piece);
    protected readonly note = computed(() => {
        const catalog = this.catalog();
        if (catalog && !catalog.length) return this.text('packRooms.status.unreachable', { url: PACK_ROOM_LOCAL_GAME });
        return this.t('choose');
    });

    protected readonly view = viewChild(RoomViewComponent);
    private destroyed = false;
    protected readonly lookPrice = this.cost(BALANCE.wallpaperPrice);
    /** What Buy would buy: the chosen piece, or the wall or floor tried on. */
    private readonly ware = computed(() => {
        const piece = this.piece();
        if (piece) return { id: wareId(piece), name: piece.label, price: warePrice(piece), closed: this.today.whyNot(piece) };
        const look = this.tried();
        if (!look) return null;
        const id = lookWare(look.kind, look.id);
        // One roll papers every room.
        const closed = this.homes.owned()[id] ? this.text('packRooms.wares.whyNot.owned') : null;
        return { id, name: this.lookName(look), price: BALANCE.wallpaperPrice, closed };
    });
    private readonly buying = signal(false);
    protected readonly notice = signal('');
    /** What was not bought is not said in the color of what was. */
    protected readonly failed = signal(false);
    protected readonly purse = computed(() => {
        const money = this.money();
        return money === undefined ? '' : this.text('packRooms.wares.money', { money: money.toLocaleString(documentLocale()) });
    });
    /** Why Buy buys nothing now, in words; null when it does. */
    protected readonly refusal = computed(() => {
        const ware = this.ware();
        const money = this.money();
        if (!ware || money === undefined || this.buying()) return '';
        if (ware.closed) return ware.closed;
        if (this.homes.fullFor(ware.id)) return this.text('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares.toLocaleString(documentLocale()) });
        return money < ware.price ? this.text('packRooms.wares.whyNot.money', { short: (ware.price - money).toLocaleString(documentLocale()) }) : null;
    });

    /** What the foot of the shop says of the chosen thing. */
    protected readonly chosenWare = computed<ChosenWare | null>(() => {
        const ware = this.ware();
        if (!ware) return null;
        const piece = this.piece();
        const refusal = this.refusal();
        return { name: ware.name, price: this.today.neverSold(ware.id) ?? this.cost(ware.price), details: piece ? this.detailsOf(piece).join(' · ') : this.t('looksInfo'), onSale: refusal === null, state: refusal ?? this.t('forSale') };
    });

    constructor() {
        inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
        if (!this.allowed) return;
        this.today.start();
        // Another day, or the server's own day once it answers: the shop has other rooms.
        effect(() => {
            const shop = this.shop();
            untracked(() => this.view() && this.inShop() && shop.id !== this.room().id && void this.enter(shop));
        });
        this.homes.load().catch(this.crashes.reportRejection('WaresShop.home'));
        afterNextRender(() => {
            void this.enter(this.room());
            void this.loadPieces().catch(() => []).then(pieces => this.destroyed || this.stock(pieces.filter(({ file }) => waresRoom(file))));
            void this.loadLooks().then(looks => !this.destroyed && this.looks.set(looks), () => undefined);
        });
        const tick = setInterval(() => this.countDown(), 30_000);
        inject(DestroyRef).onDestroy(() => clearInterval(tick));
        this.countDown();
    }

    protected useText(act: string): string {
        return this.text(`packRooms.menu.act.${act}`);
    }

    protected text(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected t(key: Text): string {
        return this.translations.instant(`packRooms.wares.${key}`) as string;
    }

    protected label(set: PackRoomSet): string {
        return roomLabel((key, params) => this.text(key, params), set);
    }

    /** The name of the room a piece is of the set of. */
    protected roomOf({ file }: CatalogPiece): string {
        const set = waresRoom(file);
        return set ? this.label(set) : '';
    }

    /** The set it is of and its size; and the room it is wanted for, if that is tracked. */
    protected detailsOf(piece: CatalogPiece): string[] {
        const design = this.tracked.designOf(piece);
        const set = design === null ? undefined : [...WARES_ROOMS, ...DESIGN_ROOMS, BIG_HOME].find(({ id }) => id === design);
        const have = this.homes.owned()[wareId(piece)] ?? 0;
        return [`${this.roomOf(piece)} · ${this.sizeOf(piece)}`, ...(have ? [this.text('packRooms.wares.have', { count: have })] : []), ...(set ? [this.text('packRooms.wares.forDesign', { room: this.label(set) })] : [])];
    }

    protected async buy(): Promise<void> {
        const ware = this.ware();
        if (!ware || this.refusal() !== null) return;
        this.buying.set(true);
        this.notice.set('');
        this.failed.set(true);
        try {
            // Before any Poké moves, as at the counter: only the server's yes sells.
            const verdict = await this.counter.check({ dayKey: this.today.day(), itemKey: ware.id, qty: 1, buyPrice: ware.price });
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

    /** The tracked rooms, and how much of each is for sale today. */
    protected readonly designs = computed(() => {
        const catalog = this.catalog() ?? [];
        return this.tracked.designs().flatMap(({ id, wares }) => {
            const set = [...WARES_ROOMS, ...DESIGN_ROOMS, BIG_HOME].find(room => room.id === id);
            const of = new Set(wares);
            const pieces = catalog.filter(piece => !piece.repeat && of.has(wareId(piece)));
            const today = pieces.filter(piece => this.today.isOnSaleToday(piece)).length;
            return set ? [{ id, pieces, text: this.text('packRooms.wares.designToday', { room: this.label(set), today, total: pieces.length }) }] : [];
        });
    });
    /** The one tracked room whose pieces are listed, in place of all that is tracked. */
    protected readonly design = signal<string | null>(null);

    /** The room the buyer is in, which may be tracked whole. */
    protected readonly roomHere = computed(() => {
        const files = this.files();
        return files.length === 1 ? waresRoom(files[0]) ?? null : null;
    });

    protected trackRoom({ id, parts: [{ file }] }: PackRoomSet): void {
        this.tracked.toggleDesign(id, sameRoom(this.catalog() ?? [], file));
    }

    private cost(price: number): string {
        return this.text('packRooms.wares.price', { price: price.toLocaleString(documentLocale()) });
    }

    private nth(kind: 'wall' | 'floor', index: number): string {
        return this.text(`packRooms.home.nth.${kind}`, { number: index + 1 });
    }

    protected lookName({ kind, id }: Tried): string {
        return (kind === 'Wall' ? this.walls() : this.floors()).find(look => look.id === id)?.name ?? '';
    }

    protected triedOf(kind: Tried['kind']): number | null {
        const tried = this.tried();
        return tried?.kind === kind ? tried.id : null;
    }

    private countDown(): void {
        const minutes = Math.ceil(this.today.secondsLeft() / 60);
        this.left.set(this.text('packRooms.wares.left', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }));
    }

    protected sizeOf({ size }: CatalogPiece): string {
        const [w, d, h] = size.map(side => side.toFixed(side < 0.095 ? 2 : 1));
        return this.text('packRooms.decor.size', { w, d, h });
    }

    private stock(pieces: readonly CatalogPiece[]): void {
        this.catalog.set(pieces);
        this.view()?.stage?.setPrices(this.tagOf, this.tags());
    }

    private tags(): Readonly<Record<Keeper, string>> {
        return { keeper: this.t(DESK_TEXTS.keeper), helper: this.t(DESK_TEXTS.helper) };
    }

    private readonly tagOf = (file: number, name: string): string | null => {
        const ware = catalogEntry(this.catalog() ?? [], { file, name });
        // A tag means it can be bought.
        return ware && this.today.isOnSaleToday(ware) ? this.cost(warePrice(ware)) : null;
    };

    protected onDecor(state: DecorState): void {
        if (state.piece?.id !== this.decor().piece?.id) {
            this.notice.set('');
            this.failed.set(false);
        }
        this.decor.set(state);
        if (state.chosen) this.tried.set(null);
    }

    protected onPress({ spot }: RoomPress): void {
        if (spot?.kind === 'keeper') this.talk(spot.who);
    }

    private readonly back = viewChild<string, ElementRef<HTMLElement>>('back', { read: ElementRef });

    /** Sudowoodo or Bonsly is talked to: their list opens beside the shop, and has the keys. */
    protected talk(who: Keeper): void {
        this.open(who === 'keeper' ? 'today' : this.leftOff.get<HelperShelf>('shelf', 'rooms'));
        afterNextRender(() => this.back()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
    }

    /** What was taken up goes back where it stands. */
    protected putBack(): void {
        this.view()?.stage?.choosePiece(null);
        this.tried.set(null);
        this.view()?.focusKeys();
    }

    /** From a list or a showroom, back to walking round the shop; answers whether there was anything to leave. */
    protected stepBack(): boolean {
        if (!this.desk() && this.inShop()) return false;
        this.desk.set(null);
        this.like.set(null);
        this.query.set('');
        if (!this.inShop()) void this.enter(this.shop());
        this.view()?.focusKeys();
        return true;
    }

    /** The dialog's close check: what is open is closed first, and the shop left only from the shop itself. */
    mayClose(): boolean {
        if (this.destroyed || !this.allowed) return true;
        if (this.card()) {
            this.putBack();
            return false;
        }
        return !this.stepBack();
    }

    protected usePiece(): void {
        const { piece } = this.decor();
        if (!this.action()) return;
        this.view()?.focusKeys();
        if (piece) this.view()?.stage?.usePiece(piece.id);
        this.used.update(count => count + 1);
    }

    /** Open a tab: the shop, or the rooms to look round, which the picture then shows. */
    protected open(shelf: Shelf, searching = false): void {
        const query = this.query();
        this.shelf.set(shelf);
        this.desk.set(shelf === 'today' ? 'keeper' : 'helper');
        if (shelf !== 'today') this.leftOff.set('shelf', shelf);
        this.query.set(searching ? query : '');
        if (shelf === 'today' && !this.inShop()) void this.enter(this.shop());
        if (shelf === 'rooms' && this.inShop()) void this.enter(this.lastRoom());
    }

    protected search(query: string): void {
        this.query.set(query);
        if (query) this.like.set(null);
    }

    protected likeIt(): void {
        this.like.set(this.piece());
        this.query.set('');
        this.shelf.set('rooms');
        this.desk.set('helper');
        this.leftOff.set('shelf', 'rooms');
    }

    private lastRoom(): PackRoomSet {
        return WARES_ROOMS.find(({ id }) => id === this.leftOff.get('shop-room', '')) ?? WARES_ROOMS[0];
    }

    /** Paper the room of the shop the buyer is in, the hall from anywhere else. */
    protected async tryOn(kind: Tried['kind'], id: number | string): Promise<void> {
        if (typeof id !== 'number') return;
        if (!this.inShop() && !(await this.enter(this.shop()))) return;
        const set = this.papered ?? this.room();
        const stage = this.view()?.stage;
        const plan = planOf(set);
        if (!stage || !plan) return;
        const room = this.within() ?? 1;
        const next = kind === 'Wall' ? paint(plan, room, 'all', id) : changeRoom(plan, room, { floor: id });
        const papered: PackRoomSet = { ...set, parts: [{ ...set.parts[0], ...homePart(next) }] };
        stage.choosePiece(null);
        this.tried.set({ kind, id });
        if (await stage.reshape(papered, pieces => pieces)) this.papered = papered;
    }

    /** Sudowoodo's own counter: the emotes, the faces and the outfits. */
    protected async ask(): Promise<void> {
        const { KecleonShopDialogComponent } = await import('../kecleon-shop-dialog/kecleon-shop-dialog.component');
        if (!this.destroyed) this.dialogs.open(KecleonShopDialogComponent, { data: { kind: 'wares', tab: 'emotes' } });
    }

    /** Show a piece where it belongs: chosen, in the room it is of the set of. */
    protected async show(piece: CatalogPiece): Promise<void> {
        const set = waresRoom(piece.file);
        if (!set) return;
        // From the shop's list and the tracked ones, what is for sale is shown where it is sold.
        const sold = this.shelf() !== 'rooms' && this.today.isOnSaleToday(piece);
        const here = this.inShop() ? sold : set === this.room();
        if (sold && !this.inShop() && (await this.enter(this.shop())) && this.view()?.stage?.showPiece(piece.file, piece.name)) return;
        if (here && this.view()?.stage?.showPiece(piece.file, piece.name)) return;
        // What found no place on the shop's floor is still in its own room.
        if (await this.enter(set)) this.view()?.stage?.showPiece(piece.file, piece.name);
    }

    protected enter(set: PackRoomSet): Promise<boolean> {
        this.room.set(set);
        if (!set.parts[0].stock) this.leftOff.set('shop-room', set.id);
        this.within.set(null);
        this.tried.set(null);
        this.papered = null;
        const view = this.view();
        const shown = view?.show(set, stage => {
            this.leaving.onDestroy(this.together.attach(stage));
            stage.setBrowsing(true);
            this.save.getTownLook().then(({ look }) => {
                if (look) stage.setBodies({ species: look.species, variant: spriteVariantFor(look, 'held-stone') }, []);
            }, this.crashes.reportRejection('WaresShop.leader'));
            stage.setPrices(this.tagOf, this.tags());
        }) ?? Promise.resolve(false);
        // A shop is walked round; a room alone is seen whole.
        return shown.then(done => {
            if (done) view?.stage?.setFollow(!!set.parts[0].stock);
            return done;
        });
    }
}

/** How the shop is opened, wherever from: it says itself when it may be closed. */
export const WARES_SHOP_DIALOG = {
    closePredicate: (_result: unknown, _config: unknown, instance: unknown): boolean => !(instance instanceof WaresShopDialogComponent) || instance.mayClose(),
};
