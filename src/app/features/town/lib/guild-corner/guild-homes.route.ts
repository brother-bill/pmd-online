import { GUILD_LIMITS, HomeDirectoryEntrySchema } from '@singularity/pmd-contracts';
import type { CallableRoute } from '@singularity/ngx-utils';
import { z } from 'zod';

/**
 * `GET /pmd/guilds/mine/homes`: the homes in the caller's Guild whose door is
 * open to the caller (doc 102 §4 idea 6), as `pmdVisitHome` would open them:
 * a `public` home, and a `friends` one when its owner is the caller's friend.
 * The caller's own is in it unless it is private. A closed home is not
 * mentioned.
 *
 * Declared here because `@singularity/pmd-contracts` has no such route yet.
 * It moves there with api-time's half, and this file then goes. Until
 * api-time answers it the call is a 404 and the game shows no homes.
 */

/** One open home: a row of the home directory, and whether everyone may visit or only friends. */
export const GuildHomeSchema = HomeDirectoryEntrySchema.extend({
    visibility: z.enum(['public', 'friends']),
});
export type GuildHome = z.infer<typeof GuildHomeSchema>;

export const GuildHomesResponseSchema = z.object({
    homes: z.array(GuildHomeSchema).max(GUILD_LIMITS.maxMembers),
});
export type GuildHomesResponse = z.infer<typeof GuildHomesResponseSchema>;

export const pmdListGuildHomes = {
    operationId: 'pmdListGuildHomes',
    method: 'get',
    path: '/pmd/guilds/mine/homes',
} as const satisfies CallableRoute;
