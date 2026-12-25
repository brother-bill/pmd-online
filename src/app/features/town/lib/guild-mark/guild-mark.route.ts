import type { CallableRoute } from '@singularity/ngx-utils';
import { z } from 'zod';
import { LastOnlineGuildResponseSchema } from '../guild-last-online/guild-last-online.contract';

/**
 * Whether other players see the caller's Guild on their player card and by
 * their name in Zosma (doc 102 §4 idea 5): `markShown` on their membership,
 * and the route that changes it.
 *
 * Declared here because `@singularity/pmd-contracts` has neither yet. They
 * move there with api-time's half, and this file then goes. An older api-time
 * omits `markShown`, and then the game offers no switch.
 */
export const MarkedGuildResponseSchema = LastOnlineGuildResponseSchema.extend({
    membership: LastOnlineGuildResponseSchema.shape.membership.unwrap().extend({
        markShown: z.boolean().optional(),
    }).nullable(),
});
export type MarkedGuildResponse = z.infer<typeof MarkedGuildResponseSchema>;

export const SetGuildMarkRequestSchema = z.object({ shown: z.boolean() });
export type SetGuildMarkRequest = z.infer<typeof SetGuildMarkRequestSchema>;

/** `PUT /pmd/guilds/mine/mark`: any member, for their own mark only. */
export const pmdSetGuildMark = {
    operationId: 'pmdSetGuildMark',
    method: 'put',
    path: '/pmd/guilds/mine/mark',
    body: SetGuildMarkRequestSchema,
} as const satisfies CallableRoute;
