import type { LoadingCurtain } from '../../../../core/services/scene/scene-loading.service';
import type { GpuLimits } from '../../../../shared/lib/rendering/gpu-limits';

/**
 * What the bug report says about the picture itself, as two lines of plain
 * words: a player with a black screen can send nothing better than "black
 * screen" (in-game reports 2026-12-29: two of them, with no error listed and
 * nothing to tell a shut camera from a dead GPU). Pure: `PictureFactsService`
 * reads the game and hands the values over.
 *
 * They ride in the report's `errors` rows, whose shape api-time already
 * takes: it refuses a whole report over a key its contract does not name.
 */

/** One reading of the running game's drawing. */
export interface PictureReading {
    readonly gpu: GpuLimits | null;
    /** Phaser draws on the Canvas renderer ("simple graphics"). */
    readonly canvas2d: boolean;
    readonly contextLost: boolean;
    /** Frames stepped in `loopMs`; null while the loop is parked on purpose. */
    readonly frames: number | null;
    readonly loopMs: number;
    readonly cameraAlpha: number | null;
    /** How far down the camera's fade is, 0 to 1. */
    readonly cameraFade: number | null;
    /** The pixels drawn, read off the GPU; null when they could not be. */
    readonly black: boolean | null;
    readonly canvas: { readonly width: number; readonly height: number; readonly hidden: boolean } | null;
    /** Settings → Video: `auto low`, `high`, `custom`. */
    readonly video: string;
    readonly curtain: Pick<LoadingCurtain, 'target' | 'stalled' | 'revealing' | 'slow'> | null;
    /** Files the scene's loader is still waiting for. */
    readonly waiting: readonly string[];
}

/** Who leads and how far the story is; each null when the save did not answer in time. */
export interface PlayerReading {
    readonly leader: { readonly dexNo: number; readonly form: string } | null;
    /** The Pokémon the town draws, when it is another one. */
    readonly town: { readonly dexNo: number; readonly form: string } | null;
    readonly story: { readonly last: string | null; readonly seen: number } | null;
}

/**
 * The dungeon floor the player stands on, enough to build it again beside the
 * report's `run` (which names the dungeon and the floor number).
 */
export interface FloorReading {
    /** `DungeonRunService.floorSeed(floor)`: the generator's own `seed`, not the run's. */
    readonly seed: number;
    /** `GENERATOR_VERSION`: another version builds another floor from the seed. */
    readonly generator: number;
    /** Where this player's own leader stands; null before the floor has one. */
    readonly tile: { readonly x: number; readonly y: number } | null;
}

/** A GPU name is long and repeats itself; this much tells one chip from another. */
const GPU_NAME_MAX = 70;
/** Files named on a line. */
const FILES_NAMED = 3;

export function pictureLine(reading: PictureReading): string {
    const { gpu, canvas, curtain } = reading;
    return [
        reading.canvas2d ? 'canvas 2d' : `webgl ${gpu?.name?.slice(0, GPU_NAME_MAX) ?? 'unknown'}`,
        ...(gpu ? [`max ${gpu.textureMax}/${gpu.renderbufferMax}, units ${gpu.textureUnits}, highp ${gpu.highp ? 'yes' : 'no'}`] : []),
        `context ${reading.contextLost ? 'LOST' : 'ok'}`,
        `loop ${reading.frames === null ? 'parked' : `${reading.frames} in ${reading.loopMs} ms`}`,
        `picture ${reading.black === null ? 'unread' : reading.black ? 'BLACK' : 'drawn'}`,
        `camera ${round(reading.cameraAlpha)}, fade ${round(reading.cameraFade)}`,
        canvas ? `canvas ${canvas.width}x${canvas.height}${canvas.hidden ? ' hidden' : ''}` : 'no canvas',
        `curtain ${curtain ? `${curtain.target} ${curtainState(curtain)}` : 'up'}`,
        `video ${reading.video}`,
    ].join('; ');
}

/**
 * `floor` is null anywhere but on a dungeon floor, and then adds nothing. It
 * goes first because a line past the contract's bound loses its end.
 */
export function playerLine(
    player: PlayerReading,
    requests: { readonly total: number; readonly newest: readonly string[] },
    waiting: readonly string[],
    floor: FloorReading | null = null,
): string {
    const who = (pokemon: { dexNo: number; form: string } | null) =>
        pokemon ? `${String(pokemon.dexNo).padStart(4, '0')} ${pokemon.form}` : 'unknown';
    const story = player.story;
    return [
        ...(floor ? [`floor seed ${floor.seed}, generator ${floor.generator}, tile ${floor.tile ? `${floor.tile.x},${floor.tile.y}` : 'unknown'}`] : []),
        `leader ${who(player.leader)}${player.town ? `, town ${who(player.town)}` : ''}`,
        `story ${story ? `${story.last ?? 'none'} (${story.seen} seen)` : 'unknown'}`,
        `no answer ${requests.total}${named([...requests.newest].reverse())}`,
        `waiting ${waiting.length}${named(waiting)}`,
    ].join('; ');
}

function named(files: readonly string[]): string {
    return files.length ? `: ${files.slice(0, FILES_NAMED).join(', ')}` : '';
}

function curtainState(curtain: Pick<LoadingCurtain, 'stalled' | 'revealing' | 'slow'>): string {
    if (curtain.revealing) return 'lifting';
    if (curtain.stalled) return 'stalled';
    return curtain.slow ? 'slow' : 'down';
}

function round(value: number | null): string {
    return value === null ? '?' : String(Math.round(value * 100) / 100);
}
