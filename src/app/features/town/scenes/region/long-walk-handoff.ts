import { ACT3_BEATS } from '../../../story/lib/campaigns/act3.campaign';
import { isRecord } from '../../../../shared/lib/util/is-record';

/**
 * A3-2b, the Long Walk, as the square hands it to the Skyreach waystation
 * (`SkyreachStepsScene`): the beat the director gave the square, whether it
 * is night there (Noctowl's rule from Act 2), and whether the team took
 * Ho-Oh's cracked ember at Mt. Faraway (`faraway-ember` = take).
 *
 * Its own small file so the square (which is in the main bundle) can build
 * the transition data without pulling the waystation's staging in with it.
 */
export interface LongWalkHandOff {
    beat: typeof ACT3_BEATS.longWalk;
    night: boolean;
    tookEmber: boolean;
}

/** The transition data for the hand-off: an arrival by the gate's spawn, carrying the scene. */
export function longWalkHandOffData(story: LongWalkHandOff): { from: 'gate'; longWalk: LongWalkHandOff } {
    return { from: 'gate', longWalk: { beat: story.beat, night: story.night, tookEmber: story.tookEmber } };
}

/**
 * The Long Walk a waystation arrival carries, or null: an ordinary visit (the
 * gate's **Visit**, the road), or data that is not the hand-off's shape.
 */
export function readLongWalkHandOff(data: unknown): LongWalkHandOff | null {
    if (!isRecord(data) || !isRecord(data['longWalk'])) return null;
    const { beat, night, tookEmber } = data['longWalk'];
    if (beat !== ACT3_BEATS.longWalk || typeof night !== 'boolean' || typeof tookEmber !== 'boolean') return null;
    return { beat, night, tookEmber };
}
