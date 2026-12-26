import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    type Signal,
    afterNextRender,
    computed,
    effect,
    inject,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { warePicture } from '../../../../shared/config/pack-assets';
import { PACK_PRIZES } from '../../../../shared/config/pack-prizes.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    fishingPrizesOffered,
    FISHING_RODS,
    type FishingRodId,
    type FishPoolEntry,
    type RodGateContext,
    rodUnlocked,
} from '../../../../shared/config/fishing/fishing.config';
import { FISHING_POOLS } from '../../config/fishing-pools.generated';
import {
    FishingService,
    type FishingHeldItem,
} from '../../services/fishing.service';
import { PierService } from '../../services/pier.service';
import { PondOverlayService } from '../../services/pond-overlay.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { emptyFishingRecord, ticketsEarnedOn } from '../../../../shared/lib/fishing-records/fishing-records';
import type { PmdFishingRecord } from '../../../../shared/types/records/fishing';
import { PmdDialogFrameComponent } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../../../../shared/components/dialog/pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../../../shared/components/scrollbar/pmd-scroll-shell.component';
import { CHAT_SAID_ID } from '../../../../shared/components/overlays/hud-dock/hud-dock.service';
import { FullViewComponent } from '../../../../shared/components/overlays/full-view/full-view.component';
import { LAKESIDE_AVAILABLE } from '../../view-3d/lakeside-capability';
import { LakesideViewComponent } from '../../view-3d/lakeside-view.component';
import { PierListComponent } from './pier-list.component';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

interface LogRow {
    species: string;
    dexNo: number;
    seen: boolean;
    count: number;
    best: number;
    shiny: boolean;
}

/** Undefined for a panel that is not there (`BALANCE.sharedPier` off). */
interface PanelParts {
    readonly button: Signal<ElementRef<HTMLElement> | undefined>;
    readonly frame: Signal<ElementRef<HTMLElement> | undefined>;
    readonly close: Signal<ElementRef<HTMLElement> | undefined>;
}

/** The side panels over the lake; at most one is open. */
export type PondPanel = 'log' | 'rods' | 'pier';

/**
 * Whiscash Pond, full view (owner playtest 2026-09-27): the lake covers the
 * game canvas instead of sitting in a dialog, and Log and Rods & Prizes are
 * buttons on the screen that open side panels OVER the lake. There are no
 * tabs, so there is nothing to refuse while a line is out: a panel can open
 * at any time and the fish carries on underneath it.
 *
 * Mounted by `phaser-game.component.html` while `PondOverlayService.isOpen()`,
 * inside the shared full-view chrome (`FullViewComponent`: the pane's zoom,
 * the modal gate, the pad claim, the focus trap and focus return — the 3D
 * café wears the same one). What is the pond's own:
 * - **The pad**: one more claim per open panel, so B shuts the panel first.
 * - **Keyboard**: Escape shuts an open panel, else leaves.
 * - **Screen readers**: the surface is a modal `dialog` named "Whiscash
 *   Pond"; each panel is a `dialog` named by its heading, with its own Close.
 *   Their buttons are toggles: `aria-pressed` while their panel is
 *   open, which is also ngx-ui's selected look, so no outline of our own.
 *   The Landing holds its walker until `PondOverlayService.open()` resolves.
 * - **Look** (owner 2026-11-20): the bar is the 3D views' HUD panel
 *   (`.pmd-hud-panel`) and every button here wears `.pmd-hud-btn`'s resting
 *   tokens; the font is the full view's, the game's.
 *
 * "Fishing now" (doc 108 §7) is the third button and panel: the other
 * players on the shared pier, counted on the button and listed by
 * `PierListComponent`. Neither exists while `BALANCE.sharedPier` is off.
 *
 * The lake itself is still the one `@defer` door to the three.js chunk.
 */
@Component({
    selector: 'app-pond-overlay',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        LibGameButtonDirective,
        FullViewComponent,
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        LakesideViewComponent,
        PierListComponent,
    ],
    template: `
        <app-full-view class="pond" labelledBy="pond-title" [owns]="chatSaidId" (dismiss)="onDismiss()">
            <div class="bar pmd-hud-panel" data-screen-notice-avoid>
                <div class="bar-info">
                    <h2 id="pond-title" class="title">{{ t('story.fishing.ui.title') }}</h2>
                    <p class="tickets" role="status">
                        🎟 {{ record().tickets }} {{ t('story.fishing.ui.tickets') }}
                        <span class="tickets-today">{{
                            t('story.fishing.ui.ticketsToday', { n: ticketsToday(), cap: ticketCap })
                        }}</span>
                    </p>
                </div>
                <div class="bar-tools">
                    <button
                        #logButton
                        type="button"
                        libGameBtn variant="secondary" class="bar-button pmd-hud-btn"
                        aria-controls="pond-panel-log"
                        [attr.aria-pressed]="panel() === 'log'"
                        (click)="togglePanel('log')">
                        {{ t('story.fishing.ui.button.log') }}
                    </button>
                    <button
                        #rodsButton
                        type="button"
                        libGameBtn variant="secondary" class="bar-button pmd-hud-btn"
                        aria-controls="pond-panel-rods"
                        [attr.aria-pressed]="panel() === 'rods'"
                        (click)="togglePanel('rods')">
                        {{ t('story.fishing.ui.button.rods') }}
                    </button>
                    @if (sharedPier) {
                        <button
                            #pierButton
                            type="button"
                            libGameBtn variant="secondary" class="bar-button pmd-hud-btn"
                            aria-controls="pond-panel-pier"
                            [attr.aria-pressed]="panel() === 'pier'"
                            (click)="togglePanel('pier')">
                            {{ t('story.fishing.ui.pier.button', { n: pier.count() }) }}
                        </button>
                    }
                    <button type="button" libGameBtn variant="secondary" class="bar-button pmd-hud-btn leave" (click)="close()">
                        {{ t('story.fishing.ui.leave') }}
                    </button>
                </div>
                <!-- Always in the DOM so it is a live region before it has
                     anything to say; hidden while Whiscash holds nothing. -->
                <p class="held" role="status" [hidden]="!heldLine()">{{ heldLine() }}</p>
            </div>

            <div class="lake">
                @if (lakeAvailable) {
                    <!-- The one dynamic import site, so three.js stays in the
                         lake chunk and is fetched only when the pond opens. -->
                    @defer (on immediate) {
                        <app-lakeside-view [covered]="panel() !== null" (leave)="close()" />
                    } @loading (minimum 200ms) {
                        <p class="lake-status" role="status">{{ t('story.fishing.ui.lake.loading') }}</p>
                    } @error {
                        <p class="lake-status" role="alert">{{ t('story.fishing.ui.lake.loadFailed') }}</p>
                    }
                } @else {
                    <div class="lake-unavailable" role="status" aria-live="polite">
                        <h3 class="section first">{{ t('story.fishing.ui.lake.unavailableTitle') }}</h3>
                        <p class="lake-status">{{ t('story.fishing.ui.lake.unavailable') }}</p>
                    </div>
                }

                <!-- The Log. Hidden rather than @if, so the button's
                     aria-controls always names something. -->
                <app-pmd-dialog-frame
                    #logPanel
                    id="pond-panel-log"
                    class="side-panel"
                    data-screen-notice-avoid
                    role="dialog"
                    aria-labelledby="pond-panel-log-title"
                    scroll="child"
                    [hidden]="panel() !== 'log'">
                    <div class="panel-head" pmdDialogHeader>
                        <h3 id="pond-panel-log-title" class="section first">{{ t('story.fishing.ui.button.log') }}</h3>
                        <button #logClose type="button" libGameBtn variant="secondary" class="panel-close pmd-hud-btn" (click)="closePanel()">
                            {{ t('story.fishing.ui.panelClose') }}
                        </button>
                    </div>
                    <p class="log-summary" pmdDialogHeader>
                        {{ t('story.fishing.ui.totalCatches', { n: record().totalCatches }) }}
                        ·
                        {{ t('story.fishing.ui.linesFound', { n: record().linesFound, total: linesTotal }) }}
                    </p>
                    <app-pmd-scroll-shell>
                        <div id="pond-panel-log-body" class="panel-body" appPmdDialogScroll aria-labelledby="pond-panel-log-title">
                            <ul class="rows">
                                @for (row of logRows(); track row.species) {
                                    <li class="row" [class.unseen]="!row.seen">
                                        @if (row.seen) {
                                            <span class="name">
                                                {{ row.species }}
                                                @if (row.shiny) {
                                                    <span class="shiny" [attr.aria-label]="t('story.fishing.ui.shinyCaught')">✨</span>
                                                }
                                            </span>
                                            <span class="stat">×{{ row.count }}</span>
                                            <span class="stat">{{ row.best }} cm</span>
                                        } @else {
                                            <span class="name silhouette">???</span>
                                            <span class="stat">#{{ row.dexNo }}</span>
                                        }
                                    </li>
                                }
                            </ul>
                        </div>
                    </app-pmd-scroll-shell>
                </app-pmd-dialog-frame>

                <!-- Rods & Prizes. -->
                <app-pmd-dialog-frame
                    #rodsPanel
                    id="pond-panel-rods"
                    class="side-panel"
                    data-screen-notice-avoid
                    role="dialog"
                    aria-labelledby="pond-panel-rods-title"
                    scroll="child"
                    [hidden]="panel() !== 'rods'">
                    <div class="panel-head" pmdDialogHeader>
                        <h3 id="pond-panel-rods-title" class="section first">{{ t('story.fishing.ui.button.rods') }}</h3>
                        <button #rodsClose type="button" libGameBtn variant="secondary" class="panel-close pmd-hud-btn" (click)="closePanel()">
                            {{ t('story.fishing.ui.panelClose') }}
                        </button>
                    </div>
                    <!-- appPmdDialogScroll: the custom bar is a keyboard stop
                         while the panel overflows, so a Rods & Prizes list
                         with nothing affordable still scrolls with the d-pad. -->
                    <app-pmd-scroll-shell>
                        <div id="pond-panel-rods-body" class="panel-body" appPmdDialogScroll aria-labelledby="pond-panel-rods-title">
                            <h4 class="section first">{{ t('story.fishing.ui.rods') }}</h4>
                            <p class="setting-hint">{{ t('story.fishing.ui.rodsHelp') }}</p>
                            <p class="setting-hint">{{ t('story.fishing.ui.poolsHelp') }}</p>
                            <ul class="rows">
                                @for (rod of rods; track rod.id) {
                                    <li class="row rod-row" [class.locked]="!isRodUnlocked(rod.id)">
                                        <span class="name">
                                            {{ t(rod.nameKey) }}
                                            <!-- What the rod DOES, not only whether
                                                 it is open: a gate with no reward
                                                 named is not an answer to "what
                                                 unlocks later". -->
                                            <span class="desc">{{ t(rod.descKey) }}</span>
                                        </span>
                                        <span class="stat">
                                            {{ isRodUnlocked(rod.id) ? t('story.fishing.ui.unlocked') : t(rod.gateKey) }}
                                        </span>
                                    </li>
                                }
                            </ul>
                            <h4 class="section">{{ t('story.fishing.ui.prizes') }}</h4>
                            <!-- How tickets are earned, the daily cap included
                                 (Discord, 2026-12-06: the cap was said nowhere). -->
                            <p class="setting-hint">{{ t('story.fishing.ui.ticketsHelp', ticketsHelpParams) }}</p>
                            <ul class="rows">
                                @for (prize of prizes; track prize.id) {
                                    <li class="row">
                                        @if (pictureOf(prize.id); as src) { <img class="picture" [src]="src" alt="" loading="lazy" /> }
                                        <span class="name">{{ t(prize.nameKey) }}</span>
                                        @if (owned(prize.id)) {
                                            <span class="stat">{{ t('story.fishing.ui.owned') }}</span>
                                        } @else {
                                            <!-- aria-disabled, not disabled: the
                                                 price is the point of the row, and a
                                                 disabled button leaves the focus
                                                 order — the d-pad and a screen
                                                 reader could not reach it to read
                                                 it. Pressing it says why. -->
                                            <button
                                                type="button"
                                                libGameBtn variant="secondary" class="action pmd-hud-btn"
                                                [attr.aria-disabled]="canAfford(prize.costTickets) ? null : 'true'"
                                                (click)="buy(prize.id)">
                                                🎟 {{ prize.costTickets }}
                                            </button>
                                        }
                                    </li>
                                }
                            </ul>
                        </div>
                    </app-pmd-scroll-shell>
                    <p class="notice" role="status" pmdDialogFooter>{{ notice() }}</p>
                </app-pmd-dialog-frame>

                <!-- Fishing now. The frame is always there for aria-controls;
                     the list only while it is open. -->
                @if (sharedPier) {
                    <app-pmd-dialog-frame
                        #pierPanel
                        id="pond-panel-pier"
                        class="side-panel"
                        data-screen-notice-avoid
                        role="dialog"
                        aria-labelledby="pond-panel-pier-title"
                        scroll="child"
                        [hidden]="panel() !== 'pier'">
                        <div class="panel-head" pmdDialogHeader>
                            <h3 id="pond-panel-pier-title" class="section first">{{ t('story.fishing.ui.pier.title') }}</h3>
                            <button #pierClose type="button" libGameBtn variant="secondary" class="panel-close pmd-hud-btn" (click)="closePanel()">
                                {{ t('story.fishing.ui.panelClose') }}
                            </button>
                        </div>
                        <app-pmd-scroll-shell>
                            <div id="pond-panel-pier-body" class="panel-body" appPmdDialogScroll aria-labelledby="pond-panel-pier-title">
                                @if (panel() === 'pier') {
                                    <app-pier-list (said)="notice.set($event)" (noRowLeft)="pierClose.focus()" />
                                }
                            </div>
                        </app-pmd-scroll-shell>
                        <p class="notice" role="status" pmdDialogFooter>{{ notice() }}</p>
                    </app-pmd-dialog-frame>
                }
            </div>
        </app-full-view>
    `,
    styles: [
        `
            /* Position, zoom and stacking are the full-view chrome's. */
            :host {
                display: contents;
            }
            /* The bar's look is .pmd-hud-panel (styles.scss), the 3D camera
               strip's panel (owner 2026-11-20); this is its layout. It
               floats a little off the edges, like the strip. */
            .bar {
                flex: 0 0 auto;
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 8px;
                margin: 6px 6px 0;
                padding: 4px 8px;
            }
            .bar-info {
                flex: 1 1 auto;
                display: flex;
                align-items: baseline;
                flex-wrap: wrap;
                gap: 2px 10px;
                min-width: 0;
            }
            .title {
                margin: 0;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .tickets {
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-gold-bright);
            }
            .tickets-today {
                margin-left: 6px;
                white-space: nowrap;
            }
            .bar-tools {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }
            /* The buttons' resting look is .pmd-hud-btn (styles.scss); focus,
               hover and selected (aria-pressed: the open panel's button) are
               ngx-ui's. Never under a 44 x 44 CSS px target for touch (2.5.8
               asks 24); divided by the zoom, as the lake's own buttons are. */
            .bar-button,
            .panel-close {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                padding: 4px 10px;
                min-width: calc(44px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(44px * var(--ui-dialog-zoom-inv, 1));
            }
            .held {
                flex: 1 0 100%;
                margin: 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.3;
                color: var(--pmd-gold-bright);
            }
            .held[hidden] {
                display: none;
            }
            /* The lake takes every pixel under the bar. */
            .lake {
                position: relative;
                flex: 1 1 auto;
                min-height: 0;
                display: flex;
                flex-direction: column;
            }
            .lake > app-lakeside-view {
                flex: 1 1 auto;
                min-height: 0;
            }
            .lake-status {
                margin: 8px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }
            .lake-unavailable {
                padding: 8px;
            }
            /* The side panels float over the lake's LEFT edge: the right one
               holds the Cast button and the scene's own Controls, which a
               panel must never cover — the fish goes on under it. */
            app-pmd-dialog-frame.side-panel {
                position: absolute;
                top: 6px;
                left: 6px;
                bottom: 6px;
                z-index: 3;
                width: 240px;
                max-width: calc(100% - 12px);
                max-height: none;
            }
            app-pmd-dialog-frame.side-panel[hidden] {
                display: none;
            }
            .panel-head {
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .panel-body {
                flex: 1;
                min-height: 0;
                overflow-y: auto;
            }
            .log-summary {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                margin: 4px 0;
            }
            .setting-hint {
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                opacity: 0.75;
                margin: 0 0 8px;
                /* Screen space: an explicit line box (the line-box rule in
                   CLAUDE.md), roomy enough for the fallback face that draws
                   the em dash Pokemon-MD has no glyph for. */
                line-height: 1.35;
            }
            .rows {
                list-style: none;
                margin: 0;
                padding: 0;
            }
            .row {
                display: flex;
                align-items: center;
                gap: 8px;
                padding: 4px 2px;
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
            }
            .picture {
                flex: none;
                width: 40px;
                height: 40px;
            }
            .row .name {
                flex: 1;
            }
            .silhouette {
                opacity: 0.55;
            }
            .unseen {
                opacity: 0.7;
            }
            /* What opens a rod takes half the row at most, so what the rod does stays readable. */
            .rod-row .stat {
                max-width: 45%;
                text-align: end;
            }
            .rod-row.locked {
                opacity: 0.6;
            }
            .stat {
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                opacity: 0.9;
            }
            .section {
                margin: 10px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: var(--pmd-gold);
            }
            .section.first {
                margin-top: 0;
            }
            .panel-head .section {
                margin: 0;
            }
            /* A second line inside the row's name column, so a rod reads as
               "what it is" above "what opens it". */
            .desc {
                display: block;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                opacity: 0.75;
                line-height: 1.35;
            }
            .notice {
                margin: 6px 0 0;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                color: var(--pmd-gold-bright);
            }
            .notice:empty {
                margin: 0;
            }
            .action {
                font-size: max(var(--ui-text-floor, 0px), calc(11px * var(--ui-font-scale, 1)));
                padding: 6px 12px;
            }
        `,
    ],
})
export class PondOverlayComponent {
    protected readonly fishing = inject(FishingService);
    private readonly pond = inject(PondOverlayService);
    private readonly dialogs = inject(DialogService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly crashReports = inject(CrashReportService);
    private readonly trans = inject(TranslationService);
    private readonly injector = inject(Injector);

    private readonly logButton = viewChild.required<ElementRef<HTMLButtonElement>>('logButton');
    private readonly rodsButton = viewChild.required<ElementRef<HTMLButtonElement>>('rodsButton');
    private readonly logPanel = viewChild.required('logPanel', { read: ElementRef });
    private readonly rodsPanel = viewChild.required('rodsPanel', { read: ElementRef });
    private readonly logClose = viewChild.required<ElementRef<HTMLButtonElement>>('logClose');
    private readonly rodsClose = viewChild.required<ElementRef<HTMLButtonElement>>('rodsClose');
    private readonly pierButton = viewChild<ElementRef<HTMLButtonElement>>('pierButton');
    private readonly pierPanel = viewChild('pierPanel', { read: ElementRef });
    private readonly pierClose = viewChild<ElementRef<HTMLButtonElement>>('pierClose');

    /** Each panel: the bar button that toggles it, its frame, and its Close. */
    private readonly panels: Readonly<Record<PondPanel, PanelParts>> = {
        log: { button: this.logButton, frame: this.logPanel, close: this.logClose },
        rods: { button: this.rodsButton, frame: this.rodsPanel, close: this.rodsClose },
        pier: { button: this.pierButton, frame: this.pierPanel, close: this.pierClose },
    };

    protected readonly sharedPier = BALANCE.sharedPier;
    /** The chat is over the lake, so its lines are heard here too. */
    protected readonly chatSaidId = CHAT_SAID_ID;
    protected readonly pier = inject(PierService);

    /** Asked once, when the pond opens (doc 44 §8.4). */
    protected readonly lakeAvailable = inject(LAKESIDE_AVAILABLE)();

    protected readonly panel = signal<PondPanel | null>(null);
    protected readonly record = signal<PmdFishingRecord>(emptyFishingRecord());
    protected readonly notice = signal<string>('');
    /** What Whiscash is holding because the bag and storeroom were full. */
    protected readonly held = signal<readonly FishingHeldItem[]>([]);
    protected readonly heldLine = computed(() => {
        const held = this.held();
        if (held.length === 0) return '';
        const items = held
            .map(item => (item.qty > 1 ? `${item.name} ×${item.qty}` : item.name))
            .join(', ');
        return this.t('story.fishing.ui.held', { items });
    });
    protected readonly rods = FISHING_RODS;
    protected readonly prizes = fishingPrizesOffered();
    protected readonly pictureOf = (id: string): string | null => (PACK_PRIZES[id] ? warePicture(PACK_PRIZES[id].ware) : null);
    protected readonly linesTotal = BALANCE.fishLinesTotal;
    protected readonly ticketCap = BALANCE.fishTicketCapPerDay;
    protected readonly ticketsHelpParams = {
        perCatch: BALANCE.fishTicketsPerCatch,
        cap: BALANCE.fishTicketCapPerDay,
        bonus: BALANCE.fishContestBonus,
    };
    /** Tickets the daily cap has counted today, against `ticketCap` in the bar. */
    protected readonly ticketsToday = computed(() => ticketsEarnedOn(this.record(), this.fishing.gameDay()));

    private readonly gate = signal<RodGateContext | null>(null);

    /** Every fishable species, dex order, silhouetted until first caught. */
    protected readonly logRows = computed<LogRow[]>(() => {
        const rec = this.record();
        const all: FishPoolEntry[] = [
            ...FISHING_POOLS.common,
            ...FISHING_POOLS.uncommon,
            ...FISHING_POOLS.rare,
            ...FISHING_POOLS.veryRare,
        ].sort((a, b) => a.dexNo - b.dexNo);
        return all.map(entry => {
            const line = rec.bySpecies[entry.species];
            return {
                species: entry.species,
                dexNo: entry.dexNo,
                seen: line !== undefined,
                count: line?.count ?? 0,
                best: line?.best ?? 0,
                shiny: line?.shiny ?? false,
            };
        });
    });

    private releasePanelClaim: (() => void) | null = null;

    constructor() {
        const detach = this.pond.attach();
        inject(DestroyRef).onDestroy(() => {
            this.releasePanelClaim?.();
            this.releasePanelClaim = null;
            detach();
        });

        void this.refresh();
        // Anything this save owns but was never handed over (a prize bought
        // back when the wall recorded ownership and nothing else, a catch
        // that came up while the bag and storeroom were full) lands in the
        // bag or the storeroom now if it fits — idempotent, so opening the
        // pond twice grants nothing twice — and whatever still does not fit
        // is SAID, so a held catch is never simply missing.
        void this.refreshHeld();

        // The bar's tickets and the Log follow a catch once it is written.
        effect(() => {
            if (this.fishing.phase() !== 'landed') return;
            untracked(() => {
                void this.fishing.settled().then(async () => {
                    await this.refresh();
                    await this.refreshHeld();
                });
            });
        });
    }

    /** Leave the pond. The lake reels in on its way out. */
    close(): Promise<void> {
        return this.pond.close();
    }

    // ─── the side panels ───

    protected togglePanel(panel: PondPanel): void {
        if (this.panel() === panel) this.closePanel();
        else this.openPanel(panel);
    }

    /**
     * Show a panel over the lake and move into it: focus on its Close, where
     * a reader hears the panel's name, and the pad scoped to it so B shuts
     * it rather than the pond. The line stays out — nothing here touches it.
     */
    private openPanel(panel: PondPanel): void {
        const { frame, close } = this.panels[panel];
        const element = frame()?.nativeElement;
        if (!element) return;
        this.releasePanelClaim?.();
        this.panel.set(panel);
        this.notice.set('');
        void this.refresh();
        this.releasePanelClaim = this.dialogs.claimInput({
            element,
            cancel: () => this.closePanel(),
        });
        afterNextRender(() => close()?.nativeElement.focus(), { injector: this.injector });
    }

    /** Close, Escape, the pad's B, or the button again — focus back on the button. */
    protected closePanel(): void {
        const open = this.panel();
        if (!open) return;
        this.panel.set(null);
        this.releasePanelClaim?.();
        this.releasePanelClaim = null;
        this.panels[open].button()?.nativeElement.focus();
    }

    /**
     * Escape or the pad's B on the surface: an open panel first, then the
     * pond. (With a panel open B is the panel's own claim; Escape lands
     * here.) The lake's Controls help stops its Escape before this sees it.
     */
    protected onDismiss(): void {
        if (this.panel()) this.closePanel();
        else void this.close();
    }

    // ─── Rods & Prizes ───

    protected isRodUnlocked(rod: FishingRodId): boolean {
        const ctx = this.gate();
        return ctx !== null && rodUnlocked(rod, ctx);
    }

    protected owned(prizeId: string): boolean {
        return (this.record().prizesOwned ?? []).includes(prizeId);
    }

    protected canAfford(costTickets: number): boolean {
        return this.record().tickets >= costTickets;
    }

    protected async buy(prizeId: string): Promise<void> {
        // A button that only LOOKS disabled (aria-disabled) still clicks:
        // answer it here, without a record write that can only refuse.
        const prize = this.prizes.find(({ id }) => id === prizeId);
        const cost = prize?.costTickets ?? 0;
        if (!this.canAfford(cost)) {
            this.notice.set(this.t('story.fishing.ui.cannotAfford'));
            return;
        }
        const outcome = await this.fishing.buyPrize(prizeId);
        // A furniture prize says where it WENT: it is an item now, and a
        // player who just spent a hundred tickets should not have to go
        // looking through the bag to find out whether they own an object or
        // a line in a record. `owed` is the full-bag case, said out loud.
        const kind = prize?.kind;
        this.notice.set(
            this.t(
                outcome === 'refused'
                    ? 'story.fishing.ui.cannotAfford'
                    : outcome === 'owed'
                      ? 'story.fishing.ui.boughtOwed'
                      : outcome === 'home'
                        ? 'packRooms.wares.bought'
                      : kind === 'furniture'
                        ? 'story.fishing.ui.boughtFurniture'
                        : 'story.fishing.ui.bought',
                { name: prize ? this.t(prize.nameKey) : '' },
            ),
        );
        await this.refresh();
        if (outcome === 'owed') await this.refreshHeld();
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async refreshHeld(): Promise<void> {
        try {
            this.held.set(await this.fishing.heldForYou());
        } catch (error) {
            this.crashReports.reportRejection('pond/held-catches')(error);
        }
    }

    /** The record and the rod ladder — on open, and again as a panel opens (a catch may have moved them). */
    private async refresh(): Promise<void> {
        this.record.set(await this.townRecords.getFishing());
        this.gate.set(await this.fishing.gateContext());
    }
}
