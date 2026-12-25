import { GUILD_LIMITS, GuildMemberSchema } from '@singularity/pmd-contracts';
import { z } from 'zod';
import { LampGuildResponseSchema, PennantGuildCardSchema } from '../guild-corner/guild-lamps.contract';

/**
 * When each member of the caller's own Guild was last online, on the wire:
 * `lastOnlineAt` on the members of `GET /pmd/guilds/mine`, and nowhere else.
 *
 * Declared here because the `@singularity/pmd-contracts` this app pins is
 * older than the library commit that added it (pmd-shared `61ff27b`), with
 * the same names and the same shapes. When the pin moves, import them from
 * there and delete this file.
 */
export const GUILD_LAST_ONLINE = {
    /** Minutes the server rounds the time down to. */
    stepMinutes: 60,
    /** Days the server keeps the time for; a member not seen for longer has none. */
    keptDays: 90,
} as const;

/**
 * `lastOnlineAt` is absent for a member not seen within `keptDays`. An older
 * api-time omits it for every member, which says nothing about any of them.
 */
export const MyGuildMemberSchema = GuildMemberSchema.extend({
    lastOnlineAt: z.iso.datetime().optional(),
});
export type MyGuildMember = z.infer<typeof MyGuildMemberSchema>;

/** `GET /pmd/guilds/mine`: its lamps and pennants, and its members as fellow members see them. */
export const LastOnlineGuildResponseSchema = LampGuildResponseSchema.extend({
    membership: LampGuildResponseSchema.shape.membership.unwrap().extend({
        guild: PennantGuildCardSchema.extend({
            members: z.array(MyGuildMemberSchema).min(1).max(GUILD_LIMITS.maxMembers),
        }),
    }).nullable(),
});
export type LastOnlineGuildResponse = z.infer<typeof LastOnlineGuildResponseSchema>;
