import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { GardenService } from '../../../home/services/garden.service';
import type { GardenDebugRain, GardenRollReport, GardenWaterAllResult } from '../../../home/services/garden.service';
import { HomeEditorStore } from '../../../home/services/home-editor.store';
import { HomeVisitStore } from '../../../home/services/home-visit.store';
import { SaveService } from '../../../../core/services/save/save.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { BALANCE } from '../../../../shared/config/balance.config';
import { CROPS } from '../../../../shared/config/crops.config';
import {
    COMPOST_ITEM_ID,
    FLOWER_ROW_SEED_GENES,
    SHOVEL_ITEM_ID,
    wildRowFor,
} from '../../../../shared/config/flower-genetics';
import { GARDEN_CAN_IDS, WATERING_CAN_ID } from '../../../../shared/config/item-registry';
import { gardenReadout, gardenRollLines } from '../../../home/lib/garden-debug';
import type { GardenReadoutRow } from '../../../home/lib/garden-debug';

/**
 * The F3 menu's live Garden panel (owner request 2026-11-04: "how can I test
 * certain mechanics/items in 3d? for example planting, watering plants …
 * dev controls … so I can see how it all progresses").
 *
 * Every button writes through the garden's own path: watering is
 * `GardenService.water` per bed (the same refusals: no can, visiting,
 * already watered), a day is `GardenService.debugAdvanceDay` (the garden's
 * own pointer, never the real clock), growth is `debugGrowHours` (#4607:
 * every growing bed planted that many hours earlier, then settled; "Grow
 * +6 h", "next stage" and "bloom" all move it), planting is the plot's
 * `debugPlantGarden`. After each write the plot redraws (`debugShowGarden`),
 * and the 3D camp follows the plot's frame (`PlotFrame.garden`), so both
 * views show the result without leaving or reopening anything.
 *
 * The readout is computed from the layout signals, so it moves the moment a
 * write lands, plus the garden's day, which the plot reports each second.
 */

/** Every flower bed row and every crop bed: what "one of each" plants and grants. */
const GARDEN_BED_ROWS: readonly string[] = [
    ...Object.keys(FLOWER_ROW_SEED_GENES),
    ...Object.values(CROPS).map(crop => crop.bedId),
];

/** Watering cans the assortment hands over, as the menu's own kit does. */
const ASSORTMENT_CANS = 3;

/** Compost the tools button hands over: enough to push a few beds a stage. */
const ASSORTMENT_COMPOST = 5;

/** Added to a computed "to next stage" or "to bloom" shift, so the readout's rounding cannot fall short. */
const GROW_MARGIN_HOURS = 0.01;

/** Lines of the last roll shown; the rest go to the console. */
const ROLL_LINES_SHOWN = 12;

/** The slice of `PlotScene` the panel calls, when the plot is the scene on screen. */
interface PlotGardenHooks {
    debugGarden(): { dayKey: string | null };
    debugShowGarden(report?: GardenRollReport): Promise<{ dayKey: string | null }>;
    debugPlantGarden(rows: readonly { furnitureId: string; count: number }[]): Promise<{ planted: number; reason?: string }>;
}

const RAIN_CHOICES: readonly { readonly id: GardenDebugRain; readonly label: string }[] = [
    { id: 'seeded', label: 'Seeded' },
    { id: 'rain', label: 'Always' },
    { id: 'dry', label: 'Never' },
];

@Component({
    selector: 'app-debug-garden-panel',
    standalone: true,
    imports: [LibGameButtonDirective],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="garden-panel" role="group" aria-label="Garden controls">
            <div class="row">
                <button type="button" libGameBtn variant="secondary" (click)="run('Water all', waterAll)">
                    Water every flower
                </button>
            </div>
            <div class="row" role="group" aria-label="Grow, watering every day">
                <span class="label">Grow (watered):</span>
                <button type="button" libGameBtn variant="secondary" (click)="run('Grow 1 day', grow1)">1 day</button>
                <button type="button" libGameBtn variant="secondary" (click)="run('Grow 3 days', grow3)">3 days</button>
                <button type="button" libGameBtn variant="secondary" (click)="run('Grow 7 days', grow7)">7 days</button>
            </div>
            <div class="row">
                <button type="button" libGameBtn variant="secondary" (click)="run(growHoursLabel, growHours)">
                    {{ growHoursLabel }}
                </button>
                <button type="button" libGameBtn variant="secondary" (click)="run('Next stage', growNextStage)">
                    Grow to next stage
                </button>
                <button type="button" libGameBtn variant="secondary" (click)="run('To bloom', growToBloom)">
                    Grow to bloom
                </button>
            </div>
            <div class="row">
                <button type="button" libGameBtn variant="secondary" (click)="run('Dry day', dryDay)">
                    Dry day (no water)
                </button>
            </div>
            <div class="row">
                <button type="button" libGameBtn variant="secondary" (click)="run('Assortment granted', grantAssortment)">
                    Grant every bed + can
                </button>
                <button type="button" libGameBtn variant="secondary" (click)="run('Planted', plantAssortment)">
                    Plant one of every bed
                </button>
            </div>
            <div class="row" role="group" aria-label="Garden v2 tools">
                <button type="button" libGameBtn variant="secondary" (click)="run('Tools granted', grantTools)">
                    Grant Shovel, Compost + cans
                </button>
                <button type="button" libGameBtn variant="secondary" (click)="run('Radiant daisy', plantRadiantDaisy)">
                    Plant a 222 daisy
                </button>
            </div>
            <div class="row" role="group" aria-label="Rain">
                <span class="label">Rain:</span>
                @for (choice of rainChoices; track choice.id) {
                    <button type="button" libGameBtn variant="secondary"
                        [attr.aria-pressed]="rain() === choice.id"
                        (click)="setRain(choice.id)">
                        {{ choice.label }}
                    </button>
                }
            </div>
            <div class="row">
                <button type="button" libGameBtn variant="secondary"
                    (click)="resetArmed() ? run('Garden reset', resetGarden) : resetArmed.set(true)">
                    {{ resetArmed() ? 'Click again: every bed to seed' : 'Reset garden (beds to seed)' }}
                </button>
            </div>

            @if (status(); as s) {
                <div class="status" role="status">{{ s }}</div>
            }

            <div class="readout-head">
                Day {{ day() ?? '?' }} · {{ rows().length }} plant(s) · rain {{ rainLabel() }}
            </div>
            @if (rows().length === 0) {
                <p class="empty">No flowers or crops placed. Grant, then plant (on the plot).</p>
            } @else {
                <ul class="readout" aria-label="Plants">
                    @for (row of rows(); track row.roomId + row.instanceId) {
                        <li [class.dry]="!row.wateredToday">{{ describe(row) }}</li>
                    }
                </ul>
            }
            @if (lines().length) {
                <div class="readout-head">Last roll</div>
                <ul class="readout" aria-label="Last roll">
                    @for (line of lines(); track $index) {
                        <li>{{ line }}</li>
                    }
                </ul>
            }
        </div>
    `,
    styles: [
        `
            .garden-panel {
                display: flex;
                flex-direction: column;
                gap: 4px;
                --lib-game-btn-padding: 3px 6px;
                --lib-game-btn-min-height: 24px;
            }

            .row {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px;
            }

            .label {
                color: #8892a8;
            }

            .status {
                color: #9fe8a8;
            }

            .readout-head {
                margin-top: 4px;
                color: #ffd76a;
            }

            .readout {
                margin: 0;
                padding: 0;
                list-style: none;
                max-height: 180px;
                overflow-y: auto;
                line-height: 1.35;
            }

            .readout li.dry {
                color: #b8c0d0;
            }

            .empty {
                margin: 0;
                color: #8892a8;
            }
        `,
    ],
})
export class DebugGardenPanelComponent {
    private readonly garden = inject(GardenService);
    private readonly editor = inject(HomeEditorStore);
    private readonly visits = inject(HomeVisitStore);
    private readonly save = inject(SaveService);
    private readonly scenes = inject(SceneService);
    private readonly clock = inject(ServerClock);
    private readonly translations = inject(TranslationService);

    protected readonly rainChoices = RAIN_CHOICES;
    protected readonly busy = signal(false);
    protected readonly status = signal<string | null>(null);
    protected readonly resetArmed = signal(false);
    protected readonly lines = signal<string[]>([]);
    /** The garden's day: the plot's when it is on screen, else the service's. */
    protected readonly day = signal<string | null>(null);
    protected readonly rain = this.garden.debugRain;
    protected readonly rainLabel = computed(() => RAIN_CHOICES.find(choice => choice.id === this.rain())?.label ?? '?');

    /** The server instant the readout's hours count from, ticked each second. */
    private readonly now = signal(this.clock.now().getTime());

    /** Every plant on the plot, as the scene draws it: a visit's snapshot, else our own rooms. */
    protected readonly rows = computed(() =>
        gardenReadout(this.visits.snapshot()?.rooms ?? this.editor.rooms(), this.day(), this.now()),
    );

    constructor() {
        void this.garden.today().then(day => this.day.set(this.plot()?.debugGarden().dayKey ?? day), () => undefined);
        // The plot's day can move under the panel (a sleep, a real rollover): read it each second.
        const timer = setInterval(() => {
            const day = this.plot()?.debugGarden().dayKey;
            if (day) this.day.set(day);
            this.now.set(this.clock.now().getTime());
        }, 1000);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }

    /** "Grow +6 h": the F3 Garden panel's server-time step (#4607). */
    protected get growHoursLabel(): string {
        return this.t('devTools.home.gardenGrowHours', { hours: BALANCE.gardenGrowth.debugGrowHours });
    }

    protected t(key: string, params?: Record<string, unknown>): string {
        return this.translations.instant(key, params) as string;
    }

    protected describe(row: GardenReadoutRow): string {
        const name = row.colour ? `${row.colour} ${row.species}` : `${row.species} (crop)`;
        const parts = [`${name} @${row.x},${row.y}`, row.stage];
        parts.push(row.wateredToday ? 'watered today' : `dry ${row.dryDays}d`);
        if (row.plantedAt === null && row.toBloomHours === null) parts.push('not planted yet (untrusted clock)');
        if (row.toNextStageHours !== null) parts.push(`next stage in ${row.toNextStageHours} h`);
        if (row.toBloomHours) parts.push(`${row.kind === 'crop' ? 'ripe' : 'bloom'} in ${row.toBloomHours} h`);
        if (row.thirst) parts.push(`${row.thirst.kind} in ${row.thirst.inDays} dry day(s)`);
        if (row.genes) parts.push(`genes ${row.genes}`);
        return parts.join(' · ');
    }

    protected setRain(choice: GardenDebugRain): void {
        this.garden.debugRain.set(choice);
        this.status.set(`Rain: ${RAIN_CHOICES.find(entry => entry.id === choice)?.label} — applies to the next roll`);
    }

    /** One action, reported inline; the plot redraws after it whatever happened. */
    protected async run(label: string, action: () => Promise<string>): Promise<void> {
        if (this.busy()) return;
        this.resetArmed.set(false);
        this.busy.set(true);
        try {
            this.status.set(`✔ ${await action()}`);
        } catch (error) {
            console.error('[Debug garden]', label, error);
            this.status.set(`✖ ${label} failed (see console)`);
        } finally {
            this.busy.set(false);
        }
    }

    protected readonly waterAll = async (): Promise<string> => {
        const result = await this.garden.debugWaterAll();
        await this.show();
        return `Watered ${result.watered}${refusals(result)}`;
    };

    protected readonly grow1 = (): Promise<string> => this.grow(1);
    protected readonly grow3 = (): Promise<string> => this.grow(3);
    protected readonly grow7 = (): Promise<string> => this.grow(7);

    /** #4607: every growing bed `debugGrowHours` further along on the server clock. */
    protected readonly growHours = (): Promise<string> => this.growBy(BALANCE.gardenGrowth.debugGrowHours);

    /** The hours until the soonest growing bed's next rung (#4607). */
    protected readonly growNextStage = (): Promise<string> => {
        const hours = this.rows().map(row => row.toNextStageHours).filter((h): h is number => h !== null);
        if (hours.length === 0) return Promise.resolve('Nothing is growing (or nothing is planted on a trusted clock yet)');
        return this.growBy(Math.min(...hours), GROW_MARGIN_HOURS);
    };

    /** The hours until every growing bed has bloomed (#4607). */
    protected readonly growToBloom = (): Promise<string> => {
        const hours = this.rows().map(row => row.toBloomHours).filter((h): h is number => h !== null && h > 0);
        if (hours.length === 0) return Promise.resolve('Everything is already in bloom');
        return this.growBy(Math.max(...hours), GROW_MARGIN_HOURS);
    };

    /**
     * Plant every growing bed `hours` (plus `margin`, so a threshold the
     * readout rounded lands on the far side of the shift) earlier, settle,
     * and show what moved.
     */
    private async growBy(hours: number, margin = 0): Promise<string> {
        const { shifted, report } = await this.garden.debugGrowHours(hours + margin);
        const lines = gardenRollLines(report);
        this.lines.set(lines.length ? lines.slice(-ROLL_LINES_SHOWN) : ['(nothing changed)']);
        await this.show(report);
        return this.t('devTools.home.gardenGrewHours', { hours: Math.round(hours * 10) / 10, beds: shifted });
    }

    /** A day with no watering: what thirst does (wilt, then weeds), and rain if it is on. */
    protected readonly dryDay = (): Promise<string> => this.grow(1, undefined, false);

    /**
     * One of every flower bed and crop bed into storage (the bag when it is
     * full), plus watering cans: everything "Plant one of every bed" places.
     */
    protected readonly grantAssortment = async (): Promise<string> => {
        let stored = 0;
        let bagged = 0;
        let refused = 0;
        for (const id of GARDEN_BED_ROWS) {
            if (await this.save.storeGranted(id, 1)) stored++;
            else if (await this.save.addToBag(id, 1, { enforceCap: true })) bagged++;
            else refused++;
        }
        const cans = await this.save.addToBag(WATERING_CAN_ID, ASSORTMENT_CANS, { enforceCap: true });
        const parts = [`${stored} bed(s) → storage`];
        if (bagged) parts.push(`${bagged} → bag`);
        if (refused) parts.push(`${refused} REFUSED (no room)`);
        return `${parts.join(', ')}; watering can ×${ASSORTMENT_CANS} ${cans ? '→ bag' : 'REFUSED (bag full)'}`;
    };

    /**
     * The v2 tools (doc 31 §2.4) into the bag: a Shovel (dig up, seed
     * bags), Compost, and the Copper and Gold cans (the radiant chain's
     * first link is the Gold can).
     */
    protected readonly grantTools = async (): Promise<string> => {
        const grants: [string, number][] = [
            [SHOVEL_ITEM_ID, 1],
            [COMPOST_ITEM_ID, ASSORTMENT_COMPOST],
            ...GARDEN_CAN_IDS.filter(id => id !== WATERING_CAN_ID).map(id => [id, 1] as [string, number]),
        ];
        const parts: string[] = [];
        for (const [itemId, qty] of grants) {
            const ok = await this.save.addToBag(itemId, qty, { enforceCap: true });
            parts.push(`${itemId} ×${qty} ${ok ? '→ bag' : 'REFUSED (bag full)'}`);
        }
        return parts.join(', ');
    };

    /**
     * A Wild daisy (genes `222`, the hybrid) on the plot: the radiant
     * chain's start. Water it with the Gold can, then grow a day.
     */
    protected readonly plantRadiantDaisy = async (): Promise<string> => {
        const plot = this.plot();
        if (!plot) return 'Not on the plot — walk the west road first, then press this';
        const row = wildRowFor('daisy');
        const result = await plot.debugPlantGarden([{ furnitureId: row, count: 1 }]);
        if (result.planted === 0) return `Planted nothing (${result.reason ?? 'unknown'})`;
        return `Planted a ${FLOWER_ROW_SEED_GENES[row]} daisy: water it with the Gold can, then grow a day`;
    };

    /** One of every bed into the yard's free cells, through the plot (it owns the yard's geometry). */
    protected readonly plantAssortment = async (): Promise<string> => {
        const plot = this.plot();
        if (!plot) return 'Not on the plot — walk the west road first, then press this';
        const result = await plot.debugPlantGarden(GARDEN_BED_ROWS.map(furnitureId => ({ furnitureId, count: 1 })));
        if (result.planted === 0) return `Planted nothing (${result.reason ?? 'unknown'})`;
        return `Planted ${result.planted} bed(s): flowers bloomed + watered, the crop as a seed`;
    };

    protected readonly resetGarden = async (): Promise<string> => {
        const count = await this.garden.debugResetGarden();
        this.lines.set([]);
        await this.show();
        return count ? `Reset ${count} bed(s) to unwatered seeds (genes and Ledger kept)` : 'Nothing to reset';
    };

    /**
     * `days` garden days, each watered first unless `water` is false, stopping
     * early once `done` says so. Collects every roll's lines and hands the
     * merged report to the plot, which redraws and keeps it as its last roll.
     */
    private async grow(days: number, done?: () => boolean, water = true): Promise<string> {
        const reports: GardenRollReport[] = [];
        let firstWater: GardenWaterAllResult | null = null;
        for (let day = 0; day < days; day++) {
            if (water) {
                const watered = await this.garden.debugWaterAll();
                firstWater ??= watered;
            }
            reports.push(await this.garden.debugAdvanceDay());
            if (done?.()) break;
        }
        const last = reports[reports.length - 1];
        const merged: GardenRollReport = {
            ...last,
            events: reports.flatMap(report => report.events),
            firstBlooms: reports.flatMap(report => report.firstBlooms),
            completed: reports.flatMap(report => report.completed),
            tickets: reports.reduce((sum, report) => sum + report.tickets, 0),
            rained: reports.some(report => report.rained),
        };
        const lines = reports.flatMap(report => gardenRollLines(report));
        if (lines.length > ROLL_LINES_SHOWN) console.info('[Debug garden] every roll line:\n' + lines.join('\n'));
        this.lines.set(lines.length ? lines.slice(-ROLL_LINES_SHOWN) : ['(nothing changed)']);
        await this.show(merged);
        const noCan = firstWater?.refused['no-can'] ? ' — NO WATERING CAN, nothing was watered (Grant every bed + can)' : '';
        return `${reports.length} day(s) → ${last.dayKey}: ${merged.events.length} event(s)${noCan}`;
    }

    /** Redraw the plot (and so the 3D camp) and take its day. Off the plot, the service's day. */
    private async show(report?: GardenRollReport): Promise<void> {
        const plot = this.plot();
        const state = plot ? await plot.debugShowGarden(report) : null;
        this.day.set(state?.dayKey ?? report?.dayKey ?? (await this.garden.today()));
    }

    private plot(): PlotGardenHooks | null {
        const scene = this.scenes.getCurrentScene() as unknown as Partial<PlotGardenHooks> | undefined;
        return scene?.debugShowGarden && scene.debugGarden && scene.debugPlantGarden ? (scene as PlotGardenHooks) : null;
    }
}

/** ", 2 already watered, 1 no can" — empty when nothing was refused. */
function refusals(result: GardenWaterAllResult): string {
    const names: Record<string, string> = {
        'already-watered': 'already watered',
        'no-can': 'NO CAN (grant one)',
        visiting: 'visiting (not yours)',
        'not-a-flower': 'not a flower',
    };
    const parts = Object.entries(result.refused).map(([reason, count]) => `${count} ${names[reason] ?? reason}`);
    return parts.length ? `; refused: ${parts.join(', ')}` : '';
}
