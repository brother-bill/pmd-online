import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    computed,
    effect,
    inject,
    linkedSignal,
    signal,
    viewChild,
} from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { LibGameButtonDirective, LibGamepadService } from '@singularity/ngx-ui';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { injectText } from '../../../../core/services/i18n/inject-text';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { RestaurantPlanningService } from '../../services/restaurant-planning.service';
import { dayGlyph } from '../day-card/restaurant-day-card.model';
import { openTabAtTop } from '../dialog-top';
import { CafeDishArtComponent } from '../dish-art/cafe-dish-art.component';
import { HeadChefMarkComponent } from '../head-chef/head-chef-mark.component';
import type { MenuRefusal, PlanningTab, ShopRow } from '../../services/restaurant-planning';
import {
    MENU_REFUSAL_KEYS,
    PLANNING_TABS,
    PLANNING_TAB_KEYS,
    menuRefusal,
} from '../../services/restaurant-planning';
import {
    PIECE_NAME_KEYS,
    checkDrop,
    checkPick,
    draftKinds,
} from '../../scenes/planning/layout-editor';
import type { EditorAction, EditorRefusal, PaletteKind } from '../../scenes/planning/layout-editor';
import { INPUT_ACTIONS } from '../../../../shared/config/input-bindings.config';
import { ingredientNameText } from '../../../../shared/lib/items/item-name';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { RestaurantRecordsService } from '../../services/restaurant-records.service';
import { RestaurantSignFieldComponent } from '../sign/restaurant-sign-field.component';

/** The pad's rotate, namespaced (doc 10's two input worlds): the home editor's X, read from the bindings. */
const PAD_ROTATE = 'pmdPlanningRotate';

/** Literal keys for the shop's four states, so `validate:story-keys` sees them. */
/** The cursor cell's verdict when a press there would land (a refusal reads its echo key). */
const CELL_VERDICT_KEYS = {
    pick: 'story.restaurant.planning.layout.verdict.canPick',
    put: 'story.restaurant.planning.layout.verdict.canPut',
    swap: 'story.restaurant.planning.layout.verdict.canSwap',
} as const;

/** The two parts of the editor that only the expanded panel shows, named for the toggle's aria-controls. */
const MORE_IDS = 'planning-layout-how planning-layout-tools';

const SHOP_STATUS_KEYS: Readonly<Record<ShopRow['status'], string>> = {
    buy: 'story.restaurant.planning.shop.status.buy',
    owned: 'story.restaurant.planning.shop.status.owned',
    short: 'story.restaurant.planning.shop.status.short',
    locked: 'story.restaurant.planning.shop.status.locked',
};

/**
 * The planning screen (doc 45 §13.3, §16.5, R11): Ledger / Tomorrow /
 * Upgrades / Layout / Menu / Radio between two days of a run.
 *
 * - **A docked dialog, not a modal.** It opens on the room's right edge with
 *   no backdrop, so the room stays in view — and tappable, which is how
 *   the layout editor takes a touch. Closing it hands the arrows back to
 *   the chef, who walks the room (the radio works; stations are inert); the
 *   dock button (`restaurant-planning-dock.component.ts`) reopens it.
 * - **The host drives, everyone mirrors.** Every row is derived from the
 *   frame that just landed (`RestaurantPlanningService`), so a guest's panel
 *   IS the host's, read-only, with one button of their own: the courtesy
 *   *Ready*. Every host action is one host input — the machine re-checks it,
 *   and a greyed-out row here is that same rule read ahead of time, with
 *   the reason printed beside it (never colour alone, 1.4.1).
 * - **Two input worlds, one surface.** ngx-ui buttons (`libGameBtn`; the
 *   rows are its `card` variant, so the focus ring, the picked row and the
 *   greyed-out row are the lib's, never this file's) in a `DialogService`
 *   dialog: the service's focus walk and A/B serve the pad, the tab strip's
 *   LB/RB (Q/E) cycle the tabs. The layout editor adds what a list cannot:
 *   a cursor pane that owns the arrows (`data-pmd-arrow-owner`, so the pad's
 *   d-pad is forwarded to it as arrows), Enter/A to pick up or put down, R/X
 *   to rotate, Esc/B to put a piece back — every one also a visible button,
 *   and every one ending in `planning.dispatch(action)`, the same call a tap
 *   on the room makes.
 * - **A slim strip while a draft exists** (#4264 item 6). The full panel is
 *   460px of the room's right edge, which hid most of the room being
 *   rearranged. So editing starts COLLAPSED: the same frame narrows to a
 *   strip with the cursor pane (the held piece, the cursor cell and that
 *   cell's verdict, from the scene's own `checkPick` / `checkDrop`), the
 *   live echo, the layout's problems, Done, Discard and an Expand toggle
 *   (`aria-expanded`). Expanding puts the instructions, the palette, the
 *   legend, the pick / rotate / put-back row and the footer back in place.
 *   The tab strip is gone for the whole edit (Done or Discard are the only
 *   ways out of it). The toggle and the cursor pane are the same nodes in
 *   both shapes, so a press on either never drops focus. No collapse lives
 *   in `PmdDialogFrameComponent`: that is every dialog's chrome.
 */
@Component({
    selector: 'app-restaurant-planning',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(keydown)': 'onKeydown($event)',
        '[class.compact]': 'compact()',
    },
    imports: [CafeDishArtComponent, HeadChefMarkComponent, LibGameButtonDirective, PmdDialogFrameComponent, PmdTabStripComponent, RestaurantSignFieldComponent],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.restaurant.planning.title')"
            [closable]="!planning.draft()"
            [phoneLayout]="compact() ? 'keep' : 'fill'"
            [pinFooter]="true"
            scroll="body">
            <div class="heading-line" pmdDialogHeader data-pmd-frame-split>
                <h2 class="title">{{ title() }}</h2>
                <!-- The tabs stand down for the whole edit: Done or Discard are its
                     only ways out, and a hidden strip would still hear LB/RB. -->
                @if (!planning.draft()) {
                    <app-pmd-tab-strip
                        class="tabs"
                        [tabs]="tabs()"
                        [selected]="tab()"
                        (selectedChange)="selectTab($event)"
                        [ariaLabel]="t('story.restaurant.planning.title')" />
                }
            </div>

            <p class="status pmd-small-print" role="status" aria-live="polite">
                @if (statusNamesTill()) {
                    <span class="coin" aria-hidden="true">💰</span>
                }
                {{ status() }}
            </p>

            @if (planning.draft(); as draft) {
                <div class="editor">
                    @if (expanded()) {
                        <div id="planning-layout-how">
                            <p class="how">{{ t('story.restaurant.planning.layout.how') }}</p>
                            @if (planning.palette().length > 0) {
                                <h3 class="section">{{ t('story.restaurant.planning.layout.palette') }}</h3>
                                <ul class="rows palette" role="list">
                                    @for (entry of planning.palette(); track entry.kind) {
                                        <li>
                                            <button
                                                type="button"
                                                libGameBtn variant="card" class="pick"
                                                [attr.aria-disabled]="entry.count === 0 || !!draft.held || null"
                                                (click)="take(entry.kind)">
                                                <span class="pick-name">{{ t(pieceKey(entry.kind)) }}</span>
                                                <span class="pick-why">×{{ entry.count }}</span>
                                            </button>
                                        </li>
                                    }
                                </ul>
                            }
                        </div>
                    }
                    <!-- The cursor pane: a real button, so Enter/Space and the
                         pad's A are the browser's click, and it owns the arrows
                         (the dialog forwards the d-pad to an arrow owner). -->
                    <button
                        #cursorPane
                        type="button"
                        libGameBtn variant="card" class="cursor-pane"
                        data-pmd-arrow-owner
                        [attr.aria-label]="cursorLabel()"
                        (keydown)="onCursorKey($event)"
                        (click)="edit({ kind: 'confirm' })">
                        <span class="held">{{ heldText() }}</span>
                        <span class="under">{{ underText() }}</span>
                        @if (cellVerdict(); as verdict) {
                            <span class="verdict" [class.bad]="!verdict.ok">
                                <span aria-hidden="true">{{ verdict.ok ? '✔' : '✖' }}</span> {{ verdict.text }}
                            </span>
                        }
                    </button>
                    <p class="echo" [class.bad]="planning.echo()?.refused" role="status" aria-live="polite">
                        {{ echoText() }}
                    </p>
                    @if (expanded()) {
                        <div id="planning-layout-tools">
                            @if (!isTouch()) {
                                <ul class="legend" [attr.aria-label]="t('story.restaurant.planning.layout.legend')">
                                    @for (entry of legend(); track entry.label) {
                                        <li><span class="glyph">{{ entry.glyph }}</span> {{ entry.label }}</li>
                                    }
                                </ul>
                            } @else {
                                <p class="note pmd-small-print">{{ t('story.restaurant.planning.layout.touch') }}</p>
                            }
                        </div>
                    }
                    <!-- A finger has no R and no Esc: on a touch screen the strip carries them too. -->
                    @if (expanded() || isTouch()) {
                    <div class="row-actions tools">
                        <button type="button" libGameBtn variant="secondary" class="small" (click)="edit({ kind: 'confirm' })">
                            {{ t(draft.held ? 'story.restaurant.planning.layout.put' : 'story.restaurant.planning.layout.pick') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="small"
                            [attr.aria-disabled]="draft.held?.kind !== 'table' || null"
                            (click)="edit({ kind: 'rotate' })">
                            {{ t('story.restaurant.planning.layout.rotate') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="small"
                            [attr.aria-disabled]="!draft.held || null"
                            (click)="edit({ kind: 'cancel' })">
                            {{ t('story.restaurant.planning.layout.putBack') }}
                        </button>
                    </div>
                    }
                    @if (problems().length > 0) {
                        <ul class="problems" [attr.aria-label]="t('story.restaurant.planning.layout.problems')">
                            @for (problem of problems(); track $index) {
                                <li><span aria-hidden="true">✖</span> {{ problem }}</li>
                            }
                        </ul>
                    } @else if (!draft.held) {
                        <p class="note pmd-small-print"><span aria-hidden="true">✔</span> {{ t('story.restaurant.planning.layout.valid') }}</p>
                    }
                    <div class="row-actions edit-actions">
                        <button
                            type="button"
                            libGameBtn class="done"
                            [attr.aria-disabled]="!planning.canCommit() || null"
                            [attr.aria-describedby]="planning.canCommit() ? null : 'planning-done-why'"
                            (click)="commit()">
                            {{ t('story.restaurant.planning.layout.done') }}
                        </button>
                        <button type="button" libGameBtn variant="secondary" class="discard" (click)="stopEditing()">
                            {{ t('story.restaurant.planning.layout.discard') }}
                        </button>
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="toggle"
                            [attr.aria-expanded]="expanded()"
                            [attr.aria-controls]="expanded() ? moreIds : null"
                            (click)="toggleExpanded()">
                            <span aria-hidden="true">{{ expanded() ? '▴' : '▾' }}</span>
                            {{ t(expanded() ? 'story.restaurant.planning.layout.collapse' : 'story.restaurant.planning.layout.expand') }}
                        </button>
                    </div>
                    @if (!planning.canCommit()) {
                        <p class="note pmd-small-print" id="planning-done-why">{{ doneWhy() }}</p>
                    }
                </div>
            } @else {
                <div
                    class="tab-panel"
                    role="tabpanel"
                    [id]="strip()?.panelId(tab()) ?? null"
                    [attr.aria-labelledby]="strip()?.tabId(tab()) ?? null">
                    @switch (tab()) {
                        @case ('ledger') {
                            @if (planning.ledger(); as ledger) {
                                @if (!statusNamesTill()) {
                                    <p class="till">
                                        <span class="coin" aria-hidden="true">💰</span>
                                        {{ t('story.restaurant.planning.ledger.till', { till: ledger.till }) }}
                                    </p>
                                }
                                @if (ledger.rows.length > 0) {
                                    <table class="ledger">
                                        <caption class="sr-only">{{ t('story.restaurant.planning.tab.ledger') }}</caption>
                                        <thead>
                                            <tr>
                                                <th scope="col">{{ t('story.restaurant.planning.ledger.day') }}</th>
                                                <th scope="col">{{ t('story.restaurant.planning.ledger.takings') }}</th>
                                                <th scope="col">{{ t('story.restaurant.planning.ledger.served') }}</th>
                                                <th scope="col">{{ t('story.restaurant.planning.ledger.lost') }}</th>
                                                <th scope="col">{{ t('story.restaurant.planning.ledger.stars') }}</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            @for (row of ledger.rows; track row.day) {
                                                <tr>
                                                    <th scope="row">
                                                        {{ t('story.restaurant.day.card', { day: row.day, title: t(row.titleKey) }) }}
                                                    </th>
                                                    <td><span class="coin" aria-hidden="true">💰</span>{{ row.takings }}</td>
                                                    <td>{{ row.served }}</td>
                                                    <td>{{ row.lost }} / {{ row.limit }}</td>
                                                    <td>
                                                        <span class="gold" aria-hidden="true">{{ stars(row.stars) }}</span>
                                                        <span class="sr-only">{{ t('story.restaurant.results.stars', { stars: row.stars }) }}</span>
                                                    </td>
                                                </tr>
                                            }
                                        </tbody>
                                    </table>
                                    <p class="note pmd-small-print">
                                        <span class="coin" aria-hidden="true">💰</span>
                                        {{ t('story.restaurant.planning.ledger.total', { total: ledger.total, days: ledger.rows.length }) }}
                                    </p>
                                } @else {
                                    <p class="note pmd-small-print">{{ t('story.restaurant.planning.ledger.empty') }}</p>
                                }
                                <p class="note pmd-small-print">
                                    {{ t('story.restaurant.planning.ledger.progress', { day: ledger.next, days: ledger.days }) }}
                                </p>
                                <p class="note pmd-small-print">{{ t('story.restaurant.planning.ledger.tillNote') }}</p>
                            }
                        }
                        @case ('tomorrow') {
                            @if (planning.tomorrow(); as day) {
                                <div class="feature day">
                                    <span class="day-glyph" aria-hidden="true">{{ glyphOf(day.icon) }}</span>
                                    <div class="day-text">
                                        <h3 class="day-title">{{ t('story.restaurant.day.card', { day: day.day, title: t(day.titleKey) }) }}</h3>
                                        <p>{{ t(day.ruleKey) }}</p>
                                        <p class="note pmd-small-print">
                                            {{ t('story.restaurant.planning.tomorrow.length', { time: clock(day.seconds) }) }}
                                            ·
                                            {{ t('story.restaurant.planning.tomorrow.limit', { limit: day.limit }) }}
                                        </p>
                                        @if (day.shortage) {
                                            <p class="warn">{{ t('story.restaurant.planning.tomorrow.shortage', { item: ingredient(day.shortage) }) }}</p>
                                        }
                                        @if (day.mopDiscount) {
                                            <p class="note pmd-small-print">{{ t('story.restaurant.planning.tomorrow.mopDiscount') }}</p>
                                        }
                                    </div>
                                </div>
                                @if (day.answers.length > 0) {
                                    <div class="panel">
                                        <h3 class="section">{{ t('story.restaurant.planning.tomorrow.answers') }}</h3>
                                        <ul class="rows" role="list">
                                            @for (answer of day.answers; track answer.id) {
                                                <li class="row">
                                                    <span>{{ t(answer.nameKey) }}</span>
                                                    <span [class.owned]="answer.owned">
                                                        <span aria-hidden="true">{{ answer.owned ? '✔' : '·' }}</span>
                                                        {{ t(answer.owned ? 'story.restaurant.planning.tomorrow.owned' : 'story.restaurant.planning.tomorrow.notOwned') }}
                                                    </span>
                                                </li>
                                            }
                                        </ul>
                                    </div>
                                }
                                <!-- The café's name (R18): the host hangs it as a host input,
                                     so every chef's sign changes on the same frame. -->
                                <div class="panel">
                                    <h3 class="section">{{ t('story.restaurant.sign.heading') }}</h3>
                                    <app-restaurant-sign-field
                                        [name]="planning.sign()"
                                        [editable]="planning.isHost()"
                                        [hint]="t(planning.isHost() ? 'story.restaurant.sign.hostNote' : 'story.restaurant.sign.guestNote')"
                                        (commit)="hangSign($event)" />
                                </div>
                            }
                        }
                        @case ('upgrades') {
                            @if (!statusNamesTill()) {
                                <p class="till">
                                    <span class="coin" aria-hidden="true">💰</span>
                                    {{ t('story.restaurant.planning.ledger.till', { till: till() }) }}
                                </p>
                            }
                            <ul class="rows" role="list">
                                @for (row of planning.shop(); track row.id) {
                                    <li>
                                        <button
                                            type="button"
                                            libGameBtn variant="card" class="pick"
                                            [attr.aria-disabled]="!planning.isHost() || row.status !== 'buy' || null"
                                            (click)="buy(row)">
                                            <span class="pick-body">
                                                <span class="pick-name">
                                                    {{ t(row.nameKey) }}
                                                    @if (row.max > 1) {
                                                        <span class="tag">{{ row.owned }} / {{ row.max }}</span>
                                                    }
                                                    @if (row.suggested) {
                                                        <span class="tag gold">{{ t('story.restaurant.planning.shop.suggested') }}</span>
                                                    }
                                                </span>
                                                <span class="pick-desc">{{ t(row.descKey) }}</span>
                                            </span>
                                            <span class="pick-why">
                                                @if (row.status === 'locked') {
                                                    {{ t(shopStatus.locked, { level: row.level }) }}
                                                } @else if (row.status === 'owned') {
                                                    <span aria-hidden="true">✔</span> {{ t(shopStatus.owned) }}
                                                } @else {
                                                    <span class="coin" aria-hidden="true">💰</span>
                                                    {{ t(shopStatus[row.status], { price: row.price }) }}
                                                }
                                            </span>
                                        </button>
                                    </li>
                                }
                            </ul>
                        }
                        @case ('layout') {
                            <p class="note pmd-small-print">{{ t('story.restaurant.planning.layout.intro') }}</p>
                            @if (planning.isHost()) {
                                <div class="row-actions">
                                    <button type="button" libGameBtn (click)="startEditing()">
                                        {{ t('story.restaurant.planning.layout.edit') }}
                                    </button>
                                </div>
                            } @else {
                                <p class="note pmd-small-print">{{ t('story.restaurant.planning.guest.layout') }}</p>
                            }
                        }
                        @case ('menu') {
                            @if (planning.menu(); as menu) {
                                <p class="note pmd-small-print">
                                    {{ t(menu.spent ? 'story.restaurant.planning.menu.spent' : 'story.restaurant.planning.menu.how', { max: menu.max }) }}
                                </p>
                                <h3 class="section">
                                    {{ t('story.restaurant.planning.menu.current', { n: menu.current.length, max: menu.max }) }}
                                </h3>
                                <ul class="rows dishes" role="list">
                                    @for (dish of menu.current; track dish.id) {
                                        <li>
                                            <button
                                                type="button"
                                                libGameBtn variant="card" class="pick"
                                                [attr.aria-pressed]="drop() === dish.id"
                                                [attr.aria-disabled]="!planning.isHost() || menu.spent || null"
                                                (click)="toggleDrop(dish.id)">
                                                <app-cafe-dish-art [dish]="dish.id" />
                                                <span class="pick-body">
                                                    <span class="pick-name">{{ t(dish.nameKey) }}</span>
                                                    <span class="pick-desc">{{ ingredients(dish.ingredients) }}</span>
                                                </span>
                                                <span class="pick-why">
                                                    @if (drop() === dish.id) {
                                                        <span aria-hidden="true">✖</span>
                                                    }
                                                    {{ t(drop() === dish.id ? 'story.restaurant.planning.menu.swapping' : 'story.restaurant.planning.menu.swapOut') }}
                                                </span>
                                            </button>
                                        </li>
                                    }
                                </ul>
                                @if (drop(); as dropId) {
                                    <div class="row-actions">
                                        <button
                                            type="button"
                                            libGameBtn variant="secondary" class="small"
                                            [attr.aria-disabled]="!!menuWhy(undefined, dropId) || null"
                                            (click)="changeMenu(undefined, dropId)">
                                            {{ t('story.restaurant.planning.menu.dropOnly', { dish: dishName(dropId) }) }}
                                        </button>
                                        @if (menuWhy(undefined, dropId); as why) {
                                            <span class="note pmd-small-print">{{ why }}</span>
                                        }
                                    </div>
                                }
                                <h3 class="section">{{ t('story.restaurant.planning.menu.candidates') }}</h3>
                                <ul class="rows dishes" role="list">
                                    @for (dish of menu.candidates; track dish.id) {
                                        <li>
                                            <button
                                                type="button"
                                                libGameBtn variant="card" class="pick"
                                                [attr.aria-disabled]="!planning.isHost() || !!menuWhy(dish.id, drop()) || null"
                                                (click)="changeMenu(dish.id, drop())">
                                                <app-cafe-dish-art [dish]="dish.id" />
                                                <span class="pick-body">
                                                    <span class="pick-name">{{ t(dish.nameKey) }} <span class="tag">{{ '★'.repeat(dish.tier + 1) }}</span></span>
                                                    <span class="pick-desc">{{ ingredients(dish.ingredients) }}</span>
                                                </span>
                                                <span class="pick-why">
                                                    @if (menuWhy(dish.id, drop()); as why) {
                                                        {{ why }}
                                                    } @else {
                                                        {{ t(drop() ? 'story.restaurant.planning.menu.swapIn' : 'story.restaurant.planning.menu.add') }}
                                                    }
                                                </span>
                                            </button>
                                        </li>
                                    } @empty {
                                        <li class="row empty">{{ t('story.restaurant.planning.menu.noCandidates') }}</li>
                                    }
                                </ul>
                            }
                        }
                        @case ('radio') {
                            <p class="note pmd-small-print">{{ t('story.restaurant.planning.radio.how') }}</p>
                            <p class="note head-chef pmd-small-print">
                                <app-head-chef-mark />
                                <span>{{ t(planning.isHost() ? 'story.restaurant.songs.headChefYou' : 'story.restaurant.songs.onlyHeadChef') }}</span>
                            </p>
                            <p class="note refusal pmd-small-print" role="status" aria-live="polite">{{ radioRefusal() }}</p>
                            <ul class="rows songs" role="list">
                                @for (row of planning.radio(); track row.at) {
                                    <li>
                                        <button
                                            type="button"
                                            libGameBtn variant="card" class="pick"
                                            [attr.aria-pressed]="planning.radioAt() === row.at"
                                            [attr.aria-disabled]="!planning.isHost() || null"
                                            (click)="tune(row.at)">
                                            <span class="pick-mark" aria-hidden="true">{{ planning.radioAt() === row.at ? '♪' : '○' }}</span>
                                            <span class="pick-name">{{ t(row.titleKey) }}</span>
                                        </button>
                                    </li>
                                }
                            </ul>
                        }
                    }
                </div>
            }

            <!-- The strip has no footer: every action in it is inert mid-edit.
                 One root element, so the block still projects into the footer. -->
            @if (!compact()) {
                <div class="actions" pmdDialogFooter>
                    @if (planning.isHost()) {
                        <button
                            type="button"
                            libGameBtn class="primary"
                            [attr.aria-disabled]="!!planning.draft() || null"
                            (click)="openDoors()">
                            {{ t('story.restaurant.planning.open', { day: day() }) }}
                        </button>
                    } @else {
                        <button type="button" libGameBtn [attr.aria-pressed]="planning.ready()" (click)="planning.toggleReady()">
                            <span aria-hidden="true">{{ planning.ready() ? '✔' : '…' }}</span>
                            {{ t(planning.ready() ? 'story.restaurant.planning.ready' : 'story.restaurant.planning.readyUp') }}
                        </button>
                    }
                    <!-- Not mid-edit: Done or Discard are the editor's two ways out,
                         so the room is never left dressed as a draft nobody holds. -->
                    <button type="button" libGameBtn variant="secondary" [attr.aria-disabled]="!!planning.draft() || null" (click)="close()">
                        {{ t('story.restaurant.planning.walk') }}
                    </button>
                    <!-- Ends the run: last, and apart from the two that go on with it. -->
                    @if (planning.isHost()) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="retire apart"
                            [attr.aria-disabled]="!!planning.draft() || null"
                            (click)="retire()">
                            {{ t('story.restaurant.planning.retire') }}
                        </button>
                    }
                </div>
            }
        </app-pmd-dialog-frame>
    `,
    styleUrl: '../cafe-panel.scss',
    styles: [
        `
            app-pmd-dialog-frame {
                width: 460px;
            }

            /* Editing, collapsed: a strip on the room's right edge, so the
               room being rearranged stays in view. A phone keeps the strip
               (phoneLayout="keep"): along the bottom held upright, at the
               right edge on its side, with the room and the cursor's cell in
               the rest (the scene's close camera follows the cursor). */
            :host(.compact) app-pmd-dialog-frame {
                width: 280px;
            }

            .tabs {
                flex: 1 1 400px;
            }

            /* A phone: the footer's three, and the strip's, on one line each. */
            @media (max-width: 500px), (max-height: 500px) {
                :host(.compact) .edit-actions > .lib-game-btn {
                    padding-inline: var(--ui-space-4);
                    font-size: var(--cafe-body);
                }
            }

            @media (max-width: 500px) {
                .actions > .lib-game-btn {
                    padding-inline: var(--ui-space-4);
                    font-size: var(--cafe-body);
                }
            }

            .tab-panel {
                container-type: inline-size;
                display: grid;
                align-content: start;
                gap: var(--ui-space-4);
                min-height: 200px;
                margin-top: var(--ui-space-3);
            }

            .note.head-chef {
                display: flex;
                align-items: center;
                gap: 6px;
            }

            .refusal:empty {
                display: none;
            }

            .how,
            .echo,
            .till,
            .warn {
                margin: 0;
                font-size: var(--cafe-note);
                line-height: 1.35;
            }

            .till,
            .warn {
                color: var(--pmd-gold);
            }

            .echo.bad,
            .verdict.bad,
            .problems {
                color: #ffb4ab;
            }

            .tab-panel > .section {
                margin: 0;
            }

            /* Tomorrow: the day's icon as its card draws it, then its rule. */
            .day {
                display: flex;
                gap: var(--ui-space-5);
            }

            .day-glyph {
                display: grid;
                place-items: center;
                flex: none;
                box-sizing: border-box;
                width: 1.667em;
                height: 1.667em;
                overflow: hidden;
                border: 2px solid var(--pmd-gold);
                border-radius: 6px;
                color: var(--pmd-gold);
                font-size: calc(24px * var(--ui-font-scale, 1));
                line-height: 1.2;
            }

            .day-text {
                display: grid;
                gap: var(--ui-space-2);
                min-width: 0;
            }

            .day-text > * {
                margin: 0;
                font-size: var(--cafe-body);
                line-height: 1.35;
            }

            .day-text > .day-title {
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1.2;
                font-weight: normal;
                color: var(--pmd-gold);
            }

            .owned {
                color: var(--pmd-ok);
            }

            .ledger {
                width: 100%;
                border-collapse: collapse;
                font-size: var(--cafe-note);
                line-height: 1.3;
            }

            .ledger th,
            .ledger td {
                padding: 3px 4px;
                text-align: left;
                font-weight: normal;
                border-bottom: 1px solid var(--pmd-hairline);
            }

            .ledger thead th {
                color: var(--pmd-gold);
            }

            .problems,
            .legend {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                gap: 4px 10px;
                font-size: var(--cafe-note);
                line-height: 1.3;
            }

            .problems {
                flex-direction: column;
            }

            .legend {
                flex-wrap: wrap;
            }

            .glyph {
                color: var(--pmd-gold);
            }

            .row {
                display: flex;
                justify-content: space-between;
                gap: 8px;
                font-size: var(--cafe-body);
                line-height: 1.3;
            }

            .editor,
            .editor > div:not(.row-actions) {
                display: grid;
                gap: var(--ui-space-3);
            }

            .editor {
                margin-top: var(--ui-space-3);
            }

            /* The room's cursor, told apart from the rows by its gold edge at rest. */
            .cursor-pane {
                box-sizing: border-box;
                width: 100%;
                align-items: flex-start;
                gap: 2px;
                padding: var(--ui-space-3) var(--ui-space-4);
                border-color: var(--pmd-gold);
                font-size: var(--cafe-body);
                line-height: 1.3;
                text-align: left;
            }

            .verdict {
                font-size: var(--cafe-note);
            }

            .row-actions {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-3);
            }

            @container (min-width: 400px) {
                .dishes,
                .songs {
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                }
            }
        `,
    ],
})
export class RestaurantPlanningComponent {
    protected readonly t = injectText();
    private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly injector = inject(Injector);
    protected readonly planning = inject(RestaurantPlanningService);
    private readonly records = inject(RestaurantRecordsService);

    private readonly cursorPane = viewChild<ElementRef<HTMLButtonElement>>('cursorPane');
    protected readonly strip = viewChild(PmdTabStripComponent);
    private releaseClaim: (() => void) | null = null;

    protected readonly shopStatus = SHOP_STATUS_KEYS;
    protected readonly tab = signal<PlanningTab>(this.planning.draft() ? 'layout' : 'tomorrow');
    /** The dish chosen to swap out, before its replacement is picked. */
    protected readonly drop = signal<string | undefined>(undefined);
    private readonly menuKey = computed(() => {
        const state = this.planning.state();
        return state ? `${state.run?.id}:${state.run?.day}:${state.menu.join(',')}` : null;
    });

    protected readonly day = computed(() => this.planning.state()?.run?.day ?? 1);
    protected readonly till = computed(() => this.planning.state()?.run?.till ?? 0);
    protected readonly title = computed(() => this.t('story.restaurant.planning.heading', { day: this.day() }));
    protected readonly tabs = computed<readonly PmdTab<PlanningTab>[]>(() =>
        PLANNING_TABS.map(key => ({
            key,
            label: this.t(PLANNING_TAB_KEYS[key]),
            badge: key === 'menu' ? this.planning.state()?.menu.length : undefined,
        })),
    );

    protected readonly status = computed(() => {
        if (this.planning.draft()) return this.t('story.restaurant.planning.status.editing');
        if (!this.planning.isHost()) return this.t('story.restaurant.planning.status.guest');
        return this.t('story.restaurant.planning.status.host', { till: this.till() });
    });

    /** The status line is the till's, so it carries the shops' coin. */
    protected readonly statusNamesTill = computed(() => !this.planning.draft() && this.planning.isHost());

    protected readonly isTouch = computed(() => this.inputDevice.device() === 'touch');

    protected readonly legend = computed(() => {
        this.bindings.bindings();
        this.inputDevice.device();
        const glyph = (action: (typeof INPUT_ACTIONS)[keyof typeof INPUT_ACTIONS]) => this.inputDevice.binding(action);
        return [
            {
                glyph: [INPUT_ACTIONS.HOME_UP, INPUT_ACTIONS.HOME_DOWN, INPUT_ACTIONS.HOME_LEFT, INPUT_ACTIONS.HOME_RIGHT]
                    .map(glyph)
                    .join(''),
                label: this.t('story.restaurant.planning.layout.legendMove'),
            },
            { glyph: glyph(INPUT_ACTIONS.HOME_CONFIRM), label: this.t('story.restaurant.planning.layout.legendPick') },
            { glyph: glyph(INPUT_ACTIONS.HOME_ROTATE), label: this.t('story.restaurant.planning.layout.rotate') },
            { glyph: glyph(INPUT_ACTIONS.HOME_BACK), label: this.t('story.restaurant.planning.layout.putBack') },
        ];
    });

    protected readonly heldText = computed(() => {
        const held = this.planning.draft()?.held;
        return held
            ? this.t('story.restaurant.planning.layout.holding', { piece: this.t(PIECE_NAME_KEYS[held.kind]) })
            : this.t('story.restaurant.planning.layout.emptyHand');
    });

    /** Names the cell under the cursor, with its coordinates — the canvas is not the only place it is said. */
    protected readonly underText = computed(() => {
        const draft = this.planning.draft();
        const ctx = this.planning.editorContext();
        if (!draft || !ctx) return '';
        const w = ctx.blueprint.rows[0].length;
        const kind = draftKinds(draft, ctx.blueprint)[draft.cursor];
        return this.t('story.restaurant.planning.layout.under', {
            x: (draft.cursor % w) + 1,
            y: Math.floor(draft.cursor / w) + 1,
            piece: this.t(PIECE_NAME_KEYS[kind]),
        });
    });

    /**
     * What a press on the cursor cell would do, or why it would be refused:
     * the scene's own pick / drop predicates (the same ones that draw the
     * room's press-here marks), so the strip and the canvas cannot disagree.
     */
    protected readonly cellVerdict = computed((): { ok: boolean; text: string } | null => {
        const draft = this.planning.draft();
        const ctx = this.planning.editorContext();
        if (!draft || !ctx) return null;
        const kinds = draftKinds(draft, ctx.blueprint);
        const cell = draft.cursor;
        if (draft.held) {
            const drop = checkDrop(kinds, ctx.blueprint, draft.held, cell);
            if (!drop.ok) return { ok: false, text: this.refusalText(drop.refusal) };
            return drop.swap
                ? { ok: true, text: this.t(CELL_VERDICT_KEYS.swap, { piece: this.pieceName(kinds[cell]) }) }
                : { ok: true, text: this.t(CELL_VERDICT_KEYS.put, { piece: this.pieceName(draft.held.kind) }) };
        }
        const pick = checkPick(kinds, ctx.blueprint.rows[0].length, cell);
        if (!pick.ok) return { ok: false, text: this.refusalText(pick.refusal) };
        return { ok: true, text: this.t(CELL_VERDICT_KEYS.pick, { piece: this.pieceName(pick.kind) }) };
    });

    protected readonly cursorLabel = computed(() =>
        [this.heldText(), this.underText(), this.cellVerdict()?.text ?? ''].filter(Boolean).join(' '),
    );

    /** The full editor (instructions, palette, legend, footer) in place of the strip. Collapsed whenever an edit starts or ends. */
    protected readonly expanded = linkedSignal({ source: () => !!this.planning.draft(), computation: () => false });
    /** Editing, collapsed: the slim strip. */
    protected readonly compact = computed(() => !!this.planning.draft() && !this.expanded());
    protected readonly moreIds = MORE_IDS;

    protected readonly echoText = computed(() => {
        const echo = this.planning.echo();
        return echo ? this.refusalText(echo) : '';
    });

    /** Every reason the draft cannot open, in words — the canvas outlines the cells. */
    protected readonly problems = computed(() => {
        const verdict = this.planning.verdict();
        if (!verdict || this.planning.draft()?.held) return [];
        const seen = new Set<string>();
        const out: string[] = [];
        for (const error of verdict.errors) {
            const kind = error.kind ? this.pieceName(error.kind) : '';
            const text = this.t(error.key, { kind });
            if (seen.has(text)) continue;
            seen.add(text);
            out.push(text);
        }
        return out;
    });

    protected readonly doneWhy = computed(() => {
        if (this.planning.draft()?.held) return this.t('story.restaurant.planning.layout.doneHeld');
        return this.t('story.restaurant.planning.layout.doneInvalid');
    });

    constructor() {
        const destroyRef = inject(DestroyRef);

        // The doors opened (or the run ended): planning is over for this panel.
        // Closed from a microtask: closing destroys this view, which must not
        // happen while change detection is running its own effects.
        effect(() => {
            if (!this.planning.active()) queueMicrotask(() => this.dialogRef.close());
        });

        // While editing, B and Esc put a piece back instead of closing the
        // panel, and the pad's X rotates — both only for as long as the
        // editor is up, so the rest of the panel is an ordinary dialog.
        effect(() => {
            const editing = !!this.planning.draft();
            this.dialogRef.disableClose = editing;
            if (editing && !this.releaseClaim) {
                this.releaseClaim = this.dialogs.claimInput({
                    element: this.host.nativeElement,
                    cancel: () => this.back(),
                });
                this.gamepad.registerAction(PAD_ROTATE, {
                    gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.HOME_ROTATE)] },
                });
            } else if (!editing && this.releaseClaim) {
                this.releaseEditingInput();
            }
        });

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(destroyRef))
            .subscribe(event => {
                if (event.type === 'down' && event.action === PAD_ROTATE && this.planning.draft()) {
                    this.edit({ kind: 'rotate' });
                }
            });

        // A menu change landed (or planning moved on): forget the half-made swap.
        // Keyed on the menu's contents — the state itself is new every tick.
        effect(() => {
            if (this.menuKey() !== null) this.drop.set(undefined);
        });

        destroyRef.onDestroy(() => {
            // However the panel went (the doors opened, the scene left), a
            // draft nobody can see any more is dropped, not left on the room.
            this.planning.stopEditing();
            this.releaseEditingInput();
        });
    }

    protected ingredient(item: string): string {
        return ingredientNameText(item, key => this.t(key));
    }

    /** A dish's second line: "Oran Berry · Apple". */
    protected ingredients(items: readonly string[]): string {
        return items.map(item => this.ingredient(item)).join(' · ');
    }

    protected stars(n: number): string {
        return '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
    }

    protected clock(seconds: number): string {
        return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    }

    protected pieceKey(kind: PaletteKind): string {
        return PIECE_NAME_KEYS[kind];
    }

    /** An editor echo or refusal in words: its params are piece-name keys too. */
    private refusalText(line: EditorRefusal): string {
        const params: Record<string, string> = {};
        for (const [key, value] of Object.entries(line.params ?? {})) params[key] = this.t(value);
        return this.t(line.key, params);
    }

    private pieceName(kind: string): string {
        const key = (PIECE_NAME_KEYS as Record<string, string>)[kind];
        return key ? this.t(key) : kind;
    }

    protected dishName(id: string): string {
        const row = this.planning.menu()?.current.find(dish => dish.id === id);
        return row ? this.t(row.nameKey) : id;
    }

    protected selectTab(tab: PlanningTab): void {
        this.tab.set(tab);
        openTabAtTop(this.host.nativeElement, this.injector);
    }

    protected glyphOf(icon: string): string {
        return dayGlyph(icon);
    }

    // ─── host actions ───

    protected buy(row: ShopRow): void {
        // One press buys one level: a held Enter or A does not go on paying.
        this.dialogs.ignoreHeldConfirm();
        if (!this.planning.isHost() || row.status !== 'buy') return;
        this.planning.act({ kind: 'buy', u: row.id });
    }

    protected toggleDrop(id: string): void {
        if (!this.planning.isHost() || this.planning.menu()?.spent) return;
        this.drop.update(was => (was === id ? undefined : id));
    }

    /** Why this menu change would be refused, in words — or '' when it would land. */
    protected menuWhy(add?: string, drop?: string): string {
        const state = this.planning.state();
        if (!state) return '';
        const refusal: MenuRefusal | null = menuRefusal(state, add, drop);
        return refusal ? this.t(MENU_REFUSAL_KEYS[refusal], { max: this.planning.menu()?.max ?? 5 }) : '';
    }

    protected changeMenu(add?: string, drop?: string): void {
        if (!this.planning.isHost() || this.menuWhy(add, drop)) return;
        this.planning.act({ kind: 'menu', add, drop });
    }

    /** Said when a chef who is not the head chef presses a song (owner 2026-11-26). */
    protected readonly radioRefusal = signal('');

    protected tune(at: number): void {
        if (this.planning.isHost()) {
            this.radioRefusal.set('');
            this.planning.act({ kind: 'radio', at });
            return;
        }
        this.radioRefusal.set(this.t('story.restaurant.songs.onlyHeadChef'));
    }

    /**
     * Hang a new sign (R18): one `sign` host input, so every chef sees it on
     * the frame it lands — and the host's own save keeps the name, since the
     * café is theirs and the next run they host carries it.
     */
    protected hangSign(name: string): void {
        if (!this.planning.isHost() || !this.planning.act({ kind: 'sign', name })) return;
        void this.records.renameCafe(name);
    }

    protected openDoors(): void {
        if (this.planning.draft()) return;
        this.planning.act({ kind: 'open' });
    }

    protected async retire(): Promise<void> {
        if (this.planning.draft()) return;
        const yes = await this.dialogs.confirm({
            title: this.t('story.restaurant.planning.retireTitle'),
            body: this.t('story.restaurant.planning.retireBody'),
            confirmLabel: this.t('story.restaurant.planning.retireYes'),
            cancelLabel: this.t('story.restaurant.planning.retireNo'),
            defaultTo: 'cancel',
        });
        if (yes) this.planning.act({ kind: 'retire' });
    }

    // ─── the layout editor ───

    protected startEditing(): void {
        if (!this.planning.startEditing()) return;
        this.focusCursor();
    }

    protected edit(action: EditorAction): void {
        this.planning.dispatch(action);
    }

    protected take(kind: PaletteKind): void {
        this.planning.dispatch({ kind: 'take', piece: kind });
        // A piece in hand belongs on the room: the cursor pane is where the next press goes.
        // On a phone the open panel covers that room: fold it to the strip.
        if (this.planning.draft()?.held) {
            if (this.isTouch()) this.expanded.set(false);
            this.focusCursor();
        }
    }

    protected commit(): void {
        if (this.planning.commit()) this.tab.set('layout');
    }

    protected stopEditing(): void {
        this.planning.stopEditing();
    }

    protected toggleExpanded(): void {
        this.expanded.update(open => !open);
    }

    /** B / Esc while editing: put the piece back, or leave the editor. */
    private back(): void {
        if (this.planning.draft()?.held) this.planning.dispatch({ kind: 'cancel' });
        else this.planning.stopEditing();
    }

    protected onCursorKey(event: KeyboardEvent): void {
        const deltas: Record<string, [number, number]> = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0],
        };
        const delta = deltas[event.key];
        if (delta) {
            event.preventDefault();
            event.stopPropagation();
            this.planning.dispatch({ kind: 'move', dx: delta[0], dy: delta[1] });
        }
    }

    /**
     * R rotates and Esc backs out anywhere in the panel while editing — read
     * through the bindings, so a remap of the home editor's keys applies here
     * too (it is the same interaction model, §15.2).
     */
    onKeydown(event: KeyboardEvent): void {
        if (!this.planning.draft() || event.defaultPrevented) return;
        const action = this.bindings.actionFor(event, [INPUT_ACTIONS.HOME_ROTATE, INPUT_ACTIONS.HOME_BACK]);
        if (action === INPUT_ACTIONS.HOME_ROTATE) {
            event.preventDefault();
            this.edit({ kind: 'rotate' });
        } else if (action === INPUT_ACTIONS.HOME_BACK || event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            this.back();
        }
    }

    protected close(): void {
        if (this.planning.draft()) return;
        this.dialogRef.close();
    }

    private focusCursor(): void {
        this.tab.set('layout');
        queueMicrotask(() => setTimeout(() => this.cursorPane()?.nativeElement.focus()));
    }

    private releaseEditingInput(): void {
        this.releaseClaim?.();
        this.releaseClaim = null;
        this.gamepad.unregisterAction(PAD_ROTATE);
    }
}
