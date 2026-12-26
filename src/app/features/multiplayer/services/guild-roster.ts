import { InjectionToken, signal, type Signal } from '@angular/core';

/**
 * Who is in the player's Guild, as the Guild channel needs it (doc 102 §4,
 * idea 3): the relay names a guildmate by account id alone, and this says
 * whose id that is.
 *
 * The Guild Roll's service holds the answer (`provideGuildRoster()`, called
 * in `app.config.ts`). Without that provider nothing is ever known, which is
 * what a spec of the chat wants.
 */
export interface GuildRosterMember {
    readonly userId: number;
    /** The name the Guild's card shows them by. */
    readonly name: string;
    /** Their team, or ''. A party's mute goes by this one. */
    readonly teamName: string;
    readonly rankTier: number;
}

export interface GuildRoster {
    /** The player's Guild as last read: null when they are in none, undefined while that is not known. */
    readonly guild: Signal<{ readonly id: number; readonly members: readonly GuildRosterMember[] } | null | undefined>;
    /** Read it again. False when there was no answer. Never rejects. */
    read(): Promise<boolean>;
}

const NOT_KNOWN: GuildRoster = { guild: signal(undefined).asReadonly(), read: () => Promise.resolve(false) };

export const GUILD_ROSTER = new InjectionToken<GuildRoster>('GUILD_ROSTER', {
    providedIn: 'root',
    factory: () => NOT_KNOWN,
});
