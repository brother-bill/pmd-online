import type { GuildNightActivity } from '@singularity/pmd-contracts';

/** What a guild does on its night, in words. Literal keys, so `i18n-keys.spec.ts` holds each to a row. */
export const NIGHT_ACTIVITY_KEYS: Readonly<Record<GuildNightActivity, string>> = {
    raid: 'story.guild_roll.night.activity.raid',
    cafe: 'story.guild_roll.night.activity.cafe',
    fishing: 'story.guild_roll.night.activity.fishing',
    colosseum: 'story.guild_roll.night.activity.colosseum',
    'home-visit': 'story.guild_roll.night.activity.home-visit',
};

/** What taking part in each activity is, for guild night's reward (doc 107 §2). */
export const NIGHT_REWARD_KEYS: Readonly<Record<GuildNightActivity, string>> = {
    raid: 'story.guild_roll.night.reward.raid',
    cafe: 'story.guild_roll.night.reward.cafe',
    fishing: 'story.guild_roll.night.reward.fishing',
    colosseum: 'story.guild_roll.night.reward.colosseum',
    'home-visit': 'story.guild_roll.night.reward.home-visit',
};
