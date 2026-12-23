import { ChangeDetectionStrategy, Component, DestroyRef, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameSearchComponent,
    LibInfoTipComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { NO_LOOKS, type HomeLooks } from '../../../../home/view-3d/rooms/home-looks';
import { changeRoom, homePart, paint } from '../../../../home/view-3d/rooms/home-plan';
import { BIG_HOME, DESIGN_ROOMS, PACK_ROOM_LOCAL_GAME, planOf, type PackRoomAction, type PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import { DECOR_IDLE, catalogEntry, type CatalogPiece, type DecorState } from '../../../../home/view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../../home/view-3d/rooms/pack-room-stage';
import { SHOP_FLOORS, WARES_ROOMS, alike, sameRoom, wareId, warePrice, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { PACK_HOME_MOST, lookWare } from '../../../../home/view-3d/rooms/pack-home';
import { LeftOffService } from '../../../../home/services/left-off.service';
import { RoomSyncService } from '../../../../home/services/room-sync.service';
import { WaresTrackedService } from '../../../../home/services/wares-tracked.service';
import { LookPickerComponent } from '../../../../home/ui/rooms/look-picker/look-picker.component';
import { PanelSectionComponent } from '../../../../home/ui/rooms/panel-section/panel-section.component';
import { PieceCardComponent } from '../../../../home/ui/rooms/piece-card/piece-card.component';
import { PieceGridComponent } from '../../../../home/ui/rooms/piece-grid/piece-grid.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { RoomSwitcherComponent } from '../../../../home/ui/rooms/room-switcher/room-switcher.component';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER, RoomViewComponent, roomLabel, type RoomPress } from '../../../../home/ui/rooms/room-view/room-view.component';
import { WareAislesComponent } from '../../../../home/ui/rooms/ware-aisles/ware-aisles.component';

/** This dialog's own words. */
type Text =
    | 'title' | 'talk' | 'trackRoom' | 'trackedRooms' | 'next' | 'keys' | 'details' | 'shelves' | 'choose' | 'closer' | 'alike' | 'alikeBack' | 'noneTracked' | 'back' | 'buy' | 'furniture' | 'looks' | 'looksInfo' | 'todayInfo'
    | 'shelf.today' | 'shelf.room' | 'shelf.all' | 'shelf.tracked';
const SHELF_TEXTS: Readonly<Record<Shelf, Text>> = { today: 'shelf.today', room: 'shelf.room', all: 'shelf.all', tracked: 'shelf.tracked' };

const SHELVES = ['today', 'room', 'all', 'tracked'] as const;
type Shelf = (typeof SHELVES)[number];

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
 * Sudowoodo's Wares to walk round (owner ask 2026-12-21):
 * how the furniture pack would be sold. A buyer walks round the furnished
 * rooms and chooses anything in one to see its name, its size, the set it is
 * of and its price, to turn it and to use it; any piece found another way,
 * in its department, by name, among today's or the tracked ones, is shown in
 * its own room. Wallpaper and floors are tried on the room the buyer is in.
 * Nothing is bought here: the shop itself comes with the packs.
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
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        LibToolTipDirective,
        LookPickerComponent,
        PanelSectionComponent,
        PieceCardComponent,
        PieceGridComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdTabStripComponent,
        RoomIconComponent,
        RoomSwitcherComponent,
        RoomViewComponent,
        WareAislesComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('title')" size="screen" scroll="child">
            <h2 class="title" pmdDialogHeader>{{ t('title') }}</h2>

            @if (!allowed) {
                <p class="note" role="status" data-testid="wares-locked">{{ text('packRooms.locked') }}</p>
            } @else {
                <div class="layout" [class.folded]="!panel()">
                    <div class="middle">
                        <app-room-view [name]="label(room())" [keysLabel]="t('next')" [keysText]="t('keys')" [kept]="kept" (decor)="onDecor($event)" (pressed)="onPress($event)" (entered)="within.set($event)">
                            @if (decor().chosen) {
                                <div roomViewFloat class="float">
                                    @if (piece(); as chosen) {
                                        <p class="chip" data-testid="wares-tag"><strong>{{ chosen.label }}</strong> {{ price(chosen) }}</p>
                                    }
                                    <div class="acts turns" libRovingToolbar [attr.aria-label]="text('packRooms.decor.pieceActs', { name: piece()?.label ?? '' })">
                                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-act="use" [attr.aria-label]="useText(action())" [libTooltip]="useText(action())" libTooltipPosition="above" [attr.aria-disabled]="!action() || null" (click)="usePiece()">
                                            <app-room-icon name="use" />
                                        </button>
                                        @for (turn of turns; track turn.act) {
                                            <button
                                                type="button"
                                                libGameBtn
                                                variant="secondary"
                                                libRovingToolbarItem
                                                [attr.data-act]="turn.act"
                                                [attr.aria-label]="text(turn.label)"
                                                (click)="view()?.stage?.decorate(turn.act)">
                                                <app-hud-icon [name]="turn.icon" />
                                            </button>
                                        }
                                    </div>
                                </div>
                            }
                        </app-room-view>
                        <app-room-switcher [rooms]="rooms" [selected]="room()" (picked)="enter($event)" />
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="fold"
                            data-testid="preview-panel"
                            [attr.aria-expanded]="panel()"
                            [attr.aria-label]="text(panel() ? 'packRooms.panel.hide' : 'packRooms.panel.show')"
                            (click)="panel.set(!panel())">
                            <app-hud-icon [name]="panel() ? 'chevron-right' : 'chevron-left'" />
                        </button>
                    </div>

                    @if (panel()) {
                        <div class="panel">
                            <div class="beside">
                            @if (!inShop()) {
                                <button type="button" libGameBtn class="row" data-testid="wares-back" (click)="enter(floor())"><app-room-icon name="shop" />{{ t('back') }}</button>
                            } @else {
                                <button type="button" libGameBtn variant="secondary" class="row" data-testid="wares-ask" (click)="ask()"><app-room-icon name="talk" />{{ t('talk') }}</button>
                            }
                            <lib-game-search class="search" data-testid="wares-search" [label]="text('packRooms.decor.search')" labelHidden [placeholder]="text('packRooms.decor.search')" [clearLabel]="text('packRooms.clearSearch')" [value]="query()" (valueChange)="search($event)" />
                            </div>
                            <div role="group" [attr.aria-label]="t('details')" data-testid="wares-card">
                                @if (piece(); as chosen) {
                                    <app-piece-card [piece]="chosen" [name]="chosen.label" [price]="price(chosen)" [details]="detailsOf(chosen)">
                                        <button type="button" libGameBtn data-testid="wares-buy" [attr.aria-disabled]="refusal() !== null || null" [libTooltip]="refusal() ?? ''" (click)="buy()"><app-room-icon name="buy" />{{ t('buy') }}</button>
                                        <button type="button" libGameBtn variant="secondary" data-testid="wares-closer" [attr.aria-label]="t('closer')" [libTooltip]="t('closer')" (click)="show(chosen)"><app-room-icon name="view" /></button>
                                        <button type="button" libGameBtn variant="secondary" data-testid="wares-alike" (click)="likeIt(chosen)">{{ t('alike') }}</button>
                                    </app-piece-card>
                                } @else if (tried(); as look) {
                                    <app-piece-card [name]="lookName(look)" [price]="lookPrice" [details]="[t('looksInfo')]">
                                        <button type="button" libGameBtn data-testid="wares-buy" [attr.aria-disabled]="refusal() !== null || null" [libTooltip]="refusal() ?? ''" (click)="buy()"><app-room-icon name="buy" />{{ t('buy') }}</button>
                                    </app-piece-card>
                                } @else {
                                    <app-piece-card [name]="''" [hint]="note()" />
                                }
                                <p class="note purse" data-testid="wares-money"><span>{{ purse() }}</span> <span role="status" data-testid="wares-notice">{{ notice() }}</span></p>
                            </div>
                            <app-pmd-tab-strip [tabs]="tabs()" [selected]="shelf()" [ariaLabel]="t('shelves')" (selectedChange)="open($event)" />
                            <div class="tab">
                                @switch (shelf()) {
                                    @case ('today') {
                                        <div class="beside">
                                        <div class="line">
                                            <app-room-icon name="today" /><span role="status">{{ left() }}</span>
                                            <lib-info-tip [label]="text('packRooms.about', { name: t('shelf.today') })"><p>{{ t('todayInfo') }}</p></lib-info-tip>
                                        </div>
                                        @if (featured(); as set) {
                                            <button type="button" libGameBtn variant="secondary" class="row small" data-testid="wares-featured" (click)="enter(set)">{{ text('packRooms.wares.featured', { room: label(set) }) }}</button>
                                        }
                                        </div>
                                        <app-ware-aisles searchless place="today" [catalog]="offered()" [chosen]="piece()?.picture ?? null" [note]="noteFor" (picked)="show($event)" />
                                    }
                                    @case ('all') {
                                        @if (like()) {
                                            <button type="button" libGameBtn variant="secondary" class="row small" data-testid="wares-alike-back" (click)="like.set(null)">
                                                <app-hud-icon name="chevron-left" /> {{ t('alikeBack') }}
                                            </button>
                                            <app-piece-grid [pieces]="listed()" [chosen]="piece()?.picture ?? null" [note]="noteFor" (picked)="show($event)" />
                                        } @else {
                                            <div class="two" role="group" [attr.aria-label]="t('shelves')">
                                                <button type="button" libGameBtn variant="secondary" data-testid="wares-furniture" [attr.aria-pressed]="!papering()" (click)="papering.set(false)"><app-room-icon name="sofa" />{{ t('furniture') }}</button>
                                                <button type="button" libGameBtn variant="secondary" data-testid="wares-looks" [attr.aria-pressed]="papering()" (click)="papering.set(true)"><app-room-icon name="paint" />{{ t('looks') }}</button>
                                            </div>
                                            @if (papering()) {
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
                                            } @else {
                                                <app-ware-aisles searchless place="all" [query]="query()" [catalog]="catalog() ?? []" [chosen]="piece()?.picture ?? null" [note]="noteFor" (picked)="show($event)" />
                                            }
                                        }
                                    }
                                    @default {
                                        @if (shelf() === 'room' && roomHere(); as here) {
                                            <button type="button" libGameBtn variant="secondary" class="row small" data-testid="wares-track-room" [attr.aria-pressed]="tracked.hasDesign(here.id)" (click)="trackRoom(here)"><app-room-icon name="track" />{{ t('trackRoom') }}</button>
                                        }
                                        @if (shelf() === 'tracked' && designs().length) {
                                            <div class="designs" role="group" [attr.aria-label]="t('trackedRooms')" appPmdDialogScroll>
                                                @for (each of designs(); track each.id) {
                                                    <button type="button" libGameBtn variant="secondary" class="row small" [attr.data-design]="each.id" [attr.aria-pressed]="design() === each.id" (click)="design.set(design() === each.id ? null : each.id)">{{ each.text }}</button>
                                                }
                                            </div>
                                        }
                                        @if (shelf() === 'tracked' && !listed().length) {
                                            <p class="note" role="status">{{ t('noneTracked') }}</p>
                                        } @else {
                                            <app-piece-grid [place]="shelf()" [pieces]="listed()" [chosen]="piece()?.picture ?? null" [note]="noteFor" (picked)="show($event)" />
                                        }
                                    }
                                }
                            </div>
                        </div>
                    }
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            :host { display: block; }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .layout { display: flex; gap: var(--ui-space-3); height: 100%; min-height: 0; }
            .middle { flex: 1 1 auto; position: relative; display: flex; min-width: 0; min-height: 0; }
            .fold { position: absolute; top: var(--ui-space-3); right: var(--ui-space-3); --hud-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); background-color: rgb(8 14 34 / 0.88); }
            .panel { overflow-y: auto; flex: 0 0 240px; display: flex; flex-direction: column; gap: var(--ui-space-2); min-width: 0; min-height: 0; }
            .tab { flex: 1 0 130px; min-height: 0; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            .search { display: flex; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .beside { display: contents; }
            .row { display: flex; align-items: center; justify-content: center; gap: 6px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; --room-icon-size: 15px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            .small { font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); }
            .line { display: flex; align-items: center; gap: 5px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .two { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; flex: none; --lib-game-btn-padding: 3px 5px; --lib-game-btn-min-height: var(--ui-target-min); }
            .two button { display: flex; align-items: center; justify-content: center; gap: 5px; font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            .designs { flex: 0 1 auto; max-height: 40%; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
            .chip { margin: 0; padding: 2px 8px; border-radius: var(--ui-radius-sm); background: rgb(8 14 34 / 0.88); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .float { display: flex; flex-direction: column; align-items: center; gap: 3px; }
            .acts { box-sizing: border-box; padding: 3px; border-radius: var(--ui-radius-md); background: rgb(8 14 34 / 0.88); pointer-events: auto; --hud-icon-size: var(--ui-icon-md); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            .turns { display: flex; gap: 3px; }
            .purse { display: flex; flex-wrap: wrap; gap: 0 var(--ui-space-3); margin-top: 3px; }
            .price { color: var(--pmd-gold); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
            @media (max-aspect-ratio: 1/1) {
                .layout { flex-direction: column; }
                .middle { flex: 1 1 46%; }
                .panel { flex: 1 1 54%; }
                /* Two rows on one line, and room for the list before the panel scrolls. */
                .beside { display: flex; align-items: center; gap: var(--ui-space-2); flex: none; }
                .beside .search, .beside .line { flex: 1 1 0; min-width: 0; }
                .tab { flex-basis: 230px; }
                .folded .panel { display: none; }
            }
            /* A phone held sideways: a wider panel, two rows on one line, so the goods show. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) {
                .panel { flex-basis: 46%; gap: 4px; }
                .beside { display: flex; align-items: center; gap: 4px; flex: none; }
                .beside > * { flex: 1 1 0; min-width: 0; }
                .tab { flex-basis: 230px; gap: 4px; }
            }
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

    private readonly homes = inject(PackHomeService);
    private readonly crashes = inject(CrashReportService);
    private readonly save = inject(SaveService);
    private readonly money = toSignal(this.save.profileChanges().pipe(map(({ money }) => money)));

    protected readonly allowed = packsOn();
    protected readonly kept = UNTOUCHED;
    protected readonly turns = TURNS;
    protected readonly panel = signal(true);
    protected readonly tabs = computed<readonly PmdTab<Shelf>[]>(() => {
        const marked = this.wanted();
        const here = marked.filter(({ file }) => this.files().includes(file)).length;
        const badges: Partial<Record<Shelf, number>> = { tracked: marked.length || undefined, room: here || undefined, today: marked.filter(piece => this.today.isOnSaleToday(piece)).length || undefined };
        return SHELVES.map(key => ({ key, label: this.t(SHELF_TEXTS[key]), badge: badges[key] }));
    });
    /** The shop's floors to walk round, then every room alone. */
    protected readonly rooms = [...SHOP_FLOORS, ...WARES_ROOMS];

    protected readonly room = signal<PackRoomSet>(this.rooms.find(({ id }) => id === this.leftOff.get('shop-room', '')) ?? SHOP_FLOORS[0]);
    protected readonly shelf = signal<Shelf>(this.leftOff.get<Shelf>('shelf', 'today'));
    /** The piece others like it are listed for, in place of the departments. */
    protected readonly like = signal<CatalogPiece | null>(null);
    protected readonly tracked = inject(WaresTrackedService);
    protected readonly today = inject(WaresTodayService);
    /** The floor of the shop to go back to from a room alone. */
    protected readonly floor = signal<PackRoomSet>(SHOP_FLOORS[0]);
    protected readonly inShop = computed(() => !!this.room().parts[0].stock);
    protected readonly query = signal('');
    /** Walls and floors are listed, in place of the furniture. */
    protected readonly papering = signal(false);
    protected readonly tried = signal<Tried | null>(null);
    /** The floor as the buyer has papered it; gone once they leave it. */
    private papered: PackRoomSet | null = null;
    private readonly looks = signal<HomeLooks>(NO_LOOKS);
    protected readonly walls = computed(() => this.looks().walls.map(({ file }, i) => ({ id: file, name: this.nth('wall', i) })));
    protected readonly floors = computed(() => this.looks().floors.map(({ file }, i) => ({ id: file, name: this.nth('floor', i) })));
    protected readonly offered = computed(() => (this.catalog() ?? []).filter(piece => this.today.isOnSaleToday(piece)));
    protected readonly featured = computed(() => {
        const file = this.today.featured();
        return file === null ? null : waresRoom(file) ?? null;
    });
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
            case 'room': return this.files().flatMap(file => sameRoom(catalog, file)).sort((a, b) => Number(this.tracked.wants(b)) - Number(this.tracked.wants(a)));
            case 'all': {
                const like = this.like();
                return like ? alike(catalog, like) : [];
            }
            case 'tracked': return this.designs().find(({ id }) => id === this.design())?.pieces ?? this.wanted();
        }
    });
    protected readonly noteFor = (piece: CatalogPiece): string => warePrice(piece).toLocaleString(documentLocale());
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

    constructor() {
        inject(DestroyRef).onDestroy(() => { this.destroyed = true; });
        if (!this.allowed) return;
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

    protected price(piece: CatalogPiece): string {
        return this.cost(warePrice(piece));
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
        try {
            const bought = await this.homes.buy(ware.id, ware.price);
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

    protected useText(action: PackRoomAction | null): string {
        return this.text(action ? `packRooms.menu.act.${action}` : 'packRooms.menu.noUse');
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
        this.today.stock(pieces);
        this.view()?.stage?.setPrices(this.tagOf, this.t('talk'));
    }

    private readonly tagOf = (file: number, name: string): string | null => {
        const ware = catalogEntry(this.catalog() ?? [], { file, name });
        return ware ? this.price(ware) : null;
    };

    protected onDecor(state: DecorState): void {
        this.decor.set(state);
        if (state.chosen) this.tried.set(null);
    }

    protected onPress({ spot }: RoomPress): void {
        if (spot?.kind === 'keeper') void this.ask();
    }

    protected usePiece(): void {
        const { piece } = this.decor();
        if (!this.action()) return;
        this.view()?.focusKeys();
        if (piece) this.view()?.stage?.usePiece(piece.id);
        this.used.update(count => count + 1);
    }

    protected open(shelf: Shelf): void {
        this.shelf.set(shelf);
        this.leftOff.set('shelf', shelf);
        if (shelf !== 'all') this.query.set('');
    }

    /** What is typed is looked for in everything sold, whichever list was open. */
    protected search(query: string): void {
        this.query.set(query);
        if (!query) return;
        this.like.set(null);
        this.papering.set(false);
        this.shelf.set('all');
    }

    protected likeIt(piece: CatalogPiece): void {
        this.like.set(piece);
        this.open('all');
    }

    /** Paper the room of the shop the buyer is in, the hall from anywhere else. */
    protected async tryOn(kind: Tried['kind'], id: number | string): Promise<void> {
        if (typeof id !== 'number') return;
        if (!this.inShop() && !(await this.enter(this.floor()))) return;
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
        const { stock } = this.room().parts[0];
        const here = stock ? Object.values(stock).includes(piece.file) : set === this.room();
        if (here && this.view()?.stage?.showPiece(piece.file, piece.name)) return;
        // What found no place on the shop's floor is still in its own room.
        if (await this.enter(set)) this.view()?.stage?.showPiece(piece.file, piece.name);
    }

    protected enter(set: PackRoomSet): Promise<boolean> {
        this.room.set(set);
        this.leftOff.set('shop-room', set.id);
        this.within.set(null);
        this.tried.set(null);
        this.papered = null;
        if (set.parts[0].stock) this.floor.set(set);
        const view = this.view();
        const shown = view?.show(set, stage => {
            this.leaving.onDestroy(this.together.attach(stage));
            stage.setBrowsing(true);
            this.save.getTownLook().then(({ look }) => {
                if (look) stage.setBodies({ species: look.species, variant: spriteVariantFor(look, 'held-stone') }, []);
            }, this.crashes.reportRejection('WaresShop.leader'));
            stage.setPrices(this.tagOf, this.t('talk'));
        }) ?? Promise.resolve(false);
        // A shop is walked round; a room alone is seen whole.
        return shown.then(done => {
            if (done) view?.stage?.setFollow(!!set.parts[0].stock);
            return done;
        });
    }
}
