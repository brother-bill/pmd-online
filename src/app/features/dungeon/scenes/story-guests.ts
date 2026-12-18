import { DUNGEON_ACTOR_ANIMATIONS, animationsForMoves } from '../../../shared/config/sprite-animation-sets';
import type { KeeperActorId, KeeperStagingDirection } from './floor-staging';
import { CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG } from './keeper-scenes.act2';
import { TYRANITAR_CHASM_FLAG, TYRANITAR_PATH_FLAGS, type TyranitarPath } from './keeper-scenes.act4';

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
 * rest of the run (PMD rule). The carry reaches the boss floor too: the
 * guest walks into the Keeper's room with the team, stands in the talk
 * staging, and fights beside it (owner playtest 2026-11-29: Chime spoke at
 * Latios and Rayquaza with no body on the summit), and the Keeper scene's
 * `guest` cast member is that live ally. Solo only: a party run fields no local
 * allies at all (doc 10 §1), and a guest would be one more local entity
 * every other client cannot see.
 *
 * It comes only while the beat it belongs to is due, so a revisit of
 * Northern Range after Latios, or a save outside Act 2, never sees it.
 * Sky Tower (doc 68 §2.5) is Chime's second guest expedition, and Wish Cave
 * on day 7 of the Week is Jirachi's walk home: a sleepy guest that wakes
 * once a floor to heal the team (doc 68 §2.6 A2-4c). Tyranitar is Act 4's
 * (doc 71 §3, §8): A4-0a's "Yes. Come." He walks each of the three Paths
 * while its Loyal Three is due, and the Silent Chasm's descent while
 * Pecharunt is, and stays above its last floor.
 *
 * Its lines are staged (the cutscene staging audit's rows 13, 14 and 17):
 * between them run the runner's staging directions, with `guest` as an
 * actor id beside `hero` and `partner`, played by `story-guest-staging.ts`
 * through the floor encounters' one executor (`floor-staging.ts`). The
 * guest is a live ally on a live floor, so nothing walks there: not the
 * guest, not the hero, not the Partner.
 */

/** One line a guest scene says: the guest, the Partner or the hero. */
export interface StoryGuestLine {
    who: 'guest' | 'partner' | 'hero';
    key: string;
    emotion?: string;
}

/**
 * A direction a guest scene plays: the runner's staging ones (never a
 * `{ walk }`, see above), and `{ sparkle }`, a ring of gold sparkles off a
 * body (`CutsceneDirector.sparkle`).
 */
export type StoryGuestDirection = Exclude<KeeperStagingDirection, { walk: KeeperActorId }> | { sparkle: KeeperActorId };

/** A guest scene, in the order it plays: lines and directions. */
export type StoryGuestBeat = StoryGuestLine | StoryGuestDirection;

export function isStoryGuestLine(entry: StoryGuestBeat): entry is StoryGuestLine {
    return 'key' in entry;
}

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
    /**
     * Its scene on joining, played on floor 1: its lines, with staging
     * directions between them. Consecutive lines share one box.
     */
    joinLines: readonly StoryGuestBeat[];
    /** Levels under the floor curve (escorts take 2; a guest fights, so less). */
    levelsUnder: number;
    /**
     * What it does besides fighting. `heal-per-floor`: on every floor after
     * the first, while it is still with the team, it wakes and heals the
     * party to full (each healed member logs `dungeon.log.combat.recovered`),
     * and the first time it does, plays `firstHeal` (its line, and the
     * directions around it).
     */
    support?: { kind: 'heal-per-floor'; firstHeal: readonly StoryGuestBeat[] };
    /**
     * What it does at the bottom, in the Keeper's room:
     * - `walks-in`: it comes down the last stairs with the team (the carry),
     *   stands in the talk staging and fights beside it, and the Keeper
     *   scene's `guest` cast member is that live ally (Chime at Latios and at
     *   Rayquaza, owner playtest 2026-11-29);
     * - `is-the-keeper`: the room is where it was going, and it is waiting
     *   there as the floor's Keeper, so the ally does not come down too (a
     *   second body of the same Pokémon): Jirachi's walk home ends as Wish
     *   Cave's Keeper;
     * - `stays-above`: it walks every floor but the last, and the Keeper's
     *   room is the pair's own: Tyranitar in the Silent Chasm, so Pecharunt's
     *   per-client scene and the farewell (doc 71 §16.1) have nobody in them
     *   who is not on every client's screen.
     */
    keeperRoom: 'walks-in' | 'is-the-keeper' | 'stays-above';
}

export const CHIME_GUEST: StoryGuestDef = {
    id: 'story-guest-chime',
    species: 'Chimecho',
    dexNo: 358,
    name: 'Chime',
    dungeonId: 'northern-range',
    beat: 'act2.latios',
    flag: CHIME_NORTHERN_RANGE_FLAG,
    keeperRoom: 'walks-in',
    joinLines: [
        { pan: 'guest' },
        { emote: 'guest', glyph: '♪' },
        { who: 'guest', key: 'story.act2.chime.northern.join.1', emotion: 'Happy' },
        { face: 'partner', to: 'guest' },
        { emote: 'partner', glyph: '!' },
        { who: 'partner', key: 'story.act2.chime.northern.join.2', emotion: 'Surprised' },
        { who: 'guest', key: 'story.act2.chime.northern.join.3' },
        { face: 'guest', to: 'hero' },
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
    keeperRoom: 'walks-in',
    joinLines: [
        { pan: 'guest' },
        { emote: 'guest', glyph: '♪' },
        { who: 'guest', key: 'story.act2.chime.sky.join.1', emotion: 'Happy' },
        { face: 'partner', to: 'guest' },
        { emote: 'partner', glyph: '!' },
        { who: 'partner', key: 'story.act2.chime.sky.join.2', emotion: 'Happy' },
        { face: 'guest', to: 'hero' },
        { who: 'guest', key: 'story.act2.chime.sky.join.3' },
        { face: 'hero', to: 'guest' },
        { who: 'hero', key: 'story.act2.chime.sky.join.4' },
    ],
    levelsUnder: 1,
};

/** Jirachi's walk home (doc 68 A2-4c): day 7 of the Week, Wish Cave. */
export const JIRACHI_WISH_CAVE_FLAG = 'act2.jirachi-guest.wish-cave';

/** Jirachi dozing: its Sleep, or at rest where the sheet has none. */
const JIRACHI_SLEEP: StoryGuestDirection = { anim: 'guest', name: 'Sleep', fallback: 'Idle' };

export const JIRACHI_GUEST: StoryGuestDef = {
    id: 'story-guest-jirachi',
    species: 'Jirachi',
    dexNo: 385,
    name: 'Jirachi',
    dungeonId: 'wish-cave',
    beat: 'act2.jirachi-day-7',
    flag: JIRACHI_WISH_CAVE_FLAG,
    // It walks home to Wish Cave, and it is the one waiting at the bottom.
    keeperRoom: 'is-the-keeper',
    // Asleep as it joins ("Fwaah…"), and asleep again on its "Zzz…".
    joinLines: [
        { pan: 'guest' },
        JIRACHI_SLEEP,
        { who: 'guest', key: 'story.act2.jirachi.day7.join.1' },
        { face: 'partner', to: 'guest' },
        { who: 'partner', key: 'story.act2.jirachi.day7.join.2', emotion: 'Sad' },
        { who: 'guest', key: 'story.act2.jirachi.day7.join.3', emotion: 'Happy' },
        { who: 'guest', key: 'story.act2.jirachi.day7.join.4' },
        JIRACHI_SLEEP,
    ],
    levelsUnder: 2,
    support: {
        kind: 'heal-per-floor',
        firstHeal: [
            { anim: 'guest', name: 'Wake' },
            { sparkle: 'guest' },
            { who: 'guest', key: 'story.act2.jirachi.day7.heal', emotion: 'Happy' },
        ],
    },
};

/**
 * Tyranitar (doc 71 §3, §15 item 5): the two-word voice of A4-0a ("Map?",
 * "Good. Read.", "Bird stays."). One id for all four runs, as Chime's two
 * share one. He fights, and a 600-stat Pokémon a level under the floor
 * would walk the Paths for the team, so he comes two under, as an escort.
 */
const TYRANITAR = { id: 'story-guest-tyranitar', species: 'Tyranitar', dexNo: 248, name: 'Tyranitar', levelsUnder: 2 } as const;

/**
 * A Path's join, the same words on all three (any order, doc 71 §5): he
 * says so in two, the Partner asks after Starly, and he turns to the hero
 * for what they came for.
 */
const TYRANITAR_PATH_JOIN: readonly StoryGuestBeat[] = [
    { pan: 'guest' },
    { emote: 'guest', glyph: '…' },
    { who: 'guest', key: 'story.act4.tyranitar.paths.join.1' },
    { face: 'partner', to: 'guest' },
    { emote: 'partner', glyph: '♪' },
    { who: 'partner', key: 'story.act4.tyranitar.paths.join.2', emotion: 'Happy' },
    { who: 'guest', key: 'story.act4.tyranitar.paths.join.3' },
    { face: 'guest', to: 'hero' },
    { who: 'guest', key: 'story.act4.tyranitar.paths.join.4', emotion: 'Determined' },
    { who: 'partner', key: 'story.act4.tyranitar.paths.join.5', emotion: 'Determined' },
];

/** Tyranitar on one Path, while its Loyal Three is due; he walks into the Keeper's room. */
function tyranitarPathGuest(path: TyranitarPath, beat: string): StoryGuestDef {
    return { ...TYRANITAR, dungeonId: path, beat, flag: TYRANITAR_PATH_FLAGS[path], keeperRoom: 'walks-in', joinLines: TYRANITAR_PATH_JOIN };
}

export const TYRANITAR_ROCK_PATH_GUEST = tyranitarPathGuest('rock-path', 'act4.okidogi');
export const TYRANITAR_SIDE_PATH_GUEST = tyranitarPathGuest('side-path', 'act4.munkidori');
export const TYRANITAR_FOREST_PATH_GUEST = tyranitarPathGuest('forest-path', 'act4.fezandipiti');

/**
 * Tyranitar down the Silent Chasm (doc 71 §8), while Pecharunt is due: the
 * spoon still in his claw, a '…' over it, and the Partner's fear answered
 * in two words. He stays above B40F (`stays-above`).
 */
export const TYRANITAR_CHASM_GUEST: StoryGuestDef = {
    ...TYRANITAR,
    dungeonId: 'silent-chasm',
    beat: 'act4.pecharunt',
    flag: TYRANITAR_CHASM_FLAG,
    keeperRoom: 'stays-above',
    joinLines: [
        { pan: 'guest' },
        { who: 'guest', key: 'story.act4.tyranitar.chasm.join.1' },
        { face: 'partner', to: 'guest' },
        { who: 'partner', key: 'story.act4.tyranitar.chasm.join.2', emotion: 'Worried' },
        { emote: 'guest', glyph: '…' },
        { who: 'guest', key: 'story.act4.tyranitar.chasm.join.3' },
        { face: 'guest', to: 'hero' },
        { who: 'guest', key: 'story.act4.tyranitar.chasm.join.4', emotion: 'Determined' },
        { face: 'hero', to: 'guest' },
        { who: 'hero', key: 'story.act4.tyranitar.chasm.join.5', emotion: 'Determined' },
    ],
};

export const STORY_GUESTS: readonly StoryGuestDef[] = [
    CHIME_GUEST,
    CHIME_SKY_TOWER_GUEST,
    JIRACHI_GUEST,
    TYRANITAR_ROCK_PATH_GUEST,
    TYRANITAR_SIDE_PATH_GUEST,
    TYRANITAR_FOREST_PATH_GUEST,
    TYRANITAR_CHASM_GUEST,
];

/**
 * The guest that walks this dungeon, or null: one guest a dungeon (Chime's
 * two runs share an id, never a dungeon).
 */
export function storyGuestOfDungeon(dungeonId: string | null | undefined): StoryGuestDef | null {
    if (!dungeonId) return null;
    return STORY_GUESTS.find(candidate => candidate.dungeonId === dungeonId) ?? null;
}

/** Is this entity id a story guest's (never the Partner a scene names, even when it is the first ally left)? */
export function isStoryGuestId(entityId: string): boolean {
    return STORY_GUESTS.some(guest => guest.id === entityId);
}

/**
 * The story guest that set `flag` on joining, standing with the team on
 * this floor: one of `allies` with its id, on its feet, and only when it is
 * this dungeon's guest. What a Keeper or floor-encounter condition
 * `{ guest: flag }` reads (`boss-floor.ts`, `dungeon.scene.ts`).
 */
export function storyGuestOnFloor<T extends { id: string; stats: { hp: number } }>(
    flag: string,
    dungeonId: string | null | undefined,
    allies: readonly T[],
): T | null {
    const guest = STORY_GUESTS.find(candidate => candidate.flag === flag && candidate.dungeonId === dungeonId);
    if (!guest) return null;
    return allies.find(entity => entity.id === guest.id && entity.stats.hp > 0) ?? null;
}

/**
 * Which guest, if any, walks with the team on this floor build.
 *
 * - `join`: floor 1, no carry yet: spawn it fresh and play its join lines.
 * - `carry`: a later floor, and the guest came through the stairs alive.
 * - null: no guest here (another dungeon, a party, its beat not due, it
 *   fainted on the way, or this is the Keeper's room and the guest does not
 *   walk in: it is the Keeper itself, `is-the-keeper`, or it stays above,
 *   `stays-above`).
 */
export function storyGuestFor(input: {
    dungeonId: string | null | undefined;
    floor: number;
    /** Is this floor build the Keeper's room (a boss floor)? */
    bossFloor?: boolean;
    solo: boolean;
    /** Is this guest's beat due right now (`StoryDirectorService.dueBeat`)? */
    beatDue: (beatId: string) => boolean;
    /** Did the guest come through the last stairs alive? */
    carried: (guestId: string) => boolean;
}): { guest: StoryGuestDef; mode: 'join' | 'carry' } | null {
    if (!input.solo || !input.dungeonId) return null;
    const guest = storyGuestOfDungeon(input.dungeonId);
    if (!guest || !input.beatDue(guest.beat)) return null;
    if (input.bossFloor && guest.keeperRoom !== 'walks-in') return null;
    if (input.carried(guest.id)) return { guest, mode: 'carry' };
    return input.floor === 1 ? { guest, mode: 'join' } : null;
}

/** Every scene a guest plays: its join and, for a healer, its first heal. */
export function storyGuestBeats(guest: StoryGuestDef): readonly StoryGuestBeat[] {
    return [...guest.joinLines, ...(guest.support?.firstHeal ?? [])];
}

/** Every one-shot a guest's scenes play on it (each `{ anim: 'guest' }` name and fallback), sorted. */
export function storyGuestAnimations(guest: StoryGuestDef): readonly string[] {
    const names = new Set<string>();
    for (const entry of storyGuestBeats(guest)) {
        if (isStoryGuestLine(entry) || !('anim' in entry) || entry.anim !== 'guest') continue;
        names.add(entry.name);
        if (entry.fallback) names.add(entry.fallback);
    }
    return [...names].sort();
}

/**
 * What the guest loads with: a combatant's set for its moves, and every
 * one-shot its scenes play, so a staged Sleep or Wake never loads a sheet
 * whole (and a carried guest, whose first heal plays on a later floor,
 * loads them there too).
 */
export function storyGuestLoadAnimations(guest: StoryGuestDef, moves: readonly string[]): readonly string[] {
    return animationsForMoves(moves, [...DUNGEON_ACTOR_ANIMATIONS, ...storyGuestAnimations(guest)]);
}
