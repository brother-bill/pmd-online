import type { LibIconName } from '@singularity/ngx-ui';

/**
 * The mark a Pokémon from another game carries wherever a player sees it
 * (owner, 2026-12-06): one caught in Cobblemon may arrive in PMD
 * registered, and nobody could tell. Its origin is the register's
 * (`RegisterOrigin`: `'minecraft'`, `'brobot'`) or the roster entry's
 * (`RosterOrigin`, which names the same two the same way), so this reads a
 * plain string and marks only those two; every other origin (a starter, a
 * raid prize, a recruit) is PMD's own and gets nothing.
 *
 * The mark is words with an icon beside them, never the icon alone (WCAG 2.2
 * AA, 1.4.1): `RegisterOriginBadgeComponent` draws it, and anything that
 * builds an accessible name by hand reads `labelKey`.
 */
export interface RegisterOriginBadge {
    /** Which game it came from. */
    readonly kind: RegisterOriginBadgeKind;
    /** The words: a `story.register.mark.*` key. */
    readonly labelKey: RegisterOriginBadgeKey;
    /** Decoration beside the words (lib-icon's set): a game pad, a chat bubble. */
    readonly icon: LibIconName;
}

export type RegisterOriginBadgeKind = 'minecraft' | 'brobot';

export type RegisterOriginBadgeKey = 'story.register.mark.minecraft' | 'story.register.mark.brobot';

const BADGES: Readonly<Record<RegisterOriginBadgeKind, RegisterOriginBadge>> = {
    minecraft: { kind: 'minecraft', labelKey: 'story.register.mark.minecraft', icon: 'videogame_asset' },
    brobot: { kind: 'brobot', labelKey: 'story.register.mark.brobot', icon: 'chat_bubble_outline' },
};

/** The mark for `origin`, or null for an origin that is PMD's own (or none). */
export function registerOriginBadge(origin: string | null | undefined): RegisterOriginBadge | null {
    return origin === 'minecraft' || origin === 'brobot' ? BADGES[origin] : null;
}
