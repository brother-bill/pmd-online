import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import {
    LibGameButtonDirective,
    LibGameCheckboxDirective,
    LibGameChoiceDirective,
    LibGameScrollStripComponent,
    LibInfoTipComponent,
    LibRovingToolbarDirective,
    LibRovingToolbarItemDirective,
    LibToolTipDirective,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';

import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { CRAFTING_DIALOG } from '../../../../../core/dialogs/crafting.dialog';
import { PLANTING_GUIDE_DIALOG } from '../../../../../core/dialogs/planting-guide.dialog';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputBindingsService } from '../../../../../core/services/input/input-bindings.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PmdTabStripComponent, type PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { HudIconComponent, type HudIconName } from '../../../../../shared/components/hud-icon/hud-icon.component';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { NO_LOOKS, type HomeLooks } from '../../../view-3d/rooms/home-looks';
import { floorOf, readPlan, refitPieces, roomById, stretches, type HomePlan } from '../../../view-3d/rooms/home-plan';
import {
    BIG_HOME,
    DESIGN_ROOMS,
    PACK_ROOM_LOCAL_GAME,
    PACK_ROOM_PIECE_ACTS,
    PACK_ROOM_SETS,
    PACK_ROOM_SPECIES,
    isDesignRoom,
    planOf,
    setIn,
    type PackRoomDecorAct,
    type PackRoomSet,
    type PackRoomSpecies,
    type RoomBody,
} from '../../../view-3d/rooms/pack-room';
import { PACK_ROOM_EXTRAS } from '../../../view-3d/rooms/pack-room-extras';
import { DECOR_IDLE, catalogEntry, pieceName, type CatalogPiece, type DecorPiece, type DecorState } from '../../../view-3d/rooms/pack-room-decor';
import type { PackRoomStageDeps } from '../../../view-3d/rooms/pack-room-stage';
import type { InputAction } from '../../../../../shared/config/input-bindings.config';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { UiSettingsService } from '../../../../../core/services/ui-settings/ui-settings.service';
import { CRAFTING_TABLE_STATION, CRAFTING_TABLE_WARE } from '../../../../../shared/config/crafting-table-piece';
import { isCraftOnly } from '../../../../../shared/config/craft-recipes.config';
import { prizeWallOf } from '../../../../../shared/config/pack-prizes.config';
import { wareId, warePrice, waresRoom } from '../../../view-3d/rooms/pack-room-wares';
import { YARD_ID, natureOf, piecePicture, yardSet } from '../../../view-3d/rooms/pack-yard';
import type { BedRow, YardBedsService } from '../../../services/yard-beds.service';
import type { CampMovable } from '../../../lib/camp-spots';
import { NOT_MOVING, type MoveState, type YardPlot } from '../../../view-3d/rooms/pack-yard-plot';
import { YardMovesComponent, type MoveAct } from '../../rooms/yard-moves/yard-moves.component';
import { countWares, lookWare, mostPieces, startPlan } from '../../../view-3d/rooms/pack-home';
import { letsSleep, packSets, setsIn } from '../../../view-3d/rooms/pack-sets';
import { packsOn } from '../../../../../shared/config/pack-assets';
import { PackHomeService } from '../../../services/pack-home.service';
import { LeftOffService } from '../../../services/left-off.service';
import { RoomSyncService } from '../../../services/room-sync.service';
import { WaresTrackedService } from '../../../services/wares-tracked.service';
import { HomePlanComponent, type HomeSpot } from '../../rooms/home-plan/home-plan.component';
import { PieceDrag, type PagePoint } from '../../rooms/piece-drag';
import { PanelSplitComponent } from '../../rooms/panel-split/panel-split.component';
import { PanelSectionComponent } from '../../rooms/panel-section/panel-section.component';
import { RoomControlsComponent } from '../../rooms/room-controls/room-controls.component';
import { RoomCoverComponent } from '../../rooms/room-cover/room-cover.component';
import { PieceCardComponent } from '../../rooms/piece-card/piece-card.component';
import { RoomIconComponent, type RoomIconName } from '../../rooms/room-icon/room-icon.component';
import { RoomSwitcherComponent } from '../../rooms/room-switcher/room-switcher.component';
import { HOME_LOOKS_LOADER, NATURE_CATALOG_LOADER, PACK_ROOM_CATALOG_LOADER, RoomViewComponent, roomLabel, type RoomPress } from '../../rooms/room-view/room-view.component';
import { LightButtonsComponent } from '../../rooms/light-buttons/light-buttons.component';
import { ViewButtonsComponent } from '../../rooms/view-buttons/view-buttons.component';
import { WareAislesComponent } from '../../rooms/ware-aisles/ware-aisles.component';
import { YardBedsComponent, type BedAct } from '../../rooms/yard-beds/yard-beds.component';
import { keyShortcuts } from '../../home-editor/home-editor.component';
import { LeaveDecoratingDialogComponent, type LeaveDecorating, type LeaveDecoratingData } from '../leave-decorating-dialog/leave-decorating-dialog.component';

/** Each room's arrangement, kept in this browser. */
const KEPT_KEY = 'pmd:pack-room:';
const KEPT = {
    read: (id: string): unknown => {
        try {
            return JSON.parse(localStorage.getItem(KEPT_KEY + id) ?? 'null') as unknown;
        } catch {
            return null;
        }
    },
    write: (id: string, value: unknown): void => {
        try {
            if (value) localStorage.setItem(KEPT_KEY + id, JSON.stringify(value));
            else localStorage.removeItem(KEPT_KEY + id);
        } catch {
            // No room to keep it: the arrangement lasts as long as the dialog.
        }
    },
} satisfies PackRoomStageDeps['kept'];

const ACT_ICONS: Readonly<Record<(typeof PACK_ROOM_PIECE_ACTS)[number], HudIconName>> = {
    turnLeft: 'turn-left', turnRight: 'turn-right', take: 'move', putAway: 'bag',
};

type Tab = 'home' | 'garden' | 'plan' | 'pieces' | 'options';

/** Something to do at home besides furnishing, done over the room. */
export interface HomeAct {
    readonly key: string;
    /** Read as it is drawn, so it may change while the room is up. */
    readonly label: () => string;
    readonly icon: RoomIconName;
    /** The binding whose keys do it too. */
    readonly action?: InputAction;
    /** On a phone it is an icon in the picture's scrolling row, not one more button along the top. */
    readonly tucks?: boolean;
    /** Answers who is home afterwards, when that may have changed. */
    readonly run: () => Promise<readonly RoomBody[] | void>;
}

/** The player's own home, as the camp's door opens it; with no such data, this is the developers' look at every room. */
export interface HomeStay {
    /** As many rooms as the house has deeds for. */
    readonly rooms: number;
    /** What the party knows this home by (`HomeVisitStore.plotKey`). */
    readonly key: string;
    readonly leader: RoomBody;
    readonly others: readonly RoomBody[];
    readonly acts: readonly HomeAct[];
    /** A night slept in here: whether they want to, the night itself, and then what is told of it once it is light. */
    readonly night?: { ask(): Promise<boolean>; pass(): Promise<() => Promise<void>> };
    /** The ground outside, which is furnished in here too; none where the camp has no yard to show. */
    readonly yard?: YardPlot;
    /** Its garden beds, with what the panel shows of them. */
    readonly beds?: YardBedsService;
    /** Which of the two it opens on. */
    readonly start?: 'home' | 'yard';
}

/** A home as it was before a change, and after it: undone, the furniture goes back too unless it was touched since. */
interface PlanStep {
    readonly plan: HomePlan;
    readonly pieces: readonly DecorPiece[];
    readonly after: string;
}

const NOWHERE: HomeSpot = { room: 1, wall: null };

/** How far past a room's floor its wall pieces hang, meters. */
const WALL_REACH = 0.2;
/** How long it stays dark over a night, past the fade, ms. */
const NIGHT_MS = 500;
const pause = (ms: number): Promise<void> => new Promise(done => setTimeout(done, ms));
/** The sets nearest to complete that are listed. */
const SETS_LISTED = 6;

/** What is done to the room, beside it; the chosen piece's own buttons float over the piece. */
/** What is done with changes, in the order of the panel's buttons. */
const CHANGE_ACTS = ['save', 'undo', 'discard'] as const satisfies readonly (PackRoomDecorAct & RoomIconName)[];
const GROUP_ACTS = ['take', 'turnRight', 'putAway'] as const satisfies readonly PackRoomDecorAct[];
const ROOM_ACTS = ['next', 'startOver'] as const satisfies readonly PackRoomDecorAct[];

/**
 * Dev tools → Previews → Furnished rooms (owner ask 2026-12-20): the
 * furniture pack's arranged rooms in the game's own 3D room, walked by the
 * game's Pokémon. Opens on the first set; the list is one Tab stop, as the
 * model viewer's.
 *
 * There is no mode to switch (owner 2026-12-22). A click on a piece chooses
 * it, and its buttons float over it: it is moved by dragging it or one of
 * the handles on it. Nothing is used while decorating (owner 2026-12-26). A
 * click on the floor walks there; on a wall, the panel shows what can be
 * changed of it, clear of the view. While Walk has focus, arrows or WASD
 * walk, Z and X turn, minus and plus zoom, and pressing it (Enter) picks a
 * piece up and puts it down. Nothing is kept until Save, and leaving a changed
 * room asks first.
 *
 * With a `HomeStay` it is the player's home (owner 2026-12-22): their own
 * rooms and the template house, their Pokémon, the furniture they bought, all
 * kept in the save. Coming in is only that (owner 2026-12-24): they walk
 * round and use what is there, and Decorate, or F, opens the editor. Closing
 * the editor goes back to walking. It is a place, not a dialog (owner
 * 2026-12-26): it comes up out of black and goes back into it, with no title
 * and no X, and Go outside or Escape is the way out.
 */
@Component({
    selector: 'app-pack-room-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '(keydown.escape)': 'escape($event)', '(keydown.f)': 'onDecorateKey($event)', '(keydown)': 'onActKey($event)' },
    imports: [
        HomePlanComponent,
        HudIconComponent,
        LibGameButtonDirective,
        LibGameCheckboxDirective,
        LibGameChoiceDirective,
        LibGameScrollStripComponent,
        LibInfoTipComponent,
        LibRovingToolbarDirective,
        LibRovingToolbarItemDirective,
        LibToolTipDirective,
        NgTemplateOutlet,
        PanelSectionComponent, PanelSplitComponent, RoomControlsComponent,
        PieceCardComponent,
        RoomCoverComponent,
        YardBedsComponent, YardMovesComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdTabStripComponent,
        RoomIconComponent,
        RoomSwitcherComponent,
        RoomViewComponent,
        LightButtonsComponent, ViewButtonsComponent,
        WareAislesComponent,
    ],
    template: `
        <app-pmd-dialog-frame [label]="t(heading())" [size]="stay ? 'place' : 'screen'" scroll="child">
            @if (!stay) {
                <div pmdDialogHeader [class.head]="barred()" [style.padding-block]="barred() ? 'var(--pmd-frame-pad-y)' : null">
                    @if (barred()) {
                        <ng-container [ngTemplateOutlet]="bar" />
                    } @else {
                        <h2 class="title">{{ t(heading()) }}</h2>
                    }
                </div>
            }

            @if (!allowed) {
                <p class="note" role="status" data-testid="pack-room-locked">{{ t('packRooms.locked') }}</p>
            } @else {
                <div #whole class="whole">
                @if (stay && barred()) {
                    <div class="head over-all"><ng-container [ngTemplateOutlet]="bar" /></div>
                }
                <app-panel-split place="home" [shut]="!decorating()" [under]="compact() ? 0.55 : 0.66">
                    <div splitStage class="middle">
                        <app-room-view
                            [style.--room-view-tools]="tucked() ? 7 : null"
                            [name]="label(selected())"
                            [keysLabel]="t(carrying() ? 'packRooms.yard.move.down' : decor().several && !decor().following ? 'packRooms.decor.several.key' : decor().chosen || grouped() ? 'packRooms.decor.hand' : decorating() ? 'packRooms.decor.view' : 'packRooms.walk')"
                            [framed]="decorating() ? (compact() ? null : 'under') : stay ? 'over' : null"
                            [card]="card()?.nativeElement ?? null"
                            [keysText]="t(carrying() ? 'packRooms.yard.move.keys' : decorating() ? 'packRooms.decor.keys' : 'packRooms.stay.keys')"
                            [kept]="kept"
                            [bare]="compact() && decorating()"
                            [quiet]="compact() && decorating() && learned()"
                            (decor)="onDecor($event)"
                            (awayAsked)="putGroupAway()"
                            (moving)="onMoving($event)"
                            (movable)="takeUp($event)"
                            (bed)="pressBed($event)"
                            (rested)="canSleep.set($event)"
                            (crafts)="craft()"
                            (pressed)="onPress($event)">
                            @if (beds?.inHand() && !compact()) {
                                <div roomViewFloat class="float" data-testid="bed-float"><ng-container [ngTemplateOutlet]="bedTools" /></div>
                            } @else if (grouped() && cursorText()) {
                                <div roomViewFloat class="float" data-testid="pack-room-cursor"><p class="chip" aria-hidden="true">{{ cursorText() }}</p></div>
                            } @else if (decor().chosen && !grouped() && !compact()) {
                                <div roomViewFloat class="float" [class.held]="decor().following" data-testid="pack-room-float">
                                    <p class="chip named" [class.blocked]="!decor().fits">
                                        <strong>{{ chosenName() }}</strong>
                                        @if (!decor().fits) {
                                            <span>{{ t('packRooms.use.blocked') }}</span>
                                        }
                                    </p>
                                    <div class="acts few" libRovingToolbar [attr.aria-label]="t('packRooms.decor.pieceActs', { name: chosenName() })">
                                        <lib-game-scroll-strip [prevLabel]="t('packRooms.decor.actsBack')" [nextLabel]="t('packRooms.decor.actsOn')">
                                            @for (act of pieceActs; track act) {
                                                <button
                                                    type="button"
                                                    libGameBtn
                                                    variant="secondary"
                                                    libRovingToolbarItem
                                                    [attr.data-act]="act"
                                                    [attr.aria-label]="t(actKey(act))"
                                                    [libTooltip]="t(actKey(act))"
                                                    libTooltipPosition="above"
                                                    [attr.aria-pressed]="act === 'take' ? decor().following : null"
                                                    [attr.aria-disabled]="!canDo(act) || null"
                                                    (click)="perform(act)">
                                                    <app-hud-icon [name]="icons[act]" />
                                                </button>
                                            }
                                            @if (sold(); as ware) {
                                                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-testid="pack-room-track" [attr.aria-label]="t('packRooms.wares.track')" [libTooltip]="t('packRooms.wares.trackInfo')" libTooltipPosition="above" [attr.aria-pressed]="tracked.has(ware)" (click)="tracked.toggle(ware)">
                                                    <app-room-icon name="track" />
                                                </button>
                                            }
                                        </lib-game-scroll-strip>
                                    </div>
                                </div>
                            }
                            @if (tucked(); as act) {
                                <button roomViewTools type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-stay]="act.key" [attr.aria-label]="act.label()" [attr.aria-keyshortcuts]="actKeys(act)" [libTooltip]="act.label()" libTooltipPosition="above" (click)="doAct(act)"><app-room-icon [name]="act.icon" /></button>
                            }
                            @if (decorating() && !compact()) {
                                <button roomViewTools type="button" libGameBtn variant="secondary" libRovingToolbarItem class="several" data-testid="select-several" [attr.aria-pressed]="decor().several" [attr.aria-disabled]="!filled() || null" [libTooltip]="t('packRooms.decor.several.how')" libTooltipPosition="above" (click)="flipSeveral()"><app-room-icon name="several" />{{ t('packRooms.decor.several.label') }}</button>
                            }
                        </app-room-view>
                        @if (grouped()) {
                            <div class="hold" [class.over-tools]="!compact()" data-testid="pack-room-group">
                                <p class="chip named" [class.blocked]="!decor().fits">
                                    <strong>{{ t('packRooms.decor.several.count', { count: decor().count }) }}</strong>
                                    @if (groupNote(); as note) {
                                        <span>{{ note }}</span>
                                    }
                                </p>
                                <div class="acts" libRovingToolbar [attr.aria-label]="t('packRooms.decor.several.acts')">
                                    @for (act of groupActs; track act) {
                                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-act]="act" [attr.aria-label]="t(actKey(act))" [libTooltip]="t(actKey(act))" libTooltipPosition="above" [attr.aria-pressed]="act === 'take' ? decor().following : null" [attr.aria-disabled]="!canGroup(act) || null" (click)="performGroup(act)"><app-hud-icon [name]="icons[act]" /></button>
                                    }
                                    <button type="button" libGameBtn libRovingToolbarItem data-act="done" [attr.aria-label]="t(actKey('done'))" [libTooltip]="t(actKey('done'))" libTooltipPosition="above" (click)="performGroup('done')"><app-room-icon name="done" /></button>
                                </div>
                            </div>
                        }
                        @if (canSleep() && stay?.night && !decorating()) {
                            <div class="bed"><button type="button" libGameBtn data-testid="home-sleep" (click)="sleep()"><app-room-icon name="night" />{{ t('packRooms.stay.sleep') }}</button></div>
                        }
                        @if (decorating()) {
                        <app-room-switcher [rooms]="rooms" [selected]="selected()" [titled]="compact()" (picked)="onPick($event)" (closed)="focusTitle()" />
                        } @else if (stay) {
                            <div class="living" libRovingToolbar [attr.aria-label]="t('packRooms.stay.tab')" data-testid="home-acts">
                                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-stay="out" aria-keyshortcuts="Escape" (click)="goOut()"><app-room-icon name="out" />{{ t('packRooms.stay.out') }}</button>
                                <button type="button" libGameBtn libRovingToolbarItem data-stay="decorate" aria-keyshortcuts="F" [attr.aria-disabled]="!filled() || null" (click)="decorate()"><app-room-icon name="sofa" />{{ t('packRooms.stay.decorate') }}</button>
                                <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-stay="template" [attr.aria-disabled]="!filled() || null" (click)="decorate(templateHouse)"><app-room-icon name="plan" />{{ t(templateHouse.labelKey) }}</button>
                                @if (tableToSetUp(); as table) {
                                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem data-stay="table" [attr.aria-disabled]="!filled() || null" (click)="setUpTable(table)"><app-room-icon name="craft" />{{ t('packRooms.stay.setUpTable') }}</button>
                                }
                                @for (act of topActs(); track act.key) {
                                    <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-stay]="act.key" [attr.aria-keyshortcuts]="actKeys(act)" (click)="doAct(act)"><app-room-icon [name]="act.icon" />{{ act.label() }}</button>
                                }
                            </div>
                        }
                        @if (decor().chosen && !grouped() && !compact()) {
                            <app-piece-card #card class="chosen" [class.left]="view()?.beside() === 'left'" [piece]="entry() ?? null" [name]="chosenName()" [price]="chosenPrice()" [details]="chosenDetails()" />
                        }
                        @if (decor().chosen && !grouped() && compact()) {
                            <div class="hold" data-testid="pack-room-hold">
                                <app-piece-card [piece]="entry() ?? null" [name]="chosenName()" [price]="chosenPrice()" [details]="chosenDetails()" [slim]="true" />
                                <div class="acts" libRovingToolbar [attr.aria-label]="t('packRooms.decor.pieceActs', { name: chosenName() })">
                                    @for (act of holdActs; track act) {
                                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-act]="act" [attr.aria-label]="t(actKey(act))" [libTooltip]="t(actKey(act))" libTooltipPosition="above" (click)="perform(act)"><app-hud-icon [name]="icons[act]" /></button>
                                    }
                                    <button type="button" libGameBtn libRovingToolbarItem data-act="done" [attr.aria-label]="t(actKey('done'))" [libTooltip]="t(actKey('done'))" libTooltipPosition="above" (click)="perform('done')"><app-room-icon name="done" /></button>
                                </div>
                            </div>
                        }
                        @if (beds?.inHand() && compact()) {
                            <div class="hold" data-testid="bed-hold"><ng-container [ngTemplateOutlet]="bedTools" /></div>
                        }
                        @if (decor().trying) {
                            <div class="idea" role="group" [attr.aria-label]="t('packRooms.idea.label')" data-testid="room-idea">
                                <span role="status">{{ t('packRooms.idea.label') }}</span>
                                <button type="button" libGameBtn data-testid="idea-keep" (click)="keepIdea()">{{ t('packRooms.idea.keep') }}</button>
                                <button type="button" libGameBtn variant="secondary" data-testid="idea-another" [attr.aria-disabled]="shuffling() || null" (click)="shuffle()">{{ t(shuffling() ? 'packRooms.decor.shuffling' : 'packRooms.idea.another') }}</button>
                                <button type="button" libGameBtn variant="secondary" data-testid="idea-back" (click)="dropIdea()">{{ t('packRooms.idea.back') }}</button>
                            </div>
                        }
                    </div>

                        <div splitPanel class="panel" [class.home]="!!stay">
                            @if (stay && !compact()) {
                                <button type="button" libGameBtn class="finish" data-testid="home-finish" (click)="finish()"><app-room-icon name="done" />{{ t('packRooms.stay.finish') }}</button>
                            }
                            @if (!compact()) {
                            <div class="top">
                                @if (!outside()) {
                                <button type="button" libGameBtn variant="secondary" class="wide" data-testid="pack-room-shuffle" [attr.aria-disabled]="shuffling() || null" (click)="shuffle()">
                                    <app-room-icon name="wand" />{{ t(shuffling() ? 'packRooms.decor.shuffling' : 'packRooms.decor.shuffle') }}
                                </button>
                                }
                                <button type="button" libGameBtn variant="secondary" data-act="save" [attr.aria-disabled]="!unsaved() || null" (click)="perform('save')"><app-room-icon name="save" />{{ t(actKey('save')) }}</button>
                                <button type="button" libGameBtn variant="secondary" data-act="undo" [attr.aria-disabled]="!canUndo() || null" (click)="undo()"><app-room-icon name="undo" />{{ t(actKey('undo')) }}</button>
                                <button type="button" libGameBtn variant="secondary" data-act="discard" [attr.aria-disabled]="!unsaved() || null" (click)="discard()"><app-room-icon name="discard" />{{ t(actKey('discard')) }}</button>
                            </div>
                            }
                            <p class="note" [class.changed]="unsaved()" [class.sr-only]="compact() || trouble()" role="status" data-testid="pack-room-unsaved">{{ t(unsaved() ? 'packRooms.decor.unsaved' : 'packRooms.decor.allSaved') }}</p>
                            <p class="note" [class.sr-only]="!trouble()" role="status" data-testid="pack-room-chosen">{{ chosenText() }}</p>
                            @if (compact()) {
                                <button type="button" libGameBtn variant="secondary" class="finish" data-testid="select-several" [attr.aria-pressed]="decor().several" [attr.aria-disabled]="!filled() || null" (click)="flipSeveral()"><app-room-icon name="several" />{{ t('packRooms.decor.several.label') }}</button>
                            }
                            @if (compact() && !outside()) {
                                <button type="button" libGameBtn variant="secondary" class="finish" data-testid="pack-room-shuffle" [attr.aria-disabled]="shuffling() || null" (click)="shuffle()">
                                    <app-room-icon name="wand" />{{ t(shuffling() ? 'packRooms.decor.shuffling' : 'packRooms.decor.shuffle') }}
                                </button>
                            }
                            <app-pmd-tab-strip [tabs]="tabs()" [selected]="tab()" [ariaLabel]="t('packRooms.panel.label')" (selectedChange)="open($event)" />
                            @switch (tab()) {
                                @case ('home') {
                                    <div class="list" appPmdDialogScroll>
                                        <app-panel-section icon="sofa" [label]="t('packRooms.sets.title')" [info]="t('packRooms.sets.info')">
                                            @if (sets().length) {
                                                <ul class="sets" data-testid="home-sets">
                                                    @for (each of sets(); track each.key) {
                                                        <li class="set" [class.changed]="each.complete">
                                                            <strong>{{ each.name }}</strong>
                                                            <span>{{ each.text }}</span>
                                                        </li>
                                                    }
                                                </ul>
                                            } @else {
                                                <p class="note" data-testid="home-sets-none">{{ t('packRooms.sets.none') }}</p>
                                            }
                                        </app-panel-section>
                                    </div>
                                }
                                @case ('garden') {
                                    <div class="list" appPmdDialogScroll>
                                        @if (beds) {
                                            <app-panel-section icon="plant" [label]="t('packRooms.yard.beds.title')">
                                                <app-yard-beds [beds]="beds" (taken)="takeBed($event)" (nudged)="view()?.stage?.nudge($event)" (acted)="onBedAct($event)" (guide)="showPlantingGuide()" />
                                            </app-panel-section>
                                        }
                                        @if (stay?.yard?.moves) {
                                            <app-panel-section icon="kind" [label]="t('packRooms.yard.move.title')">
                                                <app-yard-moves [state]="moving()" (picked)="takeUp($event)" (nudged)="view()?.stage?.nudge($event)" (acted)="onMoveAct($event)" />
                                            </app-panel-section>
                                        }
                                    </div>
                                }
                                @case ('plan') {
                                    @if (plan(); as floors) {
                                        <app-home-plan
                                            [plan]="floors"
                                            [looks]="ownLooks()"
                                            [spot]="spot()"
                                            [most]="most()"
                                            (changed)="changePlan($event)"
                                            (chosen)="chooseSpot($event)" />
                                    }
                                }
                                @case ('pieces') {
                                    <section class="tab" [attr.aria-label]="t('packRooms.decor.pieces')">
                                        @if (catalogNote(); as note) {
                                            <p class="note" role="status" data-testid="pack-room-count">{{ note }}</p>
                                        } @else {
                                            @if (living() && !stock().length) {
                                                <p class="note" role="status" data-testid="pack-room-bare">{{ t('packRooms.stay.bare') }}</p>
                                            }
                                            <app-ware-aisles place="editor" [catalog]="stock()" [first]="tableToSetUp()" [note]="living() ? leftText : null" (picked)="add($event)" (lifted)="pieceDrag.lift($event)" />
                                        }
                                    </section>
                                }
                                @case ('options') {
                                    <div class="list options" appPmdDialogScroll>
                                        @if (designing()) {
                                            <p class="note">{{ t('packRooms.design.note') }}</p>
                                        }
                                        <app-panel-section icon="kind" [label]="t(outside() ? 'packRooms.yard.whole' : 'packRooms.decor.room')">
                                            <div class="group">
                                                @for (act of roomActs; track act) {
                                                    <button type="button" libGameBtn variant="secondary" [attr.data-act]="act" [attr.aria-disabled]="!canDo(act) || null" (click)="perform(act)">{{ t(actKey(act)) }}</button>
                                                }
                                                <button type="button" libGameBtn variant="secondary" data-testid="room-track" [attr.aria-pressed]="tracked.hasDesign(selected().id)" (click)="trackRoom()"><app-room-icon name="track" /> {{ t(trackKey()) }}</button>
                                                <lib-info-tip [label]="t('packRooms.about', { name: t(trackKey()) })"><p>{{ t(outside() ? 'packRooms.yard.trackInfo' : 'packRooms.wares.trackRoomInfo') }}</p></lib-info-tip>
                                            </div>
                                        </app-panel-section>
                                        @if (!stay) {
                                        <app-panel-section icon="use" [label]="t('packRooms.walker')">
                                            <div class="group">
                                                @for (option of speciesList; track option) {
                                                    <button type="button" libGameBtn variant="secondary" [attr.data-species]="option" [attr.aria-pressed]="species() === option" (click)="setSpecies(option)">{{ option }}</button>
                                                }
                                            </div>
                                        </app-panel-section>
                                        }
                                        <app-panel-section icon="view" [label]="t('packRooms.panel.options')">
                                            <label libGameChoice>
                                                <input type="checkbox" libGameCheckbox data-testid="pack-room-follow" [checked]="follow()" (change)="setFollow($event)" />
                                                <span>{{ t('packRooms.follow') }}</span>
                                            </label>
                                            @if (compact()) {
                                                <div class="acts camera" libRovingToolbar [attr.aria-label]="t('packRooms.tools.label')" data-testid="room-tools">
                                                    <app-view-buttons prefix="pack-room" (click)="view()?.handBack($event)" (turned)="view()?.stage?.turn($event)" (zoomed)="view()?.stage?.zoom($event)" (wasReset)="view()?.stage?.reset()" />
                                                    <app-light-buttons (click)="view()?.handBack($event)" [time]="view()?.time() ?? 'day'" (picked)="view()?.setTime($event)" />
                                                </div>
                                            }
                                            <app-room-controls />
                                        </app-panel-section>
                                    </div>
                                }
                            }
                        </div>
                </app-panel-split>
                @if (carried(); as held) {
                    <img alt="" class="carried" [class.over]="held.over" data-testid="piece-carried" width="64" height="64" [src]="pictureOf(held.piece)" [style.left.px]="held.x" [style.top.px]="held.y" />
                }
                @if (stay) {
                    <app-room-cover [open]="ready() && !asleep()" [text]="asleep() ? '' : t('packRooms.status.loading', { name: t(heading()) })" />
                }
                </div>
            }
        </app-pmd-dialog-frame>

        <ng-template #bedTools>
            @if (beds?.inHand(); as bed) {
                <p class="chip named" [class.blocked]="!!bed.trouble">
                    <strong>{{ bed.name }}</strong>
                    @if (bed.fast ?? bed.trouble; as why) {
                        <span>{{ why }}</span>
                    }
                </p>
                <div class="acts beds" libRovingToolbar [attr.aria-label]="t('packRooms.decor.pieceActs', { name: bed.name })">
                    @for (each of bedActs(); track each.act) {
                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-bed-act]="each.act" [attr.aria-label]="t(each.label)" [libTooltip]="t(each.label)" libTooltipPosition="above" [attr.aria-disabled]="(each.act === 'down' && !!bed.trouble) || beds?.busy() || null" (click)="onBedAct(each.act)">
                            @switch (each.act) {
                                @case ('down') { <app-room-icon name="done" /> }
                                @case ('turn') { <app-hud-icon name="turn-right" /> }
                                @case ('putAway') { <app-hud-icon name="bag" /> }
                                @case ('cancel') { <app-room-icon name="revert" /> }
                            }
                        </button>
                    }
                </div>
            }
        </ng-template>

        <!-- A phone's one row over the picture: the way back, which place this is, and what is done with changes. -->
        <ng-template #bar>
            @if (stay) {
                <button type="button" libGameBtn class="finish" data-testid="home-finish" (click)="finish()"><app-room-icon name="done" />{{ t('packRooms.stay.finish') }}</button>
            }
            <h2 class="title">
                <button #titleButton type="button" libGameBtn variant="secondary" class="place" data-testid="room-title" [attr.aria-label]="t('packRooms.titlePlace', { name: label(selected()) })" [attr.aria-expanded]="switcher()?.open() ?? false" (click)="switcher()?.flip()" (keydown.escape)="switcher()?.close($event)">
                    <span class="cut">{{ label(selected()) }}</span>
                    <app-hud-icon [name]="switcher()?.open() ? 'chevron-up' : 'chevron-down'" />
                </button>
            </h2>
            @if (pending()) {
                <div #pendingActs class="pending" libRovingToolbar [attr.aria-label]="t('packRooms.decor.unsaved')" data-testid="pack-room-pending">
                    @for (act of changeActs; track act) {
                        <button type="button" libGameBtn variant="secondary" libRovingToolbarItem [attr.data-act]="act" [attr.aria-label]="t(actKey(act))" [libTooltip]="t(actKey(act))" libTooltipPosition="below" [attr.aria-disabled]="(act === 'undo' && !canUndo()) || null" (click)="change(act)">
                            <app-room-icon [name]="act === 'discard' ? 'revert' : act" />
                        </button>
                    }
                </div>
            }
        </ng-template>
    `,
    styles: [
        `
            :host { display: block; }
            .note { margin: 0; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .whole { position: relative; height: 100%; display: flex; flex-direction: column; min-height: 0; }
            app-panel-split { flex: 1 1 0; }
            /* On its way from the list to the view, where the piece itself takes over. */
            .carried { position: absolute; z-index: 6; width: 64px; height: 64px; object-fit: contain; transform: translate(-50%, -75%); pointer-events: none; }
            .carried.over { visibility: hidden; }
            .over-all { flex: none; padding: var(--ui-space-2); }
            .middle { flex: 1 1 auto; position: relative; display: flex; min-width: 0; min-height: 0; }
            .top { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; --room-icon-size: 14px; --lib-game-btn-padding: 4px 5px; --lib-game-btn-min-height: var(--ui-target-min); }
            .top button { display: flex; align-items: center; justify-content: center; gap: 5px; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .top .wide { grid-column: 1 / -1; }
            .finish, .living button, .bed button { display: flex; align-items: center; justify-content: center; gap: 6px; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; --room-icon-size: 15px; --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            .finish { flex: none; }
            /* What there is to do at home, along the top of the picture. */
            .living { position: absolute; z-index: 3; top: var(--ui-space-3); left: var(--ui-space-3); right: var(--ui-space-3); display: flex; flex-wrap: wrap; gap: 4px; pointer-events: none; }
            .living button { pointer-events: auto; }
            .living button[variant='secondary'] { background-color: var(--pmd-place-panel); }
            /* Just over what is said at the picture's foot, where the eye is on whoever lies down. */
            .bed { position: absolute; z-index: 3; left: 0; right: 0; bottom: calc(var(--ui-target-min) * 2 + 16px); display: flex; justify-content: center; pointer-events: none; }
            .bed button { pointer-events: auto; }
            /* What is chosen, over the picture: at the side its piece is not, clear of the row under it and of what is said there. */
            .chosen { position: absolute; z-index: 3; right: var(--ui-space-3); bottom: calc(max(var(--ui-target-min), 25px) + 8px + var(--ui-space-3)); width: min(46%, 172px); --piece-card-wrap: wrap; --piece-card-does: 1 1 100%; }
            .chosen.left { right: auto; left: var(--ui-space-3); bottom: calc(max(var(--ui-target-min), 25px) + 34px + var(--ui-space-3)); }
            .chosen, .hold app-piece-card { border-radius: var(--ui-radius-md); background: var(--pmd-place-card); }
            .changed { color: var(--pmd-gold); }
            .head { display: flex; align-items: center; gap: var(--ui-space-2); min-width: 0; --room-icon-size: var(--ui-icon-md); --hud-icon-size: var(--ui-icon-sm); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            .head .title { flex: 1 1 0; min-width: 0; margin: 0; }
            .place { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding-inline: 8px; font: inherit; }
            .cut { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.25; }
            .pending { flex: none; display: flex; gap: 3px; }
            /* Along the picture's bottom edge, where a thumb is; the piece in hand stays in sight over it. */
            .hold { position: absolute; left: 0; right: 0; bottom: var(--ui-space-2); z-index: 3; display: flex; flex-direction: column; align-items: center; gap: 4px; pointer-events: none; }
            .hold app-piece-card { box-sizing: border-box; width: min(100% - 2 * var(--ui-space-2), 360px); padding-inline: 8px; pointer-events: auto; }
            .several { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; }
            /* Clear of the row of buttons under the picture. */
            .over-tools { bottom: calc(max(var(--ui-target-min), var(--ui-icon-md) + 10px) + 6px + 3 * var(--ui-space-2) + var(--ui-space-1)); }
            .hold .acts, .camera { display: flex; gap: 3px; }
            .camera { width: max-content; margin-bottom: var(--ui-space-2); }
            .panel.home { padding: var(--ui-space-3); background: var(--pmd-dialog-frame-pin-bg, rgb(36 50 92)); }
            .panel { position: relative; flex: 1 1 auto; display: flex; flex-direction: column; gap: var(--ui-space-2); min-width: 0; min-height: 0; }
            .idea { position: absolute; left: 50%; top: 42px; transform: translateX(-50%); display: flex; width: max-content; flex-wrap: wrap; justify-content: center; align-items: center; gap: var(--ui-space-2); max-width: 90%; box-sizing: border-box; padding: var(--ui-space-2) var(--ui-space-3); border-radius: var(--ui-radius-md); background: var(--pmd-place-card); z-index: 2; --lib-game-btn-padding: 4px 10px; --lib-game-btn-min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1))); line-height: 1.3; }
            .tab { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; gap: var(--ui-space-2); }
            .list { flex: 1 1 auto; min-height: 0; overflow-y: auto; font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .chip { margin: 0; padding: 2px 8px; border-radius: var(--ui-radius-sm); background: var(--pmd-place-panel); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.35; }
            .float { display: flex; flex-direction: column; align-items: center; gap: 3px; }
            .acts { box-sizing: border-box; padding: 3px; border-radius: var(--ui-radius-md); background: var(--pmd-place-panel); pointer-events: auto; --hud-icon-size: var(--ui-icon-md); --room-icon-size: var(--ui-icon-md); --lib-game-btn-padding: 4px; --lib-game-btn-min-height: var(--ui-target-min); }
            /* Four buttons and the arrows; the rest scroll. */
            .few { width: calc(4 * (var(--ui-icon-md) + 10px) + 3 * 3px + 2 * 14px + 12px); --lib-game-scroll-strip-gap: 3px; --lib-game-scroll-strip-arrow-width: 14px; --lib-game-scroll-strip-arrow-gap: 2px; }
            .beds { display: flex; gap: 3px; }
            .named { display: flex; flex-wrap: wrap; justify-content: center; gap: 0 8px; }
            .named.blocked { outline: 2px solid #ff3b30; }
            .held .acts { pointer-events: none; }
            .group { display: flex; flex-wrap: wrap; align-items: center; gap: var(--ui-space-2); --lib-game-btn-padding: 4px 8px; --lib-game-btn-min-height: var(--ui-target-min); font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1))); line-height: 1.2; }
            .stay { display: grid; grid-template-columns: 1fr 1fr; margin-bottom: var(--ui-space-3); gap: 4px; --room-icon-size: 16px; --lib-game-btn-padding: 6px 8px; --lib-game-btn-min-height: var(--ui-target-min); }
            .stay button { display: flex; align-items: center; gap: 8px; text-align: start; }
            .sets { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
            .set { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 8px; line-height: 1.35; }
            .options { display: flex; flex-direction: column; gap: var(--ui-space-4); }
            @media (max-aspect-ratio: 1/1) {
                .top { grid-template-columns: 1.9fr 1fr 1fr 1.1fr; }
                .top .wide { grid-column: auto; }
                .top button { padding-inline: 5px; }
            }
            /* A phone held sideways: a wider panel, its buttons on one line. */
            @media (max-height: 500px) and (min-aspect-ratio: 1/1) {
                .panel { flex: none; gap: 4px; }
                /* The furniture has pages: as many tiles as there is room for, and nothing to scroll. */
                .panel:has(> .tab) { flex: 1 1 0; }
                .top { grid-template-columns: 1.7fr 1fr 1fr 1.1fr; }
                .top .wide { grid-column: auto; }
                .top button { padding-inline: 5px; }
                .list { flex: none; overflow: visible; }
            }
        `,
    ],
})
export class PackRoomDialogComponent {
    private readonly dialogs = inject(DialogService);
    private readonly ref = inject<DialogRef<unknown>>(DialogRef);
    private readonly leftOff = inject(LeftOffService);
    private readonly loadPieces = inject(PACK_ROOM_CATALOG_LOADER);
    private readonly loadNature = inject(NATURE_CATALOG_LOADER);
    private readonly translations = inject(TranslationService);
    /** Whoever of the party is in the same room is seen here, with what they open, light and turn. */
    private readonly together = inject(RoomSyncService);
    private readonly leaving = inject(DestroyRef);
    private readonly media = inject(PmdPointerMediaService);
    private readonly bindings = inject(InputBindingsService);

    /** The gate, read once: a closed one renders the notice and builds nothing. */
    protected readonly allowed = packsOn();
    protected readonly stay = inject<HomeStay | null>(DIALOG_DATA, { optional: true });
    protected readonly heading = computed(() => (this.outside() ? 'packRooms.yard.name' : this.stay ? 'packRooms.stay.title' : 'packRooms.title'));
    private readonly homes = inject(PackHomeService);
    private readonly crashes = inject(CrashReportService);
    /** The developers' rooms stay in this browser; a player's are in the save. */
    protected readonly kept: PackRoomStageDeps['kept'] = this.stay ? {
        read: id => this.homes.home().rooms[id]?.pieces ?? null,
        write: (id, pieces) => this.homes.keepRoom(id, { pieces }, piece => this.wareOf(piece)),
    } : KEPT;
    protected readonly speciesList = PACK_ROOM_SPECIES;
    protected readonly rooms = this.stay
        ? [setIn(BIG_HOME, startPlan(this.stay.rooms)), ...(this.stay.yard ? [yardSet(this.stay.yard)] : []), ...DESIGN_ROOMS]
        : [BIG_HOME, ...DESIGN_ROOMS, ...PACK_ROOM_SETS, ...PACK_ROOM_EXTRAS];

    protected readonly selected = signal<PackRoomSet>(this.stay ? this.rooms.find(({ id }) => id === (this.stay?.start === 'yard' ? YARD_ID : BIG_HOME.id)) ?? this.rooms[0] : this.rooms.find(({ id }) => id === this.leftOff.get('room', '')) ?? PACK_ROOM_SETS[0]);
    protected readonly species = signal<PackRoomSpecies>(PACK_ROOM_SPECIES[0]);
    /** Only the developers' look at the rooms has the camera on the whole room at first. */
    protected readonly follow = signal(!!this.stay && this.stay.start !== 'yard');
    /** Whether the editor is open: always, but for a player who only came home. */
    protected readonly decorating = signal(!this.stay || this.stay.start === 'yard');
    protected readonly templateHouse = DESIGN_ROOMS[0];

    protected readonly pieceActs = PACK_ROOM_PIECE_ACTS;
    protected readonly roomActs = ROOM_ACTS;
    protected readonly icons = ACT_ICONS;
    private readonly split = viewChild(PanelSplitComponent);
    protected readonly tab = signal<Tab>('pieces');
    protected readonly tabs = computed<readonly PmdTab<Tab>[]>(() => [
        ...(this.outside() ? [{ key: 'garden', label: this.t('packRooms.yard.tab') } as const] : this.living() ? [{ key: 'home', label: this.t('packRooms.sets.title') } as const] : []),
        ...(this.plan() ? [{ key: 'plan', label: this.t('packRooms.home.tab') } as const] : []),
        { key: 'pieces', label: this.t('packRooms.panel.pieces') },
        { key: 'options', label: this.t('packRooms.panel.options') },
    ]);
    protected readonly shuffling = signal(false);
    protected readonly decor = signal<DecorState>(DECOR_IDLE);
    /** Something asked for that did not come: a piece, or a room anew. */
    protected readonly trouble = signal<string | null>(null);
    /** The pack's pieces: null until asked for, empty when its server did not answer. */
    private readonly catalog = signal<readonly CatalogPiece[] | null>(null);
    /** A design room has what the shop has, and the player's home whatever they own: the Crafting Table and some of what the old furniture became are of rooms the shop does not show. */
    protected readonly stock = computed(() => {
        const own = this.living();
        const catalog = this.catalog() ?? [];
        if (!own) return this.plan() ? catalog.filter(({ file }) => waresRoom(file)) : catalog;
        const outside = this.outside();
        // One of each ware with any left: several pieces of a room may be the same one.
        const seen = new Set<string>();
        return catalog.filter(piece => {
            const ware = wareId(piece);
            return !(outside && piece.hangs) && !seen.has(ware) && this.leftOf(ware) > 0 && !!seen.add(ware);
        });
    });
    /** The Crafting Table of a player who has one and has put none out, in the house or in the yard: it has a button of its own, and is first in the list. */
    protected readonly tableToSetUp = computed(() => {
        if (!this.living() || this.standing().has(CRAFTING_TABLE_WARE) || this.elsewhere().has(CRAFTING_TABLE_WARE)) return null;
        return this.stock().find(piece => wareId(piece) === CRAFTING_TABLE_WARE) ?? null;
    });
    /** Whether the player's own home is on show, where only what they have can be put. */
    protected readonly living = computed(() => this.stay !== null && (this.selected().id === BIG_HOME.id || this.outside()));
    /** Whether the ground outside is on show. */
    protected readonly outside = computed(() => this.selected().id === YARD_ID);
    protected readonly most = computed(() => (this.living() ? this.stay!.rooms : Infinity));
    /** What of each ware stands in the room now. */
    private readonly standing = computed(() => {
        this.decor();
        this.shown();
        this.filled();
        return countWares(this.view()?.stage?.standing() ?? [], piece => this.wareOf(piece));
    });
    /** What of each ware stands in the other of the home and the yard, as saved. */
    private readonly elsewhere = computed(() => countWares(this.homes.home().rooms[this.outside() ? BIG_HOME.id : YARD_ID]?.pieces ?? [], piece => this.wareOf(piece)));
    private readonly shown = signal(0);
    private readonly packSets = computed(() => packSets(this.catalog() ?? []));
    /** The sets each room of the player's home has something of, by the room. */
    private readonly setsByRoom = computed(() => {
        const plan = this.plan();
        if (!this.living() || !plan) return [];
        this.decor();
        this.shown();
        this.filled();
        const standing = this.view()?.stage?.standing() ?? [];
        return plan.rooms.map(room => {
            const { minX, maxX, minZ, maxZ } = floorOf(plan, room);
            // What hangs on a wall is just outside the floor.
            const its = standing.filter(({ x, z }) => x > minX - WALL_REACH && x < maxX + WALL_REACH && z > minZ - WALL_REACH && z < maxZ + WALL_REACH);
            return { room: room.id, sets: setsIn(this.packSets(), new Set(its.flatMap(piece => this.wareOf(piece) ?? []))) };
        });
    });
    protected readonly sets = computed(() => this.setsByRoom()
        .flatMap(({ room, sets }) => sets.map(each => ({ room, ...each })))
        .sort((a, b) => b.placed / b.set.needed - a.placed / a.set.needed)
        .slice(0, SETS_LISTED)
        .map(({ room, set, placed, complete }) => ({
            key: `${room}/${set.room.id}`,
            name: this.label(set.room),
            complete,
            text: complete ? this.t(letsSleep(set) ? 'packRooms.sets.sleep' : 'packRooms.sets.finished') : this.t('packRooms.sets.progress', { placed, needed: set.needed }),
        })));
    private readonly bedrooms = computed<readonly number[]>(
        () => this.setsByRoom().filter(({ sets }) => sets.some(({ set, complete }) => complete && letsSleep(set))).map(({ room }) => room),
        { equal: (a, b) => a.join() === b.join() },
    );
    protected readonly leftText = (piece: CatalogPiece): string => this.t('packRooms.stay.left', { count: this.leftOf(wareId(piece)) });
    /** The walls and floors to choose from: at home, the bought ones, the first ones and what is up already. */
    protected readonly ownLooks = computed<HomeLooks>(() => {
        const looks = this.looks();
        if (!this.living()) return looks;
        const owned = this.homes.owned();
        const rooms = [...startPlan(Infinity).rooms, ...(this.savedPlan()?.rooms ?? []), ...(this.plan()?.rooms ?? [])];
        const walls = new Set(rooms.flatMap(room => Object.values(room.looks)));
        const floors = new Set(rooms.map(({ floor }) => floor));
        return {
            ...looks,
            walls: looks.walls.filter(({ file }) => walls.has(file) || owned[lookWare('Wall', file)]),
            floors: looks.floors.filter(({ file }) => floors.has(file) || owned[lookWare('Floor', file)]),
        };
    });
    protected readonly catalogNote = computed(() => {
        const catalog = this.catalog();
        if (!catalog) return this.t('packRooms.decor.loading');
        return catalog.length ? null : this.t('packRooms.status.unreachable', { url: PACK_ROOM_LOCAL_GAME });
    });
    protected readonly tracked = inject(WaresTrackedService);
    /** The plan of the home on show, as it is now and as it was last saved; and what was changed, to undo. */
    protected readonly plan = computed(() => planOf(this.selected()));
    private readonly savedPlan = signal<HomePlan | null>(null);
    protected readonly steps = signal<readonly PlanStep[]>([]);
    /** Steps of the plan since the last save. */
    private planEdits = 0;
    protected readonly spot = signal<HomeSpot>(NOWHERE);
    protected readonly unsaved = computed(() => this.decor().unsaved || this.plan() !== this.savedPlan());
    protected readonly looks = signal<HomeLooks>(NO_LOOKS);
    protected readonly designing = computed(() => isDesignRoom(this.selected()));
    protected readonly entry = computed(() => {
        const { piece } = this.decor();
        return piece ? catalogEntry(this.catalog() ?? [], piece) : undefined;
    });
    protected readonly chosenName = computed(() => this.entry()?.label ?? this.decor().chosen ?? '');
    /** The chosen piece if the shop has it: only that can be marked there. */
    protected readonly sold = computed(() => {
        const ware = this.entry();
        return ware && waresRoom(ware.file) ? ware : undefined;
    });

    /** Several are chosen, or being chosen: they have their own few buttons, and nothing that is one piece's. */
    protected readonly grouped = computed(() => this.decor().several || this.decor().count > 1);
    /** The piece the keys are at, and whether it is one of them. */
    protected readonly cursorText = computed(() => {
        const { cursor, following } = this.decor();
        return cursor && !following ? this.t(cursor.chosen ? 'packRooms.decor.several.at' : 'packRooms.decor.several.notAt', { name: cursor.name }) : '';
    });
    protected readonly groupActs = GROUP_ACTS;
    /** Why the group stopped, or what to do while none is chosen. */
    protected readonly groupNote = computed(() => {
        const { bound, count, fits } = this.decor();
        if (bound) return this.t('packRooms.decor.several.wall');
        if (!fits) return this.t('packRooms.use.blocked');
        return count ? null : this.t('packRooms.decor.several.how');
    });

    protected flipSeveral(): void {
        if (!this.filled()) return;
        this.view()?.stage?.setSeveral(!this.decor().several);
        this.view()?.focusKeys();
    }

    protected canGroup(act: (typeof GROUP_ACTS)[number]): boolean {
        const { count, turns } = this.decor();
        return count > 0 && (act !== 'turnRight' || turns);
    }

    protected performGroup(act: (typeof GROUP_ACTS)[number] | 'done'): void {
        if (act !== 'done' && !this.canGroup(act)) return;
        if (act === 'putAway') {
            void this.putGroupAway();
            return;
        }
        this.view()?.stage?.decorate(act);
        if (act !== 'turnRight') this.view()?.focusKeys();
    }

    /** Several at once are asked about, with how many. */
    protected async putGroupAway(): Promise<void> {
        const { count } = this.decor();
        if (this.askingAway || !count) return;
        const sure = count < 2 || await this.askAway(count);
        if (this.destroyed) return;
        if (sure && this.decor().count === count) this.view()?.stage?.decorate('putAway');
        this.view()?.focusKeys();
    }

    /** Whether so many pieces may be put away; false while that is being asked already. */
    private async askAway(count: number): Promise<boolean> {
        if (this.askingAway) return false;
        this.askingAway = true;
        try {
            return await this.dialogs.confirm({
                title: this.t('packRooms.decor.several.away', { count }),
                body: this.t('packRooms.decor.several.awayBody'),
                confirmLabel: this.t('packRooms.decor.act.putAway'),
                cancelLabel: this.t('packRooms.leave.stay'),
                defaultTo: 'cancel',
            });
        } finally {
            this.askingAway = false;
        }
    }
    private askingAway = false;

    /** Start over: the player's own home and yard have no arrangement to go back to, so every piece is put away. */
    private async startOver(): Promise<void> {
        const count = this.living() ? this.view()?.stage?.pieces().length ?? 0 : 0;
        if (count > 1 && !(await this.askAway(count))) return;
        if (!this.destroyed) this.carryOut('startOver');
    }

    /** The set it is of, and its size. */
    protected readonly chosenDetails = computed(() => {
        const { piece } = this.decor();
        return piece ? this.detailsOf(piece.file, this.entry()) : [];
    });
    protected readonly chosenPrice = computed(() => {
        const ware = this.entry();
        if (ware && prizeWallOf(wareId(ware))) return this.t('packRooms.wares.prize');
        if (ware && isCraftOnly(wareId(ware))) return this.t('packRooms.wares.crafted');
        return ware && waresRoom(ware.file) ? this.t('packRooms.wares.price', { price: warePrice(ware).toLocaleString(documentLocale()) }) : '';
    });
    protected readonly chosenText = computed(() => {
        const trouble = this.trouble();
        if (trouble) return trouble;
        const { chosen, following, count } = this.decor();
        if (this.grouped()) {
            return `${this.cursorText()} ${this.t('packRooms.decor.several.count', { count })}`.trim();
        }
        if (!chosen) return this.t('packRooms.decor.none');
        return this.t(following ? 'packRooms.decor.holding' : 'packRooms.decor.chosen', { name: this.chosenName() });
    });

    protected readonly view = viewChild(RoomViewComponent);
    protected readonly card = viewChild<string, ElementRef<HTMLElement>>('card', { read: ElementRef });
    private readonly loadLooks = inject(HOME_LOOKS_LOADER);
    private asking: Promise<boolean> | null = null;
    /** The player's home comes up out of black, all of it at once, as soon as its walls stand or it is known that they will not. */
    protected readonly ready = signal(false);
    /** Its furniture is there too: nothing is used or moved before. */
    protected readonly filled = computed(() => this.view()?.filled() ?? false);
    protected readonly canSleep = signal(false);
    protected readonly asleep = signal(false);
    private night = false;
    private readonly cover = viewChild(RoomCoverComponent);
    private readonly fadeMs = inject(UiSettingsService).reduceMotion() ? 0 : BALANCE.homeRoomFadeMs;
    /** The way out is being taken, and then all is black and the dialog may go. */
    private going = false;
    private gone = false;
    private destroyed = false;

    constructor() {
        // The icons go with the last change: whoever pressed one there is given the view's button.
        effect(() => {
            if (!this.pending() && untracked(this.pendingActs)?.nativeElement.contains(document.activeElement)) this.view()?.focusKeys();
        });
        // Heard here from the start: a browser asks only what was there before the finger came down.
        inject<ElementRef<HTMLElement>>(ElementRef).nativeElement.addEventListener('touchmove', this.pieceDrag.keepStill, { passive: false });
        if (this.stay) this.homes.decorating.set(true);
        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            this.pieceDrag.dispose();
            if (this.stay) this.homes.decorating.set(false);
            this.beds?.close();
        });
        if (!this.allowed) return;
        afterNextRender(() => void this.arrive());
        effect(() => {
            const bedrooms = this.bedrooms();
            this.view()?.stage?.setBedrooms(bedrooms);
        });
        void this.loadLooks().then(looks => !this.destroyed && this.looks.set(looks), () => undefined);
        void this.loadCatalog();
    }

    /** The dialog's close check: a changed room is asked about first, and closes when it is answered. The player's home is walked out of. */
    mayClose(): boolean {
        if (this.gone) return true;
        if (this.stay) {
            // A pad's B, wherever it is pressed: one step back first, as Escape.
            if (this.stepBack()) return false;
            if (this.stay.start !== 'yard' && this.decorating()) void this.walk();
            else void this.goOut();
            return false;
        }
        if (!this.changed) return true;
        void this.settled().then(may => may && this.ref.close());
        return false;
    }

    /** Out of the door, once all is black in here: the camp comes up out of a black of its own. */
    protected async goOut(): Promise<void> {
        if (this.going || this.night || !(await this.settled()) || this.destroyed || this.going) return;
        this.going = true;
        await this.cover()?.drop();
        this.gone = true;
        this.ref.close();
    }

    /** A night in the bed or on the couch they are on, and up in it the next morning. */
    protected async sleep(): Promise<void> {
        const night = this.stay?.night;
        if (!night || !this.canSleep() || this.night || this.going) return;
        this.night = true;
        try {
            if (!(await night.ask()) || this.destroyed) return;
            this.asleep.set(true);
            const [tell] = await Promise.all([night.pass(), pause(this.fadeMs + NIGHT_MS)]);
            this.view()?.setTime('day');
            this.asleep.set(false);
            await pause(this.fadeMs);
            await tell();
        } catch (error) {
            this.crashes.reportRejection('PackRoomDialog.sleep')(error);
        } finally {
            this.night = false;
            this.asleep.set(false);
            if (!this.destroyed) this.view()?.focusKeys();
        }
    }

    /** Open the editor, on the home or on the template house. */
    protected async decorate(set?: PackRoomSet): Promise<void> {
        const { stage } = this.view() ?? {};
        if (this.decorating() || !stage || !this.filled() || this.night) return;
        this.decorating.set(true);
        this.follow.set(false);
        stage.setFollow(false, true);
        stage.setDecorating(true);
        if (set) await this.enter(set);
        this.view()?.focusKeys();
    }

    /** The editor, with the table in hand to put down. */
    protected async setUpTable(table: CatalogPiece): Promise<void> {
        if (!this.filled() || this.going) return;
        await this.decorate();
        if (this.decorating() && !this.destroyed) await this.add(table);
    }

    /** F, as in the yard; nothing is typed while walking. */
    protected onDecorateKey(event: Event): void {
        if (!this.stay || this.decorating()) return;
        event.preventDefault();
        event.stopPropagation();
        void this.decorate();
    }

    /** Done decorating: back to walking round the home, or out to the yard it was opened from. */
    protected finish(): void {
        if (this.stay?.start === 'yard') void this.goOut();
        else void this.walk();
    }

    private async walk(): Promise<void> {
        if (!(await this.settled()) || this.destroyed) return;
        const { stage } = this.view() ?? {};
        this.chooseSpot({ ...this.spot(), wall: null });
        this.decorating.set(false);
        this.follow.set(true);
        stage?.setDecorating(false);
        stage?.setFollow(true, true);
        // From the yard or the template house, or with walls that were not kept: home as it is saved.
        if (this.selected().id !== BIG_HOME.id || this.plan() !== this.savedPlan()) await this.enter(this.rooms[0]);
        this.view()?.focusKeys();
    }

    /** The saved home is read before anything of it is shown: a room shown empty could be saved empty. */
    private async arrive(): Promise<void> {
        if (this.stay) {
            try {
                await this.homes.load();
            } catch (error) {
                this.crashes.reportRejection('PackRoomDialog.home')(error);
                this.trouble.set(this.t('packRooms.stay.unread'));
                this.ready.set(true);
                return;
            }
        }
        if (this.destroyed) return;
        await this.enter(this.selected());
        await this.view()?.drawn();
        this.ready.set(true);
        if (this.stay && !this.destroyed) this.view()?.focusKeys();
    }

    /** The Crafting window, over the room; what is made there for the home is in its list at once. */
    protected async craft(): Promise<void> {
        if (!this.stay || this.decorating() || this.night || this.going || this.crafting) return;
        this.crafting = true;
        try {
            await firstValueFrom(this.dialogs.openDialog(CRAFTING_DIALOG, { data: { station: CRAFTING_TABLE_STATION } }).closed, { defaultValue: undefined });
        } finally {
            this.crafting = false;
            if (!this.destroyed) this.view()?.focusKeys();
        }
    }

    private crafting = false;

    /** An act's own key, while there is nothing to decorate and nothing over the room. */
    protected onActKey(event: KeyboardEvent): void {
        if (!this.stay || this.decorating() || event.repeat || event.defaultPrevented) return;
        const acts = this.stay.acts.filter(({ action }) => action);
        const action = this.bindings.actionFor(event, acts.map(act => act.action!));
        const act = action && acts.find(each => each.action === action);
        if (!act) return;
        event.preventDefault();
        event.stopPropagation();
        void this.doAct(act);
    }

    /** `aria-keyshortcuts` for an act with a binding. */
    protected actKeys({ action }: HomeAct): string | null {
        this.bindings.bindings();
        return action ? keyShortcuts(this.bindings.keysFor(action)) : null;
    }

    protected async doAct({ run }: HomeAct): Promise<void> {
        const others = await run();
        if (others && this.stay && !this.destroyed) this.view()?.stage?.setBodies(this.stay.leader, others);
    }

    private wareOf(piece: { readonly file: number; readonly name: string }): string | null {
        const entry = catalogEntry(this.catalog() ?? [], piece);
        return entry ? wareId(entry) : null;
    }

    private leftOf(ware: string): number {
        return this.toFurnish(ware) - (this.standing().get(ware) ?? 0);
    }

    /** How many of a ware the player has for the room on show. */
    private toFurnish(ware: string): number {
        return this.homes.count(ware) - (this.elsewhere().get(ware) ?? 0);
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected label(set: PackRoomSet): string {
        return roomLabel((key, params) => this.t(key, params), set);
    }

    /** The set a piece is of, and its size. */
    private detailsOf(file: number, ware: CatalogPiece | undefined): string[] {
        const of = this.setOf(file);
        const set = of ? [this.t('packRooms.decor.partOf', { set: of })] : [];
        if (!ware) return set;
        const [w, d, h] = ware.size.map(side => (side < 0.095 ? side.toFixed(2) : side.toFixed(1)));
        return [...set, this.t('packRooms.decor.size', { w, d, h })];
    }

    /** The name of the room a file's furniture is a set of. */
    protected setOf(file: number): string {
        const set = waresRoom(file);
        return set ? this.label(set) : '';
    }

    /** A wall is let go of when what is changed of it goes out of sight. */
    protected open(tab: Tab): void {
        this.tab.set(tab);
        if (!this.stay) this.leftOff.set(`room-tab:${this.plan() ? 'home' : 'room'}`, tab);
        if (tab !== 'plan' && this.spot().wall) this.chooseSpot({ ...this.spot(), wall: null });
    }

    protected async onPick(set: PackRoomSet): Promise<void> {
        if (set.id === this.selected().id || !(await this.settled())) return;
        await this.enter(set);
    }

    /** Show a room as it was last saved. */
    private async enter(set: PackRoomSet): Promise<void> {
        this.beds?.putBack();
        const start = planOf(set);
        const plan = start && readPlan(this.stay ? this.homes.home().rooms[set.id]?.plan : KEPT.read(`${set.id}:plan`), start);
        const next = plan ? setIn(set, plan) : set;
        this.steps.set([]);
        this.planEdits = 0;
        this.savedPlan.set(plan);
        this.spot.set({ room: plan?.rooms[0].id ?? 1, wall: null });
        this.trouble.set(null);
        // Room after room opens on the list that was open: a home's own, and every other room's.
        if (this.stay) this.tab.set(this.living() ? 'pieces' : 'plan');
        else {
            this.tab.set(this.leftOff.get<Tab>(`room-tab:${plan ? 'home' : 'room'}`, plan ? 'plan' : 'pieces'));
            this.leftOff.set('room', set.id);
        }
        await this.choose(next);
        this.shown.update(count => count + 1);
    }

    /** The home to another plan, its furniture kept by the walls it stood at. */
    protected async changePlan(plan: HomePlan): Promise<void> {
        const before = this.plan();
        const stage = this.view()?.stage;
        if (!before || !stage || plan === before) return;
        const pieces = stage.pieces();
        // A room taken out of the home takes what stands in it along.
        const spot = this.spot();
        const gone = pieces.length - refitPieces(pieces, before, plan).length;
        if (gone > 1 && !(await this.askAway(gone))) {
            // The plan has moved on to a room that stays; back to the one that does too.
            if (!this.destroyed && this.plan() === before) this.chooseSpot(spot);
            return;
        }
        if (this.destroyed || this.plan() !== before) return;
        this.reshape(plan, undefined, () => {
            this.planEdits++;
            this.steps.update(steps => [...steps.slice(-59), { plan: before, pieces, after: JSON.stringify(stage.pieces()) }]);
        });
    }

    /** On a phone (owner 2026-12-23): what is done with changes stands over the view as icons, and only while there are any. */
    protected readonly compact = computed(() => this.media.phone());
    /** What stands in the picture's scrolling row on a phone, and what is left along the top. */
    protected readonly tucked = computed(() => (this.compact() && !this.decorating() ? this.stay?.acts.find(act => act.tucks) : undefined));
    protected readonly topActs = computed(() => this.stay?.acts.filter(act => act !== this.tucked()) ?? []);
    protected readonly barred = computed(() => this.allowed && this.compact() && this.decorating());
    protected readonly pending = computed(() => this.compact() && this.unsaved() && !this.decor().trying);
    protected readonly changeActs = CHANGE_ACTS;
    /** What stands under the picture on a phone; moving it is dragging it. */
    protected readonly holdActs = ['turnLeft', 'turnRight', 'putAway'] as const;
    protected readonly switcher = viewChild(RoomSwitcherComponent);
    private readonly titleButton = viewChild<string, ElementRef<HTMLElement>>('titleButton', { read: ElementRef });
    /** A phone says how to choose a piece until one was moved, and then whether all is saved. */
    protected readonly learned = signal(KEPT.read('hint') === true);
    protected focusTitle(): void {
        this.titleButton()?.nativeElement.focus({ preventScroll: true });
    }

    private readonly pendingActs = viewChild<ElementRef<HTMLElement>>('pendingActs');

    protected change(act: (typeof CHANGE_ACTS)[number]): void {
        if (act === 'undo') this.undo();
        else if (act === 'discard') void this.discard();
        else this.perform(act);
    }

    protected readonly canUndo = computed(() => this.decor().canUndo || this.steps().length > 0 || (this.outside() && !!this.beds?.canUndo()));

    /** Whatever was changed last goes back, a wall or a piece. */
    protected undo(): void {
        const step = this.steps().at(-1);
        const stage = this.view()?.stage;
        if (!stage) return;
        if (this.outside() && this.beds?.canUndo() && (!this.decor().canUndo || JSON.stringify(stage.pieces()) === this.bedStep)) {
            void this.beds?.undo();
            return;
        }
        // The furniture has been moved since the wall was: that first.
        if (this.decor().canUndo && (!step || JSON.stringify(stage.pieces()) !== step.after)) {
            this.perform('undo');
            return;
        }
        if (!step) return;
        this.steps.update(steps => steps.slice(0, -1));
        this.planEdits--;
        this.reshape(step.plan, step.pieces);
    }

    /** One after another, however fast they are asked for. */
    private building: Promise<unknown> = Promise.resolve();
    private reshape(plan: HomePlan, exactly?: readonly DecorPiece[], done?: () => void): void {
        const before = this.plan()!;
        const set = setIn(this.selected(), plan);
        this.selected.set(set);
        if (!roomById(plan, this.spot().room)) this.spot.set({ room: plan.rooms[0].id, wall: null });
        else if (this.spot().wall && !stretches(plan).some(({ key }) => key === this.spot().wall)) this.chooseSpot({ ...this.spot(), wall: null });
        this.building = this.building.then(async () => {
            const built = await this.view()?.stage?.reshape(set, pieces => refitPieces(pieces, before, plan), exactly);
            if (built) done?.();
        }).catch((error: unknown) => console.error('[Furnished rooms]', error));
    }

    protected chooseSpot(spot: HomeSpot): void {
        this.spot.set(spot);
        this.view()?.stage?.markWall(spot.wall);
    }

    /** A wall or a floor that was pressed is chosen, with either button; what can be done with it is in the panel, clear of the view. */
    protected onPress({ spot, menu }: RoomPress): void {
        if (!this.decorating()) return;
        if (spot?.kind === 'wall' || spot?.kind === 'floor') {
            this.chooseSpot({ room: spot.room, wall: spot.kind === 'wall' ? spot.key : null });
            if (spot.kind === 'floor' && !menu) return;
            this.tab.set('plan');
            this.split()?.open();
        } else if (this.spot().wall) this.chooseSpot({ ...this.spot(), wall: null });
    }

    /** Escape lets go of the chosen wall first, wherever the focus is, and shuts the dialog only after that. */
    protected escape(event: Event): void {
        if (!this.stepBack()) {
            if (!this.spot().wall) return;
            this.chooseSpot({ ...this.spot(), wall: null });
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /** What of the yard is in hand goes back, or a group is left; false when there is neither. */
    private stepBack(): boolean {
        if (this.moving().which) this.onMoveAct('cancel');
        else if (this.beds?.inHand()) void this.onBedAct('cancel');
        else if (this.grouped()) this.leaveGroup();
        else return false;
        return true;
    }

    /** One step back: what is in hand, then choosing several, then what is chosen. */
    private leaveGroup(): void {
        const { several, following } = this.decor();
        const stage = this.view()?.stage;
        if (following) stage?.putBack();
        else if (several) stage?.setSeveral(false);
        else stage?.choosePiece(null);
        this.view()?.focusKeys();
    }

    protected onDecor(state: DecorState): void {
        this.decor.set(state);
        if (state.unsaved && !this.learned()) {
            this.learned.set(true);
            KEPT.write('hint', true);
        }
        if (state.chosen) this.trouble.set(null);
    }

    /** Follow everything in this room, as it stands now, in the shop; or stop. */
    protected trackRoom(): void {
        const catalog = this.catalog() ?? [];
        const pieces = this.view()?.stage?.pieces() ?? [];
        this.tracked.toggleDesign(this.selected().id, pieces.flatMap(piece => catalogEntry(catalog, piece) ?? []).filter(({ file }) => waresRoom(file)));
    }

    protected setSpecies(species: PackRoomSpecies): void {
        this.species.set(species);
        this.view()?.stage?.setSpecies(species);
    }

    protected setFollow(event: Event): void {
        this.follow.set((event.target as HTMLInputElement).checked);
        this.view()?.stage?.setFollow(this.follow());
    }

    protected actKey(act: PackRoomDecorAct): string {
        return `packRooms.decor.act.${act}`;
    }

    protected canDo(act: PackRoomDecorAct): boolean {
        const { chosen, canUndo, changed, following, unsaved } = this.decor();
        switch (act) {
            case 'next': return !following;
            case 'undo': return canUndo;
            case 'startOver': return changed;
            case 'save': case 'discard': return unsaved || this.unsaved();
            default: return chosen !== null;
        }
    }

    protected perform(act: PackRoomDecorAct): void {
        if (!this.canDo(act)) return;
        if (act === 'startOver') void this.startOver();
        else this.carryOut(act);
    }

    private carryOut(act: PackRoomDecorAct): void {
        this.view()?.stage?.decorate(act);
        if (act === 'save') this.keepPlan();
        // Its buttons go with the piece: the keys go back to the view, not to nothing.
        if (!this.decor().chosen) this.view()?.focusKeys();
    }

    protected async add(piece: CatalogPiece): Promise<void> {
        if (!this.mayAdd(piece)) return;
        const added = await this.view()?.stage?.addPiece(piece.file, piece.name);
        if (this.destroyed) return;
        if (added === true) this.view()?.focusKeys();
        else this.tellLost(piece, added);
    }

    /** Whether there is one left, and room for it. */
    private mayAdd(piece: CatalogPiece): boolean {
        this.trouble.set(null);
        if (this.living() && this.leftOf(wareId(piece)) < 1) return false;
        const most = mostPieces(this.selected().id);
        if ((this.view()?.stage?.pieces().length ?? 0) < most) return true;
        this.trouble.set(this.t('packRooms.decor.full', { most }));
        return false;
    }

    private tellLost(piece: CatalogPiece, added: false | 'indoors' | undefined): void {
        if (added) this.trouble.set(this.t('packRooms.yard.indoors', { name: pieceName(piece) }));
        else this.trouble.set(this.t('packRooms.decor.notAdded', { name: pieceName(piece) }));
    }

    /** A piece dragged out of the list: its picture goes with the pointer, and over the view it is the piece itself, held where it would stand. */
    protected readonly carried = signal<{ readonly piece: CatalogPiece; readonly x: number; readonly y: number; /** It is in the room. */ readonly over: boolean } | null>(null);
    protected readonly pictureOf = piecePicture;
    private readonly whole = viewChild<ElementRef<HTMLElement>>('whole');
    private loading: Promise<boolean | 'indoors' | undefined> | null = null;
    private loaded = false;
    protected readonly pieceDrag = new PieceDrag({
        start: (piece, at) => {
            if (!this.decorating() || !this.filled() || this.carried() || !this.mayAdd(piece)) return false;
            this.loaded = false;
            this.loading = Promise.resolve(this.view()?.stage?.loadPiece(piece.file, piece.name));
            void this.loading.then(done => {
                if (this.carried()?.piece !== piece) return;
                if (done !== true) {
                    this.pieceDrag.stop();
                    this.tellLost(piece, done);
                    return;
                }
                this.loaded = true;
                if (this.pieceDrag.active) this.carryTo(this.at);
            });
            this.carried.set({ piece, x: 0, y: 0, over: false });
            this.carryTo(at);
            return true;
        },
        move: at => this.carryTo(at),
        drop: at => void this.letGo(at),
        cancel: () => this.endCarry(),
    });
    private at: PagePoint = { x: 0, y: 0 };

    private overView({ x, y }: PagePoint): boolean {
        return !!document.elementFromPoint(x, y)?.closest('.middle');
    }

    private carryTo(at: PagePoint): void {
        const held = this.carried();
        const box = this.whole()?.nativeElement;
        if (!held || !box) return;
        this.at = at;
        const over = this.loaded && this.overView(at);
        if (over) this.view()?.stage?.carry(held.piece, at.x, at.y);
        else if (held.over) this.view()?.stage?.carry(null);
        // The place is drawn larger on a large screen: a point of the page is less far along it.
        const rect = box.getBoundingClientRect();
        const zoom = rect.width / box.offsetWidth || 1;
        this.carried.set({ ...held, x: (at.x - rect.left) / zoom, y: (at.y - rect.top) / zoom, over });
    }

    /** Let go over the view it is put down, if it fits there; anywhere else it stays in the list. */
    private async letGo(at: PagePoint): Promise<void> {
        const held = this.carried();
        // Dropped before its file came: it waits where it was dropped.
        const there = !!held && this.overView(at) && (await this.loading) === true;
        if (!held || this.carried()?.piece !== held.piece || this.destroyed) return;
        if (there && !held.over) this.carryTo(at);
        const lies = there && this.view()?.stage?.land(at.x, at.y);
        this.endCarry();
        if (lies) this.view()?.focusKeys();
        else if (there) this.trouble.set(this.t('packRooms.use.blocked'));
    }

    private endCarry(): void {
        if (this.carried()?.over) this.view()?.stage?.carry(null);
        this.carried.set(null);
    }

    /** The house or the shop of the yard in hand. */
    protected readonly moving = signal<MoveState>(NOT_MOVING);

    protected onMoving(state: MoveState): void {
        this.moving.set(state);
    }

    /** Take the house or the shop up. What it stands on is kept at once, so the furniture round it is settled first. */
    protected async takeUp(which: CampMovable | null): Promise<void> {
        if (!this.outside()) return;
        if (which && (!(await this.settled()) || this.destroyed)) return;
        this.beds?.putBack();
        this.view()?.stage?.takeUp(which);
        if (!which) return;
        this.tab.set('garden');
        this.view()?.focusKeys();
    }

    protected onMoveAct(act: MoveAct): void {
        const stage = this.view()?.stage;
        if (act === 'home') stage?.sendHome();
        else if (act === 'cancel') stage?.takeUp(null);
        else stage?.setDown();
        // Its buttons went with it: the keys go back to the view, not to nothing.
        if (!this.moving().which) this.view()?.focusKeys();
    }

    // ─── the garden beds ───

    /** The player's own yard has them; nothing else on show here does. */
    protected readonly beds: YardBedsService | null = this.stay?.beds ?? null;
    /** Something of the yard is in hand: the house, the shop or a bed. */
    protected readonly carrying = computed(() => this.moving().which !== null || !!this.beds?.inHand());
    protected readonly bedActs = computed<readonly { readonly act: BedAct; readonly label: string }[]>(() => {
        const held = this.beds?.inHand();
        if (!held) return [];
        const acts: readonly (BedAct | false)[] = [!held.fast && 'down', held.turns && 'turn', !held.fresh && 'putAway', 'cancel'];
        return acts.filter(act => act !== false).map(act => ({ act, label: `packRooms.yard.beds.${act === 'down' && held.plant ? 'plant' : act}` }));
    });
    /** The furniture as it stood when a bed was last kept: untouched since, Undo is the bed's. */
    private bedStep = '';

    /** A bed pressed in the picture is taken up; the ground beside the one in hand puts that down. */
    protected async pressBed(id: string | null): Promise<void> {
        if (this.beds?.inHand()?.fast) this.beds?.putBack();
        else if (this.beds?.inHand() && !(await this.keepBed())) return;
        if (id === null || !(await this.settled()) || this.destroyed) return;
        this.beds?.takeUp(id);
        this.view()?.focusKeys();
    }

    /** One of the list, brought out in front of whoever walks there, who would hide it. What is unsaved is settled first, as a bed is kept at once. */
    protected async takeBed(row: BedRow): Promise<void> {
        const { stage } = this.view() ?? {};
        const yard = this.stay?.yard;
        if (!stage || !yard || !(await this.settled()) || this.destroyed) return;
        const at = stage.pose();
        const taken = this.beds?.take(row, at && { x: Math.floor(at.x + yard.w / 2), y: Math.floor(at.z + yard.d / 2) + 1 });
        if (taken && !this.beds?.inHand()?.fast) this.view()?.focusKeys();
    }

    protected showPlantingGuide(): void {
        this.dialogs.openDialog(PLANTING_GUIDE_DIALOG);
    }

    protected async onBedAct(act: BedAct): Promise<void> {
        const held = this.beds?.inHand();
        if (!held) return;
        if (act === 'turn') {
            this.beds?.turn();
            return;
        }
        if (act === 'cancel') this.beds?.putBack();
        else if (act === 'down') await this.keepBed();
        else if (!held.grown || (await this.givesUpPlant(held.name))) {
            if (await this.beds?.putAway()) this.markBedStep();
        }
        if (!this.destroyed && !this.beds?.inHand()) this.view()?.focusKeys();
    }

    private async keepBed(): Promise<boolean> {
        const kept = (await this.beds?.setDown()) ?? false;
        if (kept) this.markBedStep();
        return kept;
    }

    private markBedStep(): void {
        this.bedStep = JSON.stringify(this.view()?.stage?.pieces() ?? []);
    }

    private givesUpPlant(name: string): Promise<boolean> {
        return this.dialogs.confirm({
            title: this.t('packRooms.yard.beds.giveUp.title', { name }),
            body: this.t('packRooms.yard.beds.giveUp.body'),
            confirmLabel: this.t('packRooms.yard.beds.putAway'),
            cancelLabel: this.t('packRooms.yard.beds.giveUp.keep'),
            defaultTo: 'cancel',
        });
    }

    protected readonly trackKey = computed(() => (this.outside() ? 'packRooms.yard.track' : 'packRooms.wares.trackRoom'));

    /** Every change since the last save, undone: the furniture and the walls. Nothing brings them back, so more than one is asked about. */
    protected async discard(): Promise<void> {
        if (!this.unsaved()) return;
        if (this.decor().edits + Math.abs(this.planEdits) > 1) {
            const sure = await this.dialogs.confirm({
                title: this.t('packRooms.discard.title'),
                body: this.t('packRooms.discard.body'),
                confirmLabel: this.t('packRooms.leave.discard'),
                cancelLabel: this.t('packRooms.leave.stay'),
                defaultTo: 'cancel',
            });
            if (!sure || this.destroyed || !this.unsaved()) return;
        }
        this.view()?.stage?.decorate('discard');
        if (this.plan() !== this.savedPlan()) await this.enter(this.selected());
    }

    private keepPlan(): void {
        const plan = this.plan();
        if (!plan || plan === this.savedPlan()) return;
        if (this.stay) this.homes.keepRoom(this.selected().id, { plan });
        else KEPT.write(`${this.selected().id}:plan`, plan);
        this.savedPlan.set(plan);
        this.planEdits = 0;
    }

    /** Show the room, or the home's chosen one, furnished another way: nothing is changed until it is kept. */
    protected async shuffle(): Promise<void> {
        if (this.shuffling()) return;
        this.shuffling.set(true);
        this.trouble.set(null);
        try {
            this.view()?.stage?.setStock(this.living() ? {
                wareOf: piece => this.wareOf(piece),
                count: ware => this.toFurnish(ware),
                files: [...new Set(Object.keys(this.homes.owned()).map(ware => Number(ware.split('/')[0])).filter(Number.isFinite))],
            } : null);
            const done = await this.view()?.stage?.suggest(this.plan() ? this.spot().room : undefined);
            if (!done && !this.destroyed) this.trouble.set(this.t('packRooms.decor.notShuffled'));
        } finally {
            this.shuffling.set(false);
        }
    }

    protected keepIdea(): void {
        this.view()?.stage?.keepIdea();
        this.view()?.focusKeys();
    }

    protected dropIdea(): void {
        this.view()?.stage?.dropIdea();
        this.view()?.focusKeys();
    }

    private get changed(): boolean {
        return this.unsaved();
    }

    /** Ask what to do with a changed room; answers whether it may be left. */
    private settled(): Promise<boolean> {
        if (!this.changed) return Promise.resolve(true);
        return this.asking ??= (async () => {
            const answer = await firstValueFrom(this.dialogs.open<LeaveDecoratingDialogComponent, LeaveDecoratingData, LeaveDecorating>(LeaveDecoratingDialogComponent, { data: { yard: this.outside() } }).closed);
            this.asking = null;
            if (!answer || this.destroyed) return false;
            this.view()?.stage?.decorate(answer);
            if (answer === 'save') this.keepPlan();
            return true;
        })();
    }

    private async loadCatalog(): Promise<void> {
        this.catalog.set(null);
        const pieces = await this.loadPieces().catch(() => []);
        if (!this.destroyed) this.catalog.set(pieces);
        // The nature models' own list, for who has any: nothing sells them, so nobody else is shown it.
        if (!this.stay || !pieces.length) return;
        await this.homes.load().catch(() => undefined);
        if (!natureOf(Object.keys(this.homes.owned())).length) return;
        const nature = await this.loadNature().catch(() => []);
        if (!this.destroyed) this.catalog.set([...pieces, ...nature]);
    }

    private async choose(set: PackRoomSet): Promise<void> {
        this.selected.set(set);
        await this.view()?.show(set, stage => {
            if (this.stay) {
                // Whoever of the party is visiting is seen in here.
                this.leaving.onDestroy(this.together.attach(stage, this.stay.key));
                stage.setBodies(this.stay.leader, this.stay.others);
                stage.setFollow(this.follow());
            } else {
                this.leaving.onDestroy(this.together.attach(stage));
                stage.setSpecies(this.species());
            }
            stage.setDecorating(this.decorating());
        });
    }
}
