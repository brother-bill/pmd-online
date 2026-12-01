import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    computed,
    effect,
    inject,
    input,
    signal,
    untracked,
    afterNextRender,
    viewChild,
} from '@angular/core';
import { Injector } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadInputDevice, LibGamepadService, LibIconComponent, LibToolTipDirective, type LibIconName } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { HOME_3D_DEVICE, type Home3dDeviceBlock } from '../../services/home-3d-capability';
import { View3dHandoverService } from '../../services/view-3d-handover.service';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { HomeEditorControlsHintService } from '../../services/home-editor-controls-hint.service';
import type { CatalogueRow } from '../../services/home-editor.store';
import type { FurnitureSetProgress } from '../../lib/furniture-sets';
import { furnitureSetOf } from '../../lib/furniture-sets';
import { flowerEditorThumb } from '../../lib/flower-strip';
import type { FlowerEditorThumb } from '../../lib/flower-strip';
import { getFurnitureDef } from '../../../../shared/config/furniture-registry';
import { hiddenIn3d } from '../../../../shared/config/flat-furniture-3d.config';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { AssetService } from '../../../../core/services/asset.service';
import {
    CAMP_3D_TURN_ACTIONS,
    HOME_EDITOR_ACTIONS,
    INPUT_ACTIONS,
} from '../../../../shared/config/input-bindings.config';
import type { InputAction } from '../../../../shared/config/input-bindings.config';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { HudDockItemDirective } from '../../../../shared/components/overlays/hud-dock/hud-dock-item.directive';
import { DECORATE_BLOCK_KEYS } from '../../lib/decorate-entry';
import type { PmdTab } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorListDirective } from '../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../../../shared/components/cursor-list/pmd-cursor-row.directive';
import { HomeResidentsDialogComponent } from '../dialog/home-residents-dialog/home-residents-dialog.component';
import { openControlsDialog } from '../../../../core/dialogs/controls.dialog';
import { AutoScrollOverflowDirective } from '../../../../shared/directives/auto-scroll-overflow.directive';
import { HomePieceToolbarComponent } from './piece-toolbar/home-piece-toolbar.component';
import { editorCursorWords } from '../../lib/editor-cursor-words';
import { View3dPhoneService } from '../../services/view-3d-phone.service';
import { TouchDeckYieldService } from '../../../../core/services/touch-device/touch-deck-yield.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { PmdBandSheetDirective } from '../../../../shared/directives/band-sheet.directive';

/** The Bag drawer's tabs (#4474 part 3), in the strip's order: Furniture, Sets, Wall & floor. */
type BagTab = 'palette' | 'sets' | 'swatches';

/**
 * The header's icons, ngx-ui's `lib-icon` names, as the piece toolbar's are
 * (`piece-toolbar.config.ts`). Done's is the 3D surface's too. Never CDN art:
 * the `icon/Editor_Done` and `icon/Editor_Bag` sheets these used to name
 * were never uploaded, so every editor session asked for both and got two
 * 404s (found 2026-11-28), and the Bag always fell back to its words.
 */
export const DONE_ICON: LibIconName = 'check';
const BAG_ICON: LibIconName = 'shopping_bag';

/** Why the 3D view is off, in words — literal keys, so `i18n-keys.spec.ts` sees each. */
const VIEW_3D_BLOCK_KEYS: Readonly<Record<Home3dDeviceBlock, string>> = {
    'no-webgl': 'story.home.editor.view-3d-off.no-webgl',
};

/** One line of the (screen-reader) legend: the player's glyph and what it does here. */
interface LegendEntry {
    readonly glyph: string;
    readonly label: string;
}

/**
 * U+200B, the character that makes a repeated live-region message a NEW
 * string. Named because it is invisible in source as well as on screen, and
 * an unexplained one is indistinguishable from a paste accident.
 */
const ZERO_WIDTH_SPACE = '\u200B';

/** `aria-keyshortcuts` for bound key tokens ("?" → `?`, `shift+/` → `Shift+/`, `g` → `G`), or null with none. */
export function keyShortcuts(keys: readonly string[]): string | null {
    if (keys.length === 0) return null;
    return keys
        .map(key => key.split('+').map(part => (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1))).join('+'))
        .join(' ');
}

/** Counter for each editor copy's legend id (see `legendId`). */
let legendIds = 0;

/**
 * The only editor actions a HELD button or key repeats. `LibGamepadService`
 * auto-repeats every action after 250ms and a keyboard repeats every key, and
 * for the cursor that is the point — hold to walk. For the verbs it is a
 * second command nobody gave: A takes a piece AND carries the player to the
 * room, so a long press would take it and then put it down wherever the
 * cursor happened to be; a long B would put it back and then close the
 * editor. Everything else fires once per press.
 */
const REPEATING_ACTIONS: ReadonlySet<InputAction> = new Set([
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_RIGHT,
]);

/**
 * The walker's keys as the four directions, in the 3D view only (ticket
 * #1583, step 3: "arrows/WASD keep moving the cursor"). In 2D they are the
 * walker's, and the editor never took them; in 3D there is no walker, and
 * the dialog layer's own W/A/S/D mirror stands down for the docked editor
 * (`DialogInputClaim.selfDriven`), so without this they did nothing.
 */
const WALKER_DIRECTIONS: Readonly<Record<string, InputAction>> = {
    w: INPUT_ACTIONS.HOME_UP,
    a: INPUT_ACTIONS.HOME_LEFT,
    s: INPUT_ACTIONS.HOME_DOWN,
    d: INPUT_ACTIONS.HOME_RIGHT,
};

/**
 * The home placement editor's Angular half (design doc 22 §5.4/§5.5).
 *
 * The CURSOR lives in the Phaser scene, over the real room with the real
 * sprites and the real depth sorting; this is the PALETTE, docked in screen
 * space, plus every input binding. Both are views of `HomeEditorStore`.
 *
 * Accessibility is structural here, not decorative. Every operation has a
 * keyboard, a pad and a touch route — no drag-only and no pointer-only
 * anything (WCAG 2.1.1 / 2.5.7) — and both routes end in ONE method,
 * `dispatch(action)`: the keydown listener turns a key into an action, the
 * pad subscription turns a button into the same action, and neither can grow
 * an ability the other lacks. Validity is announced as words in a live region
 * as well as tinted on the cursor.
 *
 * WHICH INPUT WORLD: this screen is Angular UI, so it lives in the
 * `LibGamepadService` world end to end — the Phaser side must not poll the
 * pad while the editor is open (doc 22 §5.5). It used to: `PlotScene` polled
 * button 3 for "toggle the editor" at the same time this overlay treated it
 * as "open / next pane", so opening by pad was a coin flip between the two
 * handlers and pressing it INSIDE the editor closed the whole thing. The
 * overlay is the single owner of that button now.
 *
 * WHICH KEY: never a literal. `InputBindingsService` owns the map, this
 * component asks it which action a press means, and the pad registration is
 * rebuilt from the same map by an `effect` — so a remap applies at once, to
 * both worlds, without reopening the editor.
 *
 * The palette is a list of buttons with a roving tabindex: the highlight and
 * the DOM focus are the same thing, so arrows/d-pad move both and a screen
 * reader reads each row as it is reached. The highlight is ALSO drawn from
 * state (`.row.highlight`), because programmatic focus from a pad press does
 * not match `:focus-visible`. Tab is deliberately NOT bound — it belongs to
 * the browser's focus order (2.1.2).
 *
 * THE LOOP ON A PAD (owner, 2026-09-23: "pressing A on a controller does not
 * place an item"). Taking a piece CARRIES the player to the room, so the pad
 * loop is A, aim, A; B walks back out one step at a time. Since #4474 part 3
 * (owner: the decorating UI was "cluttered and complex") the room is not a
 * pane any more: the Bag drawer (Furniture, Sets, Wall & floor, tabs of the
 * shared `PmdTabStripComponent`, so LB/RB and Q/E switch them as in every
 * dialog) is open while the hands are empty and shuts when a piece is taken;
 * the Bag button or B opens it again. Every verb on a piece (Rotate, Free,
 * Place, Lift, Put away, Undo) is the piece toolbar's, drawn over the room
 * in 2D and in 3D; the header is one row: Done, the room switch, the 2D/3D
 * toggle, the Bag and Controls. Docked in 3D (owner playtest 2026-11-21),
 * Done is the surface's large button on its bar instead, and the toggle is
 * a small "2D view" icon button with a tooltip, leading the row.
 */
@Component({
    selector: 'app-home-editor',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.docked]': 'docked()',
        '(document:keydown)': 'onKeydown($event)',
    },
    imports: [LibGameButtonDirective, LibIconComponent, LibToolTipDirective,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        AutoScrollOverflowDirective,
        HudDockItemDirective,
        HomePieceToolbarComponent,
        PmdBandSheetDirective,
    ],
    template: `
        <!-- The house's two actions, for keyboard, pad and touch. Each is an
             item of the HUD dock (#3112), after the chat's corner and the 3D
             walk view's "2D view", rather than a row in its own corner of
             the design box: Decorate nearer the corner, Residents beyond it,
             which is also their focus order. The label names the real key
             or pad button, bare on touch (boundPrompt).
             Decorate follows ONE rule (decorate-entry.ts, store.entry()):
             on the player's own ground it is always there, in the room and
             in the yard (where it walks in and opens on the Yard); where it
             cannot open (a tent, a frozen lot) it stays reachable,
             aria-disabled, and a press says why beside it. -->
        @if (decorateShown() && (!hudPanel.holdsHud() || doorNotice())) {
        <ng-template appHudDockItem [dockOrder]="20">
            <!-- Not while a walking 3D view's phone row draws Decorate as
                 an icon (owner 2026-11-23, View3dHudPanelService):
                 then only a refused press's line docks here. -->
            @if (!hudPanel.holdsHud()) {
            <button #decorateButton type="button" libGameBtn variant="secondary" class="dock-button decorate"
                [attr.aria-disabled]="decorateBlock() ? 'true' : null"
                [attr.aria-describedby]="decorateBlock() ? decorateReasonId : null"
                (click)="decorate()">{{ inputDevice.boundPrompt(t('story.home.editor.action.decorate'), actions.HOME_EDITOR) }}</button>
            @if (decorateBlock()) {
            <span class="sr-only" [id]="decorateReasonId">{{ decorateReason() }}</span>
            }
            }
            @if (doorNotice(); as notice) {
            <p class="dock-notice" role="status">{{ notice }}</p>
            }
        </ng-template>
        }
        <!-- A friend plot (doc 22 §6.4) has a lot, not a house: nobody lives there.
             Not while the 3D house's phone row draws Residents as an icon
             (owner 2026-11-30, View3dHudPanelService). -->
        @if (store.insideHouse() && !store.open() && !docked() && !store.plotTarget() && !hudPanel.holdsHud()) {
        <ng-template appHudDockItem [dockOrder]="21">
            <button type="button" libGameBtn variant="secondary" class="dock-button" (click)="openResidents()">{{ inputDevice.boundPrompt(t('story.home.residents.title'), actions.HOME_RESIDENTS) }}</button>
        </ng-template>
        }
        @if (store.reconciliationNotice()) {
        <p class="announce reconciliation-notice"
            [attr.role]="speaks() ? 'status' : null"
            [attr.aria-live]="speaks() ? 'polite' : 'off'">{{ reconciliationNotice() }}</p>
        }
        @if (store.open()) {
        <div class="editor-root">
            <!-- In place over the canvas, or, on a phone held upright, a
                 sheet in the band under the canvas (bandSheet): the 16:9
                 strip left the Bag a 218x121 px corner with 24 px buttons
                 and 10 px text (ticket 5245). -->
            <ng-template [appPmdBandSheet]="bandSheet()">
            <app-pmd-dialog-frame
                #paletteFrame
                class="palette-frame"
                [class.bag-shut]="!store.bagOpen()"
                [class.band-sheet]="bandSheet()"
                role="region"
                [attr.aria-label]="editorTitle()"
                scroll="none">
                <div pmdDialogHeader>
                    <!-- The heading the region is named by, for a reader's
                         heading list. Off screen since #4474 part 3 (owner:
                         the decorating UI was "cluttered and complex"): the
                         header is ONE row of buttons. -->
                    <h2 class="title sr-only">{{ editorTitle() }}</h2>
                    <!-- The header row: Done (2D only: docked, Done is the
                         3D surface's large button on its bar), the room
                         switch, the 2D/3D toggle, the Bag and Controls.
                         Every verb on a piece is the piece toolbar's. -->
                    <div class="header-row">
                        <!-- Docked, the one 2D/3D toggle (owner playtest
                             2026-11-21: "the 2D view button should be
                             moved/tinier"): a small icon button among these
                             secondary controls, first in the row, so it is
                             the farthest of them from Done. Named by its
                             words; ngx-ui's tooltip shows them with the key
                             on hover, on focus and on a press. -->
                        @if (to2dButton()) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action to-2d"
                            [attr.aria-label]="t('story.home.view3d.to-2d')"
                            [attr.aria-keyshortcuts]="view3dShortcut()"
                            [libTooltip]="to2dTooltip()"
                            libTooltipPosition="above"
                            libTooltipClass="pmd-hud-tooltip"
                            (click)="toggle3d()">
                            <lib-icon name="2d" />
                        </button>
                        }
                        @if (!docked()) {
                        <button type="button" libGameBtn variant="secondary" class="action done" [disabled]="store.saving()" (click)="done()">
                            <lib-icon class="action-icon" [name]="DONE_ICON" />
                            {{ t('story.home.editor.action.done') }}
                        </button>
                        }
                        @if (store.rooms().length > 1) {
                        <div class="rooms" role="group" [attr.aria-label]="t('story.home.editor.rooms')">
                            @for (room of store.rooms(); track room.id; let i = $index) {
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="action"
                                [attr.aria-pressed]="i === store.activeRoomIndex()"
                                [class.active]="i === store.activeRoomIndex()"
                                [disabled]="store.saving()"
                                (click)="store.selectRoom(i)">
                                {{ roomLabel(room.id) }}
                            </button>
                            }
                        </div>
                        }
                        <!-- The 2D/3D toggle (ticket #1583), in the 2D editor
                             only. Absent unless the feature is on; disabled,
                             with the reason in words below, on a device that
                             cannot draw it. -->
                        @if (view3dButton(); as view) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="action view-3d"
                            [attr.aria-pressed]="home3d.isOpen()"
                            [disabled]="view.block !== null"
                            [attr.aria-describedby]="view.block ? 'home-editor-view-3d-reason' : null"
                            (click)="toggle3d()">
                            @if (view3dGlyph()) {
                            <span class="glyph" aria-hidden="true">{{ view3dGlyph() }}</span>
                            }
                            {{ t('story.home.editor.action.view-3d') }}
                        </button>
                        }
                        <!-- The Bag: opens and shuts the drawer. An icon, named
                             in words (its label and tooltip); expanded says
                             which. -->
                        <button
                            #bagButton
                            type="button"
                            libGameBtn variant="secondary" class="action bag"
                            [attr.aria-label]="t('story.home.editor.action.bag')"
                            [attr.title]="t('story.home.editor.action.bag')"
                            [attr.aria-expanded]="store.bagOpen()"
                            (click)="toggleBag()">
                            <lib-icon class="action-icon" [name]="BAG_ICON" />
                        </button>
                        <!-- The one way to the key list (owner playtest
                             2026-10-07: the controls "should be in an options
                             menu"). The key legend, the "how to decorate"
                             sentence and the 3D gestures are the Controls
                             dialog's, opened at the home's section. -->
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="controls-button"
                            [attr.aria-keyshortcuts]="controlsShortcut()"
                            [attr.aria-describedby]="legend().length > 0 ? legendId : null"
                            (click)="openControls()">
                            <span class="glyph" aria-hidden="true">{{ controlsGlyph() }}</span>
                            {{ t('story.home.editor.action.controls') }}
                        </button>
                    </div>
                </div>

                @if (store.bagOpen()) {
                <!-- The Bag drawer (#4474 part 3): Furniture, Sets and Wall &
                     floor as the tabs of ONE panel, open while the hands are
                     empty and shut while a piece is carried to the room. -->
                <div class="bag" role="group" [attr.aria-label]="t('story.home.editor.action.bag')">
                <!-- The Bag's header: the room and its slots. -->
                <p class="status">
                    {{ roomName() }} ·
                    {{ t('story.home.editor.slots', slotParams()) }}
                </p>
                <!-- The shared strip, so LB/RB (Q/E) switch the Bag's tabs
                     exactly as they switch tabs in every dialog, with the
                     same device-following cue beside it. owner="overlay"
                     because this is not a CDK pane. -->
                <app-pmd-tab-strip
                    #strip="pmdTabStrip"
                    class="tabs"
                    [owner]="docked() ? 'surface' : 'overlay'"
                    [tabs]="tabs()"
                    [selected]="activeTab()"
                    [ariaLabel]="t('story.home.editor.action.bag')"
                    (selectedChange)="showTab($event)" />
                @switch (activeTab()) { @case ('palette') {
                <!-- A list of BUTTONS, not a listbox: role="option" may not
                     own an interactive descendant, and the row has to stay a
                     real button so Enter/Space/click are the browser's. The
                     roving tabindex is what makes it one tab stop. -->
                <div
                    class="pane"
                    role="tabpanel"
                    [id]="strip.panelId('palette')"
                    [attr.aria-labelledby]="strip.tabId('palette')">
                <!-- Docked, the rows 3D draws nothing for are left out
                     (#4720), and one plain line says so, only when an owned
                     piece was. -->
                @if (paletteLeftOut()) {
                <p class="palette-note">{{ t('story.home.editor.2d-only') }}</p>
                }
                <ul
                    class="rows"
                    [appPmdCursorList]="paletteRows()"
                    pageSize="auto"
                    arrowsOut="pass"
                    #list="appPmdCursorList"
                    [ariaLabel]="t('story.home.editor.tab.palette')">
                    @for (slot of list.window(); track slot.item.furnitureId) {
                    @let row = slot.item;
                    <li
                        class="row"
                        [appPmdCursorRow]="slot"
                        [class.selected]="row.furnitureId === store.heldFurnitureId()"
                        [class.highlight]="slot.active">
                        <button
                            type="button"
                            class="row-button"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.aria-pressed]="row.furnitureId === store.heldFurnitureId()"
                            [attr.aria-label]="rowLabel(row)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="takeRow(row.furnitureId)">
                            @if (!isArtPending(row)) {
                            <!-- An animated row's PNG is the whole strip —
                                 up to ten frames side by side (doc 30 §3.2).
                                 The span clips it to its own height, which
                                 IS frame 0, because every strip's frames are
                                 square. Still an <img>, so a 404 falls back
                                 to the placeholder like every other row. -->
                            @if (flowerThumb(row.furnitureId); as flower) {
                            <!-- A flower bed on its stage strips (v2): the
                                 bloom frame of the base strip, and the same
                                 frame of the white petals strip multiplied by
                                 the colour the stock blooms, as the garden
                                 draws it. -->
                            <span class="thumb flower">
                                <img
                                    alt=""
                                    [src]="propUrl(flower.base)"
                                    (error)="onBrokenAsset(row.furnitureId)" />
                                <span
                                    class="petals"
                                    aria-hidden="true"
                                    [style.background-image]="cssUrl(flower.petals)"
                                    [style.mask-image]="cssUrl(flower.petals)"
                                    [style.background-color]="tint(flower.tint)"></span>
                            </span>
                            } @else {
                            <span class="thumb" [class.strip]="row.def.animated">
                                <img
                                    alt=""
                                    [src]="propUrl(row.def.baseTexture)"
                                    (error)="onBrokenAsset(row.furnitureId)" />
                            </span>
                            }
                            } @else {
                            <!-- No art yet: a tinted SWATCH, never a broken
                                 image and never the bare word "art" (doc 22
                                 §8 — the placeholder is a first-class state,
                                 and the owner read "Wooden Chair … art" as a
                                 rendering bug, playtest 2026-09-15). The
                                 swatch carries the piece's tint; the badge on
                                 the meta line below carries the WORDS, so the
                                 state is never colour alone (1.4.1). -->
                            <span
                                class="thumb placeholder"
                                aria-hidden="true"
                                [style.background]="tint(row.def.tint)"></span>
                            }
                            <span class="row-text">
                                <span class="row-name" appAutoScrollLine>{{ t(row.def.nameKey) }}</span>
                                <!-- One line box for every count of badges, so
                                     the rows stay pixel-uniform — which is
                                     what pageSize="auto" measures one stride
                                     for (doc 29 §3.6). -->
                                <span class="row-meta">
                                    <span class="row-layer">{{ layerLabel(row.def.layer) }}</span>
                                    <span class="row-count">×{{ row.owned }}</span>
                                    @if (isArtPending(row)) {
                                    <span class="row-pending">
                                        {{ t('story.home.editor.art-pending') }}
                                    </span>
                                    }
                                    <!-- Which row is selected was carried by a
                                         blue tint alone (1.4.1). The word is
                                         the state. -->
                                    @if (row.furnitureId === store.heldFurnitureId()) {
                                    <span class="row-held">
                                        {{ t('story.home.editor.in-hand') }}
                                    </span>
                                    }
                                    <!-- The set the piece belongs to, in
                                         words (#4820 part 5): the rows are
                                         grouped by set, and this is what
                                         says where one group ends. Last, so
                                         a long set name pans rather than
                                         pushing the in-hand badge off. -->
                                    @if (rowSetName(row); as setName) {
                                    <span class="row-set" appAutoScrollLine>{{ setName }}</span>
                                    }
                                </span>
                            </span>
                        </button>
                    </li>
                    } @empty {
                    <!-- With everything owned left out, the note above is
                         the whole story: "No furniture yet" would be false. -->
                    @if (!paletteLeftOut()) {
                    <li class="row empty">{{ t('story.home.editor.palette-empty') }}</li>
                    }
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
                </div>
                } @case ('swatches') {
                <div
                    class="pane"
                    role="tabpanel"
                    [id]="strip.panelId('swatches')"
                    [attr.aria-labelledby]="strip.tabId('swatches')">
                <ul
                    class="rows"
                    [appPmdCursorList]="store.swatches()"
                    pageSize="auto"
                    arrowsOut="pass"
                    #list="appPmdCursorList"
                    [ariaLabel]="t('story.home.editor.tab.swatches')">
                    @for (slot of list.window(); track slot.item.swatchId) { @let row = slot.item;
                    <li class="row" [appPmdCursorRow]="slot" [class.highlight]="slot.active">
                        <button
                            type="button"
                            class="row-button"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.aria-label]="swatchLabel(row.def.themeName, row.def.section)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="applySwatch(row.swatchId)">
                            <span class="row-text">
                                <span class="row-name" appAutoScrollLine>{{ row.def.themeName }}</span>
                                <span class="row-meta">
                                    <span class="row-layer">
                                        {{ sectionLabel(row.def.section) }}
                                    </span>
                                </span>
                            </span>
                        </button>
                    </li>
                    } @empty {
                    <li class="row empty">{{ t('story.home.editor.swatches-empty') }}</li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
                </div>
                } @case ('sets') {
                <!-- The room's furniture sets (doc 58 §4.2.1): how far along
                     each one is and what it still lacks, which is the
                     shopping and crafting list. One row per set, in table
                     order; a row's "yes" picks up the first missing piece
                     the player owns. Complete is said in words, never by
                     the tint alone (1.4.1). -->
                <div
                    class="pane"
                    role="tabpanel"
                    [id]="strip.panelId('sets')"
                    [attr.aria-labelledby]="strip.tabId('sets')">
                <ul
                    class="rows"
                    [appPmdCursorList]="store.sets()"
                    pageSize="auto"
                    arrowsOut="pass"
                    #list="appPmdCursorList"
                    [ariaLabel]="t('story.home.editor.tab.sets')">
                    @for (slot of list.window(); track slot.item.set.id) { @let row = slot.item;
                    <li
                        class="row"
                        [appPmdCursorRow]="slot"
                        [class.highlight]="slot.active"
                        [class.complete]="row.complete">
                        <button
                            type="button"
                            class="row-button"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.aria-label]="setRowLabel(row)"
                            (focus)="list.pointTo(slot.index)"
                            (click)="takeSetRow(row.set.id)">
                            <span class="row-text">
                                <span class="row-name" appAutoScrollLine>{{ t(row.set.nameKey) }}</span>
                                <span class="row-meta">
                                    <span class="row-count">{{ setProgress(row) }}</span>
                                    <span class="row-set-detail" appAutoScrollLine>{{ setDetail(row) }}</span>
                                </span>
                            </span>
                            <!-- What "yes" will do, on the cursor row only:
                                 the piece that will land in hand, named
                                 before the press. One row at a time, so the
                                 pane stays a list rather than a wall of
                                 buttons (owner, 2026-10-07). -->
                            @if (slot.active && setAction(row); as action) {
                            <span class="row-action" aria-hidden="true" appAutoScrollLine>{{ action }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
                </div>
                } }
                </div>
                }

                <div class="footer" pmdDialogFooter>
                    <!-- The live line: what the editor just DID or just
                         refused, on screen and in the live region at once
                         (WCAG 4.1.3; playtest 2026-09-15: "it just dead
                         clicks a lot"), and, while a piece is in hand,
                         whether it fits here and which way it faces (doc 73
                         §6: 2D draws a free heading as its nearest
                         quarter-turn). Those were the Cursor pane's; the
                         piece's own name is the carry bar's. One live region
                         at a time: while the 3D view is up the docked copy
                         speaks and this one, under the surface, is silent. -->
                    <p
                        class="announce"
                        [class.bad]="announcementIsRefusal()"
                        [attr.role]="speaks() ? 'status' : null"
                        [attr.aria-live]="speaks() ? 'polite' : 'off'">
                        <span class="announce-text">{{ announcement() }}</span>
                        @if (carryStatus(); as status) {
                        <span class="carry-status" [class.bad]="!validOk()">{{ status }}</span>
                        }
                    </p>
                    <!-- The first-time tip: one line, once per device
                         (HomeEditorControlsHintService), never a panel. -->
                    @if (controlsHint.visible()) {
                    <p class="controls-hint">
                        <span class="controls-hint-text">{{ controlsHintText() }}</span>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="hint-dismiss"
                            [attr.aria-label]="t('story.home.editor.controls-hint-dismiss')"
                            (click)="controlsHint.dismiss()">
                            <span aria-hidden="true">×</span>
                        </button>
                    </p>
                    }
                    <!-- The legend, for a screen reader only: what each
                         button does here, read off the player's bindings, as
                         the Controls button's description. "hidden" and
                         still read: aria-describedby names it directly. -->
                    @if (legend().length > 0) {
                    <ul class="legend" hidden [id]="legendId" [attr.aria-label]="t('story.home.editor.legend.label')">
                        @for (entry of legend(); track entry.label) {
                        <li class="legend-entry">{{ entry.glyph }} {{ entry.label }}</li>
                        }
                    </ul>
                    }
                    @if (view3d()?.block; as block) {
                    <p id="home-editor-view-3d-reason" class="view-reason">{{ t(VIEW_3D_BLOCK_KEYS[block]) }}</p>
                    }
                </div>
            </app-pmd-dialog-frame>
            </ng-template>

            @if (!docked()) {
            <!-- The 2D room's description, for a reader only: where the
                 cursor is and what stands there (the Cursor pane's last two
                 lines; the 3D canvas's name says them in 3D). It is where
                 focus is parked when a piece is taken, so a reader hears
                 the room, and the keys that reach it are the editor's own
                 (document listener). -->
            <p #roomFocus class="room-focus sr-only" tabindex="-1" data-lib-focus-target>{{ roomDescription() }}</p>
            @if (!home3d.isOpen()) {
            <!-- The piece toolbar (#4474) over the 2D room, at the anchor
                 the plot scene publishes. Under the 3D view the surface
                 draws its own. -->
            <app-home-piece-toolbar class="piece-toolbar-2d" (left)="focusRoom()" />
            }
            }
        </div>
        }
    `,
    styles: [
        `
            /* Docked in the 3D view (ticket #1583, step 3): a DESIGN-SPACE
               island inside the full view's screen space, so every length
               below means what it means over the canvas. The surface zooms
               by --ui-magnification; dividing that by the design font scale
               leaves --ui-scale, which is the design box's own geometric
               scale, and the font scale goes back to the design one. The
               design box is this island, measured as a container (the root
               below is the size container), not the canvas box. */
            :host(.docked) {
                position: absolute;
                inset: 0;
                z-index: 2;
                display: block;
                pointer-events: none;
                zoom: calc(1 / var(--ui-design-font-scale, 3));
                --ui-font-scale: var(--ui-design-font-scale, 3);
                --ui-box-w: 100cqw;
                --ui-box-h: 100cqh;
            }

            /* No chat pill floats over the full view, so the palette may
               run to the bottom of the island. The full view keeps the
               island inside the screen's safe area (full-view.component.ts),
               so the home indicator is never under it. --home3d-editor-top
               is the room the surface's bar takes over the island in a phone
               on its side (the side sheet below). */
            :host(.docked) .palette-frame {
                top: calc(var(--home3d-editor-gutter, 16px) + var(--home3d-editor-top, 0px));
                right: var(--home3d-editor-gutter, 16px);
                bottom: var(--home3d-editor-gutter, 16px);
                width: var(--home3d-editor-width, min(560px, calc(var(--ui-box-w, 1920px) - 32px)));
            }

            /* THE PHONE SHEET (owner 2026-11-30, an iPhone 13 Pro held
               upright: the browser was "way too tiny and doesn't take up the
               available space"). Under 600 CSS px the overlay gives the
               docked editor the bottom half of the screen
               (home-3d-overlay.component.ts), and in it every target is a
               finger's: the Bag's rows are tiles at least 64 CSS px tall
               with a 48 px picture and 14 px names, the tabs and the header's
               buttons 44 px, the meta lines 12 px. Real px in this island
               are design px times --ui-scale (the full view's
               magnification over the island's 1 / font scale), so each is
               divided by it, as the 24.5px targets below are. The list still
               pages (doc 29: a retro list has no scrollbar), and its rail's
               chevrons and the d-pad turn its pages.
               A phone on its side (2026-11-30, the landscape pass: "even more
               unusable") gets the same finger's targets in its SIDE sheet:
               the right 40% of the surface, full height
               (home-3d-overlay.component.ts). The two queries are
               VIEW_3D_PHONE_WIDTH_QUERY and VIEW_3D_PHONE_SIDE_QUERY
               (view-3d-phone.service.ts), which view-3d-phone.spec.ts holds
               to these. */
            @media (max-width: 600px) {
                :host(.docked) .palette-frame {
                    max-width: none;
                    border-bottom-left-radius: 0;
                    border-bottom-right-radius: 0;
                }
            }
            @media (orientation: landscape) and (max-height: 500px) and (min-width: 601px) {
                :host(.docked) .palette-frame {
                    max-width: none;
                    border-top-right-radius: 0;
                    border-bottom-right-radius: 0;
                }
            }
            /* The finger's targets, written once for every sheet that has
               them: the docked editor's bottom and side sheets, and the 2D
               editor's side sheet (below). */
            @mixin finger-sheet($host) {
                #{$host} :is(.announce, .controls-hint) {
                    min-height: calc(16px / var(--ui-scale, 1));
                    font-size: calc(12px / var(--ui-scale, 1));
                }
                #{$host} .row {
                    margin-bottom: calc(4px / var(--ui-scale, 1));
                }
                #{$host} .row-button {
                    min-height: calc(64px / var(--ui-scale, 1));
                    gap: calc(10px / var(--ui-scale, 1));
                    padding: calc(6px / var(--ui-scale, 1)) calc(10px / var(--ui-scale, 1));
                    font-size: calc(14px / var(--ui-scale, 1));
                }
                #{$host} .thumb {
                    width: calc(48px / var(--ui-scale, 1));
                    height: calc(48px / var(--ui-scale, 1));
                }
                #{$host} :is(.row-layer, .row-count, .row-pending, .row-held, .row-set, .row-set-detail, .row-action),
                #{$host} :is(.status, .palette-note, .row.empty) {
                    font-size: calc(12px / var(--ui-scale, 1));
                }
                #{$host} .tabs {
                    --pmd-tab-font-size: calc(14px / var(--ui-scale, 1));
                    --pmd-tab-min-height: calc(44px / var(--ui-scale, 1));
                }
                #{$host} .header-row {
                    gap: calc(6px / var(--ui-scale, 1));
                }
                #{$host} .header-row .lib-game-btn {
                    min-width: calc(44px / var(--ui-scale, 1));
                    min-height: calc(44px / var(--ui-scale, 1));
                    font-size: calc(14px / var(--ui-scale, 1));
                }
                #{$host} .hint-dismiss {
                    min-width: calc(44px / var(--ui-scale, 1));
                    min-height: calc(44px / var(--ui-scale, 1));
                    font-size: calc(14px / var(--ui-scale, 1));
                }
                /* The list's page chevrons: the rail's own floor. */
                #{$host} app-pmd-cursor-rail {
                    --ui-target-min: calc(44px / var(--ui-scale, 1));
                }
            }
            @media (max-width: 600px), (orientation: landscape) and (max-height: 500px) and (min-width: 601px) {
                @include finger-sheet(':host(.docked)');
            }

            /* The Bag shut, docked (#4474 part 3): the header row alone, at
               the room's BOTTOM right, so the room frames at full width
               (the overlay publishes --home3d-dock-inset: 0), far from Done
               at the surface bar's right end. Content-sized, and as narrow
               as its buttons. */
            :host(.docked) .palette-frame.bag-shut {
                top: auto;
                width: auto;
                max-width: var(--home3d-editor-width, calc(var(--ui-box-w, 1920px) - 32px));
            }

            .editor-root {
                position: absolute;
                inset: 0;
                pointer-events: none;
                z-index: 40;
                /* The query container for SHORT_BOX below. This element is
                   the design box exactly (inset: 0 inside .overlay-wrapper,
                   which is --ui-box-w x --ui-box-h), so a container query on
                   it asks "how tall is the design box", in design px — the
                   only honest way to ask from inside a transformed subtree,
                   since a media query would read the real viewport and dvh
                   would be scaled on top. */
                container-type: size;
                container-name: pmd-editor-box;
            }

            /* In the HUD dock (hud-dock.component.ts), so SCREEN space, not
               the design space the rest of this file is in: the dock's one
               font size is magnified off --ui-magnification, and every
               length here is em off it. No font-size or font-family of its
               own: both come from the dock root, which is what puts the
               label in the game font (owner playtest 2026-10-27). 44px is
               the 2.5.8 floor on the RENDERED size, so it does not scale.
               The dock spaces its items, so there is no row box here. */
            .dock-button {
                padding: 0.3em 0.7em;
                border-radius: 0.25em;
                border-width: max(1px, 0.03em);
                min-height: 44px;
            }

            /* A blocked Decorate's reason, said beside it after a press. The
               dock's font, a reading measure, and the HUD panel's colors. */
            .dock-notice {
                margin: 0;
                max-width: 18em;
                padding: 0.3em 0.6em;
                border-radius: 0.25em;
                background: var(--pmd-panel-bg);
                color: var(--pmd-warn, #ffd479);
                font-size: 0.75em;
                line-height: 1.3;
                pointer-events: none;
            }

            /* Docked to one edge of the DESIGN box so the room stays visible
               while decorating it.

               Design space, not screen space: this component is mounted
               inside .overlay-wrapper, which already applies
               transform: scale(--ui-scale). Lengths in here are therefore
               raw 1920x1080 px (multiplying by --ui-scale again squares it),
               only font sizes take --ui-font-scale, and "a share of the
               screen" is a share of --ui-box-h/w — the design box, which IS
               the container measured in design px. Raw dvh/vw would measure
               the real viewport and then get scaled on top.

               THE WIDTH. 300px was authored as if --ui-font-scale were 1. It
               is 3 (UI_DESIGN_FONT_SCALE), so a "10px" row label draws at 30
               design px in a 300px panel — ten characters to a line, with a
               20px thumb beside them and a 400px-wide pager underneath. The
               pager is what the owner saw first (playtest 2026-09-15: "the
               page 1/1 has horizontal scroll"), but the whole panel was
               out of proportion with its own text. The width is now stated
               against the same magnified text it holds.

               THE HEIGHT IS DEFINITE, and that is load-bearing rather than
               tidy: pageSize="auto" measures the box the list was given
               (doc 29 §3.6), and a content-sized panel makes that circular —
               fewer rows, shorter panel, fewer rows, settling wherever the
               first paint landed. top + bottom together give a used
               height with no such loop; measured on a portrait phone before
               this, the list's box was ZERO and the palette showed no rows at
               all. The frame's own dvw/dvh caps are overridden here for the
               same reason CLAUDE.md gives: they are the screen-space (CDK
               pane) idiom, and out here dvh measures the real viewport and
               then gets scaled on top of that. */
            .palette-frame {
                position: absolute;
                /* Under the status bar or the notch on a phone (env() is a
                   screen length: over --ui-scale into design px). */
                top: calc(16px + env(safe-area-inset-top, 0px) / var(--ui-scale, 1));
                /* Clear of the HUD dock (hud-dock.component.ts), which holds
                   the chat pill and floats over the canvas's bottom-right,
                   exactly where this panel's footer is (Done, the room
                   buttons, 3D view). It used to be a measured 96px for the
                   pill alone, dropped to 16 on a short box because the pill
                   then docked below the canvas. The dock is inside the canvas
                   box at every desktop shape now, so on a 390x844 window the
                   pill sat on 3D view and ate its click (#1189). So the
                   panel reserves what the dock says it reaches: screen px on
                   #game-container, divided by --ui-scale into design px.
                   0 when the dock is outside the canvas (a portrait phone),
                   and a tall resting transcript shrinks the panel until the
                   log fades (BALANCE.chatIdleFadeMs) rather than covering
                   it. */
                bottom: calc(16px + var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));
                right: calc(16px + env(safe-area-inset-right, 0px) / var(--ui-scale, 1));
                width: min(560px, calc(var(--ui-box-w, 1920px) - 32px));
                max-width: calc(var(--ui-box-w, 1920px) - 32px);
                max-height: calc(var(--ui-box-h, 1080px) - 32px);
                /* NOT a raised cap — the same 30% the frame already means,
                   expressed in the units this mount point uses. The frame's
                   default is 30dvh * --ui-dialog-zoom-inv, which is the
                   screen-space (CDK pane) way of writing "30% of the
                   viewport": inside a pane, zoom multiplies dvh and the inv
                   factor undoes it. Out here in design space nothing
                   multiplied the dvh, so that expression evaluates to 30% /
                   UI_DESIGN_FONT_SCALE = TEN percent of the design box, and
                   the header — title, room/slots line, the "what this is for"
                   sentence, the tab strip — overflowed the cap by 208px and
                   was CLIPPED mid-sentence right where the list begins. That
                   is the playtest's "text is clipping over each other".
                   dialog-chrome-budget.spec.ts keeps the list of dialogs
                   that RAISE this empty, and that rule is untouched: this
                   restores the documented share rather than asking for more
                   of it, for the same reason max-width/max-height above are
                   restated in design-box units. */
                --pmd-dialog-chrome-max: calc(var(--ui-box-h, 1080px) * 0.3);
                pointer-events: auto;
            }

            .title {
                margin: 0;
                font-size: calc(15px * var(--ui-font-scale, 1));
                /* Every text box in this panel states its line box, because
                   the panel's height arithmetic is what decides how many rows
                   the cursor list is given. normal is resolved per font and
                   per used size — fine to look at, useless to budget with —
                   and the prose lines below carry · and ×, glyphs
                   Pokemon-MD does not have and the fallback face draws
                   taller, so UI_FONT_LINE_HEIGHT's 0.625 is NOT the number
                   for them (CLAUDE.md's line-box note says exactly this). */
                line-height: 1.1;
            }

            /* The Bag shut (#4474 part 3): the panel is the header row and
               the live line, content-sized at the top right of the room.
               Nothing in it measures the box, so no definite height. */
            .palette-frame.bag-shut {
                bottom: auto;
                width: auto;
            }

            /* ONE row: Done, the room switch, the 2D/3D toggle, the Bag and
               Controls. Wraps rather than clips on a narrow box. */
            .header-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: 3px;
            }

            /* The Done and Bag icons: the toolbar's glyphs, a line of the
               button's own text tall. */
            .action-icon {
                font-size: 1.5em;
                vertical-align: middle;
            }

            .action.bag {
                flex: 0 0 auto;
            }

            /* Docked, the small "2D view" icon: the Bag's size, square, its
               glyph a line of the row's text tall. A secondary control, so
               it takes no more than the 24 CSS px target (2.5.8) the row's
               other buttons have; on touch the lib's coarse-pointer floor
               still applies. */
            .action.to-2d {
                flex: 0 0 auto;
                padding: 2px 4px;
            }
            .action.to-2d lib-icon {
                font-size: 1.5em;
            }

            /* The Bag drawer: the status line, the strip and the list, in
               the frame's body. A flex column with a definite share of it,
               so the list below still measures a real box (doc 29 §3.6). */
            .bag {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

            /* The one way to the key list (Controls dialog). A 24 CSS px
               target (2.5.8) stated as the tabs state theirs, and its focus
               ring is the global .lib-game-btn one. */
            .controls-button,
            .hint-dismiss {
                flex: 0 0 auto;
                min-width: calc(24.5px / var(--ui-scale, 1));
                min-height: calc(24.5px / var(--ui-scale, 1));
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 2px 8px;
            }

            .status {
                margin: 2px 0;
                color: var(--pmd-gold-bright);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            /* SHORT_BOX (a design box under 700 design px, i.e. a portrait
               phone's 16:9 strip) used to give the dock's reserve back here,
               because the chat pill then docked below the canvas. It no
               longer needs a rule of its own: the reserve above IS the
               dock's reach, which is 0 whenever the dock sits outside the
               canvas and the dock's real height whenever it sits inside. */
            /* A touch landscape screen anchors the dock to the TOP right
               instead (the virtual diamond owns the bottom-right), so the
               reserve moves to this panel's top, and its reach is measured
               from that edge. Same query as TOUCH_DEVICE_QUERY. */
            @media (hover: none) and (pointer: coarse) and (orientation: landscape) {
                .palette-frame {
                    top: calc(16px + var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));
                    bottom: calc(16px + env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1));
                }
                .palette-frame.bag-shut {
                    bottom: auto;
                }
            }

            /* A phone on its side (the landscape pass, owner 2026-11-30, an
               iPhone 13 Pro: "Landscape view is even more unusable"): the 2D
               Bag is a SIDE sheet, 40% of the screen's safe width at its full
               height under the HUD dock's corner (clear of START, centered
               under it, whichever side the notch is on), square on the screen's
               edge, with the docked sheets' finger's targets. It stands
               inside the safe area: env() is a screen length, and this is
               design space, so it is divided by --ui-scale. The deck's R and
               face buttons, which float on that edge, step aside while it
               is open (TouchDeckYieldService, held by this component);
               folded to its peek (a piece taken) they come back, and the
               peek keeps clear of the notch too. VIEW_3D_PHONE_SIDE_QUERY is
               this query (view-3d-phone.spec.ts). */
            @media (orientation: landscape) and (max-height: 500px) and (min-width: 601px) {
                @include finger-sheet(':host(:not(.docked))');
                :host(:not(.docked)) .palette-frame {
                    right: calc(16px + env(safe-area-inset-right, 0px) / var(--ui-scale, 1));
                }
                :host(:not(.docked)) .palette-frame:not(.bag-shut) {
                    top: calc(8px + var(--hud-dock-block-size, 0px) / var(--ui-scale, 1));
                    right: calc(env(safe-area-inset-right, 0px) / var(--ui-scale, 1));
                    bottom: calc(env(safe-area-inset-bottom, 0px) / var(--ui-scale, 1));
                    width: calc((var(--ui-box-w, 1920px) - (env(safe-area-inset-left, 0px) + env(safe-area-inset-right, 0px)) / var(--ui-scale, 1)) * 0.4);
                    max-width: none;
                    max-height: none;
                    border-top-right-radius: 0;
                    border-bottom-right-radius: 0;
                }
            }
            /* About 844x300 (Safari on its side with its tab bar): a 64 px
               tile left the side sheets' list a sliver under their head, too
               short for one row. There the tiles are 44 px (2.5.5's floor)
               with 32 px pictures, and the room's count line ("Main Room, 0
               of 20 spaces used") is kept for a reader only: the room's name
               is the pressed room button above it. */
            @media (orientation: landscape) and (max-height: 340px) and (min-width: 601px) {
                :host(.docked) .row-button,
                :host(:not(.docked)) .row-button {
                    min-height: calc(44px / var(--ui-scale, 1));
                    padding-block: calc(2px / var(--ui-scale, 1));
                }
                :host(.docked) .thumb,
                :host(:not(.docked)) .thumb {
                    width: calc(32px / var(--ui-scale, 1));
                    height: calc(32px / var(--ui-scale, 1));
                }
                :host(.docked) .status,
                :host(:not(.docked)) .status {
                    position: absolute;
                    width: 1px;
                    height: 1px;
                    margin: 0;
                    overflow: hidden;
                    clip-path: inset(50%);
                    white-space: nowrap;
                }
            }

            /* A phone held upright (ticket 5245, the iPhone 13 Pro's
               390x844): the 2D panel is a SHEET in the band under the
               canvas, out of the design box (PmdBandSheetDirective, the hub
               menu's recipe in pmd-menu-panel.scss). Over the 16:9 strip it
               was a 218x121 px corner with 24.5 px buttons and tabs, 29 px
               rows and 10 px text. Here it runs from under the deck's L /
               START / R row (which stays uncovered: START is the menu) to
               the home indicator, inside the safe area, with the docked
               sheets' finger's targets (finger-sheet: 44 px controls,
               64 px tiles, no text under 12 px). The Bag shut (a piece in
               hand), it is the header row alone, content-sized at that same
               top, so the stick and the face buttons below stay free to
               carry the piece.

               SCREEN space with no transform: --ui-scale is 1 here, so every
               calc(N / var(--ui-scale)) above and in finger-sheet means N
               real px, and the font scale is the magnification itself,
               floored at 1, as the hub menu's sheet sets it. The dialog
               frame's chrome caps are a share of the design box over the
               canvas; the sheet's height is the band's, so they are off. */
            .palette-frame.band-sheet {
                --ui-scale: 1;
                --ui-font-scale: max(1, var(--ui-magnification, 1));
                --pmd-dialog-chrome-max: none;
                /* Opaque: it stands over the deck's stick and face buttons
                   (the hub menu's sheet's flat fill). */
                --pmd-dialog-frame-bg: var(--pmd-panel-bg, #0b1633);
                position: fixed;
                top: calc(100vw / var(--pmd-game-aspect, 1.78) + var(--pmd-touch-shoulder-h, 64px));
                right: env(safe-area-inset-right, 0px);
                bottom: env(safe-area-inset-bottom, 0px);
                left: env(safe-area-inset-left, 0px);
                width: auto;
                /* A tablet held upright: a 768px band needs no 768px sheet. */
                max-width: 640px;
                max-height: none;
                margin: 0 auto;
            }
            .palette-frame.band-sheet.bag-shut {
                bottom: auto;
            }
            @include finger-sheet('.palette-frame.band-sheet');
        `,
        /* A second sheet, not a second subject: one inline sheet of this size passes the 12 kB component-style ceiling (angular.json), and the finger-sheet mixin and its three uses have to stay together above. Order is the cascade, so this stays the later entry. */
        `
            /* The strip's own custom property: its default 12px label is
               sized for a dialog, and this header is capped and shares its
               budget with the title and the room line. The same size the
               hand-rolled tabs it replaced had.

               Its target size is stated the way menu-overlay.component.scss
               states the game menu's, and for the same reason: this is
               DESIGN space, where a box renders at its design height times
               --ui-scale, so 24 CSS px (2.5.8) is 24 divided by that scale —
               24.5, because the division snaps to a layout unit and an exact
               24 lands a third of a device pixel under on a 390px phone. The
               strip's default (24 x the font scale) is 72 design px here,
               and on a desktop that cost the palette a whole row. The old
               hand-rolled tabs were the other failure: 10 CSS px tall on a
               portrait phone.

               No margin under it, and 2px less over it: on that phone the
               list is a couple of px from its second row either way
               (scripts/probe-home-editor.cjs reports the parts). The tab
               borders already separate the strip from the list. */
            .tabs {
                display: block;
                margin-bottom: 0;
                --pmd-tab-font-size: calc(9px * var(--ui-font-scale, 1));
                --pmd-tab-min-height: calc(24.5px / var(--ui-scale, 1));
            }

            /* The list's box, and it has to be DEFINITE: pageSize="auto"
               measures what the container gave the list, and a box derived
               from the list's own rows is circular and settles on one row
               (doc 29 §3.6).

               It takes the space the frame body has LEFT rather than a fixed
               share of the design box, which is what it used to ask for
               (--ui-box-h * 0.42). That share is not what is available: the
               frame is capped, the header and footer are capped above and
               below it, and on a portrait phone 0.42 of the box was larger
               than the whole panel — the list was handed a zero box, declined
               the measurement, and rendered its six fallback rows into
               nothing. The chain that makes flex: 1 1 0 definite here is
               the panel's own used height (top + bottom, above) → the frame's
               .frame-body { flex: 1; min-height: 0 } → this. */
            .pane {
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-height: 0;
            }

            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit. */
            }

            .row {
                margin-bottom: 2px;
            }

            /* Why the docked palette is shorter than the 2D one (#4720).
               Its own height, so the list below keeps a definite box. */
            .palette-note {
                margin: 2px 0;
                flex: 0 0 auto;
                color: rgba(255, 255, 255, 0.85);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .row.empty {
                padding: 6px;
                font-size: calc(9px * var(--ui-font-scale, 1));
                color: rgba(255, 255, 255, 0.75);
            }

            /* Two lines — the name, then the badges — rather than six spans
               competing for one. At --ui-font-scale 3 a row is ~30px of text
               in a panel whose whole width used to be 300px, so "Bookshelf"
               plus "Floor" plus "×2" plus "in hand" on one line either
               wrapped (breaking the uniform stride pageSize="auto" needs)
               or overflowed sideways. Every row draws both lines whatever
               badges it has, so the stride is one number. */
            .row-button {
                display: flex;
                align-items: center;
                gap: 6px;
                width: 100%;
                box-sizing: border-box;
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                color: inherit;
                font: inherit;
                font-size: calc(10px * var(--ui-font-scale, 1));
                padding: 3px 6px;
                cursor: pointer;
                text-align: left;
                /* Not an accident of the content: a uniform row is the one
                   thing pageSize="auto" asks of a consumer (doc 29 §3.6).
                   In em off the row's OWN font size, not in design px: this
                   box exists to hold two lines of magnified text, so it has
                   to track them. (Design space authors geometry in raw px —
                   the exception is a length whose whole job is to fit text,
                   and em is how ui-scale.config.ts says to write one.) */
                min-height: 2.4em;
            }

            .row-text {
                display: flex;
                flex-direction: column;
                gap: 1px;
                flex: 1 1 auto;
                /* A flex item's min-width is auto — its content — so a long
                   piece name would push the row wider than the pane instead
                   of ellipsing inside it. */
                min-width: 0;
            }

            .row-meta {
                display: flex;
                align-items: baseline;
                gap: 6px;
                min-width: 0;
                overflow: hidden;
            }

            /* The visible focus indicator (2.4.7/2.4.11) is the one in
               styles.scss — this palette is an app-pmd-dialog-frame, which
               that rule scopes to, so it is covered outside a CDK dialog too.
               The copy that used to live here drew at outline-offset: 1px and
               the palette's own scroll region clipped it. */

            /* The SAME indicator, drawn from the highlight index rather than
               from :focus-visible. A pad press moves the highlight with
               element.focus(), and programmatic focus after a BUTTON event is
               not keyboard modality — Chromium and WebKit both decline to
               match :focus-visible for it, so the d-pad used to move a
               selection nobody could see (the ticket #232 class of bug).
               Selection is state here, so it is drawn from state. */
            .row.highlight .row-button {
                outline: 2px solid var(--pmd-gold-bright, #ffd54f);
                outline-offset: 1px;
            }

            .row.selected .row-button {
                background: rgba(128, 216, 255, 0.18);
                border-color: rgba(128, 216, 255, 0.6);
            }

            .thumb {
                /* Sized off the row's font, for the reason .row-button's
                   min-height is: a 20px swatch beside 30px text reads as a
                   mistake, and this panel's proportions are its text's. */
                width: 1.8em;
                height: 1.8em;
                flex: 0 0 auto;
                image-rendering: pixelated;
                object-fit: contain;
            }

            .thumb img {
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                object-fit: contain;
            }

            /* An animated strip: show frame 0 and nothing else. The image is
               scaled by HEIGHT (one frame tall) and the box clips the rest of
               the strip off to the right. */
            .thumb.strip {
                overflow: hidden;
            }

            .thumb.strip img {
                width: auto;
                max-width: none;
                height: 100%;
            }

            /* A flower bed: the strip is five square frames, so the image is
               scaled by height and shifted three frames left to show the
               bloom. The petals layer is the same frame of the petals
               strip, multiplied by the bed colour and masked to its own
               pixels. */
            .thumb.flower {
                position: relative;
                overflow: hidden;
            }

            .thumb.flower img {
                width: auto;
                max-width: none;
                height: 100%;
                margin-left: -300%;
            }

            .thumb.flower .petals {
                position: absolute;
                inset: 0;
                background-size: 500% 100%;
                background-position: 75% 0;
                background-blend-mode: multiply;
                mask-size: 500% 100%;
                mask-position: 75% 0;
                mask-repeat: no-repeat;
                image-rendering: pixelated;
            }

            /* A colour SWATCH, with no text in it. The word that used to be
               here ("ART") was the only thing a player saw for a piece with
               no picture yet — "Wooden Chair just says art on it". The state
               is spelled out on the meta line instead, where it reads as a
               sentence and where a screen reader gets it too. The dashed edge
               is what says "not final", the way the plot's placeholder box
               does. */
            .thumb.placeholder {
                border: 1px dashed rgba(255, 255, 255, 0.55);
                border-radius: 2px;
            }

            /* One line, and NOT ellipsed: a furniture name is the only thing
               that tells a player which piece a row is, and "Ornate Wooden
               Bookcas…" is a row you cannot identify. appAutoScrollLine
               pans it and owns this element's overflow; the single line
               stays, because doc 29 §3.6 wants ONE row stride. */
            .row-name {
                flex: 1 1 auto;
                min-width: 0;
                line-height: 1.15;
                white-space: nowrap;
            }

            .row-layer,
            .row-count,
            .row-pending,
            .row-held {
                flex: 0 0 auto;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
            }

            .row-layer,
            .row-count {
                color: rgba(255, 255, 255, 0.7);
            }

            .row-held {
                color: var(--pmd-info);
                border: 1px solid rgba(128, 216, 255, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }

            /* The piece's set, in words. It takes what is left of the line
               and pans (appAutoScrollLine), like a set's detail line on the
               Sets tab, so the row keeps its one stride. */
            .row-set {
                flex: 1 1 auto;
                min-width: 0;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
                color: rgba(255, 255, 255, 0.7);
            }

            /* "no art yet", in words. A badge rather than a tint, because a
               state carried by colour alone is 1.4.1 — and because the tint
               IS the piece's own colour here, so there is no spare one. */
            /* A set's "missing: …" or "complete — …" line. The one meta
               item allowed to be long, so it takes the rest of the line and
               pans (appAutoScrollLine) rather than wrapping the row. */
            .row-set-detail {
                flex: 1 1 auto;
                min-width: 0;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                white-space: nowrap;
                color: rgba(255, 255, 255, 0.7);
            }

            .row.complete .row-set-detail {
                color: #8fe08f;
            }

            /* The cursor row's "Place …": a badge like "in hand", one line,
               beside the text so the row stride does not change. Panned by
               appAutoScrollLine, never ellipsed: the piece's name is the
               point of it. */
            .row-action {
                flex: 0 1 auto;
                min-width: 0;
                max-width: 45%;
                white-space: nowrap;
                font-size: calc(8px * var(--ui-font-scale, 1));
                line-height: 1.25;
                color: var(--pmd-info);
                border: 1px solid rgba(128, 216, 255, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }

            .row-pending {
                color: #f0c987;
                border: 1px dashed rgba(240, 201, 135, 0.6);
                border-radius: 3px;
                padding: 0 3px;
            }


            /* The first-time tip: one line that gives way before the
               buttons do (the footer is capped and clips). Its flex-shrink
               alone never did that: .footer is content-sized, so it was the
               frame's footer cap that clipped, from the bottom, and what it
               clipped was the LAST row, the room buttons. On a 390x844
               window (design box 563 tall, cap 30% of it) the tip's row,
               24.5 CSS px for its x's target, pushed Main Room / Yard under
               the cap and their boxes under the HUD dock's Chat pill. Hence
               the SHORT_BOX rule after the next one. */
            .controls-hint {
                display: flex;
                align-items: center;
                gap: 6px;
                margin: 0;
                flex: 0 1 auto;
                min-height: 0;
                color: var(--pmd-info);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .controls-hint-text {
                flex: 1 1 auto;
                min-width: 0;
            }

            /* SHORT_BOX (a design box under 700 design px: a 16:9 strip on
               a portrait screen) has no first-time tip. There the footer
               cap (30% of the box) holds the status line and the two button
               rows and nothing more, so the tip goes and the room buttons
               stay. display: none, not a clip, so its dismiss button is
               not a focusable control nobody can see (2.4.7). The header's
               "? Controls" button, which the tip points at, is still there.
               After .controls-hint, which it overrides at equal weight. */
            @container pmd-editor-box (max-height: 699.98px) {
                .controls-hint {
                    display: none;
                }
            }

            /* The editor talking back, visible. Reserves its line whether or
               not there is anything to say, so the footer — and therefore the
               list above it — does not resize every time the editor speaks. */
            .announce {
                margin: 0;
                flex: 0 0 auto;
                min-height: calc(11px * var(--ui-font-scale, 1));
                color: #8fe08f;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .reconciliation-notice {
                position: absolute;
                left: calc(16px + env(safe-area-inset-left, 0px) / var(--ui-scale, 1));
                top: calc(16px + env(safe-area-inset-top, 0px) / var(--ui-scale, 1));
                max-width: calc(var(--ui-box-w) - 32px);
                padding: 8px 12px;
                background: var(--pmd-panel-bg);
                color: var(--pmd-ok);
                z-index: 41;
                pointer-events: none;
            }

            .announce.bad {
                color: #ff9a8f;
            }

            /* The live line holds the announcement and, with a piece in
               hand, whether it fits and which way it faces: two runs on one
               line, wrapping rather than clipping. The fit is said in words
               and tinted, never tinted alone (1.4.1). */
            .announce {
                display: flex;
                flex-wrap: wrap;
                gap: 0 8px;
            }

            .carry-status {
                color: #8fe08f;
            }

            .carry-status.bad,
            .announce.bad .announce-text {
                color: #ff9a8f;
            }

            /* The key cap is a SHADOW on an inline box, not a border on an
               inline-block: a border grows every line it wraps to. */
            .glyph {
                padding: 0 3px;
                border-radius: 3px;
                box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.35);
                color: #fff;
            }

            .footer {
                display: flex;
                flex-direction: column;
                gap: 4px;
                margin-top: 6px;
            }

            .rooms {
                display: flex;
                flex-wrap: wrap;
                gap: 3px;
                flex: 0 1 auto;
            }

            /* The header's buttons: a 24 CSS px target (2.5.8) stated the
               way the Controls button states it, in design px over
               --ui-scale. */
            .action {
                flex: 0 1 auto;
                min-width: calc(24.5px / var(--ui-scale, 1));
                min-height: calc(24.5px / var(--ui-scale, 1));
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.2;
                padding: 2px 8px;
            }

            .action.active {
                background: rgba(128, 216, 255, 0.25);
            }

            /* Why the 3D view is off on this device. Not a .hint: those go
               on a short box, and a disabled control with no visible reason
               is a dead button (doc 22 §10). */
            .view-reason {
                margin: 0;
                flex: 0 0 auto;
                color: #ffd59a;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            /* The piece toolbar over the 2D room (#4474): its box is the
               design box less the palette when the Bag is open, so the bar
               is clamped clear of it. Clicks pass to the canvas; the bar
               takes its own. Sized as it is over the 3D room: 44 px items,
               28 px icons and 4 px of padding, magnified (design space is
               --ui-scale times --ui-font-scale; the full view's zoom is the
               two together), so the two views draw one bar. */
            .piece-toolbar-2d {
                position: absolute;
                inset: 0;
                z-index: 1;
                pointer-events: none;
                /* The bar's size tokens (HomePieceToolbarComponent), in
                   design space: the camera strip's one font size on screen
                   (12px x --ui-magnification, never under the HUD floor),
                   which here is 12px x --ui-font-scale, and the 44 REAL px
                   tap floor, through the wrapper's scale. The bar's other
                   lengths are em off the font, so they follow. */
                --piece-toolbar-font: max(calc(var(--pmd-hud-text-floor, 12px) / var(--ui-scale, 1)), calc(12px * var(--ui-font-scale, 1)));
                --piece-toolbar-tap: calc(44px / var(--ui-scale, 1));
            }

            .palette-frame:not(.bag-shut) ~ .piece-toolbar-2d {
                right: calc(min(560px, calc(var(--ui-box-w, 1920px) - 32px)) + 32px);
            }

            /* Above the toolbar's box, so a bar clamped to the top right
               never covers Done or the Bag. */
            .palette-frame {
                z-index: 2;
            }
        `,
    ],
})
export class HomeEditorComponent {
    protected readonly store = inject(HomeEditorStore);
    private readonly gamepad = inject(LibGamepadService);
    private readonly bindings = inject(InputBindingsService);
    private readonly dialogService = inject(DialogService);
    private readonly pageOwners = inject(PageOwnerService);
    private readonly trans = inject(TranslationService);
    private readonly assets = inject(AssetService);
    protected readonly inputDevice = inject(InputDeviceService);
    protected readonly actions = INPUT_ACTIONS;
    protected readonly home3d = inject(Home3dOverlayService);
    private readonly handover = inject(View3dHandoverService);
    /** The piece toolbar (#4474): docked, Enter and A open it, and the pad drives it while it is up. */
    private readonly toolbar = inject(HomePieceToolbarService);
    /** Holds the room's 3D off for the session after a failure (`Home3dWalkService.held`). */
    private readonly roomWalk3d = inject(Home3dWalkService);
    private readonly home3dDevice = inject(HOME_3D_DEVICE);
    protected readonly controlsHint = inject(HomeEditorControlsHintService);
    /** A phone on its side: the 2D Bag is the right-edge side sheet (the landscape pass, 2026-11-30). */
    private readonly phoneShape = inject(View3dPhoneService);
    private readonly deckYield = inject(TouchDeckYieldService);
    private readonly portraitTouch = inject(TouchDeviceService).isPortraitTouch;
    /** Per copy: the 2D editor and the docked one are in the DOM together. */
    protected readonly legendId = `home-editor-legend-${++legendIds}`;
    protected readonly VIEW_3D_BLOCK_KEYS = VIEW_3D_BLOCK_KEYS;
    /**
     * This copy is docked inside the 3D view's full view (ticket #1583,
     * step 3) rather than over the canvas. The 2D copy stays mounted under
     * the surface and stands down (its gate is `hasOpenDialogs`, which the
     * surface holds); this one answers while the surface is being driven
     * and no prompt is over it. Back (Escape, B) and the toggle lead to the
     * 2D editor, still open; the room, the cursor and the hand are the
     * store's, so nothing is handed over.
     */
    readonly docked = input(false);

    /**
     * A phone held upright, the 2D editor (ticket 5245): the panel is a sheet
     * in the band under the canvas (`PmdBandSheetDirective`), the docked 3D
     * sheets' finger's targets on it, rather than a corner of the 16:9 strip.
     * Never the docked copy (the full view is its band), and never under the
     * 3D view, which the sheet would stand over.
     */
    protected readonly bandSheet = computed(
        () => !this.docked() && this.portraitTouch() && !this.home3d.isOpen(),
    );
    private readonly destroyRef = inject(DestroyRef);

    /** Whether a walking 3D view's phone row holds Decorate and Residents (`holdsHud`). */
    protected readonly hudPanel = inject(View3dHudPanelService);
    /** The dock's Decorate: the 2D copy draws it whenever the entry is not hidden (`store.entry()`). */
    protected readonly decorateShown = computed(() => !this.docked() && this.store.entry().kind !== 'hidden');
    /** Why Decorate does not open here, or null where it does. */
    protected readonly decorateBlock = computed(() => {
        const entry = this.store.entry();
        return entry.kind === 'blocked' ? entry.block : null;
    });
    /** The block's line, for the button's description. */
    protected readonly decorateReason = computed(() => {
        const block = this.decorateBlock();
        return block ? this.t(DECORATE_BLOCK_KEYS[block], { team: this.store.plotTarget()?.hostName ?? '' }) : '';
    });
    protected readonly decorateReasonId = `home-editor-decorate-reason-${++legendIds}`;
    /** A blocked press's line, shown beside Decorate until the door changes. */
    protected readonly doorNotice = computed(() => {
        const notice = this.store.doorNotice();
        return notice ? this.t(notice.key, notice.params) : null;
    });
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

    /**
     * The Bag's tab order, and therefore the order LB/RB cycle in.
     * Furniture first, because it is where the Bag opens.
     */
    protected readonly bagTabs: readonly BagTab[] = ['palette', 'sets', 'swatches'];
    protected readonly tabs = computed<readonly PmdTab<BagTab>[]>(() => this.bagTabs
        // A friend plot is a yard: no wall, no floor, nothing to re-skin.
        .filter(key => key !== 'swatches' || !this.store.plotMode())
        .map(key => ({ key, label: this.t(`story.home.editor.tab.${key}`) })),
    );
    protected readonly DONE_ICON = DONE_ICON;
    protected readonly BAG_ICON = BAG_ICON;
    /** Header icons whose image failed: those buttons show their words alone. */
    /** Whose ground is being decorated, said in the heading the region is named by. */
    protected readonly editorTitle = computed(() => {
        const target = this.store.plotMode() ? this.store.plotTarget() : null;
        return target
            ? this.t('story.home.plots.editor.title', { team: target.hostName })
            : this.t('story.home.editor.title');
    });
    protected readonly activeTab = signal<BagTab>('palette');
    protected readonly isTouch = this.inputDevice.isTouch;

    /**
     * The list pane that is showing, if either is. It owns the cursor, the
     * window and the page counter; this overlay owns the INPUT, because it
     * sits over the Phaser canvas rather than in a CDK dialog (doc 29 §7b —
     * the same split the hub menu makes). One roving model, not two.
     */
    private readonly list = viewChild(PmdCursorListDirective);
    /** The 2D room's description: where focus is parked while a piece is carried. */
    private readonly roomFocus = viewChild<ElementRef<HTMLElement>>('roomFocus');
    /** The header's Bag button: an opening it made leaves focus on it. */
    private readonly bagButton = viewChild<ElementRef<HTMLButtonElement>>('bagButton');
    /** The panel, wherever it is drawn: in place, or the band sheet's pane. */
    private readonly paletteFrame = viewChild('paletteFrame', { read: ElementRef<HTMLElement> });
    /** The dock's Decorate button: rendered by the HUD dock, still this view's. */
    private readonly decorateButton = viewChild<ElementRef<HTMLButtonElement>>('decorateButton');
    /**
     * Decorate had focus when the editor opened. The open destroyed it, so
     * the close gives focus to the one that comes back (see `openEditor`).
     */
    private returnFocusToDecorate = false;
    /** For the afterNextRender calls that move focus (see showTab). */
    private readonly injector = inject(Injector);

    /** Pad actions whose button is down right now (see REPEATING_ACTIONS). */
    private readonly padHeld = new Set<string>();

    /** Rows whose CDN image 404s fall back to the labelled placeholder. */
    private readonly brokenAssets = signal<ReadonlySet<string>>(new Set());

    /**
     * The Furniture tab's rows. Docked, a row 3D draws nothing for is left
     * out (#4720: "a row that cannot be made right in 3D is hidden from the
     * 3D editor rather than drawn flat"); the 2D copy lists every row. The
     * cursor list, the row count and "yes" all read this, so the window and
     * the rail's counter follow the list as shown.
     */
    protected readonly paletteRows = computed<readonly CatalogueRow[]>(() => {
        const rows = this.store.catalogue();
        return this.docked() ? rows.filter(row => !hiddenIn3d(row.def)) : rows;
    });

    /** Did the docked palette leave an owned row out? Then its one line says why. */
    protected readonly paletteLeftOut = computed(() => this.paletteRows().length < this.store.catalogue().length);

    /** How many rows the Bag's tab has; 0 while the Bag is shut (the arrows are the room's). */
    protected readonly rowCount = computed(() => {
        if (!this.store.bagOpen()) return 0;
        switch (this.activeTab()) {
            case 'palette':
                return this.paletteRows().length;
            case 'swatches':
                return this.store.swatches().length;
            case 'sets':
                return this.store.sets().length;
        }
    });

    /**
     * The row the arrows/d-pad are on — the cursor list's own, so the
     * highlight, the rendered window and the rail's counter cannot disagree.
     * It was a local `wantedHighlight` signal clamped against `rowCount()`;
     * the directive clamps for the same reason (the catalogue shrinks under
     * the player when the last copy of a piece is placed) and additionally
     * moves the WINDOW, which is what this pane gained.
     */
    protected readonly highlight = computed(() => this.list()?.cursor() ?? 0);

    protected readonly reconciliationNotice = computed(() => {
        const notice = this.store.reconciliationNotice();
        return notice ? this.t(notice.key, notice.params) : '';
    });

    /**
     * The editor's last word, for the one line that is both the visible
     * feedback and the live region.
     *
     * The zero-width space is not decoration. A live region only speaks when
     * its CONTENT CHANGES, and the announcement a player hears twice in a row
     * is precisely the interesting one — clicking the same blocked cell again
     * is what a confused player does, and "Something is already there."
     * written over the identical string is a no-op to every screen reader.
     * `seq` is bumped on every announcement, so alternating an invisible
     * character by its parity makes the string differ when the message does
     * not. The line itself is unchanged to look at.
     */
    protected readonly announcement = computed(() => {
        const next = this.store.announcement();
        if (!next) return '';
        // The store names a piece by KEY, never by the registry's English
        // label — this line is on screen now, so an English noun inside a
        // Japanese sentence would be visible rather than merely spoken.
        const params: Record<string, string> = { ...next.params };
        if (next.itemKey) params['item'] = this.t(next.itemKey);
        for (const [name, key] of Object.entries(next.paramKeys ?? {})) params[name] = this.t(key);
        const text = this.t(next.key, params);
        return next.seq % 2 === 0 ? text : `${text}${ZERO_WIDTH_SPACE}`;
    });

    /** Is the editor currently saying no? The line is drawn differently. */
    protected readonly announcementIsRefusal = computed(
        () => this.store.announcement()?.tone === 'refusal',
    );

    protected readonly validOk = computed(() => this.store.validity()?.ok !== false);

    /**
     * The live line's second run while a piece is in hand: "Fits here." or
     * why not, then "Facing 30°" (doc 73 §6: 2D draws a free heading as its
     * nearest quarter-turn, so the true angle is said in words). Empty with
     * nothing in hand. These were the Cursor pane's; the piece's name is the
     * carry bar's ("Placing Table").
     */
    protected readonly carryStatus = computed(() => {
        if (!this.store.heldFurnitureId()) return '';
        const key = this.store.validityKey();
        return [key ? this.t(key) : '', this.headingText()].filter(part => part !== '').join(' · ');
    });

    /**
     * The 2D room's description, for a reader: the room, its slots, where
     * the cursor is and what stands there (`editorCursorWords`, the 3D
     * canvas's words too). What the cursor stands on is the cheapest answer
     * to "hard to distinguish things": the room is 16px props.
     */
    protected readonly roomDescription = computed(() => {
        const lang = this.host.nativeElement.ownerDocument.documentElement.lang || undefined;
        const words = editorCursorWords(this.store, (key, params) => this.t(key, params), lang);
        return `${this.roomName()}, ${this.t('story.home.editor.slots', this.slotParams())}. ${words}`;
    });

    /**
     * The screen reader's legend: what each button does on the pane that is showing,
     * in the order a player reaches for them. Every glyph is
     * `InputDeviceService.binding()` — the player's own map on the device
     * they last touched — and an action with nothing bound on that device
     * (START has no key) is left out rather than printed as a blank chip.
     *
     * The verbs follow the state because the buttons do: A TAKES on the
     * palette, PLACES with a piece in hand and LIFTS with empty hands, and
     * B puts a piece back before it ever closes anything.
     */
    protected readonly legend = computed<readonly LegendEntry[]>(() => {
        const bag = this.store.bagOpen();
        const tab = this.activeTab();
        const held = this.store.heldFurnitureId() !== null;
        const glyph = (action: InputAction) => this.inputDevice.binding(action);
        const entries: { glyph: string; key: string }[] = [];
        if (!bag) {
            entries.push({
                glyph: [
                    INPUT_ACTIONS.HOME_UP,
                    INPUT_ACTIONS.HOME_DOWN,
                    INPUT_ACTIONS.HOME_LEFT,
                    INPUT_ACTIONS.HOME_RIGHT,
                ].map(glyph).join(''),
                key: 'story.home.editor.legend.move',
            });
        } else {
            entries.push({
                glyph: `${glyph(INPUT_ACTIONS.HOME_UP)}${glyph(INPUT_ACTIONS.HOME_DOWN)}`,
                key: 'story.home.editor.legend.choose',
            });
        }
        entries.push({
            glyph: glyph(INPUT_ACTIONS.HOME_CONFIRM),
            key:
                bag && (tab === 'palette' || tab === 'sets')
                    ? 'story.home.editor.legend.take'
                    : bag
                      ? 'story.home.editor.legend.apply'
                      : this.selectsOnCursor()
                        ? 'story.controls.action.homeSelectPlace'
                        : held
                          ? 'story.home.editor.action.place'
                          : 'story.home.editor.action.lift',
        });
        if (held) {
            entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_ROTATE), key: 'story.home.editor.action.rotate' });
        }
        if (!bag) {
            entries.push({ glyph: this.freeGlyph(), key: 'story.home.editor.action.free' });
            entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_PUT_AWAY), key: 'story.home.editor.action.put-away' });
        }
        entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_UNDO), key: 'story.home.editor.action.undo' });
        if (this.store.rooms().length > 1) {
            entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_ROOM_NEXT), key: 'story.home.editor.legend.room' });
        }
        if (this.docked()) {
            // The 3D camera's own actions (doc 56 §4): never an editor key,
            // so they are listed beside the editor's, not instead of them.
            // The room's camera zooms and recentres; on a yard drawn over the
            // 3D camp (doc 77 §2.3) the camp's stop turns are live too.
            const pair = (a: InputAction, b: InputAction) => [glyph(a), glyph(b)].filter(part => part !== '').join('/');
            entries.push(
                { glyph: pair(INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT, INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN), key: 'story.home.editor.legend.zoom' },
                { glyph: glyph(INPUT_ACTIONS.HOME_CAMERA_RECENTRE), key: 'story.home.editor.legend.recentre' },
            );
            if (this.home3d.campYard()) {
                entries.push({
                    glyph: pair(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT, INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT),
                    key: 'story.home.editor.legend.turn',
                });
            }
            // In 3D, back steps out of the piece's bar, then puts the piece
            // in hand back (#4474), then opens the Bag; past those it leads
            // to the 2D editor, as the toggle always does, and the two are
            // one entry.
            const backLayer = this.toolbar.menuShown()
                ? 'story.home.editor.legend.close'
                : held
                  ? 'story.home.editor.legend.put-back'
                  : !bag
                    ? 'story.home.editor.legend.bag'
                    : null;
            if (backLayer) entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_BACK), key: backLayer });
            entries.push({
                glyph: (backLayer ? [glyph(INPUT_ACTIONS.HOME_VIEW_3D)] : [glyph(INPUT_ACTIONS.HOME_BACK), glyph(INPUT_ACTIONS.HOME_VIEW_3D)])
                    .filter(part => part !== '')
                    .join(' / '),
                key: 'story.home.view3d.to-2d',
            });
        } else {
            entries.push({
                glyph: glyph(INPUT_ACTIONS.HOME_BACK),
                key: this.toolbar.menuShown()
                    ? 'story.home.editor.legend.close'
                    : held
                      ? 'story.home.editor.legend.put-back'
                      : !bag
                        ? 'story.home.editor.legend.bag'
                        : 'story.home.editor.legend.close',
            });
        }
        entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_DONE), key: 'story.home.editor.action.done' });
        if (!this.docked() && this.view3d()?.block === null) {
            entries.push({ glyph: glyph(INPUT_ACTIONS.HOME_VIEW_3D), key: 'story.home.editor.action.view-3d' });
        }
        return entries
            .filter(entry => entry.glyph !== '')
            .map(entry => ({ glyph: entry.glyph, label: this.t(entry.key) }));
    });

    /**
     * The device's answer while the editor is open and the feature is on:
     * `block` is why this device cannot have 3D, or null. Recomputed only
     * when the editor opens (or the switch flips), because the device check
     * makes a trial WebGL context; never on a room switch.
     */
    private readonly view3dDevice = computed<{ readonly block: Home3dDeviceBlock | null } | null>(() => {
        // A friend plot is offered too (doc 77 §4, C1): the docked view
        // draws the lot the store is editing over its camp, and every commit
        // still goes through the store's plot path. The door is the store's,
        // so a visitor without the deed never has an open editor to ask this.
        if (!this.store.open() || !this.home3d.enabled()) return null;
        // Docked, the view is already up: there is nothing to ask the device.
        if (this.docked()) return { block: null };
        return { block: untracked(() => this.home3dDevice()) };
    });

    /**
     * The 2D/3D toggle, while the editor is open and the feature is on, and
     * the room has a docked 3D view: none on a yard with no camp under it
     * (doc 77 §2.1, A5: the flat 3D yard is no editor surface, so that yard
     * is edited in 2D and the toggle is not offered there). `block` is why
     * this device cannot have it, or null.
     */
    protected readonly view3d = computed<{ readonly block: Home3dDeviceBlock | null } | null>(() => {
        const device = this.view3dDevice();
        if (!device) return null;
        return !this.docked() && this.home3d.dockedView() === 'none' ? null : device;
    });

    /** The toggle as a text button in this panel: the 2D editor's "3D view". */
    protected readonly view3dButton = computed(() => (this.docked() ? null : this.view3d()));

    /** Docked, the toggle is the small "2D view" icon button (owner playtest 2026-11-21). */
    protected readonly to2dButton = computed(() => this.docked() && this.view3d() !== null);

    protected readonly view3dGlyph = computed(() => this.inputDevice.binding(INPUT_ACTIONS.HOME_VIEW_3D));

    /** The 2D icon's tooltip: "[J] 2D view" (the pad's button on a pad, the words alone on touch). */
    protected readonly to2dTooltip = computed(() =>
        this.inputDevice.boundPrompt(this.t('story.home.view3d.to-2d'), INPUT_ACTIONS.HOME_VIEW_3D),
    );

    /** `aria-keyshortcuts` for the 2D/3D toggle, from the bindings. */
    protected readonly view3dShortcut = computed(() => keyShortcuts(this.bindings.keysFor(INPUT_ACTIONS.HOME_VIEW_3D)));

    /**
     * The Free toggle's prompt: the player's key, or pad button on a pad.
     * Docked, a button the 3D camera holds (`cameraHolds`) is left out,
     * because the camera acts on it there (`dispatch`); with none left the
     * toggle names nothing.
     */
    protected readonly freeGlyph = computed(() => {
        this.bindings.bindings();
        const buttons = this.bindings.buttonsFor(INPUT_ACTIONS.HOME_FREE)
            .filter(button => !this.docked() || !this.cameraHolds(button));
        return this.inputDevice.shortcut(this.bindings.keysFor(INPUT_ACTIONS.HOME_FREE), buttons);
    });

    /** `aria-keyshortcuts` for the Free toggle, from the bindings. */
    protected readonly freeShortcut = computed(() => keyShortcuts(this.bindings.keysFor(INPUT_ACTIONS.HOME_FREE)));

    /**
     * "Facing 30°" while a piece is held (doc 73 §6): 2D draws a free
     * heading as its nearest quarter-turn, so the true angle is said here
     * in words, in Snap too (where it is a multiple of 90).
     */
    protected readonly headingText = computed(() => {
        const heading = this.store.heldHeading();
        return heading === null ? '' : this.t('story.home.editor.heading', { degrees: String(heading) });
    });

    /** The Controls button's cap: the player's key or pad button for it, or "?" with neither (a finger). */
    protected readonly controlsGlyph = computed(() => this.inputDevice.binding(INPUT_ACTIONS.HOME_CONTROLS) || '?');

    /** `aria-keyshortcuts` for the Controls button, from the bindings ("?" → `?`, `shift+/` → `Shift+/`). */
    protected readonly controlsShortcut = computed(() => keyShortcuts(this.bindings.keysFor(INPUT_ACTIONS.HOME_CONTROLS)));

    /** The first-time tip, in the words of the device last touched. */
    protected readonly controlsHintText = computed(() => {
        const glyph = this.inputDevice.binding(INPUT_ACTIONS.HOME_CONTROLS);
        return this.isTouch() || glyph === ''
            ? this.t('story.home.editor.controls-hint-touch')
            : this.t('story.home.editor.controls-hint', { key: glyph });
    });
    /** Is this copy's live region the one that speaks? The 2D copy goes quiet under the 3D view. */
    protected readonly speaks = computed(() => this.docked() || !this.home3d.isOpen());

    protected readonly roomName = computed(() => {
        const room = this.store.room();
        return room ? this.roomLabel(room.id) : '';
    });

    protected readonly slotParams = computed(() => ({
        used: String(this.store.slotsUsed()),
        total: String(this.store.slotsTotal()),
    }));


    constructor() {
        this.registerPadActions();
        // A remap has to reach the pad too: `registerAction` overwrites by
        // name, so re-running the whole registration is the update.
        effect(() => {
            this.bindings.bindings();
            this.registerPadActions();
        });

        // The docked copy exists only while the 3D view is up, so its first
        // run IS the switch: a palette piece in hand that 3D draws nothing
        // for goes back (#4720; a lifted one stays in hand, to be moved or
        // stored by its cells), and the store's line says why in this copy's live
        // region. It reads the hand and the save, so a piece taken here
        // (a Sets row's "yes") or a save landing after the switch asks again.
        effect(() => {
            if (!this.docked() || !this.store.open()) return;
            if (this.store.heldFurnitureId() === null || this.store.saving()) return;
            untracked(() => this.store.putBackHiddenIn3d());
        });

        // A phone on its side, the 2D Bag open: the browser is the side sheet
        // on the screen's right edge, where the deck's R and face buttons
        // float, so they step aside while it is up and come back the moment
        // it folds (a piece taken) or closes. Only the 2D copy holds them:
        // the docked one is inside a full view, over the deck already.
        effect(() => {
            if (this.docked()) return;
            const held = this.store.open() && this.store.bagOpen() && this.phoneShape.sideSheet() && !this.home3d.isOpen();
            untracked(() => this.deckYield.holdEnd('home-editor-2d', held));
        });
        this.destroyRef.onDestroy(() => {
            if (!this.docked()) this.deckYield.holdEnd('home-editor-2d', false);
        });

        // The 3D house's phone row pressed Residents (owner 2026-11-30): the
        // dock's own button, by the dock's rule. The docked copy is the 3D
        // editor's, never up while the house is walked.
        this.hudPanel.residentsRequests
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => {
                if (!this.docked() && this.store.insideHouse() && !this.store.open() && !this.store.plotTarget()) this.openResidents();
            });

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                // Held-button bookkeeping comes before every other check, so
                // an 'up' that lands while a dialog is open still counts.
                if (event.type === 'up') {
                    this.padHeld.delete(event.action);
                    return;
                }
                if (event.type !== 'down') return;
                const repeat = this.padHeld.has(event.action);
                this.padHeld.add(event.action);
                if (repeat && !REPEATING_ACTIONS.has(event.action as InputAction)) return;
                // The press that just closed a dialog over the editor (B, or
                // A on its Done) is that dialog's, not a second command here.
                if (this.dialogService.handledPadPress(event)) return;
                // A confirm dialog on top owns the pad while it is up
                if (!this.inputLive()) return;
                // Our registrations carry no keyboard keys — the keydown
                // listener below owns those, because it can also see the
                // modifiers and the focused element. Belt and braces.
                if (event.device === LibGamepadInputDevice.KEYBOARD) return;
                this.dispatch(event.action as InputAction, 'pad', event.button);
            });

        // The one input this overlay does not read itself: PgUp/PgDn and
        // LT/RT page the palette that is showing, with focus on a tab, on
        // <body> after the open, or in the list (`PageOwnerService`). Docked,
        // the full view's claim is the pane already and says the same.
        // A getter: the band sheet (a phone held upright) draws the panel
        // outside this host, and its lists are the ones to page there.
        const surface = () => this.surface();
        const unpage = this.pageOwners.holdOverlay({
            get element() {
                return surface();
            },
            live: () => this.store.open() && this.inputLive(),
        });

        this.destroyRef.onDestroy(() => {
            unpage();
            // The registrations are shared by name with the 2D copy, which
            // outlives a docked one: only the 2D copy takes them down.
            if (this.docked()) return;
            for (const action of [...HOME_EDITOR_ACTIONS, INPUT_ACTIONS.HOME_RESIDENTS]) this.gamepad.unregisterAction(action);
        });

        // The wanted view (ticket #1583): 3D for a player who has never
        // chosen (owner playtest 2026-10-07) and for one who left it in 3D,
        // on a device that can. A device that cannot stays in 2D with the
        // reason beside the toggle; a stored 2D stays 2D, unless this visit
        // carried 3D in through the camp's door: the editor opens in the
        // view the room is in (`Home3dWalkService.renderer`), never the
        // other one (decorate-entry e2e, 2026-11-21). `open()`, not
        // `show3d()`: the default is not a choice, so nothing is stored.
        // The 3D chunk is fetched by the overlay this mounts, so never
        // before the editor opens. After a 3D failure this session the
        // editor opens in 2D until the player presses its "3D view"
        // (owner 2026-11-19: no automatic retry).
        effect(() => {
            const view = this.view3d();
            untracked(() => {
                if (this.docked()) return;
                if (view && view.block === null && this.roomWalk3d.renderer() === '3d' && !this.home3d.isOpen()
                    && !this.roomWalk3d.held()) {
                    void this.home3d.open();
                }
            });
        });
        // …and the 3D view never outlives the editor it is a view of (the
        // player walked out, a reset closed the editor under it). Done in 3D
        // hands the picture to the view after it (walk mode, the camp, the
        // curtain of the yard's walk back out), so its picture is held until
        // that one has drawn, never the 2D room (owner playtest 2026-11-29).
        // Whichever copy runs first does it; the other finds the view closed.
        // Only a close the player made (open → closed) is a swap: a view
        // found up over an editor that never opened is just taken down.
        let editorWasOpen = untracked(this.store.open);
        effect(() => {
            const open = this.store.open();
            const closing = editorWasOpen && !open;
            editorWasOpen = open;
            if (open) return;
            untracked(() => {
                if (!this.home3d.isOpen()) return;
                if (closing) this.handover.begin();
                void this.home3d.close();
            });
        });
        // Back to Decorate after the editor that destroyed it closes, once
        // the dock has drawn the new one, and only if nothing else took
        // focus in between (a dialog, a click on the page).
        effect(() => {
            if (this.store.open()) return;
            untracked(() => {
                if (!this.returnFocusToDecorate) return;
                this.returnFocusToDecorate = false;
                afterNextRender(
                    () => {
                        const active = document.activeElement;
                        if (active !== null && active !== document.body) return;
                        this.decorateButton()?.nativeElement.focus();
                    },
                    { injector: this.injector },
                );
            });
        });
        // A friend plot has no Wall & floor tab; a Bag left there at home
        // opens on Furniture instead of on a tab the strip no longer shows.
        effect(() => {
            if (this.store.plotMode() && this.activeTab() === 'swatches') {
                untracked(() => this.activeTab.set('palette'));
            }
        });
        // The Bag opening or shutting while the editor is up moves focus
        // with it, in the copy the player is driving: a piece taken shuts
        // it and focus goes to the room (where the piece goes next); Back,
        // Escape or Put back open it again on the row to land on. The
        // editor's own opening is not a move (focus was on Decorate, which
        // the open destroyed, and the first press enters the list), and an
        // opening or shutting made by the Bag button leaves focus on it.
        let seenBag: object | null | undefined;
        effect(() => {
            const bag = this.store.bagOpening();
            const open = this.store.open();
            untracked(() => {
                if (!open) {
                    seenBag = undefined;
                    return;
                }
                const first = seenBag === undefined;
                const changed = bag !== seenBag;
                seenBag = bag;
                if (first || !changed || !this.speaks()) return;
                if (this.bagButtonHoldsFocus()) return;
                if (bag) this.showTab(this.activeTab(), (bag as { row: string | null }).row);
                else this.focusRoomAfterRender();
            });
        });
        // The first-time "Press ? for controls": offered when the editor
        // opens (once per device), gone when it closes. The 2D copy owns it;
        // the docked copy only shows it.
        effect(() => {
            const open = this.store.open();
            untracked(() => {
                if (this.docked()) return;
                if (open) this.controlsHint.offer();
                else this.controlsHint.dismiss();
            });
        });
    }

    /** Every editor action, with the buttons the PLAYER has on it. */
    private registerPadActions(): void {
        for (const action of [...HOME_EDITOR_ACTIONS, INPUT_ACTIONS.HOME_RESIDENTS]) {
            this.gamepad.registerAction(action, {
                gamepad: { buttons: [...this.bindings.buttonsFor(action)] },
            });
        }
    }

    /**
     * Keyboard: the same actions, resolved through the same bindings — the
     * defaults are up/down to walk the palette on a list pane and move the
     * cursor on the cursor pane, left/right to move the cursor, `R` to
     * rotate, Enter to take the pane's action (take a row / place or lift),
     * Delete to put a piece away, `H` for the next room, Backspace to undo
     * and Esc to back out.
     * `Q`/`E` cycle the panes, and are not here: the tab strip listens for
     * them, as it does in every dialog. Typing in a field is not a thing
     * this overlay has, so the keys are unguarded apart from an open dialog.
     *
     * Tab is NOT bindable here on purpose. It used to cycle the panes and was
     * `preventDefault`ed, which trapped the keyboard inside an overlay whose
     * own opening had just destroyed the button that had focus (WCAG 2.1.2).
     * Tab is the browser's; the pane key is ours.
     */
    onKeydown(event: KeyboardEvent): void {
        if (!this.inputLive()) return;
        // A key something already acted on is not ours. Docked, the
        // surface's own Escape and toggle key run first and say so, and the
        // same press must not go back to 2D twice; in 2D, the Escape that
        // just closed a dialog over the editor (CDK closes on the body,
        // before this document listener) must not back out of it too.
        if (event.defaultPrevented) return;
        const action = this.bindings.actionFor(event, HOME_EDITOR_ACTIONS) ?? this.walkerDirection(event);
        if (action === null) return;
        // Enter belongs to whatever the player has TABBED to — a focused
        // footer button must not both activate itself and fire the overlay's
        // action. The palette rows are the one exception: they are driven
        // from here so that the keyboard and the pad take the identical path,
        // and the `preventDefault` below suppresses the native click that
        // would double it.
        if (action === INPUT_ACTIONS.HOME_CONFIRM && !this.ownsConfirm(event)) return;
        // A held key is one command, not a stream of them (REPEATING_ACTIONS).
        // Swallowed rather than ignored: it is ours, and a repeat Enter must
        // not fall through to whatever the first one moved focus onto.
        if (event.repeat && !REPEATING_ACTIONS.has(action)) {
            event.preventDefault();
            return;
        }
        if (!this.dispatch(action, 'key')) return;
        event.preventDefault();
    }

    /**
     * Is this copy the one input is for? Over the canvas: whenever nothing
     * modal is up. Docked in the 3D view: whenever the surface is the thing
     * being driven — its own modal hold is up the whole time, so that
     * cannot be the question, but a prompt raised over it still wins.
     */
    private inputLive(): boolean {
        return this.docked()
            ? this.dialogService.drivesInput(this.host.nativeElement)
            : !this.dialogService.hasOpenDialogs();
    }

    /** W/A/S/D as the directions — docked only, and never over a binding (`WALKER_DIRECTIONS`). */
    private walkerDirection(event: KeyboardEvent): InputAction | null {
        if (!this.docked() || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
        return WALKER_DIRECTIONS[event.key.toLowerCase()] ?? null;
    }

    private ownsConfirm(event: KeyboardEvent): boolean {
        const target = event.target;
        if (!(target instanceof Element)) return true;
        const control = target.closest(
            'button, [href], input, select, textarea, [contenteditable="true"]',
        );
        return control === null || control.classList.contains('row-button');
    }

    /**
     * ONE table for both worlds. Returns whether the action was consumed, so
     * the keyboard route knows whether to swallow the press.
     */
    private dispatch(action: InputAction, source: 'key' | 'pad', button = -1): boolean {
        if (!this.store.open()) {
            if (action === INPUT_ACTIONS.HOME_RESIDENTS && source === 'pad' && this.store.insideHouse() && !this.store.plotTarget()) {
                this.openResidents();
                return true;
            }
            // The editor key/button is the Decorate entry while it is closed:
            // the same press as the dock's button, by the same rule
            // (`store.entry()`). Nothing else reaches a closed overlay.
            if (action === INPUT_ACTIONS.HOME_EDITOR && !this.docked()) return this.decorate();
            return false;
        }
        // The piece's bar (#4474), while it is up over the room: this copy
        // stays the one input owner and drives it (`HomePieceToolbarService`).
        const bar = this.toolbar.menuShown();
        switch (action) {
            case INPUT_ACTIONS.HOME_UP:
            case INPUT_ACTIONS.HOME_DOWN:
                // Up/down leave the bar for the room: it closes, the cursor moves.
                if (bar) this.store.closePieceMenu();
                this.navigate(action === INPUT_ACTIONS.HOME_UP ? -1 : 1);
                return true;
            case INPUT_ACTIONS.HOME_LEFT:
            case INPUT_ACTIONS.HOME_RIGHT: {
                const step = action === INPUT_ACTIONS.HOME_LEFT ? -1 : 1;
                // The pad's left/right walk the bar. A key that reaches here
                // came from outside it (the bar's own arrows are consumed by
                // its roving focus), so it closes the bar and aims, as up/down do.
                if (bar && source === 'pad') {
                    this.toolbar.step(step);
                    return true;
                }
                if (bar) this.store.closePieceMenu();
                this.store.moveCursor(step, 0);
                return true;
            }
            case INPUT_ACTIONS.HOME_CONFIRM:
                // A presses the bar's focused item (Move, as it opens). Enter
                // on a focused item is that button's own click and never gets
                // here; from the room it presses the bar too, but in the open
                // Bag it is the row's.
                if (bar && (source === 'pad' || !this.store.bagOpen())) {
                    this.toolbar.activate();
                    return true;
                }
                this.activate();
                return true;
            case INPUT_ACTIONS.HOME_BACK:
                this.back();
                return true;
            case INPUT_ACTIONS.HOME_ROTATE:
                this.rotate();
                return true;
            case INPUT_ACTIONS.HOME_FREE:
                // Docked, a button the 3D camera also holds is the camera's
                // (the recentre's R3 by default, and a turn's on a yard over
                // the camp): the HUD's Free button is the pad's way to the
                // toggle in that view.
                if (source === 'pad' && this.docked() && this.cameraHolds(button)) return false;
                this.toggleFree();
                return true;
            case INPUT_ACTIONS.HOME_PUT_AWAY:
                this.putAway();
                return true;
            case INPUT_ACTIONS.HOME_ROOM_NEXT:
                // One room, nothing to walk to: leave the press alone.
                return this.store.nextRoom();
            case INPUT_ACTIONS.HOME_UNDO:
                this.undo();
                return true;
            case INPUT_ACTIONS.HOME_DONE:
                this.done();
                return true;
            case INPUT_ACTIONS.HOME_VIEW_3D:
                return this.toggle3d();
            case INPUT_ACTIONS.HOME_CONTROLS:
                this.openControls();
                return true;
            case INPUT_ACTIONS.HOME_EDITOR:
                // Open and close are the same key: pressing it again leaves.
                // From the pad it is the room walk instead (the same button,
                // HOME_ROOM_NEXT), which is why the source matters here and
                // nowhere else.
                if (source === 'key') this.done();
                return source === 'key';
            default:
                return false;
        }
    }

    // ─── operations (one route each for keyboard, pad and touch) ───

    protected rotate(): void {
        this.store.rotate();
    }

    /** Free placement on or off: the key, the pad button and the HUD toggle (doc 73 §6). */
    protected toggleFree(): void {
        this.store.toggleFreePlacement();
    }

    /**
     * Does the docked 3D camera answer to this pad button? Its recentre
     * always; the camp's turns too while the yard is drawn on the 3D camp
     * (`Home3dOverlayService.campYard`). The shipped turns are right-stick
     * flicks no editor action holds, so this matters for a remap saved
     * before the two were checked against each other.
     */
    private cameraHolds(button: number): boolean {
        if (button < 0) return false;
        const camera = this.home3d.campYard()
            ? [INPUT_ACTIONS.HOME_CAMERA_RECENTRE, ...CAMP_3D_TURN_ACTIONS]
            : [INPUT_ACTIONS.HOME_CAMERA_RECENTRE];
        return camera.some(action => this.bindings.buttonsFor(action).includes(button));
    }

    protected confirm(): void {
        void this.store.confirm();
    }

    protected putAway(): void {
        void this.store.putAway();
    }

    protected undo(): void {
        void this.store.undo();
    }

    protected done(): void {
        this.store.close();
    }

    /**
     * Switch to the 3D view (the button, V, L3). False when it is not on
     * offer — the feature is off, or this device cannot draw it — so the
     * key is left alone rather than swallowed.
     */
    protected toggle3d(): boolean {
        const view = this.view3d();
        if (!view || view.block !== null) return false;
        // Docked, this button is the pressed half: it leads back to 2D. From
        // 2D it is the player asking for 3D, which lifts a failure's hold.
        if (!this.docked()) this.roomWalk3d.retry();
        this.roomWalk3d.chose();
        void (this.docked() ? this.home3d.show2d() : this.home3d.show3d());
        return true;
    }

    /**
     * Back out one step (pad B / Esc) — the reverse of `takeRow`, one layer
     * a press (#4474): the piece's bar closes; then the piece in hand goes
     * back (a lifted one to its own cell, a palette one into the Bag, which
     * opens on its row: the store's `cancelHeld`); then, with empty hands
     * and the Bag shut, the Bag opens; and only from the open Bag with
     * empty hands does it leave — the 2D editor closes, and the docked one
     * leads to the 2D editor, still open (ticket #1583, step 3), storing
     * nothing: only the toggle remembers a view. The surface's Escape takes
     * the same steps (`Home3dOverlayComponent.back`).
     */
    protected back(): void {
        if (this.toolbar.backOut()) return;
        if (!this.store.bagOpen()) {
            this.store.openBag();
            return;
        }
        if (this.docked()) void this.home3d.close();
        else this.done();
    }

    /** The Bag button: open the drawer, or shut it so the room has the whole view. */
    protected toggleBag(): void {
        if (this.store.bagOpen()) this.store.closeBag();
        else this.store.openBag();
    }

    /**
     * The header's Controls button, `?` and START: the Controls dialog, at
     * the section for the view on screen — "Home editor" over the 2D room,
     * "Home in 3D" (the camera, with the editor's keys noted) in 3D. Focus
     * returns here when it closes.
     */
    protected openControls(): void {
        this.controlsHint.dismiss();
        openControlsDialog(this.dialogService, this.docked() ? 'home3d' : 'homeEditor');
    }

    /**
     * Opening the editor destroys the dock button that had focus (the row
     * leaves the dock while the editor is up), so a keyboard or pad player
     * who opened it from Decorate would otherwise come back to <body>. The
     * close puts focus on the new Decorate button instead (WCAG 2.4.3), the
     * way a dialog returns it to its opener.
     */
    protected decorate(): boolean {
        if (this.store.entry().kind === 'open') {
            this.returnFocusToDecorate = document.activeElement === this.decorateButton()?.nativeElement;
        }
        return this.store.pressDecorate();
    }

    protected openResidents(): void {
        if (this.dialogService.hasOpenDialogs()) return;
        this.dialogService.open(HomeResidentsDialogComponent, {
            backdropClass: 'cdk-overlay-transparent-backdrop',
        });
    }

    protected applySwatch(swatchId: string): void {
        void this.store.applySwatch(swatchId);
    }

    /**
     * Take a piece out of the Bag and carry it to the room. The ONLY route
     * there used to be this row's `(click)`, which is what made the editor
     * unusable without a mouse; it is shared with `activate()` below, so the
     * click, the Enter and the pad's A button all run the same line.
     *
     * The take SHUTS the Bag (the store's `select`) and focus goes to the
     * room, which is the fix for "A does not place": taking a piece used to
     * leave the player on the palette, where the next A took it again. A
     * refused take (none left) stays put, so the refusal is read where the
     * row is.
     */
    protected takeRow(furnitureId: string): void {
        this.store.select(furnitureId);
    }

    /**
     * A Sets row's "yes": the first missing piece the player owns goes into
     * hand and the player is carried to the room, exactly as a palette take
     * does. Nothing to take stays put, so the refusal is read on the row.
     */
    protected takeSetRow(setId: string): void {
        this.store.takeFromSet(setId);
    }

    /**
     * Up/down: the rows in the open Bag, the cursor while it is shut. What
     * the player is looking at is the thing the arrows steer.
     */
    private navigate(step: number): void {
        if (this.rowCount() === 0) {
            this.store.moveCursor(0, step);
            return;
        }
        this.moveHighlight(step);
    }

    /**
     * One row, through the cursor list — which CLAMPS where this used to
     * wrap. A windowed list must not wrap: it would teleport the window with
     * no visual continuity and make "▲ is hidden" and "Up goes to the
     * bottom" true at the same time (doc 29 §3.2).
     *
     * The keyboard usually does not come through here at all. The directive
     * handles Up/Down itself when a row has focus and stops the event, so
     * this is the PAD's route (and the keyboard's while focus is still on
     * <body>, which is where opening the editor leaves it — the dock button
     * that had focus was destroyed by the open).
     */
    private moveHighlight(step: number): void {
        const list = this.list();
        if (!list) return;
        // Opening the editor destroys the dock button that had focus, so the
        // first press usually arrives with focus on <body>. It should ENTER
        // the list at the cursor row, not skip past it — and the list only
        // pulls focus on its own when focus was already inside (a rail
        // chevron tap must not yank it off the ▼).
        if (!list.holdsFocus()) {
            list.focusCursor();
            return;
        }
        list.moveCursor(step < 0 ? -1 : 1);
    }

    /** Enter / pad A: what the open Bag's tab does with "yes", or the room's confirm while it is shut. */
    private activate(): void {
        if (!this.store.bagOpen()) {
            this.confirmOnCursor();
            return;
        }
        switch (this.activeTab()) {
            case 'palette': {
                const row = this.paletteRows()[this.highlight()];
                if (row) this.takeRow(row.furnitureId);
                break;
            }
            case 'swatches': {
                const row = this.store.swatches()[this.highlight()];
                if (row) this.applySwatch(row.swatchId);
                break;
            }
            case 'sets': {
                const row = this.store.sets()[this.highlight()];
                if (row) this.takeSetRow(row.set.id);
                break;
            }
        }
    }

    /**
     * Is Enter / A on the room "Select / Place" here? Wherever a view draws
     * the piece's bar (#4474: the 3D room, and the 2D room through the plot
     * scene): with empty hands it selects (`opensToolbar`), with a piece in
     * hand it places.
     */
    private selectsOnCursor(): boolean {
        return this.toolbar.drawable();
    }

    /** Does Enter / A on the room open the piece's bar rather than lift? */
    private opensToolbar(): boolean {
        return this.selectsOnCursor() && this.store.heldFurnitureId() === null;
    }

    /**
     * Enter / pad A on the room. Where the bar is drawn, with empty hands it
     * SELECTS: the piece's bar opens, focus on Move, and the next
     * press runs Move (#4474). With nothing under the cursor that is the
     * same refusal Lift gives. Otherwise it is the store's confirm: place
     * the piece in hand, or lift the one under the cursor.
     */
    private confirmOnCursor(): void {
        if (this.opensToolbar()) {
            this.toolbar.open();
            return;
        }
        this.confirm();
    }

    /**
     * Show a Bag tab — the strip's LB/RB/Q/E/tap, or the Bag opening — and
     * put focus in its list, because the switch destroyed whatever held
     * focus and a pad's next press must land in the new tab, not on `<body>`.
     *
     * A switch made FROM the strip (a tapped tab, an arrow along the tabs)
     * leaves focus on the tab, as the strip does in every dialog. The strip
     * leaves every other re-home to us (`owner="overlay"`), because only
     * this component knows the row to land on: the piece in hand, or
     * `landOn` — the one just put back — rather than the top of the list.
     */
    protected showTab(tab: BagTab, landOn: string | null = this.store.heldFurnitureId()): void {
        const fromStrip = this.stripHoldsFocus();
        this.activeTab.set(tab);
        const at = this.paletteRows().findIndex(r => r.furnitureId === landOn);
        const target = tab === 'palette' && at >= 0 ? at : 0;
        // After render, not now: each tab owns its own cursor list, so the
        // one to place the cursor in does not exist yet.
        afterNextRender(
            () => {
                const list = this.list();
                // Focus FIRST, then move: the list only carries focus along
                // with its cursor when focus is already inside it, and a row
                // gaining focus points the cursor at itself.
                if (!fromStrip) list?.focusCursor();
                // `moveTo` rather than `pointTo` because the window has to
                // come along — a cursor on row 40 over an offset of 0 is the
                // "Page 1 while showing page two" bug from the other end
                // (doc 29 §3.1).
                list?.moveTo(target);
            },
            { injector: this.injector },
        );
    }

    /**
     * Focus the room: the 3D canvas when docked (the surface's), the 2D
     * room's description otherwise — the parking point a reader hears the
     * cursor on. The piece toolbar's `left` comes here too.
     */
    protected focusRoom(): void {
        const canvas = this.docked()
            ? this.host.nativeElement.closest('.room')?.querySelector<HTMLElement>('canvas')
            : null;
        (canvas ?? this.roomFocus()?.nativeElement)?.focus();
    }

    /** After the Bag has gone: the room takes focus unless something else already did (a dialog, a click). */
    private focusRoomAfterRender(): void {
        afterNextRender(
            () => {
                const active = this.host.nativeElement.ownerDocument.activeElement;
                if (active && active !== this.host.nativeElement.ownerDocument.body && active.isConnected) return;
                this.focusRoom();
            },
            { injector: this.injector },
        );
    }

    private bagButtonHoldsFocus(): boolean {
        const button = this.bagButton()?.nativeElement;
        return !!button && button === this.host.nativeElement.ownerDocument.activeElement;
    }

    /**
     * Where this copy's panel is: the host, or the band sheet's frame, which
     * is drawn in the CDK overlay container rather than under the host.
     */
    private surface(): HTMLElement {
        return (this.bandSheet() ? this.paletteFrame()?.nativeElement : null) ?? this.host.nativeElement;
    }

    private stripHoldsFocus(): boolean {
        const strip = this.surface().querySelector('[role="tablist"]');
        return !!strip && strip.contains(this.host.nativeElement.ownerDocument.activeElement);
    }

    // ─── presentation helpers ───

    protected propUrl(baseTexture: string): string {
        return this.assets.getAssetUrl(`objects/${baseTexture}.png`);
    }

    /**
     * The debug-asset-map catalogue's broken-asset flagging (doc 22 §5.4):
     * a row whose CDN image 404s falls back to the labelled placeholder
     * rather than rendering a browser's broken-image glyph.
     */
    protected onBrokenAsset(furnitureId: string): void {
        this.brokenAssets.update(set => new Set([...set, furnitureId]));
    }

    protected isBroken(furnitureId: string): boolean {
        return this.brokenAssets().has(furnitureId);
    }

    /**
     * Does this row still have no picture? Either the registry never gave it
     * one (doc 22 §8's labelled placeholder) or the CDN 404'd the one it
     * named. The player does not care which; both draw the swatch and both
     * say "no art yet" in words.
     */
    protected isArtPending(row: CatalogueRow): boolean {
        return !row.def.baseTexture || this.isBroken(row.furnitureId);
    }

    /** A flower bed's stage-strip thumb (`flowerEditorThumb`), or null for any other row. */
    protected flowerThumb(furnitureId: string): FlowerEditorThumb | null {
        return flowerEditorThumb(furnitureId);
    }

    protected cssUrl(sheet: string): string {
        return `url("${this.propUrl(sheet)}")`;
    }

    protected tint(value: number): string {
        return `#${value.toString(16).padStart(6, '0')}`;
    }

    protected layerLabel(layer: string): string {
        return this.t(`story.home.layer.${layer}`);
    }

    protected sectionLabel(section: string): string {
        return this.t(`story.home.editor.section.${section}`);
    }

    protected roomLabel(roomId: string): string {
        return this.t(`story.home.room.${roomId}`);
    }

    /**
     * Accessible name carries the piece AND its layer, not the image (1.1.1)
     * — and, for a row with no art yet, the same words the badge shows. An
     * `aria-label` REPLACES the row's inner text for a screen reader, so a
     * state that lives only in the badge would be a state only sighted
     * players get. The piece's set comes last, in the same words the meta
     * line shows, so the name still leads (#4820 part 5).
     */
    protected rowLabel(row: CatalogueRow): string {
        const label = this.t('story.home.editor.row-label', {
            item: this.t(row.def.nameKey),
            layer: this.layerLabel(row.def.layer),
            count: String(row.owned),
        });
        // The art badge's comma predates the set; it stays where it was.
        const named = this.isArtPending(row) ? `${label}, ${this.t('story.home.editor.art-pending')}` : label;
        const setName = this.rowSetName(row);
        return setName ? `${named}${this.t('story.home.editor.sets.separator')}${setName}` : named;
    }

    /** "Woodland Cottage set", or null for a piece in no set (#4820 part 5). */
    protected rowSetName(row: CatalogueRow): string | null {
        const set = furnitureSetOf(row.furnitureId);
        return set ? this.t('story.home.editor.row-set', { set: this.t(set.nameKey) }) : null;
    }

    /** "3 / 4": distinct members placed, against what completes the set. */
    protected setProgress(row: FurnitureSetProgress): string {
        return this.t('story.home.editor.sets.progress', {
            placed: String(Math.min(row.placed.length, row.set.minPieces)),
            needed: String(row.set.minPieces),
        });
    }

    /** What the set still lacks, by name — or, once complete, what it gives the room. */
    protected setDetail(row: FurnitureSetProgress): string {
        if (row.complete) {
            return this.t('story.home.editor.sets.complete', { effect: this.t(row.set.effectKey) });
        }
        const names = row.missing.map(id => {
            const def = getFurnitureDef(id);
            return def ? this.t(def.nameKey) : id;
        });
        return this.t('story.home.editor.sets.missing', {
            items: names.join(this.t('story.home.editor.sets.separator')),
        });
    }

    /** "Place Honey Pot": what this row's "yes" puts in hand, or null when it would refuse. */
    protected setAction(row: FurnitureSetProgress): string | null {
        const id = this.store.takeableFrom(row);
        const def = id ? getFurnitureDef(id) : undefined;
        return def ? this.t('story.home.editor.sets.action', { item: this.t(def.nameKey) }) : null;
    }

    /**
     * The row's name, progress, detail and action in one. An aria-label
     * replaces the inner text, so the action is said on every row, which a
     * reader only hears on the focused one anyway.
     */
    protected setRowLabel(row: FurnitureSetProgress): string {
        const label = this.t('story.home.editor.sets.row-label', {
            set: this.t(row.set.nameKey),
            progress: this.setProgress(row),
            detail: this.setDetail(row),
        });
        const action = this.setAction(row);
        return action ? `${label}${this.t('story.home.editor.sets.separator')}${action}` : label;
    }

    protected swatchLabel(themeName: string, section: string): string {
        return this.t('story.home.editor.swatch-label', {
            item: themeName,
            section: this.sectionLabel(section),
        });
    }

    /** Missing keys render AS the key (doc 14 §3) rather than as blank UI. */
    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }
}
