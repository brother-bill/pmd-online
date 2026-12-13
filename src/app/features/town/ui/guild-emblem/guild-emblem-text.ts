import type { GuildEmblem } from '@singularity/pmd-contracts';
import {
    EMBLEM_COLOR_KEYS,
    EMBLEM_SHAPE_KEYS,
    EMBLEM_SYMBOL_KEYS,
} from '../../services/guild-roll/guild-roll.model';

/** What reads a key: `TranslationService.instant`'s shape. */
export interface GuildText {
    instant(key: string, params?: Record<string, unknown>): unknown;
}

function say(text: GuildText, key: string, params?: Record<string, unknown>): string {
    const value = text.instant(key, params);
    return typeof value === 'string' ? value : key;
}

/** A guild in words: its name and tag (`story.guild_roll.guild-label`, "Lamp Bearers [LAMP]"). */
export function guildLabel(text: GuildText, guild: { name: string; tag: string }): string {
    return say(text, 'story.guild_roll.guild-label', { name: guild.name, tag: guild.tag });
}

/**
 * An emblem's accessible name: its parts spelled out
 * (`story.guild_roll.emblem.label`, "Emblem: a gold beacon on a navy shield"),
 * so the picture never says something the words do not.
 */
export function emblemLabel(text: GuildText, emblem: GuildEmblem): string {
    return say(text, 'story.guild_roll.emblem.label', {
        shape: say(text, EMBLEM_SHAPE_KEYS[emblem.shape]),
        symbol: say(text, EMBLEM_SYMBOL_KEYS[emblem.symbol]),
        primary: say(text, EMBLEM_COLOR_KEYS[emblem.primary]),
        secondary: say(text, EMBLEM_COLOR_KEYS[emblem.secondary]),
    });
}
