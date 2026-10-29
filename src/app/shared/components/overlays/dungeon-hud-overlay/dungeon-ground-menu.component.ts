import { TutorialSkipControlsService } from '../../../../core/services/tutorial-skip/tutorial-skip-controls.service';
import {
    afterRenderEffect,
    ChangeDetectionStrategy,
    Component,
    computed,
    DestroyRef,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Listbox, Option } from '@angular/aria/listbox';
import { TranslationService } from '@singularity/ngx-utils';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import {
    ALLY_TACTICS,
    allyTacticHintKey,
    allyTacticLabelKey,
    DungeonTurnStore,
    heldTakeRefusal,
    heldTakeRefusalLogLine,
    leaderSwitchRefusal,
    leaderSwitchRefusalKey,
    logLine,
    translateLine,
} from '../../../lib/dungeon/turn-system';
import type {
    AllyTactic,
    HeldTakeRefusal,
    InventoryItem,
    LogLine,
} from '../../../lib/dungeon/turn-system';
import {
    downedTargetRows,
    itemNeedsPartyTarget,
    itemRestoresOneMove,
    itemRevivesTeammate,
    moveRestoreRows,
    partyTargetRows,
} from '../../../lib/items/item-target';
import type {
    MoveRestoreRow,
    PartyTargetMember,
    PartyTargetRow,
} from '../../../lib/items/item-target';
import { megaEligibility } from '../../../lib/pokemon-data';
import { canLearnMove, canLinkAt, linkBoxRequiredAt } from '../../../lib/dungeon/progression';
import { BALANCE } from '../../../config/balance.config';
import { DungeonActionService } from '../../../../core/services/dungeon-action/dungeon-action.service';
import { UnstuckService } from '../../../../core/services/dungeon-action/unstuck.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../../core/services/dungeon-run/dungeon-run.service';
import { AudioSettingsDialogComponent } from '../../dialog/audio-settings-dialog/audio-settings-dialog.component';
import { openStatusPanel } from '../../dialog/status-panel-dialog/status-panel-dialog.component';
import { openPartyStatus } from '../../dialog/party-status-dialog/party-status-dialog.component';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import {
    LINK_BOX_ITEM_ID,
    describeItem,
    getItemDef,
    isThrowOnlyItem,
} from '../../../config/item-registry';
import { describeMove } from '../../../lib/pokemon-data';
import { AppEvents, EventBus } from '../../../events';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { DIALOG_PAGE_ACTIONS, INPUT_ACTIONS } from '../../../config/input-bindings.config';
import { DialogPageInputService } from '../../../../core/services/input/dialog-page-input.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { confirmFriendlyFire } from './friendly-fire-confirm';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { DebugToolsService } from '../../../../core/services/debug-tools/debug-tools.service';

type MenuState =
    | 'closed'
    | 'main'
    | 'moves'
    | 'items'
    | 'throw'
    | 'item-action'
    | 'give-target'
    /**
     * Who the item is used ON (owner, 2026-09-21). ONE picker, two lists,
     * because there are exactly two answers to "who?" and no item asks both:
     *
     * - our own living party members, one row each, carrying the fact this
     *   item makes relevant — for items that HAVE a per-Pokémon target, and
     *   only when there is more than one member to choose between;
     * - the teammates the host has DOWN on this floor, for a reviving item
     *   (doc 10 §5) — that row spends the seed on somebody else's client.
     *
     * See `useSelectedItem` for which list opens, and `useTargets` for how
     * one row type serves both.
     */
    | 'use-target'
    /**
     * WHICH MOVE an Elixir tops up (owner, 2026-09-22). The second half of
     * "use this on…": a single-move PP item used to pick the first depleted
     * slot on its own, which spent a 10-PP drink on whatever happened to be
     * first rather than on the move the player is about to need. Opens after
     * the target picker when there is one, and straight from Use when there
     * is not (a solo run). A Max Elixir never opens it — it reaches every
     * slot, so there is nothing to choose.
     */
    | 'restore-move'
    /** Party roster: the leader (what they hold), then one row per ally (its standing order). */
    | 'party'
    /** One member: Tactics / Switch to them (doc 30 §1.5) / Take the held item (#3111); the leader gets Take alone. */
    | 'party-member'
    /** The seven orders, as a single-select listbox. */
    | 'tactics'
    /** One row per GAP between move slots: chain it, or break it (doc 30 §1.6). */
    | 'link-moves';

/**
 * Gamepad actions for the ground menu, registered on LibGamepadService.
 * Names are dungeon-specific so they never collide with the
 * `libGameMenu*` actions the main-menu overlay registers. Keyboard stays
 * on the document keydown host listener (Tab/arrows/Enter/Backspace), so these map
 * gamepad buttons only.
 */
const PAD_ACTIONS = {
    TOGGLE: 'dungeonGroundMenuToggle',
    UP: 'dungeonGroundMenuUp',
    DOWN: 'dungeonGroundMenuDown',
    /**
     * Turn the bag's page — and nothing else, on any page of this menu.
     * Right used to be a second A and Left a second B (the "console idiom"),
     * which is how a d-pad Right meant to page the bag used the item instead
     * (owner playtest 2026-10-07). See `turnPage`.
     */
    LEFT: 'dungeonGroundMenuLeft',
    RIGHT: 'dungeonGroundMenuRight',
    CONFIRM: 'dungeonGroundMenuConfirm',
    BACK: 'dungeonGroundMenuBack',
} as const;

/** A row of the party-member submenu (`memberActions`). */
type MemberAction = 'tactics' | 'switch' | 'take';

/** One step of the cursor, from whichever of the four inputs sent it. */
type MenuDirection = 'up' | 'down' | 'left' | 'right';

@Component({
    selector: 'app-dungeon-ground-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '(document:keydown)': 'onGlobalKeydown($event)',
    },
    imports: [Listbox, Option, PmdCursorListDirective, PmdCursorRailComponent, PmdCursorRowDirective],
    template: `
        @if (menuState() !== 'closed') {
        <!-- A pointer convenience: Escape / B close the menu. -->
        <div class="ground-menu-backdrop" aria-hidden="true" (click)="closeMenu()"></div>
        <div class="ground-menu">
            @switch (menuState()) { @case ('main') {
            <div class="menu-title">{{ t('dungeon.hud.menu.actions') }}</div>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 0"
                (mouseenter)="selectIndex(0)"
                (click)="openMoves()">
                Moves
            </button>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 1"
                (mouseenter)="selectIndex(1)"
                (click)="openItems()"
                [disabled]="store.inventory().length === 0">
                Items
            </button>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 2"
                (mouseenter)="selectIndex(2)"
                (click)="openThrow()"
                [disabled]="store.inventory().length === 0">
                Throw
            </button>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 3"
                (mouseenter)="selectIndex(3)"
                (click)="doWait()">
                Wait
            </button>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 4"
                (mouseenter)="selectIndex(4)"
                (click)="openAudioSettings()">
                Options
            </button>
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 5"
                (mouseenter)="selectIndex(5)"
                (click)="openParty()">
                Party
            </button>
            <!-- The numbers behind the HUD's two arrows (doc 30 §3.1): every
                 stage, the action-speed rule in words, and each active
                 modifier with what it contributes. -->
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 6"
                (mouseenter)="selectIndex(6)"
                (click)="openStatus()">
                {{ t('story.status.open') }}
            </button>
            <!-- Co-op party status: human teammates' HP, conditions and the
                 measured ping to each. "Party" above is the recruited team;
                 this is the online one, hence its own word. -->
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 7"
                (mouseenter)="selectIndex(7)"
                (click)="openPartyStatus()">
                {{ t('story.party.status.open') }}
            </button>
            <!-- Unstuck (co-op ticket 2026-10-06): frees the controls when the
                 game stops answering — never a turn, never a step. Cooling
                 down it stays readable (aria-disabled, never the disabled
                 attribute) and says how long is left. -->
            <button type="button"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === 8"
                [class.refused]="unstuckWaitSecs() > 0"
                [attr.aria-disabled]="unstuckWaitSecs() > 0"
                (mouseenter)="selectIndex(8)"
                (click)="doUnstuck()">
                <span class="item-name">{{ t('dungeon.hud.menu.unstuck') }}</span>
                @if (unstuckWaitSecs() > 0) {
                <span class="item-count">{{
                    t('dungeon.hud.unstuck.cooldown', { seconds: unstuckWaitSecs() })
                }}</span>
                }
            </button>
            @if (canRest()) {
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === 9"
                (mouseenter)="selectIndex(9)"
                (click)="doRest()">
                Rest (save & leave)
            </button>
            }
            @if (canMega()) {
            <button type="button"
                class="menu-item mega-item"
                [class.selected]="selectedIndex() === megaIndex()"
                (mouseenter)="selectIndex(megaIndex())"
                (click)="doMegaEvolve()">
                ⚡ Mega Evolve
            </button>
            }
            @if (tutorialSkip.eligible()) {
                <button type="button" class="menu-item" [class.selected]="selectedIndex() === skipIndex()"
                    [disabled]="tutorialSkip.busy()" (mouseenter)="selectIndex(skipIndex())"
                    (click)="skipTutorial()">{{ t('story.tutorial.skip.label') }}</button>
            }
            } @case ('party') {
            <div class="menu-title">{{ t('story.party.menu.title') }}</div>
            <!-- The leader is row 0, so a solo run still has a row: their
                 held item (or a dash) where an ally shows its order. -->
            @for (member of partyMembers(); track member.id; let i = $index) {
            <button type="button"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                [attr.aria-label]="member.aria"
                (mouseenter)="selectIndex(i)"
                (click)="openMember(member.id)">
                <span class="item-name">{{ member.label }}</span>
                <span class="item-count">{{ member.fact }}</span>
            </button>
            } } @case ('party-member') {
            <div class="menu-title">{{ selectedMemberName() }}</div>
            <!-- ONE row model (memberActions): Tactics / Switch / Take for an
                 ally, Take alone for the leader. A refused row is
                 aria-disabled, never the disabled attribute: the reason (a
                 foe is next to you, the bag is full) is exactly what the
                 player needs to read, and a disabled button hides the row
                 from the screen reader that would have announced it
                 (doc 29 §3.2, same call). -->
            @for (action of memberActions(); track action.id; let i = $index) {
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === i"
                [class.refused]="action.refused"
                [attr.aria-disabled]="action.refused ? 'true' : null"
                [attr.aria-label]="action.aria"
                (mouseenter)="selectIndex(i)"
                (click)="selectMemberAction(action.id)">
                {{ action.label }}
            </button>
            }
            } @case ('tactics') {
            <div class="menu-title">{{ t('story.party.tactics.title') }}</div>
            <!-- @angular/aria Listbox: roving tabindex (ONE tab stop), arrows
                 + Home/End + typeahead from the library, follow-selection so
                 the cursor IS the answer — the radio-list read. The pad d-pad
                 is re-dispatched onto the focused option as a real keydown
                 (doc 29 §3.3), so pad and keyboard are one code path. -->
            <div
                #tacticList
                ngListbox
                class="tactic-list"
                focusMode="roving"
                selectionMode="follow"
                orientation="vertical"
                [values]="tacticValues()"
                (valuesChange)="onTacticValues($event)"
                [attr.aria-label]="t('story.party.tactics.aria', { name: selectedMemberName() })">
                @for (tactic of tactics; track tactic) {
                <button
                    ngOption
                    type="button"
                    class="menu-item tactic-option"
                    [value]="tactic"
                    [label]="t(labelKey(tactic))">
                    <span class="item-name">{{ t(labelKey(tactic)) }}</span>
                </button>
                }
            </div>
            } @case ('moves') {
            <div class="menu-title">{{ t('dungeon.hud.menu.moves') }}</div>
            @for (slot of moveSlots(); track slot.name; let i = $index) {
            <button type="button"
                class="menu-item move-item"
                [class.selected]="selectedIndex() === i"
                [attr.aria-label]="moveAriaLabel(i)"
                (mouseenter)="selectIndex(i)"
                (click)="selectMove(slot.name)"
                [disabled]="slot.currentPp <= 0 || slot.sealed">
                <span class="move-name">
                    <!-- The chain bracket, EoS-style: a glyph on every slot a
                         link passes through, so a three-link reads as one
                         block rather than three unrelated rows. Marker AND
                         word (the aria-label above), never colour alone
                         (WCAG 1.4.1) — the same call the sticky-item mark
                         below makes. -->
                    @if (linkGlyph(i); as glyph) {
                    <span class="link-mark" aria-hidden="true">{{ glyph }}</span>
                    }
                    {{ slot.name }}{{ slot.sealed ? ' (sealed)' : '' }}
                    @if (slot.hitsAllies) {
                    <span class="ally-warn" [class.armed]="(slot.alliesInBlast ?? 0) > 0">
                        · hits allies
                    </span>
                    }
                </span>
                <span class="move-pp" [class.empty]="slot.currentPp <= 0">
                    {{ slot.currentPp }}/{{ slot.maxPp }}
                </span>
            </button>
            } @if (canArrangeLinks()) {
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === moveSlots().length"
                (mouseenter)="selectIndex(moveSlots().length)"
                (click)="openLinkMoves()">
                {{ t('story.moves.link.open') }}
            </button>
            } } @case ('link-moves') {
            <div class="menu-title">{{ t('story.moves.link.title') }}</div>
            @for (gap of linkGaps(); track gap.index; let i = $index) {
            <button type="button"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                [class.refused]="!gap.linked && (!gap.canLink || gap.needsBox)"
                [attr.aria-pressed]="gap.linked"
                [attr.aria-disabled]="
                    !gap.linked && (!gap.canLink || gap.needsBox) ? 'true' : null
                "
                [attr.aria-label]="gap.aria"
                (mouseenter)="selectIndex(i)"
                (click)="toggleLink(i)">
                <span class="item-name">{{ gap.label }}</span>
                <span class="item-count">{{ gap.state }}</span>
            </button>
            } } @case ('items') {
            <div class="menu-title counted">
                {{ t('dungeon.hud.menu.items') }}
                <!-- Slots, not rows: one per stack, which is what bagCap limits -->
                <span class="capacity">
                    <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                    <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                </span>
            </div>
            } @case ('throw') {
            <div class="menu-title counted">
                {{ t('dungeon.hud.menu.throw') }}
                <span class="capacity">
                    <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                    <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                </span>
            </div>
            } @case ('item-action') {
            <div class="menu-title">{{ getItemName(pendingItemKey()) }}</div>
            @for (action of itemActions(); track action; let i = $index) {
            <button type="button"
                class="menu-item"
                [class.selected]="selectedIndex() === i"
                (mouseenter)="selectIndex(i)"
                (click)="selectItemAction(action)">
                {{ action }}
            </button>
            }
            } @case ('use-target') {
            <!-- Body rows are never greyed out and never range-gated (doc 10
                 §5, owner 2026-09-21 — "use and choose a teammate"): their
                 fact carries WHERE the teammate fell and how far that is,
                 which is information, not a refusal. -->
            <div class="menu-title">{{ useTargetTitle() }}</div>
            @for (row of useTargets(); track row.id; let i = $index) {
            <button type="button"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                [class.refused]="row.disabled"
                [attr.aria-disabled]="row.disabled ? 'true' : null"
                [attr.aria-label]="targetAriaLabel(row)"
                (mouseenter)="selectIndex(i)"
                (click)="useOnTarget(row.id)">
                <span class="item-name">{{ targetName(row) }}</span>
                <span class="item-count">{{ targetFact(row) }}</span>
            </button>
            }
            } @case ('restore-move') {
            <!-- One row per move slot, in slot order — the same four rows the
                 Moves page shows, with the PP column that matters here. A full
                 slot is aria-disabled rather than removed (doc 29 §3.2): the
                 PP a move already has is exactly what a player is comparing. -->
            <div class="menu-title">{{ t('story.bag.restore.title') }}</div>
            @for (row of restoreRows(); track row.name; let i = $index) {
            <button type="button"
                class="menu-item move-item"
                [class.selected]="selectedIndex() === i"
                [class.refused]="row.disabled"
                [attr.aria-disabled]="row.disabled ? 'true' : null"
                [attr.aria-label]="restoreAriaLabel(row)"
                (mouseenter)="selectIndex(i)"
                (click)="restoreMove(row.name)">
                <span class="item-name">{{ row.name }}</span>
                <span class="move-pp">{{ targetFact(row) }}</span>
            </button>
            } } @case ('give-target') {
            <div class="menu-title">{{ t('dungeon.hud.menu.give_to') }}</div>
            @for (member of giveTargets(); track member.id; let i = $index) {
            <button type="button"
                class="menu-item item-entry"
                [class.selected]="selectedIndex() === i"
                [class.stuck]="member.stuck"
                [attr.aria-disabled]="member.stuck ? 'true' : null"
                (mouseenter)="selectIndex(i)"
                (click)="giveToTarget(member.id)">
                <span class="item-name">{{ member.name }}</span>
                <span class="item-count">{{ member.holding }}</span>
            </button>
            } } }
            @if (menuState() === 'items' || menuState() === 'throw') {
            <div class="pane">
                <ul
                    class="menu-scroll"
                    [appPmdCursorList]="inventoryItems()"
                    pageSize="auto"
                    arrowsOut="pass"
                    [pageKeepsRow]="true"
                    #itemList="appPmdCursorList"
                    [ariaLabel]="t(menuState() === 'items' ? 'dungeon.hud.menu.items' : 'dungeon.hud.menu.throw')">
                    @for (slot of itemList.window(); track slot.index) {
                    @let item = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <button
                            type="button"
                            class="menu-item item-entry"
                            [class.selected]="slot.active"
                            [class.stuck]="item.sticky"
                            [attr.aria-disabled]="item.sticky ? 'true' : null"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            [attr.aria-label]="itemAriaLabel(item)"
                            (pointerenter)="hoverItem($event, itemList, slot.index)"
                            (click)="menuState() === 'items' ? selectItem(slot.index) : throwSlot(slot.index)">
                            <span class="item-name">
                                {{ getItemName(item.itemKey) }}
                                <!-- Marker + word, never colour alone (WCAG 1.4.1) -->
                                @if (item.sticky) {
                                <span class="sticky-mark">🔒 {{ stickyMark() }}</span>
                                }
                            </span>
                            <span class="item-count">x{{ item.count }}</span>
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="itemList" />
            </div>
            }
            @if (menuState() !== 'main') {
            <!-- Fixed-height slot: hover swaps the text without resizing the
                 menu (a growing info line shifted rows under the cursor and
                 hover-looped between two entries) -->
            <div class="menu-info">{{ infoText() }}</div>
            }
        </div>
        }
    `,
    styleUrls: ['../pmd-menu-panel.scss'],
    styles: [
        `
            /* Ground-menu-only additions over the shared pmd-menu-panel rules */
            /* The bag window owns a definite design-space box so its
               pageSize="auto" list can measure available rows rather than
               measuring its own content. */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(var(--ui-box-h, 1080px) * 0.4);
            }

            .menu-scroll {
                list-style: none;
                margin: 0;
                padding: 0;
            }

            .menu-scroll .menu-item {
                box-sizing: border-box;
                min-height: calc(26px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .move-item {
                gap: 16px;
            }

            /* Roving focus marks the CURSOR row; aria-selected marks the
               standing ORDER. Two different facts, two different cues, and
               neither is colour alone (WCAG 1.4.1): the order gets a ▶
               glyph, the cursor the same wash every other menu row uses
               plus a real focus ring (pmd-menu-panel's focus-visible). */
            .tactic-option[aria-selected='true'] .item-name::before {
                content: '▶ ';
            }

            .tactic-option:focus {
                background: rgba(255, 255, 255, 0.15);
            }

            /* A refused row (Switch, Take, a link) stays focusable and
               readable (aria-disabled, never disabled) — the info line says
               why. */
            .menu-item.refused {
                opacity: 0.55;
            }

            /* Room-wide moves hit teammates too (canon) — flag it in the
               list, and brighten it when someone is in the blast right now. */
            .ally-warn {
                color: var(--pmd-warn);
            }

            .ally-warn.armed {
                color: #ff8a65;
                font-weight: bold;
            }

            /* The chain bracket down the left of a linked run (doc 30 §1.6).
               Gold like every other "this is arranged, not incidental" mark
               in the HUD, and fixed-width so the move names below it still
               line up with the unlinked ones above. */
            .link-mark {
                display: inline-block;
                width: 1em;
                margin-right: 2px;
                color: var(--pmd-gold);
            }

            .move-pp {
                opacity: 0.7;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* A light red: Material's 500 (#f44336) was 3.7:1 on the panel,
               under AA for a 12px label, and this has to clear 4.5:1 on the
               cursor row's wash too (menu-panel.layout.spec). */
            .move-pp.empty {
                color: #ffabab;
                opacity: 1;
            }

            /* Sticky pile (doc 30 §1.4). The dim is the SECOND signal — the
               row already says "🔒 Stuck" in words, so a player who can't
               tell these greys apart still knows why Use does nothing. */
            .item-entry.stuck {
                opacity: 0.65;
            }

            .sticky-mark {
                margin-left: 6px;
                color: var(--pmd-warn);
                font-size: calc(11px * var(--ui-font-scale, 1));
                white-space: nowrap;
            }
        `,
    ],
})
export class DungeonGroundMenuComponent {
    protected readonly tutorialSkip = inject(TutorialSkipControlsService);
    protected skipIndex(): number { return (this.canRest() ? 10 : 9) + (this.canMega() ? 1 : 0); }
    protected skipTutorial(): void { this.closeMenu(); void this.tutorialSkip.request(); }

    protected readonly store = inject(DungeonTurnStore);
    private readonly actionService = inject(DungeonActionService);
    protected readonly unstuck = inject(UnstuckService);
    private readonly crashReports = inject(CrashReportService);
    /** The clock the Unstuck cooldown is read against (`tickUnstuckCooldown`). */
    private readonly now = signal(Date.now());
    private unstuckTimer?: ReturnType<typeof setInterval>;
    /** Whole seconds until Unstuck can be used again (0 = ready). */
    protected readonly unstuckWaitSecs = computed(() =>
        Math.ceil(Math.max(0, this.unstuck.readyAt() - this.now()) / 1000),
    );
    private readonly sceneService = inject(SceneService);
    private readonly dialogService = inject(DialogService);
    private readonly runService = inject(DungeonRunService);
    /**
     * One translator for the whole menu. The sticky-item copy
     * (`story.bag.sticky.*`) and the party orders (`story.party.*`) are both
     * keyed because they are UI text a player reads in three languages. The
     * combat-log lines around them are still inline English — that is the
     * documented gap (CLAUDE.md), not a new one: a keyed line here does not
     * make `addMessage` callers keyed.
     */
    private readonly trans = inject(TranslationService);
    private readonly doc = inject(DOCUMENT);

    protected readonly tactics = ALLY_TACTICS;
    protected readonly labelKey = allyTacticLabelKey;

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /** Rest needs a real run to park — free-roam debug has nothing to save. */
    protected readonly canRest = computed(() => this.runService.isActive());
    /** Leader can mega-evolve now (holds a stone / knows Dragon Ascent, not yet mega). */
    protected readonly canMega = computed(() => {
        const p = this.store.playerEntity();
        return (
            !!p &&
            !p.megaForme &&
            !!megaEligibility(p.speciesName, p.heldItem, p.moves)
        );
    });
    /** Menu index of the Mega Evolve entry (after Co-op Status, Unstuck and the optional Rest). */
    protected megaIndex(): number {
        return this.canRest() ? 10 : 9;
    }
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);
    private readonly pageInput = inject(DialogPageInputService);
    private readonly bindings = inject(InputBindingsService);
    /** The left stick's last direction, for one step per deflection. */
    private stickDirection: MenuDirection | null = null;

    /**
     * The debug-tools gate reserves ESC for the dungeon-generator dialog
     * (scene hotkey). Asked at press time, as the scene's handler asks it, so
     * the two never both act on one ESC or both decline it.
     */
    private readonly debugTools = inject(DebugToolsService);

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);
    /** The bag item whose Use/Give/Throw submenu is open. */
    protected readonly pendingItemKey = signal('');
    protected readonly itemActions = computed(() => {
        const item = getItemDef(this.pendingItemKey());
        const actions: ('Use' | 'Give' | 'Throw' | 'Sell')[] =
            item && isThrowOnlyItem(item) ? ['Give', 'Throw'] : ['Use', 'Give', 'Throw'];
        if (this.canSell()) actions.push('Sell');
        return actions;
    });
    /**
     * Where we came from, per submenu level: backing out returns the
     * cursor to the entry you were on, not to the top of the parent menu
     * (resetting to 0 made every B press lose your place).
     */
    private readonly returnStack: { state: MenuState; index: number }[] = [];

    /** The Items/Throw titles' counter params — live, so a pickup moves it. */
    protected readonly bagCapacity = computed(() => ({
        used: this.store.inventorySlots(),
        max: this.store.bagCap(),
    }));

    protected readonly moveSlots = computed(() => {
        return this.store.playerEntity()?.moveSlots ?? [];
    });

    protected readonly inventoryItems = computed((): InventoryItem[] => {
        return this.store.inventory();
    });

    /**
     * Live info line for whatever the cursor rests on (doc 08): move effect
     * text in the moves list, item effect text in the item/throw lists and
     * the per-item action submenu.
     */
    protected readonly infoText = computed(() => {
        const state = this.menuState();
        const idx = state === 'items' || state === 'throw'
            ? this.itemList()?.cursor() ?? this.selectedIndex()
            : this.selectedIndex();
        if (state === 'moves') {
            const slot = this.moveSlots()[idx];
            if (!slot) return this.canArrangeLinks() ? this.linkHint() : '';
            return describeMove(slot.name);
        }
        if (state === 'link-moves') {
            return this.linkHint();
        }
        if (state === 'restore-move') {
            // What the move DOES, exactly as the Moves page describes it —
            // which is how a player decides the PP is worth spending here.
            const row = this.restoreRows()[idx];
            return row ? describeMove(row.name) : '';
        }
        if (state === 'items' || state === 'throw') {
            const item = this.inventoryItems()[idx];
            return item ? describeItem(item.itemKey) : '';
        }
        if (state === 'use-target' && this.pendingItemRevives()) {
            // The body list says "no range requirement" out loud, because the
            // seed reaching across the floor is the surprising part.
            return this.t('story.party.revive.hint', {
                item: this.getItemName(this.pendingItemKey()),
            });
        }
        if (state === 'item-action' || state === 'give-target' || state === 'use-target') {
            return describeItem(this.pendingItemKey());
        }
        if (state === 'tactics') {
            return this.t(allyTacticHintKey(this.tacticValues()[0]));
        }
        if (state === 'party-member') {
            const action = this.memberActions()[idx]?.id;
            const refusal = this.switchRefusal();
            if (action === 'switch' && refusal) return this.t(leaderSwitchRefusalKey(refusal));
            if (action === 'take') return this.takeInfo();
            return this.t('story.party.menu.hint');
        }
        if (state === 'party') {
            return this.t('story.party.menu.hint');
        }
        return '';
    });

    /**
     * Does the pending item bring a fallen teammate back (doc 10 §5)?
     *
     * Asked of the REGISTRY effect, not of the two seed ids: a third reviving
     * item would otherwise be usable from the bag everywhere except on the
     * one thing it is for.
     */
    protected readonly pendingItemRevives = computed(() =>
        itemRevivesTeammate(getItemDef(this.pendingItemKey())),
    );

    /** Give targets: the leader + living allies, with what they hold now. */
    protected readonly giveTargets = computed(() => {
        const player = this.store.playerEntity();
        const members = [
            ...(player
                ? [
                      {
                          id: player.id,
                          name: `${player.speciesName} (you)`,
                          held: player.heldItem,
                          stuck: player.heldItemSticky === true,
                      },
                  ]
                : []),
            ...this.store.allyEntities().map(a => ({
                id: a.id,
                name: a.speciesName,
                held: a.heldItem,
                stuck: a.heldItemSticky === true,
            })),
        ];
        return members.map(m => ({
            id: m.id,
            name: m.name,
            // A stuck holder is marked in the LIST, not just refused after
            // the pick (doc 30 §1.4) — the whole point of the give menu is
            // to show what a hand-over would cost before it happens.
            stuck: m.stuck && !!m.held,
            heldKey: m.held ?? null,
            holding: m.held
                ? `holds ${ITEM_CONFIGS[m.held]?.name ?? m.held}${
                      m.stuck ? ` 🔒 ${this.stickyMark()}` : ''
                  }`
                : 'holds nothing',
        }));
    });

    // ─── Use on… : the item target picker (owner, 2026-09-21) ───

    /**
     * Who a used item may land on: the leader first, then every living ally.
     *
     * The store's snapshot is already the right list — it drops fainted
     * allies and peer mirrors before the HUD ever sees them (doc 10 §2:
     * a peer's Pokémon is theirs to feed, and throwing is still how you help
     * one) — so this is a projection, never a second filter that could drift
     * from the engine's.
     */
    protected readonly targetMembers = computed<PartyTargetMember[]>(() => {
        const player = this.store.playerEntity();
        const entities = [...(player ? [player] : []), ...this.store.allyEntities()];
        return entities.map(entity => ({
            id: entity.id,
            name: entity.speciesName,
            isLeader: entity.isPlayer === true,
            stats: entity.stats,
            moves: entity.moves,
            moveSlots: entity.moveSlots,
            statuses: entity.statuses,
        }));
    });

    /**
     * TM compatibility per member id, filled in by the dex read below.
     * Cleared on every entry so a second TM never shows the first one's
     * answers.
     */
    private readonly tmLearnable = signal<Record<string, boolean>>({});

    /**
     * The learnset read in flight, exposed for specs. The dex loads
     * learnsets lazily, so the FIRST TM opened in a process is a real I/O
     * wait rather than a microtask — the same trap `move-relearner-dialog`
     * documents on its `stockLoad`. Awaiting this is what a caller does
     * instead of guessing.
     */
    protected tmProbe: Promise<void> = Promise.resolve();

    /**
     * The picker's rows for the item whose action menu is open — ONE list,
     * chosen by what the item does (doc 10 §5 merged into the target picker,
     * 2026-09-22).
     *
     * A reviving item answers "who?" with the bodies the host has down; every
     * other targeted item answers it with our own living party. The two are
     * mutually exclusive by construction (`itemRevivesTeammate` is the one
     * effect kind `itemNeedsPartyTarget` refuses), so this is a choice of
     * list and never a merge — and everything downstream, from the cursor to
     * the pad confirm to `useOnTarget`, sees one row type either way.
     */
    protected readonly useTargets = computed<PartyTargetRow[]>(() => {
        const def = getItemDef(this.pendingItemKey());
        if (!def) return [];
        if (itemRevivesTeammate(def)) {
            return downedTargetRows(
                this.store.downedTeammates(),
                this.store.floorNumber(),
                this.store.playerEntity()?.position,
            );
        }
        return partyTargetRows(def, this.targetMembers(), this.tmLearnable());
    });

    /** Whose list is open: "Use X on…" for the party, "Revive…" for a body. */
    protected readonly useTargetTitle = computed(() =>
        this.pendingItemRevives()
            ? this.t('story.party.revive.title')
            : this.t('story.bag.target.title', {
                  item: this.getItemName(this.pendingItemKey()),
              }),
    );

    /**
     * "Pikachu (you)" — the leader is marked, as it is in the give list — and
     * "💀 Charmander" for a fallen teammate, which is the one row whose target
     * is not standing. The skull is decoration; `targetAriaLabel` leaves it
     * out, because the row's fact already says where they fell.
     */
    protected targetName(row: PartyTargetRow): string {
        return row.peerId ? `💀 ${row.name}` : this.plainTargetName(row);
    }

    private plainTargetName(row: PartyTargetRow): string {
        return row.isLeader ? `${row.name} ${this.t('story.bag.target.you')}` : row.name;
    }

    /**
     * The one relevant fact, translated (its stat-name param nests). Takes the
     * FACT rather than a row flavour, so the move-restore rows below render
     * their PP line through the same translator as the target rows above.
     */
    protected targetFact(row: { fact: LogLine }): string {
        return translateLine(row.fact, (key, params) => this.t(key, params));
    }

    /** Name and fact in one string — a reader gets what the two columns say. */
    protected targetAriaLabel(row: PartyTargetRow): string {
        return `${this.plainTargetName(row)}, ${this.targetFact(row)}`;
    }

    // ─── Restore which move? : the Elixir's move picker (owner, 2026-09-22) ───

    /**
     * Who the open move picker is about: the party member `use-target` chose,
     * or null for the leader — which is also what an action with no `targetId`
     * means, so the two stay one answer.
     */
    private readonly restoreTargetId = signal<string | null>(null);

    /**
     * The slots the picker offers, read off the SAME entity snapshot the Moves
     * page renders: one list of moves in one order, whether you are picking
     * one to cast or one to top up.
     */
    protected readonly restoreRows = computed<MoveRestoreRow[]>(() => {
        const id = this.restoreTargetId();
        const leader = this.store.playerEntity();
        const entity = id
            ? [leader, ...this.store.allyEntities()].find(member => member?.id === id)
            : leader;
        return moveRestoreRows(entity?.moveSlots ?? []);
    });

    /** "Ember, 10/35 PP" — the two columns as one string for a reader. */
    protected restoreAriaLabel(row: MoveRestoreRow): string {
        return `${row.name}, ${this.targetFact(row)}`;
    }

    private readonly tacticList = viewChild<ElementRef<HTMLElement>>('tacticList');
    private readonly itemList = viewChild<PmdCursorListDirective<InventoryItem>>('itemList');
    private readonly browseRestore = signal<number | null>(null);

    constructor() {
        // Mirror the menu state into the turn store so the Phaser player
        // (which can't inject anything) pauses gameplay pad/key polling
        // while the menu owns input.
        effect(() => this.store.setGroundMenuOpen(this.menuState() !== 'closed'));

        // Roving tabindex only works once focus is INSIDE the list: the rest
        // of this menu never takes DOM focus (it draws its own cursor), so
        // entering the tactics page has to hand focus over explicitly, after
        // render — the row to focus does not exist when the key is pressed.
        afterRenderEffect(() => {
            if (this.menuState() !== 'tactics') return;
            untracked(() => this.focusTacticCursor());
        });

        // The list directive is destroyed while the item-action submenu is
        // open. Restore the slot we entered from when the bag window comes
        // back, without fighting the directive when a page button moves it.
        afterRenderEffect(() => {
            const restore = this.browseRestore();
            if (restore === null) return;
            if (this.menuState() !== 'items' && this.menuState() !== 'throw') return;
            const list = this.itemList();
            if (!list) return;
            untracked(() => {
                list.moveTo(restore);
                this.browseRestore.set(null);
            });
        });

        this.registerPadActions();

        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                // Dialog on top: the pad drives the dialog, not this menu
                if (this.dialogService.hasOpenDialogs()) return;
                // Move wheel is held: X/START cast a spoke, not toggle us
                if (this.store.moveWheelOpen()) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                // B with the menu closed: take back a buffered pick (Esc's twin)
                if (event.action === PAD_ACTIONS.BACK && this.menuState() === 'closed') {
                    this.cancelBufferedAction();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.padStep('up');
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.padStep('down');
                        break;
                    case PAD_ACTIONS.LEFT:
                        this.padStep('left');
                        break;
                    case PAD_ACTIONS.RIGHT:
                        this.padStep('right');
                        break;
                    // A is the one pad confirm, B the one pad back: no
                    // direction is ever either (owner playtest 2026-10-07).
                    case PAD_ACTIONS.CONFIRM:
                        this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                        this.goBack();
                        break;
                }
            });

        // The left stick is the d-pad's twin in here: one step per deliberate
        // deflection, never a repeat (the chat keyboard's rule). Tracked
        // while the menu is SHUT too, so a stick already held to walk when
        // START opens the menu is not read as a first step inside it.
        this.gamepad
            .analog()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(({ leftStick: { x, y } }) => {
                const direction = stickDirection(x, y);
                const fresh = direction !== null && direction !== this.stickDirection;
                this.stickDirection = direction;
                if (!fresh || !this.ownsPad()) return;
                this.padStep(direction);
            });

        // The triggers (DIALOG_PAGE_*), read off their analog travel by the
        // one service every paged list shares. Outside any pane the list is
        // a page owner only while DOM focus is inside it
        // (`PageOwnerService`), which this menu's own cursor never needs —
        // so this answers them the rest of the time, and stands down when
        // the list would, so one pull is one page.
        this.pageInput
            .turns()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(direction => {
                if (!this.ownsPad() || this.itemList()?.holdsFocus()) return;
                this.turnPage(direction);
            });

        this.destroyRef.onDestroy(() => {
            clearInterval(this.unstuckTimer);
            this.menuState.set('closed');
            this.store.setGroundMenuOpen(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        // START or X both toggle — X matches the hub's interact button, so
        // one thumb button covers "open the menu / interact" everywhere
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START, LibGamepadButton.X] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.LEFT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_LEFT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.RIGHT, {
            gamepad: { buttons: [LibGamepadButton.DPAD_RIGHT] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.BACK, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
    }

    /** The pad is ours: the menu is open and nothing is stacked over it. */
    private ownsPad(): boolean {
        return (
            this.menuState() !== 'closed' &&
            !this.dialogService.hasOpenDialogs() &&
            !this.store.moveWheelOpen()
        );
    }

    /** A d-pad press or a stick deflection — the same step either way. */
    private padStep(direction: MenuDirection): void {
        // Tactics page: up/down are re-dispatched onto the focused option
        // as a REAL keydown (doc 29 §3.3), so the listbox's own navigation
        // serves pad and keyboard from one code path and a pad binding can
        // never drift from its key.
        if (this.menuState() === 'tactics' && (direction === 'up' || direction === 'down')) {
            this.forwardToTacticList(direction === 'up' ? 'ArrowUp' : 'ArrowDown');
            return;
        }
        if (direction === 'up') this.navigateUp();
        else if (direction === 'down') this.navigateDown();
        else this.turnPage(direction === 'right' ? 1 : -1);
    }

    /**
     * Turn the bag's page — only that, and only when it has a second page.
     *
     * This is ALL Left / Right do, from the keyboard, the d-pad or the stick:
     * the bag's previous / next page, keeping the cursor on its row, and on
     * every other page of this menu — or a bag that fits one page — nothing.
     * Never a confirm and never a back (owner playtest 2026-10-07). Until
     * then Right was a second Enter and Left a second Backspace on EVERY
     * page: Right on Wait spent the turn, on a move used it, in Throw threw
     * the stack, in an item's action list used the item. The ruling would
     * still let Right OPEN a submenu; nothing does, because no row here
     * opens one without also being an action.
     *
     * A page turn moves the cursor and nothing else: it never submits an
     * action, so it can never feed the buffered pick (#1574) either.
     */
    private turnPage(delta: 1 | -1): boolean {
        const state = this.menuState();
        if (state !== 'items' && state !== 'throw') return false;
        const list = this.itemList();
        if (!list || list.pageCount() < 2) return false;
        list.pageBy(delta);
        return true;
    }

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (this.store.isPlayerTurn()) {
                this.returnStack.length = 0;
                this.menuState.set('main');
                this.selectedIndex.set(0);
                this.playSound('menuSelect');
            }
        } else {
            this.closeMenu();
        }
    }

    /** Enter a submenu, remembering where the cursor was for the way back. */
    private pushMenu(state: MenuState): void {
        this.returnStack.push({ state: this.menuState(), index: this.currentIndex() });
        this.menuState.set(state);
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    onGlobalKeydown(event: KeyboardEvent): void {
        // An open dialog owns input — Tab must not toggle the ground menu
        // underneath it (and the menu's own keys are irrelevant while
        // covered by a dialog)
        if (this.dialogService.hasOpenDialogs()) return;
        if (event.key === 'Tab') {
            event.preventDefault();
            this.toggleMenu();
            return;
        }
        // ESC opens the menu for players too (Tab isn't discoverable); behind
        // the debug-tools gate the scene owns ESC for the dungeon-generator
        // dialog. With a pick buffered for the next prompt, ESC takes that
        // back first.
        const sceneOwnsEscape = this.debugTools.canUseDebugTools();
        if (
            event.key === 'Escape' &&
            this.menuState() === 'closed' &&
            !sceneOwnsEscape &&
            this.cancelBufferedAction()
        ) {
            event.preventDefault();
            return;
        }
        if (event.key === 'Escape' && this.menuState() === 'closed' && !sceneOwnsEscape) {
            event.preventDefault();
            this.toggleMenu();
            return;
        }

        if (this.menuState() === 'closed') return;

        // The tactics listbox owns its own axis: ArrowUp/Down, Home/End,
        // Enter/Space and typeahead are the ngListbox pattern's, and the
        // menu's own walk must stand down rather than run a second cursor
        // over the same rows. Backspace/Escape are still ours, which is
        // what leaves a way out (no 2.1.1 keyboard trap).
        if (this.menuState() === 'tactics' && this.tacticListOwns(event)) return;

        // The page keys come from the binding the bag's page cue is labelled
        // from (DIALOG_PAGE_*), so a remap cannot make the cue lie. Left
        // alone when there is no page to turn — or when the bag list already
        // turned it: with focus in the list it is the page owner that
        // answers (`PageOwnerService`), as it does for the triggers.
        const page = this.bindings.actionFor(event, DIALOG_PAGE_ACTIONS);
        if (page) {
            if (event.defaultPrevented) return;
            if (this.turnPage(page === INPUT_ACTIONS.DIALOG_PAGE_NEXT ? 1 : -1)) {
                event.preventDefault();
            }
            return;
        }

        switch (event.key) {
            case 'ArrowUp':
                event.preventDefault();
                this.navigateUp();
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigateDown();
                break;
            case 'ArrowLeft':
            case 'ArrowRight':
                event.preventDefault();
                this.turnPage(event.key === 'ArrowRight' ? 1 : -1);
                break;
            // Confirm is Enter/Space (pad A); back is Escape/Backspace
            // (pad B) — one level, closing the menu from its top page.
            case 'Enter':
            case ' ':
                event.preventDefault();
                this.confirmSelection();
                break;
            case 'Escape':
            case 'Backspace':
                event.preventDefault();
                this.goBack();
                break;
        }
    }

    /** Put DOM focus on the tactics row the ally is currently ordered to. */
    private focusTacticCursor(): void {
        const host = this.tacticList()?.nativeElement;
        if (!host || host.contains(this.doc.activeElement)) return;
        const row =
            host.querySelector<HTMLElement>('[aria-selected="true"]') ??
            host.querySelector<HTMLElement>('[ngOption]');
        row?.focus();
    }

    /** Re-dispatch a d-pad press as a keydown on the focused option. */
    private forwardToTacticList(key: 'ArrowUp' | 'ArrowDown'): void {
        this.focusTacticCursor();
        const host = this.tacticList()?.nativeElement;
        const target = host?.contains(this.doc.activeElement)
            ? (this.doc.activeElement as HTMLElement)
            : host;
        target?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    }

    /** Keys the open tactics listbox handles itself (see onGlobalKeydown). */
    private tacticListOwns(event: KeyboardEvent): boolean {
        const host = this.tacticList()?.nativeElement;
        if (!host || !host.contains(this.doc.activeElement)) return false;
        return (
            event.key === 'ArrowUp' ||
            event.key === 'ArrowDown' ||
            event.key === 'Home' ||
            event.key === 'End' ||
            event.key === 'Enter' ||
            event.key === ' '
        );
    }

    protected selectIndex(index: number): void {
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    /** Keep the bag cursor and the menu's submenu return point in one place. */
    protected hoverItem(
        event: PointerEvent,
        list: PmdCursorListDirective<InventoryItem>,
        index: number,
    ): void {
        // A touch press must activate the row it landed on, not preview a
        // different row on pointerenter before the tap (the cursor-list
        // contract used by the town menu makes the same distinction).
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
        this.playSound('menuSelect');
    }

    protected openMoves(): void {
        this.pushMenu('moves');
    }

    // ─── Move linking (doc 30 §1.6) ───

    /**
     * Is there anything to arrange? Two slots at minimum, and the feature
     * flag on — with `linkedMovesEnabled` off the row is simply not there,
     * rather than being a button that does nothing.
     */
    protected readonly canArrangeLinks = computed(
        () => BALANCE.linkedMovesEnabled && this.moveSlots().length > 1,
    );

    /**
     * Link Boxes the bag can actually spend (owner, 2026-09-22) — the store's
     * own `looseCount`, so a pile stuck to your paws by a Sticky trap does not
     * pay for a link any more than it pays for anything else.
     */
    protected readonly linkBoxes = computed(() => this.store.looseCount(LINK_BOX_ITEM_ID));

    /** The item that buys a link, by its registry name ("Link Box"). */
    private readonly linkBoxName = getItemDef(LINK_BOX_ITEM_ID)?.name ?? 'Link Box';

    /**
     * The info line under the Link Moves page (and under the row that opens
     * it): what a chain does, plus what one costs and how many you can pay
     * for. The price sentence is dropped entirely when
     * `BALANCE.linkBoxRequiredInDungeon` is off — a hint about an item nothing
     * spends is worse than no hint.
     */
    protected readonly linkHint = computed(() => {
        const what = this.t('story.moves.link.hint');
        if (!linkBoxRequiredAt('dungeon')) return what;
        return `${what} ${this.t('story.moves.link.cost', {
            item: this.linkBoxName,
            count: this.linkBoxes(),
        })}`;
    });

    /**
     * One row per GAP between move slots. `canLink` is the same predicate
     * the engine re-checks (`canLinkAt`), so a gap the cap refuses is greyed
     * here for the reason it would be refused there — and greyed with
     * `aria-disabled`, never the disabled attribute, so a screen reader
     * still reads the row and the info line still says why (doc 29 §3.2).
     *
     * `needsBox` is the second refusal and reads the same way: a gap you
     * cannot afford says so in WORDS in its own state column and in its
     * aria-label, never by dimming alone (WCAG 1.4.1). Rows that would BREAK
     * a chain never ask — unlinking is free — which is why the page itself
     * stays reachable with an empty bag.
     */
    protected readonly linkGaps = computed(() => {
        const slots = this.moveSlots();
        const moves = slots.map(slot => slot.name);
        const links = slots.slice(0, -1).map(slot => slot.linkedToNext === true);
        const unaffordable = linkBoxRequiredAt('dungeon') && this.linkBoxes() <= 0;
        return links.map((linked, index) => {
            const needsBox = !linked && unaffordable;
            return {
                index,
                linked,
                canLink: canLinkAt(moves, links, index),
                needsBox,
                label: `${moves[index]} + ${moves[index + 1]}`,
                state: this.t(
                    linked
                        ? 'story.moves.link.linked'
                        : needsBox
                          ? 'story.moves.link.needs-box'
                          : 'story.moves.link.unlinked',
                    { item: this.linkBoxName },
                ),
                aria: this.t(
                    linked
                        ? 'story.moves.link.aria.break'
                        : needsBox
                          ? 'story.moves.link.aria.needs-box'
                          : 'story.moves.link.aria.chain',
                    { first: moves[index], second: moves[index + 1], item: this.linkBoxName },
                ),
            };
        });
    });

    /**
     * The bracket glyph for move slot `i`: the top of a chain, a middle, or
     * its foot. Empty string for a slot no link passes through, which the
     * template's `@if` reads as "draw nothing".
     */
    protected linkGlyph(index: number): string {
        if (!BALANCE.linkedMovesEnabled) return '';
        const slots = this.moveSlots();
        const into = slots[index]?.linkedToNext === true;
        const from = index > 0 && slots[index - 1]?.linkedToNext === true;
        if (from && into) return '├';
        if (from) return '└';
        if (into) return '┌';
        return '';
    }

    /** "Ember, 10 of 20 PP, part of a linked chain" — the glyph, in words. */
    protected moveAriaLabel(index: number): string {
        const slot = this.moveSlots()[index];
        if (!slot) return '';
        const parts = [slot.name, `${slot.currentPp} of ${slot.maxPp} PP`];
        if (slot.sealed) parts.push(this.t('story.moves.link.aria.sealed'));
        if (this.linkGlyph(index)) parts.push(this.t('story.moves.link.aria.in-chain'));
        return parts.join(', ');
    }

    protected openLinkMoves(): void {
        this.pushMenu('link-moves');
    }

    /**
     * Ask the engine to flip a gap. It re-validates and owns the flags, so
     * the page stays open and re-renders off the next entity sync —
     * arranging links is not a turn, and a player linking three moves should
     * not have to re-open the menu twice to do it.
     *
     * Both refusals are announced as KEYS: the log resolves them at render, so
     * "you need a Link Box" re-translates with a language switch like every
     * other line in the scrollback (doc 30 §1.7). The engine re-checks the bag
     * before it spends anything, so this is the fast answer and not the
     * authority.
     */
    protected toggleLink(index: number): void {
        const gap = this.linkGaps()[index];
        if (!gap) return;
        if (!gap.linked && !gap.canLink) {
            this.store.addMessage('story.moves.link.too-long', {
                max: BALANCE.maxLinkedMoves,
            });
            this.playSound('menuCancel');
            return;
        }
        if (gap.needsBox) {
            this.store.addMessage('story.moves.link.no-box', { item: this.linkBoxName });
            this.playSound('menuCancel');
            return;
        }
        EventBus.emit(AppEvents.TOGGLE_MOVE_LINK, { index: gap.index });
        this.playSound('menuConfirm');
    }

    protected openItems(): void {
        if (this.store.inventory().length === 0) return;
        this.pushMenu('items');
    }

    protected doWait(): void {
        this.actionService.submitAction({ type: 'wait' });
        this.closeMenu();
    }

    // ─── Party: standing orders + the leader switch (doc 30 §1.5) ───

    /** The member whose submenu is open ('' outside the party branch). */
    private readonly pendingMemberId = signal('');

    /**
     * The leader first, then the living allies (ticket #3111). An ally's
     * right column is the order it is under; the leader takes no orders, so
     * theirs is the item they hold, which is what their submenu (Take) acts
     * on. The leader's name is keyed ("{{name}} (you)"), never a suffix
     * glued on in English.
     */
    protected readonly partyMembers = computed(() => {
        const leader = this.store.playerEntity();
        const rows: { id: string; name: string; label: string; fact: string; aria: string | null }[] =
            [];
        if (leader) {
            const label = this.t('story.party.menu.you', { name: leader.speciesName });
            const held = leader.heldItem;
            const heldName = held ? this.getItemName(held) : null;
            rows.push({
                id: leader.id,
                name: leader.speciesName,
                label,
                fact: heldName
                    ? `${heldName}${leader.heldItemSticky ? ` 🔒 ${this.stickyMark()}` : ''}`
                    : '—',
                // The dash is a picture of "nothing"; a reader gets the words.
                aria: `${label}, ${heldName ?? this.t('story.party.menu.holds_nothing')}`,
            });
        }
        for (const ally of this.store.allyEntities()) {
            rows.push({
                id: ally.id,
                name: ally.speciesName,
                label: ally.speciesName,
                fact: this.t(allyTacticLabelKey(this.store.allyTacticFor(ally.id))),
                aria: null,
            });
        }
        return rows;
    });

    protected readonly selectedMemberName = computed(
        () => this.partyMembers().find(m => m.id === this.pendingMemberId())?.name ?? '',
    );

    /** The open submenu's member, live (null outside the party branch). */
    private readonly selectedMember = computed(() => {
        const id = this.pendingMemberId();
        const leader = this.store.playerEntity();
        if (leader && leader.id === id) return leader;
        return this.store.allyEntities().find(ally => ally.id === id) ?? null;
    });

    /**
     * Why Take is refused right now, or null. The engine's own rule
     * (`heldTakeRefusal`) over the same store reads, so the greyed row, the
     * line it logs and the engine's refusal can never disagree.
     */
    protected readonly takeRefusal = computed((): HeldTakeRefusal | null => {
        const member = this.selectedMember();
        const held = member?.heldItem ?? null;
        return heldTakeRefusal({
            heldItem: held,
            sticky: member?.heldItemSticky,
            bagHasRoom: !!held && this.store.hasRoomFor(held),
        });
    });

    /**
     * The open member's rows, as ONE model the template walks: Take alone
     * for the leader (no orders, no lead to hand themselves), Tactics /
     * Switch / Take for an ally. Index-based input (Enter, pad A, the row
     * count) all read this list, so a row moving can't strand a handler.
     */
    protected readonly memberActions = computed(() => {
        const member = this.selectedMember();
        if (!member) return [];
        const rows: { id: MemberAction; label: string; refused: boolean; aria: string | null }[] =
            [];
        if (!member.isPlayer) {
            const switchRefusal = this.switchRefusal();
            const switchLabel = this.t('story.party.switch.action', {
                name: member.speciesName,
            });
            rows.push(
                {
                    id: 'tactics',
                    label: this.t('story.party.menu.tactics'),
                    refused: false,
                    aria: null,
                },
                {
                    id: 'switch',
                    label: switchLabel,
                    refused: !!switchRefusal,
                    aria: switchRefusal
                        ? `${switchLabel}, ${this.t(leaderSwitchRefusalKey(switchRefusal))}`
                        : null,
                },
            );
        }
        const held = member.heldItem;
        const takeLabel = held
            ? this.t('story.party.menu.take', { item: this.getItemName(held) })
            : this.t('story.party.menu.take_none');
        const takeRefusal = this.takeRefusal();
        rows.push({
            id: 'take',
            label: takeLabel,
            refused: !!takeRefusal,
            aria: takeRefusal
                ? `${takeLabel}, ${this.translate(this.takeRefusalLine(takeRefusal))}`
                : null,
        });
        return rows;
    });

    /** The info line under Take: what the item does, or why it stays put. */
    private takeInfo(): string {
        const refusal = this.takeRefusal();
        if (refusal) return this.translate(this.takeRefusalLine(refusal));
        const held = this.selectedMember()?.heldItem;
        if (!held) return '';
        return `${describeItem(held)} ${this.t('story.party.menu.take_hint')}`;
    }

    /**
     * The line a refused Take logs. A stuck item says what Give says about
     * one (`stuckHeldRefusal`), so the menu's two verbs speak with one voice;
     * the other two are the engine's own lines.
     */
    private takeRefusalLine(refusal: HeldTakeRefusal): LogLine {
        const member = this.selectedMember();
        const name = member?.speciesName ?? '';
        if (refusal === 'stuck') return this.stuckHeldRefusal(name, member?.heldItem ?? '');
        return heldTakeRefusalLogLine(refusal, {
            name,
            heldItem: member?.heldItem,
            used: this.store.inventorySlots(),
            max: this.store.bagCap(),
        });
    }

    private translate(line: LogLine): string {
        return translateLine(line, (key, params) => this.t(key, params));
    }

    /**
     * The listbox's single-select value, mirrored from the store so a
     * re-entry lands the cursor on the order the ally is already under.
     */
    protected readonly tacticValues = computed<AllyTactic[]>(() => [
        this.store.allyTacticFor(this.pendingMemberId()),
    ]);

    /**
     * Why Switch is refused right now, or null. Computed from the SAME
     * guard the scene runs (`leaderSwitchRefusal`), so the greyed row and
     * the scene's refusal can never disagree.
     */
    protected readonly switchRefusal = computed(() => {
        const id = this.pendingMemberId();
        const allies = this.store.allyEntities();
        return leaderSwitchRefusal({
            candidates: allies.map(a => ({
                id: a.id,
                speciesName: a.speciesName,
                pokemonId: a.pokemonId,
                tile: a.position,
                fainted: a.stats.hp <= 0,
            })),
            allyId: id,
            dungeonActive: this.store.dungeonActive(),
            playerTurn: this.store.isPlayerTurn(),
            canSwitchLeader: this.store.canSwitchLeader(),
            locked: this.store.leaderSwitchLocked(),
        });
    });

    protected openParty(): void {
        this.pushMenu('party');
    }

    protected openMember(allyId: string): void {
        this.pendingMemberId.set(allyId);
        this.pushMenu('party-member');
    }

    protected openTactics(): void {
        this.pushMenu('tactics');
    }

    /**
     * `selectionMode="follow"`: moving the cursor IS choosing the order, the
     * radio-list read. Committed straight to the store — the menu stays open
     * so the player can compare, and Back/B is how you leave.
     */
    protected onTacticValues(values: AllyTactic[]): void {
        const tactic = values[0];
        const allyId = this.pendingMemberId();
        if (!tactic || !allyId) return;
        if (this.store.allyTacticFor(allyId) === tactic) return;
        this.store.setAllyTactic(allyId, tactic);
        // The tactic LABEL is a nested log line, not a resolved string: the
        // whole sentence has to re-translate together (doc 30 §1.7).
        this.store.addMessage('story.party.tactics.set', {
            name: this.selectedMemberName(),
            tactic: logLine(allyTacticLabelKey(tactic)),
        });
        this.playSound('menuConfirm');
    }

    /**
     * Hand the input to this ally. The scene owns the swap (sprite, camera,
     * HUD, Z-target — `switchDungeonLeader`); this only asks, and says why
     * when the answer is no.
     */
    protected doSwitchLeader(): void {
        const refusal = this.switchRefusal();
        if (refusal) {
            this.store.addMessage(leaderSwitchRefusalKey(refusal));
            this.playSound('menuCancel');
            return;
        }
        EventBus.emit(AppEvents.SWITCH_DUNGEON_LEADER, { allyId: this.pendingMemberId() });
        this.closeMenu();
    }

    protected selectMemberAction(action: MemberAction): void {
        switch (action) {
            case 'tactics': this.openTactics(); break;
            case 'switch': this.doSwitchLeader(); break;
            case 'take': this.doTakeHeld(); break;
        }
    }

    /**
     * Take the held item back into the bag (ticket #3111). A refusal is
     * answered here, in the log, and costs no turn; otherwise the engine
     * re-checks the same rule and spends the turn, like Give.
     */
    protected doTakeHeld(): void {
        const member = this.selectedMember();
        if (!member) return;
        const refusal = this.takeRefusal();
        if (refusal) {
            this.store.addMessage(this.takeRefusalLine(refusal));
            this.playSound('menuCancel');
            return;
        }
        this.actionService.submitAction({ type: 'takeItem', targetId: member.id });
        this.closeMenu();
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.open(AudioSettingsDialogComponent);
    }

    /**
     * The Status panel (doc 30 §3.1) for the LEADER — the Pokémon whose
     * arrows the HUD is drawing, and the one whose stages the player is about
     * to plan a turn around. `openStatusPanel` is shared with the HUD's own
     * entry point so the two can never open a differently-fed panel.
     */
    protected openStatus(): void {
        this.closeMenu();
        const leader = this.store.playerEntity();
        if (!leader) return;
        openStatusPanel(this.dialogService, leader, this.store.currentWeather());
    }

    /** Same screen and opener as the town Tab menu and the party rail. */
    protected openPartyStatus(): void {
        this.closeMenu();
        openPartyStatus(this.dialogService);
    }

    /**
     * Unstuck (co-op ticket 2026-10-06). The menu closes first so the
     * controls it frees are the player's at once; what it did arrives as
     * one combat-log line. While it cools down the row only says how long.
     */
    protected doUnstuck(): void {
        if (this.unstuckWaitSecs() > 0 || this.unstuck.running()) {
            this.playSound('menuCancel');
            return;
        }
        this.closeMenu();
        this.unstuck.run().catch(this.crashReports.reportRejection('dungeon/unstuck'));
        this.tickUnstuckCooldown();
    }

    /** Re-read the clock once a second while the cooldown runs, then stop. */
    private tickUnstuckCooldown(): void {
        if (this.unstuckTimer) return;
        this.now.set(Date.now());
        this.unstuckTimer = setInterval(() => {
            this.now.set(Date.now());
            if (this.unstuck.cooldownLeftMs(this.now()) > 0) return;
            clearInterval(this.unstuckTimer);
            this.unstuckTimer = undefined;
        }, 1000);
    }

    /**
     * Esc / pad B with the menu closed: take back the buffered action, if
     * there is one (co-op ticket 2026-10-06). Nothing is spent and nothing
     * is logged — the HUD chip's live region says it was cancelled. False
     * when there was nothing to cancel, so the key keeps its usual job.
     */
    private cancelBufferedAction(): boolean {
        if (!this.actionService.cancelBuffered()) return false;
        this.playSound('menuCancel');
        return true;
    }

    /** Park the run on the expedition board and head home (doc 05 §4). */
    protected doRest(): void {
        this.closeMenu();
        EventBus.emit(AppEvents.SUSPEND_RUN, {});
    }

    protected selectMove(moveName: string): void {
        // Room-wide moves catch teammates too (canon) — ask first, but only
        // when someone is actually standing in the blast.
        const slot = this.moveSlots().find(s => s.name === moveName);
        const inBlast = slot?.alliesInBlast ?? 0;
        if (inBlast > 0) {
            this.closeMenu();
            void confirmFriendlyFire(this.dialogService, moveName, inBlast).then(go => {
                if (go) this.actionService.submitAction({ type: 'attack', moveName });
            });
            return;
        }
        this.actionService.submitAction({ type: 'attack', moveName });
        this.closeMenu();
    }

    /**
     * Picking a bag item opens its Use / Give / Throw submenu — by SLOT
     * index, since one item id can own several stacks now (doc 30 §1.4).
     * A stuck slot opens nothing and says why in the message log, which is
     * the same channel the engine refuses on.
     */
    protected selectItem(index: number): void {
        const item = this.inventoryItems()[index];
        if (!item) return;
        if (item.sticky) {
            this.store.addMessage(this.stickyRefusal(item.itemKey));
            return;
        }
        this.pendingItemKey.set(item.itemKey);
        this.pushMenu('item-action');
    }

    protected selectItemAction(action: 'Use' | 'Give' | 'Throw' | 'Sell'): void {
        switch (action) {
            case 'Use': this.useSelectedItem(); break;
            case 'Give': this.openGiveTargets(); break;
            case 'Throw': this.throwPending(); break;
            case 'Sell': this.sellSelectedItem(); break;
        }
    }

    /**
     * Use — and for the items that HAVE a target, ask who first (owner,
     * 2026-09-21; the revive list folded in 2026-09-22).
     *
     * Two reasons to open the one picker, and the thresholds differ because
     * the lists mean different things:
     *
     * - a per-Pokémon item with more than ONE member to pick. Skipped at one
     *   row, which is every solo run: a one-row menu is not a choice, and Use
     *   is the most pressed action in the game. With a partner along it costs
     *   exactly one extra confirm, because the leader is row 0 and `pushMenu`
     *   lands the cursor there.
     * - a reviving item with ANY teammate down (doc 10 §5). No skip at one
     *   row: the seed's ordinary meaning is "keep it for my own KO", so
     *   spending it on somebody else is always a deliberate pick. With nobody
     *   down it stays the old refusal line ("it activates when a team member
     *   faints"), which is the honest answer in solo and on a floor where
     *   everyone is standing.
     */
    protected useSelectedItem(): void {
        if (!this.itemActions().includes('Use')) return;
        const def = getItemDef(this.pendingItemKey());
        if (def && this.pendingItemRevives()) {
            if (this.useTargets().length > 0) {
                this.openUseTargets(null);
                return;
            }
        } else if (def && itemNeedsPartyTarget(def) && this.targetMembers().length > 1) {
            this.openUseTargets(def.effect.kind === 'teach-move' ? def.effect.move : null);
            return;
        }
        // No "who?" to ask — but an Elixir still has a "which move?" to ask,
        // and a solo run is exactly where the old automatic pick spent the
        // drink on whatever slot happened to be first.
        if (this.openRestoreMove(null)) return;
        this.actionService.submitAction({ type: 'useItem', itemKey: this.pendingItemKey() });
        this.closeMenu();
    }

    private openUseTargets(tmMove: string | null): void {
        this.tmLearnable.set({});
        this.pushMenu('use-target');
        this.tmProbe = tmMove ? this.loadLearnability(tmMove) : Promise.resolve();
    }

    /** Ask the dex, once per member, whether it can be taught this TM. */
    private async loadLearnability(move: string): Promise<void> {
        const members = this.targetMembers();
        const answers = await Promise.all(
            members.map(async member =>
                [member.id, await canLearnMove(member.name, move)] as const,
            ),
        );
        // Dropped if the player has already backed out of the picker — a
        // late answer must not re-grey rows for the NEXT item opened.
        if (this.menuState() !== 'use-target') return;
        this.tmLearnable.set(Object.fromEntries(answers));
    }

    /**
     * Commit the pick. A refused row says why in the message log rather than
     * costing a turn — the same idiom `giveToTarget` uses for a stuck holder,
     * and the reason is the row's OWN fact, so the line a player reads in the
     * log is the line they read in the menu.
     *
     * The one place the two row flavours part ways: a body rides
     * `targetPeerId` and is spent host-ordered on its owner's client (doc 10
     * §5), a party member rides `targetId` into the engine's effect executor.
     * Body rows are never `disabled`, so the refusal above is the party
     * list's alone.
     */
    protected useOnTarget(targetId: string): void {
        const row = this.useTargets().find(candidate => candidate.id === targetId);
        if (!row) return;
        if (row.disabled) {
            this.store.addMessage(
                logLine('story.bag.target.refused', {
                    name: row.name,
                    reason: row.fact,
                }),
            );
            this.playSound('menuCancel');
            return;
        }
        // A party member who is about to drink an Elixir gets the second
        // question before anything commits; a body never does — a fallen
        // teammate is revived on their own client, where their moves are.
        if (!row.peerId && this.openRestoreMove(targetId)) return;
        this.actionService.submitAction({
            type: 'useItem',
            itemKey: this.pendingItemKey(),
            ...(row.peerId ? { targetPeerId: row.peerId } : { targetId }),
        });
        this.closeMenu();
    }

    /**
     * Open "Restore which move?" for `targetId` (null = the leader), and say
     * whether it opened — the caller commits the use when it did not.
     *
     * Two items decline it: anything that is not a single-move PP item, and a
     * Pokémon with no move slots to show. A target whose moves are all FULL
     * still opens it: every row says "PP already full" in its own words, which
     * is the answer the player came for, and it is one Escape away — where a
     * silent commit would have spent the turn to print one line.
     */
    private openRestoreMove(targetId: string | null): boolean {
        if (!itemRestoresOneMove(getItemDef(this.pendingItemKey()))) return false;
        this.restoreTargetId.set(targetId);
        if (this.restoreRows().length === 0) return false;
        this.pushMenu('restore-move');
        return true;
    }

    /**
     * Commit the use, on this move. The chosen slot rides the action rather
     * than being asked for while the turn resolves, so item use stays ONE
     * committed action for turn order; the engine re-checks the slot and keeps
     * the item if it has filled up in the meantime.
     */
    protected restoreMove(moveName: string): void {
        const row = this.restoreRows().find(candidate => candidate.name === moveName);
        if (!row) return;
        if (row.disabled) {
            // Refused in the same channel — and with the row's OWN fact — as a
            // refused target row, rather than costing a turn to say it.
            this.store.addMessage(
                logLine('story.bag.target.refused', { name: row.name, reason: row.fact }),
            );
            this.playSound('menuCancel');
            return;
        }
        const targetId = this.restoreTargetId();
        this.actionService.submitAction({
            type: 'useItem',
            itemKey: this.pendingItemKey(),
            ...(targetId ? { targetId } : {}),
            targetMove: moveName,
        });
        this.closeMenu();
    }

    protected openGiveTargets(): void {
        this.pushMenu('give-target');
    }

    protected giveToTarget(targetId: string): void {
        // A stuck holder has nothing to swap out (doc 30 §1.4). Refused here
        // as well as in the engine so the menu says why in the same channel
        // every other sticky refusal uses, instead of costing a turn.
        const target = this.giveTargets().find(m => m.id === targetId);
        if (target?.stuck) {
            this.store.addMessage(this.stuckHeldRefusal(target.name, target.heldKey ?? ''));
            return;
        }
        this.actionService.submitAction({
            type: 'giveItem',
            itemKey: this.pendingItemKey(),
            targetId,
        });
        this.closeMenu();
    }

    /** Standing on a live Kecleon carpet — the only place Sell exists. */
    protected readonly canSell = computed(
        () => this.store.onShopCarpet() && !this.store.shopHostile(),
    );

    protected sellSelectedItem(): void {
        if (!this.canSell()) return;
        this.actionService.submitAction({ type: 'sellItem', itemKey: this.pendingItemKey() });
        this.closeMenu();
    }

    protected openThrow(): void {
        if (this.store.inventory().length === 0) return;
        this.pushMenu('throw');
    }

    /** Throw the stack at a bag slot (the Throw list). */
    protected throwSlot(index: number): void {
        const item = this.inventoryItems()[index];
        if (!item) return;
        if (item.sticky) {
            this.store.addMessage(this.stickyRefusal(item.itemKey));
            return;
        }
        this.throwItem(item.itemKey);
    }

    /** Throw whatever the item-action submenu is open on. */
    protected throwPending(): void {
        this.throwItem(this.pendingItemKey());
    }

    private throwItem(itemKey: string): void {
        this.actionService.submitAction({ type: 'throwItem', itemKey });
        this.closeMenu();
    }

    /** Screen-reader label: the name, the count, and whether it's stuck. */
    protected itemAriaLabel(item: InventoryItem): string {
        const base = `${this.getItemName(item.itemKey)}, ${item.count}`;
        return item.sticky ? `${base}, ${this.stickyMark()}` : base;
    }

    /** One word for the sticky state, shown beside the 🔒 marker. */
    protected stickyMark(): string {
        return this.t('story.bag.sticky.marker');
    }

    private stickyRefusal(itemKey: string): LogLine {
        return logLine('story.bag.sticky.blocked', { item: this.getItemName(itemKey) });
    }

    /** Why a HELD item won't come off — the other half of doc 30 §1.4. */
    private stuckHeldRefusal(pokemon: string, itemKey: string): LogLine {
        return logLine('story.bag.sticky.heldBlocked', {
            item: this.getItemName(itemKey),
            pokemon,
        });
    }

    /** In-battle mega evolution (2026-07-16): costs the turn, transforms live. */
    protected doMegaEvolve(): void {
        if (!this.canMega()) return;
        this.actionService.submitAction({ type: 'megaEvolve' });
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.returnStack.length = 0;
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    protected getItemName(itemKey: string): string {
        return ITEM_CONFIGS[itemKey]?.name ?? itemKey;
    }

    private navigateUp(): void {
        if (this.menuState() === 'items' || this.menuState() === 'throw') {
            const list = this.itemList();
            if (list) {
                list.moveCursor(-1);
                return;
            }
        }
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() - 1 + max) % max);
        this.playSound('menuSelect');
    }

    private navigateDown(): void {
        if (this.menuState() === 'items' || this.menuState() === 'throw') {
            const list = this.itemList();
            if (list) {
                list.moveCursor(1);
                return;
            }
        }
        const max = this.getItemCount();
        if (max === 0) return;
        this.selectedIndex.set((this.selectedIndex() + 1) % max);
        this.playSound('menuSelect');
    }

    private currentIndex(): number {
        return this.menuState() === 'items' || this.menuState() === 'throw'
            ? this.itemList()?.cursor() ?? this.selectedIndex()
            : this.selectedIndex();
    }

    private confirmSelection(): void {
        const state = this.menuState();
        const idx = this.currentIndex();

        switch (state) {
            case 'main':
                if (this.tutorialSkip.eligible() && idx === this.skipIndex()) this.skipTutorial();
                else if (idx === 0) this.openMoves();
                else if (idx === 1) this.openItems();
                else if (idx === 2) this.openThrow();
                else if (idx === 3) this.doWait();
                else if (idx === 4) this.openAudioSettings();
                else if (idx === 5) this.openParty();
                else if (idx === 6) this.openStatus();
                else if (idx === 7) this.openPartyStatus();
                else if (idx === 8) this.doUnstuck();
                else if (idx === 9 && this.canRest()) this.doRest();
                else if (idx === this.megaIndex() && this.canMega()) this.doMegaEvolve();
                break;
            case 'party': {
                const member = this.partyMembers()[idx];
                if (member) this.openMember(member.id);
                break;
            }
            case 'party-member': {
                const action = this.memberActions()[idx];
                if (action) this.selectMemberAction(action.id);
                break;
            }
            case 'tactics':
                // The listbox's own Enter/Space already committed the order
                // (selection follows focus) — confirming means "done here".
                this.goBack();
                break;
            case 'moves': {
                const slots = this.moveSlots();
                if (slots[idx] && slots[idx].currentPp > 0) {
                    this.selectMove(slots[idx].name);
                } else if (idx === slots.length && this.canArrangeLinks()) {
                    this.openLinkMoves();
                }
                break;
            }
            case 'link-moves':
                this.toggleLink(idx);
                break;
            case 'items':
                this.selectItem(idx);
                break;
            case 'throw':
                this.throwSlot(idx);
                break;
            case 'item-action':
                if (this.itemActions()[idx]) this.selectItemAction(this.itemActions()[idx]);
                break;
            case 'use-target': {
                const rows = this.useTargets();
                if (rows[idx]) this.useOnTarget(rows[idx].id);
                break;
            }
            case 'restore-move': {
                const rows = this.restoreRows();
                if (rows[idx]) this.restoreMove(rows[idx].name);
                break;
            }
            case 'give-target': {
                const targets = this.giveTargets();
                if (targets[idx]) {
                    this.giveToTarget(targets[idx].id);
                }
                break;
            }
        }
    }

    private goBack(): void {
        const previous = this.returnStack.pop();
        if (!previous || this.menuState() === 'main') {
            this.closeMenu();
            return;
        }
        this.menuState.set(previous.state);
        // Restore the cursor to the entry we entered from — clamped in
        // case the list shrank (an item was consumed) in the meantime
        const max = this.getItemCount();
        this.selectedIndex.set(Math.max(0, Math.min(previous.index, max - 1)));
        if (previous.state === 'items' || previous.state === 'throw') {
            this.browseRestore.set(previous.index);
        }
        this.playSound('menuCancel');
    }

    private getItemCount(): number {
        switch (this.menuState()) {
            case 'main':
                return this.skipIndex() + (this.tutorialSkip.eligible() ? 1 : 0);
            case 'moves':
                return this.moveSlots().length + (this.canArrangeLinks() ? 1 : 0);
            case 'link-moves':
                return this.linkGaps().length;
            case 'items':
            case 'throw':
                return this.inventoryItems().length;
            case 'item-action':
                return this.itemActions().length;
            case 'party':
                return this.partyMembers().length;
            case 'party-member':
                return this.memberActions().length;
            // The ngListbox owns its own cursor — the menu's walk is parked
            // while it is open, so it has no row count of its own.
            case 'tactics':
                return 0;
            case 'use-target':
                return this.useTargets().length;
            case 'restore-move':
                return this.restoreRows().length;
            case 'give-target':
                return this.giveTargets().length;
            default:
                return 0;
        }
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            const scene = this.sceneService.getCurrentScene();
            if (!scene?.sound) return;
            switch (type) {
                case 'menuSelect':
                    scene.sound.play('menuSelect', { volume: UI_SFX_VOLUME.menuNav });
                    break;
                case 'menuConfirm':
                    scene.sound.play('menuConfirm', { volume: UI_SFX_VOLUME.menuNav });
                    break;
                case 'menuCancel':
                    scene.sound.play('menuCancel', { volume: UI_SFX_VOLUME.menuNav });
                    break;
            }
        } catch {
            // Sound not loaded — ignore
        }
    }
}

/**
 * The left stick as one of four directions, or null inside the threshold.
 * The dominant axis wins: a thumbstick is never exactly on an axis.
 */
function stickDirection(x: number, y: number): MenuDirection | null {
    if (Math.max(Math.abs(x), Math.abs(y)) < BALANCE.groundMenuStickThreshold) return null;
    if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
    return y > 0 ? 'down' : 'up';
}
