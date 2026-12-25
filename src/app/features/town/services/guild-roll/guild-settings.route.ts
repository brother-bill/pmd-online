import { GuildEmblemSchema, GuildTagSchema } from '@singularity/pmd-contracts';
import type { CallableRoute } from '@singularity/ngx-utils';
import { z } from 'zod';
import { PennantGuildCardSchema } from '../../lib/guild-corner/guild-lamps.contract';

/**
 * `PATCH /pmd/guilds/mine/settings`: the leader changes the tag, the emblem,
 * "Open to new players" (doc 102 §3) and whether anyone joins without asking
 * (doc 87 §6.5) in their Guild. A setting left out stays as it is; the
 * emblem is sent whole.
 *
 * Declared here because the `@singularity/pmd-contracts` this app pins is
 * older than the route. Once the pin has `pmdUpdateGuildSettings`, use that,
 * its `GuildCardSchema` for the one below, and delete this file. An api-time without the route answers 404, which the
 * form says as `unavailable`.
 */
export const UpdateGuildSettingsRequestSchema = z.object({
    tag: GuildTagSchema,
    emblem: GuildEmblemSchema,
    openToNewPlayers: z.boolean(),
    joinWithoutAsking: z.boolean(),
}).partial();
export type UpdateGuildSettingsRequest = z.infer<typeof UpdateGuildSettingsRequestSchema>;

export const pmdUpdateGuildSettings = {
    operationId: 'pmdUpdateGuildSettings',
    method: 'patch',
    path: '/pmd/guilds/mine/settings',
    body: UpdateGuildSettingsRequestSchema,
} as const satisfies CallableRoute;

/**
 * `GET /pmd/guilds/{id}`, with its pennants and whether applying joins at once while there is
 * room. An api-time older than the setting leaves it out, and then nothing
 * about it is shown.
 */
export const GuildRollCardSchema = PennantGuildCardSchema.extend({ joinWithoutAsking: z.boolean().optional() });
export type GuildRollCard = z.infer<typeof GuildRollCardSchema>;
