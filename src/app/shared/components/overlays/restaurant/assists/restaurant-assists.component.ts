import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { WORK_MODES, readWorkMode, writeWorkMode } from '../../../../../core/scenes/restaurant/input/work/work-mode';
import type { WorkMode } from '../../../../../core/scenes/restaurant/input/work/work-mode';
import { readA11yPrefs, writeA11yPrefs } from './restaurant-a11y-prefs';
import { LibGameButtonDirective } from '@singularity/ngx-ui';

/** Each Work mode's name and its one-line explanation. */
const WORK_LABELS: Readonly<Record<WorkMode, { label: string; help: string }>> = {
    alternate: {
        label: 'story.restaurant.a11y.assists.workAlternate',
        help: 'story.restaurant.a11y.assists.workAlternateHelp',
    },
    hold: { label: 'story.restaurant.a11y.assists.workHold', help: 'story.restaurant.a11y.assists.workHoldHelp' },
    toggle: { label: 'story.restaurant.a11y.assists.workToggle', help: 'story.restaurant.a11y.assists.workToggleHelp' },
};

/**
 * The café's PER-PLAYER assists (doc 45 §6.4, §6.2), under the lobby's
 * shared ones.
 *
 * The lobby's patience / speed / burn rows change the shared simulation, so
 * they ride the table and only the host sets them. These two change nothing
 * anybody else sees, so every chef sets their own, at any time, and they are
 * stored on the device:
 *
 * - **Work** — alternate (the default: Work grips the knife and ↑↓ are
 *   strokes), hold, or toggle (one press starts, the next stops). R13's input
 *   reads it at the start of every service (`work-mode.ts`).
 * - **Announce patience** — whether the screen reader hears "Table 3 is
 *   getting impatient". The announcer reads it as each service starts.
 *
 * Screen space (a CDK pane, inside the lobby dialog): real px, an explicit
 * unitless line-height, font sizes times the font scale like the lobby's own
 * steppers beside it.
 */
@Component({
    imports: [LibGameButtonDirective],
    selector: 'app-restaurant-assists',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="local" role="group" [attr.aria-label]="t('story.restaurant.a11y.assists.label')">
            <div class="stepper">
                <span class="stepper-label">{{ t('story.restaurant.a11y.assists.work') }}</span>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="small"
                    [attr.aria-label]="t('story.restaurant.a11y.assists.work') + ': ' + t(workKey(work()))"
                    [attr.aria-describedby]="'restaurant-work-help'"
                    (click)="stepWork()">
                    {{ t(workKey(work())) }}
                </button>
            </div>
            <p class="note" id="restaurant-work-help">{{ t(workHelpKey(work())) }}</p>
            <div class="stepper">
                <span class="stepper-label">{{ t('story.restaurant.a11y.assists.patienceLines') }}</span>
                <button
                    type="button"
                    libGameBtn variant="secondary" class="small"
                    [attr.aria-pressed]="patienceLines()"
                    [attr.aria-label]="t('story.restaurant.a11y.assists.patienceLines')"
                    (click)="togglePatienceLines()">
                    {{ t(patienceLines() ? 'story.restaurant.a11y.assists.on' : 'story.restaurant.a11y.assists.off') }}
                </button>
            </div>
            <p class="note">{{ t('story.restaurant.a11y.assists.note') }}</p>
        </div>
    `,
    styles: [
        `
            :host {
                display: block;
            }
            .stepper {
                display: flex;
                align-items: center;
                gap: 8px;
                margin: 4px 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }
            .stepper-label {
                flex: 1;
            }
            .note {
                margin: 2px 0 6px;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
        `,
    ],
})
export class RestaurantAssistsComponent {
    private readonly trans = inject(TranslationService);

    protected readonly work = signal<WorkMode>(readWorkMode());
    protected readonly patienceLines = signal(readA11yPrefs().patienceLines);

    protected workKey(mode: WorkMode): string {
        return WORK_LABELS[mode].label;
    }

    protected workHelpKey(mode: WorkMode): string {
        return WORK_LABELS[mode].help;
    }

    protected stepWork(): void {
        const next = WORK_MODES[(WORK_MODES.indexOf(this.work()) + 1) % WORK_MODES.length];
        writeWorkMode(next);
        this.work.set(next);
    }

    protected togglePatienceLines(): void {
        const next = !this.patienceLines();
        writeA11yPrefs({ patienceLines: next });
        this.patienceLines.set(next);
    }

    protected t(key: string): string {
        const value = this.trans.instant(key);
        return typeof value === 'string' ? value : key;
    }
}
