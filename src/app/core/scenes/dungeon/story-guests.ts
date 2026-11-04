import { CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG } from './keeper-scenes.act2';

/**
 * Story guests (doc 68 §1.1): a townsfolk who walks a dungeon WITH the
 * team for one story expedition, as an ally. The first is Chime, the
 * party post's Chimecho, who asks to come along to Northern Range "just to
 * see what's down there, for once" (and, on a replay, is the clue: it is
 * the buyer's agent, and it knows where everybody is).
 *
 * A guest is the escort path (doc 05 §1) without the mission: it joins on
 * the first floor, fights with the team's ally brain, carries between
 * floors through the solo ally carry, and a guest that faints sits out the
 * rest of the run (PMD rule). Solo only: a party run fields no local
 * allies at all (doc 10 §1), and a guest would be one more local entity
 * every other client cannot see.
 *
 * It comes only while the beat it belongs to is due, so a revisit of
 * Northern Range after Latios, or a save outside Act 2, never sees it.
 * Sky Tower (doc 68 §2.5) is Chime's second guest expedition, and Wish Cave
 * on day 7 of the Week is Jirachi's walk home: a sleepy guest that wakes
 * once a floor to heal the team (doc 68 §2.6 A2-4c).
 */
export interface StoryGuestDef {
    /** Entity id; the carry map keys on it. */
    id: string;
    species: string;
    dexNo: number;
    name: string;
    /** The registry dungeon it walks. */
    dungeonId: string;
    /** It comes only while this beat is due. */
    beat: string;
    /** Set once it has joined, so later scenes can say so. */
    flag: string;
    /** Its lines on joining, said on floor 1. */
    joinLines: readonly { who: 'guest' | 'partner' | 'hero'; key: string; emotion?: string }[];
    /** Levels under the floor curve (escorts take 2; a guest fights, so less). */
    levelsUnder: number;
    /**
     * What it does besides fighting. `heal-per-floor`: on every floor after
     * the first, while it is still with the team, it wakes and heals the
     * party to full (each healed member logs `dungeon.log.combat.recovered`),
     * and the first time it does, says
     * `firstLine`.
     */
    support?: { kind: 'heal-per-floor'; firstLine: { key: string; emotion?: string } };
}

export const CHIME_GUEST: StoryGuestDef = {
    id: 'story-guest-chime',
    species: 'Chimecho',
    dexNo: 358,
    name: 'Chime',
    dungeonId: 'northern-range',
    beat: 'act2.latios',
    flag: CHIME_NORTHERN_RANGE_FLAG,
    joinLines: [
        { who: 'guest', key: 'story.act2.chime.northern.join.1', emotion: 'Happy' },
        { who: 'partner', key: 'story.act2.chime.northern.join.2', emotion: 'Surprised' },
        { who: 'guest', key: 'story.act2.chime.northern.join.3' },
        { who: 'guest', key: 'story.act2.chime.northern.join.4', emotion: 'Happy' },
        { who: 'partner', key: 'story.act2.chime.northern.join.5', emotion: 'Happy' },
    ],
    levelsUnder: 1,
};

/** Chime's second guest run (doc 68 §2.5): Sky Tower, while Rayquaza is due. */
export const CHIME_SKY_TOWER_GUEST: StoryGuestDef = {
    id: 'story-guest-chime',
    species: 'Chimecho',
    dexNo: 358,
    name: 'Chime',
    dungeonId: 'sky-tower',
    beat: 'act2.rayquaza',
    flag: CHIME_SKY_TOWER_FLAG,
    joinLines: [
        { who: 'guest', key: 'story.act2.chime.sky.join.1', emotion: 'Happy' },
        { who: 'partner', key: 'story.act2.chime.sky.join.2', emotion: 'Happy' },
        { who: 'guest', key: 'story.act2.chime.sky.join.3' },
        { who: 'hero', key: 'story.act2.chime.sky.join.4' },
    ],
    levelsUnder: 1,
};

/** Jirachi's walk home (doc 68 A2-4c): day 7 of the Week, Wish Cave. */
export const JIRACHI_WISH_CAVE_FLAG = 'act2.jirachi-guest.wish-cave';

export const JIRACHI_GUEST: StoryGuestDef = {
    id: 'story-guest-jirachi',
    species: 'Jirachi',
    dexNo: 385,
    name: 'Jirachi',
    dungeonId: 'wish-cave',
    beat: 'act2.jirachi-day-7',
    flag: JIRACHI_WISH_CAVE_FLAG,
    joinLines: [
        { who: 'guest', key: 'story.act2.jirachi.day7.join.1' },
        { who: 'partner', key: 'story.act2.jirachi.day7.join.2', emotion: 'Sad' },
        { who: 'guest', key: 'story.act2.jirachi.day7.join.3', emotion: 'Happy' },
        { who: 'guest', key: 'story.act2.jirachi.day7.join.4' },
    ],
    levelsUnder: 2,
    support: {
        kind: 'heal-per-floor',
        firstLine: { key: 'story.act2.jirachi.day7.heal', emotion: 'Happy' },
    },
};

export const STORY_GUESTS: readonly StoryGuestDef[] = [CHIME_GUEST, CHIME_SKY_TOWER_GUEST, JIRACHI_GUEST];

/**
 * Which guest, if any, walks with the team on this floor build.
 *
 * - `join`: floor 1, no carry yet: spawn it fresh and play its join lines.
 * - `carry`: a later floor, and the guest came through the stairs alive.
 * - null: no guest here (another dungeon, a party, its beat not due, or it
 *   fainted on the way).
 */
export function storyGuestFor(input: {
    dungeonId: string | null | undefined;
    floor: number;
    solo: boolean;
    /** Is this guest's beat due right now (`StoryDirectorService.dueBeat`)? */
    beatDue: (beatId: string) => boolean;
    /** Did the guest come through the last stairs alive? */
    carried: (guestId: string) => boolean;
}): { guest: StoryGuestDef; mode: 'join' | 'carry' } | null {
    if (!input.solo || !input.dungeonId) return null;
    const guest = STORY_GUESTS.find(candidate => candidate.dungeonId === input.dungeonId);
    if (!guest || !input.beatDue(guest.beat)) return null;
    if (input.carried(guest.id)) return { guest, mode: 'carry' };
    return input.floor === 1 ? { guest, mode: 'join' } : null;
}
