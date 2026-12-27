import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { DungeonTurnStore } from '../../lib/turn-system';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { ProgressService } from '../../../../core/services/progress/progress.service';
import { floorCountKnown } from '../../lib/floor-reveal';
import { CAFE_MEAL_KEYS, cafeMealBuff } from '../../../../shared/config/cafe/cafe-meals.config';
import type { CafeMealRun } from '../../../../shared/lib/cafe-meal/cafe-meal';

/** What the run's floor count is, for the pill (doc 69 §3 [B]). */
export interface FloorPillRun {
    readonly isPit: () => boolean;
    readonly isRaid: () => boolean;
    readonly isDojo: () => boolean;
    readonly isTutorial: () => boolean;
    /** A seeded run (doc 87 §4.1): its fixed depth is always shown. */
    readonly isSeeded?: () => boolean;
    readonly isActive: () => boolean;
    readonly totalFloors: () => number;
    /** The run's dungeon (its id decides whether the total is revealed). */
    readonly dungeon?: () => { readonly id: string } | null;
    /** The run's café meal on a floor (doc 75 §4.3), or null with none. */
    readonly cafeMealOn?: (floor: number) => CafeMealRun | null;
}

/**
 * The pill's café meal chip (doc 75 §4.3): the buff's key and the floors it
 * has left on `floor`, counting this one, or null once spent (or with no
 * meal). The belly bonus has no chip: the Belly gauge already shows its max.
 */
export function floorPillMeal(run: FloorPillRun, floor: number): { key: string; floors: number } | null {
    const meal = run.cafeMealOn?.(floor) ?? null;
    const buff = meal && meal.floorsLeft > 0 ? cafeMealBuff(meal.dish) : null;
    return meal && buff ? { key: CAFE_MEAL_KEYS[buff].chip, floors: meal.floorsLeft } : null;
}

/**
 * The pill's denominator: the run's floors with the boss floor counted
 * (`def.floors + 1`, the arena is the floor after the last regular one), or
 * null where a run has no fixed depth or no boss floor to count. The Pit is
 * endless and a raid, a dojo bout and a run with no def have no total worth
 * showing; the tutorial's two floors are the whole of it.
 */
export function floorPillTotal(run: FloorPillRun): number | null {
    // A seeded run's depth is fixed and public, with no boss floor after it
    // (doc 87 §4.1): `run.floors` (50 for the daily, 99 for the weekly),
    // whatever skin the floor wears.
    if (run.isActive() && run.isSeeded?.()) return run.totalFloors();
    if (!run.isActive() || run.isPit() || run.isRaid() || run.isDojo()) return null;
    if (run.isTutorial()) return run.totalFloors();
    return run.totalFloors() + 1;
}

/**
 * What the pill prints after the slash, or null for a bare "Floor 2": the
 * run's total (`floorPillTotal`) only once the player may know it
 * (`floorCountKnown`, the gate's rule too), the tutorial always.
 */
export function floorPillShownTotal(run: FloorPillRun, reads: { isCleared(id: string): boolean }): number | null {
    const total = floorPillTotal(run);
    if (total === null || run.isTutorial() || run.isSeeded?.()) return total;
    const id = run.dungeon?.()?.id;
    return id && floorCountKnown(id, reads) ? total : null;
}

/**
 * The floor and turn pill, top-centre (doc 69 §3 [B], ticket H1): "Floor
 * 2/4 · Turn 44", or "Floor 7 · Turn 12" where the run has no total, and
 * "· Hearty meal: 2 floors" after it while a café meal's buff lasts.
 *
 * Plain text, deliberately not a live region: the turn changes on every
 * step, and the floor change is already announced by the floor card. A
 * screen reader can still read it whenever it wants.
 *
 * Design space: raw 1920x1080 px, fonts times --ui-font-scale, colours from
 * the --dhud-* tokens.
 */
@Component({
    selector: 'app-dungeon-floor-pill',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <p class="pill" data-hud-obstacle>
            <!-- &ngsp; keeps a real space between the spans (the template
                 drops plain whitespace), so a reader hears "Floor 2/4 Turn
                 44", never "2/4Turn"; the flex row draws no extra gap -->
            <span class="floor">{{ floorText() }}</span>&ngsp;<span class="dot" aria-hidden="true">·</span>&ngsp;<span class="turn">{{ t('dungeon.hud.pill.turn', { turn: store.turnNumber() }) }}</span>
            @if (meal(); as meal) {
                &ngsp;<span class="dot" aria-hidden="true">·</span>&ngsp;<span class="meal">{{ t(meal.key, { floors: meal.floors }) }}</span>
            }
        </p>
    `,
    styles: [
        `
            @use './dungeon-hud-chrome' as chrome;

            :host {
                display: block;
                pointer-events: none;
            }

            .pill {
                @include chrome.panel-frame;
                display: flex;
                align-items: baseline;
                gap: 8px;
                margin: 0;
                padding: 5px 16px;
                border-radius: 999px;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: chrome.$line-height;
                white-space: nowrap;
            }

            /* As the vitals beside it: a long line ("Hearty meal: 2 floors")
               takes a second row before it takes the map's room. */
            :host-context(.top-narrow) .pill {
                flex-wrap: wrap;
                justify-content: center;
                row-gap: 0;
                border-radius: chrome.$radius;
            }

            .dot {
                color: var(--dhud-text-dim);
            }

            /* The numbers are what the eye comes for; the turn count is a
               step dimmer than the floor */
            .floor {
                color: var(--dhud-text);
            }

            .turn {
                color: var(--dhud-text-dim);
                font-variant-numeric: tabular-nums;
            }

            .meal {
                color: var(--pmd-gold);
            }

            :host-context(.phone) .pill {
                padding: 3px 10px;
                font-size: calc(12px * var(--ui-font-scale, 1));
            }

            /* A bar layout on trial, HP and Belly under it (hud-fit.ts) */
            :host-context(.hud-frame.on-trial.phone[data-vitals='under-stack']) .pill {
                padding-block: 0;
            }
        `,
    ],
})
export class DungeonFloorPillComponent {
    protected readonly store = inject(DungeonTurnStore);
    private readonly run = inject(DungeonRunService);
    private readonly trans = inject(TranslationService);

    protected t(key: string, params?: object): string {
        return String(this.trans.instant(key, params));
    }

    private readonly progress = inject(ProgressService);

    /**
     * The total, once it may be known (`floor-reveal.ts`, owner 2026-11-03):
     * only a dungeon this save has cleared says how deep it goes. The
     * tutorial's two guided floors are the whole lesson, so they always show.
     */
    private readonly total = computed(() => floorPillShownTotal(this.run, this.progress));

    /** The café meal chip on the floor shown now (`floorPillMeal`). */
    protected readonly meal = computed(() => floorPillMeal(this.run, this.store.floorNumber()));

        /** Read at render (a method) so a language switch re-reads it. */
    protected floorText(): string {
        const floor = this.store.floorNumber();
        const total = this.total();
        return total === null
            ? this.t('dungeon.hud.pill.floor', { floor })
            : this.t('dungeon.hud.pill.floor_of', { floor, total: Math.max(total, floor) });
    }
}
