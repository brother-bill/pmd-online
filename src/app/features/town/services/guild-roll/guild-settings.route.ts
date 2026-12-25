import { GuildEmblemSchema, GuildTagSchema } from '@singularity/pmd-contracts';
import type { CallableRoute } from '@singularity/ngx-utils';
import { z } from 'zod';

/**
 * `PATCH /pmd/guilds/mine/settings`: the leader changes the tag, the emblem
 * and "Open to new players" of their Guild (doc 102 §3). A setting left out
 * stays as it is; the emblem is sent whole.
 *
 * Declared here because the `@singularity/pmd-contracts` this app pins is
 * older than the route. Once the pin has `pmdUpdateGuildSettings`, use that
 * and delete this file. An api-time without the route answers 404, which the
 * form says as `unavailable`.
 */
export const UpdateGuildSettingsRequestSchema = z.object({
    tag: GuildTagSchema,
    emblem: GuildEmblemSchema,
    openToNewPlayers: z.boolean(),
}).partial();
export type UpdateGuildSettingsRequest = z.infer<typeof UpdateGuildSettingsRequestSchema>;

export const pmdUpdateGuildSettings = {
    operationId: 'pmdUpdateGuildSettings',
    method: 'patch',
    path: '/pmd/guilds/mine/settings',
    body: UpdateGuildSettingsRequestSchema,
} as const satisfies CallableRoute;
