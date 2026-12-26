import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import {
    GUILD_NIGHT_ACTIVITIES,
    GUILD_NIGHT_REWARD,
    guildNightRewardWindow,
    type GuildNight,
    type GuildNightActivity,
} from '@singularity/pmd-contracts';
import { documentLocale } from '../../../../../shared/lib/util/intl-locale';
import { NIGHT_REWARD_KEYS } from '../../../lib/guild-night/guild-night-keys';
import { GuildRollService } from '../../../services/guild-roll/guild-roll.service';

/**
 * Guild night's reward on the Guild's card (doc 107 §8), as the player alone
 * reads it: what earns it, or where they stand. It names nobody, and says
 * nothing of a week that was missed.
 *
 * Nothing at all from a server that sends no `nightReward`: an older one, or
 * one with the reward off.
 */
@Component({
    selector: 'app-guild-night-reward',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @switch (state()) {
        @case ('open') {
        <p class="line">{{ t('story.guild_roll.night.reward.offer', { amount }) }}</p>
        <ul class="line ways">
            @for (activity of activities; track activity) {
            <li>{{ way(activity) }}</li>
            }
        </ul>
        <p class="line">{{ t('story.guild_roll.night.reward.meet') }}</p>
        }
        @case ('joined') {
        <p class="line">{{ t('story.guild_roll.outcome.joined-too-late') }}</p>
        }
        @case ('waiting') {
        <p class="line waiting">{{ t('story.guild_roll.night.reward.waiting', { amount }) }}</p>
        }
        @case ('earned') {
        <p class="line earned">{{ t('story.guild_roll.night.reward.earned', { amount }) }}</p>
        }
        }
    `,
    styles: [
        `
            :host {
                display: flex;
                flex-direction: column;
                gap: 4px;
            }

            :host:empty {
                display: none;
            }

            .line {
                margin: 0;
                font-size: calc(13px * var(--ui-font-scale, 1));
                line-height: 1.45;
            }

            .ways {
                padding-inline-start: 1.4em;
            }

            .waiting {
                color: var(--pmd-info);
            }

            .earned {
                color: var(--pmd-ok);
            }
        `,
    ],
})
export class GuildNightRewardComponent {
    /** The night the card shows; null when the Guild has none. */
    readonly night = input.required<GuildNight | null>();
    /** When the player joined this Guild. */
    readonly joinedAt = input.required<string>();
    /** The card's clock: a night ends while it is open. */
    readonly now = input.required<Date>();

    private readonly guilds = inject(GuildRollService);
    private readonly trans = inject(TranslationService);
    private readonly document = inject(DOCUMENT);

    protected readonly activities = GUILD_NIGHT_ACTIVITIES;

    protected readonly state = computed<'open' | 'joined' | 'waiting' | 'earned' | null>(() => {
        const reward = this.guilds.mine()?.nightReward;
        if (!reward) return null;
        if (reward.state === 'earned') return 'earned';
        const night = this.night();
        if (!night) return 'open';
        if (Date.parse(this.joinedAt()) > Date.parse(night.startsAt)) return 'joined';
        // As last read, so the clock has to agree that this is still the night.
        const { opensAt, closesAt } = guildNightRewardWindow(new Date(night.startsAt));
        const now = this.now().getTime();
        return reward.state === 'waiting' && now >= opensAt.getTime() && now < closesAt.getTime() ? 'waiting' : 'open';
    });

    protected get amount(): string {
        return this.number(GUILD_NIGHT_REWARD.poke);
    }

    protected way(activity: GuildNightActivity): string {
        return this.t(NIGHT_REWARD_KEYS[activity], { count: this.number(GUILD_NIGHT_REWARD.needs[activity]) });
    }

    protected t(key: string, params?: Record<string, string>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    private number(value: number): string {
        return new Intl.NumberFormat(documentLocale(this.document)).format(value);
    }
}
