import { InjectionToken } from '@angular/core';

/**
 * Is this player's account restricted (doc 100 §4.4), so that nothing of
 * theirs may reach another player?
 *
 * A person restricts an account, and api-time closes what goes through it:
 * the rankings, the market, prizes, guild changes, sends. What goes from one
 * player's game to another's has no server in between, so this game closes
 * it: trades, throws and drops for others, an item offered with an SOS, a
 * rescue thank-you, and a Spar seat. Each door asks here BEFORE anything
 * moves, and says why. Town, parties, dungeons, chat, friends and rescuing
 * stay open, and playing alone never asks.
 *
 * The answer is the player-notices feature's (`providePlayerNotices()`),
 * read from the player's standing. Without a provider, for a guest, and
 * before the first standing is read, nothing is restricted.
 */
export interface AccountRestriction {
    /** True while the account is restricted. A signal read: a template or a computed follows it. */
    restricted(): boolean;
    /** Show the player the notice: the reason, what is closed, and where to write. Nothing while open. */
    explain(): void;
}

export const ACCOUNT_RESTRICTION = new InjectionToken<AccountRestriction>('ACCOUNT_RESTRICTION', {
    providedIn: 'root',
    factory: () => ({ restricted: () => false, explain: () => undefined }),
});
