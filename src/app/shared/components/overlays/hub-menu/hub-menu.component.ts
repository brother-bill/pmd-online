import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    HostListener,
    Injector,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { LibGamepadService, LibGamepadButton } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdRosterEntry } from '../../../../core/services/database/database.service';
import { HubMenuService } from '../../../../core/services/hub-menu/hub-menu.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { PageOwnerService } from '../../../../core/services/input/page-owner.service';
import { AudioSettingsDialogComponent } from '../../dialog/audio-settings-dialog/audio-settings-dialog.component';
import { ControlsDialogComponent } from '../../dialog/controls-dialog/controls-dialog.component';
import { TeamManagementDialogComponent } from '../../dialog/team-management-dialog/team-management-dialog.component';
import { TeamLogDialogComponent } from '../../dialog/team-log-dialog/team-log-dialog.component';
import { openStatusPanel } from '../../dialog/status-panel-dialog/status-panel-dialog.component';
import { openPartyStatus } from '../../dialog/party-status-dialog/party-status-dialog.component';
import { openLastRunLog } from '../../dialog/dungeon-defeat-dialog/last-run-log-dialog.component';
import { openWorldRoster } from '../../dialog/world-roster/world-roster-dialog.component';
import { openTeamNameDialog } from '../../dialog/team-name-dialog/team-name-dialog.component';
import { zosmaShown } from '../../dialog/zosma-row/zosma-row-view';
import { PartySessionService } from '../../../../core/services/party/party-session.service';
import { WorldConfigService } from '../../../../core/services/world/world-config.service';
import { rosterStatusSubject } from '../../../lib/status/describe-status';
import { ITEM_CONFIGS } from '../../../types/dungeon-item-types';
import { describeItem } from '../../../config/item-registry';
import { describeMove } from '../../../lib/pokemon-data';
import { rankForRp } from '../../../lib/dungeon/progression';
import { rowSlotsUsed, type SlotRow } from '../../../lib/items/item-stacking';
import { UI_SFX_VOLUME } from '../../../config/ui-sfx.config';
import { PmdCursorListDirective } from '../../cursor-list/pmd-cursor-list.directive';
import { PmdCursorRailComponent } from '../../cursor-list/pmd-cursor-rail.component';
import { PmdCursorRowDirective } from '../../cursor-list/pmd-cursor-row.directive';
import { RankBadgeComponent } from '../../rank-badge/rank-badge.component';
import { rankBadgeView } from '../../../config/rank.config';
import type { RankBadgeView } from '../../../config/rank.config';
import { AutoScrollOverflowDirective } from '../../../directives/auto-scroll-overflow.directive';
import { sceneHasHubMenu } from '../../../config/scene-registry';
import { DEFAULT_TEAM_NAME } from '../../../lib/team/team-name';

/** One browsable entry — a bag item or a leader move (doc 29 §7b). */
interface MenuEntry {
    key: string;
    label: string;
    /** The right-hand column: a stack count, or '' for a move. */
    aside: string;
}

type MenuState = 'closed' | 'main' | 'items' | 'moves';

/** Gamepad actions — hub-prefixed so they never collide with other overlays. */
const PAD_ACTIONS = {
    TOGGLE: 'hubMenuToggle',
    UP: 'hubMenuUp',
    DOWN: 'hubMenuDown',
    CONFIRM: 'hubMenuConfirm',
    BACK: 'hubMenuBack',
} as const;

/**
 * The main page's rows, in order. Zosma is there only while a world is
 * configured and the beta gate has not shut it (`zosmaShown`), so the rows
 * are indexed by key, never by a number that would shift under it.
 */
const MAIN_ROWS = [
    'bag', 'moves', 'status', 'coop', 'zosma', 'team', 'teamName', 'teamLog', 'lastLog', 'options',
    'controls',
] as const;
type MainRow = (typeof MAIN_ROWS)[number];

/**
 * Hub Tab menu (doc 08): the dungeon ground menu's sibling for the town.
 * Bag and moves are browsable with live Info text; moves are usable (the
 * leader flourishes the animation, replicated to the party) but items are
 * not — eating and throwing stay dungeon verbs. Team and Options route to
 * the existing dialogs (rank card lives in Team Management).
 *
 * ## Mounted once, for every town-side scene (`canOpen`)
 *
 * This component is where Tab and START are BOUND, so where it is mounted is
 * where the menu exists at all. It used to be mounted under the overlay's
 * `HubWorldScene` switch case, which is why Tab did nothing in the districts,
 * the Stadium, the plot and the house (owner, 2026-09-22). It is now a
 * sibling of the fishing and rhythm overlays — mounted the whole time, owning
 * its own visibility — and `canOpen()` is the gate, in three parts:
 *
 * - the SCENE has a menu: `sceneHasHubMenu`, the scene registry's own column.
 *   The dungeon is deliberately not one of them — the floor's ground menu
 *   binds the same key (`dungeon-ground-menu.component.ts`);
 * - no dialog is open (a dialog owns the keyboard, and Tab is how you move
 *   focus INSIDE it);
 * - the scene itself is not saying no — `HubMenuService.sceneAllows()`, which
 *   is where a cutscene, a staging dialog or a rhythm run vetoes.
 *
 * When the gate is shut, Tab is left ALONE rather than swallowed: the key has
 * to keep moving focus everywhere the menu does not exist, or the main menu
 * and the quiz become keyboard traps (WCAG 2.1.2).
 *
 * ## The browse pages window their rows (doc 29 §7b)
 *
 * Bag and Moves are one `appPmdCursorList` — one entry, one row, nothing
 * else on it — rendering the bag slice that fits (`pageSize="auto"`) under an
 * `app-pmd-cursor-rail`. The main page is ten fixed entries (eleven with
 * Zosma) and is left alone: there is nothing to window. Moves use the same cursor but show the
 * whole moveset in a content-sized panel, just like the dungeon menu.
 *
 * **This overlay keeps its own keyboard and pad handling, and that is not a
 * third roving model** (doc 29 §7a's rule). The directive owns the CURSOR,
 * the window and the page counter; this component owns the INPUT, because it
 * sits over a Phaser canvas rather than inside a CDK dialog — it is gated on
 * `DialogService.hasOpenDialogs()` and on its own open state (doc 29 §3.3's
 * note about exactly this component), and it must not move DOM focus off the
 * canvas. So `navigate()` calls `moveCursor()` instead of keeping an index
 * of its own, and `selectedIndex` now only means anything on the main page.
 * The one input it does not read itself is the page pair: while it is open
 * it is a page PANE (`PageOwnerService.holdOverlay`), so PgUp/PgDn and LT/RT
 * turn the Bag the rail's cue advertises, and focus stays on the canvas.
 *
 * Two consequences of the directive owning the cursor:
 * - **The browse pages CLAMP where the main page wraps.** Wrapping would
 *   teleport the window with no visual continuity and make "▲ is hidden" and
 *   "Up goes to the bottom" true at once (doc 29 §3.2). The main page has
 *   ten or eleven rows, no window, and no chevrons to contradict, so it still
 *   wraps.
 * - **The nav blip comes from the directive**, so `navigate()` must not play
 *   one too — two sounds for one press is how a fix for silence overshoots.
 *
 * This panel is DESIGN space (`.overlay-wrapper`, not a CDK pane): raw
 * 1920x1080 px, font sizes multiplied by `--ui-font-scale`, and heights
 * expressed as a share of `--ui-box-h` — never `dvh`, which is what the old
 * `.menu-scroll` cap reached for.
 */
@Component({
    selector: 'app-hub-menu',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdCursorListDirective,
        PmdCursorRowDirective,
        PmdCursorRailComponent,
        RankBadgeComponent,
        AutoScrollOverflowDirective,
    ],
    template: `
        @if (menuState() !== 'closed') {
        <div class="ground-menu-backdrop" (click)="closeMenu()"></div>
        <div class="ground-menu">
            @switch (menuState()) { @case ('main') {
            <div class="menu-title">
                {{ teamName() }}
                <small class="rank-line">
                    <!-- The tier is written out right beside it -->
                    <app-rank-badge [rank]="rank()" [decorative]="true" />
                    {{ rankName() }}
                </small>
            </div>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('bag')"
                (mouseenter)="selectIndex(row('bag'))"
                (click)="openItems()"
                [disabled]="bag().length === 0">
                Bag
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('moves')"
                (mouseenter)="selectIndex(row('moves'))"
                (click)="openMoves()"
                [disabled]="!canUseMoves()">
                Moves
            </button>
            <!-- The same panel the dungeon shows, fed from the roster: base
                 stats and the held item, with no dungeon-only rows to be
                 wrong about (there are no stages, no speed and no weather in
                 town, so describeStatus simply has none to report). -->
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('status')"
                (mouseenter)="selectIndex(row('status'))"
                (click)="openStatus()"
                [disabled]="!leader()">
                {{ t('story.status.open') }}
            </button>
            <!-- Co-op party status: teammates' HP, conditions and measured
                 ping. Always offered — outside a party it says how to form
                 one, rather than being a row that silently does nothing. -->
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('coop')"
                (mouseenter)="selectIndex(row('coop'))"
                (click)="openPartyStatus()">
                {{ t('story.party.status.open') }}
            </button>
            <!-- The world roster (doc 50 §7a.2), headed by the Zosma row, so
                 joining and leaving are here too. Absent with no world. -->
            @if (zosmaShown()) {
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('zosma')"
                (mouseenter)="selectIndex(row('zosma'))"
                (click)="openWorldRoster()">
                {{ t('story.zosma.menu') }}
            </button>
            }
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('team')"
                (mouseenter)="selectIndex(row('team'))"
                (click)="openTeam()">
                Team
            </button>
            <!-- Under the panel's own title, which IS the team name: the
                 one place a player sees it is the place to change it. -->
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('teamName')"
                (mouseenter)="selectIndex(row('teamName'))"
                (click)="openTeamName()">
                {{ t('story.team_name.menu') }}
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('teamLog')"
                (mouseenter)="selectIndex(row('teamLog'))"
                (click)="openTeamLog()">
                Team Log
            </button>
            <!-- The previous run's combat log, read back in town. Always
                 offered: with no run behind it the page says so, rather than
                 being a row that silently does nothing. -->
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('lastLog')"
                (mouseenter)="selectIndex(row('lastLog'))"
                (click)="openLastRunLog()">
                {{ t('story.dungeon.lastLog.open') }}
            </button>
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('options')"
                (mouseenter)="selectIndex(row('options'))"
                (click)="openAudioSettings()">
                Options
            </button>
            <!-- The remap screen (InputBindingsService), beside the settings
                 it used to be a read-only list inside. -->
            <button
                class="menu-item"
                [class.selected]="selectedIndex() === row('controls')"
                (mouseenter)="selectIndex(row('controls'))"
                (click)="openControls()">
                {{ t('story.controls.open') }}
            </button>
            } @case ('items') {
            <div class="menu-title">
                Bag
                <!-- Slots, not rows: 120 Oran Berries are two (doc 57 §3) -->
                <span class="capacity">
                    <span aria-hidden="true">{{ t('capacity.bag', bagCapacity()) }}</span>
                    <span class="sr-only">{{ t('capacity.aria.bag', bagCapacity()) }}</span>
                </span>
            </div>
            } @case ('moves') {
            <div class="menu-title">Moves</div>
            } }
            <!-- ONE windowed list for both browse pages. It lives outside the
                 switch so Bag and Moves share a directive instance — and
                 outside 'main', so stepping back to the main page destroys
                 it and the next entry starts on row 1 with no reset call. -->
            @if (menuState() !== 'main') {
            <div class="pane" [class.short]="menuState() === 'moves'">
                <ul
                    class="menu-scroll"
                    [appPmdCursorList]="entries()"
                    [pageSize]="menuState() === 'moves' ? moves().length : 'auto'"
                    arrowsOut="pass"
                    #list="appPmdCursorList"
                    [ariaLabel]="menuState() === 'items' ? 'Bag' : 'Moves'">
                    @for (slot of list.window(); track slot.item.key) { @let entry = slot.item;
                    <li [appPmdCursorRow]="slot">
                        <button
                            class="menu-item item-entry"
                            [class.selected]="slot.active"
                            [attr.aria-current]="slot.active ? 'true' : null"
                            [attr.tabindex]="slot.active ? 0 : -1"
                            (pointerenter)="hoverRow($event, list, slot.index)"
                            (click)="activate(entry)">
                            <span class="item-name" appAutoScrollLine>{{ entry.label }}</span>
                            @if (entry.aside) {
                            <span class="item-count">{{ entry.aside }}</span>
                            }
                        </button>
                    </li>
                    }
                </ul>
                <app-pmd-cursor-rail [list]="list" />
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
            /* Hub-only additions over the shared pmd-menu-panel rules */
            .menu-title {
                display: flex;
                justify-content: space-between;
                align-items: baseline;
                gap: 12px;
            }

            .rank-line {
                display: flex;
                align-items: center;
                gap: 4px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }

            /* The list's box, and it has to be DEFINITE: pageSize="auto"
               measures what the container gave the list, and a box derived
               from the list's own rows is circular and settles on one row
               (doc 29 §3.6).

               DESIGN space, so the share is of --ui-box-h — the design box —
               and never dvh. The dvh + --ui-dialog-zoom-inv this replaces was
               the screen-space idiom used at the wrong mount point: inside
               .overlay-wrapper the transform has already applied the scale,
               so a viewport unit here is scaled twice (CLAUDE.md, "UI
               magnification"). */
            .pane {
                display: flex;
                flex-direction: column;
                height: calc(var(--ui-box-h, 1080px) * 0.4);
            }

            /* Moves are a bounded set of four, not a viewport-sized bag.
               Let all rows size the panel; an auto-measured 18% box loses
               rows to font magnification and the pagination rail. */
            .pane.short {
                height: auto;
            }

            .menu-scroll {
                list-style: none;
                margin: 0;
                padding: 0;
                /* No scroller and no flex of its own: the directive
                   host-binds overflow: hidden plus flex: 1 1 0 and renders
                   exactly the rows that fit. */
            }

            /* Uniform by arithmetic (doc 29 §6.1): 14 x 1 + 12 padding = 26,
               and the row states its line box because a move name can carry
               a glyph Pokemon-MD does not have. Nothing wraps — one taller
               row desynchronises the measured window from what it measured. */
            .menu-scroll .menu-item {
                box-sizing: border-box;
                min-height: calc(26px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            /* One line, panned rather than ellipsed (appAutoScrollLine,
               which owns the overflow): a hub station's name is the only
               thing distinguishing one menu row from the next, and the row
               may not grow a second line without breaking the window. */
            .item-name {
                min-width: 0;
                white-space: nowrap;
            }

            /* The rail sits inside the panel's own padding, not the list's. */
            app-pmd-cursor-rail {
                padding: 0 16px;
            }
        `,
    ],
})
export class HubMenuComponent {
    private readonly save = inject(SaveService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly sceneService = inject(SceneService);
    private readonly dialogService = inject(DialogService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly gamepad = inject(LibGamepadService);
    private readonly injector = inject(Injector);
    /**
     * The main page's five original entries are still inline English (a
     * documented gap, not a new one). The Status, Co-op and Last Expedition
     * entries are keyed because they are new copy, and the panels they open
     * are keyed throughout.
     */
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    /**
     * Zosma's row: a world is configured and the beta gate has not shut it.
     * The session is only looked up when a world is configured, so a build
     * without one (every build until launch, and this component's specs)
     * never constructs it from here.
     */
    protected readonly zosmaShown = computed(() => {
        if (!this.injector.get(WorldConfigService).configured()) return false;
        return zosmaShown(true, this.injector.get(PartySessionService).worldState());
    });
    protected readonly mainRows = computed<readonly MainRow[]>(() =>
        this.zosmaShown() ? MAIN_ROWS : MAIN_ROWS.filter(key => key !== 'zosma'),
    );

    protected row(key: MainRow): number {
        return this.mainRows().indexOf(key);
    }

    protected readonly menuState = signal<MenuState>('closed');
    protected readonly selectedIndex = signal(0);
    protected readonly teamName = signal(DEFAULT_TEAM_NAME);
    /** The badge the rank line draws, from the one ladder (doc 04 §Badges). */
    protected readonly rank = signal<RankBadgeView | null>(null);
    protected readonly rankName = signal('');
    /** Saved rows, sticky counts kept: a stuck pile never shares a slot. */
    protected readonly bag = signal<SlotRow[]>([]);
    /** The rank's slot cap, read with the bag on open. */
    protected readonly bagCap = signal(0);
    /** The Bag title's counter params — slots used, not rows. */
    protected readonly bagCapacity = computed(() => ({
        used: rowSlotsUsed(this.bag()),
        max: this.bagCap(),
    }));
    protected readonly moves = signal<string[]>([]);
    /**
     * The leader's roster row, kept whole rather than shredded into `moves`:
     * the Status entry builds its subject from the species, level, vitamins,
     * IQ and held item, and re-reading the save on the click would open the
     * panel a frame late (and a tick out of date with the rest of this menu,
     * which is a snapshot taken on open).
     */
    protected readonly leader = signal<PmdRosterEntry | undefined>(undefined);

    /**
     * The browse pages' cursor list. It owns the cursor, the window and the
     * counter; this component owns the INPUT (see the class docblock), so
     * these two are one roving model and not two.
     */
    private readonly list = viewChild(PmdCursorListDirective);

    /** The scene we are standing in, as a signal — the gate's first part. */
    private readonly scene = toSignal(this.sceneService.getSceneChanges());
    protected readonly sceneKey = computed(() => this.scene()?.scene?.key);
    /**
     * The scene the close-on-handoff effect last saw. Seeded from the service
     * rather than left undefined: an effect's FIRST run is deferred to the
     * next change detection, which is after the keypress that opened the menu
     * in the same tick — so a bare "the scene changed" effect would close the
     * menu it was mounted alongside.
     */
    private lastSceneKey = this.sceneService.getCurrentScene()?.scene?.key;

    /** Bag or moves, in the one row shape the windowed list renders. */
    protected readonly entries = computed<MenuEntry[]>(() => {
        if (this.menuState() === 'items') {
            return this.bag().map(item => ({
                key: item.itemId,
                label: this.getItemName(item.itemId),
                aside: `x${item.qty}`,
            }));
        }
        if (this.menuState() === 'moves') {
            return this.moves().map(move => ({ key: move, label: move, aside: '' }));
        }
        return [];
    });

    /**
     * Live info line for the row under the CURSOR (doc 08). The cursor is
     * the list's, so this follows a d-pad press exactly as it follows the
     * mouse — it used to read a `selectedIndex` the browse pages no longer
     * keep.
     */
    protected readonly infoText = computed(() => {
        const state = this.menuState();
        if (state === 'main') return '';
        const entries = this.entries();
        if (entries.length === 0) return '';
        const entry = entries[Math.min(this.list()?.cursor() ?? 0, entries.length - 1)];
        return state === 'items' ? describeItem(entry.key) : describeMove(entry.key);
    });

    constructor() {
        // The Phaser town scene reads this to pause walking/interactions
        effect(() => this.hubMenu.setOpen(this.menuState() !== 'closed'));

        // A scene handoff drops the menu. It used to fall with the component
        // (the old switch case destroyed it on every scene change) and the
        // panel is a SNAPSHOT of the bag and the leader taken on open — it
        // must not float over the next map, least of all over the dungeon,
        // whose own ground menu answers the same key. Silent: the scene that
        // owned the cancel blip is already gone.
        effect(() => {
            const key = this.sceneKey();
            untracked(() => {
                if (key === this.lastSceneKey) return;
                this.lastSceneKey = key;
                this.menuState.set('closed');
            });
        });

        // PgUp/PgDn and LT/RT page the browse list while the menu owns input.
        const unpage = inject(PageOwnerService).holdOverlay({
            element: inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
            live: () => this.menuState() !== 'closed' && !this.dialogService.hasOpenDialogs(),
        });

        this.registerPadActions();
        this.gamepad
            .buttonEvents()
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(event => {
                if (event.type !== 'down') return;
                if (this.dialogService.hasOpenDialogs()) return;
                if (event.action === PAD_ACTIONS.TOGGLE) {
                    this.toggleMenu();
                    return;
                }
                if (this.menuState() === 'closed') return;
                switch (event.action) {
                    case PAD_ACTIONS.UP:
                        this.navigate(-1);
                        break;
                    case PAD_ACTIONS.DOWN:
                        this.navigate(1);
                        break;
                    case PAD_ACTIONS.CONFIRM:
                        this.confirmSelection();
                        break;
                    case PAD_ACTIONS.BACK:
                        this.goBack();
                        break;
                }
            });

        this.destroyRef.onDestroy(() => {
            unpage();
            this.menuState.set('closed');
            this.hubMenu.setOpen(false);
            for (const action of Object.values(PAD_ACTIONS)) {
                this.gamepad.unregisterAction(action);
            }
        });
    }

    private registerPadActions(): void {
        this.gamepad.registerAction(PAD_ACTIONS.TOGGLE, {
            gamepad: { buttons: [LibGamepadButton.START] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.UP, {
            gamepad: { buttons: [LibGamepadButton.DPAD_UP] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.DOWN, {
            gamepad: { buttons: [LibGamepadButton.DPAD_DOWN] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.CONFIRM, {
            gamepad: { buttons: [LibGamepadButton.A] },
        });
        this.gamepad.registerAction(PAD_ACTIONS.BACK, {
            gamepad: { buttons: [LibGamepadButton.B] },
        });
    }

    @HostListener('document:keydown', ['$event'])
    onGlobalKeydown(event: KeyboardEvent): void {
        if (this.dialogService.hasOpenDialogs()) return;
        // A focused text field (chat input) owns the keyboard — Tab must
        // not steal focus into the menu mid-typing
        const target = event.target as HTMLElement | null;
        if (
            target &&
            (/^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName) || target.isContentEditable)
        ) {
            return;
        }
        if (event.key === 'Tab') {
            // Only OUR Tab gets swallowed. On a scene with no menu the key
            // still has to move focus (the main menu, the quiz, the dungeon —
            // whose ground menu takes it instead), so the gate is asked
            // BEFORE preventDefault, never after.
            if (this.menuState() === 'closed' && !this.canOpen()) return;
            event.preventDefault();
            this.toggleMenu();
            return;
        }
        if (this.menuState() === 'closed') return;
        switch (event.key) {
            case 'Escape':
                event.preventDefault();
                this.closeMenu();
                break;
            case 'ArrowUp':
                event.preventDefault();
                this.navigate(-1);
                break;
            case 'ArrowDown':
                event.preventDefault();
                this.navigate(1);
                break;
            case 'Enter':
            case ' ':
                event.preventDefault();
                this.confirmSelection();
                break;
            case 'Backspace':
                event.preventDefault();
                this.goBack();
                break;
        }
    }

    /**
     * May the menu open right now? See the class docblock for the three
     * parts. Public because it is the whole of this component's contract with
     * the rest of the game — and the thing the per-scene spec asserts.
     */
    canOpen(): boolean {
        if (!sceneHasHubMenu(this.sceneKey())) return false;
        if (this.dialogService.hasOpenDialogs()) return false;
        return this.hubMenu.sceneAllows();
    }

    /**
     * Moves are usable only where the scene registered a flourish hook — the
     * square, whose walker loads the leader's own move animations and whose
     * particle manifest the VFX ride (`DistrictScene.playerAnimations`). Off
     * the square the row would confirm, close the menu and do nothing, so it
     * is disabled there instead, the same way an empty Bag is.
     */
    protected canUseMoves(): boolean {
        return this.moves().length > 0 && !!this.hubMenu.onUseMove;
    }

    private toggleMenu(): void {
        if (this.menuState() === 'closed') {
            if (!this.canOpen()) return;
            this.menuState.set('main');
            this.selectedIndex.set(0);
            void this.refreshData();
            this.playSound('menuSelect');
        } else {
            this.closeMenu();
        }
    }

    /** Bag/rank/moves snapshot on open — the hub mutates them via dialogs. */
    private async refreshData(): Promise<void> {
        try {
            const [profile, bag, leader] = await Promise.all([
                this.save.getProfile(),
                this.save.getBag(),
                this.save.getLeader(),
            ]);
            const rank = rankForRp(profile.rankPoints);
            this.teamName.set(profile.teamName);
            this.rank.set(rankBadgeView(rank.tier));
            this.rankName.set(`${rank.name} Rank`);
            this.bag.set(bag);
            this.bagCap.set(rank.bagSlots);
            this.moves.set(leader?.moves ?? []);
            this.leader.set(leader);
        } catch {
            /* menu still opens; lists stay empty */
        }
    }

    protected selectIndex(index: number): void {
        this.selectedIndex.set(index);
        this.playSound('menuSelect');
    }

    protected openItems(): void {
        if (this.bag().length === 0) return;
        this.menuState.set('items');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    protected openMoves(): void {
        if (!this.canUseMoves()) return;
        this.menuState.set('moves');
        this.selectedIndex.set(0);
        this.playSound('menuConfirm');
    }

    /**
     * The Status panel for the leader, fed from the roster (doc 30 §3.1).
     * Town has no stages, no travel speed and no weather, so `describeStatus`
     * shows the base stats, the held item, the ability and the IQ — and no
     * dungeon-only rows at all. Same dialog the dungeon opens.
     */
    protected openStatus(): void {
        const leader = this.leader();
        if (!leader) return;
        this.closeMenu();
        openStatusPanel(this.dialogService, rosterStatusSubject(leader));
    }

    protected openPartyStatus(): void {
        this.closeMenu();
        openPartyStatus(this.dialogService);
    }

    protected openWorldRoster(): void {
        this.closeMenu();
        openWorldRoster(this.dialogService);
    }

    protected openTeam(): void {
        this.closeMenu();
        this.dialogService.open(TeamManagementDialogComponent);
    }

    /**
     * Rename the team (`TeamNameDialogComponent`). The title above the rows
     * is a snapshot like the rest of this panel, so it is the name read on
     * open — and the panel is closed by the time the dialog saves.
     */
    protected openTeamName(): void {
        const current = this.teamName();
        this.closeMenu();
        openTeamNameDialog(this.dialogService, { mode: 'rename', current });
    }

    /** The Team Log (doc 19): the Charter page of town features. */
    protected openTeamLog(): void {
        this.closeMenu();
        this.dialogService.open(TeamLogDialogComponent);
    }

    /** The previous run's combat log (`LastRunLogDialogComponent`). */
    protected openLastRunLog(): void {
        this.closeMenu();
        openLastRunLog(this.dialogService);
    }

    protected openAudioSettings(): void {
        this.closeMenu();
        this.dialogService.open(AudioSettingsDialogComponent);
    }

    /** Keyboard and pad remapping (`ControlsDialogComponent`). */
    protected openControls(): void {
        this.closeMenu();
        this.dialogService.open(ControlsDialogComponent);
    }

    /** Show off a move in the square — animated locally, replayed on ghosts. */
    protected useMove(moveName: string): void {
        this.hubMenu.onUseMove?.(moveName);
        this.playSound('menuConfirm');
        this.closeMenu();
    }

    protected closeMenu(): void {
        this.menuState.set('closed');
        this.playSound('menuCancel');
    }

    protected getItemName(itemId: string): string {
        return ITEM_CONFIGS[itemId]?.name ?? itemId;
    }

    /**
     * Up/Down, from either input world.
     *
     * The browse pages hand the move to the cursor list, which CLAMPS where
     * the main page wraps — a wrap would teleport the window with no visual
     * continuity and make "▲ is hidden" and "Up goes to the bottom" true at
     * the same time (doc 29 §3.2). The main page is ten or eleven rows with no
     * window and no chevrons to contradict, so it keeps the wrap it always had.
     *
     * No `playSound` on the list path: the directive plays the same nav blip
     * itself, and two sounds for one press is how a fix for silence
     * overshoots.
     */
    private navigate(delta: number): void {
        if (this.menuState() !== 'main') {
            this.list()?.moveCursor(delta < 0 ? -1 : 1);
            return;
        }
        const max = this.mainRows().length;
        this.selectedIndex.set((this.selectedIndex() + delta + max) % max);
        this.playSound('menuSelect');
    }

    /**
     * Mouse hover moves the cursor; a TAP does not (doc 29 §3.4). The old
     * `(mouseenter)` fired on touch too, which previewed an item before the
     * tap's own activation.
     */
    protected hoverRow(
        event: PointerEvent,
        list: { pointTo(index: number): void },
        index: number,
    ): void {
        if (event.pointerType !== 'mouse') return;
        list.pointTo(index);
    }

    /** A row press: moves are usable, bag entries are view-only (doc 08). */
    protected activate(entry: MenuEntry): void {
        if (this.menuState() === 'moves') this.useMove(entry.key);
    }

    private confirmSelection(): void {
        if (this.menuState() === 'main') {
            switch (this.mainRows()[this.selectedIndex()]) {
                case 'bag': return this.openItems();
                case 'moves': return this.openMoves();
                case 'status': return this.openStatus();
                case 'coop': return this.openPartyStatus();
                case 'zosma': return this.openWorldRoster();
                case 'team': return this.openTeam();
                case 'teamName': return this.openTeamName();
                case 'teamLog': return this.openTeamLog();
                case 'lastLog': return this.openLastRunLog();
                case 'options': return this.openAudioSettings();
                case 'controls': return this.openControls();
            }
            return;
        }
        // Items are view-only — the info panel already describes the row the
        // cursor is on, which is the whole of that page.
        const entries = this.entries();
        const entry = entries[Math.min(this.list()?.cursor() ?? 0, entries.length - 1)];
        if (entry) this.activate(entry);
    }

    private goBack(): void {
        if (this.menuState() === 'items' || this.menuState() === 'moves') {
            this.menuState.set('main');
            this.selectedIndex.set(0);
            this.playSound('menuCancel');
        } else {
            this.closeMenu();
        }
    }

    private playSound(type: 'menuSelect' | 'menuConfirm' | 'menuCancel'): void {
        try {
            const scene = this.sceneService.getCurrentScene();
            scene?.sound?.play(type, { volume: UI_SFX_VOLUME.menuNav });
        } catch {
            /* sound not loaded — ignore */
        }
    }
}
