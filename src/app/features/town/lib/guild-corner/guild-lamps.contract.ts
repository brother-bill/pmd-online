import { GuildCardSchema, GuildMembershipSchema, MyGuildResponseSchema } from '@singularity/pmd-contracts';
import { z } from 'zod';

/**
 * The week's lamps and a Guild's pennants on the wire (doc 102 §4 idea 2):
 * `lamps` on the caller's own membership (`GET /pmd/guilds/mine`) and
 * `pennants` on a Guild's card.
 *
 * Declared here because the `@singularity/pmd-contracts` this app pins is
 * older than the library commit that added them (pmd-shared `37c743e`), with
 * the same names and the same shapes. When the pin moves, import them from
 * there and delete this file. An api-time that does not send them yet leaves
 * both out, and the game then shows neither.
 */

/** How many lamps a row can have. */
export const GUILD_LAMPS = { minSize: 2, maxSize: 5 } as const;

/** What lights a member's one lamp of the week: a daily board job, an SOS answered, the week's raid. */
export const GUILD_LAMP_DEEDS = ['board', 'rescue', 'raid'] as const;
export type GuildLampDeed = (typeof GUILD_LAMP_DEEDS)[number];

/** One lit lamp. `userId` is a member on the Guild's card, absent once they are not in the Guild. */
export const GuildLampSchema = z.object({
    deed: z.enum(GUILD_LAMP_DEEDS),
    userId: z.number().int().min(1).optional(),
});
export type GuildLamp = z.infer<typeof GuildLampSchema>;

/**
 * This week's row. `size` is fixed for the week, `lit` is in the order they
 * were lit, and `mayLight` is false once the caller lit theirs this week (in
 * this Guild or another) or the row is full.
 */
export const GuildLampRowSchema = z.object({
    weekKey: z.string(),
    size: z.number().int().min(GUILD_LAMPS.minSize).max(GUILD_LAMPS.maxSize),
    lit: z.array(GuildLampSchema).max(GUILD_LAMPS.maxSize),
    mayLight: z.boolean(),
});
export type GuildLampRow = z.infer<typeof GuildLampRowSchema>;

/** The raid boss of a week whose lamps were all lit. One for each boss, for good. */
export const GuildPennantSchema = z.object({
    boss: z.string(),
    dexNo: z.number().int().min(1),
    weekKey: z.string(),
});
export type GuildPennant = z.infer<typeof GuildPennantSchema>;

const pennants = z.array(GuildPennantSchema).optional();

/** `GET /pmd/guilds/{id}`, with the Guild's pennants, oldest first. */
export const PennantGuildCardSchema = GuildCardSchema.extend({ pennants });
export type PennantGuildCard = z.infer<typeof PennantGuildCardSchema>;

/** `GET /pmd/guilds/mine`. `lamps` is null when the Guild has no row this week. */
export const LampGuildResponseSchema = MyGuildResponseSchema.extend({
    membership: GuildMembershipSchema.extend({
        guild: PennantGuildCardSchema,
        lamps: GuildLampRowSchema.nullable().optional(),
    }).nullable(),
});
export type LampGuildResponse = z.infer<typeof LampGuildResponseSchema>;
