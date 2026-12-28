import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, InjectionToken, Injector, type Type, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameGlyphComponent,
    LibGameScrollStripComponent,
    LibGameSearchComponent,
    LibGamepadService,
    LibInfoTipComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import type { WareBand } from '@singularity/pmd-contracts';
import { TranslationService } from '@singularity/ngx-utils';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';

import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { spriteVariantFor } from '../../../../../shared/lib/sprites/sprite-variant';
import type { BesideShelf, ShopDialogData } from '../../../../../core/dialogs/shop.dialog';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import { provideInputGlyphDevice } from '../../../../../core/services/input/input-glyph-device';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { SaveService } from '../../../../../core/services/save/save.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { INPUT_ACTIONS } from '../../../../../shared/config/input-bindings.config';
import { NO_LOOKS, STAND_IN_LOOK, type HomeLooks } from '../../../../home/view-3d/rooms/home-looks';
import { changeRoom, homePart, paint, roomById } from '../../../../home/view-3d/rooms/home-plan';
import { BIG_HOME, DESIGN_ROOMS, PACK_ROOM_LOCAL_GAME, planOf, type Keeper, type PackRoomSet } from '../../../../home/view-3d/rooms/pack-room';
import { DECOR_IDLE, catalogEntry, numberedLabel, type CatalogPiece, type DecorState } from '../../../../home/view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../../home/view-3d/rooms/pack-room-stage';
import { WARES_ROOMS, alike, sameRoom, shopFloor, wareId, warePrice, waresRoom } from '../../../../home/view-3d/rooms/pack-room-wares';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { PackHomeService } from '../../../../home/services/pack-home.service';
import { WaresTodayService } from '../../../../home/services/wares-today.service';
import { PACK_HOME_MOST, lookWare } from '../../../../home/view-3d/rooms/pack-home';
import { StorySayService } from '../../../../story/services/story-say.service';
import { LeftOffService } from '../../../../home/services/left-off.service';
import { RoomSyncService } from '../../../../home/services/room-sync.service';
import { WaresStockService } from '../../../services/wares-stock.service';
import { WaresTrackedService } from '../../../../home/services/wares-tracked.service';
import { LookPickerComponent } from '../../../../home/ui/rooms/look-picker/look-picker.component';
import { PanelSectionComponent } from '../../../../home/ui/rooms/panel-section/panel-section.component';
import { PanelSplitComponent } from '../../../../home/ui/rooms/panel-split/panel-split.component';
import { PieceGridComponent } from '../../../../home/ui/rooms/piece-grid/piece-grid.component';
import { LightButtonsComponent } from '../../../../home/ui/rooms/light-buttons/light-buttons.component';
import { RoomCoverComponent } from '../../../../home/ui/rooms/room-cover/room-cover.component';
import { ViewButtonsComponent } from '../../../../home/ui/rooms/view-buttons/view-buttons.component';
import { RoomIconComponent } from '../../../../home/ui/rooms/room-icon/room-icon.component';
import { RoomSwitcherComponent } from '../../../../home/ui/rooms/room-switcher/room-switcher.component';
import { HOME_LOOKS_LOADER, PACK_ROOM_CATALOG_LOADER, RoomViewComponent, roomLabel, type RoomPress } from '../../../../home/ui/rooms/room-view/room-view.component';
import { WareAislesComponent } from '../../../../home/ui/rooms/ware-aisles/ware-aisles.component';
import { WareBarComponent, type ChosenWare } from '../../../../home/ui/rooms/ware-bar/ware-bar.component';
import { WaresPlainListComponent, type PlainWare } from './wares-plain-list.component';
import { WaresRoomListDialogComponent, type RoomLook, type WaresRoomListData } from './wares-room-list-dialog.component';
import { BONSLY, nextBonslyLine, type BonslyLine } from './bonsly-lines';

/** The pad's shoulder buttons, for the row along the top. */
const ROW_PAD = { prev: 'waresRowPrev', next: 'waresRowNext' } as const;

/** This dialog's own words. */
type Text =
    | 'title' | 'back' | 'desk.keeper' | 'trackRoom' | 'trackedRooms' | 'next' | 'keys' | 'row' | 'exit' | 'shut' | 'retry' | 'broken' | 'counterComing' | 'counterFailed' | 'choose' | 'alikeBack' | 'noneTracked' | 'looksInfo' | 'todayInfo' | 'roomsInfo' | 'roomsOnly' | 'elsewhere' | 'forSale'
    | 'whole.open' | 'shelf.today' | 'shelf.rooms' | 'shelf.tracked' | 'shelf.emotes' | 'shelf.outfits' | 'shelf.ground' | 'shelf.more';
const SHELF_TEXTS: Readonly<Record<Shelf, Text>> = { today: 'shelf.today', rooms: 'shelf.rooms', tracked: 'shelf.tracked' };

type Shelf = 'today' | RoomShelf;
/** What Showrooms has; today's shop is Sudowoodo's own. */
const ROOM_SHELVES = ['rooms', 'tracked'] as const;
type RoomShelf = (typeof ROOM_SHELVES)[number];

/** The counter's own dialog, fetched when its first list is opened. */
export const WARES_COUNTER_LOADER = new InjectionToken<() => Promise<Type<unknown>>>('WARES_COUNTER_LOADER', {
    factory: () => async () => (await import('../kecleon-shop-dialog/kecleon-shop-dialog.component')).KecleonShopDialogComponent,
});

/** What is no furniture, from the counter that sold it all along, and which of its shelves each is. */
const COUNTERS = {
    emotes: { label: 'shelf.emotes', shelves: ['emotes'] },
    outfits: { label: 'shelf.outfits', shelves: ['wardrobe'] },
    ground: { label: 'shelf.ground', shelves: ['ground'] },
    more: { label: 'shelf.more', shelves: ['plants', 'workshop', 'sell', 'buyback'] },
} as const satisfies Readonly<Record<string, { readonly label: Text; readonly shelves: readonly BesideShelf[] }>>;
type Counter = keyof typeof COUNTERS;

type Panel = Shelf | Counter;
type Entry = Exclude<Panel, 'tracked'>;
/** The row along the top: one press each, nothing under anything (owner 2026-12-26). */
const ENTRIES: readonly { readonly key: Entry; readonly label: Text }[] = [
    { key: 'today', label: 'shelf.today' },
    { key: 'rooms', label: 'shelf.rooms' },
    ...(Object.keys(COUNTERS) as Counter[]).map(key => ({ key, label: COUNTERS[key].label })),
];

/** What Buy buys. */
interface Ware {
    readonly id: string;
    readonly name: string;
    readonly price: number;
    /** Why it is not sold now, in words. */
    readonly closed: string | null;
}

/** How long the black waits for Sudowoodo and Bonsly to be there too, ms. */
const PEOPLE_WAIT = { step: 50, most: 2000 };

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
 * Sudowoodo's Wares, a room of the camp to walk into (owner asks 2026-12-21
 * to 2026-12-26). It comes up out of black (`RoomCurtain`) and goes back
 * into it: the dialog under it only has the keys. A piece pressed is taken
 * up to be turned, with a small card that says what it is and sells it. All
 * else is one press away in the row along the top, and opens beside the
 * room; Sudowoodo has today's list too, and Bonsly walks about. Escape,
 * and a click past the walls, go one step back and then out.
 *
 * A shop that is long in coming, or cannot be shown, is a plain list to buy
 * from meanwhile (`WaresPlainListComponent`).
 *
 * One rule says what can be bought: all that stands in the shop today, and
 * the walls and floors, which are tried on the room the buyer is in.
 */
@Component({
    selector: 'app-wares-shop-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    providers: [provideInputGlyphDevice()],
    imports: [
        HudIconComponent,
        LibGameButtonDirective,
        LibGameGlyphComponent,
        LibGameScrollStripComponent,
        LibGameSearchComponent,
        LibInfoTipComponent,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        LibToolTipDirective,
        LightButtonsComponent,
        NgComponentOutlet,
        NgTemplateOutlet,
        LookPickerComponent,
        PanelSectionComponent,
        PanelSplitComponent,
        PieceGridComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdTabStripComponent,
        RoomCoverComponent,
        RoomIconComponent,
        RoomSwitcherComponent,
        RoomViewComponent,
        ViewButtonsComponent,
        WareAislesComponent,
        WareBarComponent,
        WaresPlainListComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t('title')" size="place" scroll="child">
            @if (!allowed) {
                <p class="note" role="status" data-testid="wares-locked">{{ text('packRooms.locked') }}</p>
                <button type="button" libGameBtn variant="secondary" data-testid="wares-exit" (click)="leave()">{{ t('exit') }}</button>
            } @else {
                <div class="shop" [attr.inert]="entered() ? null : ''">
                    <div class="row" libRovingToolbar [attr.aria-label]="t('row')" data-testid="wares-row">
                        <lib-game-scroll-strip class="strip" [prevLabel]="text('packRooms.decor.actsBack')" [nextLabel]="text('packRooms.decor.actsOn')">
                            @if (rowButtons(); as buttons) {
                                <lib-game-glyph class="act" data-testid="wares-row-pad" decorative [keys]="[]" [buttons]="buttons" />
                            }
                            @for (entry of entries; track entry.key) {
                                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="act" [attr.data-entry]="entry.key" [attr.aria-pressed]="lit() === entry.key" [class.away]="entry.key === 'rooms'" (click)="press(entry.key, $event)">@if (entry.key === 'rooms') {<app-room-icon name="visit" />}{{ t(entry.label) }}</button>
                            }
                            <span class="lib-game-scroll-strip__grow"></span>
                            <app-view-buttons prefix="pack-room" (click)="view()?.handBack($event)" (turned)="view()?.stage?.turn($event)" (zoomed)="view()?.stage?.zoom($event)" (wasReset)="view()?.stage?.reset()" />
                            <app-light-buttons (click)="view()?.handBack($event)" [time]="view()?.time() ?? 'day'" (picked)="view()?.setTime($event)" />
                        </lib-game-scroll-strip>
                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem class="act exit" data-testid="wares-exit" (click)="leave()"><app-room-icon name="out" />{{ t('exit') }}</button>
                    </div>
                    <app-panel-split [place]="counterOutlet() ? 'wares-counter' : 'wares'" [beside]="counterOutlet() ? 0.46 : 0.36" [under]="0.6" [shut]="!panel()">
                        <div splitStage class="middle">
                            <app-room-view [bare]="true" [name]="nameOf(room())" [keysLabel]="t('next')" [keysText]="t('keys')" [kept]="kept" [quiet]="card() && phone()" (decor)="onDecor($event)" (pressed)="onPress($event)" (entered)="within.set($event)" />
                            @if (!inShop()) {
                                <app-room-switcher [rooms]="rooms" [selected]="room()" (picked)="enter($event)">
                                    <button roomSwitcherStart type="button" libGameBtn class="act" data-testid="wares-back" [attr.aria-label]="t('back')" (click)="backToShop()"><app-room-icon name="shop" />@if (!phone()) {<span class="back-word">{{ t('back') }}</span>}</button>
                                </app-room-switcher>
                            }
                            @if (card()) {
                                <app-ware-bar class="card" [card]="true" [piece]="piece()" [ware]="chosenWare()" [canBuy]="refusal() === null" [notice]="notice()" [failed]="failed()" [purse]="purse()" (bought)="buy()" (alike)="likeIt()" (left)="putBack()">
                                    <ng-container ngProjectAs="[wareActs]" [ngTemplateOutlet]="acts" />
                                </app-ware-bar>
                            }
                            @if (standing() && !card() && roomHere(); as here) {
                                <button type="button" libGameBtn class="act whole" data-testid="wares-whole-room" [attr.aria-disabled]="!catalog()?.length || null" (click)="listRoom(here)"><app-room-icon name="buy" />{{ t('whole.open') }}</button>
                            }
                            <app-room-cover [open]="standing() || !entered()" [text]="waitText()" [waiting]="!broken()">
                                @if (broken()) {
                                    <button type="button" libGameBtn data-testid="wares-retry" (click)="retry()">{{ t('retry') }}</button>
                                }
                            </app-room-cover>
                        </div>
                        <div splitPanel class="panel" [class.counter]="counterOutlet() !== null">
                            <div class="line">
                                <h2 class="name" data-testid="wares-panel">{{ panelName() }}</h2>
                                @if (listOpen() && shelf() !== 'tracked') {
                                <lib-game-search class="search" data-testid="wares-search" [label]="text('packRooms.decor.search')" labelHidden [placeholder]="text('packRooms.decor.search')" [clearLabel]="text('packRooms.clearSearch')" [value]="query()" (valueChange)="search($event)" />
                                }
                                <button #shutter type="button" libGameBtn variant="ghost" class="end shutter" data-testid="wares-shut" [attr.aria-label]="t('shut')" (click)="shut()"><app-hud-icon name="close" /></button>
                            </div>
                            @if (counterOutlet(); as inlet) {
                                @if (counter(); as shelves) {
                                    <ng-container *ngComponentOutlet="shelves; injector: inlet" />
                                } @else {
                                    <p class="note" role="status">{{ t(counterFailed() ? 'counterFailed' : 'counterComing') }}</p>
                                    @if (counterFailed()) {
                                        <button type="button" libGameBtn (click)="fetchCounter()">{{ t('retry') }}</button>
                                    }
                                }
                            } @else {
                            <!-- Put away, its tabs would still take the pad's shoulder buttons. -->
                            @if (panel() && shelf() !== 'today') {
                            <div class="both">
                                <app-pmd-tab-strip [tabs]="tabs()" [selected]="shelf()" [ariaLabel]="t('shelf.rooms')" (selectedChange)="open($event)" />
                                @if (shelf() === 'rooms') {
                                    <div class="line">
                                        <app-room-icon name="view" /><span class="about" data-testid="wares-about">{{ t('roomsOnly') }}</span>
                                        <lib-info-tip [label]="text('packRooms.about', { name: t('shelf.rooms') })"><p>{{ t('roomsInfo') }}</p></lib-info-tip>
                                        @if (!like() && roomHere(); as here) {
                                            <button type="button" libGameBtn variant="secondary" class="btn end" data-testid="wares-track-room" [attr.aria-pressed]="tracked.hasDesign(here.id)" (click)="trackRoom(here)"><app-room-icon name="track" />{{ t('trackRoom') }}</button>
                                        }
                                    </div>
                                }
                            </div>
                            }
                            @switch (shelf()) {
                                @case ('today') {
                                    <div class="line sale">
                                        <app-room-icon name="buy" /><span role="status" data-testid="wares-about">{{ timeLeft() }}</span>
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
                                        <button aislesNone type="button" libGameBtn variant="secondary" class="btn" data-testid="wares-elsewhere" (click)="open('rooms', true)"><app-room-icon name="view" />{{ t('elsewhere') }}</button>
                                    </app-ware-aisles>
                                }
                                @case ('rooms') {
                                    @if (like()) {
                                        <button type="button" libGameBtn variant="secondary" class="btn" data-testid="wares-alike-back" (click)="like.set(null)">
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
                                                <button type="button" libGameBtn variant="secondary" class="btn" [attr.data-design]="each.id" [attr.aria-pressed]="design() === each.id" (click)="design.set(design() === each.id ? null : each.id)">{{ each.text }}</button>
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
                            }
                        </div>
                    </app-panel-split>
                    @if (listOpen()) {
                    <app-ware-bar [piece]="piece()" [ware]="chosenWare()" [canBuy]="refusal() === null" [hint]="note()" [notice]="notice()" [failed]="failed()" [purse]="purse()" (bought)="buy()" (alike)="likeIt()">
                        <ng-container ngProjectAs="[wareActs]" [ngTemplateOutlet]="acts" />
                    </app-ware-bar>
                    }
                </div>
                <app-room-cover #cover [open]="entered()" [waiting]="!slow()" [text]="slow() ? '' : text('packRooms.status.loading', { name: t('title') })">
                    @if (slow()) {
                        <app-wares-plain-list [rows]="plain()" [purse]="purse()" [notice]="notice()" [failed]="failed()" [state]="waitText()" [ready]="standing()" [broken]="broken()" (bought)="sell($event)" (wentIn)="goIn()" (retried)="retry()" (left)="leave()" />
                    }
                </app-room-cover>
            }
            <ng-template #acts>
                @if (decor().chosen) {
                    @for (turn of turns; track turn.act) {
                        <button type="button" libGameBtn variant="secondary" [attr.data-act]="turn.act" [attr.aria-label]="text(turn.label)" [libTooltip]="text(turn.label)" libTooltipPosition="above" (click)="view()?.stage?.decorate(turn.act)"><app-hud-icon [name]="turn.icon" /></button>
                    }
                    @if (action(); as act) {
                        <button type="button" libGameBtn variant="secondary" data-act="use" [attr.aria-label]="useText(act)" [libTooltip]="useText(act)" libTooltipPosition="above" (click)="usePiece()"><app-room-icon name="use" /></button>
                    }
                }
            </ng-template>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* What the row of buttons along the top takes, which the room goes on behind. */
            :host { display: block; --row: calc(max(var(--ui-target-min), 26px) + 8px); }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .shop { position: relative; display: flex; flex-direction: column; height: 100%; min-height: 0; }
            .row { position: absolute; z-index: 5; inset: 0 0 auto; height: var(--row); box-sizing: border-box; display: flex; align-items: stretch; gap: 4px; padding: 4px; background: var(--pmd-place-panel); --hud-icon-size: var(--ui-icon-sm); --room-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 3px 6px; --lib-game-btn-min-height: var(--ui-target-min); --lib-game-scroll-strip-gap: 4px; --lib-game-scroll-strip-arrow-width: 14px; }
            .strip { flex: 1 1 0; min-width: 0; }
            .act { flex: none; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            /* Other rooms, which load on their own: not one more list of the shop (owner 2026-12-26). */
            .away { margin-inline: 4px; --lib-game-btn-bg: #5b2a86; --lib-game-btn-bg-hover: #7238a6; --lib-game-btn-bg-active: #7f45b5; --lib-game-btn-border-color: #d9b8ff; }
            .middle { flex: 1 1 auto; position: relative; isolation: isolate; display: flex; min-width: 0; min-height: 0; --room-view-top: var(--row); }
            app-room-switcher { top: calc(var(--row) + var(--ui-space-2)); --room-icon-size: var(--ui-icon-sm); }
            /* The way back is the first to be only its icon: the name beside it says more. */
            @container room-switcher (max-width: 260px) { .back-word { display: none; } }
            .panel { flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--ui-space-2); box-sizing: border-box; min-width: 0; min-height: 0; padding: calc(var(--row) + var(--ui-space-2)) var(--ui-space-3) var(--ui-space-2); background: var(--pmd-place-card); }
            @media (max-aspect-ratio: 1/1) { .panel { padding: 0 var(--ui-space-3) var(--ui-space-2); } }
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { .panel { flex: 1 1 0; gap: var(--ui-space-1); padding-block: calc(var(--row) + 1px) 0; } }
            /* The showrooms' tabs, and under them what they are: side by side on a phone held sideways, for a whole row of tiles more. */
            .both { flex: none; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) { .both { flex-direction: row; align-items: center; } .both > * { flex: 1 1 0; min-width: 0; } .both .about { display: none; } }
            .name { flex: 0 1 auto; margin: 0; min-width: 5em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: max(var(--ui-text-floor, 0px), calc(14px * var(--ui-font-scale, 1))); font-weight: normal; line-height: 1.3; color: var(--pmd-gold); }
            .shutter { flex: none; min-width: var(--ui-target-min); --hud-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 3px; --lib-game-btn-min-height: var(--ui-target-min); }
            .search { display: flex; flex: 0 1 200px; min-width: 0; margin-inline-start: auto; font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .btn { display: flex; align-items: center; justify-content: center; gap: 6px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; --room-icon-size: 15px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            /* Under the piece that was taken up. */
            .card { position: absolute; z-index: 3; right: var(--ui-space-3); bottom: var(--ui-space-3); width: min(46%, 420px); }
            @media (max-aspect-ratio: 1/1) { .card { left: var(--ui-space-3); width: auto; } }
            /* Over the picture's foot, where nothing else is until a piece is taken up. */
            .whole { position: absolute; z-index: 2; left: 50%; bottom: var(--ui-space-3); transform: translateX(-50%); width: max-content; max-width: calc(100% - 2 * var(--ui-space-3)); white-space: normal; --room-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 5px 12px; --lib-game-btn-min-height: var(--ui-target-min); }
            .line { display: flex; align-items: center; gap: 5px; flex: none; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .end { margin-inline-start: auto; }
            .line { min-height: var(--ui-target-min); }
            .sale { color: var(--pmd-ok); }
            .scroll { flex: 1 1 auto; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            .designs { flex: 0 1 auto; max-height: 40%; overflow-y: auto; display: flex; flex-direction: column; gap: 3px; }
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

    private readonly injector = inject(Injector);
    private readonly says = inject(StorySayService);
    protected readonly phone = inject(PmdPointerMediaService).phone;

    private readonly homes = inject(PackHomeService);
    private readonly crashes = inject(CrashReportService);
    private readonly save = inject(SaveService);
    private readonly money = toSignal(this.save.profileChanges().pipe(map(({ money }) => money)));

    protected readonly allowed = packsOn();
    protected readonly kept = UNTOUCHED;
    protected readonly turns = TURNS;
    private readonly till = inject(WaresStockService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly gamepad = inject(LibGamepadService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    /** What brings a pad to the row, shown at its start: from the room nothing else does. */
    protected readonly rowButtons = computed(() => (this.inputDevice.device() === 'gamepad' && !this.panel() ? this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_TAB_NEXT) : null));
    protected readonly today = inject(WaresTodayService);
    protected readonly tracked = inject(WaresTrackedService);
    protected readonly tabs = computed<readonly PmdTab<Shelf>[]>(() => {
        const marked = this.wanted();
        const badges: Partial<Record<Shelf, number>> = { tracked: marked.length || undefined };
        return ROOM_SHELVES.map(key => ({ key, label: this.t(SHELF_TEXTS[key]), badge: badges[key] }));
    });
    /** The rooms to look round one by one. */
    protected readonly rooms = WARES_ROOMS;
    /** The shop as it stands today. */
    private readonly shop = computed(() => shopFloor(this.today.rooms()));

    protected readonly entries = ENTRIES;
    /** What is open beside the room; null while the buyer walks round. */
    protected readonly panel = signal<Panel | null>(null);
    /** The button of the row that stands for it. */
    protected readonly lit = computed(() => (this.panel() === 'tracked' ? 'rooms' : this.panel()));
    /** One of the lists of furniture is open. */
    protected readonly listOpen = computed(() => this.panel() !== null && !this.counterOf());
    protected readonly panelName = computed(() => {
        const panel = this.lit();
        return panel ? this.t(ENTRIES.find(({ key }) => key === panel)!.label) : '';
    });
    private readonly counterOf = computed<Counter | null>(() => {
        const panel = this.panel();
        return panel && panel in COUNTERS ? (panel as Counter) : null;
    });
    /** The counter's own component, fetched when it is first asked for. */
    private readonly loadCounter = inject(WARES_COUNTER_LOADER);
    protected readonly counter = signal<Type<unknown> | null>(null);
    protected readonly counterFailed = signal(false);
    /** What tells the counter which shelves to show; another one for each, so each opens anew. */
    protected readonly counterOutlet = computed(() => {
        const counter = this.counterOf();
        return counter && Injector.create({
            parent: this.injector,
            // It is no window of its own here, so nothing in it closes one.
            providers: [{ provide: DialogRef, useValue: null }, { provide: DIALOG_DATA, useValue: { kind: 'wares', beside: COUNTERS[counter].shelves } satisfies ShopDialogData }],
        });
    });

    /** The room asked for is there to be seen, with all that stands in it. */
    protected readonly standing = signal(false);
    /** It is not, and will not be by itself. */
    protected readonly broken = signal(false);
    /** The buyer is in: the black is up. */
    protected readonly entered = signal(false);
    /** The shop took too long or did not come: its list is over the black. */
    protected readonly slow = signal(false);
    protected readonly waitText = computed(() => (this.standing() ? '' : this.broken() ? this.text('packRooms.wares.broken', { name: this.nameOf(this.room()) }) : this.text('packRooms.status.loading', { name: this.nameOf(this.room()) })));
    /** Counts the rooms asked for: one that comes late is not shown over a later one. */
    private asked = 0;
    private leavingNow = false;
    private left = false;
    private readonly ref = inject<DialogRef<unknown>>(DialogRef);
    private readonly cover = viewChild<RoomCoverComponent>('cover');
    private readonly fadeMs = inject(UiSettingsService).reduceMotion() ? 0 : BALANCE.homeRoomFadeMs;
    protected readonly shelf = signal<Shelf>('today');
    protected readonly room = signal<PackRoomSet>(this.shop());
    /** What was taken up is told on a card over the picture. */
    protected readonly card = computed(() => !this.listOpen() && this.chosenWare() !== null);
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
    protected readonly timeLeft = signal('');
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
    private readonly ware = computed<Ware | null>(() => {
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
        return ware ? this.refusalOf(ware) : '';
    });
    /** Today's furniture as a plain list: from the pack's own list, or by the names the server knows it by. */
    protected readonly plain = computed<readonly PlainWare[]>(() => {
        if (!this.slow()) return [];
        const offered = this.offered().filter(({ repeat }) => !repeat);
        const wares = offered.length
            ? offered.map(piece => ({ id: wareId(piece), file: piece.file, name: piece.label, price: warePrice(piece), size: this.sizeOf(piece) }))
            : this.named().filter(({ file, id }) => this.today.rooms().includes(file) && !this.today.neverSold(id));
        return wares.map(({ id, file, name, price, size }) => {
            const set = waresRoom(file);
            const refusal = this.refusalOf({ id, name, price, closed: null });
            return { id, name, price, room: set ? this.label(set) : '', size, priceText: this.cost(price), owned: this.homes.owned()[id] ?? 0, refusal };
        }).sort((a, b) => a.room.localeCompare(b.room, documentLocale(), { numeric: true }) || a.name.localeCompare(b.name, documentLocale(), { numeric: true }));
    });
    private readonly named = signal<readonly { readonly id: string; readonly file: number; readonly name: string; readonly price: number; readonly size: string }[]>([]);

    private refusalOf(ware: Ware): string | null {
        const money = this.money();
        if ( money === undefined || this.buying()) return '';
        if (ware.closed) return ware.closed;
        if (this.homes.fullFor(ware.id)) return this.text('packRooms.wares.whyNot.full', { most: PACK_HOME_MOST.wares.toLocaleString(documentLocale()) });
        return money < ware.price ? this.text('packRooms.wares.whyNot.money', { short: (ware.price - money).toLocaleString(documentLocale()) }) : null;
    }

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
            this.readCatalog();
            void this.loadLooks().then(looks => !this.destroyed && this.looks.set(looks), () => undefined);
        });
        const tick = setInterval(() => this.countDown(), 30_000);
        inject(DestroyRef).onDestroy(() => clearInterval(tick));
        const patience = setTimeout(() => !this.entered() && void this.listInstead(), BALANCE.waresRoomPatienceMs);
        inject(DestroyRef).onDestroy(() => clearTimeout(patience));
        this.countDown();
        this.takeShoulders();
    }

    /**
     * A pad's stick and arrows walk while the room has the focus, so its
     * shoulder buttons go to the row, along it, and to the button that lists
     * the room. With something open beside
     * the room they are for the tabs in there.
     */
    private takeShoulders(): void {
        const ways = [[ROW_PAD.prev, INPUT_ACTIONS.DIALOG_TAB_PREV], [ROW_PAD.next, INPUT_ACTIONS.DIALOG_TAB_NEXT]] as const;
        for (const [name, action] of ways) this.gamepad.registerAction(name, { gamepad: { buttons: [...this.bindings.buttonsFor(action)] } });
        const heard = this.gamepad.buttonEvents().subscribe(({ action, type }) => {
            if (type !== 'down' || this.panel() || (action !== ROW_PAD.prev && action !== ROW_PAD.next)) return;
            const on = document.activeElement;
            const entries = [...this.host.querySelectorAll<HTMLElement>('[data-entry], .whole')];
            const at = entries.findIndex(entry => entry === on);
            if (at < 0 && !this.host.querySelector('app-room-view')?.contains(on)) return;
            const next = action === ROW_PAD.next ? at + 1 : at < 0 ? entries.length - 1 : at - 1;
            entries[(next + entries.length) % entries.length]?.focus();
        });
        inject(DestroyRef).onDestroy(() => {
            heard.unsubscribe();
            for (const [name] of ways) this.gamepad.unregisterAction(name);
        });
    }

    private readCatalog(): void {
        void this.loadPieces().catch(() => []).then(pieces => this.destroyed || this.stock(pieces.filter(({ file }) => waresRoom(file))));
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

    /** The shop is no room of the pack: it goes by its own name. */
    protected nameOf(set: PackRoomSet): string {
        return set.parts[0].stock ? this.t('title') : this.label(set);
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
        if (ware) await this.sell(ware);
    }

    /** Every sale of the shop, from the room and from the plain list. */
    protected async sell(what: Omit<Ware, 'closed'> & Partial<Pick<Ware, 'closed'>>): Promise<void> {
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

    private readonly dialogs = inject(DialogService);

    /** All the furniture of the room the buyer is in, with its walls and floor as they are on show, to be bought in one press. */
    protected listRoom(room: PackRoomSet): void {
        const catalog = this.catalog();
        if (!catalog?.length) return;
        const [{ file }] = room.parts;
        const built = planOf(this.papered ?? this.room());
        const here = built && roomById(built, this.within() ?? 0);
        // A room of the shop is built, with a stand-in for a wall the pack does not have; a showroom is the pack's own.
        const look = (kind: RoomLook['kind'], own: number): RoomLook[] =>
            [own, ...(here ? [STAND_IN_LOOK[kind]] : [])].map(id => ({ kind, id, name: this.lookName({ kind, id }) })).filter(({ name }) => name).slice(0, 1);
        const looks = [...look('Wall', here?.looks.back ?? file), ...look('Floor', here?.floor ?? file)];
        this.dialogs.open<WaresRoomListDialogComponent, WaresRoomListData>(WaresRoomListDialogComponent, { data: { room, name: this.label(room), catalog, looks } }).closed.subscribe(() => {
            // The day may have changed the rooms meanwhile, and the button with them: the keys go back to the picture.
            afterNextRender(() => this.host.contains(document.activeElement) || this.view()?.focusKeys(), { injector: this.injector });
        });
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
        this.timeLeft.set(this.text('packRooms.wares.left', { hours: Math.floor(minutes / 60), minutes: minutes % 60 }));
    }

    protected sizeOf({ size }: CatalogPiece): string {
        const [w, d, h] = size.map(side => side.toFixed(side < 0.095 ? 2 : 1));
        return this.text('packRooms.decor.size', { w, d, h });
    }

    private stock(pieces: readonly CatalogPiece[]): void {
        this.catalog.set(pieces);
        this.view()?.stage?.setPrices(this.tagOf, this.tags());
    }

    private tags(): Readonly<Partial<Record<Keeper, string>>> {
        return { keeper: this.t('desk.keeper') };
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

    protected onPress({ spot, menu }: RoomPress): void {
        if (spot?.kind === 'keeper') this.talk(spot.who);
        // Past the walls there is nothing but the way out.
        else if (!spot && !menu && this.standing() && !this.stepBack()) void this.leave();
    }

    private readonly shutter = viewChild<string, ElementRef<HTMLElement>>('shutter', { read: ElementRef });

    private readonly split = viewChild(PanelSplitComponent);

    /** Sudowoodo is talked to: today's list opens beside the shop, and has the keys. Bonsly only chats. */
    protected talk(who: Keeper): void {
        if (who === 'helper') {
            void this.chat();
            return;
        }
        this.open('today');
        this.intoPanel();
    }

    private chatting = false;
    /** One of Bonsly's lines, in the game's own story box; the keys go back to the room after it. */
    private async chat(): Promise<void> {
        if (this.chatting) return;
        this.chatting = true;
        const stage = this.view()?.stage;
        stage?.talkWith(true);
        const line = nextBonslyLine(this.leftOff.get<BonslyLine | null>('bonsly', null));
        this.leftOff.set('bonsly', line);
        try {
            await this.says.say([{ text: this.text(line), speaker: { dexNo: BONSLY.dexNo, name: BONSLY.species, emotion: 'Happy' } }]);
        } finally {
            this.chatting = false;
            stage?.talkWith(false);
            if (!this.left) afterNextRender(() => this.view()?.focusKeys(), { injector: this.injector });
        }
    }

    /** The focus goes to the top of what opened beside the room. */
    private intoPanel(): void {
        afterNextRender(() => this.shutter()?.nativeElement.focus({ preventScroll: true }), { injector: this.injector });
    }

    /** A button of the row: open what it stands for, or put it away. */
    protected press(entry: Entry, event?: Event): void {
        if (this.lit() === entry) {
            this.shut();
            return;
        }
        // By keys or a pad: on into the list. From the row, Down is the room, where the arrows walk.
        if (event instanceof MouseEvent && event.detail === 0) this.intoPanel();
        if (entry === 'today') this.open('today');
        else if (entry === 'rooms') this.open(this.leftOff.get<RoomShelf>('shelf', 'rooms'));
        else {
            this.view()?.stage?.choosePiece(null);
            this.panel.set(entry);
            this.split()?.open();
            void this.fetchCounter();
        }
    }

    protected async fetchCounter(): Promise<void> {
        if (this.counter()) return;
        this.counterFailed.set(false);
        try {
            this.counter.set(await this.loadCounter());
        } catch (error) {
            this.crashes.reportRejection('WaresShop.counter')(error);
            this.counterFailed.set(true);
        }
    }

    /** Put away what is beside the room, and stay in it. */
    protected shut(): void {
        this.panel.set(null);
        this.like.set(null);
        this.query.set('');
        this.view()?.focusKeys();
    }

    protected backToShop(): void {
        this.shut();
        if (!this.inShop()) void this.enter(this.shop());
    }

    /** What was taken up goes back where it stands. */
    protected putBack(): void {
        this.view()?.stage?.choosePiece(null);
        this.tried.set(null);
        this.view()?.focusKeys();
    }

    /** Put away the last thing that was opened: the card, what is beside the room, the showroom; answers whether there was one. */
    protected stepBack(): boolean {
        if (!this.entered()) return false;
        if (this.card()) this.putBack();
        else if (this.panel()) this.shut();
        else if (!this.inShop()) this.backToShop();
        else return false;
        return true;
    }

    /** The dialog's close check: what is open is closed first, and the shop left by going black. */
    mayClose(): boolean {
        if (this.destroyed || !this.allowed || this.left) return true;
        if (!this.stepBack()) void this.leave();
        return false;
    }

    /** Out of the shop, whatever is open: all goes black, and the camp comes up out of it. */
    protected async leave(): Promise<void> {
        if (this.leavingNow) return;
        this.leavingNow = true;
        await this.cover()?.drop();
        this.left = true;
        this.ref.close();
    }

    /** The shop came after all. */
    protected goIn(): void {
        this.slow.set(false);
        this.entered.set(true);
        this.notice.set('');
        this.failed.set(false);
        // Once it is no longer inert.
        afterNextRender(() => this.view()?.focusKeys(), { injector: this.injector });
    }

    protected retry(): void {
        // The button that was pressed goes.
        if (this.entered()) this.view()?.focusKeys();
        void this.enter(this.room());
        if (!this.catalog()?.length) this.readCatalog();
    }

    /** What is for sale, in words, while the shop itself is not there. */
    private async listInstead(): Promise<void> {
        this.entered.set(false);
        this.slow.set(true);
        if (this.catalog()?.length || this.named().length) return;
        try {
            const { WARE_ROOM_TABLE } = await import('@singularity/pmd-contracts/ware-rooms');
            this.named.set(WARE_ROOM_TABLE.rooms.flatMap(({ file, wares }) => Object.entries(wares).flatMap(([band, names]) => names.map(name => ({ id: `${file}/${name}`, file, name: numberedLabel(name), price: BALANCE.furniturePriceBand[band as WareBand].buy, size: '' })))));
        } catch (error) {
            this.crashes.reportRejection('WaresShop.table')(error);
        }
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
        this.panel.set(shelf);
        this.split()?.open();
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
        this.panel.set('rooms');
        this.split()?.open();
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

    /** Go to a room, or the shop: the one on show goes black, and the next comes up once all of it stands. */
    protected async enter(set: PackRoomSet): Promise<boolean> {
        const asked = ++this.asked;
        this.room.set(set);
        if (!set.parts[0].stock) this.leftOff.set('shop-room', set.id);
        this.within.set(null);
        this.tried.set(null);
        this.papered = null;
        this.broken.set(false);
        if (this.standing()) {
            this.standing.set(false);
            if (this.fadeMs) await new Promise(done => setTimeout(done, this.fadeMs));
            if (asked !== this.asked || this.destroyed) return false;
        }
        const view = this.view();
        const done = await (view?.show(set, stage => {
            this.leaving.onDestroy(this.together.attach(stage));
            stage.setBrowsing(true);
            this.save.getTownLook().then(({ look }) => {
                if (look) stage.setBodies({ species: look.species, variant: spriteVariantFor(look, 'held-stone') }, []);
            }, this.crashes.reportRejection('WaresShop.leader'));
            stage.setPrices(this.tagOf, this.tags());
        }) ?? Promise.resolve(false));
        if (asked !== this.asked || this.destroyed) return false;
        if (!done) {
            this.broken.set(true);
            // Nothing to stand in but the list.
            if (set.parts[0].stock) await this.listInstead();
            return false;
        }
        // A shop is walked round; a room alone is seen whole.
        view?.stage?.setFollow(!!set.parts[0].stock);
        // Nobody pops up in a room that is there already.
        for (let waited = 0; waited < PEOPLE_WAIT.most && view?.stage?.peopled?.() === false; waited += PEOPLE_WAIT.step) await new Promise(done => setTimeout(done, PEOPLE_WAIT.step));
        // The first pictures of a room take the longest to draw: the black is up after them.
        if (view?.stage) for (let frame = 0; frame < 4; frame++) await new Promise(requestAnimationFrame);
        if (asked !== this.asked || this.destroyed) return false;
        this.standing.set(true);
        if (!this.slow() && !this.entered()) this.goIn();
        return true;
    }
}

/** How the shop is opened, wherever from: it says itself when it may be closed. */
export const WARES_SHOP_DIALOG = {
    closePredicate: (_result: unknown, _config: unknown, instance: unknown): boolean => !(instance instanceof WaresShopDialogComponent) || instance.mayClose(),
};
