import type { DungeonDef } from '../../../shared/config/dungeon-registry';
import { dungeonLevel, getDungeonById } from '../../../shared/config/dungeon-registry';

/**
 * Story descents (doc 68 §3.9, doc 71 §1): a registry dungeon entered FOR
 * the story runs as a capped descent. Act 4's dungeons are 56 to 99 floors
 * long; the campaign run stops at the Keeper after 15 to 40 of them, at the
 * act's own level band, and the stairs below the Keeper stay roped off for
 * free play.
 *
 * A descent is DATA, keyed by the boss beat the director hands the run
 * (`StoryDirectorService.bossBeatAt`): no beat due, no descent, so a save
 * outside the act, a revisit and free play all walk the full depth.
 * `DungeonRunService.applyStoryDescent` swaps the run's dungeon for the
 * capped copy (`storyDescentDungeon`) and reads the level band from here.
 * A party agrees because every member derives it from the same word, the
 * starter's `storyBeat` (`setPartyStory`).
 *
 * The capped copy keeps the registry id, so clears, missions, parked runs
 * and the Keeper's scene all attach to the real dungeon. Its spawn bands
 * are spread over the short run the way a raid's are (`bandFloorFor`), so
 * a 20-floor Apple Woods still meets the whole wood's cast.
 */
export interface StoryDescentDef {
    /** Registry dungeon id. */
    dungeonId: string;
    /** The boss beat that makes a run of this dungeon a descent. */
    beat: string;
    /**
     * The descent's length IN TOTAL, the Keeper's floor included, as doc 71
     * §1's table counts it ("Story descent: 20"): 19 regular floors, then the
     * Keeper on B20F.
     */
    floors: number;
    /**
     * The band the descent plays at, as a registry index (`dungeonLevel`).
     * Owner R59 (2026-11-28) lowered it from doc 71 §17 Q4's 52 to 60
     * (DL 51 to 59) to 48 to 54 (DL 48 to 53): Act 3's own ramp carried on,
     * so a player leaves Vast Ice Mountain (DL 46) and meets Apple Woods 2
     * levels up, not 5, and needs no grinding between movements.
     */
    levelIndex: number;
    /**
     * Several boss species on the Keeper's arena, in spawn-slot order (the
     * story runs' `crew`): the Chasm's Pecharunt with the re-bound Loyal
     * Three (doc 71 A4-5c, Phase 1). A member with `mercy` reads that
     * `loyal-mercy-*` choice: `kind` brings it in weaker
     * (`BALANCE.loyalMercyHpScale`), the one mechanical ripple (doc 71 §13).
     * Members with a `wave` stand one at a time (`descentCrewOpening`,
     * `boss-waves.ts`).
     */
    crew?: readonly DescentCrewMember[];
    /**
     * Floors of the descent that play dark unless the team has lit them
     * (doc 71 §8): the Chasm's B30F to B39F, lit by Terapagos's Stellar
     * Lamp. The Lamp is not an item (doc 71 §21 item 6): `litBy` is the beat
     * whose having played lights the band, read from each client's own save
     * (`DungeonRunService.applyStoryDescent`). Darkness is local
     * presentation, so two members of one party may see the band
     * differently; nothing replicated reads it.
     */
    dark?: DescentDarkBand;
}

/** A descent's dark band and the beat that lights it. */
export interface DescentDarkBand {
    /** Inclusive, 1-based floors, as `DarknessBand.floors` counts them. */
    floors: readonly [number, number];
    /** The beat id (no `spine.` prefix) that lights the band once played. */
    litBy: string;
}

export interface DescentCrewMember {
    species: string;
    dexNo: number;
    /** The `loyal-mercy-<friend>` choice id whose `kind` answer weakens this member. */
    mercy?: string;
    /**
     * The wave this member fights in (doc 71 A4-5c: "three waves … one at a
     * time"), counted from 1. A member with no wave stands from the start;
     * wave 1 stands beside it, and each later wave stands on the tile the
     * one before it fell on (`boss-waves.ts`). One member per wave.
     */
    wave?: number;
}

/**
 * Phase 1 of the finale: Pecharunt, then the Loyal Three as three waves,
 * one at a time, each answering to the team's `loyal-mercy-*` (doc 71
 * §13.2, `loyalMercyChoiceId`).
 */
export const CHASM_CREW: readonly DescentCrewMember[] = [
    { species: 'Pecharunt', dexNo: 1025 },
    { species: 'Okidogi', dexNo: 1014, mercy: 'loyal-mercy-okidogi', wave: 1 },
    { species: 'Munkidori', dexNo: 1015, mercy: 'loyal-mercy-munkidori', wave: 2 },
    { species: 'Fezandipiti', dexNo: 1016, mercy: 'loyal-mercy-fezandipiti', wave: 3 },
];

/**
 * The crew members whose wave comes after the first, in the order they
 * stand (wave 2, then 3 …); empty for a crew with no waves.
 */
export function descentCrewWaves(crew: readonly DescentCrewMember[]): DescentCrewMember[] {
    return crew.filter(member => member.wave !== undefined).sort((a, b) => (a.wave ?? 0) - (b.wave ?? 0));
}

/**
 * The members standing when the fight opens, in spawn-slot order: every
 * member with no wave, and the first wave. A crew with no waves stands
 * whole, as before.
 */
export function descentCrewOpening(crew: readonly DescentCrewMember[]): DescentCrewMember[] {
    const first = descentCrewWaves(crew)[0];
    return crew.filter(member => member.wave === undefined || member === first);
}

/** Act 4's eight (doc 71 §1: lengths as approved in §17 Q4, the band as lowered in R59). */
export const STORY_DESCENTS: readonly StoryDescentDef[] = [
    { dungeonId: 'apple-woods', beat: 'act4.calyrex', floors: 20, levelIndex: 48 },
    { dungeonId: 'tiny-meadow', beat: 'act4.enamorus', floors: 15, levelIndex: 48 },
    { dungeonId: 'rock-path', beat: 'act4.okidogi', floors: 15, levelIndex: 50 },
    { dungeonId: 'side-path', beat: 'act4.munkidori', floors: 15, levelIndex: 50 },
    { dungeonId: 'forest-path', beat: 'act4.fezandipiti', floors: 15, levelIndex: 50 },
    { dungeonId: 'uproar-forest', beat: 'act4.ogerpon', floors: 20, levelIndex: 51 },
    { dungeonId: 'crystal-cave-depths', beat: 'act4.terapagos', floors: 20, levelIndex: 53 },
    {
        dungeonId: 'silent-chasm',
        beat: 'act4.pecharunt',
        floors: 40,
        levelIndex: 54,
        crew: CHASM_CREW,
        // Doc 71 §8: the Stellar Lamp is Terapagos's beat (A4-3b, optional).
        dark: { floors: [30, 39], litBy: 'act4.terapagos' },
    },
];

/** The descent a run of `dungeonId` is, when the director handed it `beat`. */
export function storyDescentFor(dungeonId: string, beat: string | null | undefined): StoryDescentDef | undefined {
    if (!beat) return undefined;
    return STORY_DESCENTS.find(d => d.dungeonId === dungeonId && d.beat === beat);
}

/**
 * The capped copy of a registry dungeon: `floors` regular floors, then the
 * Keeper. Never longer than the dungeon itself.
 *
 * `lit` says whether the team holds what lights the descent's dark band
 * (`StoryDescentDef.dark`); unlit, the band goes on the copy's `darkness`,
 * which `darknessForFloor` reads on every floor build. Lit, or a descent
 * with no band, the copy keeps the registry row's darkness (none today).
 */
export function storyDescentDungeon(def: DungeonDef, descent: StoryDescentDef, lit = false): DungeonDef {
    const floors = Math.max(1, Math.min(def.floors, descent.floors - 1));
    const dark = descent.dark && !lit ? { darkness: [{ floors: descent.dark.floors, level: 'dark' as const }] } : {};
    const crew = descent.crew;
    if (!crew?.length) return { ...def, floors, ...dark };
    // One spawn slot per body standing at the start: later waves stand on a fallen one's tile.
    const opening = descentCrewOpening(crew);
    return { ...def, floors, ...dark, boss: { ...def.boss, species: opening[0].species, dexNo: opening[0].dexNo, count: opening.length } };
}

/**
 * Each crew member's HP scale (doc 71 A4-5c): a friend the team was kind to
 * breaks sooner. `kind` reads the save's `loyal-mercy-*` answer for it.
 */
export function crewHpScales(
    crew: readonly DescentCrewMember[],
    kind: (choiceId: string) => boolean,
    scale: number,
): number[] {
    return crew.map(member => (member.mercy && kind(member.mercy) ? scale : 1));
}

/** The descent's dungeon level (DL). */
export function storyDescentLevel(descent: StoryDescentDef): number {
    return dungeonLevel(descent.levelIndex);
}

/** What the dungeon log says on arriving at a floor, and whether the floor feeds the team. */
export interface DescentFloorNote {
    key: string;
    params?: Record<string, number>;
    /** The King's Table (doc 71 §1): the belly fills. */
    feast?: true;
}

/** The roped-off stairs below a descent's Keeper (doc 68 §3.9: "It keeps going…"). */
export const DESCENT_ROPED_KEY = 'story.act4.descent.roped';

/**
 * The line a floor says on arrival, if any (doc 68 §3.9):
 * - a story descent's Keeper floor: the stairs keep going, roped off, and
 *   how much of the dungeon the story walked ("Story: 20 of 59 floors");
 * - free play on a dungeon's halfway floor: its name and what it is.
 *
 * `run` is the run's dungeon as `DungeonRunService.dungeon()` holds it (the
 * capped copy on a descent). Pure, for the scene and the spec alike.
 */
export function descentFloorNote(
    run: Pick<DungeonDef, 'id' | 'halfway'>,
    descent: StoryDescentDef | null,
    floor: number,
    bossFloor: boolean,
): DescentFloorNote | null {
    if (descent) {
        if (!bossFloor) return null;
        const full = getDungeonById(descent.dungeonId);
        return { key: DESCENT_ROPED_KEY, params: { story: descent.floors, full: full ? full.floors + 1 : descent.floors } };
    }
    const halfway = run.halfway;
    if (!halfway || bossFloor || floor !== halfway.floor) return null;
    return { key: halfway.key, ...(halfway.feast ? { feast: true as const } : {}) };
}
