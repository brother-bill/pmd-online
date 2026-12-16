import { Scenes } from '../../../../shared/enums/scenes';
import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { ACT4_BEATS } from '../../../story/lib/campaigns/act4.campaign';
import type { NorthDragon } from '../hub-world/act3-north-cutscenes';
import { REFUSAL_WELL_LINES, type WellReply } from '../hub-world/act3-square-cutscenes';
import type { BlankLanternAnswer } from '../hub-world/act4-square-cutscenes';
import { ACT4_EPILOGUE_BEATS } from '../../../story/lib/campaigns/act4-epilogue.campaign';
import { SALTLIGHT_EPILOGUE_BEAT } from '../../../story/lib/campaigns/act2-epilogue.campaign';
import { isRecord } from '../../../../shared/lib/util/is-record';
import { isDirection8 } from '../../../../shared/lib/grid/heading';
import type { Direction8 } from '../../../../shared/types/grid';
import { REGION_PAINTINGS, type RegionMapScene } from './region-paintings';

/**
 * A story scene a town map hands to the region map it happens on (R85): the
 * beat's home stays the town map (the director raises it there), the home
 * fades out and the region loads with the scene in its transition data, and
 * the region plays it on arrival and records the beat once it has ended.
 *
 * - A3-2b, the Long Walk: the square to the Skyreach waystation. The player
 *   stays there afterwards and walks home down the stair.
 * - A2-1a, Saltlight, and A2-5e, Ampharos goes to Saltlight: the Landing to
 *   Saltlight. A4-1a, Harrowfield: the square to Harrowfield. A3-1a,
 *   Halfturn: the square to Halfturn. A3-7a, the Observatory, and A3-7c,
 *   Charizard goes: the square to the Observatory. A4-2a, Lastlight, and
 *   Kirlia's masks talk: the square to Lastlight. These were told over a
 *   painting at home, and still are whenever the region's own painting is
 *   not there to stand on (`waitsForPainting`): the player never sees the
 *   flat missing-painting stand-in in a story moment. Once told, the player
 *   goes back to where they stood at home (`back`).
 * - A3-3b, the stash, and A3-4a, Nib: the square to Team Rascal's hideout,
 *   a story set rather than a region (`HideoutSetScene`), on the same terms:
 *   over the `hideout` painting at home while the set's painting will not
 *   load, and home again once told.
 * - A3-2a, the Hour Before: the square to the Temporal Tower summit, a story
 *   set (`story-sets.ts`, doc 70 §14.1) rather than a region, told as the
 *   painted ones are. Its scene resolves with the refusal it was answered
 *   with, which the region records before the beat, as A3-4a's nickname.
 * - A4-7c, Evensong: the square to Evensong, the Partner's town (a story
 *   place walked like a region), on the same terms: over the
 *   `partner-town-dusk` painting at home while the town's own painting will
 *   not load, and home again once told. It carries `blank-lantern`.
 *
 * Its own small file so the square and the Landing (in the main bundle) can
 * build the transition data without pulling the region chunk in with it.
 */

/** The Long Walk's own facts, read at the hand-off: whether it is night there (Noctowl's rule from Act 2), and whether the team took Ho-Oh's cracked ember (`faraway-ember` = take). */
export interface LongWalkStory {
    beat: typeof ACT3_BEATS.longWalk;
    night: boolean;
    tookEmber: boolean;
}

/** Charizard goes (A3-7c): which dragon the team asked (`north-dragon`), for the line that reads it. */
export interface CharizardGoesStory {
    beat: typeof ACT3_BEATS.charizardGoes;
    dragon: NorthDragon;
}

/** `rascal-report` (A2-2c): whether the team reported Team Rascal to Magnemite, or let them go. */
export type RascalReport = 'report' | 'let';

/** The stash (A3-3b): `rascal-report`, for Magnemite in the doorway (null: never answered). */
export interface StashStory {
    beat: typeof ACT3_BEATS.stash;
    rascalReport: RascalReport | null;
}

/**
 * The Hour Before (A3-2a): what the hero said at the well (`well-reply`,
 * A2-5d), which labels the refusal's middle option and leaves it out when
 * the save never answered it.
 */
export interface HourBeforeStory {
    beat: typeof ACT3_BEATS.offer;
    wellReply: WellReply | null;
}

/** Evensong (A4-7c): `blank-lantern` (A2-4b), for the Partner's line at the tower (null: never answered). */
export interface EvensongStory {
    beat: typeof ACT4_EPILOGUE_BEATS.evensong;
    lantern: BlankLanternAnswer | null;
}

/** The scenes that carry nothing but their beat. */
export type PlainRegionStoryBeat =
    | 'act2.saltlight'
    | typeof SALTLIGHT_EPILOGUE_BEAT
    | typeof ACT4_BEATS.harrowfield
    | typeof ACT3_BEATS.halfturn
    | typeof ACT3_BEATS.theRoadNorth
    | typeof ACT4_BEATS.lastlight
    | typeof ACT4_BEATS.masks
    | typeof ACT3_BEATS.nib;

/** One region story, by its beat. */
export type RegionStory = LongWalkStory | CharizardGoesStory | StashStory | HourBeforeStory | EvensongStory | { beat: PlainRegionStoryBeat };

export type RegionStoryBeat = RegionStory['beat'];

export interface RegionStoryRow {
    /** The region map (or story set) that tells it. */
    scene: RegionMapScene;
    /** True when the player goes back home once it is told; false when they stay on the region. */
    returns: boolean;
    /**
     * True when the home tells it over a painting instead while the region's
     * own painting does not load: the hand-off waits for it first
     * (`regionPaintingTextureKey`), and does not happen without it.
     */
    waitsForPainting: boolean;
}

/** Every region story: which map tells it, and what happens around it. */
export const REGION_STORIES: Readonly<Record<RegionStoryBeat, RegionStoryRow>> = {
    [ACT3_BEATS.longWalk]: { scene: Scenes.RegionSkyreach, returns: false, waitsForPainting: false },
    'act2.saltlight': { scene: Scenes.RegionSaltlight, returns: true, waitsForPainting: true },
    [SALTLIGHT_EPILOGUE_BEAT]: { scene: Scenes.RegionSaltlight, returns: true, waitsForPainting: true },
    [ACT4_BEATS.harrowfield]: { scene: Scenes.RegionHarrowfield, returns: true, waitsForPainting: true },
    [ACT3_BEATS.halfturn]: { scene: Scenes.RegionHalfturn, returns: true, waitsForPainting: true },
    [ACT3_BEATS.theRoadNorth]: { scene: Scenes.RegionObservatory, returns: true, waitsForPainting: true },
    [ACT3_BEATS.charizardGoes]: { scene: Scenes.RegionObservatory, returns: true, waitsForPainting: true },
    [ACT4_BEATS.lastlight]: { scene: Scenes.RegionLastlight, returns: true, waitsForPainting: true },
    [ACT4_BEATS.masks]: { scene: Scenes.RegionLastlight, returns: true, waitsForPainting: true },
    [ACT3_BEATS.stash]: { scene: Scenes.SetHideout, returns: true, waitsForPainting: true },
    [ACT3_BEATS.nib]: { scene: Scenes.SetHideout, returns: true, waitsForPainting: true },
    [ACT3_BEATS.offer]: { scene: Scenes.SetTemporalSummit, returns: true, waitsForPainting: true },
    [ACT4_EPILOGUE_BEATS.evensong]: { scene: Scenes.RegionEvensong, returns: true, waitsForPainting: true },
};

/** The CDN path of the painting a region story stands on. */
export function regionStoryPainting(beat: RegionStoryBeat): string {
    return REGION_PAINTINGS[REGION_STORIES[beat].scene];
}

/**
 * The texture key that painting loads under: the region map's own
 * (`belowTextureKey` of its descriptor, which `region-story-handoff.spec.ts`
 * holds equal), so a painting the home loaded is the one the region draws.
 */
export function regionPaintingTextureKey(beat: RegionStoryBeat): string {
    return `${REGION_STORIES[beat].scene}-below`;
}

/** Where the player stood at home, to go back to once the scene is told. */
export interface RegionStoryBack {
    scene: Scenes;
    at: { x: number; y: number };
    facing: Direction8;
}

export interface RegionStoryHandOff {
    story: RegionStory;
    /** Null when the player stays on the region afterwards. */
    back: RegionStoryBack | null;
}

/** The transition data for the hand-off: an arrival by the gate's spawn, carrying the scene. */
export function regionStoryHandOffData(handOff: RegionStoryHandOff): { from: 'gate'; regionStory: RegionStoryHandOff } {
    const story = copyStory(handOff.story);
    const back = handOff.back ? copyStoryBack(handOff.back) : null;
    return { from: 'gate', regionStory: { story, back } };
}

/** A story with only its own fields, so the transition data carries nothing else. */
function copyStory(story: RegionStory): RegionStory {
    if (story.beat === ACT3_BEATS.longWalk) return { beat: story.beat, night: story.night, tookEmber: story.tookEmber };
    if (story.beat === ACT3_BEATS.charizardGoes) return { beat: story.beat, dragon: story.dragon };
    if (story.beat === ACT3_BEATS.stash) return { beat: story.beat, rascalReport: story.rascalReport };
    if (story.beat === ACT3_BEATS.offer) return { beat: story.beat, wellReply: story.wellReply };
    if (story.beat === ACT4_EPILOGUE_BEATS.evensong) return { beat: story.beat, lantern: story.lantern };
    return { beat: story.beat };
}

const SCENE_KEYS: ReadonlySet<string> = new Set(Object.values(Scenes));
const isPoint = (value: unknown): value is { x: number; y: number } =>
    isRecord(value) && Number.isFinite(value['x']) && Number.isFinite(value['y']);

/**
 * The story a region arrival carries, or null: an ordinary visit (the gate's
 * **Visit**, the road), data that is not the hand-off's shape, or a story
 * another region tells (`scene` is the arriving region's key).
 */
export function readRegionStoryHandOff(data: unknown, scene: string): RegionStoryHandOff | null {
    if (!isRecord(data) || !isRecord(data['regionStory'])) return null;
    const { story, back } = data['regionStory'];
    const parsed = readStory(story);
    if (!parsed || REGION_STORIES[parsed.beat].scene !== scene) return null;
    if (back === null || back === undefined) return { story: parsed, back: null };
    const home = readStoryBack(back);
    return home ? { story: parsed, back: home } : null;
}

/**
 * A way back a hand-off carries, or null when it is not that shape: a known
 * scene, a finite point and a facing. Shared with the guild hall's own
 * hand-off (`district/guild-hall-story.ts`).
 */
export function readStoryBack(back: unknown): RegionStoryBack | null {
    if (!isRecord(back)) return null;
    const { scene: home, at, facing } = back;
    if (typeof home !== 'string' || !SCENE_KEYS.has(home) || !isPoint(at) || typeof facing !== 'string' || !isDirection8(facing)) return null;
    return { scene: home as Scenes, at: { x: at.x, y: at.y }, facing };
}

/** A copy of a way back, so transition data carries nothing else. */
export function copyStoryBack(back: RegionStoryBack): RegionStoryBack {
    return { scene: back.scene, at: { x: back.at.x, y: back.at.y }, facing: back.facing };
}

function readStory(story: unknown): RegionStory | null {
    if (!isRecord(story) || typeof story['beat'] !== 'string' || !Object.hasOwn(REGION_STORIES, story['beat'])) return null;
    const beat = story['beat'] as RegionStoryBeat;
    if (beat === ACT3_BEATS.charizardGoes) {
        const { dragon } = story;
        return dragon === 'reshiram' || dragon === 'zekrom' ? { beat, dragon } : null;
    }
    if (beat === ACT3_BEATS.stash) {
        // Null is a carried answer (never asked); a missing field is not the shape.
        const { rascalReport } = story;
        return rascalReport === 'report' || rascalReport === 'let' || rascalReport === null ? { beat, rascalReport } : null;
    }
    if (beat === ACT3_BEATS.offer) {
        const { wellReply } = story;
        if (wellReply === null) return { beat, wellReply };
        return (REFUSAL_WELL_LINES as readonly unknown[]).includes(wellReply) ? { beat, wellReply: wellReply as WellReply } : null;
    }
    if (beat === ACT4_EPILOGUE_BEATS.evensong) {
        // Null is a carried answer (never asked); a missing field is not the shape.
        const { lantern } = story;
        return lantern === 'name' || lantern === 'song' || lantern === 'fit' || lantern === null ? { beat, lantern } : null;
    }
    if (beat !== ACT3_BEATS.longWalk) return { beat };
    const { night, tookEmber } = story;
    if (typeof night !== 'boolean' || typeof tookEmber !== 'boolean') return null;
    return { beat, night, tookEmber };
}

/**
 * Where a town map arrival stands when it is the way back from a region
 * story (`back`): the point and facing in `standAt`, or null for any other
 * arrival. The town map clamps it to its own bounds.
 */
export function readStandAt(data: unknown): { at: { x: number; y: number }; facing: Direction8 } | null {
    if (!isRecord(data) || !isRecord(data['standAt'])) return null;
    const { x, y, facing } = data['standAt'];
    if (!Number.isFinite(x) || !Number.isFinite(y) || typeof facing !== 'string' || !isDirection8(facing)) return null;
    return { at: { x: x as number, y: y as number }, facing };
}

/** The transition data for the way back: stand where the player stood, facing as they were. */
export function standAtData(back: RegionStoryBack): { standAt: { x: number; y: number; facing: Direction8 } } {
    return { standAt: { x: back.at.x, y: back.at.y, facing: back.facing } };
}
