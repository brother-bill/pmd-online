import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';

import { BALANCE } from '../../../config/balance.config';
import {
    FISHING_PRIZES,
    FISHING_RODS,
    type FishingRodId,
    type FishPoolEntry,
    type RodGateContext,
    rodUnlocked,
} from '../../../config/fishing.config';
import { FISHING_POOLS } from '../../../config/fishing-pools.generated';
import {
    FishingService,
    type FishingHeldItem,
} from '../../../../core/services/fishing/fishing.service';
import { TownRecordsService } from '../../../../core/services/town-records/town-records.service';
import {
    emptyFishingRecord,
    type PmdFishingRecord,
} from '../../../lib/fishing/fishing-records';
import { PmdDialogFrameComponent } from '../pmd-dialog-frame/pmd-dialog-frame.component';
import { PmdDialogScrollDirective } from '../pmd-dialog-frame/pmd-dialog-scroll.directive';
import { PmdScrollShellComponent } from '../../scrollbar/pmd-scroll-shell.component';
import { PmdTabStripComponent } from '../pmd-tab-strip/pmd-tab-strip.component';
import { LAKESIDE_AVAILABLE } from '../../../../features/fishing-3d/lakeside-capability';
import { LakesideViewComponent } from '../../../../features/fishing-3d/lakeside-view.component';

interface LogRow {
    species: string;
    dexNo: number;
    seen: boolean;
    count: number;
    best: number;
    shiny: boolean;
}

type PondTab = 'fish' | 'log' | 'rods' | 'lake';

/**
 * Whiscash Pond station dialog (doc 27): Fish / Log / Rods & Prizes tabs.
 * The Fish tab hands off to the fishing overlay; the Log is the dex-style
 * catch record with silhouettes for unseen species; Rods & Prizes shows the
 * would-be Charter gates for each rod and spends pond tickets.
 *
 * Lakeside 3D (doc 44, D1) is a fourth tab, offered only when
 * `BALANCE.fish3dEnabled` and the device passes the capability gate. Its
 * view sits in a `@defer` block and is used nowhere else in this file, so
 * the compiler splits it — and three.js with it — into a chunk that is
 * requested the first time the tab opens. The 2D pond stays the default.
 */
@Component({
    selector: 'app-pond-dialog',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [
        PmdDialogFrameComponent,
        PmdDialogScrollDirective,
        PmdScrollShellComponent,
        PmdTabStripComponent,
        LakesideViewComponent,
    ],
    template: `
        <app-pmd-dialog-frame
            [label]="t('story.fishing.ui.title')"
            scroll="child"
            [class.lake]="tab() === 'lake'">
            <h2 class="title" pmdDialogHeader>{{ t('story.fishing.ui.title') }}</h2>
            <p class="tickets" role="status" pmdDialogHeader>
                🎟 {{ record().tickets }} {{ t('story.fishing.ui.tickets') }}
            </p>
            <!-- Not inside an @if: content in a control-flow block cannot
                 reach the frame's projection slots, so it hides instead. -->
            <p class="held" role="status" pmdDialogHeader [hidden]="!heldLine()">{{ heldLine() }}</p>
            <app-pmd-tab-strip
                #strip="pmdTabStrip"
                class="tabs"
                pmdDialogHeader
                [tabs]="tabs"
                [selected]="tab()"
                (selectedChange)="selectTab($event)"
                [ariaLabel]="t('story.fishing.ui.title')" />

            <!-- appPmdDialogScroll: the custom bar is a keyboard stop while
                 the panel overflows, so an empty Rods & Prizes tab remains
                 scrollable with d-pad/arrows. -->
            <app-pmd-scroll-shell>
            <div
                class="tab-panel"
                [class.lake]="tab() === 'lake'"
                appPmdDialogScroll
                role="tabpanel"
                [id]="strip.panelId(tab())"
                [attr.aria-labelledby]="strip.tabId(tab())">
                @if (tab() === 'fish') {
                    <p class="blurb">{{ t('story.fishing.ui.blurb') }}</p>
                    <!-- The playtest question this tab exists to answer is
                         "how does one fish?" — so the loop is spelled out
                         above the Cast button, not left to the overlay the
                         player only reaches by pressing it. -->
                    <h3 class="section">{{ t('story.fishing.ui.how.title') }}</h3>
                    <ol class="steps">
                        @for (step of howSteps; track step) {
                            <li>{{ t(step) }}</li>
                        }
                    </ol>
                    <p class="rod-line">
                        {{ t('story.fishing.ui.currentRod') }}:
                        <span class="gold">{{ rodName() }}</span>
                    </p>
                    <p class="setting-hint no-indent">{{ t('story.fishing.ui.currentRodHint') }}</p>
                    <p class="setting-hint no-indent">{{ t('story.fishing.ui.ticketsHelp', ticketParams) }}</p>
                    @if (contestSpecies(); as contest) {
                        <p class="contest-line">
                            {{ t('story.fishing.ui.contestToday', { species: contest }) }}
                        </p>
                    }
                    <label class="setting">
                        <input
                            type="checkbox"
                            [checked]="fishing.patientFishing()"
                            (change)="onPatientChange($event)"
                        />
                        {{ t('story.fishing.ui.patient') }}
                    </label>
                    <p class="setting-hint">{{ t('story.fishing.ui.patientHint') }}</p>
                    <label class="setting">
                        <input
                            type="checkbox"
                            [checked]="fishing.simpleReel()"
                            (change)="onSimpleReelChange($event)"
                        />
                        {{ t('story.fishing.ui.simpleReel') }}
                    </label>
                    <p class="setting-hint">{{ t('story.fishing.ui.simpleReelHint') }}</p>
                } @else if (tab() === 'log') {
                    <p class="log-summary">
                        {{ t('story.fishing.ui.totalCatches', { n: record().totalCatches }) }}
                        ·
                        {{
                            t('story.fishing.ui.linesFound', {
                                n: record().linesFound,
                                total: linesTotal,
                            })
                        }}
                    </p>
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
                } @else if (tab() === 'lake') {
                    <!-- on immediate: the chunk is requested when the tab
                         opens, never before (no idle prefetch) — a player
                         who never opens it never downloads three.js. -->
                    @defer (on immediate) {
                        <app-lakeside-view (leave)="tab.set('fish')" />
                    } @loading (minimum 200ms) {
                        <p class="lake-status" role="status">{{ t('story.fishing.ui.lake.loading') }}</p>
                    } @error {
                        <p class="lake-status" role="alert">{{ t('story.fishing.ui.lake.loadFailed') }}</p>
                    }
                } @else {
                    <h3 class="section first">{{ t('story.fishing.ui.rods') }}</h3>
                    <p class="setting-hint no-indent">{{ t('story.fishing.ui.rodsHelp') }}</p>
                    <ul class="rows">
                        @for (rod of rods; track rod.id) {
                            <li class="row rod-row" [class.locked]="!isRodUnlocked(rod.id)">
                                <span class="name">
                                    {{ t(rod.nameKey) }}
                                    <!-- What the rod DOES, not only whether it
                                         is open: a gate with no reward named
                                         is not an answer to "what unlocks
                                         later". -->
                                    <span class="desc">{{ t(rod.descKey) }}</span>
                                </span>
                                <span class="stat">
                                    {{ isRodUnlocked(rod.id) ? t('story.fishing.ui.unlocked') : t(rod.gateKey) }}
                                </span>
                            </li>
                        }
                    </ul>
                    <h3 class="section">{{ t('story.fishing.ui.prizes') }}</h3>
                    <p class="setting-hint no-indent">{{ t('story.fishing.ui.prizesHelp') }}</p>
                    <ul class="rows">
                        @for (prize of prizes; track prize.id) {
                            <li class="row">
                                <span class="name">{{ t(prize.nameKey) }}</span>
                                @if (owned(prize.id)) {
                                    <span class="stat">{{ t('story.fishing.ui.owned') }}</span>
                                } @else {
                                    <!-- aria-disabled, not disabled: the
                                         price is the point of the row, and
                                         a disabled button leaves the focus
                                         order — the d-pad and a screen
                                         reader could not reach it to read
                                         it. Pressing it says why. -->
                                    <button
                                        type="button"
                                        class="pmd-button action"
                                        [attr.aria-disabled]="canAfford(prize.costTickets) ? null : 'true'"
                                        (click)="buy(prize.id)"
                                    >
                                        🎟 {{ prize.costTickets }}
                                    </button>
                                }
                            </li>
                        }
                    </ul>
                }
            </div>
            </app-pmd-scroll-shell>

            <div class="footer" pmdDialogFooter>
                @if (notice()) {
                    <p class="notice" role="status">{{ notice() }}</p>
                }
                @if (tab() === 'fish') {
                    <button type="button" class="pmd-button pmd-button--primary action" (click)="cast()">
                        {{ t('story.fishing.ui.cast') }}
                    </button>
                }
                <button type="button" class="pmd-button action" (click)="dialogRef.close()">
                    {{ t('story.fishing.ui.leave') }}
                </button>
            </div>
        </app-pmd-dialog-frame>
    `,
    styles: [
        `
            app-pmd-dialog-frame {
                width: 440px;
                max-height: calc(85dvh * var(--ui-dialog-zoom-inv, 0.3333));
            }
            .title {
                margin: 0 0 2px;
                font-size: calc(14px * var(--ui-font-scale, 1));
            }
            .tickets {
                margin: 0 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .tabs {
                display: block;
                margin-bottom: 8px;
            }
            .tab-panel {
                height: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333));
                min-height: 0;
                overflow-y: auto;
            }
            /* The lake wants a wider window than a list does: the frame
               grows to a 16:9 stage over the same panel height, and its own
               96dvw cap still holds it inside the viewport. Viewport units
               in the pane go through the zoom inverse (screen space). */
            app-pmd-dialog-frame.lake {
                width: calc(48dvh * var(--ui-dialog-zoom-inv, 0.3333) * 16 / 9 + 32px);
            }
            .tab-panel.lake {
                overflow: hidden;
            }
            .lake-status {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .blurb,
            .rod-line,
            .contest-line,
            .log-summary {
                font-size: calc(11px * var(--ui-font-scale, 1));
                margin: 0 0 8px;
            }
            .gold {
                color: var(--pmd-gold-bright);
            }
            .setting {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                margin: 10px 0 2px;
                cursor: pointer;
            }
            .setting input {
                width: 14px;
                height: 14px;
            }
            .setting-hint {
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.75;
                margin: 0 0 4px 22px;
                /* Screen space: line-height normal is re-resolved and
                   re-rounded to whole device pixels at every used size
                   inside a zoomed pane, so wrapped hint text stops tracking
                   the viewport (the line-box rule in CLAUDE.md). Explicit,
                   and roomy enough for the fallback face that renders the
                   em dash and multiplication sign, which Pokemon-MD has no
                   glyph for — hence not UI_FONT_LINE_HEIGHT's 0.625. */
                line-height: 1.35;
            }
            /* The same small explanatory voice, but not hanging off a
               checkbox — these sit under a heading or a value line. */
            .setting-hint.no-indent {
                margin-left: 0;
                margin-bottom: 8px;
            }
            .steps {
                margin: 0 0 8px;
                padding-left: 18px;
                font-size: calc(10px * var(--ui-font-scale, 1));
            }
            .steps li {
                margin-bottom: 3px;
                /* Explicit, for the same reason as .setting-hint above —
                   and step 3 holds an em dash, so the box is sized for the
                   fallback face rather than for Pokemon-MD's 0.625. */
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
                font-size: calc(11px * var(--ui-font-scale, 1));
                border-bottom: 1px solid rgba(255, 255, 255, 0.08);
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
            .rod-row.locked {
                opacity: 0.6;
            }
            .stat {
                font-size: calc(10px * var(--ui-font-scale, 1));
                opacity: 0.9;
            }
            .section {
                margin: 10px 0 4px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                color: var(--pmd-gold);
            }
            .section.first {
                margin-top: 0;
            }
            /* A second line inside the row's name column, so a rod reads as
               "what it is" above "what opens it". */
            .desc {
                display: block;
                font-size: calc(9px * var(--ui-font-scale, 1));
                opacity: 0.75;
                line-height: 1.35;
            }
            .footer {
                display: flex;
                align-items: center;
                gap: 8px;
                justify-content: flex-end;
                margin-top: 8px;
            }
            .held {
                margin: 4px 0 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.3;
                color: var(--pmd-gold-bright);
            }
            .notice {
                flex: 1;
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                color: var(--pmd-gold-bright);
            }
            .action {
                font-size: calc(11px * var(--ui-font-scale, 1));
                padding: 6px 12px;
            }
        `,
    ],
})
export class PondDialogComponent {
    protected readonly dialogRef = inject<DialogRef<void>>(DialogRef);
    protected readonly fishing = inject(FishingService);
    private readonly townRecords = inject(TownRecordsService);
    private readonly trans = inject(TranslationService);

    /** Asked once, when the dialog opens (doc 44 §8.4). */
    private readonly lakeAvailable = inject(LAKESIDE_AVAILABLE)();

    /** Labels resolved once: the strip prints strings, not keys. */
    protected readonly tabs: readonly { key: PondTab; label: string }[] = [
        { key: 'fish', label: this.t('story.fishing.ui.tab.fish') },
        { key: 'log', label: this.t('story.fishing.ui.tab.log') },
        { key: 'rods', label: this.t('story.fishing.ui.tab.rods') },
        ...(this.lakeAvailable
            ? [{ key: 'lake' as const, label: this.t('story.fishing.ui.tab.lake') }]
            : []),
    ];
    protected readonly tab = signal<PondTab>('fish');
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
    protected readonly contestSpecies = signal<string | null>(null);
    protected readonly rods = FISHING_RODS;
    protected readonly prizes = FISHING_PRIZES;
    protected readonly linesTotal = BALANCE.fishLinesTotal;

    /** The cast→strike→reel→land loop, in order. */
    protected readonly howSteps = [
        'story.fishing.ui.how.1',
        'story.fishing.ui.how.2',
        'story.fishing.ui.how.3',
        'story.fishing.ui.how.4',
    ];

    /**
     * The ticket economy, read from BALANCE rather than written into the
     * copy — a tuning change must not be able to make the help text lie.
     */
    protected readonly ticketParams = {
        perCatch: BALANCE.fishTicketsPerCatch,
        cap: BALANCE.fishTicketCapPerDay,
        bonus: BALANCE.fishContestBonus,
    };

    private readonly gate = signal<RodGateContext | null>(null);

    /** Every fishable species, dex order, silhouetted until first caught. */
    protected readonly logRows = computed<LogRow[]>(() => {
        const rec = this.record();
        const all: FishPoolEntry[] = [
            ...FISHING_POOLS.common,
            ...FISHING_POOLS.uncommon,
            ...FISHING_POOLS.rare,
            ...FISHING_POOLS.veryRare,
            ...FISHING_POOLS.legendary,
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

    constructor() {
        void this.refresh();
        void this.fishing.loadSettings();
        // Anything this save owns but was never handed over (a prize bought
        // back when the wall recorded ownership and nothing else, a catch
        // that came up while the bag and storeroom were full) lands in the
        // bag or the storeroom now if it fits — idempotent, so opening the
        // dialog twice grants nothing twice — and whatever still does not
        // fit is SAID, so a held catch is never simply missing.
        void this.refreshHeld();
        this.contestSpecies.set(this.fishing.contestSpeciesToday());
    }

    protected rodName(): string {
        const rec = this.record();
        const def = FISHING_RODS.find(r => r.id === rec.rod);
        return def ? this.t(def.nameKey) : rec.rod;
    }

    protected isRodUnlocked(rod: FishingRodId): boolean {
        const ctx = this.gate();
        return ctx !== null && rodUnlocked(rod, ctx);
    }

    protected owned(prizeId: string): boolean {
        return (this.record().prizesOwned ?? []).includes(prizeId);
    }

    /**
     * Change tab — except away from the lake while its line is out (doc 44
     * §1.1): the two reels test different skills, so a cast is never carried
     * from one view into the other, and a stray LB mid-wrangle must not reel
     * the player's fish in for them. Said, not silently refused.
     */
    protected selectTab(tab: PondTab): void {
        const phase = this.fishing.phase();
        const lineOut = phase !== 'idle' && phase !== 'landed' && phase !== 'escaped' && phase !== 'missed';
        if (tab !== this.tab() && this.fishing.reel() === '3d' && lineOut) {
            this.notice.set(this.t('story.fishing.ui.lake.lineOut'));
            return;
        }
        this.tab.set(tab);
    }

    protected cast(): void {
        this.dialogRef.close();
        void this.fishing.start();
    }

    protected canAfford(costTickets: number): boolean {
        return this.record().tickets >= costTickets;
    }

    protected async buy(prizeId: string): Promise<void> {
        // A button that only LOOKS disabled (aria-disabled) still clicks:
        // answer it here, without a record write that can only refuse.
        const cost = FISHING_PRIZES.find(prize => prize.id === prizeId)?.costTickets ?? 0;
        if (!this.canAfford(cost)) {
            this.notice.set(this.t('story.fishing.ui.cannotAfford'));
            return;
        }
        const outcome = await this.fishing.buyPrize(prizeId);
        // A furniture prize says where it WENT: it is an item now, and a
        // player who just spent a hundred tickets should not have to go
        // looking through the bag to find out whether they own an object or
        // a line in a record. `owed` is the full-bag case, said out loud.
        const kind = FISHING_PRIZES.find(prize => prize.id === prizeId)?.kind;
        this.notice.set(
            this.t(
                outcome === 'refused'
                    ? 'story.fishing.ui.cannotAfford'
                    : outcome === 'owed'
                      ? 'story.fishing.ui.boughtOwed'
                      : kind === 'furniture'
                        ? 'story.fishing.ui.boughtFurniture'
                        : 'story.fishing.ui.bought',
            ),
        );
        await this.refresh();
        if (outcome === 'owed') await this.refreshHeld();
    }

    protected onPatientChange(event: Event): void {
        void this.fishing.setPatientFishing((event.target as HTMLInputElement).checked);
    }

    protected onSimpleReelChange(event: Event): void {
        void this.fishing.setSimpleReel((event.target as HTMLInputElement).checked);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private async refreshHeld(): Promise<void> {
        try {
            this.held.set(await this.fishing.heldForYou());
        } catch (error) {
            console.error('[Pond] reading held catches failed', error);
        }
    }

    private async refresh(): Promise<void> {
        this.record.set(await this.townRecords.getFishing());
        this.gate.set(await this.fishing.gateContext());
    }
}
