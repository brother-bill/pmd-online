import { ChangeDetectionStrategy, Component, computed, inject, input, linkedSignal, output, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LIB_GAME_CHOICE, LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { GUILD_NIGHT_ACTIVITIES, type GuildNightActivity, type GuildNightBoard } from '@singularity/pmd-contracts';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import {
    DEFAULT_EVENING,
    EVENING_MINUTES,
    EVENING_WEEKDAYS,
    eveningOf,
    nextEvening,
    nightPhase,
    nightWords,
    timeWords,
} from '../../../lib/guild-night/guild-night';
import { nightRefusalText } from '../../../services/guild-roll/guild-night-refusal';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { GuildNightActivityComponent } from './guild-night-activity.component';

/** 7 January 2024 was a Sunday: the weekdays' names come from that week. */
const weekdayDate = (weekday: number) => new Date(2024, 0, 7 + weekday);

/**
 * Picking guild night (doc 102 §4 idea 7): a weekday, a time and one thing to
 * do, all in the player's own time zone, and the evening they come to. It
 * starts on the night the guild has.
 *
 * A native form: the days and the things to do are radio groups and the time a
 * drop-down. Left and right change each, on the keyboard and the pad, as in
 * every dialog. A refusal is said right above the button that was
 * pressed.
 */
@Component({
    selector: 'app-guild-night-form',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LIB_GAME_CHOICE, LibGameButtonDirective, GuildNightActivityComponent],
    template: `
        <form class="form" novalidate (submit)="submit($event)">
            <p class="note">{{ t('story.guild_roll.night.form.hint') }}</p>
            <fieldset class="part">
                <legend class="part-name">{{ t('story.guild_roll.night.form.day') }}</legend>
                <div class="tiles days">
                    @for (day of days(); track day.weekday) {
                    <label libGameChoice class="tile">
                        <input type="radio" libGameRadio [name]="ids.day" [value]="day.weekday" [checked]="weekday() === day.weekday" (change)="weekday.set(day.weekday)" />
                        <span>{{ day.name }}</span>
                    </label>
                    }
                </div>
            </fieldset>
            <div class="part">
                <label class="part-name" [for]="ids.time">{{ t('story.guild_roll.night.form.time') }}</label>
                <select class="time" [id]="ids.time" (change)="onTime($event)">
                    @for (time of times(); track time.minutes) {
                    <option [value]="time.minutes" [selected]="minutes() === time.minutes">{{ time.name }}</option>
                    }
                </select>
            </div>
            <fieldset class="part">
                <legend class="part-name">{{ t('story.guild_roll.night.form.activity') }}</legend>
                <div class="tiles">
                    @for (option of activities; track option) {
                    <label libGameChoice class="tile">
                        <input type="radio" libGameRadio [name]="ids.activity" [value]="option" [checked]="activity() === option" (change)="activity.set(option)" />
                        <app-guild-night-activity [activity]="option" />
                    </label>
                    }
                </div>
            </fieldset>
            <p class="chosen">{{ chosen() }}</p>
            <p class="error" role="alert">
                @if (refusal(); as why) {<span aria-hidden="true">✖</span> {{ why }}}
            </p>
            <div class="actions">
                <button type="submit" libGameBtn class="submit" [attr.aria-busy]="busy() || null">{{ t('story.guild_roll.night.pick') }}</button>
                <button type="button" libGameBtn variant="secondary" (click)="cancelled.emit()">{{ t('story.guild_roll.cancel') }}</button>
            </div>
        </form>
    `,
    styles: [
        `
            .form {
                display: flex;
                flex-direction: column;
                align-items: stretch;
                gap: 8px;
            }

            /* A panel as the card's sections are, its name on the strip across the top. */
            .part {
                min-width: 0;
                margin: 0;
                padding: 0 8px 8px;
                overflow: hidden;
                border: 1px solid var(--pmd-panel-frame);
                border-radius: 8px;
                background: rgba(6, 10, 22, 0.35);
            }

            .part-name {
                float: left;
                box-sizing: border-box;
                width: calc(100% + 16px);
                margin: 0 -8px 6px;
                padding: 6px 10px;
                border-bottom: 1px solid var(--pmd-panel-frame);
                background: var(--guild-strip, var(--pmd-panel-header-bg));
                color: var(--pmd-panel-header-text);
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .tiles {
                display: grid;
                clear: both;
                grid-template-columns: repeat(auto-fill, minmax(min(100%, 150px), 1fr));
                gap: 4px;
            }

            .days {
                grid-template-columns: repeat(auto-fill, minmax(min(100%, 108px), 1fr));
            }

            .tile {
                gap: 6px;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.25;
            }

            .time {
                display: block;
                clear: both;
                min-width: 8em;
                padding: 6px 8px;
                border: 1px solid rgba(255, 255, 255, 0.5);
                background: rgba(0, 0, 0, 0.35);
                color: inherit;
                font: inherit;
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.4;
            }

            .note,
            .chosen,
            .error {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .chosen {
                color: var(--pmd-gold);
                font-size: calc(14px * var(--ui-font-scale, 1));
            }

            .error {
                color: #ff9b8f;
            }

            .error:empty {
                display: none;
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-end;
                gap: 8px;
            }
        `,
    ],
})
export class GuildNightFormComponent {
    /** The guild's night as it stands: what the form starts on, and when it may be changed. */
    readonly board = input.required<GuildNightBoard>();
    readonly done = output<void>();
    readonly cancelled = output<void>();

    private readonly trans = inject(TranslationService);
    private readonly guilds = inject(GuildRollService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly document = inject(DOCUMENT);

    private static nextId = 0;
    private readonly instance = GuildNightFormComponent.nextId++;
    protected readonly ids = {
        day: `pmd-guild-night-day-${this.instance}`,
        time: `pmd-guild-night-time-${this.instance}`,
        activity: `pmd-guild-night-activity-${this.instance}`,
    };
    protected readonly activities = GUILD_NIGHT_ACTIVITIES;
    protected readonly busy = signal(false);
    protected readonly refusal = signal('');

    private readonly current = computed(() => {
        const next = this.board().next;
        return next && nightPhase(next, this.clock.now()) !== 'over' ? next : null;
    });
    private readonly evening = computed(() => {
        const current = this.current();
        return current ? eveningOf(current.startsAt) : DEFAULT_EVENING;
    });
    protected readonly weekday = linkedSignal(() => this.evening().weekday);
    protected readonly minutes = linkedSignal(() => this.evening().minutes);
    protected readonly activity = linkedSignal<GuildNightActivity>(() => this.current()?.activity ?? GUILD_NIGHT_ACTIVITIES[0]);

    protected readonly days = computed(() => {
        const format = new Intl.DateTimeFormat(this.locale(), { weekday: 'long' });
        return EVENING_WEEKDAYS.map(weekday => ({ weekday, name: format.format(weekdayDate(weekday)) }));
    });
    protected readonly times = computed(() =>
        EVENING_MINUTES.map(minutes => ({ minutes, name: timeWords(new Date(2024, 0, 7, Math.floor(minutes / 60), minutes % 60), this.locale()) })));
    protected readonly chosen = computed(() =>
        this.t('story.guild_roll.night.line', nightWords(this.startsAt(this.weekday(), this.minutes()), this.clock.now(), this.locale())));

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected onTime(event: Event): void {
        this.minutes.set(Number((event.target as HTMLSelectElement).value));
    }

    protected async submit(event: Event): Promise<void> {
        event.preventDefault();
        if (this.busy()) return;
        this.busy.set(true);
        this.refusal.set('');
        try {
            const outcome = await this.guilds.setNight({ startsAt: this.startsAt(this.weekday(), this.minutes()), activity: this.activity() });
            if (outcome === 'ok') this.done.emit();
            else {
                const board = this.guilds.mine()?.membership?.night ?? null;
                this.refusal.set(nightRefusalText(outcome, board, this.clock.now(), this.locale(), (key, params) => this.t(key, params)));
            }
        } finally {
            this.busy.set(false);
        }
    }

    /** The guild's own night when the evening is left as it is, so everybody who is coming still is; else the next such evening. */
    private startsAt(weekday: number, minutes: number): string {
        const current = this.current();
        const evening = this.evening();
        if (current && evening.weekday === weekday && evening.minutes === minutes) return current.startsAt;
        return nextEvening({ weekday, minutes }, this.clock.now()).toISOString();
    }

    private locale(): string {
        return documentLocale(this.document);
    }
}
