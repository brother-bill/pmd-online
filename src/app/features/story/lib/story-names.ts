/**
 * The story's own two names (owner 2027-01-02, doc 13 §13): what every story
 * scene calls the protagonist and the Partner, whoever is leading. They
 * belong to the story, not to a Pokémon: the party decides whose body,
 * portrait and coat a scene shows, these decide the words.
 *
 * Stored as `profile.story.names`, one optional name per role, and only a
 * name the player typed in Settings → Story. An absent one is the default:
 * what the story calls the ORIGINAL cast member, the quiz Pokémon or the
 * first Partner (its nickname, else its species), read live. So a save from
 * before has nothing to migrate, and clearing a name brings the default back.
 *
 * On this player's save only: never in presence, a party or town message, or
 * anything another player reads (`story-names-stay-home.spec.ts`).
 */
import { validNickname } from '../../../shared/lib/team/pokemon-nickname';

/** The two roles, by the param a story line names them with (`{{player}}`, `{{partner}}`). */
export type StoryNameRole = 'player' | 'partner';

/** The record's `names` field as stored. A fixed pair: it never grows, so it needs no keeper. */
export interface StoryNamesRecord {
    player?: string;
    partner?: string;
}

/** One name as the story says it, and where it comes from. */
export interface StoryNameReading {
    /** What the story says now. */
    readonly name: string;
    /** The name the player gave, or null for the default. */
    readonly own: string | null;
    /** What the story says without one. */
    readonly byDefault: string;
}

export type StoryNames = Readonly<Record<StoryNameRole, StoryNameReading>>;

/**
 * The names a story record holds. One that is not a name the nickname rule
 * accepts as it stands (a save edited by hand, a word added to the filter
 * since) is left out, so the default is said.
 */
export function storyNamesOf(story: unknown): StoryNamesRecord {
    const names = (story as { names?: unknown } | null | undefined)?.names;
    if (typeof names !== 'object' || names === null) return {};
    const { player, partner } = names as Record<string, unknown>;
    const own = (value: unknown) => (typeof value === 'string' ? validNickname(value) : null);
    const [playerName, partnerName] = [own(player), own(partner)];
    return { ...(playerName ? { player: playerName } : {}), ...(partnerName ? { partner: partnerName } : {}) };
}
