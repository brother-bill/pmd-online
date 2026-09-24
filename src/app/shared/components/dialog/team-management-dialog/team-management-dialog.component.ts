import { WardrobeDialogComponent } from '../wardrobe-dialog/wardrobe-dialog.component';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    inject,
    signal,
    viewChild,
} from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { DialogRef } from '@angular/cdk/dialog';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { LibGamepadService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../../core/services/save/save.service';
import { ItemGrantService } from '../../../../core/services/grant/item-grant.service';
import { SyncService } from '../../../../core/services/sync/sync.service';
import { RegistryService } from '../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../core/services/auth/pmd-auth.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import type { PmdCursorRailHost } from '../../cursor-list/pmd-cursor-list.directive';
import {
    PmdGridWindowDirective,
    focusCellInRow,
} from '../../cursor-list/pmd-grid-window.directive';
import { RegisteredSealComponent } from '../../registered-seal/registered-seal.component';
import { PmdRowMenuComponent } from '../../menu/pmd-row-menu/pmd-row-menu.component';
import type { PmdRowMenuItem } from '../../menu/pmd-row-menu/pmd-row-menu.component';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import type { PendingPrize } from '../../../lib/registry/registry-types';
import { PortraitLoaderService } from '../../../lib/dungeon/dungeon-player/portrait-loader.service';
import { rankProgress, xpForLevel } from '../../../lib/dungeon/progression';
import { rankBadgeView } from '../../../config/rank.config';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import type { RankProgress } from '../../../lib/dungeon/progression';
import { getItemDef, describeItem } from '../../../config/item-registry';
import { BALANCE } from '../../../config/balance.config';
import { INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { RosterQueryStore } from '../../../lib/roster/roster-query.store';
import { activeFilterCount, originOf } from '../../../lib/roster/roster-query';
import type { RosterSort } from '../../../lib/roster/roster-query';
import { filterableTypes } from '../../../lib/roster/species-filter';
// Direct file import: the turn-system barrel pulls Phaser into jsdom suites
import { createEntityStats } from '../../../lib/dungeon/turn-system/entity-stats-factory';
import {
    getPMDSpecies,
    getPMDSpriteInfo,
    getPMDMove,
    describeMove,
    calcPMDTypeEffectiveness,
    getPMDAbilityDesc,
    iqLabel,
    iqGroupFor,
    unlockedIqSkills,
    pmdGenerations,
} from '../../../lib/pokemon-data';
import type { TypeName } from '@pkmn/data';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';

interface MemberMoveDetail {
    name: string;
    pp: string;
    info: string;
}

/** Expanded per-member card (doc 08 §5 info panels). */
interface MemberDetails {
    types: string;
    ability: string;
    iq: string;
    iqSkills: string;
    xp: string;
    weak: string;
    resist: string;
    held: string;
    moves: MemberMoveDetail[];
    footer: string;
}

/** Which desk the player is at. */
type TeamTab = 'team' | 'register';

/**
 * Which of the body's three faces is showing. The two sub-panels are what
 * lets the list be a list: Info and Give used to expand INSIDE the row, and
 * a row whose height depends on its own state cannot be windowed.
 */
type BoardPanel = 'list' | 'details' | 'give';

/**
 * Columns every roster row has, in order — the grid's coordinate system:
 * the Set-free checkbox, then the row itself.
 *
 * It used to be seven, five of them action buttons, and the uniformity was
 * load-bearing in a way that took a `colSpan="2"` placeholder to keep:
 * `@angular/aria`'s grid walks a column by INDEX, so a row short of one
 * silently skips to the next row that has it, and the leader has no party
 * action (it cannot promote or rest itself). With the actions in a menu
 * there is nothing left to be short of — every row has exactly these two,
 * leader included.
 */
const COLUMN_COUNT = 2;

/** The five actions a roster row offers, in the order the menu lists them. */
type RowAction = 'info' | 'lead' | 'party' | 'item' | 'feed';

/** Pad actions, overlay-prefixed so they can't collide with gameplay. */
const PAD = {
    PAGE_PREV: 'pmdRosterPagePrev',
    PAGE_NEXT: 'pmdRosterPageNext',
} as const;

/**
 * Team management (doc 08 §5) and the Guild Register (doc 28 §6).
 *
 * Two tabs over ONE paged roster query:
 * - Team — leader + party + everyone resting, the shelf you edit.
 * - Register — the same roster sorted registered-first, with each Pokémon's
 *   origin and the date the guild sealed it.
 *
 * Both share the cap meter, the filters, the page controls, and Set free,
 * because they are the same thousand Pokémon seen from two angles. The
 * roster is paged (`RosterQueryStore`, page size `BALANCE.rosterPageSize`)
 * rather than virtual-scrolled: a page is a PLACE you can be told to go to,
 * announce, and come back to (doc 28 §7).
 *
 * ## Layout: the list is what this dialog is for
 *
 * Everything that is not a roster row is on a budget here, because for a
 * while nothing was and the result was a dialog with no list in it: five
 * stacked header lines ending in eight wrapped filter controls, a four-line
 * footer, and a body measuring 28 device px on a 1920x1080 desktop and 0 on
 * a landscape phone. Three rules hold the shape, and breaking any one of
 * them puts it straight back:
 *
 * 1. **Two header rows, wrapping.** Title + tabs, then rank + cap + the
 *    filter disclosure + the tab hint. Children carry `margin: 0` and the
 *    gap does the spacing — a per-element bottom margin is how the old
 *    header reached five lines without anyone choosing that.
 * 2. **The filters live in the BODY**, behind one disclosure. Open, they
 *    are taller than the frame's 30dvh chrome cap, and clipped chrome is
 *    unreachable chrome; in the body they are just more of the one region
 *    that scrolls. The closed control counts them ("Filters (2)") so a
 *    folded panel cannot quietly hide half the roster.
 * 3. **One footer row**, Close included, and the notice line collapses
 *    when there is no notice.
 *
 * The frame's own 92dvh is the only height cap (#63) — this dialog states
 * a width and nothing else.
 *
 * ## The list is a GRID, and that is the whole of three playtest reports
 *
 * PLAYTEST 2026-09-14, three complaints that are one bug — "the list is not
 * a list to the keyboard or the pad":
 *
 * 1. *"the pagination doesn't work because it says Page 1/1 no matter how
 *    long the list is because the scrollbar is there allowing us to
 *    scroll."* Honest about the DATA page and silent about the SCREEN:
 *    `RosterQueryStore` paged at `BALANCE.rosterPageSize` (50), so every
 *    roster under fifty was one page — rendered whole into the frame's
 *    native scroller. The page size now comes from `(rowFit)`, what the
 *    frame can actually SHOW, so one page is one window and the counter
 *    describes what is on screen.
 * 2. *"the arrow keys stop moving along the grid list when it hits a
 *    checkbox."* A global `DialogService` bug (it declined arrows by tag
 *    name), fixed separately and fenced in `dialog.service.spec.ts`.
 * 3. *"we have to tab through every list item to get past the list."* Every
 *    row carried a checkbox and five buttons, all natively tabbable: ~300
 *    tab stops between the list and the footer at fifty rows. The rows are
 *    now an `@angular/aria` grid with `focusMode="roving"` — ONE tab stop
 *    for the whole list, arrows across it in two dimensions.
 *
 * Which pattern a dialog picks is written down in doc 29 §7a: one control
 * per row → `appPmdCursorList`; several → the Aria grid. There is no third
 * roving model, and `PmdGridWindowDirective` is the seam that keeps it that
 * way — it hands an arrow the grid clamped back to `DialogService.walkFocus`
 * (or turns the data page), exactly as the cursor list hands back Left/Right.
 *
 * The precondition that used to block this was uniform row height: Info
 * expanded a details panel and Give an item picker INSIDE the row, and a
 * measured window over rows that change height clips rows with nothing to
 * scroll to. Both now open as sub-panels over the list (`BoardPanel`), which
 * is the pattern the shop and storage already use for describe panes — so
 * every row is one fixed height and one measured stride speaks for all of
 * them.
 */
@Component({
    selector: 'app-team-management-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        RegisteredSealComponent,
        RankBadgeComponent,
        PmdCursorRailComponent,
        PmdGridWindowDirective,
        PmdRowMenuComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        AutoScrollOverflowDirective,
    ],
    template: `
        <!-- List mode windows its rows and nothing scrolls (doc 29); the two
             sub-panels are prose and the body owns their scroll, the same
             two-mode shape dungeon-select uses for its confirm panel. -->
        <app-pmd-dialog-frame
            [label]="t('story.register.title')"
            [class.panelled]="panel() !== 'list'"
            [scroll]="panel() === 'list' ? 'none' : 'body'">
            <!-- TWO lines of chrome, and that is the whole budget. The head
                 is capped at 30dvh (pmd-dialog-frame) and what is left over
                 is the list, so every line that lives up here costs rows on
                 a landscape phone — where the old five-line header left the
                 body measuring exactly zero. -->
            <div class="board-head" pmdDialogHeader>
                <div class="head-row">
                    <h2 class="title">{{ t('story.register.title') }}</h2>
                    <app-pmd-tab-strip
                        #strip="pmdTabStrip"
                        class="tabs"
                        [tabs]="tabs"
                        [selected]="tab()"
                        (selectedChange)="selectTab($event)"
                        [ariaLabel]="t('story.register.tabs_label')" />
                </div>
                <div class="head-row">
                    @if (rank(); as r) {
                    <p class="rank-card" role="status">
                        <!-- Decorative: the tier is in the text beside it -->
                        <app-rank-badge [rank]="rankBadge(r.tier.tier)" [decorative]="true" />
                        {{ r.tier.name }} Rank
                        @if (r.nextTier) {
                        <span class="rank-progress">
                            · {{ r.rpIntoTier }} RP — {{ r.rpForNextTier }} RP for
                            {{ r.nextTier.name }}
                        </span>
                        }
                    </p>
                    }
                    <!-- Cap meter (doc 28 §4): the number, always, on both tabs -->
                    <p class="cap-meter" [class.full]="capFull()">
                        <span aria-hidden="true">{{ capMeter() }}</span>
                        <span class="sr-only">{{ capMeterAria() }}</span>
                        @if (capFull()) {
                        <span class="cap-hint">{{ t('story.register.cap.full_hint') }}</span>
                        }
                    </p>
                    <!-- The eight filters fold behind this one control. The
                         count is not decoration: a collapsed panel is the
                         only way a player can be looking at a filtered list
                         without seeing why. Gone while a sub-panel is open,
                         because the panel it discloses is not rendered then
                         and a disclosure that reveals nothing is a trap. -->
                    @if (panel() === 'list') {
                    <button
                        type="button"
                        class="pmd-button action filter-toggle"
                        [class.on]="filterCount() > 0"
                        [attr.aria-expanded]="filtersOpen()"
                        aria-controls="roster-filters"
                        (click)="toggleFilters()">
                        {{ filterToggleLabel() }}
                    </button>
                    }
                    <p class="hint">{{ tabHint() }}</p>
                    @if (tab() === 'register' && !signedIn()) {
                    <p class="guest-note" role="note">{{ t('story.register.guest') }}</p>
                    }
                </div>
            </div>

            <!-- The tab's panel, wrapping the sub-panels too: drilling into
                 a Pokémon's details is still the Team tab's content, and a
                 panel that came and went with panel() would leave the
                 strip's aria-controls pointing at nothing half the time. A
                 flex column that takes the body's leftover height, because
                 that height is what the roster grid measures its window
                 against (appPmdGridWindow host-binds flex: 1 1 0). -->
            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
            @switch (panel()) { @case ('details') {
            <!-- Info, as a SUB-PANEL over the list rather than an expander
                 inside the row. The row keeps its fixed height (which is
                 what lets the window be measured at all) and the details get
                 the whole body instead of a strip of it. -->
            <div class="panel">
                <h3 class="panel-title">{{ panelTitle() }}</h3>
                @if (panelDetails(); as d) {
                <p class="detail-line"><span class="detail-label">Type</span>{{ d.types }}</p>
                <p class="detail-line"><span class="detail-label">Ability</span>{{ d.ability }}</p>
                <p class="detail-line"><span class="detail-label">IQ</span>{{ d.iq }}</p>
                <p class="detail-line"><span class="detail-label">IQ Skills</span>{{ d.iqSkills }}</p>
                <p class="detail-line"><span class="detail-label">Exp</span>{{ d.xp }}</p>
                <p class="detail-line"><span class="detail-label">Weak to</span>{{ d.weak }}</p>
                <p class="detail-line"><span class="detail-label">Resists</span>{{ d.resist }}</p>
                @if (d.held) {
                <p class="detail-line"><span class="detail-label">Held</span>{{ d.held }}</p>
                }
                <button type="button" class="pmd-button action" (click)="openWardrobe()">
                    {{ t('story.wardrobe.title') }}
                </button>
                <ul class="detail-moves">
                    @for (mv of d.moves; track mv.name) {
                    <li>
                        <strong>{{ mv.name }}</strong>
                        <span class="pp">{{ mv.pp }}</span>
                        <br />
                        {{ mv.info }}
                    </li>
                    } @empty {
                    <li>No moves learned.</li>
                    }
                </ul>
                <p class="detail-line detail-footer">{{ d.footer }}</p>
                }
                <button type="button" class="pmd-button action back" (click)="closePanel()">
                    {{ t('story.register.panel.back') }}
                </button>
            </div>
            } @case ('give') {
            <!-- Give, likewise: the item picker used to be a wrapping row of
                 buttons grafted onto the bottom of ONE roster row. -->
            <div class="panel">
                <h3 class="panel-title">{{ panelTitle() }}</h3>
                <div class="give-picker">
                    @for (entry of bagHeldItems(); track entry.itemId) {
                    <button
                        type="button"
                        class="pmd-button action"
                        [attr.aria-label]="giveAria(entry.name)"
                        (click)="give(entry.itemId)">
                        {{ entry.name }} ×{{ entry.qty }}
                    </button>
                    } @empty {
                    <span class="empty-hint">{{ t('story.register.give.empty') }}</span>
                    }
                </div>
                <button type="button" class="pmd-button action back" (click)="closePanel()">
                    {{ t('story.register.panel.back') }}
                </button>
            </div>
            } @default {
            <!-- Filters: every one of them narrows the SAME query.
                 In the BODY, not the header: open, this panel is taller than
                 the head's cap, and a clipped <select> is a control nobody
                 can reach. Down here it is just more body, and the body is
                 the one thing in the dialog that scrolls. A hidden
                 attribute rather
                 than @if so that closing it cannot drop focus into hyperspace
                 mid-tab and so the controls keep their bindings. -->
            <div
                class="filters"
                id="roster-filters"
                role="group"
                [hidden]="!filtersOpen()"
                [attr.aria-label]="t('story.register.filter.panel_label')">
                <label class="filter">
                    <span class="filter-label">{{ t('story.register.filter.species') }}</span>
                    <input
                        type="search"
                        class="filter-input"
                        [value]="store.filters().species"
                        (input)="onSpeciesFilter($event)" />
                </label>
                <label class="filter">
                    <span class="filter-label">{{ t('story.register.filter.type') }}</span>
                    <select class="filter-input" (change)="onTypeFilter($event)">
                        <option value="" [selected]="store.filters().type === ''">
                            {{ t('story.register.filter.any') }}
                        </option>
                        @for (type of types; track type) {
                        <option [value]="type" [selected]="store.filters().type === type">
                            {{ type }}
                        </option>
                        }
                    </select>
                </label>
                <label class="filter">
                    <span class="filter-label">{{ t('story.register.filter.seal') }}</span>
                    <select class="filter-input" (change)="onRegisteredFilter($event)">
                        @for (option of sealOptions; track option) {
                        <option
                            [value]="option"
                            [selected]="store.filters().registered === option">
                            {{ sealOptionLabel(option) }}
                        </option>
                        }
                    </select>
                </label>
                <label class="filter">
                    <span class="filter-label">{{ t('story.register.filter.origin') }}</span>
                    <select class="filter-input" (change)="onOriginFilter($event)">
                        <option value="any" [selected]="store.filters().origin === 'any'">
                            {{ t('story.register.filter.any') }}
                        </option>
                        @for (origin of origins; track origin) {
                        <option
                            [value]="origin"
                            [selected]="store.filters().origin === origin">
                            {{ originLabel(origin) }}
                        </option>
                        }
                    </select>
                </label>
                <label class="filter narrow">
                    <span class="filter-label">{{ t('story.register.filter.level_min') }}</span>
                    <input
                        type="number"
                        class="filter-input"
                        min="1"
                        max="100"
                        [value]="store.filters().levelMin ?? ''"
                        (change)="onLevelFilter('levelMin', $event)" />
                </label>
                <label class="filter narrow">
                    <span class="filter-label">{{ t('story.register.filter.level_max') }}</span>
                    <input
                        type="number"
                        class="filter-input"
                        min="1"
                        max="100"
                        [value]="store.filters().levelMax ?? ''"
                        (change)="onLevelFilter('levelMax', $event)" />
                </label>
                <label class="filter check">
                    <input
                        type="checkbox"
                        [checked]="store.filters().shiny === true"
                        (change)="onShinyFilter($event)" />
                    <span class="filter-label">{{ t('story.register.filter.shiny') }}</span>
                </label>
                <label class="filter">
                    <span class="filter-label">{{ t('story.register.filter.sort') }}</span>
                    <select class="filter-input" (change)="onSort($event)">
                        @for (option of sortOptions; track option) {
                        <option [value]="option" [selected]="store.sort() === option">
                            {{ sortLabel(option) }}
                        </option>
                        }
                    </select>
                </label>
                <button type="button" class="pmd-button action" (click)="clearFilters()">
                    {{ t('story.register.filter.clear') }}
                </button>
            </div>

            <!-- A raid legendary that had nowhere to go still belongs to
                 the player; it waits here until there is room. -->
            @for (prize of prizes(); track prize.id) {
            <div class="prize" role="note">
                <span class="prize-text">
                    {{ t('story.register.prize.held', { species: prize.species }) }}
                </span>
                <button
                    type="button"
                    class="pmd-button action"
                    [attr.aria-label]="
                        t('story.register.prize.claim_aria', { species: prize.species })
                    "
                    (click)="claimPrize(prize)">
                    {{ t('story.register.prize.claim') }}
                </button>
            </div>
            }

            <!-- ONE tab stop, two-dimensional arrows, a window the frame can
                 actually show. rowWrap=nowrap clamps rather than wrapping
                 (doc 29 §3.2) and appPmdGridWindow reports the clamp, so an
                 Up on the first row or a Down on the last turns the DATA page
                 if there is one and otherwise hands the direction back to the
                 dialog's walk — the pad's only way out of a grid.

                 "aria-rowcount" is the WHOLE roster and each row's
                 "[rowIndex]" its absolute position, so a screen reader says
                 "row 51 of 312" on page 11 rather than "row 1 of 6". -->
            <ul
                class="roster-list"
                ngGrid
                [appPmdGridWindow]="rows()"
                focusMode="roving"
                rowWrap="nowrap"
                colWrap="loop"
                [attr.aria-label]="t('story.register.list_label')"
                [attr.aria-describedby]="listDescribedBy() || null"
                [attr.aria-rowcount]="store.total()"
                [attr.aria-colcount]="columnCount"
                (declined)="onArrowDeclined($event)"
                (rowFit)="onRowFit($event)">
                @for (member of rows(); track member.id; let i = $index) {
                <li
                    class="member"
                    ngGridRow
                    [rowIndex]="absoluteRow(i)"
                    [class.leader]="member.partySlot === 0"
                    [attr.data-member-id]="member.id">
                    <!-- 1 · select. The story anchors get a stated lock
                         instead of a permanently-disabled checkbox: a
                         natively disabled control cannot take focus, which
                         would put a hole in the grid's column 0 — and the
                         reason it is locked is worth announcing anyway. -->
                    <span class="cell select-cell" ngGridCell>
                        @if (isAnchor(member.id)) {
                        <span class="anchor-lock" aria-hidden="true">🔒</span>
                        <span class="sr-only">{{ selectAria(member) }}</span>
                        } @else {
                        <input
                            type="checkbox"
                            class="select-box"
                            ngGridCellWidget
                            [checked]="isSelected(member.id)"
                            [attr.aria-label]="selectAria(member)"
                            (change)="toggleSelected(member.id)" />
                        }
                    </span>
                    <!-- 2 · the row itself, and the ONE way into its
                         actions. Everything the five buttons used to offer
                         lives in the menu this opens (see rowMenuItems);
                         the row carries only what a row is for — who this
                         is, and what it is doing right now.

                         "aria-label" names the whole row, so a screen
                         reader gets the summary AND the affordance in one
                         stop ("Bulbasaur, level 10, leader, registered.
                         Open actions menu." + "menu popup, collapsed").
                         The lines inside are the SAME facts for a sighted
                         player; an aria-label on a button replaces its
                         contents for naming, so they are not announced
                         twice. -->
                    <span class="cell who" ngGridCell>
                        <button
                            type="button"
                            class="row-open"
                            ngGridCellWidget
                            aria-haspopup="menu"
                            [attr.aria-expanded]="menuMemberId() === member.id"
                            [attr.aria-label]="rowAria(member)"
                            (click)="openRowMenu(member, $event)">
                            <span class="portrait-cell" aria-hidden="true">
                                @if (portraitUrls().get(member.species); as url) {
                                <img class="portrait" [src]="url" alt="" />
                                } @else {
                                <span class="portrait placeholder">?</span>
                                }
                            </span>
                            <span class="lines">
                                <span class="name" appAutoScrollLine>
                                    <span class="slot">{{ slotLabel(member.partySlot) }}</span>
                                    @if (member.shiny) {✨ } {{ member.species }}
                                    <small>Lv {{ member.level }}</small>
                                    @if (member.heldItem; as held) {
                                    <!-- A stuck held item (doc 30 §1.4) carries
                                         the 🔒 AND the word, never colour alone
                                         (WCAG 1.4.1) — the same marker the
                                         dungeon bag uses. The row's own
                                         aria-label says it too, via rowAria. -->
                                    <small class="held" [class.stuck]="isHeldStuck(member)"
                                        >holds {{ itemName(held) }}@if (isHeldStuck(member)) {
                                        <span class="sticky-mark"
                                            >🔒 {{ t('story.bag.sticky.marker') }}</span
                                        >
                                        }</small
                                    >
                                    }
                                    <app-registered-seal
                                        class="seal"
                                        [registered]="member.registered === true" />
                                </span>
                                <span class="stats" appAutoScrollLine>{{
                                    tab() === 'register'
                                        ? registerLine(member)
                                        : statLine(member)
                                }}</span>
                            </span>
                        </button>
                    </span>
                </li>
                } @empty {
                <li class="member empty" ngGridRow>
                    <span class="cell" ngGridCell>{{ t('story.register.empty') }}</span>
                </li>
                }
            </ul>
            }}
            </div>

            <!-- The row's five actions, anchored to the row that opened
                 them. Declared ONCE, outside the @switch, and not per row:
                 it is one menu that is told which Pokémon it is about, so a
                 fifty-row page carries one panel rather than fifty hidden
                 ones — and it survives a sub-panel opening under it, which
                 is what lets "Info" close the menu and switch the body in
                 the same gesture. -->
            <app-pmd-row-menu
                [items]="rowMenuItems()"
                [heading]="rowMenuHeading()"
                (chosen)="onRowAction($event)"
                (closed)="menuMemberId.set(null)" />

            <!-- One footer block, projected as a whole: content inside an
                 @if cannot reach a projection slot, so the notice toggles
                 with a class instead of a structural branch.

                 The page controls are "app-pmd-cursor-rail" — ▲ / Page 1 / 7
                 / ▼, the affordance doc 29 §2 specifies — and they live HERE
                 rather than under the list on purpose: the grid is one tab
                 stop, so the very next Tab out of a row has to reach the
                 footer, and the rail is the first thing in it. The rail's own
                 live region announces the page, which is why this dialog no
                 longer announces page turns itself (two live regions saying
                 the same thing is one announcement too many). -->
            <div class="footer" pmdDialogFooter>
                @if (panel() === 'list') {
                <app-pmd-cursor-rail [list]="rail" />
                }
                <div class="pager">
                    <span class="selected-count">{{ selectedLabel() }}</span>
                    <button
                        type="button"
                        class="pmd-button action free"
                        [disabled]="selected().size === 0"
                        (click)="setFree()">
                        {{ t('story.register.free.button') }}
                    </button>
                    <button
                        type="button"
                        class="pmd-button action close"
                        (click)="dialogRef.close()">
                        Close
                    </button>
                </div>

                <p class="live" role="status" aria-live="polite">{{ announcement() }}</p>
                <p class="notice" role="status" [class.empty]="!registryNotice() && !notice()">
                    {{ registryNotice() || notice() }}
                </p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* Width only. No max-height: the frame's own 92dvh is the single
               cap (#63), and the 80dvh this used to state was 12dvh of list
               given away for nothing — on a landscape phone it was the
               difference between a body of 43 authored px and one of 0.

               No --pmd-dialog-chrome-max either. This dialog was the one
               consumer of that escape hatch, on the argument that a header
               of interactive controls must never be clipped; the argument
               was sound and the conclusion was wrong. Uncapping the chrome
               did not make the controls reachable, it made the LIST
               unreachable — measured 28 device px of body at 1920x1080 and
               exactly 0 on a landscape phone, which is a control panel over
               a list with no rows in it. The filters now fold into the body
               behind one disclosure, so the header fits under the 30dvh cap
               with room to spare and nothing needs the hatch. */
            /* A DEFINITE height in list mode, not a max-height, and it is
               load-bearing rather than cosmetic — the same call
               dungeon-select had to make. "(rowFit)" measures the box the
               frame body hands the list, so that box must come from the
               PANEL and not from the rows in it. A content-sized panel is a
               circular definition (the rows say how tall the body is, the
               body says how many rows there are) and it settles on whatever
               the first paint happened to measure; in practice that is one
               row. The cost is a full-height panel for a two-Pokémon roster,
               which is the cheaper of the two errors.

               The sub-panels are a handful of lines, so they go back to
               being sized by their content. */
            app-pmd-dialog-frame {
                width: 560px;
                height: calc(92dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }

            app-pmd-dialog-frame.panelled {
                height: auto;
            }

            /* "Team & Guild Register" — the ampersand is one of the glyphs
               PKMN-Mystery-Dungeon.ttf does not carry (it has 80 codepoints),
               so a fallback face with much taller metrics renders it and it
               is the ampersand that sizes this line box. Override the global
               h2.title box (styles.scss, 0.625 = the game font's own) with
               one the fallback fits: 1.2 lands within ~2 device px of what
               line-height:normal was already producing here, and unlike
               normal it stays proportional through the pane zoom.
               Specificity (0,2,2) beats the global rule outright rather than
               betting on stylesheet order. ui-scale.config.spec.ts fails if a
               title picks up a non-font glyph without doing this. */
            app-pmd-dialog-frame h2.title {
                line-height: 1.2;
            }

            /* The whole header, as two wrapping rows. Every child states
               margin: 0 and the gap does the spacing, because a stack of
               per-element bottom margins is exactly how this header grew to
               five lines without anyone deciding it should. */
            .board-head {
                display: flex;
                flex-direction: column;
                gap: 3px;
            }

            .head-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 3px 10px;
                /* min-width: 0 so a long hint shrinks instead of widening
                   the row past the frame. */
                min-width: 0;
            }

            .title {
                margin: 0;
                font-size: calc(18px * var(--ui-font-scale, 1));
            }

            .tabs {
                display: block;
            }

            /* Passes the body's leftover height straight through to the
               roster grid, which was a direct flex child of the body before
               this wrapper existed and measures its window against it. */
            .tab-panel {
                display: flex;
                flex-direction: column;
                flex: 1 1 auto;
                min-height: 0;
            }

            .rank-card {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            .rank-progress {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .cap-meter {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .cap-meter.full {
                color: #ffab91;
            }

            .cap-hint {
                margin-left: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .guest-note {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #ffcc80;
            }

            /* Wraps rather than truncates. An ellipsis here would be text a
               sighted player at 200% magnification simply cannot read
               (1.4.4), and the row it sits in is the cheap one to grow —
               the header only ever wraps on a portrait phone, which is the
               viewport with rows to spare. */
            .hint {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                opacity: 0.7;
            }

            /* Lit while any filter is narrowing the list, so a collapsed
               panel can't quietly hide half the roster. */
            .filter-toggle.on {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .filters {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-end;
                gap: 4px 8px;
                margin-bottom: 8px;
                padding-bottom: 6px;
                border-bottom: 1px solid rgba(255, 255, 255, 0.15);
            }

            /* The display: flex above outranks the UA's [hidden] rule, so the attribute needs saying again or a "closed"
               panel stays open. */
            .filters[hidden] {
                display: none;
            }

            .filter {
                display: flex;
                flex-direction: column;
                gap: 2px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .filter.check {
                flex-direction: row;
                align-items: center;
                gap: 4px;
            }

            .filter.narrow .filter-input {
                width: 4em;
            }

            .filter-label {
                opacity: 0.7;
                text-transform: uppercase;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .filter-input {
                font-family: inherit;
                font-size: calc(11px * var(--ui-font-scale, 1));
                background: rgba(0, 0, 0, 0.35);
                color: white;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 3px;
                padding: 6px;
            }

            .roster-list {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .prize {
                display: flex;
                align-items: center;
                gap: 8px;
                background: rgba(255, 215, 0, 0.08);
                border: 1px solid rgba(255, 215, 0, 0.4);
                border-radius: 4px;
                padding: 5px 8px;
                margin-bottom: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .prize-text {
                flex: 1;
            }

            /* EVERY ROW THE SAME HEIGHT. That is the precondition the whole
               window rests on: "(rowFit)" measures one row's stride and lets
               it speak for all of them, so a row that grows with its own
               state would clip rows with nothing to scroll to. Info and Give
               therefore open as sub-panels (see the class docblock), and the
               two text lines state their own line-height rather than
               inheriting "normal".

               Not UI_FONT_LINE_HEIGHT (0.625): these lines carry "✨ · ×",
               glyphs Pokemon-MD does not have, so the taller fallback face
               lays them out and the game font's own box would collapse them.

               MIN-height, not height, per §6.1 — and that section is about
               exactly this row. A fixed height plus "overflow: hidden" buys
               uniformity with a clip, and the gate's clip came due the same
               day: a glyph outside the game font took a line over its budget
               and the bottom one was eaten. Uniformity here is arithmetic
               instead, and the arithmetic has to include the ring clearance,
               because the row's one control carries
               "--pmd-ring-clearance" from styles.scss:

                   lines    1.3 × (13 + 10)  = 29.9
                   portrait 32 + its border  = 34     ← the taller of the two
                   .row-open's clearance     + 12
                   .member border            +  2
                                             = 48

               The row was 58px, on the same arithmetic plus a third text
               line (the move list) and a 36px portrait. Both left with the
               five action buttons (owner, 2026-09-21): the moves are one of
               the things the menu's "Info" opens, and a row whose actions
               are a menu does not need to be tall enough to hold them.
               Measured on the built app against the same list box, 58px
               rows vs 48px:

                   1920x1080   2 rows → 3
                   1440x900    3 rows → 4
                   390x844     6 rows → 8   (portrait phone, at the floor)

               The row states NO vertical padding, and that is the one place
               a row of list was bought back rather than lost. The clearance
               is charged ONCE, on the button that actually takes focus —
               ".cell.who" zeroes its own so the 6px is not paid twice for a
               ring only one of the two elements ever draws.

               If a new line ever breaks that sum the rows GROW; they do not
               silently lose content. */
            .member {
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                gap: 0 6px;
                align-items: center;
                box-sizing: border-box;
                min-height: calc(48px * var(--ui-font-scale, 1));
                background: rgba(255, 255, 255, 0.07);
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: 4px;
                padding: 0 8px;
                margin-bottom: 4px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .member.empty {
                display: block;
                opacity: 0.7;
            }

            .member.leader {
                border-color: var(--pmd-gold-bright);
            }

            /* Cells are focus targets in their own right (roving tabindex),
               so they need a box the global inset focus ring can draw in —
               2px of outline at -3px offset has nothing to paint on a
               zero-height inline box. */
            .cell {
                display: flex;
                align-items: center;
                min-height: calc(24px * var(--ui-font-scale, 1));
                min-width: 0;
            }

            /* The cell yields its ring clearance to the button inside it:
               the cell holds a widget, so the grid's roving tabindex puts
               focus on the BUTTON and the cell never draws a ring of its
               own. Paying styles.scss's default 6px here too would cost the
               row 12px for nothing (see the row-height arithmetic above). */
            .cell.who {
                display: block;
                padding: 0;
            }

            /* The row, as one control. Transparent and borderless — the
               ".member" li already draws the row's box, and a second border
               inside it reads as a button pasted onto a row rather than a
               row you can press. */
            .row-open {
                display: grid;
                grid-template-columns: auto minmax(0, 1fr);
                gap: 0 8px;
                align-items: center;
                width: 100%;
                box-sizing: border-box;
                padding: var(--pmd-ring-clearance);
                background: transparent;
                border: 0;
                border-radius: 3px;
                color: inherit;
                font: inherit;
                text-align: left;
                cursor: pointer;
            }

            .row-open:hover {
                background: rgba(255, 255, 255, 0.1);
            }

            .lines {
                display: flex;
                flex-direction: column;
                min-width: 0;
            }

            /* One line each rather than wrapped — a wrapped line is a taller
               row, and one taller row desynchronises the measured window from
               the rows it measured (§6.1). Each states its own box: the
               unitless 1.3 inherits as a FACTOR, so every line is 1.3 × its
               own font size and the sum above is font-metric-free. Restated
               here rather than left to inheritance because that sum is what
               the window rests on, and a reader checking it should not have
               to find the factor two rules away.
               NOT ellipsised: a member's line can run long (a shiny with a
               held item and a long species name), and appAutoScrollLine
               pans it instead of cutting it off — it owns the overflow of
               both spans. */
            .name,
            .stats {
                display: block;
                line-height: 1.3;
                white-space: nowrap;
            }

            .anchor-lock {
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .select-box {
                width: calc(14px * var(--ui-font-scale, 1));
                height: calc(14px * var(--ui-font-scale, 1));
            }

            .slot {
                margin-right: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #80d8ff;
            }

            .portrait {
                display: flex;
                align-items: center;
                justify-content: center;
                width: calc(32px * var(--ui-font-scale, 1));
                height: calc(32px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: 4px;
                image-rendering: pixelated;
                background: rgba(0, 0, 0, 0.25);
            }

            .portrait.placeholder {
                opacity: 0.4;
            }

            .name .seal {
                margin-left: 6px;
                vertical-align: middle;
            }

            .stats {
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: #9fe8a8;
            }

            .held {
                color: var(--pmd-gold-bright);
                margin-left: 6px;
            }

            /* Stuck (Sticky Trap): dimmed like every other item the player
               cannot spend, with the lock glyph and the word carrying the
               meaning so colour is never the only cue. */
            .held.stuck {
                opacity: 0.75;
            }

            .sticky-mark {
                margin-left: 4px;
                letter-spacing: 0.04em;
            }

            /* The two sub-panels. They replace the list rather than growing
               out of a row, which is what keeps the rows uniform. */
            .panel {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }

            .panel-title {
                margin: 0 0 6px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold-bright);
            }

            .back {
                margin-top: 8px;
            }

            .detail-line {
                margin: 0 0 3px;
            }

            .detail-label {
                display: inline-block;
                min-width: 5.5em;
                margin-right: 4px;
                color: #80d8ff;
                text-transform: uppercase;
                font-size: calc(9px * var(--ui-font-scale, 1));
            }

            .detail-moves {
                list-style: none;
                margin: 4px 0;
                padding: 0;
            }

            .detail-moves li {
                margin-bottom: 4px;
                opacity: 0.85;
            }

            .pp {
                color: #9fe8a8;
                margin-left: 6px;
            }

            .detail-footer {
                margin-top: 4px;
                opacity: 0.6;
            }

            .give-picker {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
                padding-top: 6px;
                align-items: center;
            }

            .empty-hint {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.6;
            }

            /* 24px minimum box (2.5.8 Target Size), which the row now has
               room for: the details panel left the row, so the row's height
               is spent on the row.

               The 6px padding is #70's target-size pass, kept as it landed.
               The explicit line-height is this dialog's own requirement and
               is NOT redundant with it: a dialog is screen space, where
               line-height: normal is re-resolved and re-rounded to whole
               device pixels at every used font size (see CLAUDE.md), so a
               button in a measured row has to state its box or the row
               stops being uniform — and a uniform row is what the window
               rests on (doc 29 §6.1). min-height states the 24px floor in
               its own right, so a later padding change cannot drop under
               it unnoticed. */
            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.3;
                padding: 6px 10px;
                min-height: calc(24px * var(--ui-font-scale, 1));
            }

            .footer {
                display: flex;
                flex-direction: column;
                flex: 0 0 auto;
                margin-top: 4px;
                padding-top: 4px;
                border-top: 1px solid rgba(255, 255, 255, 0.25);
            }

            /* Wraps, so on a portrait phone the controls stack instead of
               overflowing the frame — the foot is capped like the head and
               overflow: clip there would take Close off the dialog. */
            .pager {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
            }

            .selected-count {
                margin-left: auto;
                opacity: 0.8;
            }

            .free {
                color: #ffab91;
            }

            .close {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 10px;
            }

            .notice {
                margin: 4px 0 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: #ffab91;
            }

            /* Collapsed while empty, not reserved. The old rule set
               visibility: hidden on an element that had no text and so no
               line box either — it reserved nothing and cost a margin-top
               on every render. The line now arrives with its notice, which
               is always the player's own action answering back. */
            .notice.empty {
                display: none;
            }

            /* Announcements are for the live region; the page label already
               carries the same fact visually. */
            .live,
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                padding: 0;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
                border: 0;
            }
        `,
    ],
})
export class TeamManagementDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    private readonly save = inject(SaveService);
    private readonly grants = inject(ItemGrantService);
    private readonly sync = inject(SyncService);
    private readonly registry = inject(RegistryService);
    private readonly auth = inject(PmdAuthService);
    private readonly dialogs = inject(DialogService);
    private readonly session = inject(PartySessionService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly bindings = inject(InputBindingsService);
    private readonly gamepad = inject(LibGamepadService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);

    /** Absent while a sub-panel is showing — the list is not rendered then. */
    private readonly gridWindow = viewChild(PmdGridWindowDirective);

    protected readonly columnCount = COLUMN_COUNT;

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly PmdTab<TeamTab>[] = (['team', 'register'] as const).map(
        key => ({ key, label: this.tabLabel(key) }),
    );
    protected readonly types = filterableTypes();
    protected readonly origins = ['quiz', 'partner', 'wild', 'boss', 'raid', 'brobot', 'unfiled'] as const;
    protected readonly sealOptions = ['any', 'registered', 'unregistered'] as const;
    protected readonly sortOptions: readonly RosterSort[] = [
        'registered-first',
        'recruited-desc',
        'recruited-asc',
        'level-desc',
        'level-asc',
        'species-asc',
        'dex-asc',
    ];

    /** The paged roster query, served straight out of RxDB. */
    protected readonly store = new RosterQueryStore(query => this.save.queryRoster(query));

    /** species → portrait URL; a missing one degrades to a "?" placeholder */
    protected readonly portraitUrls = signal(new Map<string, string>());
    protected readonly tab = signal<TeamTab>('team');
    protected readonly notice = signal('');
    /**
     * What the register is actually doing, in that order of usefulness.
     *
     * A bare "could not sync (HTTP 429)" told the player a number they could
     * not act on and hid the only two facts they could: how much is still
     * waiting, and when it will be tried again. So the queue state speaks
     * first and the HTTP failure is the fallback for when there is nothing
     * queued to describe.
     */
    protected readonly registryNotice = computed(() => {
        const { pending, retryAt } = this.registry.syncStatus();
        const failure = this.registry.failure();
        if (pending > 0) {
            return retryAt > Date.now()
                ? this.t('story.register.sync.pending_retry', {
                      count: pending,
                      time: new Date(retryAt).toLocaleTimeString(undefined, {
                          hour: '2-digit',
                          minute: '2-digit',
                      }),
                  })
                : this.t('story.register.sync.pending', { count: pending });
        }
        return failure ? this.t(failure.key, { status: String(failure.status ?? '') }) : '';
    });
    protected readonly announcement = signal('');
    protected readonly rank = signal<RankProgress | null>(null);

    /** The rank card's badge — art or glyph, from the one ladder (doc 04). */
    protected rankBadge(tier: number) {
        return rankBadgeView(tier);
    }
    protected readonly bagHeldItems = signal<{ itemId: string; name: string; qty: number }[]>([]);
    protected readonly selected = signal<ReadonlySet<string>>(new Set());
    protected readonly prizes = signal<PendingPrize[]>([]);
    protected readonly signedIn = computed(() => this.auth.isSignedIn());
    private readonly capUsed = signal(0);
    /** The two roster ids the story is anchored to — never freeable. */
    private readonly anchors = signal<ReadonlySet<string>>(new Set());

    protected readonly rows = computed(() => this.store.rows());
    protected readonly capFull = computed(() => this.capUsed() >= BALANCE.rosterCap);

    // ─── the body's three faces (doc 29 §7a) ───

    protected readonly panel = signal<BoardPanel>('list');
    private readonly panelMemberId = signal<string | null>(null);
    protected readonly panelDetails = signal<MemberDetails | null>(null);
    /** Which grid column the panel was opened from, so Back lands there. */
    private panelColumn = 0;

    protected readonly panelMember = computed(
        () => this.rows().find(m => m.id === this.panelMemberId()) ?? null,
    );

    // ─── the row menu (owner, 2026-09-21) ───

    private readonly rowMenu = viewChild.required(PmdRowMenuComponent);

    /** Which row's menu is open — this is what that row's `aria-expanded` says. */
    protected readonly menuMemberId = signal<string | null>(null);

    /**
     * The member the open menu is about.
     *
     * A plain field rather than a signal, and deliberately never cleared:
     * `(chosen)` arrives immediately AFTER `(closed)` — the menu shuts first
     * so that focus is already back on the row when the action runs — so a
     * handler reading state that `(closed)` had just nulled would find
     * nobody to act on. Only ever read in the one gesture that follows an
     * open, which is why holding the last one costs nothing.
     */
    private menuFor: PmdRosterEntry | null = null;

    private readonly menuMember = computed(
        () => this.rows().find(m => m.id === this.menuMemberId()) ?? null,
    );

    /** Names the row the menu belongs to; empty while it is closed. */
    protected readonly rowMenuHeading = computed(() => {
        const member = this.menuMember();
        return member
            ? this.t('story.register.menu.title', {
                  species: member.species,
                  level: member.level,
              })
            : '';
    });

    /**
     * The five actions, exactly the five buttons the row used to carry.
     *
     * The leader's two impossible ones (it can neither promote nor rest
     * itself) are `disabled` rather than absent, the same call the ground
     * menu's refused leader switch makes: a menu whose length depends on
     * which row you opened teaches nothing, and the reason an action is out
     * is worth reading. `disabled` here is soft — `aria-disabled` — so the
     * item still takes focus and still announces its hint.
     *
     * A STUCK held item (doc 30 §1.4) is the third of those refusals, and it
     * uses the same vocabulary: Take keeps its label, goes soft-disabled,
     * and the hint names the Cleanse Orb. `take()` keeps its own guard too —
     * a refused menu item never reaches it, but the give panel does.
     */
    protected readonly rowMenuItems = computed<PmdRowMenuItem[]>(() => {
        const member = this.menuMember();
        if (!member) return [];
        const leader = member.partySlot === 0;
        const resting = member.partySlot === -1;
        const held = member.heldItem;
        const stuck = this.isHeldStuck(member);
        return [
            {
                id: 'info' satisfies RowAction,
                label: this.t('story.register.menu.info'),
                hint: this.t('story.register.menu.info_hint'),
            },
            {
                id: 'lead' satisfies RowAction,
                label: this.t('story.register.menu.lead'),
                hint: this.t(
                    leader
                        ? 'story.register.menu.lead_refused'
                        : 'story.register.menu.lead_hint',
                ),
                disabled: leader,
            },
            {
                id: 'party' satisfies RowAction,
                label: this.t(
                    resting ? 'story.register.menu.join' : 'story.register.menu.rest',
                ),
                hint: this.t(
                    leader
                        ? 'story.register.menu.party_refused'
                        : resting
                          ? 'story.register.menu.join_hint'
                          : 'story.register.menu.rest_hint',
                ),
                disabled: leader,
            },
            {
                id: 'item' satisfies RowAction,
                label: held
                    ? this.t('story.register.menu.take', { item: this.itemName(held) })
                    : this.t('story.register.menu.give'),
                // Stuck (doc 30 §1.4): refused the same way the leader's own
                // two impossible actions are — soft-disabled, still focusable,
                // still announced, with the hint carrying the reason. That is
                // this menu's whole idiom for "no, and here is why", so a
                // stuck held item says it in the same voice as the rest.
                hint: this.t(
                    stuck
                        ? 'story.register.menu.take_refused'
                        : held
                          ? 'story.register.menu.take_hint'
                          : 'story.register.menu.give_hint',
                ),
                disabled: stuck,
            },
            {
                id: 'feed' satisfies RowAction,
                label: this.t('story.register.menu.feed'),
                hint: this.t('story.register.menu.feed_hint'),
            },
        ];
    });

    /** Written by the rail with the id of the description it renders. */
    protected readonly listDescribedBy: WritableSignal<string> = signal('');

    /**
     * What the ▲ / Page 1 / 7 / ▼ rail needs, served off `RosterQueryStore`.
     *
     * This is the convergence doc 29 §5.1 predicted: data paging underneath,
     * a window on top, ONE page counter. The rail is the cursor list's rail,
     * unchanged and un-generic — `PmdCursorRailHost` is an interface, so a
     * store-backed list and an array-backed one are the same thing to it.
     *
     * `pageIndex` reads the RESULT's page, not the requested one: the source
     * clamps (deleting the last row of the last page lands on the new last
     * page), and a counter that showed the request would briefly name a page
     * that does not exist.
     */
    protected readonly rail: PmdCursorRailHost = {
        total: this.store.total,
        pageIndex: computed(() => this.store.pageLabelIndex() - 1),
        pageCount: this.store.pageCount,
        atStart: computed(() => !this.store.hasPrev()),
        atEnd: computed(() => !this.store.hasNext()),
        describedBy: this.listDescribedBy,
        pageBy: delta => void this.turnPage(delta),
    };

    /**
     * The filter panel's disclosure state. Closed by default, and closed is
     * the state the row budget is designed around: eight controls open is
     * taller than the head's whole cap, which is why they live in the body.
     */
    protected readonly filtersOpen = signal(false);
    /** How many filters are narrowing the list right now (0 when none). */
    protected readonly filterCount = computed(() => activeFilterCount(this.store.filters()));

    constructor() {
        void this.refresh();
        void this.save.getProfile().then(p => this.rank.set(rankProgress(p.rankPoints)));

        // Page turning from a controller: the TRIGGERS, read from the shared
        // binding the cursor list and the icon grid also page on, so the
        // register cannot drift from the rest of the game — and the shoulders
        // are the tab strip's now (`PmdTabStripComponent`). Overlay-prefixed
        // action ids, so they can never collide with gameplay bindings
        // (doc 10's two input worlds).
        this.gamepad.registerAction(PAD.PAGE_PREV, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_PAGE_PREV)] },
        });
        this.gamepad.registerAction(PAD.PAGE_NEXT, {
            gamepad: { buttons: [...this.bindings.buttonsFor(INPUT_ACTIONS.DIALOG_PAGE_NEXT)] },
        });
        const pad = this.gamepad.buttonEvents().subscribe(event => {
            if (event.type !== 'down') return;
            if (event.action === PAD.PAGE_PREV) void this.prevPage();
            if (event.action === PAD.PAGE_NEXT) void this.nextPage();
        });
        this.document.addEventListener('keydown', this.onKeydown, true);
        this.destroyRef.onDestroy(() => {
            pad.unsubscribe();
            this.gamepad.unregisterAction(PAD.PAGE_PREV);
            this.gamepad.unregisterAction(PAD.PAGE_NEXT);
            this.document.removeEventListener('keydown', this.onKeydown, true);
        });
    }

    /** One keyed string; a missing key renders as the key (StoryScript rule). */
    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Dynamic key families (doc 14 §3). Built with template literals, not
     * concatenated in the template: the key scanner skips `${...}` keys and
     * validates these families from its VARIANTS list instead — a literal
     * prefix in a template would be scanned as a key that cannot exist.
     */
    protected tabLabel(tab: TeamTab): string {
        return this.t(`story.register.tab.${tab}`);
    }

    protected tabHint(): string {
        return this.t(`story.register.hint.${this.tab()}`);
    }

    protected sealOptionLabel(option: (typeof this.sealOptions)[number]): string {
        return this.t(`story.register.filter.seal_${option}`);
    }

    protected originLabel(origin: (typeof this.origins)[number]): string {
        return this.t(`story.register.origin.${origin}`);
    }

    protected sortLabel(sort: RosterSort): string {
        return this.t(`story.register.sort.${sort}`);
    }

    // ─── paging ───

    protected capMeter(): string {
        return this.t('story.register.cap.meter', {
            used: this.capUsed().toLocaleString(),
            cap: BALANCE.rosterCap.toLocaleString(),
        });
    }

    protected capMeterAria(): string {
        return this.t('story.register.cap.meter_aria', {
            used: this.capUsed(),
            cap: BALANCE.rosterCap,
        });
    }

    protected selectedLabel(): string {
        return this.t('story.register.free.selected', { count: this.selected().size });
    }

    /** Absolute position of the i-th rendered row, 1-based, for aria-rowindex. */
    protected absoluteRow(index: number): number {
        return (this.store.pageLabelIndex() - 1) * this.store.pageSize() + index + 1;
    }

    /**
     * The measured window becomes the DATA page size — the whole of "Page
     * 1/1 no matter how long the list is". `RosterQueryStore` paged at 50,
     * so a 12-Pokémon roster was one page that the frame's scroller then
     * showed six rows of; now one page IS one window and the counter
     * describes the screen.
     *
     * `setPageSize` no-ops on an unchanged value, which is what stops this
     * from cycling: the list's box comes from `flex: 1 1 0` and does not
     * depend on how many rows are in it, so the measurement has a fixed
     * point (see `measureRowFit`).
     */
    protected onRowFit(rows: number): void {
        void this.store.setPageSize(rows);
    }

    /**
     * An arrow the grid clamped at the first or last row. Turn the page if
     * there is one — the roster is longer than the window, and clamping at
     * the window's edge would strand every row past it — otherwise hand the
     * direction to the dialog's wrapping walk, which is the pad's only way
     * out of a grid (it has no Tab).
     */
    protected onArrowDeclined(direction: 1 | -1): void {
        const canPage = direction === 1 ? this.store.hasNext() : this.store.hasPrev();
        if (!canPage) {
            this.dialogs.walkFocus(direction);
            return;
        }
        // Down enters the next page at its FIRST row, Up backs into the
        // previous page at its LAST: the cursor keeps travelling the way the
        // player pushed it, which is the one thing a page turn must not lose.
        void this.turnPage(direction, direction === 1 ? -1 : 1);
    }

    protected async prevPage(): Promise<void> {
        await this.turnPage(-1);
    }

    protected async nextPage(): Promise<void> {
        await this.turnPage(1);
    }

    /**
     * One page, keeping the cursor in the LIST. A page turn that dumps focus
     * back to the dialog root makes a keyboard player re-walk the whole
     * header to reach row 1.
     *
     * Focus only follows when it was already inside the grid. A rail chevron
     * tap is exactly the case that must not move it: yanking focus off the ▼
     * the player just pressed means they cannot press it twice (doc 29 §3.2).
     *
     * Nothing is announced here — `app-pmd-cursor-rail` owns the page
     * announcement, and a second live region saying the same thing is a
     * screen reader repeating itself.
     */
    private async turnPage(direction: 1 | -1, landOn: 1 | -1 = -1): Promise<void> {
        if (direction === 1 ? !this.store.hasNext() : !this.store.hasPrev()) return;
        const grid = this.gridWindow();
        const active = this.document.activeElement;
        const hadFocus = !!grid && !!active && grid.element.contains(active);
        const column = hadFocus ? grid.columnOf(active) : 0;

        await (direction === 1 ? this.store.nextPage() : this.store.prevPage());
        void this.loadPortraits(this.rows());
        if (!hadFocus) return;
        // After render, not now: the row to focus does not exist yet.
        afterNextRender(() => this.gridWindow()?.focusEdgeRow(landOn, column), {
            injector: this.injector,
        });
    }

    private readonly onKeydown = (event: KeyboardEvent): void => {
        // Only while this dialog holds the page — it's modal, but a stray
        // PageUp from another overlay must not turn our pages.
        if (!this.host.nativeElement.isConnected) return;
        if (event.key === 'PageUp') {
            event.preventDefault();
            void this.prevPage();
        } else if (event.key === 'PageDown') {
            event.preventDefault();
            void this.nextPage();
        }
    };

    // ─── filters ───

    protected toggleFilters(): void {
        this.filtersOpen.update(open => !open);
    }

    /** "Filters", or "Filters (2)" while any of them is narrowing the list. */
    protected filterToggleLabel(): string {
        const count = this.filterCount();
        return count === 0
            ? this.t('story.register.filter.toggle')
            : this.t('story.register.filter.toggle_active', { count });
    }

    private inputValue(event: Event): string {
        return (event.target as HTMLInputElement | HTMLSelectElement).value;
    }

    protected async onSpeciesFilter(event: Event): Promise<void> {
        await this.store.patchFilters({ species: this.inputValue(event) });
        this.announceResults();
    }

    protected async onTypeFilter(event: Event): Promise<void> {
        await this.store.patchFilters({ type: this.inputValue(event) });
        this.announceResults();
    }

    protected async onRegisteredFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            registered: this.inputValue(event) as 'any' | 'registered' | 'unregistered',
        });
        this.announceResults();
    }

    protected async onOriginFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            origin: this.inputValue(event) as (typeof this.origins)[number] | 'any',
        });
        this.announceResults();
    }

    protected async onLevelFilter(key: 'levelMin' | 'levelMax', event: Event): Promise<void> {
        const raw = this.inputValue(event).trim();
        const value = raw === '' ? null : Math.max(1, Math.min(100, Number(raw)));
        await this.store.patchFilters({
            [key]: value !== null && Number.isFinite(value) ? value : null,
        });
        this.announceResults();
    }

    protected async onShinyFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            shiny: (event.target as HTMLInputElement).checked ? true : null,
        });
        this.announceResults();
    }

    protected async onSort(event: Event): Promise<void> {
        await this.store.setSort(this.inputValue(event) as RosterSort);
        this.announceResults();
    }

    protected async clearFilters(): Promise<void> {
        await this.store.clearFilters();
        this.announceResults();
    }

    private announceResults(): void {
        this.announcement.set(
            this.t('story.register.page.announce', {
                page: this.store.pageLabelIndex(),
                pages: this.store.pageCount(),
                count: this.store.total(),
            }),
        );
        void this.loadPortraits(this.rows());
    }

    // ─── tabs ───

    protected async selectTab(tab: TeamTab): Promise<void> {
        if (this.tab() === tab) return;
        this.tab.set(tab);
        // The Register desk leads with the sealed Pokémon (doc 28 §6); the
        // team desk leads with whoever joined most recently.
        await this.store.setSort(tab === 'register' ? 'registered-first' : 'recruited-desc');
        this.announceResults();
    }

    // ─── selection + Set free (doc 28 §4) ───

    protected isAnchor(id: string): boolean {
        return this.anchors().has(id);
    }

    protected isSelected(id: string): boolean {
        return this.selected().has(id);
    }

    protected selectAria(member: PmdRosterEntry): string {
        return this.t(
            this.isAnchor(member.id)
                ? 'story.register.free.anchor_aria'
                : 'story.register.free.select_aria',
            { species: member.species, level: member.level },
        );
    }

    protected toggleSelected(id: string): void {
        if (this.isAnchor(id)) return;
        const next = new Set(this.selected());
        if (!next.delete(id)) next.add(id);
        this.selected.set(next);
    }

    /**
     * Set free. One confirmation names the count AND says plainly that a
     * released registered Pokémon loses its seal for good — the register does
     * not re-seal a surrendered row, so this is the irreversible half of the
     * whole feature and it is not going to be a silent one.
     */
    protected async setFree(): Promise<void> {
        const ids = [...this.selected()];
        if (ids.length === 0) return;
        const chosen = this.rows().filter(r => ids.includes(r.id));
        const sealed = chosen.filter(r => r.registered === true).length;
        const confirmed = await this.dialogs.confirm({
            title: this.t('story.register.free.confirm_title'),
            body: this.t(
                sealed > 0
                    ? 'story.register.free.confirm_body_sealed'
                    : 'story.register.free.confirm_body',
                { count: ids.length, sealed },
            ),
            confirmLabel: this.t('story.register.free.confirm_yes'),
            cancelLabel: this.t('story.register.free.confirm_no'),
            defaultTo: 'cancel',
        });
        if (!confirmed) {
            this.notice.set(this.t('story.register.free.cancelled'));
            return;
        }

        const outcome = await this.save.removeFromRoster(ids);
        // Only the register can un-seal a released Pokémon; queued offline.
        await this.registry.release(outcome.freed);
        this.selected.set(new Set());

        const refusedAnchor = outcome.refused.find(
            r => r.reason === 'hero' || r.reason === 'partner',
        );
        this.notice.set(
            refusedAnchor
                ? this.t(`story.register.free.refused_${refusedAnchor.reason}`)
                : this.t('story.register.free.done', { count: outcome.freed.length }),
        );
        this.announcement.set(
            this.t('story.register.free.done', { count: outcome.freed.length }),
        );
        await this.refresh();
    }

    protected async claimPrize(prize: PendingPrize): Promise<void> {
        const entry = await this.registry.claimPrize(prize.id);
        this.notice.set(
            entry
                ? this.t('story.register.prize.claimed', { species: prize.species })
                : this.t('story.register.prize.no_room', { species: prize.species }),
        );
        // Only a RAID prize has a week to close out; a trial prize just goes home.
        if (entry && prize.weekKey) await this.save.markRaidClaimed(prize.weekKey);
        await this.refresh();
    }

    // ─── member cards (doc 08 §5, unchanged behaviour) ───

    /**
     * One static portrait per unique species (partner-select pattern):
     * best-effort, cached by the loader, missing art keeps the placeholder.
     * Only the CURRENT PAGE's species — a thousand-entry roster must not
     * fetch a thousand portraits to show fifty rows.
     */
    private async loadPortraits(roster: readonly PmdRosterEntry[]): Promise<void> {
        const species = [...new Set(roster.map(m => m.species))].filter(
            s => !this.portraitUrls().has(s),
        );
        await Promise.all(
            species.map(async name => {
                try {
                    const id = getPMDSpriteInfo(name).spriteId;
                    const { variant } = await this.portraits.getTraitsForVariant(id);
                    if (!variant || variant.traits.length === 0) return;
                    const trait =
                        variant.traits.find(t => t.toLowerCase() === 'normal') ??
                        variant.traits[0];
                    await this.portraits.preloadTraits(id, variant, [trait]);
                    this.portraitUrls.update(m =>
                        new Map(m).set(name, this.portraits.buildImageUrl(id, variant, trait)),
                    );
                } catch {
                    /* placeholder stays */
                }
            }),
        );
    }

    /**
     * Battle stats for the roster card (doc 08 §5): derived from species +
     * level exactly like dungeon entry does, plus held-item bonuses — the
     * numbers this member actually fights with.
     */
    protected statLine(member: PmdRosterEntry): string {
        const s = createEntityStats(member.species, member.level);
        const held = getItemDef(member.heldItem ?? '')?.held;
        const atk = s.atk + (held?.atk ?? 0);
        const def = s.def + (held?.def ?? 0);
        const spAtk = s.spAtk + (held?.spAtk ?? 0);
        const spDef = s.spDef + (held?.spDef ?? 0);
        return `HP ${s.maxHp} · ATK ${atk} · DEF ${def} · SP.A ${spAtk} · SP.D ${spDef} · SPE ${s.speed}`;
    }

    /** The register's own line: where it came from, and when it was sealed. */
    protected registerLine(member: PmdRosterEntry): string {
        const origin = this.t(`story.register.origin.${originOf(member)}`);
        return member.registered === true
            ? this.t('story.register.row.sealed', {
                  origin,
                  date: (member.registeredAt ?? member.recruitedAt).slice(0, 10),
              })
            : this.t('story.register.row.unsealed', {
                  origin,
                  date: member.recruitedAt.slice(0, 10),
              });
    }

    // ─── the two sub-panels ───

    /**
     * Info used to expand a details block INSIDE the row and Give an item
     * picker below it, which made the roster rows non-uniform — and a
     * measured window over rows that change height clips rows with nothing
     * to scroll to. Both now take the body, the way the shop and storage
     * already describe an item away from its row.
     */
    protected openDetails(member: PmdRosterEntry): void {
        this.panelDetails.set(this.buildDetails(member));
        this.openPanel('details', member);
    }

    protected openWardrobe(): void {
        const member = this.panelMember();
        if (!member) return;
        this.dialogs.open(WardrobeDialogComponent, {
            data: { rosterId: member.id, species: member.species },
        });
    }

    protected openGive(member: PmdRosterEntry): void {
        this.panelDetails.set(null);
        this.openPanel('give', member);
    }

    private openPanel(panel: BoardPanel, member: PmdRosterEntry): void {
        this.panelColumn = this.gridWindow()?.columnOf(this.document.activeElement) ?? 0;
        this.panelMemberId.set(member.id);
        this.panel.set(panel);
    }

    /**
     * Back to the list, with focus on the control the panel was opened
     * from. Not "the first row": returning a keyboard player to the top of a
     * fifty-row page is the same defect as a page turn that drops focus.
     */
    protected closePanel(): void {
        const memberId = this.panelMemberId();
        const column = this.panelColumn;
        this.panel.set('list');
        this.panelMemberId.set(null);
        this.panelDetails.set(null);
        if (!memberId) return;
        afterNextRender(
            () => {
                const rows = this.host.nativeElement.querySelectorAll<HTMLElement>('.member');
                const row = [...rows].find(el => el.dataset['memberId'] === memberId);
                focusCellInRow(row, column);
            },
            { injector: this.injector },
        );
    }

    protected panelTitle(): string {
        const species = this.panelMember()?.species ?? '';
        return this.t(
            this.panel() === 'give'
                ? 'story.register.give.title'
                : 'story.register.details.title',
            { species },
        );
    }

    protected giveAria(itemName: string): string {
        return `Give ${itemName} to ${this.panelMember()?.species ?? ''}`;
    }

    /**
     * Everything about a member that doesn't fit the one-line card: typing,
     * ability, XP progress, PMD-chart matchups, per-move info + PP, and the
     * held item's passive effects. Built once per expand, not per CD cycle.
     */
    private buildDetails(member: PmdRosterEntry): MemberDetails {
        const gen = pmdGenerations.get(9);
        const species = getPMDSpecies(member.species);
        const types: TypeName[] = species?.types ?? ['Normal'];

        const abilityName = species?.abilities['0'];
        // Prefer the PMD-authentic ability text; fall back to the mainline
        // @pkmn shortDesc for abilities the classic PMD list didn't cover.
        const abilityDesc = abilityName
            ? getPMDAbilityDesc(abilityName) ?? gen.abilities.get(abilityName)?.shortDesc
            : undefined;

        const nextXp = member.level >= 100 ? null : xpForLevel(member.level + 1);
        const xp =
            nextXp === null
                ? `${member.xp} · max level`
                : `${member.xp} · ${Math.max(0, nextXp - member.xp)} to Lv ${member.level + 1}`;

        // PMD chart (1.4x/0.7x/0.5x), per-type factors multiplied for dual types
        const weak: string[] = [];
        const resist: string[] = [];
        for (const attackType of gen.types) {
            if (attackType.name === '???' || attackType.name === 'Stellar') continue;
            const eff = calcPMDTypeEffectiveness(attackType.name, types, gen);
            const entry = `${attackType.name} ×${Number(eff.toFixed(2))}`;
            if (eff > 1) weak.push(entry);
            else if (eff < 1) resist.push(entry);
        }

        const moves = member.moves.map((name, i) => {
            const move = getPMDMove(name);
            const pp = member.pp?.[i] ?? move.maxPp;
            return { name, pp: `${pp}/${move.maxPp} PP`, info: describeMove(name) };
        });

        const held = member.heldItem
            ? `${this.itemName(member.heldItem)} — ${describeItem(member.heldItem)}`
            : '';

        const footer = [
            `Dex #${member.dexNo}`,
            `recruited ${member.recruitedAt.slice(0, 10)}`,
            ...(member.isBossRecruit ? ['boss recruit'] : []),
        ].join(' · ');

        const iqGroup = iqGroupFor(member.dexNo, species?.eggGroups ?? []);
        const iqSkills = unlockedIqSkills(member.iq ?? 0, iqGroup);

        return {
            types: types.join(' · '),
            ability: abilityName
                ? abilityDesc
                    ? `${abilityName} — ${abilityDesc}`
                    : abilityName
                : '—',
            iq: `${iqLabel(member.iq ?? 0)} · Group ${iqGroup}`,
            iqSkills: iqSkills.length
                ? iqSkills.map(s => s.name).join(', ')
                : 'none yet — feed Gummis',
            xp,
            weak: weak.join(', ') || 'nothing',
            resist: resist.join(', ') || 'nothing',
            held,
            moves,
            footer,
        };
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'LEAD';
        if (slot > 0) return `P${slot}`;
        return 'REST';
    }

    // ─── the row menu ───

    /** The same fact the `LEAD` / `P1` / `REST` chip shows, in words. */
    private slotAria(slot: number): string {
        if (slot === 0) return this.t('story.register.row.slot_lead');
        if (slot > 0) return this.t('story.register.row.slot_party', { slot });
        return this.t('story.register.row.slot_rest');
    }

    /**
     * The row button's accessible name. It carries the row's whole summary
     * because the button IS the row: an `aria-label` replaces the element's
     * contents for naming, so whatever is not in here is not announced.
     */
    protected rowAria(member: PmdRosterEntry): string {
        return this.t('story.register.row.actions_aria', {
            species: member.species,
            level: member.level,
            slot: this.slotAria(member.partySlot),
            seal: this.t(
                member.registered === true
                    ? 'story.register.seal.registered'
                    : 'story.register.seal.unregistered',
            ),
            // The 🔒 in the row is aria-hidden along with the rest of the
            // visual lines (an aria-label replaces the contents), so the
            // stuck state has to be IN this string or it is sighted-only.
            held: member.heldItem
                ? this.t('story.register.row.holding', {
                      item: this.itemName(member.heldItem),
                  }) +
                  (this.isHeldStuck(member)
                      ? ` ${this.t('story.bag.sticky.marker')}.`
                      : '')
                : '',
        });
    }

    /** Open this row's actions, anchored to the row that was activated. */
    protected openRowMenu(member: PmdRosterEntry, event: Event): void {
        this.menuFor = member;
        this.menuMemberId.set(member.id);
        this.rowMenu().openAt(event.currentTarget as HTMLElement);
    }

    /**
     * One of the five, on the row the menu was opened from. The menu has
     * already closed and put focus back on that row, which is what lets
     * `openDetails`/`openGive` record the column to come back to.
     */
    protected onRowAction(action: string): void {
        const member = this.menuFor;
        if (!member) return;
        switch (action as RowAction) {
            case 'info':
                this.openDetails(member);
                break;
            case 'lead':
                void this.makeLeader(member);
                break;
            case 'party':
                void (member.partySlot === -1
                    ? this.toParty(member)
                    : this.toStorage(member));
                break;
            case 'item':
                if (member.heldItem) void this.take(member);
                else this.openGive(member);
                break;
            case 'feed':
                void this.feed(member);
                break;
        }
    }

    protected async makeLeader(member: PmdRosterEntry): Promise<void> {
        await this.save.setLeader(member.id);
        this.notice.set(`${member.species} is now the leader.`);
        // Everything presence says about us describes the LEADER — the species
        // teammates dress our ghost as, the level their sidebar reads, and the
        // seal it carries (doc 28 §2). Re-derived from the save rather than
        // patched from this row, so the roster stays the single writer.
        await this.session.reannounceIdentity();
        await this.refresh();
    }

    protected async toParty(member: PmdRosterEntry): Promise<void> {
        const ok = await this.save.moveToParty(member.id);
        this.notice.set(ok ? `${member.species} joined the party.` : 'The party is full (leader + 1).');
        await this.refresh();
    }

    protected async toStorage(member: PmdRosterEntry): Promise<void> {
        await this.save.moveToStorage(member.id);
        this.notice.set(`${member.species} is resting in storage.`);
        await this.refresh();
    }

    protected itemName(itemId: string): string {
        return getItemDef(itemId)?.name ?? itemId;
    }

    /**
     * A Sticky Trap glued this member's held item on (doc 30 §1.4). Every
     * way OUT of a held item asks this first: it cannot be taken back,
     * swapped for something else, or otherwise routed into the bag where
     * the bag's own sticky rules would no longer apply to it.
     */
    protected isHeldStuck(member: PmdRosterEntry): boolean {
        return member.heldItemSticky === true && !!member.heldItem;
    }

    /** Why a held item refused to come off, by name. One key, three sites. */
    private stuckHeldRefusal(member: PmdRosterEntry): string {
        return this.t('story.bag.sticky.heldBlocked', {
            item: this.itemName(member.heldItem ?? ''),
            pokemon: member.species,
        });
    }

    /** Give a held item from the bag (swapping any current one back in). */
    protected async give(itemId: string): Promise<void> {
        const member = this.panelMember();
        if (!member) return;
        // Refused BEFORE the bag is touched: a swap is a removal of what is
        // already held, and a stuck item does not come off (doc 30 §1.4).
        if (this.isHeldStuck(member)) {
            this.notice.set(this.stuckHeldRefusal(member));
            this.closePanel();
            return;
        }
        const taken = await this.save.removeFromBag(itemId, 1);
        if (!taken) {
            this.notice.set('That item is no longer in the bag.');
            this.closePanel();
            await this.refresh();
            return;
        }
        if (member.heldItem) {
            // The swapped-out item obeys the rank's stack cap (2026-09-12).
            // It used to bypass it, which quietly grew the bag past its rank
            // — and the alternative, dropping it, is not a trade the player
            // agreed to. So the swap is undone instead: the stack we just
            // decremented is either still there or has left a free slot, so
            // putting it back always succeeds.
            if (!(await this.swapBack(member.heldItem))) {
                await this.save.addToBag(itemId, 1);
                this.notice.set(
                    `No bag slot for the ${this.itemName(member.heldItem)} it is already ` +
                        'holding — make room first.',
                );
                this.closePanel();
                await this.refresh();
                return;
            }
        }
        await this.save.updateRosterEntry(member.id, { heldItem: itemId });
        this.notice.set(`${member.species} is now holding the ${this.itemName(itemId)}.`);
        this.closePanel();
        await this.refresh();
    }

    /** Feed the highest-IQ Gummi in the bag to this member (doc 16). */
    protected async feed(member: PmdRosterEntry): Promise<void> {
        const options = await this.save.feedableGummis(member.id);
        if (options.length === 0) {
            this.notice.set('No Gummis in the bag to feed.');
            return;
        }
        const best = options[0];
        const gain = await this.save.feedGummi(member.id, best.itemId);
        this.notice.set(
            gain > 0
                ? `${member.species} ate the ${best.name}! IQ rose by ${gain}.`
                : `Couldn't feed the ${best.name}.`,
        );
        await this.refresh();
    }

    /**
     * Put a held item back in the bag, cap-checked, offering the make-room
     * panel once if there is no slot (owner, 2026-09-12). Not a ledger
     * grant: unequipping repeats, so it has no once-ever id to settle
     * against and a tombstone would block the second unequip.
     */
    private async swapBack(itemId: string): Promise<boolean> {
        if (await this.save.addToBag(itemId, 1, { enforceCap: true })) return true;
        if (!(await this.grants.offerRoomFor(itemId, 1, 'held'))) return false;
        return this.save.addToBag(itemId, 1, { enforceCap: true });
    }

    protected async take(member: PmdRosterEntry): Promise<void> {
        if (!member.heldItem) return;
        // Stuck items don't come off (doc 30 §1.4). Refused by NAME rather
        // than by a dead button, so the answer to "why can't I take this?"
        // is on screen instead of being something the player has to infer.
        if (this.isHeldStuck(member)) {
            this.notice.set(this.stuckHeldRefusal(member));
            return;
        }
        // Cap-checked (2026-09-12) rather than cap-bypassing: refusing is
        // honest and recoverable — the item stays held — where silently
        // overfilling the bag was neither. Not a ledger grant: unequipping
        // repeats, so it has no once-ever id to settle against.
        if (!(await this.swapBack(member.heldItem))) {
            this.notice.set(
                `Your bag has no free slot for the ${this.itemName(member.heldItem)} — ` +
                    'make room first.',
            );
            return;
        }
        await this.save.updateRosterEntry(member.id, { heldItem: null });
        this.notice.set(`Took the ${this.itemName(member.heldItem)} back.`);
        await this.refresh();
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.anchors.set(
            new Set(
                [profile.heroRosterId, profile.partnerRosterId].filter(
                    (id): id is string => !!id,
                ),
            ),
        );
        this.capUsed.set(await this.save.getRosterCount());
        await this.store.reload();
        const rows = this.rows();
        // Keep an open sub-panel in sync with give/take/level changes — and
        // close it outright if its Pokémon left the page under it, since a
        // panel about nobody has no Back target either.
        const open = this.panelMemberId();
        if (open) {
            const member = rows.find(m => m.id === open);
            if (!member) this.closePanel();
            else if (this.panel() === 'details') this.panelDetails.set(this.buildDetails(member));
        }
        // A selection can't survive a row leaving the page it was made on
        const visible = new Set(rows.map(r => r.id));
        this.selected.update(
            current => new Set([...current].filter(id => visible.has(id))),
        );
        void this.loadPortraits(rows);
        this.prizes.set(await this.registry.pendingPrizes());
        // The queue may have been filled by a previous session, so the notice
        // cannot wait for this one to write something.
        await this.registry.refreshSyncStatus();
        const bag = await this.save.getBag();
        this.bagHeldItems.set(
            bag
                .filter(e => e.qty > 0 && getItemDef(e.itemId)?.category === 'held')
                .map(e => ({ itemId: e.itemId, name: this.itemName(e.itemId), qty: e.qty })),
        );
    }
}
