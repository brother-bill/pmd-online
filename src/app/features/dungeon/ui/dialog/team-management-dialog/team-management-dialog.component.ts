import { WardrobeDialogComponent } from '../../../../../shared/components/dialog/wardrobe-dialog/wardrobe-dialog.component';
import { openNicknameDialog } from '../nickname-dialog/nickname-dialog.component';
import { pokemonName, validNickname } from '../../../../../shared/lib/team/pokemon-nickname';
import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { WritableSignal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { Grid, GridCell, GridCellWidget, GridRow } from '@angular/aria/grid';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../../../core/services/save/save.service';
import { ServerClock } from '../../../../../core/services/clock/server-clock.service';
import { ItemGrantService, type GrantResult } from '../../../../../core/services/grant/item-grant.service';
import type { OwedSpareThanks } from '../../../../../shared/lib/roster/duplicate-thanks';
import { townLookIdOf } from '../../../../../core/services/save/town-look';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { OpenReceiptsService } from '../../../../../core/services/registry/open-receipts.service';
import { registerByDate } from '../../../../../shared/lib/registry/register-by-date';
import { RegistryService } from '../../../../../core/services/registry/registry.service';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { injectDialogPageBack } from '../../../../../core/services/dialog/dialog-page-back';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { PartySessionService } from '../../../../multiplayer/services/party-session.service';
import { PmdDialogFrameComponent } from '../../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdTabStripComponent } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import type { PmdTab } from '../../../../../shared/components/dialog/pmd-tab-strip/pmd-tab-strip.component';
import { PmdCursorRailComponent } from '../../../../../shared/components/cursor-list/pmd-cursor-rail.component';
import type { PmdCursorRailHost } from '../../../../../shared/components/cursor-list/pmd-cursor-list.directive';
import { PmdIconGridDirective } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import type { PmdIconGridPages } from '../../../../../shared/components/cursor-list/pmd-icon-grid.directive';
import { PmdHoverDetailDirective } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import type { PmdHoverDetail } from '../../../../../shared/components/hover-detail/pmd-hover-detail.directive';
import { PmdPointerMediaService } from '../../../../../shared/components/hover-detail/pmd-pointer-media.service';
import { PokemonIconComponent } from '../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import type { PokemonIconHeld } from '../../../../../shared/components/pokemon-icon/pokemon-icon.component';
import { RegisteredSealComponent } from '../../../../../shared/components/registered-seal/registered-seal.component';
import { PmdRowMenuComponent } from '../../../../../shared/components/menu/pmd-row-menu/pmd-row-menu.component';
import type { PmdRowMenuItem } from '../../../../../shared/components/menu/pmd-row-menu/pmd-row-menu.component';
import type { PmdRosterEntry } from '../../../../../core/services/database/database.service';
import type { PendingPrize } from '../../../../../shared/lib/registry/registry-types';
import { PortraitLoaderService } from '../../../../../shared/lib/portraits/portrait-loader.service';
import { SpeciesArtCache } from '../../../../../shared/components/species-art-note/species-art-cache';
import { portraitOf } from '../../../../../shared/lib/portraits/species-portrait';
import type { PortraitSubject } from '../../../../../shared/lib/portraits/species-portrait';
import { arrivedAsLine } from '../../../../../shared/components/species-art-note/arrived-as-line';
import { RegisterOriginBadgeComponent } from '../../../../../shared/components/register-origin-badge/register-origin-badge.component';
import { registerOriginBadge } from '../../../../../shared/lib/roster/register-origin-badge';
import { SpeciesArtNoteComponent } from '../../../../../shared/components/species-art-note/species-art-note.component';
import { chainGlyph, normalizeMoveLinks, rankProgress, storedMovesetAfterStep, xpToNextLevel, xpTotal } from '../../../lib/progression';
import { MoveReorderListComponent } from '../../move-reorder/move-reorder-list.component';
import type { MoveReorderRow, MoveReorderStep } from '../../move-reorder/move-reorder-list.component';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { injectText } from '../../../../../core/services/i18n/inject-text';
import { rankBadgeView } from '../../../../../shared/config/rank.config';
import { RankBadgeComponent } from '../../../../../shared/components/rank-badge/rank-badge.component';
import type { RankProgress } from '../../../lib/progression';
import { getItemDef, describeItem } from '../../../../../shared/config/item-registry';
import { itemNameText } from '../../../../../shared/lib/items/item-name';
import { ItemIconComponent } from '../../../../../shared/components/item-icon/item-icon.component';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { MAX_LEVEL } from '../../../../../shared/types/pokemon';
import { MAX_PARTY_SLOT } from '../../../../../core/services/save/party-slots';
import { housingFor, type HousingContext } from '../../../../../shared/lib/camp-housing/camp-housing';
import { friendAreaNameKey, friendAreaPrice, type FriendAreaSlug } from '../../../../../shared/lib/camp-housing/camps.config';
import { rosterCapWarningStep } from '../../../../../shared/lib/roster/roster-cap-warning';
import { countCopies, duplicateKey, permanentReason } from '../../../../../shared/lib/roster/roster-duplicates';
import type { CastAnchors, PermanentReason } from '../../../../../shared/lib/roster/roster-duplicates';
import { RosterQueryStore } from '../../../../../shared/lib/roster/roster-query.store';
import {
    activeFilterCount,
    defaultRosterFilters,
    originOf,
} from '../../../../../shared/lib/roster/roster-query';
import type { RosterSort } from '../../../../../shared/lib/roster/roster-query';
import { filterableTypes } from '../../../../../shared/lib/roster/species-filter';
import { describeStatus, rosterStatusSubject, type RosterStatusBag } from '../../../lib/status/describe-status';
import { CARRIED_EGG } from '../../../../../core/services/town-ledger/carried-egg';
import { StatusSheetComponent } from '../../status-sheet/status-sheet.component';
import {
    eosAbilities,
    getPMDSpecies,
    speciesGenders,
    getPMDMove,
    calcPMDTypeEffectiveness,
    getPMDAbilityDesc,
    iqLabel,
    iqGroupFor,
    pmdGenerations,
    battleFormeDisplayName,
    entryFormeSpecies,
    entryMoveUser,
    fusedFormeSpecies,
    fusedWithWhom,
    fusionLinks,
    inFusionMoves,
    speciesFormeToggle,
    storedFormeValue,
    townFormeChoices,
    lookChoices,
    lookKind,
    nextLook,
    moveRankAria,
    moveRankKey,
    moveRankPointsOf,
    moveRankProgressFor,
    knowsOnlyFirstIqSkills,
} from '../../../../../shared/lib/pokemon-data';
import { fusionOf, type FusionLinks } from '../../../../../shared/lib/pokemon-data/fusions';
import type { BattleForme, BattleFormeToggle, LookSource, MoveRankProgress, MoveUser } from '../../../../../shared/lib/pokemon-data';
import { speciesFormVariant } from '../../../../../shared/lib/sprites/sprite-variant';
import { MoveRankMeterComponent } from '../../../../../shared/components/move-rank/move-rank-meter.component';
import { MoveColumnsDirective } from '../../../../../shared/components/move-row/move-columns.directive';
import { MoveRowComponent } from '../../../../../shared/components/move-row/move-row.component';
import { moveRowAriaLabel, moveRowFacts } from '../../../../../shared/components/move-row/move-row-label';
import type { MoveRowFacts, MoveRowPp } from '../../../../../shared/components/move-row/move-row-label';
import { WikiMoveButtonComponent } from '../../../../../shared/components/wiki-move-button/wiki-move-button.component';
import { bagTmFacts } from '../../../../../shared/components/bag-row/bag-row-label';
import { MoveBoxComponent } from '../../../../../shared/components/move-box/move-box.component';
import { MoveInfoTipComponent } from '../../../../../shared/components/move-details/move-info-tip.component';
import { TypeIconComponent } from '../../../../../shared/components/type-icon/type-icon.component';
import type { TypeName } from '@pkmn/data';
import { AutoScrollOverflowDirective } from '../../../../../shared/directives/auto-scroll-overflow.directive';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { OnlineUnavailableComponent } from '../../../../../shared/components/online-unavailable/online-unavailable.component';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { confirmRelease } from '../release-confirm-dialog/release-confirm-dialog.component';
import { RecruitRegisterPaneComponent } from '../recruit-register-dialog/recruit-register-pane.component';
import { TravellingPokemonPaneComponent } from './travelling-pokemon-pane.component';
import { HeldItemService, type HeldItemOutcome } from '../../../services/held-item/held-item.service';
import { FusionService } from '../../../services/fusion/fusion.service';
import { megaHoldHintForEntry, megaHoldTownLine } from '../../../lib/mega-floor-hint';
import { translateLine } from '../../../../../shared/lib/log-line/log-line';
import { MinecraftTransferService } from '../../../../../core/services/transfer/minecraft-transfer.service';
import type { MinecraftListState } from '../../../../../core/services/transfer/minecraft-transfer.service';

/** One move on the Info panel, as `app-move-row` draws it (doc 85 §3). */
interface MemberMoveDetail extends MoveRowFacts {
    name: string;
    pp: MoveRowPp;
    /** "No PP" at zero, translated, or ''. */
    state: string;
    /** What the row draws, in words (`moveRowAriaLabel`), the rank's words included. */
    aria: string;
    /** The rank chip and exp bar (doc 87 §7); null for a move that does not rank. */
    rank: MoveRankProgress | null;
    /** The team's rank points for the move, for its "i" (`MoveInfoTipComponent`). */
    points: number;
}

/** A type on the Info panel's Types, Weak to or Resists line: its badge, and the words beside it ("Water ×1.4"). */
interface MemberTypeWords {
    type: string;
    words: string;
}

/** Expanded per-member card (doc 08 §5 info panels). */
interface MemberDetails {
    /** The member as the user of `moves`, for the type its form gives one. */
    moveUser: MoveUser;
    types: MemberTypeWords[];
    ability: string;
    iq: string;
    xp: string;
    weak: MemberTypeWords[];
    resist: MemberTypeWords[];
    held: { itemId: string; name: string; effect: string; move: string | null } | null;
    moves: MemberMoveDetail[];
    footer: string;
}

/**
 * A subset of the storage shelf: the three registration filters, and the
 * favorites (starred here, owner 2026-12-06). The party stays visible.
 */
type TeamTab = 'any' | 'registered' | 'unregistered' | 'favorites';

/**
 * The strip's tabs: the three registration filters over the box, and two
 * pages of their own: the travelling Pokémon (doc 46, owner 2026-12-06), and
 * the Pokémon that can still be registered (doc 28 §3.1.17).
 */
type BoardPage = 'travel' | 'to-register';
type BoardTab = TeamTab | BoardPage;

/**
 * One cell of the box: a party slot (filled or open) or a resting Pokémon.
 * `key` is the roster id when there is a Pokémon in it, so a cell that
 * moves between the party and storage keeps the cursor with it.
 */
interface BoxCell {
    key: string;
    member: PmdRosterEntry | null;
    /** The party slot this cell stands for; -1 on the storage shelf. */
    partySlot: number;
}

/**
 * The party's cells at the head of every page — the leader and each party
 * slot, filled or not (see "The party's cells" on the component).
 */
const PARTY_CELLS = MAX_PARTY_SLOT + 1;

/**
 * How many Pokémon may follow the leader, the `{{count}}` of the party-size
 * hints (the Team tab's and Join the party's) and of the party-full notice.
 * Read from the slot rule, so
 * the words cannot drift from it again: they said "up to 2 members" long
 * after the party was capped at leader + 1 (players' report, 2026-12).
 */
const PARTY_SIZE_PARAMS = { count: MAX_PARTY_SLOT } as const;

/**
 * Which of the body's four faces is showing. Info, Give and IQ skills are
 * sub-panels that REPLACE the box: a page of prose cannot live in a 48px
 * cell, and a cell whose size depends on its state cannot be measured
 * (doc 29 §6.1).
 */
type BoardPanel = 'list' | 'details' | 'give' | 'iq';

/**
 * The actions a cell's menu offers, in the order the menu lists them. Nine
 * on every row, a tenth, `forme`, on a species with formes to pick, an
 * eleventh, `colors`, on a Pokémon with alternate colors to pick, and a
 * twelfth, `separate`, on the two of a fusion (doc 113 §3).
 * Gummis are fed at Spinda's Café juice bar (owner 2026-12-12, #6337), not here.
 */
type RowAction = 'info' | 'wardrobe' | 'lead' | 'party' | 'item' | 'iq' | 'favorite' | 'look' | 'forme' | 'colors' | 'separate' | 'free';

/**
 * The words for each pickable forme (owner 2026-12-07: Meloetta's Aria and
 * Pirouette), keyed by the forme species `battle-formes.ts` names. A forme
 * missing here falls back to the table's English `displayName`.
 */
const FORME_NAME_KEYS: Readonly<Record<string, string>> = {
    Meloetta: 'story.register.forme.aria',
    'Meloetta-Pirouette': 'story.register.forme.pirouette',
};

/**
 * Team management (doc 08 §5) and the Guild Register (doc 28 §6).
 *
 * One paged roster query with visible registration filters. Sorting stays
 * independent; provenance and guild actions are available in every view. The box
 * is paged (`RosterQueryStore`) rather than virtual-scrolled: a page is a
 * PLACE you can be told to go to, announce, and come back to (doc 28 §7).
 *
 * ## A box, not a list (doc 29 §6f, 2026-10-12)
 *
 * The owner asked for icon grids for "pokemon and items in storage" on
 * 2026-09-20 (doc 29 §6c). Items, residents and the shop got them; this
 * roster, the largest list in the game, kept a row per Pokémon — about
 * three of them on a 1080p desktop. It now reads like mainline box storage:
 *
 * - **One box grid**: the party's slots first (leader, then each party
 *   slot in order), then everyone resting. Every cell is
 *   `PokemonIconComponent`: the portrait, an Lv badge, and a glyph for
 *   shiny, held item, guild seal and party slot — never colour alone. The
 *   party's cells also carry a double frame (see "The party's cells").
 * - **Details only for the cursor's Pokémon**, in a pane beside the grid on
 *   a wide screen and below it on a portrait phone, and in the hover card.
 *   A cell names itself in words (`cellAria`), so the pane and the card are
 *   second renderings of facts the focused cell already announced.
 * - **Pressing a cell opens the row menu** it always opened (Info / Lead /
 *   Join or Rest / Give or Take / Set free), and the Wardrobe since
 *   2026-12-23, anchored to the cell,
 *   and focus comes back to the cell when it closes. Info still opens the
 *   details sub-panel.
 *
 * ## Paging stays in the database
 *
 * The box is `appPmdIconGrid` in its EXTERNAL mode: the grid measures how
 * many cells fit (columns × rows) and hands that number to
 * `RosterQueryStore.setPageSize`, so one data page is exactly one screen of
 * icons and "Page 3 / 20" describes what is on it (doc 28 §7, one store
 * shape). Every page turn goes back the other way — the grid is the pane's
 * page owner, so LT/RT and PgUp/PgDn page the box wherever focus is, and an
 * arrow pushed off the edge of the page asks the store for the next one.
 *
 * ## The party's cells (owner, 2026-10-12)
 *
 * The party used to be a strip of its own over the box: a second grid, a
 * second tab stop, and a keydown bridge to walk between the two. It is now
 * the FIRST cells of the box grid, on every page, so the arrows, the pad
 * and the paging keys cross from the party into storage as they cross any
 * other cell boundary — there is nothing to bridge.
 *
 * - **Always `PARTY_CELLS` of them**, filled in party order (leader, then
 *   P1…) and padded with an OPEN slot for each empty one. A party that
 *   changed size would change how much storage fits on a page, and a store
 *   page size that moves resets the box to page one under the player.
 * - **On every page, not just the first.** The store still pages only the
 *   storage shelf (`shelf: 'storage'`), by the window less the party's
 *   cells, and the grid's external pages count `PARTY_CELLS` more per page
 *   (`boxPages`). The party is therefore never a page away from whoever
 *   is being moved into it — and a later drag-to-reorganise has a drop
 *   target on every page.
 * - **Marked twice, never by colour alone**: the LEAD / P1 word on the
 *   face (and on an open slot) and a double frame where box cells have a
 *   single line. Each cell's name says "leading the party" / "in party" or
 *   "open party slot" in words.
 *
 * ## Layout budget
 *
 * The header is two wrapping rows (title + tabs; rank, cap, the filter
 * disclosure and the hint) and the footer one: the rail, Select, Set free
 * and Close. The filters fold into the BODY behind one disclosure, because
 * open they are taller than the frame's 30dvh chrome cap and clipped chrome
 * is unreachable chrome. `size="full"`, as every icon grid is (doc 29 §6c):
 * the grid is a workspace and every pixel the frame keeps is a row of box.
 *
 * ## Traveling Pokémon (doc 46; moved here, owner 2026-12-06)
 *
 * The last tab is not a filter over the box: it replaces the box with
 * `TravellingPokemonPaneComponent`, the counter where Pokémon from brobot
 * and the Minecraft server check in and out. It was Kangaskhan Storage's
 * third tab until the owner moved it here, beside the box a Pokémon brought
 * over lands in. Minecraft travel is asked about once, when the tab first
 * opens (the pane starts from that answer), so opening the register costs
 * no request; and leaving the tab reads the roster again, because a
 * Pokémon may have come or gone while it was up.
 *
 * ## To register (doc 28 §3.1.17)
 *
 * The fifth tab, a page like Traveling Pokémon: `RecruitRegisterPaneComponent`,
 * the Pokémon that joined on expeditions and can still be registered. Its
 * number is how many of them this save has. Each one's own card in the box
 * says until when.
 *
 * ## Set free (reworked, owner 2026-12-06)
 *
 * Two ways in, one confirmation (doc 28 §6), and the confirmation names
 * every Pokémon and what it holds (`ReleaseConfirmDialogComponent`):
 *
 * - **One Pokémon**: Set free is the last action of its cell's menu. Players
 *   could not find release when it lived only behind the footer's Select.
 * - **Several**: the footer's Select toggle is a SELECT MODE, where a press
 *   marks a cell (✓ and a dashed frame, "selected to set free" in its name)
 *   instead of opening its menu, and "Set free (n)", shown only in that
 *   mode, asks about the lot. "Select this page" beside it marks the
 *   storage page in one press (doc 93 §5.3 item 5: a full page of 50 is one
 *   press and one confirmation, and LT/RT still page between presses). It
 *   leaves out what a press one by one still reaches: the party's cells,
 *   which head every page and would be swept up on each of them, and a
 *   starred Pokémon, which the player has said to keep.
 * - **Every spare duplicate** (#7371): one more button in select mode. With
 *   the Duplicates filter off it turns it on; with it on it marks every spare
 *   of the view, on every page (`SaveService.spareDuplicates`, which always
 *   leaves one of each), and takes those marks back off once they are all
 *   made. A press on a marked cell keeps that one out this time, a star keeps
 *   it out every time.
 *
 * A freed Pokémon's held item goes to storage (`releaseFromRoster`), and
 * spare duplicates give Gummis back (`deliverThanks`). The
 * hero, the partner and the leader cannot be freed, and the UI says so rather
 * than hiding the option: the menu item is soft-disabled with the reason as
 * its hint. Select mode is stricter: those three and every starter or partner
 * of a quiz retake (`permanentReason`) carry an ⚓, no way of marking takes
 * them, and a press says why in the notice line. A retake's starter can still
 * be set free on its own, from its cell's menu.
 *
 * ## Fused Pokémon (doc 113 §3)
 *
 * The partner inside a fusion stays in the box with its own page. It cannot
 * join, lead, be the Town look or hand over what it holds, and neither of the
 * two can be set free: each item is soft-disabled and says with whom it is
 * fused. Separate is in both cells' menus and on both pages, and needs no item
 * (`FusionService`).
 */
@Component({
    selector: 'app-team-management-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        OnlineUnavailableComponent,
        PmdDialogFrameComponent,
        PmdTabStripComponent,
        RegisteredSealComponent,
        RankBadgeComponent,
        PmdCursorRailComponent,
        PmdIconGridDirective,
        PmdHoverDetailDirective,
        PmdRowMenuComponent,
        PokemonIconComponent,
        Grid,
        GridRow,
        GridCell,
        GridCellWidget,
        AutoScrollOverflowDirective,
        SpeciesArtNoteComponent,
        RegisterOriginBadgeComponent,
        StatusSheetComponent,
        MoveReorderListComponent,
        RecruitRegisterPaneComponent,
        TravellingPokemonPaneComponent,
        MoveRankMeterComponent,
        MoveColumnsDirective,
        MoveRowComponent,
        MoveBoxComponent,
        MoveInfoTipComponent,
        WikiMoveButtonComponent,
        TypeIconComponent,
        ItemIconComponent,
    ],
    template: `
        <!-- The box windows its cells and nothing scrolls (doc 29); the two
             sub-panels are prose and the body owns their scroll, the same
             two-mode shape dungeon-select uses for its confirm panel. -->
        <app-pmd-dialog-frame
            [label]="t('story.register.title')"
            size="full"
            [fillBody]="page() === 'to-register' ? 'rest' : 'screen'"
            [quietFooter]="page() === 'to-register' && !registryNotice() && !notice()"
            [scroll]="panel() === 'list' || page() !== null ? 'none' : 'body'">
            <!-- TWO lines of chrome, and that is the whole budget: every line
                 up here is a row of box on a landscape phone. -->
            <div class="board-head" pmdDialogHeader>
                <!-- On a phone held upright this line comes apart: the title
                     beside the X, the tabs a full-width row under them. -->
                <div class="head-row" data-pmd-frame-split>
                    <h2 class="title fallback-face">{{ t('story.register.title') }}</h2>
                    <app-pmd-tab-strip
                        #strip="pmdTabStrip"
                        class="tabs"
                        [tabs]="tabs()"
                        [selected]="stripTab()"
                        (selectedChange)="selectTab($event)"
                        [ariaLabel]="t('story.register.tabs_label')" />
                </div>
                <div class="head-row status-row">
                    @if (rank(); as r) {
                    <p class="rank-card" role="status">
                        <!-- Decorative: the tier is in the text beside it -->
                        <app-rank-badge [rank]="rankBadge(r.tier.tier)" [decorative]="true" />
                        {{ t('story.register.rank.card', { rank: r.tier.name }) }}
                        <span class="rank-progress">
                            @if (r.nextTier) {
                            {{
                                t('story.register.rank.progress', {
                                    total: r.rpTotal,
                                    needed: r.rpForNextTier ?? 0,
                                    next: r.nextTier.name,
                                })
                            }}
                            } @else {
                            <!-- The top rank: points still add up (owner 2026-12-29) -->
                            {{ t('story.register.rank.total', { total: r.rpTotal }) }}
                            }
                        </span>
                    </p>
                    }
                    <!-- Cap meter (doc 28 §4): the number, always, under every registration filter -->
                    <p class="cap-meter" [class.near]="capNear()" [class.full]="capFull()">
                        <span aria-hidden="true">{{ capMeter() }}</span>
                        <span class="sr-only">{{ capMeterAria() }}</span>
                        @if (capFull()) {
                        <span class="cap-hint">{{ t('story.register.cap.full_hint') }}</span>
                        } @else if (capNear()) {
                        <span class="cap-hint">{{ t('story.register.cap.near_hint') }}</span>
                        }
                    </p>
                    <!-- The filters fold behind this one control, and
                         it counts them: a collapsed panel is the only way a
                         player can be looking at a filtered box without
                         seeing why. Gone while a sub-panel is open, because
                         the panel it discloses is not rendered then. -->
                    @if (panel() === 'list' && page() === null) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action filter-toggle"
                        [class.on]="filterCount() > 0"
                        [attr.aria-expanded]="filtersOpen()"
                        aria-controls="roster-filters"
                        (click)="toggleFilters()">
                        {{ filterToggleLabel() }}
                    </button>
                    }
                    <p class="hint">{{ tabHint() }}</p>
                    <!-- The Town look (owner 2026-12-06): said up here, on
                         every tab and page, because the Pokémon it names may
                         be pages away, and it must read as cosmetic. -->
                    @if (townLook(); as look) {
                    <p class="town-look-note" data-testid="town-look-note">
                        {{ t('story.register.town_look.note', { name: nameOf(look) }) }}
                    </p>
                    }
                    @if (page() !== null) {
                    <!-- The pane says signed out and offline in its own words. -->
                    } @else if (sealTab() && !online) {
                    <!-- The community build registers nothing: no server. -->
                    <app-online-unavailable class="guest-note" [compact]="true" />
                    } @else if (sealTab() && !signedIn()) {
                    <p class="guest-note" role="note">{{ t('story.register.guest') }}</p>
                    }
                </div>
            </div>

            <!-- The tab's panel, wrapping the sub-panels too: drilling into
                 a Pokémon's details is still the tab's content, and a panel
                 that came and went with panel() would leave the strip's
                 aria-controls pointing at nothing half the time. A flex
                 column that takes the body's leftover height, because that
                 height is what the box measures its window against. -->
            <div
                class="tab-panel"
                role="tabpanel"
                [id]="strip.panelId(stripTab())"
                [attr.aria-labelledby]="strip.tabId(stripTab())">
            @if (page() === 'to-register') {
            <app-recruit-register-pane />
            } @else if (page() === 'travel') {
            <app-travelling-pokemon-pane [minecraft]="minecraftShown()" />
            } @else {
            @switch (panel()) { @case ('details') {
            <!-- Info, as a SUB-PANEL over the box rather than a card inside
                 a cell: the details are a page of prose, and a cell is a
                 fixed 48px square the grid measured. -->
            <div class="panel info">
                <!-- The name, and the button that changes it. -->
                <div class="info-head">
                    <div class="info-name">
                        <h3 class="panel-title">{{ panelTitle() }}</h3>
                        @if (panelMember(); as pm) {
                        <!-- Beside the button, where there is height to
                             spare: as a fact of its own it pushed the stats
                             off the first screen at 1920x1080. -->
                        <p class="info-species">@if (speciesLine(pm); as line) {<span data-testid="panel-nickname-species">{{ line }}</span> · }<span data-testid="panel-gender">{{ genderLine(pm) }}</span></p>
                        }
                    </div>
                    @if (panelDetails()) {
                    <button type="button" libGameBtn variant="secondary" class="action nickname" (click)="openNickname()">
                        {{ t('story.nickname.action') }}
                    </button>
                    @if (panelMember(); as pm) { @if (fusedWith(pm); as other) {
                    <button type="button" libGameBtn variant="secondary" class="action separate" (click)="separate(pm)">
                        {{ t('story.fusion.menu', { name: nameOf(other) }) }}
                    </button>
                    } }
                    }
                </div>
                @if (panelDetails(); as d) {
                <!-- Who it is, then what hits it hard: two lists on ONE pair
                     of columns (the rows are subgrids), so every value starts
                     at the same place and wraps inside its own column. -->
                <div class="info-facts">
                    <dl class="facts">
                        @if (panelMember(); as pm) {
                        <!-- The forme it enters dungeons in, in words: the art
                             is never the only place the choice shows. -->
                        @if (formeWords(pm); as forme) {
                        <div class="fact" data-testid="panel-forme">
                            <dt>{{ t('story.register.detail.forme') }}</dt><dd>{{ forme }}</dd>
                        </div>
                        }
                        @if (fusionLine(pm); as line) {
                        <div class="fact" data-testid="panel-fusion">
                            <dt>{{ t('story.fusion.label') }}</dt><dd>{{ line }}</dd>
                        </div>
                        }
                        }
                        <!-- Types and matchups (doc 85 §3): a badge beside each
                             word, the badge aria-hidden (app-type-icon's own
                             host), so the line reads as words, factors too. -->
                        <div class="fact" data-matchups="types">
                            <dt>{{ t('story.register.detail.types') }}</dt>
                            <dd>
                                @for (m of d.types; track m.type; let last = $last) {
                                <span class="matchup"><app-type-icon class="matchup-badge" [type]="m.type" /><span>{{ m.words }}@if (!last) {<span class="sep"> · </span>}</span></span>
                                }
                            </dd>
                        </div>
                        <div class="fact" data-testid="panel-ability"><dt>{{ t('story.register.detail.ability') }}</dt><dd>{{ d.ability }}</dd></div>
                        <div class="fact"><dt>{{ t('story.register.detail.iq') }}</dt><dd>{{ d.iq }}</dd></div>
                        <div class="fact"><dt>{{ t('story.register.detail.exp') }}</dt><dd>{{ d.xp }}</dd></div>
                        @if (d.held) {
                        <!-- The effect text is English in every language, so only it says so. -->
                        <div class="fact" data-testid="panel-held"><dt>{{ t('story.register.detail.held') }}</dt><dd><app-item-icon standIn class="held-art" [itemId]="d.held.itemId" />{{ d.held.name }} — <span lang="en">{{ d.held.effect }}</span>@if (d.held.move; as move) {<app-move-box size="compact" [move]="move" [whole]="true" />}</dd></div>
                        }
                        @if (panelMember(); as pm) {
                        @if (art.status(memberPortrait(pm)); as status) {
                        <div class="fact" data-testid="panel-art">
                            <dt>{{ t('story.register.detail.art') }}</dt>
                            <dd><app-species-art-note [status]="status" [subject]="memberPortrait(pm)" /></dd>
                        </div>
                        }
                        }
                    </dl>
                    <dl class="facts info-section">
                        <div class="fact" data-matchups="weak">
                            <dt>{{ t('story.register.detail.weak') }}</dt>
                            <dd>
                                @for (m of d.weak; track m.type; let last = $last) {
                                <span class="matchup"><app-type-icon class="matchup-badge" [type]="m.type" /><span>{{ m.words }}@if (!last) {<span class="sep">, </span>}</span></span>
                                } @empty {
                                <span>{{ t('story.register.detail.nothing') }}</span>
                                }
                            </dd>
                        </div>
                        <div class="fact" data-matchups="resist">
                            <dt>{{ t('story.register.detail.resist') }}</dt>
                            <dd>
                                @for (m of d.resist; track m.type; let last = $last) {
                                <span class="matchup"><app-type-icon class="matchup-badge" [type]="m.type" /><span>{{ m.words }}@if (!last) {<span class="sep">, </span>}</span></span>
                                } @empty {
                                <span>{{ t('story.register.detail.nothing') }}</span>
                                }
                            </dd>
                        </div>
                    </dl>
                </div>
                <!-- The whole Status panel body, the same component the
                     town menu's Status panel shows, under this title. -->
                @if (panelReport(); as report) {
                <app-status-sheet class="info-section" [report]="report" [headingLevel]="4" />
                }
                <section class="info-moves info-section" [attr.aria-labelledby]="movesTitleId">
                <div class="info-head">
                    <h4 class="info-title" [id]="movesTitleId">{{ t('story.party.moves.title') }}</h4>
                    <!-- Reorder (owner 2026-12-04): links only join neighbors,
                         so this is how two moves get next to each other. A
                         toggle: pressed, the list below is the reorder list. -->
                    @if (d.moves.length > 1) {
                    <button
                        #reorderToggle
                        type="button"
                        libGameBtn
                        variant="secondary"
                        class="action reorder-toggle"
                        [attr.aria-pressed]="reordering() !== null"
                        (click)="toggleReorder()">
                        {{ t('story.moves.reorder.toggle') }}
                    </button>
                    }
                </div>
                @if (reordering(); as order) {
                <p class="reorder-hint">{{ t('story.moves.reorder.hint') }}</p>
                <app-move-reorder-list
                    class="detail-reorder"
                    [rows]="reorderRows()"
                    [links]="order.moveLinks"
                    [label]="t('story.moves.reorder.title')"
                    [claimPad]="true"
                    (moved)="onReorderStep($event)"
                    (done)="finishReorder()" />
                } @else {
                <!-- The moves as rows (doc 85 §3), display only: a row says
                     its PP and its rank once (owner 2026-12-23), and the "i"
                     beside it holds the rest. What the row draws is said in
                     words by moveRowAriaLabel, so the row is aria-hidden. -->
                <ul class="detail-moves" data-move-list [appMoveColumns]="d.moves" #columns="appMoveColumns">
                    @for (mv of d.moves; track mv.name) {
                    <li class="detail-move" [attr.data-move]="mv.name">
                        <span class="sr-only">{{ mv.aria }}</span>
                        <app-move-row
                            aria-hidden="true"
                            [name]="mv.name"
                            [type]="mv.type"
                            [category]="mv.category"
                            [power]="mv.power"
                            [pp]="mv.pp"
                            [state]="mv.state"
                            [stateAlert]="mv.state !== ''">
                            <!-- A move's rank (doc 87 §7), in the row's marks. -->
                            @if (columns.ranked()) {
                            <app-move-rank-meter [progress]="mv.rank" />
                            }
                        </app-move-row>
                        <app-move-info-tip [move]="mv.name" [points]="mv.points" [user]="d.moveUser" />
                        <!-- The wiki, open on this move (doc 101 §8, ticket 13). -->
                        <app-wiki-move-button [move]="mv.name" [compact]="true" />
                    </li>
                    } @empty {
                    <li>{{ t('story.register.detail.no-moves') }}</li>
                    }
                </ul>
                }
                </section>
                <p class="detail-footer">{{ d.footer }}</p>
                }
                <button type="button" libGameBtn variant="secondary" class="action back" (click)="closePanel()">
                    {{ t('story.register.panel.back') }}
                </button>
            </div>
            } @case ('give') {
            <div class="panel">
                <h3 class="panel-title">{{ panelTitle() }}</h3>
                <div class="give-picker">
                    @for (entry of bagHeldItems(); track entry.itemId) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action"
                        [attr.aria-label]="giveAria(entry.name)"
                        (click)="give(entry.itemId)">
                        <app-item-icon standIn class="held-art" [itemId]="entry.itemId" />
                        {{ entry.name }} ×{{ entry.qty }}
                    </button>
                    } @empty {
                    <span class="empty-hint">{{ t('story.register.give.empty') }}</span>
                    }
                </div>
                <button type="button" libGameBtn variant="secondary" class="action back" (click)="closePanel()">
                    {{ t('story.register.panel.back') }}
                </button>
            </div>
            } @case ('iq') {
            <!-- IQ skills on and off (owner 2026-12-10, Discord): one toggle
                 per learned skill. The skill's name is the button's name and
                 aria-pressed its state, so the name never changes under a
                 screen reader; the On / Off word repeats the state for the
                 eye, and the effect line describes the button. -->
            <div class="panel">
                <h3 class="panel-title">{{ panelTitle() }}</h3>
                <p class="detail-line">{{ t('story.register.iq.hint') }}</p>
                @if (iqPanelSkills().length > 0) {
                <ul class="iq-skills" [attr.aria-label]="t('story.register.iq.list_label')">
                    @for (skill of iqPanelSkills(); track skill.name; let i = $index) {
                    <li class="iq-skill">
                        <button
                            type="button"
                            libGameBtn
                            variant="secondary"
                            class="action iq-toggle"
                            [attr.aria-pressed]="skill.on"
                            [attr.aria-describedby]="'iq-skill-effect-' + i"
                            (click)="setIqSkillOn(skill.name, !skill.on)">
                            {{ skill.name }}&ngsp;<span class="iq-state" aria-hidden="true">{{
                                t(skill.on ? 'story.register.iq.on' : 'story.register.iq.off')
                            }}</span>
                        </button>
                        <p class="iq-effect" [id]="'iq-skill-effect-' + i">{{ skill.effect }}</p>
                    </li>
                    }
                </ul>
                }
                @if (iqPanelTeaches()) {
                <p class="empty-hint">{{ t('story.register.iq.none') }}</p>
                }
                <button type="button" libGameBtn variant="secondary" class="action back" (click)="closePanel()">
                    {{ t('story.register.panel.back') }}
                </button>
            </div>
            } @default {
            <!-- Filters: every one of them narrows the SAME query. In the
                 BODY, not the header (see the class docblock). A hidden
                 attribute rather than @if so that closing it cannot drop
                 focus mid-tab and so the controls keep their bindings. -->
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
                        [max]="maxLevel"
                        [value]="store.filters().levelMin ?? ''"
                        (change)="onLevelFilter('levelMin', $event)" />
                </label>
                <label class="filter narrow">
                    <span class="filter-label">{{ t('story.register.filter.level_max') }}</span>
                    <input
                        type="number"
                        class="filter-input"
                        min="1"
                        [max]="maxLevel"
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
                <label class="filter check">
                    <input
                        type="checkbox"
                        data-testid="filter-duplicates"
                        [checked]="store.filters().duplicates"
                        (change)="onDuplicatesFilter($event)" />
                    <span class="filter-label">{{ t('story.register.filter.duplicates') }}</span>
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
                <button type="button" libGameBtn variant="secondary" class="action" (click)="clearFilters()">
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
                    libGameBtn variant="secondary" class="action"
                    [attr.aria-label]="
                        t('story.register.prize.claim_aria', { species: prize.species })
                    "
                    (click)="claimPrize(prize)">
                    {{ t('story.register.prize.claim') }}
                </button>
            </div>
            }

            <!-- REBUILT per tab: the loop plus the test destroys the old
                 block and creates a new one. ngGrid owns its own active cell
                 and exposes no way to move it, so a grid that survived the
                 switch would keep its roving tabindex on a cell the filter
                 moved (storage and residents make the identical move). -->
            @for (key of tabKeys; track key) { @if (tab() === key) {
            <div
                class="box-area"
                [class.portrait]="nearDetail()"
                [style.--pmd-icon-row]="grid.cellFill()">
                <div class="box-main">
                    <!-- The box: the PARTY's slots first, then everyone
                         resting, as ONE grid (owner, 2026-10-12). One tab
                         stop, two-dimensional arrows that cross from the
                         party into storage like any other cell, and a window
                         the frame can actually show — measured by the grid
                         and paged by the store (windowFit). The party slots
                         head EVERY page, so they are never a page away.
                         Rows are numbered against the whole box, so a screen
                         reader says "row 9 of 26" on page 3, not "row 1 of 3". -->
                    <ul
                        class="box-grid"
                        ngGrid
                        focusMode="roving"
                        rowWrap="nowrap"
                        colWrap="continuous"
                        #grid="appPmdIconGrid"
                        [appPmdIconGrid]="cells()"
                        [appPmdIconGridPages]="boxPages"
                        [ariaLabel]="t('story.register.box.label')"
                        [appPmdHoverDetail]="hoverDetail()"
                        [hoverDetailDisabled]="menuMemberId() !== null"
                        (windowFit)="onWindowFit($event)">
                        @for (row of grid.rows(); track row.index) {
                        <li class="grid-row" ngGridRow [rowIndex]="row.index">
                            @for (slot of row.cells; track slot.item.key) {
                            @let box = slot.item;
                            <span
                                class="cell"
                                [class.party]="box.partySlot >= 0"
                                [class.homeless]="!!box.member && homeNeeded(box.member) !== null"
                                ngGridCell
                                [colIndex]="slot.column">
                                @if (box.member; as member) {
                                <button
                                    type="button"
                                    class="icon"
                                    ngGridCellWidget
                                    [class.pmd-cursor-active]="cursorCell()?.key === box.key"
                                    [attr.data-member-id]="member.id"
                                    [attr.aria-label]="cellAria(member)"
                                    [attr.aria-haspopup]="selectMode() ? null : 'menu'"
                                    [attr.aria-expanded]="selectMode() ? null : menuMemberId() === member.id"
                                    [attr.aria-pressed]="pressedState(member)"
                                    [attr.aria-disabled]="selectMode() && isUnmarkable(member) ? 'true' : null"
                                    (focus)="pointAt(box, grid, slot.index)"
                                    (pointerenter)="hoverAt($event, box, grid, slot.index)"
                                    (click)="pressCell(member, $event)">
                                    <app-pokemon-icon
                                        [portraitUrl]="art.url(memberPortrait(member)) ?? undefined"
                                        [level]="member.level"
                                        [shiny]="member.shiny === true"
                                        [held]="heldState(member)"
                                        [heldItem]="member.heldItem ?? null"
                                        [registered]="member.registered === true"
                                        [favorite]="member.favorite === true"
                                        [copies]="copiesOf(member)"
                                        [slot]="member.partySlot >= 0 ? slotLabel(member.partySlot) : ''"
                                        [selected]="isSelected(member.id)"
                                        [anchored]="selectMode() && isPermanent(member)" />
                                </button>
                                } @else {
                                <!-- An open party slot: a cell like any
                                     other, so the party's cells and the page
                                     size never change with who is in it, and
                                     its press says how to fill it. -->
                                <button
                                    type="button"
                                    class="icon open-slot"
                                    ngGridCellWidget
                                    [class.pmd-cursor-active]="cursorCell()?.key === box.key"
                                    [attr.aria-label]="openSlotAria(box.partySlot)"
                                    (focus)="pointAt(box, grid, slot.index)"
                                    (pointerenter)="hoverAt($event, box, grid, slot.index)"
                                    (click)="pressOpenSlot()">
                                    <span class="slot-word" aria-hidden="true">{{
                                        slotLabel(box.partySlot)
                                    }}</span>
                                </button>
                                }
                            </span>
                            }
                        </li>
                        } @empty {
                        <li class="grid-row" ngGridRow>
                            <span class="cell empty" ngGridCell>{{ t('story.register.empty') }}</span>
                        </li>
                        }
                    </ul>
                    <!-- Storage came back empty (a filter matched nobody) while
                         the party's cells still stand: said under them, OUT of
                         the grid's flow, so it is neither a cell to arrow onto
                         nor a line the window has to be measured around. -->
                    @if (boxEmpty() && !nearDetail()) {
                    <p class="box-empty">{{ emptyLine() }}</p>
                    }
                </div>
                <!-- In portrait the pane comes up under the party's row, onto
                     the place that line floats over, so there it is a line of
                     its own between the two, lifted with the pane. -->
                @if (boxEmpty() && nearDetail()) {
                <p class="box-empty" [style.--pmd-box-unused-rows]="unusedRows(grid)">{{ emptyLine() }}</p>
                }

                <!-- The cursor's Pokémon, and only the cursor's. role="note",
                     not a live region: the focused cell already announced
                     itself, and a region that spoke on every arrow press
                     would be the torrent doc 29 §4 rules out. Beside the box
                     on a wide screen, under it on a portrait phone, where
                     the footer is a phone's length away. -->
                <!-- Lifted by the rows the page left empty, in portrait. Bound
                     HERE, after the grid: an element before it would read
                     the grid's rows before its required input is set. -->
                <section
                    class="detail"
                    role="note"
                    [attr.aria-label]="t('story.register.detail.label')"
                    [style.--pmd-box-unused-rows]="nearDetail() ? unusedRows(grid) : 0">
                    @if (cursorMember(); as m) {
                    <div class="detail-head">
                        <span class="detail-portrait" aria-hidden="true">
                            @if (art.url(memberPortrait(m)); as url) {
                            <img [src]="url" alt="" />
                            } @else { ? }
                        </span>
                        <div class="detail-name">
                            <h3 class="detail-title" appAutoScrollLine>
                                @if (m.shiny) {✨ }{{ nameOf(m) }}
                            </h3>
                            @if (speciesLine(m); as line) {
                            <p class="detail-row" appAutoScrollLine data-testid="nickname-species">{{ line }}</p>
                            }
                            <div class="detail-level">
                                <p class="detail-row" appAutoScrollLine>
                                    {{ t('common_units.level', { level: m.level }) }} · {{ slotWords(m.partySlot) }}
                                </p>
                                @if (store.filters().duplicates) {
                                <!-- On the level's line, so turning the filter on adds no
                                     height: wide, the rows below have none to give (they
                                     clip), and in portrait the box is measured against
                                     this pane's. A party member with no copy says 1. -->
                                <p class="detail-row copies-row" data-testid="copies">
                                    <span class="detail-key">{{ t('story.register.detail.copies') }}</span>{{ copiesOf(m) }}
                                </p>
                                }
                            </div>
                            @if (hasOriginMark(m)) {
                            <!-- From another game: words, the icon beside them decoration. -->
                            <app-register-origin-badge class="detail-origin" data-testid="origin-mark" [origin]="m.origin" />
                            }
                        </div>
                    </div>
                    @if (arrivedLine(m); as line) {
                    <p class="detail-row" appAutoScrollLine data-testid="arrived-as">{{ line }}</p>
                    }
                    @if (fusionLine(m); as line) {
                    <p class="detail-row" appAutoScrollLine data-testid="fusion">{{ line }}</p>
                    }
                    <p class="detail-row" appAutoScrollLine>
                        <span class="detail-key">{{ t('story.register.detail.types') }}</span>{{ typesOf(m) }}
                    </p>
                    <p class="detail-row" appAutoScrollLine>
                        <span class="detail-key">{{ t('story.register.detail.ability') }}</span>{{ abilityOf(m) }}
                    </p>
                    <p class="detail-row held-row" appAutoScrollLine>
                        <span class="detail-key">{{ t('story.register.detail.held') }}</span>
                        @if (m.heldItem; as held) {
                        <app-item-icon standIn class="held-art" [itemId]="held" />{{ itemName(held) }}@if (isHeldStuck(m)) {
                        <span class="sticky-mark">🔒 {{ t('story.bag.sticky.marker') }}</span>
                        }
                        } @else {
                        {{ t('story.register.detail.nothing') }}
                        }
                    </p>
                    <p class="detail-row" appAutoScrollLine>
                        <app-registered-seal class="seal" [registered]="m.registered === true" />
                        {{ registerLine(m) }}
                    </p>
                    <!-- Read-only status, not a control: a labelled row like
                         Type and Ability, its value drawn as the note's chip. -->
                    <p class="detail-row" appAutoScrollLine>
                        <span class="detail-key">{{ t('story.register.detail.art') }}</span>
                        <app-species-art-note [status]="art.status(memberPortrait(m))" [subject]="memberPortrait(m)" />
                    </p>
                    <!-- The Status panel's own stats (the shared sheet over
                         describeStatus), for anyone the cursor is on, party
                         or storage: vitamins and IQ included, each vitamin
                         said in words. Six lines whoever it is, so the box
                         measured above never changes height under it. -->
                    @if (cursorReport(); as report) {
                    <app-status-sheet class="detail-stats" part="stats" [report]="report" />
                    }
                    @if (townLook()?.id === m.id) {
                    <p class="detail-row town-look" appAutoScrollLine data-testid="town-look">
                        {{ t('story.register.detail.town_look') }}
                    </p>
                    }
                    @if (homeNeeded(m); as camp) {
                    <p class="detail-row needs-home" appAutoScrollLine data-testid="needs-home">
                        🏕 {{ needsHomeLine(camp) }}
                    </p>
                    }
                    } @else if (cursorCell(); as open) {
                    <h3 class="detail-title">{{ openSlotAria(open.partySlot) }}</h3>
                    <p class="detail-row">{{ t('story.register.party.open_hint') }}</p>
                    } @else {
                    <p class="detail-row">{{ t('story.register.detail.hint') }}</p>
                    }
                </section>
            </div>
            } }
            }}
            }
            </div>

            <!-- The cell's five actions, anchored to the cell that opened
                 them. Declared ONCE, outside the @switch, and not per cell:
                 one menu that is told which Pokémon it is about — and it
                 survives a sub-panel opening under it, which is what lets
                 Info close the menu and switch the body in one gesture. -->
            <app-pmd-row-menu
                [items]="rowMenuItems()"
                [heading]="rowMenuHeading()"
                (chosen)="onRowAction($event)"
                (closed)="menuMemberId.set(null)" />

            <!-- One footer block, projected as a whole: content inside an
                 @if cannot reach a projection slot, so the notice toggles
                 with a class instead of a structural branch.

                 The rail (▲ / Page 1 / 7 / ▼) is HERE rather than under the
                 box on purpose: the box is one tab stop, so the next Tab out
                 of it has to reach the footer, and the rail is the first
                 thing in it. Its own live region announces the page. The
                 box grid is the pane's page owner, so LT/RT and PgUp/PgDn
                 need nothing on the rail. -->
            <div class="footer" pmdDialogFooter>
                @if (panel() === 'list' && page() === null) {
                <app-pmd-cursor-rail [list]="rail" />
                }
                <div class="pager">
                    @if (panel() === 'list' && page() === null) {
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action select-toggle"
                        [attr.aria-pressed]="selectMode()"
                        (click)="toggleSelectMode()">
                        {{ t('story.register.free.select') }}
                    </button>
                    <!-- Only in select mode, where marks exist: outside it
                         this was a "Set free (0)" nobody could press, which
                         players read as release being broken. One Pokémon
                         is set free from its own cell's menu. -->
                    @if (selectMode()) {
                    <!-- The storage page in front of the player, in one
                         press (doc 93 §5.3 item 5): a press on a page whose
                         every markable Pokémon is marked takes the marks
                         back off, and the label says which it will do. -->
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action select-page"
                        (click)="toggleSelectPage()">
                        {{ t(pageMarked() ? 'story.register.free.unselect_page' : 'story.register.free.select_page') }}
                    </button>
                    <!-- Show duplicates, then select or unmark every spare
                         one, on every page of the view (#7371). -->
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action select-duplicates"
                        (click)="pressDuplicates()">
                        {{ duplicatesLabel() }}
                    </button>
                    <button
                        type="button"
                        libGameBtn variant="secondary" class="action free"
                        [disabled]="selected().size === 0"
                        (click)="setFree()">
                        {{ t('story.register.free.button_count', { count: selected().size }) }}
                    </button>
                    }
                    }
                </div>

                <p class="live sr-only" role="status" aria-live="polite">{{ announcement() }}</p>
                <p class="notice" role="status" [class.empty]="!registryNotice() && !notice()">
                    {{ registryNotice() || notice() }}
                </p>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            /* One cell size for the whole dialog, so the arithmetic below and
               the grid's measurement cannot drift apart. --ui-font-scale is
               1 in a CDK pane (screen space); stating it keeps the cell the
               same physical size if this is ever mounted in the overlay.
               48, not residents' 44: the face carries four corner markers
               and a level, and 44 left the portrait under them 26px wide. */
            app-pmd-dialog-frame {
                --pmd-icon-cell: max(var(--ui-icon-grid-min, 44px), calc(48px * var(--ui-chrome, 1)));
                --pmd-icon-gap: var(--ui-space-2, 4px);
            }

            /* The whole header, as two wrapping rows. Every child states
               margin: 0 and the gap does the spacing, because a stack of
               per-element bottom margins is exactly how this header grew to
               five lines without anyone deciding it should. */
            .board-head {
                display: flex;
                flex-direction: column;
                gap: calc(3px * var(--ui-chrome, 1));
            }

            .head-row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: calc(3px * var(--ui-chrome, 1)) calc(10px * var(--ui-chrome, 1));
                min-width: 0;
            }

            /* The rank, the count, Filters and the hint are four text sizes:
               they share a baseline, and the rank badge and the button are
               centered on their own words. */
            .status-row {
                align-items: baseline;
            }

            .title {
                margin: 0;
            }

            .tabs {
                display: block;
            }

            /* A phone held upright (the frame's fill, taller than wide): the
               six tabs have the screen's width to themselves and stand
               three over three, each line filled evenly, never one alone on a
               line. Where three would break a word (large text), one a line. */
            @media (orientation: portrait) and (max-width: 500px) {
                .tabs {
                    --pmd-tab-flex: 1 1 clamp(30%, calc((17em - 100%) * 999), 100%);
                }
            }

            /* Passes the body's leftover height straight through to the box,
               which measures its window against it. */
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
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            .cap-meter {
                margin: 0;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-info);
            }

            .cap-meter.near {
                color: var(--pmd-warn);
            }

            .cap-meter.full {
                color: #ffab91;
            }

            .cap-hint {
                margin-left: var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            .guest-note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                color: var(--pmd-warn);
            }

            .town-look-note {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: var(--pmd-info);
            }

            /* Wraps rather than truncates (1.4.4). */
            .hint {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                opacity: 0.7;
            }

            /* Lit while any filter is narrowing the box, so a collapsed
               panel can't quietly hide half the roster. */
            .filter-toggle.on {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .filters {
                display: flex;
                flex-wrap: wrap;
                align-items: flex-end;
                gap: var(--ui-space-2) var(--ui-space-4);
                margin-bottom: var(--ui-space-4);
                padding-bottom: var(--ui-space-3);
                border-bottom: 1px solid rgba(255, 255, 255, 0.15);
            }

            /* The display: flex above outranks the UA's [hidden] rule, so the
               attribute needs saying again or a "closed" panel stays open. */
            .filters[hidden] {
                display: none;
            }

            .filter {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-1);
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            .filter.check {
                flex-direction: row;
                align-items: center;
                gap: var(--ui-space-2);
            }

            .filter.narrow .filter-input {
                width: 4em;
            }

            .filter-label {
                opacity: 0.7;
                text-transform: uppercase;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
            }

            .filter-input {
                font-family: inherit;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                background: rgba(0, 0, 0, 0.35);
                color: white;
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: calc(3px * var(--ui-chrome, 1));
                padding: var(--ui-space-3);
            }

            .prize {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
                background: rgba(255, 215, 0, 0.08);
                border: 1px solid rgba(255, 215, 0, 0.4);
                border-radius: var(--ui-radius-sm);
                padding: calc(5px * var(--ui-chrome, 1)) var(--ui-space-4);
                margin-bottom: var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            .prize-text {
                flex: 1;
            }

            /* The box and its detail pane: side by side on a wide screen,
               stacked on a portrait phone (PmdPointerMediaService's
               portraitDetail, the rule storage and residents follow). */
            .box-area {
                display: flex;
                flex: 1 1 auto;
                min-height: 0;
                gap: calc(10px * var(--ui-chrome, 1));
            }

            .box-area.portrait {
                flex-direction: column;
                gap: var(--ui-space-3);
            }

            /* The box and, over it, the note an empty storage page gets. A
               flex column, because the grid host-binds flex: 1 1 0 and
               min-height: 0 (the directive), so its measured box is what the
               area has, not what its cells add up to. */
            .box-main {
                position: relative;
                display: flex;
                flex-direction: column;
                flex: 1 1 0;
                min-width: 0;
                min-height: 0;
            }

            .box-grid {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            /* Under the party's row, absolutely: in the flow it would be a
               line the window is measured around, and it comes and goes. */
            .box-empty {
                position: absolute;
                /* The party row's height: the cell as the grid filled it,
                   which box-main carries for it (a sibling cannot read the
                   grid's own --pmd-icon-fill). */
                top: calc(var(--pmd-icon-row, var(--pmd-icon-cell)) + 2 * var(--pmd-icon-gap));
                left: 0;
                right: 0;
                margin: 0;
                color: rgba(255, 255, 255, 0.75);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.2;
            }

            .cell.empty {
                color: rgba(255, 255, 255, 0.75);
                line-height: 1.2;
            }

            /* 48 authored px against WCAG 2.2 AA's 24 CSS-px minimum (2.5.8).
               No padding of its own: the styles.scss --lib-game-ring-clearance
               floor applies, so the inset focus ring has its band. */
            .icon {
                display: block;
                box-sizing: border-box;
                width: 100%;
                height: 100%;
                background: var(--pmd-card-fill);
                border: 1px solid var(--pmd-card-edge);
                border-radius: var(--ui-radius-sm);
                color: inherit;
                font: inherit;
                cursor: pointer;
            }

            .icon:hover {
                background: rgba(255, 255, 255, 0.18);
            }

            /* The party's cells: a DOUBLE frame, a different line from every
               box cell's single one, and the LEAD / P1 word on the face — so
               the party reads without its gold. Border-box inside the fixed
               cell, so the frame costs the grid's arithmetic nothing. */
            .cell.party .icon {
                border: 3px double var(--pmd-gold);
            }

            .cell.party .icon.pmd-cursor-active {
                border-color: var(--pmd-cursor-edge);
            }

            /* An open party slot: the frame and its slot word, nothing else. */
            .icon.open-slot {
                display: flex;
                align-items: center;
                justify-content: center;
                background: transparent;
            }

            .slot-word {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.2;
                letter-spacing: 0.04em;
                color: var(--pmd-info);
            }

            /* The cursor cell, so the detail pane's subject is visible at a
               glance — alongside the focus ring, never instead of it. */
            .icon.pmd-cursor-active {
                background: var(--pmd-cursor-fill);
                border-color: var(--pmd-cursor-edge);
            }

            /* One select mode can never mark: the ⚓ on the face and the words in
               its name carry the refusal; the dimming is the third signal. */
            .icon[aria-disabled='true'] {
                opacity: 0.6;
                cursor: not-allowed;
            }

            /* Needs a home (doc 65): the portrait greys out. Not the only
               signal — the cell's name says it, the detail pane names the
               camp, and the menu's Join and Lead carry the reason. */
            .cell.homeless app-pokemon-icon {
                filter: grayscale(1);
                opacity: 0.7;
            }

            .needs-home {
                color: var(--pmd-text-warn, #ffd27a);
            }

            /* The detail pane. Wide: a column beside the box, wrapping, with
               no height of its own to keep. Portrait: under the box, and
               every line one line (appAutoScrollLine pans a long one), so
               the box above it is measured against the same leftover height
               whichever Pokémon the cursor is on. */
            .detail {
                display: flex;
                flex-direction: column;
                gap: calc(3px * var(--ui-chrome, 1));
                flex: 0 0 calc(210px * var(--ui-font-scale, 1));
                min-width: 0;
                min-height: 0;
                overflow: hidden;
                padding-left: calc(10px * var(--ui-chrome, 1));
                border-left: 1px solid var(--pmd-divider);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            /* Lifted exactly as the pane is, below. */
            .box-area.portrait .box-empty {
                position: relative;
                flex: 0 0 auto;
                top: calc(
                    -1 * var(--pmd-box-unused-rows, 0) *
                        (var(--pmd-icon-row, var(--pmd-icon-cell)) + var(--pmd-icon-gap))
                );
            }

            .box-area.portrait .detail {
                flex: 0 0 auto;
                padding: var(--ui-space-3) 0 0;
                border-left: 0;
                border-top: 1px solid var(--pmd-divider);
                /* Up against the box's last row (hub UI audit 2026-11-06: a
                   short roster left ~200px between the box and the details
                   on a 390x844 phone). The box keeps the whole height it
                   measured its window in, so the pane is moved by the rows
                   that page did not fill, never resized: a relative offset
                   changes nothing the grid measures, and a full page moves
                   it by nothing. What is left under the pane is the space
                   the rows would have taken. */
                position: relative;
                top: calc(
                    -1 * var(--pmd-box-unused-rows, 0) *
                        (var(--pmd-icon-row, var(--pmd-icon-cell)) + var(--pmd-icon-gap))
                );
            }

            .box-area.portrait .detail-row,
            .box-area.portrait .detail-title,
            .box-area.portrait .detail-stats {
                white-space: nowrap;
            }

            .detail-head {
                display: flex;
                align-items: center;
                gap: var(--ui-space-4);
            }

            .detail-portrait {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                flex: 0 0 auto;
                width: calc(40px * var(--ui-font-scale, 1));
                height: calc(40px * var(--ui-font-scale, 1));
                border: 1px solid rgba(255, 255, 255, 0.25);
                border-radius: var(--ui-radius-sm);
                background: rgba(0, 0, 0, 0.25);
                image-rendering: pixelated;
            }

            .detail-portrait img {
                width: 100%;
                height: 100%;
                object-fit: contain;
            }

            .detail-name {
                min-width: 0;
            }

            .detail-level {
                display: flex;
                align-items: baseline;
                gap: calc(10px * var(--ui-chrome, 1));
            }

            .copies-row {
                flex: none;
                white-space: nowrap;
            }

            .copies-row .detail-key {
                min-width: 0;
            }

            .detail-origin {
                margin-top: calc(2px * var(--ui-chrome, 1));
            }

            /* Not UI_FONT_LINE_HEIGHT: the name can carry ✨, a glyph
               Pokemon-MD lacks, so the fallback face lays it out. */
            .detail-title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.25;
                color: var(--pmd-gold-bright);
            }

            .detail-row {
                margin: 0;
                min-width: 0;
            }

            .detail-key {
                display: inline-block;
                min-width: 4.5em;
                margin-right: var(--ui-space-2);
                color: var(--pmd-info);
                text-transform: uppercase;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
            }

            .detail .seal {
                margin-right: var(--ui-space-2);
                vertical-align: middle;
            }

            .detail-stats {
                margin-top: calc(3px * var(--ui-chrome, 1));
            }

            .sticky-mark {
                margin-left: var(--ui-space-2);
                letter-spacing: 0.04em;
            }

            /* The two sub-panels replace the box rather than growing out of
               a cell, which is what keeps every cell one measured size. */
            .panel {
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            .panel-title {
                margin: 0 0 var(--ui-space-3);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.2;
                color: var(--pmd-gold-bright);
            }

            .back {
                margin-top: var(--ui-space-4);
            }

            .detail-line {
                margin: 0 0 var(--ui-space-2);
            }

            /* Info: one text size for the facts, the sheet and the moves,
               one gap between rows (--ui-space-1) and one
               between sections (--ui-space-3 each side of the hairline: the
               --ui-space-5 the sheet puts between its own blocks). Tight
               enough that the stats are on the first screen at 1920x1080
               (owner, 2026-12-23). */
            .info {
                align-items: stretch;
                gap: var(--ui-space-3);
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                line-height: 1.3;
            }

            .info p,
            .info .panel-title {
                margin: 0;
            }

            .info .action {
                font-size: inherit;
            }

            .info .back {
                align-self: flex-start;
                margin-top: 0;
            }

            /* Everything after the first is set off by a hairline. */
            .info-section {
                border-top: 1px solid rgba(255, 255, 255, 0.14);
                padding-top: var(--ui-space-3);
            }

            /* A title and the button that acts on what it names. Wraps, so a
               long name on a phone puts the button under it. */
            .info-head {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-5);
            }

            .info-name {
                min-width: 0;
                overflow-wrap: anywhere;
            }

            /* The sheet's own section title (.block-title), for the moves. */
            .info-title {
                margin: 0;
                font-size: 1.08em;
                font-weight: inherit;
                line-height: 1.15;
                color: var(--pmd-gold-bright);
            }

            .info-moves {
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
            }

            /* The label column is as wide as the longest label in the
               player's language, and never more than two fifths. */
            .info-facts {
                display: grid;
                grid-template-columns: fit-content(40%) minmax(0, 1fr);
                gap: var(--ui-space-3) var(--ui-space-5);
            }

            .facts,
            .fact {
                display: grid;
                grid-template-columns: subgrid;
                grid-column: 1 / -1;
            }

            .facts {
                row-gap: var(--ui-space-1);
                margin: 0;
            }

            .fact {
                align-items: baseline;
            }

            .fact dt {
                color: var(--pmd-info);
                text-transform: uppercase;
                font-size: max(var(--ui-text-floor, 0px), 0.9em);
            }

            .fact dd {
                min-width: 0;
                margin: 0;
                overflow-wrap: anywhere;
            }

            /* As wide as four rows need to read as a table, no wider. */
            .detail-moves {
                list-style: none;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-2);
                margin: 0;
                padding: 0;
                width: min(100%, 26em);
            }

            /* The reorder list stands where the plain one did, as wide. */
            .detail-reorder {
                width: min(100%, 26em);
            }

            /* The stat tiles' own ground, so the panel's two tables match. */
            .detail-move {
                --move-row-wrap: wrap;
                --move-row-name-space: normal;
                display: flex;
                /* The "i" and the wiki go under a row that has no room for
                   them, in every row alike. */
                flex-wrap: wrap;
                align-items: center;
                gap: var(--ui-space-2);
                padding: var(--ui-space-1) var(--ui-space-2) var(--ui-space-1) var(--ui-space-3);
                border-radius: 4px;
                background: rgba(255, 255, 255, 0.06);
            }

            .detail-move app-move-info-tip {
                margin-inline-start: auto;
            }

            /* A type badge beside its word on the Types, Weak to and
               Resists lines; the words wrap between entries, never inside.
               The words are the baseline (the badge only centers on them),
               so the label beside them stands on the same line. */
            /* The separator rides inside the words' span, so a comma sits on
               their baseline rather than alone after the badge's box; the
               space it carries ends the flex item, so the margin is the gap. */
            .matchup {
                display: inline-flex;
                align-items: baseline;
                gap: 0.25em;
                margin-right: 0.3em;
                white-space: nowrap;
            }

            .matchup-badge {
                --type-icon-size: 1.1em;
                align-self: center;
            }

            /* A held item's picture beside its name (the pane, Info, the give
               picker). The negative margins leave the line box to the text,
               so a row is as tall with a picture as without one. */
            .held-art {
                display: inline-flex;
                flex: none;
                width: 1.2em;
                height: 1.2em;
                margin-block: -0.5em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }

            /* The pane's rows give way when it is full (they clip, so a flex
               column may shrink them), which would cut the picture's foot
               off. This one keeps its line, holding something or not, so the
               pane reads the same for every Pokémon. */
            .held-row {
                flex-shrink: 0;
            }

            .detail-footer {
                opacity: 0.6;
            }

            .give-picker {
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2);
                padding-top: var(--ui-space-3);
                align-items: center;
            }

            .empty-hint {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.6;
            }

            .iq-skills {
                list-style: none;
                margin: 0;
                padding: var(--ui-space-3) 0;
                display: flex;
                flex-direction: column;
                gap: var(--ui-space-3);
            }

            .iq-skill {
                display: flex;
                flex-wrap: wrap;
                align-items: baseline;
                gap: var(--ui-space-1) var(--ui-space-4);
            }

            .iq-toggle {
                flex: none;
                min-width: 12em;
                text-align: left;
            }

            .iq-state {
                float: right;
                margin-left: var(--ui-space-4);
            }

            .iq-effect {
                flex: 1 1 14em;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
            }

            /* 24px minimum box (2.5.8 Target Size). The explicit line-height
               is required in screen space, where line-height: normal is
               re-resolved and re-rounded at every used font size. */
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                padding: var(--ui-space-3) calc(10px * var(--ui-chrome, 1));
                min-height: var(--ui-target-min, 24px);
            }

            /* The page rail and the buttons share a row where they fit, as
               in the frame's own footer; the notice has one to itself. */
            .footer {
                display: flex;
                flex-flow: row wrap;
                align-items: center;
                gap: var(--ui-space-2) var(--ui-space-4);
                flex: 0 0 auto;
                /* No rule of its own above it: the frame's foot band draws
                   the divider and the padding (a second hr here doubled it). */
            }

            .footer > app-pmd-cursor-rail {
                flex: 1000 1 auto;
            }

            .footer > .notice {
                flex: 1 0 100%;
            }

            /* Wraps, so on a portrait phone the controls stack instead of
               overflowing the frame — the foot is capped like the head and
               overflow: clip there would take Close off the dialog. */
            .pager {
                display: flex;
                flex: 1 1 auto;
                flex-wrap: wrap;
                align-items: center;
                justify-content: flex-end;
                gap: var(--ui-space-2) var(--ui-space-4);
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
            }

            /* A narrow window gets a finger's height whatever points at it:
               --ui-target-min is 44 only on a coarse pointer. */
            @media (max-width: 500px) {
                .pager .action {
                    min-height: calc(44 * var(--ui-real-px, 1px));
                }
            }

            /* Pressed is said by aria-pressed and SHOWN by the frame and the
               ✓ on every marked cell; the gold is the third cue. */
            .select-toggle[aria-pressed='true'] {
                border-color: var(--pmd-gold-bright);
                color: var(--pmd-gold-bright);
            }

            .free {
                color: #ffab91;
            }

            .notice {
                margin: var(--ui-space-2) 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                color: #ffab91;
            }

            /* Collapsed while empty, not reserved: the line arrives with its
               notice, which is always the player's own action answering. */
            .notice.empty {
                display: none;
            }
        `,
    ],
})

export class TeamManagementDialogComponent {
    protected readonly t = injectText();
    private readonly save = inject(SaveService);
    private readonly heldItems = inject(HeldItemService);
    private readonly fusion = inject(FusionService);
    private readonly carriedEgg = inject(CARRIED_EGG);
    private readonly grants = inject(ItemGrantService);
    private readonly clock = inject(ServerClock);
    private readonly sync = inject(SyncService);
    private readonly registry = inject(RegistryService);
    private readonly auth = inject(PmdAuthService);
    /** False in the community build: the Guild Register is the server's. */
    protected readonly online = inject(ONLINE_FEATURES);
    private readonly dialogs = inject(DialogService);
    private readonly session = inject(PartySessionService);
    private readonly portraits = inject(PortraitLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly crashReports = inject(CrashReportService);
    private readonly minecraft = inject(MinecraftTransferService);

    /** Absent while a sub-panel is showing — the box is not rendered then. */
    private readonly boxGrid = viewChild<PmdIconGridDirective<BoxCell>>('grid');

    /**
     * Tall and narrow: the detail pane goes UNDER the box instead of beside
     * it (`PmdPointerMediaService.portraitDetail`, storage's rule).
     */
    protected readonly nearDetail = inject(PmdPointerMediaService).portraitDetail;

    /**
     * Rows of the measured window this page leaves empty (a roster shorter
     * than a page, or its last page): what the portrait detail pane is
     * lifted by, so it follows the box's last row. None while the filters are
     * open: they leave the box less than the window it reports (no height at
     * all at 360x640), and the lift put the pane over Sort and Clear.
     */
    protected unusedRows(grid: PmdIconGridDirective<BoxCell>): number {
        if (this.filtersOpen()) return 0;
        return Math.max(0, grid.rowsPerPage() - grid.rows().length);
    }

    protected readonly maxLevel = MAX_LEVEL;
    /**
     * The box's filters, also used to rebuild the grid on a change.
     * Favorites last, so the three seal tabs keep the places players know.
     */
    protected readonly tabKeys = ['any', 'registered', 'unregistered', 'favorites'] as const;

    /** The Pokémon that can still be registered: the tab's number, and a line on the card of each. */
    private readonly openReceipts = inject(OpenReceiptsService);

    /** Labels resolved once: the strip prints strings, not keys. */
    private readonly fixedTabs: readonly PmdTab<BoardTab>[] = this.tabKeys.map(key => ({ key, label: this.tabLabel(key) }));
    private readonly registerTab: PmdTab<BoardTab> = { key: 'to-register', label: this.t('story.register.list.tab') };
    private readonly travelTab: PmdTab<BoardTab> = { key: 'travel', label: this.t('transfer.pane.tab') };
    protected readonly tabs = computed<readonly PmdTab<BoardTab>[]>(() => {
        if (!BALANCE.recruitReceipts) return [...this.fixedTabs, this.travelTab];
        const open = this.openReceipts.choices().length;
        return [...this.fixedTabs, open > 0 ? { ...this.registerTab, badge: open } : this.registerTab, this.travelTab];
    });

    /** The page up in place of the box, or null for the box. */
    protected readonly page = signal<BoardPage | null>(null);
    /** The strip's selected tab: the page, or the box's filter. */
    protected readonly stripTab = computed<BoardTab>(() => this.page() ?? this.tab());

    /**
     * The first answer about Minecraft travel, asked when the travel tab
     * first opens. The pane lists Minecraft's Pokémon (and offers the
     * brobot · Minecraft filter) only while it says travel is available,
     * linked or not, so a server without it, a signed-out player and a
     * failed read all get brobot's list alone, never a Minecraft line that
     * can only say "unavailable".
     */
    private readonly minecraftState = signal<MinecraftListState | null>(null);
    private minecraftAsked = false;
    protected readonly minecraftShown = computed(() => {
        const state = this.minecraftState();
        return state?.kind === 'linked' || state?.kind === 'unlinked' ? state : null;
    });
    protected readonly types = filterableTypes();
    protected readonly origins = [
        'quiz',
        'partner',
        'wild',
        'boss',
        'raid',
        'brobot',
        'minecraft',
        'unfiled',
    ] as const;
    protected readonly sortOptions: readonly RosterSort[] = [
        'registered-first',
        'recruited-desc',
        'recruited-asc',
        'level-desc',
        'level-asc',
        'species-asc',
        'dex-asc',
    ];

    /**
     * The box's STORAGE: the roster's storage shelf, paged straight out of
     * RxDB. The party is not in it — its cells head every page of the grid
     * (`cells`) — so "clear filters" returns here rather than to the whole
     * roster, and no filter can hide the party.
     */
    protected readonly store = new RosterQueryStore(query => this.save.queryRoster(query), {
        shelf: 'storage',
    });

    /** The party, leader first, then each slot in order; null until loaded. */
    private readonly party = signal<readonly PmdRosterEntry[] | null>(null);

    /**
     * The party's cells: `PARTY_CELLS` of them, an open slot for each one
     * nobody fills. None before the party has loaded — an "open" leader
     * slot for one frame would be a false statement.
     */
    private readonly partyCells = computed<readonly BoxCell[]>(() => {
        const party = this.party();
        if (!party) return [];
        return Array.from({ length: Math.max(PARTY_CELLS, party.length) }, (_, i) => {
            const member = party[i] ?? null;
            return member
                ? { key: member.id, member, partySlot: member.partySlot }
                : { key: `open-party-slot-${i}`, member: null, partySlot: i };
        });
    });

    /** The page the grid draws: the party's cells, then the storage page. */
    protected readonly cells = computed<readonly BoxCell[]>(() => [
        ...this.partyCells(),
        ...this.rows().map(member => ({ key: member.id, member, partySlot: -1 })),
    ]);

    /**
     * A tab or filter narrowed storage to nobody, while the party's cells
     * still stand. Only then: an unfiltered box whose storage is simply
     * empty (a new save, everyone in the party) is not "no match" — the
     * party is right there on the page (owner review, 2026-11-04).
     *
     * Not "and nothing is loading": in portrait the line takes height, the
     * grid measures a smaller window and reloads, and a line that left for the
     * reload would give the height back and measure again, for ever.
     */
    protected readonly boxEmpty = computed(
        () =>
            this.partyCells().length > 0 &&
            this.rows().length === 0 &&
            this.filterCount() > 0 &&
            // Which line to say is not known until the roster is counted.
            (!this.store.filters().duplicates || this.rosterCopies() !== null),
    );

    /**
     * The whole roster counted, while the Duplicates filter is on: the
     * party's own counts (`store.copies` covers only the storage page), and
     * whether storage holds any duplicate at all. Null while it is off, and
     * until the first count lands.
     */
    private readonly rosterCopies = signal<{
        counts: ReadonlyMap<string, number>;
        inStorage: boolean;
    } | null>(null);

    /**
     * How many of this Pokémon the whole roster holds, itself included: the
     * cell's ×N, its name and the pane's Copies row. Null with the filter off.
     */
    protected copiesOf(member: PmdRosterEntry): number | null {
        if (!this.store.filters().duplicates) return null;
        return (
            this.store.copies().get(member.id) ??
            this.rosterCopies()?.counts.get(duplicateKey(member)) ??
            null
        );
    }

    /** Why the storage page is empty, in the most particular words that are true. */
    protected emptyLine(): string {
        const duplicates = this.store.filters().duplicates;
        if (duplicates && this.rosterCopies()?.inStorage === false) {
            return this.t('story.register.empty_duplicates');
        }
        // "No favorites yet" would be false when there are some, none of them duplicates.
        if (this.tab() === 'favorites' && !duplicates) return this.t('story.register.empty_favorites');
        return this.t('story.register.empty');
    }

    /** Each species' portrait (a missing one is a "?") and art status. */
    protected readonly art = new SpeciesArtCache(this.portraits);
    protected readonly tab = computed<TeamTab>(() => {
        const filters = this.store.filters();
        return filters.favorite === true ? 'favorites' : filters.registered;
    });
    /** A tab about the guild seal, which only the server can give. */
    protected readonly sealTab = computed(() => {
        const tab = this.tab();
        return tab === 'registered' || tab === 'unregistered';
    });
    protected readonly notice = signal('');
    /**
     * What the register is actually doing, in that order of usefulness.
     *
     * A bare "could not sync (HTTP 429)" told the player a number they could
     * not act on and hid the only two facts they could: how much is still
     * waiting, and when it will be tried again. So the queue state speaks
     * first and the HTTP failure is the fallback for when there is nothing
     * queued to describe. A banned or frozen account comes before both: the
     * queue's line would promise a seal the next sync cannot get.
     */
    protected readonly registryNotice = computed(() => {
        const { pending, retryAt } = this.registry.syncStatus();
        const failure = this.registry.failure();
        if (pending > 0 && !failure?.held) {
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
    /**
     * Marked to be set free, by id. The entry rides along so the confirm can
     * count the SEALED ones among a selection made across several pages —
     * the box only holds the page in front of the player.
     */
    protected readonly selected = signal<ReadonlyMap<string, PmdRosterEntry>>(new Map());
    /** Select mode: a press marks a cell instead of opening its menu. */
    protected readonly selectMode = signal(false);
    protected readonly prizes = signal<PendingPrize[]>([]);
    protected readonly signedIn = computed(() => this.auth.isSignedIn());
    private readonly capUsed = signal(0);
    /** The two roster ids the story is anchored to — never freeable. */
    private readonly anchors = signal<CastAnchors>({});
    /**
     * Every spare duplicate of the view, on every page, while select mode and
     * the Duplicates filter are both on; null otherwise and until counted.
     */
    private readonly spares = signal<readonly PmdRosterEntry[] | null>(null);
    /** Set free (n) was pressed and its confirmation is on the way or up. */
    private freeing = false;
    /** The team's move rank points (the profile's `moveRanks`, doc 87 §5), read with the profile. */
    private readonly rankPoints = signal<Record<string, number>>({});

    /**
     * The Pokémon the save names as the Town look, or null with none set
     * (the town draws the leader). Read on every refresh, so a look set
     * free or renamed is never shown stale.
     */
    protected readonly townLook = signal<PmdRosterEntry | null>(null);
    /** Who is fused with whom (doc 113 §3), of the whole roster: the other one may be on another page. */
    private readonly fusions = signal<FusionLinks<PmdRosterEntry>>(fusionLinks([]));
    /** Owned camps (doc 65): who may join the party. Null until the first read. */
    private readonly housing = signal<HousingContext | null>(null);

    protected readonly rows = computed(() => this.store.rows());
    protected readonly capFull = computed(() => this.capUsed() >= BALANCE.rosterCap);
    /** Close to the cap but not at it: the meter's warning color, and its words (doc 93 §5.3). */
    protected readonly capNear = computed(() => !this.capFull() && rosterCapWarningStep(this.capUsed()) !== null);

    // ─── the body's three faces (doc 29 §7a) ───

    protected readonly panel = signal<BoardPanel>('list');
    private readonly panelMemberId = signal<string | null>(null);
    protected readonly panelDetails = signal<MemberDetails | null>(null);

    /** Everyone on screen: the party, then the storage page. */
    private readonly onScreen = computed(() =>
        this.cells().flatMap(cell => (cell.member ? [cell.member] : [])),
    );

    protected readonly panelMember = computed(
        () => this.onScreen().find(m => m.id === this.panelMemberId()) ?? null,
    );

    /**
     * The bag, whose exclusive items are in every number here as they are in
     * the Status panel's. A Pokémon in storage is read as if it came along,
     * so its numbers do not change when it joins the party.
     */
    private readonly statusBag = signal<RosterStatusBag>({ rows: [], bindings: [] });

    /** The Info panel's member, described as the Status panel does. */
    protected readonly panelReport = computed(() => {
        const member = this.panelMember();
        return member ? describeStatus(rosterStatusSubject(member, this.statusBag())) : null;
    });

    /**
     * The IQ skills panel's rows: the Status sheet's own list (every learned
     * skill, its effect line and whether it is on), so the two cannot
     * disagree about what this Pokémon has learned.
     */
    protected readonly iqPanelSkills = computed(() => this.panelReport()?.iqSkills ?? []);

    /** Nothing learned from IQ yet: the panel says how, under what it knows anyway. */
    protected readonly iqPanelTeaches = computed(() => knowsOnlyFirstIqSkills(this.iqPanelSkills()));

    // ─── the cursor (doc 29 §6c: the name is not hover) ───

    /** Which cell the cursor last landed on (its key) — by focus, or a mouse hover. */
    private readonly cursorKey = signal<string | null>(null);

    /**
     * The cell the detail pane and the hover card describe. Before the
     * player has pointed at anything, the first one — the leader: a blank
     * pane on open would be a pane that has to be explained.
     */
    protected readonly cursorCell = computed<BoxCell | null>(() => {
        const all = this.cells();
        return all.find(c => c.key === this.cursorKey()) ?? all[0] ?? null;
    });

    /** The cursor's Pokémon; null on an open party slot. */
    protected readonly cursorMember = computed(() => this.cursorCell()?.member ?? null);

    /**
     * The cursor's Pokémon as the Status panel describes it: the stats it
     * would walk into a dungeon with (species + level, vitamins, IQ skills,
     * the bag's exclusive items),
     * from the one roster source, never a sum of our own.
     */
    protected readonly cursorReport = computed(() => {
        const member = this.cursorMember();
        return member ? describeStatus(rosterStatusSubject(member, this.statusBag())) : null;
    });

    /**
     * The hover card (doc 29 §6d), off the SAME cursor as the pane, so the
     * two cannot say different things. Descriptive only: every action is in
     * the menu a press opens.
     *
     * Unlike the pane it does NOT fall back to the leader once the Pokémon
     * it was opened on has left the screen (a page turn under a resting
     * mouse, measured in the built app): the card would float where that
     * cell was, describing somebody else. Null dismisses it instead, and
     * the next hover opens it on whatever is under the pointer now.
     */
    protected readonly hoverDetail = computed<PmdHoverDetail | null>(() => {
        const key = this.cursorKey();
        const member =
            key === null
                ? this.cursorMember()
                : (this.cells().find(c => c.key === key)?.member ?? null);
        if (!member) return null;
        return {
            title: this.nameOf(member),
            subtitle: this.t('story.register.detail.summary', {
                level: member.level,
                types: this.typesOf(member),
                seal: this.sealWord(member),
            }),
            iconUrl: this.art.url(this.memberPortrait(member)) ?? undefined,
        };
    });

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
        () => this.onScreen().find(m => m.id === this.menuMemberId()) ?? null,
    );

    /** Names the row the menu belongs to; empty while it is closed. */
    protected readonly rowMenuHeading = computed(() => {
        const member = this.menuMember();
        return member
            ? this.t('story.register.menu.title', {
                  species: this.nameOf(member),
                  level: member.level,
              })
            : '';
    });

    /**
     * The nine actions: the five buttons the row used to carry, the Wardrobe
     * (owner 2026-12-23: it was a button inside Info), the favorite star,
     * the Town look, and Set free (owner 2026-12-06), which used to hide
     * behind the footer's Select. A tenth, the forme switch
     * (owner 2026-12-07), sits before Set free on a species with formes to
     * pick, and only there: on every other row it would be an action that
     * could never be taken, by anyone, ever.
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
        // Homeless (doc 65): it may rest, but neither join nor lead. The
        // refusal is the menu's own soft-disable, the camp named in the hint.
        const homeless = this.homeNeeded(member);
        const homeHint = homeless ? this.needsHomeLine(homeless) : null;
        // The partner inside a fusion (doc 113 §3): it stays as it is until the two are separated.
        const inside = this.insideLine(member);
        return [
            {
                id: 'info' satisfies RowAction,
                label: this.t('story.register.menu.info'),
                hint: this.t('story.register.menu.info_hint'),
            },
            {
                id: 'wardrobe' satisfies RowAction,
                label: this.t('story.wardrobe.title'),
                hint: this.t('story.wardrobe.hint'),
            },
            {
                id: 'lead' satisfies RowAction,
                label: this.t('story.register.menu.lead'),
                hint: inside ?? homeHint ?? this.t(
                    leader
                        ? 'story.register.menu.lead_refused'
                        : 'story.register.menu.lead_hint',
                ),
                disabled: leader || homeless !== null || inside !== null,
            },
            {
                id: 'party' satisfies RowAction,
                label: this.t(
                    resting ? 'story.register.menu.join' : 'story.register.menu.rest',
                ),
                hint: inside ?? homeHint ?? this.t(
                    leader
                        ? 'story.register.menu.party_refused'
                        : resting
                          ? 'story.register.menu.join_hint'
                          : 'story.register.menu.rest_hint',
                    PARTY_SIZE_PARAMS,
                ),
                disabled: leader || homeless !== null || inside !== null,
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
                hint: inside ?? this.t(
                    stuck
                        ? 'story.register.menu.take_refused'
                        : held
                          ? 'story.register.menu.take_hint'
                          : 'story.register.menu.give_hint',
                ),
                disabled: stuck || inside !== null,
            },
            {
                // Switch learned IQ skills on and off (owner 2026-12-10).
                id: 'iq' satisfies RowAction,
                label: this.t('story.register.menu.iq'),
                hint: this.t('story.register.menu.iq_hint'),
            },
            {
                // The star (owner 2026-12-06): favorites sort first in the
                // box under every sort, and have a tab of their own.
                id: 'favorite' satisfies RowAction,
                label: this.t(
                    member.favorite === true
                        ? 'story.register.menu.unfavorite'
                        : 'story.register.menu.favorite',
                ),
                hint: this.t(
                    member.favorite === true
                        ? 'story.register.menu.unfavorite_hint'
                        : 'story.register.menu.favorite_hint',
                ),
            },
            {
                // The Town look (owner 2026-12-06, dec7 review): cosmetic,
                // and the hint says so, because a player who picks it must
                // not think the dungeon team changed. Any Pokémon on the team
                // may be the look, the leader included, but the partner
                // inside a fusion.
                id: 'look' satisfies RowAction,
                label: this.t(
                    this.townLook()?.id === member.id
                        ? 'story.register.menu.town_look_end'
                        : 'story.register.menu.town_look',
                ),
                hint: inside ?? this.t(
                    this.townLook()?.id === member.id
                        ? 'story.register.menu.town_look_end_hint'
                        : 'story.register.menu.town_look_hint',
                ),
                disabled: inside !== null,
            },
            ...this.formeMenuItem(member),
            ...this.colorsMenuItem(member),
            ...this.separateMenuItem(member),
            {
                // Last, away from the everyday actions: the one that cannot
                // be undone. Refused in the same voice as the leader's two.
                id: 'free' satisfies RowAction,
                label: this.t('story.register.menu.free'),
                hint: this.freeRefusal(member) ?? this.t('story.register.menu.free_hint'),
                disabled: this.freeRefusal(member) !== null,
            },
        ];
    });

    /**
     * The forme switch (owner 2026-12-07): shown on a species with formes to
     * pick (Meloetta), whatever it knows; taken only once it knows the move
     * that switches them (Relic Song). Before that it is refused the way the
     * leader's impossible actions are: soft-disabled, still focusable, the
     * reason in the hint. The label names the forme it switches TO.
     */
    private formeMenuItem(member: PmdRosterEntry): PmdRowMenuItem[] {
        const toggle = speciesFormeToggle(member.species);
        if (!toggle) return [];
        const knows = townFormeChoices(member).length > 0;
        return [
            {
                id: 'forme' satisfies RowAction,
                label: this.t('story.register.menu.forme', {
                    forme: this.formeName(this.formeTarget(member, toggle).species),
                }),
                hint: knows
                    ? this.t('story.register.menu.forme_hint', { move: toggle.move })
                    : this.t('story.register.menu.forme_refused', { move: toggle.move }),
                disabled: !knows,
            },
        ];
    }

    /**
     * The colors switch (player request 2026-12-15, owner 2026-12-16: "like
     * Meloetta", alts as an option): shown only on a Pokémon whose species
     * has SpriteCollab recolors in its coat (`lookChoices`: alternate colors,
     * or original ones like Magearna's, owner 2026-12-19), so every other
     * row shows nothing new. The label names the look it switches TO, by its
     * kind (`lookKind`); the hint says it is the look alone, as the Town
     * look's does.
     */
    private colorsMenuItem(member: PmdRosterEntry): PmdRowMenuItem[] {
        const subject = this.lookSubject(member);
        const choices = subject ? lookChoices(subject) : [];
        if (choices.length === 0) return [];
        const next = nextLook(member.look, choices);
        const kind = subject && next !== null ? lookKind(subject.species, next) : null;
        return [
            {
                id: 'colors' satisfies RowAction,
                label:
                    next === null
                        ? this.t('story.register.menu.colors_usual')
                        : kind === 'original'
                          ? this.t('story.register.menu.colors_original')
                          : choices.length > 1
                            ? this.t('story.register.menu.colors_alt_n', { n: next })
                            : this.t('story.register.menu.colors_alt'),
                hint: this.t(
                    next === null
                        ? 'story.register.menu.colors_usual_hint'
                        : kind === 'original'
                          ? 'story.register.menu.colors_original_hint'
                          : 'story.register.menu.colors_alt_hint',
                ),
            },
        ];
    }

    /** Separate (doc 113 §3), on the two of a fusion alone. */
    private separateMenuItem(member: PmdRosterEntry): PmdRowMenuItem[] {
        const other = this.fusedWith(member);
        if (!other) return [];
        return [
            {
                id: 'separate' satisfies RowAction,
                label: this.t('story.fusion.menu', { name: this.nameOf(other) }),
                hint: this.t('story.fusion.menu_hint'),
            },
        ];
    }

    /** The other one of the fusion this Pokémon is in, or undefined. */
    protected fusedWith(member: PmdRosterEntry): PmdRosterEntry | undefined {
        return fusedWithWhom(this.fusions(), member.id);
    }

    /** "Black Kyurem, fused with Zekrom" on the fused Pokémon, "Fused with Kyurem" on the one inside, else ''. */
    protected fusionLine(member: PmdRosterEntry): string {
        const other = this.fusedWith(member);
        if (!other) return '';
        const form = fusionOf(member)?.displayName;
        const name = this.nameOf(other);
        return form ? this.t('story.fusion.as', { form, name }) : this.t('story.fusion.with', { name });
    }

    /** Why this Pokémon cannot leave its fusion any other way, in words, or null when it is in none. */
    private fusedRefusal(member: PmdRosterEntry): string | null {
        const other = this.fusedWith(member);
        return other ? this.t('story.fusion.blocked', { name: this.nameOf(member), other: this.nameOf(other) }) : null;
    }

    /** The same, for what only the partner inside cannot do. */
    private insideLine(member: PmdRosterEntry): string | null {
        return this.fusions().insideOf.has(member.id) ? this.fusedRefusal(member) : null;
    }

    /**
     * What a member's look is read on: the species it is drawn as here
     * (`face`, its kept forme's) and its coat. Null when it is drawn as a
     * form (a kept forme, a form it arrived as): those have no alternate
     * colors of their own, and the form wins over a look everywhere
     * (`spriteVariantFor`, `portraitVariantsFor`).
     */
    private lookSubject(member: PmdRosterEntry): LookSource | null {
        const species = this.face(member);
        if (speciesFormVariant(species, member.arrivedAs)) return null;
        return { species, shiny: member.shiny === true, look: member.look };
    }

    /** The forme the switch would put it in: the other one from the forme it enters dungeons in. */
    private formeTarget(member: PmdRosterEntry, toggle: BattleFormeToggle): BattleForme {
        return entryFormeSpecies(member) === toggle.alternate.species ? toggle.base : toggle.alternate;
    }

    /** A forme species in the player's words: 'Meloetta-Pirouette' → 'Pirouette Forme'. */
    private formeName(formeSpecies: string): string {
        const key = FORME_NAME_KEYS[formeSpecies];
        return key ? this.t(key) : (battleFormeDisplayName(formeSpecies) ?? formeSpecies);
    }

    /**
     * The forme this Pokémon enters dungeons in, in words, for the Info
     * panel; '' for a species with one forme. A Meloetta that has not
     * learned Relic Song reads Aria, which is the forme it enters in.
     */
    protected formeWords(member: PmdRosterEntry): string {
        return speciesFormeToggle(member.species) ? this.formeName(entryFormeSpecies(member)) : '';
    }

    /**
     * "Gender: Female", for the Info panel: in words, never a ♂ or ♀ alone
     * (owner 2026-12-24). An absent one means one of three things: the
     * species has none, the species has only one (so that is it), or the
     * save is from before genders were kept, and then it says so rather
     * than call a Charmander genderless.
     */
    protected genderLine(member: PmdRosterEntry): string {
        return this.t('story.register.detail.gender', { gender: this.genderWord(member) });
    }

    private genderWord(member: PmdRosterEntry): string {
        const possible = speciesGenders(member.species);
        const gender = member.gender ?? (possible.length === 1 ? possible[0] : undefined);
        if (gender === 'M') return this.t('story.register.detail.gender-male');
        if (gender === 'F') return this.t('story.register.detail.gender-female');
        const genderless = possible.length === 0 && getPMDSpecies(member.species) !== null;
        return this.t(genderless ? 'story.register.detail.gender-none' : 'story.register.detail.gender-unrecorded');
    }

    /** Written by the rail with the id of the description it renders. */
    protected readonly listDescribedBy: WritableSignal<string> = signal('');

    /**
     * The store, as the box grid's external pages (doc 29 §6f) — with the
     * party's cells counted in. Every page is the party's cells and then
     * one storage page, so a grid page is `PARTY_CELLS` bigger than a store
     * page, and the whole box (what `aria-rowcount` counts) is storage plus
     * the party's cells once per page. That is what keeps the absolute
     * indices, and so the row numbers, true on every page.
     *
     * `pageIndex` reads the RESULT's page, not the requested one: the source
     * clamps (setting free the last Pokémon of the last page lands on the
     * new last page), and a grid that numbered its rows off the request
     * would briefly number a page that does not exist.
     */
    protected readonly boxPages: PmdIconGridPages = {
        total: computed(
            () => this.store.total() + this.store.pageCount() * this.partyCells().length,
        ),
        pageIndex: computed(() => this.store.pageLabelIndex() - 1),
        pageCount: this.store.pageCount,
        pageSize: computed(() => this.store.pageSize() + this.partyCells().length),
        pageBy: async direction => {
            await (direction === 1 ? this.store.nextPage() : this.store.prevPage());
            void this.loadPortraits(this.rows());
        },
    };

    /**
     * What the ▲ / Page 1 / 7 / ▼ rail needs — the same numbers as the box
     * grid's, because they are read off the same store. Its page turn goes
     * THROUGH the grid, so a chevron and a trigger pull are one code path
     * (the grid's: portraits, cursor landing, and no focus stolen from the
     * chevron the player just pressed, doc 29 §3.2).
     */
    protected readonly rail: PmdCursorRailHost = {
        // Pokémon, counted once: storage and the party (not its open slots).
        total: computed(() => this.store.total() + (this.party()?.length ?? 0)),
        pageIndex: this.boxPages.pageIndex,
        pageCount: this.store.pageCount,
        atStart: computed(() => !this.store.hasPrev()),
        atEnd: computed(() => !this.store.hasNext()),
        describedBy: this.listDescribedBy,
        pageBy: delta => {
            const grid = this.boxGrid();
            if (grid) grid.pageBy(delta);
            else void this.boxPages.pageBy(delta);
        },
    };

    /**
     * The filter panel's disclosure state. Closed by default, and closed is
     * the state the row budget is designed around: every control open is
     * taller than the head's whole cap, which is why they live in the body.
     */
    protected readonly filtersOpen = signal(false);
    /** How many filters are narrowing the box right now (0 when none). */
    protected readonly filterCount = computed(() =>
        activeFilterCount(this.store.filters(), this.store.baseFilters),
    );

    constructor() {
        // A Pokémon's page, Give and IQ stand in place of the box: B and Escape are their Back.
        injectDialogPageBack(() => this.panel() !== 'list', () => this.closePanel());
        void this.refresh();
        void this.save.getProfile().then(p => this.rank.set(rankProgress(p.rankPoints)));
        if (BALANCE.recruitReceipts && this.online && this.signedIn()) {
            void this.openReceipts.refreshIfStale().catch(this.crashReports.reportRejection('register open receipts'));
        }
        // The rail renders the page description; the box is what it
        // describes. The grid is re-created with every tab and sub-panel, so
        // the link is re-made whenever there is a grid to make it on.
        effect(() => {
            const grid = this.boxGrid();
            const id = this.listDescribedBy();
            grid?.describedBy.set(id);
        });

        // Counted again for every view: the duplicates button reads its label
        // off them.
        effect(() => {
            const counted = this.selectMode() && this.store.filters().duplicates;
            untracked(() => {
                this.spares.set(null);
                if (counted) {
                    void this.countSpares().catch(this.crashReports.reportRejection('register spare duplicates'));
                }
            });
        });
    }

    /**
     * Dynamic key families (doc 14 §3). Built with template literals, not
     * concatenated in the template: the key scanner skips `${...}` keys and
     * validates these families from its VARIANTS list instead — a literal
     * prefix in a template would be scanned as a key that cannot exist.
     */
    protected tabLabel(tab: TeamTab): string {
        if (tab === 'favorites') return this.t('story.register.filter.favorites');
        return this.t(`story.register.filter.seal_${tab}`);
    }

    protected tabHint(): string {
        if (this.page() === 'travel') return this.t('story.register.hint.travel');
        if (this.page() === 'to-register') return this.t('story.register.hint.to-register');
        if (this.selectMode()) {
            return this.t(
                this.store.filters().duplicates
                    ? 'story.register.free.select_hint_duplicates'
                    : 'story.register.free.select_hint',
            );
        }
        if (this.tab() === 'favorites') return this.t('story.register.hint.favorites');
        return this.t(
            `story.register.hint.${this.tab() === 'any' ? 'team' : 'register'}`,
            PARTY_SIZE_PARAMS,
        );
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

    /**
     * The measured window, less the party's cells that head every page,
     * becomes the DATA page size — one page is one screen of icons, so the
     * counter describes what is on it. `PARTY_CELLS`, a constant, rather than
     * the party's current size: a page size that moved whenever a Pokémon
     * joined or rested would send the box back to page one each time.
     *
     * Only ever a MEASURED number (the grid never emits its fallback), and
     * `setPageSize` no-ops on an unchanged value. Together those are what
     * let the box be re-created — every tab switch, every sub-panel closing
     * — without falling back to page one: the new grid measures the same
     * box and says the same number.
     */
    protected onWindowFit(size: number): void {
        void this.store
            .setPageSize(Math.max(1, size - PARTY_CELLS))
            .then(() => this.loadPortraits(this.rows()));
    }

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

    protected async onOriginFilter(event: Event): Promise<void> {
        await this.store.patchFilters({
            origin: this.inputValue(event) as (typeof this.origins)[number] | 'any',
        });
        this.announceResults();
    }

    protected async onLevelFilter(key: 'levelMin' | 'levelMax', event: Event): Promise<void> {
        const raw = this.inputValue(event).trim();
        const value = raw === '' ? null : Math.max(1, Math.min(MAX_LEVEL, Number(raw)));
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

    protected async onDuplicatesFilter(event: Event): Promise<void> {
        await this.filterDuplicates((event.target as HTMLInputElement).checked);
    }

    private async filterDuplicates(duplicates: boolean): Promise<void> {
        this.rosterCopies.set(null);
        await Promise.all([
            this.store.patchFilters({ duplicates }),
            duplicates ? this.countRosterCopies() : undefined,
        ]);
        this.announceResults();
    }

    private async countRosterCopies(): Promise<void> {
        const roster = await this.save.getRoster();
        const counts = countCopies(roster);
        this.rosterCopies.set({
            counts,
            inStorage: roster.some(
                entry => entry.partySlot < 0 && (counts.get(duplicateKey(entry)) ?? 0) > 1,
            ),
        });
    }

    protected async onSort(event: Event): Promise<void> {
        await this.store.setSort(this.inputValue(event) as RosterSort);
        this.announceResults();
    }

    /** Back to the box's own resting filters — the storage shelf, unfiltered. */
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

    /** Legacy desk callers map to the same visible filter without changing sort. */
    protected async selectTab(tab: BoardTab | 'team' | 'register'): Promise<void> {
        if (tab === 'travel' || tab === 'to-register') {
            this.openPage(tab);
            return;
        }
        const leftPage = this.page() !== null;
        this.page.set(null);
        const next: TeamTab = tab === 'team' ? 'any' : tab === 'register' ? 'registered' : tab;
        if (this.tab() !== next) {
            // Favorites is every seal, starred; a seal tab is every star.
            await this.store.patchFilters(
                next === 'favorites'
                    ? { registered: 'any', favorite: true }
                    : { registered: next, favorite: null },
            );
            this.announceResults();
        }
        // A Pokémon may have been brought over, sent away or registered meanwhile.
        if (leftPage) await this.refresh();
    }

    /**
     * A page in place of the box: any sub-panel and select mode end first
     * (their controls are not on it). Traveling Pokémon asks the Minecraft
     * question the first time only.
     */
    private openPage(page: BoardPage): void {
        if (this.page() === page) return;
        if (this.reordering()) {
            this.reordering.set(null);
            void this.reorderWrites.then(() => this.refresh());
        }
        this.panel.set('list');
        this.panelMemberId.set(null);
        this.panelDetails.set(null);
        if (this.selectMode()) this.toggleSelectMode();
        this.page.set(page);
        if (page === 'travel' && !this.minecraftAsked) {
            this.minecraftAsked = true;
            void this.minecraft.list().then(state => this.minecraftState.set(state));
        }
    }

    // ─── selection + Set free (doc 28 §4) ───

    protected isAnchor(id: string): boolean {
        const { heroRosterId, partnerRosterId } = this.anchors();
        return id === heroRosterId || id === partnerRosterId;
    }

    private permanent(member: PmdRosterEntry): PermanentReason | null {
        return permanentReason(member, this.anchors());
    }

    /** Never marked in select mode, by any way of marking (`permanentReason`). */
    protected isPermanent(member: PmdRosterEntry): boolean {
        return this.permanent(member) !== null;
    }

    /** Nor is either one of a fusion, for as long as it lasts; it carries no ⚓. */
    protected isUnmarkable(member: PmdRosterEntry): boolean {
        return this.isPermanent(member) || this.fusedWith(member) !== undefined;
    }

    protected isSelected(id: string): boolean {
        return this.selected().has(id);
    }

    /**
     * Select mode on, or off. Off CLEARS the marks: a ✓ left on a cell
     * whose press now opens a menu would be a mark that no longer means
     * anything the player can act on — except through Set free, which is
     * exactly the surprise a confirm dialog should not have to catch.
     */
    protected toggleSelectMode(): void {
        const on = !this.selectMode();
        this.selectMode.set(on);
        if (!on) this.selected.set(new Map());
        this.announcement.set(
            this.t(on ? 'story.register.free.select_on' : 'story.register.free.select_off'),
        );
    }

    /**
     * Why this Pokémon cannot be set free, in words, or null when it can:
     * the story's two anchors (by name), the two of a fusion, and the leader,
     * which a save always has (`releaseFromRoster` refuses them too). The menu item's hint. Select
     * mode refuses more than this (`markRefusal`).
     */
    protected freeRefusal(member: PmdRosterEntry): string | null {
        if (this.isAnchor(member.id)) {
            return this.t('story.register.free.anchor_aria', {
                species: this.nameOf(member),
                level: member.level,
            });
        }
        return this.fusedRefusal(member)
            ?? (member.partySlot === 0 ? this.t('story.register.menu.free_refused_leader') : null);
    }

    /** Why select mode cannot mark this Pokémon, in words, or null when it can. */
    private markRefusal(member: PmdRosterEntry): string | null {
        switch (this.permanent(member)) {
            case null:
                return this.fusedRefusal(member);
            case 'leader':
                return this.t('story.register.free.refused_leader');
            case 'starter':
                return this.t('story.register.free.starter_unmarkable', { species: this.nameOf(member) });
            case 'hero':
            case 'partner':
                return this.freeRefusal(member);
        }
    }

    /** Mark or unmark one Pokémon; a permanent one refuses, saying why. */
    protected toggleSelected(member: PmdRosterEntry): void {
        if (!this.selected().has(member.id)) {
            const refusal = this.markRefusal(member);
            if (refusal) {
                this.notice.set(refusal);
                return;
            }
        }
        const next = new Map(this.selected());
        if (!next.delete(member.id)) next.set(member.id, member);
        this.selected.set(next);
    }

    /**
     * What "Select this page" marks: the storage page's Pokémon that could be
     * marked one by one, less the starred ones. Never the party's cells.
     */
    private readonly pageMarkable = computed(() =>
        this.rows().filter(member => !member.favorite && !this.isUnmarkable(member)),
    );

    /** Every one of them is marked already, so the button takes them back off. */
    protected readonly pageMarked = computed(() => {
        const markable = this.pageMarkable();
        const selected = this.selected();
        return markable.length > 0 && markable.every(member => selected.has(member.id));
    });

    /**
     * Mark the storage page in one press, or, when it is all marked, unmark
     * it. Marks on other pages stay either way. What it did is said in the
     * notice line and the live region, starred Pokémon left out included.
     */
    protected toggleSelectPage(): void {
        const markable = this.pageMarkable();
        const next = new Map(this.selected());
        if (this.pageMarked()) {
            for (const member of markable) next.delete(member.id);
            this.selected.set(next);
            this.say(this.t('story.register.free.unselect_page_done'));
            return;
        }
        if (markable.length === 0) {
            this.say(this.t('story.register.free.select_page_none') + this.startersLeft());
            return;
        }
        for (const member of markable) next.set(member.id, member);
        this.selected.set(next);
        const starred = this.rows().some(member => member.favorite && !next.has(member.id));
        this.say(
            this.t(
                starred
                    ? 'story.register.free.select_page_done_starred'
                    : 'story.register.free.select_page_done',
                { count: markable.length },
            ) + this.startersLeft(),
        );
    }

    /** The sentence that says why a starter on this page was passed over, or ''. */
    private startersLeft(): string {
        return this.rows().some(member => this.permanent(member) === 'starter')
            ? ` ${this.t('story.register.free.starters_left')}`
            : '';
    }

    // ─── every spare duplicate at once (#7371) ───

    /** Read the view's spares again, and keep them unless the view moved on meanwhile. */
    private async countSpares(): Promise<readonly PmdRosterEntry[]> {
        const filters = this.store.filters();
        const spares = await this.save.spareDuplicates(filters);
        if (this.selectMode() && this.store.filters() === filters) this.spares.set(spares);
        return spares;
    }

    /** Every spare of the view is marked already, so the button takes them back off. */
    private readonly sparesMarked = computed(() => {
        const spares = this.spares() ?? [];
        const selected = this.selected();
        return spares.length > 0 && spares.every(member => selected.has(member.id));
    });

    protected duplicatesLabel(): string {
        if (!this.store.filters().duplicates) return this.t('story.register.free.show_duplicates');
        return this.t(
            this.sparesMarked()
                ? 'story.register.free.unselect_duplicates'
                : 'story.register.free.select_duplicates',
        );
    }

    /**
     * The duplicates button: turn the filter on, or mark every spare of the
     * view on every page, or, when they are all marked, unmark them. Marks on
     * anyone else stay. The spares are read again on the press, so a roster
     * that changed under the dialog cannot have its last copy marked.
     */
    protected async pressDuplicates(): Promise<void> {
        const filters = this.store.filters();
        if (!filters.duplicates) {
            await this.filterDuplicates(true);
            return;
        }
        const spares = await this.countSpares();
        // Select mode ended, or the view changed, while they were counted.
        if (!this.selectMode() || this.store.filters() !== filters) return;
        if (spares.length === 0) {
            this.say(this.t('story.register.free.select_duplicates_none'));
            return;
        }
        const next = new Map(this.selected());
        if (this.sparesMarked()) {
            for (const member of spares) next.delete(member.id);
            this.selected.set(next);
            this.say(this.t('story.register.free.unselect_duplicates_done', { count: spares.length }));
            return;
        }
        for (const member of spares) next.set(member.id, member);
        this.selected.set(next);
        this.say(
            this.t(
                next.size > spares.length
                    ? 'story.register.free.select_duplicates_done_others'
                    : 'story.register.free.select_duplicates_done',
                { count: spares.length },
            ) + this.startersLeft(),
        );
    }

    /**
     * One line on the notice and in the live region: the press answered. On a
     * phone the notice is the last line of a column that scrolls, under the
     * button that was pressed, so it is brought into view.
     */
    private say(line: string): void {
        this.notice.set(line);
        this.announcement.set(line);
        afterNextRender(
            () => this.host.nativeElement.querySelector('.notice')?.scrollIntoView?.({ block: 'nearest' }),
            { injector: this.injector },
        );
    }

    /** aria-pressed: only in select mode, and never on a Pokémon it cannot mark. */
    protected pressedState(member: PmdRosterEntry): boolean | null {
        if (!this.selectMode() || this.isUnmarkable(member)) return null;
        return this.isSelected(member.id);
    }

    /** Set free from a cell's menu: this one Pokémon, after the confirm. */
    protected async releaseOne(member: PmdRosterEntry): Promise<void> {
        const refusal = this.freeRefusal(member);
        if (refusal) {
            this.notice.set(refusal);
            return;
        }
        await this.release([member]);
    }

    /** Set free (n) in select mode: every mark, across pages, after the confirm. */
    protected async setFree(): Promise<void> {
        if (this.freeing || this.selected().size === 0) return;
        this.freeing = true;
        try {
            // Over the whole roster, not the view: a mark may be from another one.
            const spares = await this.save.spareDuplicates(defaultRosterFilters());
            if (this.destroyRef.destroyed) return;
            const spareIds = new Set(spares.map(member => member.id));
            const members = [...this.selected().values()];
            if (members.length === 0) return;
            await this.release(members, members.every(member => spareIds.has(member.id)));
        } finally {
            this.freeing = false;
        }
    }

    /**
     * The release itself, after ONE confirmation that names every Pokémon,
     * what it holds and that its item goes to storage, and that a registered
     * one loses its seal for good — the register does not re-seal a
     * surrendered row, so this is the irreversible half of the whole feature
     * and it is not going to be a silent one.
     *
     * Done is done: the marks and select mode go with it (kept, they stay,
     * to adjust and ask again). `oneOfEachStays`: every one of them is a spare
     * duplicate, which the confirmation then says.
     */
    private async release(members: readonly PmdRosterEntry[], oneOfEachStays = false): Promise<void> {
        const ids = members.map(member => member.id);
        // Only words for the confirmation: failing to work them out must not
        // keep anybody from being set free.
        const thanks = await this.save.previewSpareThanks(ids, this.clock.now()).catch((error: unknown) => {
            this.crashReports.reportRejection('team/spare-thanks-preview')(error);
            return null;
        });
        // The window closed before the question was asked: nobody is set free.
        if (this.destroyRef.destroyed) return;
        const confirmed = await confirmRelease(
            this.dialogs,
            members.map(member => ({
                // The words name it: its nickname, else the species.
                species: this.nameOf(member),
                level: member.level,
                heldItemId: member.heldItem ?? null,
                heldItemName: member.heldItem ? this.itemName(member.heldItem) : null,
                registered: member.registered === true,
                shiny: member.shiny === true,
            })),
            oneOfEachStays,
            thanks,
        );
        if (!confirmed) {
            this.notice.set(this.t('story.register.free.cancelled'));
            return;
        }

        const outcome = await this.save.releaseFromRoster(ids, { thanksAt: this.clock.now() });
        if (this.selectMode()) {
            this.selected.set(new Map());
            this.selectMode.set(false);
            // Set free (n) goes with the mode, and it held focus: hand focus
            // to the Select toggle beside it, never to the page body. Closed
            // during the save, there is no toggle, and asking a destroyed view
            // for a render throws NG0911, which skipped the seal and the
            // Gummis below (PMD-ONLINE-93).
            if (!this.destroyRef.destroyed) {
                afterNextRender(
                    () => this.host.nativeElement.querySelector<HTMLElement>('.select-toggle')?.focus(),
                    { injector: this.injector },
                );
            }
        }
        // Only the register can un-seal a released Pokémon; queued offline.
        await this.registry.release(outcome.freed);

        const refused = outcome.refused.find(
            r => r.reason === 'hero' || r.reason === 'partner' || r.reason === 'leader' || r.reason === 'fused',
        );
        const thanked = outcome.thanks ? await this.deliverThanks(outcome.thanks) : '';
        const done = outcome.stored.length
            ? this.t('story.register.free.done_stored', {
                  count: outcome.freed.length,
                  items: outcome.stored.map(item => this.itemName(item)).join(', '),
              })
            : this.t('story.register.free.done', { count: outcome.freed.length });
        this.notice.set((refused ? this.t(`story.register.free.refused_${refused.reason}`) : done) + thanked);
        this.announcement.set(done + thanked);
        await this.refresh();
    }

    /**
     * Hand over the Gummis a release owes, and say where they went, as a
     * sentence to follow the notice's own. They are in the grant ledger
     * already, so one that cannot land now waits there for the next drain.
     */
    private async deliverThanks(owed: OwedSpareThanks): Promise<string> {
        const { grantId, itemId, qty } = owed;
        let placed: GrantResult | null = null;
        try {
            placed = await this.grants.grant({
                id: grantId,
                itemId,
                qty,
                source: 'spares',
                // With no room anywhere, ask for some; never over a closed desk.
                interactive: !this.destroyRef.destroyed,
            });
            // Another tab's drain got to it first: say where that put it.
            if (placed === 'already-granted') placed = await this.grants.outcomeOf(grantId);
        } catch (error) {
            this.crashReports.reportRejection('team/spare-thanks')(error);
        }
        if (placed === 'declined') return '';
        const key =
            placed === 'bag'
                ? 'story.register.free.thanks_bag'
                : placed === 'storage'
                  ? 'story.register.free.thanks_storage'
                  : 'story.register.free.thanks_waiting';
        return ` ${this.t(key, { item: this.itemName(itemId), count: qty })}`;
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
        // One that can be registered is on that tab's list, now as somebody to pick.
        if (entry && this.openReceipts.state() === 'read') {
            await this.openReceipts.refreshIfStale().catch(this.crashReports.reportRejection('register open receipts'));
        }
    }

    // ─── member cards (doc 08 §5, unchanged behaviour) ───

    /**
     * One static portrait per unique species (partner-select pattern):
     * best-effort, cached by the loader, missing art keeps the placeholder.
     * Only the CURRENT PAGE's species — a thousand-entry roster must not
     * fetch a thousand portraits to show fifty rows. Each in the forme it
     * is kept in (`face`), so a switch shows at once.
     */
    private async loadPortraits(roster: readonly PmdRosterEntry[]): Promise<void> {
        await this.art.load(roster.map(member => this.memberPortrait(member)));
    }

    /**
     * A member's own face: its coat and arrived form (`portraitOf`), drawn
     * as the forme it is kept in (`face`). Both at once: a shiny Meloetta
     * kept in Pirouette is the shiny Pirouette portrait.
     */
    protected memberPortrait(member: PmdRosterEntry): PortraitSubject {
        return portraitOf({ ...member, species: this.face(member) });
    }

    /**
     * The species a member's face is drawn as: the forme it is kept in
     * (`entryFormeSpecies`: a Meloetta switched to Pirouette shows Pirouette,
     * owner playtest 2026-12-10), else its own. The art falls back to the
     * base forme's when the forme has none (`portraitVariantsFor`).
     */
    protected face(member: PmdRosterEntry): string {
        return entryFormeSpecies(member);
    }

    /** The register's own line: where it came from, when it was sealed, and how long it still can be. */
    protected registerLine(member: PmdRosterEntry): string {
        const origin = this.t(`story.register.origin.${originOf(member)}`);
        const line = member.registered === true
            ? this.t('story.register.row.sealed', {
                  origin,
                  date: (member.registeredAt ?? member.recruitedAt).slice(0, 10),
              })
            : this.t('story.register.row.unsealed', {
                  origin,
                  date: member.recruitedAt.slice(0, 10),
              });
        const open = this.openReceipts.choices().find(({ entry }) => entry?.id === member.id);
        if (!open) return line;
        const date = registerByDate(open.receipt.registerBy, this.trans.getCurrentLang() || 'en');
        return `${line} · ${this.t('story.register.list.row.until', { date })}`;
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

    /** From the cell's menu (owner 2026-12-23), over the box: closing it lands back on the cell. */
    protected openWardrobe(member: PmdRosterEntry): void {
        this.dialogs.open(WardrobeDialogComponent, {
            data: { rosterId: member.id, species: this.nameOf(member) },
        });
    }

    /**
     * Name the Pokémon whose details are open (owner, 2026-12-06), from
     * its summary as Explorers of Sky does. The box is re-read on a save,
     * so the panel's title, the cell and the detail pane take the new name.
     */
    protected openNickname(): void {
        const member = this.panelMember();
        if (!member) return;
        const species = member.species;
        const before = this.nameOf(member);
        openNicknameDialog(this.dialogs, {
            rosterId: member.id,
            species,
            current: member.nickname ?? null,
        }).closed.subscribe(result => {
            if (!result) return;
            this.notice.set(
                result.nickname === null
                    ? this.t('story.register.notice.unnamed', { name: before, species })
                    : this.t('story.register.notice.named', { name: result.nickname, species }),
            );
            this.refresh().catch(this.crashReports.reportRejection('TeamManagement.nickname'));
        });
    }

    protected openGive(member: PmdRosterEntry): void {
        this.panelDetails.set(null);
        this.openPanel('give', member);
    }

    private openPanel(panel: BoardPanel, member: PmdRosterEntry): void {
        this.panelMemberId.set(member.id);
        this.panel.set(panel);
    }

    // ─── Reordering a Pokémon's moves (owner, 2026-12-04) ───

    /**
     * The moveset being reordered on the Info panel, or null when the list is
     * the plain one. A LOCAL copy, stepped at once by the same pure function
     * the save is written with (`storedMovesetAfterStep`), so a quick run of
     * presses never reads a moveset a write has not landed in yet; each step
     * is queued behind the one before (`reorderWrites`), and leaving waits
     * for the queue before the panel re-reads the roster.
     */
    protected readonly reordering = signal<{ id: string; moves: string[]; pp?: number[]; moveLinks: boolean[] } | null>(
        null,
    );
    private reorderWrites: Promise<void> = Promise.resolve();
    /** Names the Info panel's moves section by its own title. */
    protected readonly movesTitleId = 'register-info-moves';
    private readonly reorderToggle = viewChild<ElementRef<HTMLElement>>('reorderToggle');

    /** The reorder list's rows: each move's PP as the plain list shows it, and its bracket. */
    protected readonly reorderRows = computed((): MoveReorderRow[] => {
        const order = this.reordering();
        if (!order) return [];
        // Named as the list above it names them: a fused Pokémon's as its form has them.
        const member = this.panelMember();
        const shown = member ? inFusionMoves({ ...member, moves: order.moves }).moves : order.moves;
        return shown.map((name, i) => {
            const max = getPMDMove(name).maxPp;
            return {
                name,
                fact: `${order.pp?.[i] ?? max}/${max} PP`,
                glyph: chainGlyph(order.moveLinks, i) || undefined,
            };
        });
    });

    protected toggleReorder(): void {
        if (this.reordering()) {
            void this.finishReorder();
            return;
        }
        const member = this.panelMember();
        if (!member || member.moves.length < 2) return;
        this.reordering.set({
            id: member.id,
            moves: [...member.moves],
            ...(member.pp ? { pp: [...member.pp] } : {}),
            moveLinks: normalizeMoveLinks(member.moves, member.moveLinks),
        });
    }

    /** One step: the local copy at once, the roster entry behind it. */
    protected onReorderStep(step: MoveReorderStep): void {
        const order = this.reordering();
        if (!order) return;
        const next = storedMovesetAfterStep(order, step.index, step.step, name => getPMDMove(name).maxPp);
        if (!next) return;
        this.reordering.set({ id: order.id, ...next });
        this.reorderWrites = this.reorderWrites
            .then(() => this.save.updateRosterEntry(order.id, next))
            .catch(this.crashReports.reportRejection('team-desk/reorder-moves'));
    }

    /** Leave reorder mode: the writes land, the panel re-reads, focus goes back to the toggle. */
    protected async finishReorder(): Promise<void> {
        if (!this.reordering()) return;
        this.reordering.set(null);
        afterNextRender(() => this.reorderToggle()?.nativeElement.focus(), { injector: this.injector });
        await this.reorderWrites;
        await this.refresh();
    }

    /**
     * Back to the box, with focus on the cell the panel was opened from
     * (doc 29 §6c). Not "the first cell": returning a keyboard player to the
     * top of the page is the same defect as a page turn that drops focus.
     * The box was re-created under the panel, so the cell is found by id;
     * focusing it is enough to re-seat the grid's roving cursor (its
     * focusin adopts whatever cell focus landed in) and the pane's.
     */
    protected closePanel(): void {
        const memberId = this.panelMemberId();
        if (this.reordering()) {
            this.reordering.set(null);
            void this.reorderWrites.then(() => this.refresh());
        }
        this.panel.set('list');
        this.panelMemberId.set(null);
        this.panelDetails.set(null);
        if (!memberId) return;
        afterNextRender(() => this.focusCell(memberId), { injector: this.injector });
    }

    /** DOM focus onto one Pokémon's cell, in the party or storage. */
    private focusCell(memberId: string): void {
        const cells = this.host.nativeElement.querySelectorAll<HTMLElement>('.icon');
        [...cells].find(el => el.dataset['memberId'] === memberId)?.focus();
    }

    protected panelTitle(): string {
        const member = this.panelMember();
        const species = member ? this.nameOf(member) : '';
        return this.t(
            this.panel() === 'give'
                ? 'story.register.give.title'
                : this.panel() === 'iq'
                  ? 'story.register.iq.title'
                  : 'story.register.details.title',
            { species },
        );
    }

    protected giveAria(itemName: string): string {
        const member = this.panelMember();
        return `Give ${itemName} to ${member ? this.nameOf(member) : ''}`;
    }

    /**
     * Everything about a member that doesn't fit the one-line card: typing,
     * ability, XP progress, PMD-chart matchups, per-move info + PP, and the
     * held item's passive effects. Built once per expand, not per CD cycle.
     */
    private buildDetails(member: PmdRosterEntry): MemberDetails {
        const gen = pmdGenerations.get(9);
        // Fused, it is its form in every dungeon: the form's types, ability and moves.
        const body = this.bodyOf(member);
        const species = getPMDSpecies(body);
        const types: TypeName[] = species?.types ?? ['Normal'];

        // Both abilities, as a dungeon body has them (Explorers of Sky).
        // The Status sheet below prints an ability's PMD text in full, so
        // here it is the name alone (owner 2026-12-23: the panel was
        // cluttered). One the sheet has no text for (the PMD list doesn't
        // cover it), or doesn't list (a forme's own abilities), keeps its
        // text on this line.
        const inSheet = new Set(
            describeStatus(rosterStatusSubject(member))
                .modifiers.filter(row => row.source === 'ability')
                .map(row => row.name),
        );
        const abilityLines = eosAbilities(body).map(name => {
            const text = getPMDAbilityDesc(name);
            const desc = text && inSheet.has(name) ? undefined : (text ?? gen.abilities.get(name)?.shortDesc);
            return desc ? `${name} — ${desc}` : name;
        });

        // The battle log's reading: a recruit saved with 0 stands at its
        // level's floor, not a whole curve away from the next level.
        const total = xpTotal(member.level, member.xp);
        const next = xpToNextLevel(member.level, member.xp);
        const xp = next
            ? this.t('story.register.detail.xp-next', { xp: total, remaining: next.remaining, level: next.next })
            : this.t('story.register.detail.xp-max', { xp: total });

        // PMD chart (1.4x/0.7x/0.5x), per-type factors multiplied for dual types
        const weak: MemberTypeWords[] = [];
        const resist: MemberTypeWords[] = [];
        for (const attackType of gen.types) {
            if (attackType.name === '???' || attackType.name === 'Stellar') continue;
            const eff = calcPMDTypeEffectiveness(attackType.name, types, gen);
            const entry = { type: attackType.name, words: `${attackType.name} ×${Number(eff.toFixed(2))}` };
            if (eff > 1) weak.push(entry);
            else if (eff < 1) resist.push(entry);
        }

        const rankPoints = this.rankPoints();
        const translate = (key: string, params?: Record<string, unknown>) => this.t(key, params);
        const user = entryMoveUser(member);
        const moves = inFusionMoves(member).moves.map((name, i): MemberMoveDetail => {
            const move = getPMDMove(name);
            // A save can hold more than the move's own max (a rank or an IQ skill
            // raises it in a dungeon); the row stops at the max, as the hub menu's does.
            const pp = { now: Math.min(member.pp?.[i] ?? move.maxPp, move.maxPp), max: move.maxPp };
            const facts = moveRowFacts(name, user);
            const points = rankPoints[moveRankKey(name)] ?? 0;
            const rank = moveRankProgressFor(name, points);
            const state = pp.now <= 0 ? this.t('dungeon.hud.moves.no_pp') : '';
            const rankAria = rank ? moveRankAria(rank) : null;
            return {
                name,
                ...facts,
                pp,
                state,
                aria: moveRowAriaLabel(
                    {
                        name,
                        ...facts,
                        pp,
                        states: [state],
                        rank: rankAria ? this.t(rankAria.key, rankAria.params) : '',
                    },
                    translate,
                ),
                rank,
                points,
            };
        });

        const held = member.heldItem
            ? {
                  itemId: member.heldItem,
                  name: this.itemName(member.heldItem),
                  effect: describeItem(member.heldItem),
                  move: bagTmFacts(member.heldItem)?.move ?? null,
              }
            : null;

        const footer = [
            this.t('story.register.detail.footer-dex', { number: member.dexNo }),
            this.t('story.register.detail.footer-recruited', { date: member.recruitedAt.slice(0, 10) }),
            ...(member.isBossRecruit ? [this.t('story.register.detail.footer-boss')] : []),
        ].join(' · ');

        const iqGroup = iqGroupFor(member.dexNo, getPMDSpecies(member.species)?.eggGroups ?? []);

        return {
            types: types.map(type => ({ type, words: type })),
            ability: abilityLines.length ? abilityLines.join(' / ') : '—',
            iq: this.t('story.register.detail.iq-group', { iq: iqLabel(member.iq ?? 0), group: iqGroup }),
            xp,
            weak,
            resist,
            held,
            moves,
            moveUser: user,
            footer,
        };
    }

    protected slotLabel(slot: number): string {
        if (slot === 0) return 'LEAD';
        if (slot > 0) return `P${slot}`;
        return 'REST';
    }

    // ─── the cells ───

    /** The same fact the `LEAD` / `P1` chip shows, in words, for the pane. */
    protected slotWords(slot: number): string {
        if (slot === 0) return this.t('story.register.row.slot_lead');
        if (slot > 0) return this.t('story.register.row.slot_party', { slot });
        return this.t('story.register.row.slot_rest');
    }

    private sealWord(member: PmdRosterEntry): string {
        return this.t(
            member.registered === true
                ? 'story.register.seal.registered'
                : 'story.register.seal.unregistered',
        );
    }

    protected heldState(member: PmdRosterEntry): PokemonIconHeld {
        if (!member.heldItem) return 'none';
        return this.isHeldStuck(member) ? 'stuck' : 'held';
    }

    protected typesOf(member: PmdRosterEntry): string {
        return (getPMDSpecies(this.bodyOf(member))?.types ?? []).join(' / ') || '—';
    }

    /** The species whose types and ability it has: its form's while it is fused (doc 113), else its own. */
    private bodyOf(member: PmdRosterEntry): string {
        return fusedFormeSpecies(member) ?? member.species;
    }

    protected abilityOf(member: PmdRosterEntry): string {
        return eosAbilities(this.bodyOf(member)).join(' / ') || '—';
    }

    /**
     * A cell's accessible name — everything its face draws, in words, in
     * the order a player would say it: "Pikachu, level 12, in party,
     * registered, holding Oran Berry". The face is aria-hidden, so whatever
     * is not in here is sighted-only. In select mode it ends with what a
     * press will do: marked or not, or why it cannot be.
     *
     * Its position is the grid's to state — `aria-rowindex` against the
     * whole box and `aria-colindex` — so it is not repeated here.
     */
    /**
     * The camp a resting member is waiting for (doc 65), or null when it has
     * a home, is already in the party (a party member is never benched), or is
     * inside a fusion, where it needs none.
     */
    protected homeNeeded(member: PmdRosterEntry): FriendAreaSlug | null {
        const housing = this.housing();
        if (!housing || member.partySlot >= 0 || this.fusions().insideOf.has(member.id)) return null;
        const home = housingFor(member, housing);
        return home.housed ? null : home.habitat;
    }

    protected needsHomeLine(camp: FriendAreaSlug): string {
        return this.t('story.camp.needs_home', { camp: this.t(friendAreaNameKey(camp)), price: friendAreaPrice(camp) });
    }

    /** What the team calls this Pokémon: its nickname, else its species (`pokemonName`). */
    protected nameOf(member: PmdRosterEntry): string {
        return pokemonName(member);
    }

    /** "Species: Pikachu" under a nicknamed Pokémon's name, else '' (its name already is the species). */
    protected speciesLine(member: PmdRosterEntry): string {
        return validNickname(member.nickname)
            ? this.t('story.nickname.species_line', { species: member.species })
            : '';
    }

    /** "Shown as Unown, arrived as Unown-B" for a Minecraft arrival PMD shows as its species, else ''. */
    protected arrivedLine(member: PmdRosterEntry): string {
        return arrivedAsLine(this.t.bind(this), member.species, member.arrivedAs);
    }

    /** Did it come from another game (`registerOriginBadge`: Cobblemon, brobot)? The detail pane marks it. */
    protected hasOriginMark(member: PmdRosterEntry): boolean {
        return registerOriginBadge(member.origin) !== null;
    }

    protected cellAria(member: PmdRosterEntry): string {
        const parts = [
            this.t('story.register.cell.name', { species: this.nameOf(member), level: member.level }),
        ];
        const species = this.speciesLine(member);
        if (species) parts.push(species);
        const arrived = this.arrivedLine(member);
        if (arrived) parts.push(arrived);
        const other = this.fusedWith(member);
        if (other) parts.push(this.t('story.register.cell.fused', { name: this.nameOf(other) }));
        // "Caught in Cobblemon" / "From Twitch" (owner 2026-12-06), as the detail pane's mark says it.
        const mark = registerOriginBadge(member.origin);
        if (mark) parts.push(this.t(mark.labelKey));
        const homeless = this.homeNeeded(member);
        if (homeless) parts.push(this.t('story.register.cell.homeless', { camp: this.t(friendAreaNameKey(homeless)) }));
        if (member.shiny === true) parts.push(this.t('story.register.cell.shiny'));
        const copies = this.copiesOf(member) ?? 1;
        if (copies > 1) parts.push(this.t('story.register.cell.copies', { count: copies }));
        if (member.favorite === true) parts.push(this.t('story.register.cell.favorite'));
        if (this.townLook()?.id === member.id) parts.push(this.t('story.register.cell.town_look'));
        if (member.partySlot === 0) parts.push(this.t('story.register.cell.leader'));
        else if (member.partySlot > 0) parts.push(this.t('story.register.cell.party'));
        parts.push(
            this.t(
                member.registered === true
                    ? 'story.register.cell.registered'
                    : 'story.register.cell.unregistered',
            ),
        );
        if (member.heldItem) {
            parts.push(
                this.t(
                    this.isHeldStuck(member)
                        ? 'story.register.cell.holding_stuck'
                        : 'story.register.cell.holding',
                    { item: this.itemName(member.heldItem) },
                ),
            );
        }
        if (this.selectMode()) {
            parts.push(
                this.t(
                    this.isPermanent(member)
                        ? 'story.register.cell.anchor'
                        : this.isUnmarkable(member)
                          ? 'story.register.cell.unmarkable'
                          : this.isSelected(member.id)
                          ? 'story.register.cell.selected'
                          : 'story.register.cell.unselected',
                ),
            );
        }
        return parts.join(this.t('story.register.cell.join'));
    }

    /**
     * The ONE cursor: the pane, the hover card and the cell highlight all
     * read it, party cells and storage alike. (The box grid's own cursor is
     * not used for the highlight: before anyone is pointed at, the pane
     * describes the leader, and the grid's cursor starts on the first cell
     * of the page — which is not the leader's once the page has turned.)
     *
     * Every way of reaching a cell ends here — focus by arrow, Tab or click,
     * and a mouse hover — so the pane, the card and the grid's own cursor
     * are one cursor and not three.
     */
    protected pointAt(cell: BoxCell, grid: PmdIconGridDirective<BoxCell>, index: number): void {
        this.cursorKey.set(cell.key);
        grid.pointTo(index);
    }

    /**
     * Mouse hover points the cursor; a TAP does not (doc 29 §3.4).
     * `pointerenter` fires for touch too, and a phantom cursor move before
     * the tap's own activation is the double-fire that gate exists to stop.
     */
    protected hoverAt(
        event: PointerEvent,
        cell: BoxCell,
        grid: PmdIconGridDirective<BoxCell>,
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        this.pointAt(cell, grid, index);
    }

    /** A/Enter/click on a cell: its menu — or, in select mode, its mark. */
    protected pressCell(member: PmdRosterEntry, event: Event): void {
        if (this.selectMode()) {
            this.toggleSelected(member);
            return;
        }
        this.openRowMenu(member, event);
    }

    /**
     * An open party slot has no menu and nothing to mark. Its press says
     * how it fills instead — the one answer a player pressing it is after.
     */
    protected pressOpenSlot(): void {
        this.notice.set(this.t('story.register.party.open_hint'));
    }

    /** "Open party slot (P1)" — the open cell's name, and the pane's title. */
    protected openSlotAria(slot: number): string {
        return this.t('story.register.cell.open_slot', { slot: this.slotLabel(slot) });
    }

    /** Open this cell's actions, anchored to the cell that was activated. */
    protected openRowMenu(member: PmdRosterEntry, event: Event): void {
        this.menuFor = member;
        this.menuMemberId.set(member.id);
        this.rowMenu().openAt(event.currentTarget as HTMLElement);
    }

    /**
     * One of the menu's actions, on the cell the menu was opened from. The
     * menu has already closed and put focus back on that cell.
     */
    protected onRowAction(action: string): void {
        const member = this.menuFor;
        if (!member) return;
        switch (action as RowAction) {
            case 'info':
                this.openDetails(member);
                break;
            case 'wardrobe':
                this.openWardrobe(member);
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
            case 'iq':
                this.panelDetails.set(null);
                this.openPanel('iq', member);
                break;
            case 'favorite':
                void this.toggleFavorite(member);
                break;
            case 'look':
                void this.toggleTownLook(member);
                break;
            case 'forme':
                void this.toggleForme(member);
                break;
            case 'colors':
                void this.switchColors(member);
                break;
            case 'separate':
                void this.separate(member);
                break;
            case 'free':
                void this.releaseOne(member);
                break;
        }
    }

    /**
     * Star it, or take the star off. The box re-reads, so a new favorite
     * moves to the front of storage (and one unstarred on the Favorites tab
     * leaves it); the notice says which happened, in words.
     */
    protected async toggleFavorite(member: PmdRosterEntry): Promise<void> {
        const favorite = member.favorite !== true;
        if (!(await this.save.setFavorite(member.id, favorite))) return;
        this.notice.set(
            this.t(
                favorite ? 'story.register.notice.favorite_on' : 'story.register.notice.favorite_off',
                { name: this.nameOf(member) },
            ),
        );
        await this.refresh();
    }

    /**
     * Switch one of the IQ panel's skills on or off (owner 2026-12-10): saved
     * on the Pokémon at once, said in the notice line in words, and the
     * panel re-reads. Focus stays on the button pressed: the list is
     * tracked by skill name, so the re-read keeps every button in place.
     */
    protected async setIqSkillOn(skill: string, on: boolean): Promise<void> {
        const member = this.panelMember();
        if (!member) return;
        if (!(await this.save.setIqSkillOn(member.id, skill, on))) return;
        this.notice.set(
            this.t(on ? 'story.register.notice.iq_on' : 'story.register.notice.iq_off', {
                name: this.nameOf(member),
                skill,
            }),
        );
        await this.refresh();
    }

    /**
     * Switch it to its other forme, the one it then enters dungeons in
     * (owner 2026-12-07) and is drawn in everywhere outside one: its face
     * here, its walk in town (`spriteVariantFor` reads the kept forme, owner
     * playtest 2026-12-10). Relic Song still switches it in battle. A
     * Pokémon that cannot switch yet never gets here from the menu (the
     * item is refused); the guard is for any other caller.
     */
    protected async toggleForme(member: PmdRosterEntry): Promise<void> {
        const toggle = speciesFormeToggle(member.species);
        if (!toggle || townFormeChoices(member).length === 0) return;
        const target = this.formeTarget(member, toggle);
        const stored = storedFormeValue(target.species);
        if (stored === undefined) return;
        if (!(await this.save.setForme(member.id, stored))) return;
        this.notice.set(
            this.t('story.register.notice.forme', {
                name: this.nameOf(member),
                forme: this.formeName(target.species),
            }),
        );
        await this.refresh();
    }

    /**
     * Switch it to its next look (`nextLook`: usual → alt 1 → … → usual; a
     * toggle with one alt, which every species has today): drawn that way in
     * dungeons, in town and on its portrait. Presence is re-derived at once,
     * as for the Town look, so the party's ghost of us repaints. A Pokémon
     * with no look to pick never gets here from the menu; the guard is for
     * any other caller.
     */
    protected async switchColors(member: PmdRosterEntry): Promise<void> {
        const subject = this.lookSubject(member);
        const choices = subject ? lookChoices(subject) : [];
        if (choices.length === 0) return;
        const next = nextLook(member.look, choices);
        if (!(await this.save.setLook(member.id, next))) return;
        const kind = subject && next !== null ? lookKind(subject.species, next) : null;
        this.notice.set(
            this.t(
                next === null
                    ? 'story.register.notice.colors_usual'
                    : kind === 'original'
                      ? 'story.register.notice.colors_original'
                      : 'story.register.notice.colors_alt',
                { name: this.nameOf(member) },
            ),
        );
        await this.session.reannounceIdentity();
        await this.refresh();
    }

    /**
     * Separate the two of a fusion (doc 113 §3), from either one's menu or
     * page. Asked first; the button goes with the fusion, so focus goes to the
     * one beside it, never to the page body.
     */
    protected async separate(member: PmdRosterEntry): Promise<void> {
        const outcome = await this.fusion.separate(member.id);
        switch (outcome.kind) {
            case 'separated':
                this.notice.set(this.t('story.fusion.done.separated', { name: outcome.name, partner: outcome.partner }));
                break;
            case 'fusion-refused':
                this.notice.set(
                    this.t('story.bag.target.refused', {
                        name: outcome.name,
                        reason: translateLine(outcome.why, (key, params) => this.t(key, params)),
                    }),
                );
                break;
            default:
                return;
        }
        await this.refresh();
        if (outcome.kind !== 'separated' || this.panel() !== 'details' || this.destroyRef.destroyed) return;
        afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>('.action.nickname')?.focus(), { injector: this.injector });
    }

    /**
     * Make this Pokémon the Town look, or end it (the town draws the leader
     * again). Presence is re-derived at once, so the party's ghost of us
     * changes body without waiting for a heartbeat; the walker itself is
     * redrawn when the dialog closes, as after a leader swap.
     */
    protected async toggleTownLook(member: PmdRosterEntry): Promise<void> {
        const on = this.townLook()?.id !== member.id;
        if (!(await this.save.setTownLook(on ? member.id : null))) {
            this.notice.set(this.insideLine(member) ?? '');
            return;
        }
        this.notice.set(
            on
                ? this.t('story.register.notice.town_look_on', { name: this.nameOf(member) })
                : this.t('story.register.notice.town_look_off'),
        );
        await this.session.reannounceIdentity();
        await this.refresh();
    }

    protected async makeLeader(member: PmdRosterEntry): Promise<void> {
        if (this.refusesToJoin(member)) return;
        await this.save.setLeader(member.id);
        this.notice.set(this.leaderLine(member));
        // Everything presence says about us describes the LEADER — the species
        // teammates dress our ghost as, the level their sidebar reads, and the
        // seal it carries (doc 28 §2). Re-derived from the save rather than
        // patched from this row, so the roster stays the single writer.
        await this.session.reannounceIdentity();
        await this.refresh();
    }

    /**
     * What Make leader says. A Town look on another Pokémon keeps drawing in
     * town whoever leads (owner 2026-12-06), so the line says so and names
     * the menu entry that ends it (#7367: a player changed leader and still
     * saw the old one in town). The menu's own label is passed in, so the
     * line and the menu cannot disagree in any language.
     */
    private leaderLine(member: PmdRosterEntry): string {
        const look = this.townLook();
        if (!look || look.id === member.id) {
            return this.t('story.register.notice.leader', { name: this.nameOf(member) });
        }
        return this.t('story.register.notice.leader_town_look', {
            name: this.nameOf(member),
            look: this.nameOf(look),
            end: this.t('story.register.menu.town_look_end'),
        });
    }

    /** One that may neither lead nor join, for want of a home or inside a fusion, says why. */
    private refusesToJoin(member: PmdRosterEntry): boolean {
        const homeless = this.homeNeeded(member);
        const why = this.insideLine(member) ?? (homeless ? this.needsHomeLine(homeless) : null);
        if (why) this.notice.set(why);
        return why !== null;
    }

    protected async toParty(member: PmdRosterEntry): Promise<void> {
        if (this.refusesToJoin(member)) return;
        const ok = await this.save.moveToParty(member.id);
        this.notice.set(
            ok
                ? this.t('story.register.notice.joined', { name: this.nameOf(member) })
                : this.t('story.register.notice.party-full', PARTY_SIZE_PARAMS),
        );
        await this.refresh();
    }

    protected async toStorage(member: PmdRosterEntry): Promise<void> {
        await this.save.moveToStorage(member.id);
        this.notice.set(this.t('story.register.notice.stored', { name: this.nameOf(member) }));
        await this.refresh();
    }

    protected itemName(itemId: string): string {
        return itemNameText(itemId, (key, params) => this.t(key, params));
    }

    /**
     * A Sticky Trap glued this member's held item on (doc 30 §1.4). Every
     * way OUT of a held item asks this first: it cannot be taken back,
     * swapped for something else, or otherwise routed into the bag where
     * the bag's own sticky rules would no longer apply to it.
     */
    protected isHeldStuck(member: PmdRosterEntry): boolean {
        return this.heldItems.isStuck(member);
    }

    /**
     * Give a held item from the bag, swapping any current one back in
     * (`HeldItemService`, the swap the town Bag's Give uses too: the cap,
     * the make-room offer, stuck items and the leader's presence).
     */
    protected async give(itemId: string): Promise<void> {
        const member = this.panelMember();
        if (!member) return;
        const outcome = await this.heldItems.give(member.id, itemId, 'bag');
        this.notice.set(this.heldLine(outcome, member, 'give'));
        this.closePanel();
        await this.refresh();
    }

    protected async take(member: PmdRosterEntry): Promise<void> {
        if (!member.heldItem) return;
        const outcome = await this.heldItems.take(member.id);
        this.notice.set(this.heldLine(outcome, member, 'take'));
        if (outcome.kind === 'took') await this.refresh();
    }

    /** A give's or a take's one line, refusals by name ("why can't I?" on screen). */
    private heldLine(outcome: HeldItemOutcome, member: PmdRosterEntry, action: 'give' | 'take'): string {
        switch (outcome.kind) {
            case 'given': {
                const holding = this.t('story.register.notice.holding', {
                    name: outcome.name,
                    item: this.itemName(outcome.itemId),
                });
                // A Mega Stone: what holding it means (Discord, 2026-12-04/06).
                const mega = megaHoldHintForEntry(member, outcome.itemId);
                return mega
                    ? `${holding} ${translateLine(megaHoldTownLine(mega, outcome.name), (key, params) => this.t(key, params))}`
                    : holding;
            }
            case 'took':
                return this.t('story.register.notice.took', { item: this.itemName(outcome.itemId) });
        }
        const held = this.itemName(outcome.held ?? member.heldItem ?? '');
        switch (outcome.reason) {
            case 'stuck':
                return this.t('story.bag.sticky.heldBlocked', { item: held, pokemon: this.nameOf(member) });
            case 'fused':
                return this.t('story.fusion.blocked', { name: outcome.name, other: outcome.into ?? '' });
            case 'awaiting-rescue':
                return this.t('story.register.notice.held-awaiting-rescue', { name: outcome.name });
            case 'no-room':
                return this.t(
                    action === 'give'
                        ? 'story.register.notice.swap-no-room'
                        : 'story.register.notice.take-no-room',
                    { item: held },
                );
            default:
                return this.t('story.register.notice.item-gone');
        }
    }

    private async refresh(): Promise<void> {
        this.sync.markDirty(); // hub checkpoint (doc 09 §2)
        const profile = await this.save.getProfile();
        this.rankPoints.set(moveRankPointsOf(profile.moveRanks));
        this.anchors.set({
            heroRosterId: profile.heroRosterId,
            partnerRosterId: profile.partnerRosterId,
        });
        const lookId = townLookIdOf(profile);
        const look = lookId ? (await this.save.getTownLook()).look : undefined;
        this.townLook.set(look && look.id === lookId ? look : null);
        this.capUsed.set(await this.save.getRosterCount());
        const roster = await this.save.getRoster();
        this.fusions.set(fusionLinks(roster));
        this.housing.set(await this.save.campHousing(roster));
        const [party, bag, bindings] = await Promise.all([
            this.save.queryRoster({
                page: 0,
                pageSize: MAX_PARTY_SLOT + 1,
                sort: 'recruited-desc',
                filters: { ...defaultRosterFilters(), shelf: 'party' },
            }),
            this.save.getBag(),
            // As the town menu reads them: a save that cannot answer binds nothing.
            this.carriedEgg.itemBindings().catch((): RosterStatusBag['bindings'] => []),
            this.store.reload(),
            this.store.filters().duplicates ? this.countRosterCopies() : undefined,
            this.selectMode() && this.store.filters().duplicates ? this.countSpares() : undefined,
        ]);
        this.statusBag.set({ rows: bag, bindings });
        this.party.set([...party.rows].sort((a, b) => a.partySlot - b.partySlot));
        const rows = this.onScreen();
        // Keep an open sub-panel in sync with give/take/level changes — and
        // close it outright if its Pokémon left the page under it, since a
        // panel about nobody has no Back target either.
        const open = this.panelMemberId();
        if (open) {
            const member = rows.find(m => m.id === open);
            if (!member) this.closePanel();
            else if (this.panel() === 'details') this.panelDetails.set(this.buildDetails(member));
        }
        // Marks are NOT pruned to the screen: a box is many pages, and
        // marking across them is the point of a select mode. "Set free (n)"
        // counts every mark and the confirm names the count, so a mark on
        // another page is never a surprise.
        void this.loadPortraits(rows);
        this.prizes.set(await this.registry.pendingPrizes());
        // The queue may have been filled by a previous session, so the notice
        // cannot wait for this one to write something.
        await this.registry.refreshSyncStatus();
        this.bagHeldItems.set(
            bag
                .filter(e => e.qty > 0 && getItemDef(e.itemId)?.category === 'held')
                .map(e => ({ itemId: e.itemId, name: this.itemName(e.itemId), qty: e.qty })),
        );
    }
}
