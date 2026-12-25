import {
    GUILD_EMBLEM_COLORS,
    GUILD_EMBLEM_SHAPES,
    GUILD_EMBLEM_SYMBOLS,
    GuildEmblemSchema,
    GuildIdSchema,
    GuildSummarySchema,
    GuildTagSchema,
    PlayerCardSchema,
    WorldPlayerCardResponseSchema,
} from '@singularity/pmd-contracts';
import { z } from 'zod';

/**
 * A player's Guild mark on the wire (doc 102 §4 idea 5): the Guild they wear
 * on their player card and by their name in Zosma. Both are the server's
 * word, never the peer's own.
 *
 * Declared here because `@singularity/pmd-contracts` has neither yet. They
 * move there with the server's half, and this file then goes. Until a server
 * sends them, nothing below ever holds a mark and the game shows none.
 */

/** The Guild on a player's card: enough to name it, draw it and open its own card. */
export const GuildMarkSchema = GuildSummarySchema.pick({ id: true, name: true, tag: true, emblem: true });
export type GuildMark = z.infer<typeof GuildMarkSchema>;

/**
 * `POST /pmd/players/world-card` with the player's Guild on the card. Absent
 * when they are in none, when they hide their mark, and from an api-time
 * that does not send it. One this build cannot read costs the mark, not the card.
 */
export const MarkedWorldPlayerCardResponseSchema = WorldPlayerCardResponseSchema.safeExtend({
    card: PlayerCardSchema.omit({ userId: true }).extend({ guild: GuildMarkSchema.optional().catch(undefined) }),
});

/** The mark by a name in town. Its Guild's name stays on the card: a label has no room for it. */
export const TownGuildMarkSchema = z.object({
    id: GuildIdSchema,
    tag: GuildTagSchema,
    emblem: GuildEmblemSchema,
});
export type TownGuildMark = z.infer<typeof TownGuildMarkSchema>;

/**
 * The presence key the relay stamps from the world ticket's claim of the same
 * name, as it stamps `name` and `helper`. A client never sends it. `''` is no
 * mark. Presence values are scalars, so the mark is one string:
 * `<id>:<tag>:<shape>:<symbol>:<primary>:<secondary>`.
 */
export const WORLD_GUILD_MARK_KEY = 'gm';

const anyOf = (ids: readonly string[]) => `(${ids.join('|')})`;
const WIRE = new RegExp(
    `^(\\d{1,10}):([A-Za-z0-9]+):${anyOf(GUILD_EMBLEM_SHAPES)}:${anyOf(GUILD_EMBLEM_SYMBOLS)}`
    + `:${anyOf(GUILD_EMBLEM_COLORS)}:${anyOf(GUILD_EMBLEM_COLORS)}$`,
);

export function encodeTownGuildMark({ id, tag, emblem }: TownGuildMark): string {
    return [id, tag, emblem.shape, emblem.symbol, emblem.primary, emblem.secondary].join(':');
}

export function decodeTownGuildMark(raw: string): TownGuildMark | null {
    const parts = WIRE.exec(raw);
    if (!parts) return null;
    const [, id, tag, shape, symbol, primary, secondary] = parts;
    const mark = TownGuildMarkSchema.safeParse({ id: Number(id), tag, emblem: { shape, symbol, primary, secondary } });
    return mark.success ? mark.data : null;
}
