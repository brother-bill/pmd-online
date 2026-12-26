import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { LibGameButtonDirective } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import type { GuildMembership, GuildNight } from '@singularity/pmd-contracts';
import { PmdAuthService } from '../../../../../core/services/auth/pmd-auth.service';
import { GAME_CLOCK } from '../../../../../core/services/clock/game-clock';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { BALANCE } from '../../../../../shared/config/balance.config';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { nightPhase, nightWords } from '../../../lib/guild-night/guild-night';
import { GuildNightService } from '../../../services/guild-roll/guild-night.service';
import { nightRefusalText, nightWaitText } from '../../../services/guild-roll/guild-night-refusal';
import { canManage, type GuildOutcome } from '../../../services/guild-roll/guild-roll.model';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';
import { GuildFaceComponent } from './guild-face.component';
import { GuildNightActivityComponent } from './guild-night-activity.component';
import { GuildNightRewardComponent } from './guild-night-reward.component';
import { GuildSectionComponent } from './guild-section.component';

/**
 * Guild night on the player's own Guild's card (doc 102 §4 idea 7): the next
 * one in the player's own time, what they will do, who is coming, and "I'll
 * come". Its leader and officers also pick it and stop it. Under it stands its
 * reward (doc 107), where there is one.
 *
 * It names who is coming and nobody else, and counts nothing. With no night
 * a member sees no section at all, and neither does anybody from a server
 * that sends none (`membership.night` absent).
 *
 * What a press came to is said in the section's own live line: the dialog's
 * is at its top, out of sight from here. A button that cannot be used yet
 * stays in reach (`aria-disabled`) with its reason beside it.
 */
@Component({
    selector: 'app-guild-night',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [LibGameButtonDirective, GuildFaceComponent, GuildNightActivityComponent, GuildNightRewardComponent, GuildSectionComponent],
    template: `
        @if (shown()) {
        <app-guild-section icon="dark_mode" [heading]="t('story.guild_roll.night.heading')">
            @if (night(); as next) {
            <div class="next">
                <p class="when">{{ when() }}</p>
                <app-guild-night-activity class="activity" [activity]="next.activity" />
            </div>
            @if (on()) {
            <p class="line on"><span class="dot" aria-hidden="true"></span>{{ t('story.guild_roll.night.started') }}</p>
            }
            <div class="coming" aria-live="polite">
                @if (coming().length > 0) {
                <span class="faces">
                    @for (player of coming(); track player.userId) {
                    <app-guild-face [player]="player" [emblem]="membership().guild.emblem" />
                    }
                </span>
                <p class="line names">{{ t('story.guild_roll.night.coming', { names: comingNames() }) }}</p>
                }
            </div>
            }
            <p #said class="line said" role="status" tabindex="-1" data-lib-focus-target>{{ line() }}</p>
            <div class="actions">
                @if (night(); as next) {
                <button type="button" libGameBtn class="small answer" [variant]="isComing() ? 'secondary' : 'primary'"
                    [attr.aria-busy]="busy() === 'answer' || null" (click)="answer(next)">
                    {{ t(isComing() ? 'story.guild_roll.night.not-come' : 'story.guild_roll.night.come') }}
                </button>
                }
                @if (manages()) {
                <button #pick type="button" libGameBtn variant="secondary" class="small pick" [attr.aria-disabled]="wait() ? 'true' : null"
                    [attr.aria-describedby]="wait() ? ids.wait : null" (click)="onPick()">
                    {{ t('story.guild_roll.night.pick') }}
                </button>
                @if (night()) {
                <button type="button" libGameBtn variant="secondary" class="small stop" [attr.aria-disabled]="wait() ? 'true' : null"
                    [attr.aria-describedby]="wait() ? ids.wait : null" [attr.aria-busy]="busy() === 'stop' || null" (click)="stop()">
                    {{ t('story.guild_roll.night.stop') }}
                </button>
                }
                }
            </div>
            @if (manages() && wait(); as why) {
            <p class="line wait" [id]="ids.wait">{{ why }}</p>
            }
            @if (night() || manages()) {
            <app-guild-night-reward [night]="night()" [joinedAt]="membership().joinedAt" [now]="now()" />
            }
        </app-guild-section>
        }
    `,
    styles: [
        `
            :host {
                display: block;
            }

            :host:empty {
                display: none;
            }

            .next {
                display: flex;
                flex-wrap: wrap;
                align-items: center;
                gap: 4px 16px;
            }

            .when {
                margin: 0;
                font-size: calc(16px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .activity {
                font-size: calc(14px * var(--ui-font-scale, 1));
                line-height: 1.3;
            }

            .line {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .on {
                display: flex;
                align-items: center;
                gap: 0.5em;
                color: var(--pmd-ok);
            }

            .dot {
                flex: none;
                width: 0.7em;
                height: 0.7em;
                border-radius: 50%;
                background: currentColor;
            }

            .coming {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            .coming:empty,
            .said:empty {
                display: none;
            }

            .faces {
                display: flex;
                flex-wrap: wrap;
                gap: 4px;
            }

            .names {
                overflow-wrap: anywhere;
            }

            .said {
                color: var(--pmd-info);
            }

            .actions {
                display: flex;
                flex-wrap: wrap;
                gap: 6px;
            }

            .lib-game-btn.small {
                font-size: max(var(--ui-text-floor, 0px), calc(12px * var(--ui-font-scale, 1)));
                min-height: max(28px, calc(44 * var(--ui-real-px, 1px)));
                padding: 6px 10px;
            }
        `,
    ],
})
export class GuildNightComponent {
    readonly membership = input.required<GuildMembership>();
    /** The leader or an officer wants to pick the night. */
    readonly picked = output<void>();

    private readonly trans = inject(TranslationService);
    private readonly guilds = inject(GuildRollService);
    private readonly nights = inject(GuildNightService);
    private readonly auth = inject(PmdAuthService);
    private readonly clock = inject(GAME_CLOCK);
    private readonly dialogs = inject(DialogService);
    private readonly document = inject(DOCUMENT);
    private readonly injector = inject(Injector);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly pickButton = viewChild<ElementRef<HTMLElement>>('pick');
    private readonly said = viewChild<ElementRef<HTMLElement>>('said');

    private static nextId = 0;
    protected readonly ids = { wait: `pmd-guild-night-wait-${GuildNightComponent.nextId++}` };

    protected readonly busy = signal<'answer' | 'stop' | null>(null);
    /** What the last press came to, when the section does not show it by itself. */
    protected readonly line = signal('');
    /** The clock as last looked at: a night starts, ends and may be changed again while the card is open. */
    protected readonly now = signal(this.clock.now());

    private readonly board = computed(() => this.membership().night ?? null);
    protected readonly manages = computed(() => canManage(this.membership().role));
    protected readonly night = computed(() => {
        const next = this.board()?.next ?? null;
        return next && nightPhase(next, this.now()) !== 'over' ? next : null;
    });
    /** A member with no night has nothing to see, but for the word that it has just been stopped. */
    protected readonly shown = computed(() => this.board() !== null && (this.night() !== null || this.manages() || this.line() !== ''));
    protected readonly on = computed(() => {
        const night = this.night();
        return night !== null && nightPhase(night, this.now()) === 'on';
    });
    protected readonly wait = computed(() => nightWaitText(this.board(), this.now(), this.locale(), (key, params) => this.t(key, params)));
    protected readonly coming = computed(() => {
        const ids = new Set(this.night()?.coming ?? []);
        return this.membership().guild.members.map(member => member.player).filter(player => ids.has(player.userId));
    });
    protected readonly isComing = computed(() => {
        const userId = this.auth.user()?.id;
        return userId !== undefined && (this.night()?.coming.includes(userId) ?? false);
    });

    constructor() {
        const timer = setInterval(() => this.now.set(this.clock.now()), BALANCE.guildNight.checkMs);
        inject(DestroyRef).onDestroy(() => clearInterval(timer));
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    protected when(): string {
        const night = this.night();
        return night ? this.t('story.guild_roll.night.when', nightWords(night.startsAt, this.now(), this.locale())) : '';
    }

    protected comingNames(): string {
        return new Intl.ListFormat(this.locale(), { type: 'unit', style: 'short' }).format(this.coming().map(player => player.alias));
    }

    protected onPick(): void {
        if (!this.wait()) this.picked.emit();
    }

    protected async answer(night: GuildNight): Promise<void> {
        const coming = !this.isComing();
        await this.act('answer', () => this.nights.answer(night, coming));
    }

    protected async stop(): Promise<void> {
        if (this.wait() || this.busy() !== null) return;
        const sure = await this.dialogs.confirm({
            title: this.t('story.guild_roll.night.stop'),
            body: this.t('story.guild_roll.night.stop-body'),
            confirmLabel: this.t('story.guild_roll.night.stop'),
            cancelLabel: this.t('story.guild_roll.cancel'),
            defaultTo: 'cancel',
        });
        if (!sure) return;
        await this.act('stop', () => this.guilds.stopNight(), 'story.guild_roll.night.stopped');
    }

    /** One write at a time. A refusal is said here, under the night as it stands since. */
    private async act(key: 'answer' | 'stop', run: () => Promise<GuildOutcome>, success?: string): Promise<void> {
        if (this.busy() !== null) return;
        this.busy.set(key);
        this.line.set('');
        try {
            const outcome = await run();
            this.now.set(this.clock.now());
            if (outcome === 'ok') this.line.set(success ? this.t(success) : '');
            else this.line.set(nightRefusalText(outcome, this.board(), this.now(), this.locale(), (k, params) => this.t(k, params)));
        } finally {
            this.busy.set(null);
            this.keepFocus();
        }
    }

    /** The pressed button went with its night: focus stays in the section. */
    private keepFocus(): void {
        afterNextRender(() => {
            const active = this.document.activeElement;
            if (active !== this.document.body || !this.host.nativeElement.isConnected) return;
            (this.pickButton() ?? this.said())?.nativeElement.focus();
        }, { injector: this.injector });
    }

    private locale(): string {
        return documentLocale(this.document);
    }
}
