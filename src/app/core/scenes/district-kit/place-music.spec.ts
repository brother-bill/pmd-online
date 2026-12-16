import { describe, expect, it } from 'vitest';
import { newYorkTime } from '../../../../testing/civil-time';
import { BOSS_ENDING_BGM, HUB_BGM, NIGHT_TOWN_BGM, STORY_BGM } from '../../../shared/config/music-registry';
import { CAMPS } from '../../../shared/config/terrain-registry';
import type { LightingProfile } from '../../../shared/lib/lighting/lighting.types';
import { placeTrackAt, placeTrackChange, placeTrackFollowsHour } from './place-music';

/**
 * The town's night bed (owner 2026-11-29): the square and the base camp play
 * Night Town in the lighting clock's `night` phase (21:00 to 05:00 New York
 * time), their own track otherwise, and a standing map follows the hour only
 * while the music is still its own.
 */

/** A lighting clock at a New York civil hour, with the player's Always daytime setting. */
function clockAt(hour: number, alwaysDaytime = false) {
    return {
        now: () => newYorkTime(2026, 10, 29, hour),
        profile: (authored: LightingProfile): LightingProfile => ({ ...authored, alwaysDaytime: alwaysDaytime || authored.alwaysDaytime === true }),
    };
}

const SQUARE = { bgm: HUB_BGM, nightBgm: NIGHT_TOWN_BGM, lighting: {} };

describe('placeTrackAt', () => {
    it('plays the night track in the night phase and the day track at every other hour', () => {
        expect(placeTrackAt(SQUARE, clockAt(22))).toBe(NIGHT_TOWN_BGM);
        expect(placeTrackAt(SQUARE, clockAt(2))).toBe(NIGHT_TOWN_BGM);
        // Dusk (19:00 to 21:00) and dawn (05:00 to 07:00) are not night yet.
        for (const hour of [6, 9, 12, 17, 20]) expect(placeTrackAt(SQUARE, clockAt(hour)), `${hour}:00`).toBe(HUB_BGM);
    });

    it('never says night under a daytime sky: Always daytime, a map that is always day, a map with no outdoor cycle', () => {
        expect(placeTrackAt(SQUARE, clockAt(23, true))).toBe(HUB_BGM);
        expect(placeTrackAt({ ...SQUARE, lighting: { alwaysDaytime: true } }, clockAt(23))).toBe(HUB_BGM);
        expect(placeTrackAt({ bgm: HUB_BGM, nightBgm: NIGHT_TOWN_BGM }, clockAt(23))).toBe(HUB_BGM);
    });

    it('a map with no night track keeps its own at night', () => {
        expect(placeTrackAt({ bgm: HUB_BGM, lighting: {} }, clockAt(23))).toBe(HUB_BGM);
    });

    it('every base camp has Night Town for the night (the square\'s is checked with its descriptor, in the Music page spec)', () => {
        for (const camp of CAMPS) expect(camp.descriptor.nightBgm, camp.id).toBe(NIGHT_TOWN_BGM);
    });
});

/**
 * Evensong's tower (doc 71 A4-7c, #6491): "Goodnight" in the lighting clock's
 * `dusk` phase (19:00 to 21:00 New York time), the evening theme otherwise,
 * and Night Town after dark.
 */
const EVENSONG = { bgm: STORY_BGM.endOfDay, duskBgm: BOSS_ENDING_BGM.goodnight, nightBgm: NIGHT_TOWN_BGM, lighting: {} };

describe('placeTrackAt: a dusk track', () => {
    it('plays the dusk track in the dusk phase only', () => {
        for (const hour of [19, 20]) expect(placeTrackAt(EVENSONG, clockAt(hour)), `${hour}:00`).toBe(BOSS_ENDING_BGM.goodnight);
        for (const hour of [6, 9, 12, 17, 18]) expect(placeTrackAt(EVENSONG, clockAt(hour)), `${hour}:00`).toBe(STORY_BGM.endOfDay);
        for (const hour of [21, 23, 2]) expect(placeTrackAt(EVENSONG, clockAt(hour)), `${hour}:00`).toBe(NIGHT_TOWN_BGM);
    });

    it('keeps the day track at night on a map with a dusk track and no night one', () => {
        const duskOnly = { bgm: STORY_BGM.endOfDay, duskBgm: BOSS_ENDING_BGM.goodnight, lighting: {} };
        expect(placeTrackAt(duskOnly, clockAt(20))).toBe(BOSS_ENDING_BGM.goodnight);
        expect(placeTrackAt(duskOnly, clockAt(23))).toBe(STORY_BGM.endOfDay);
    });

    it('never says dusk under a daytime sky, nor on a map with no outdoor cycle', () => {
        expect(placeTrackAt(EVENSONG, clockAt(20, true))).toBe(STORY_BGM.endOfDay);
        expect(placeTrackAt({ ...EVENSONG, lighting: { alwaysDaytime: true } }, clockAt(20))).toBe(STORY_BGM.endOfDay);
        expect(placeTrackAt({ bgm: STORY_BGM.endOfDay, duskBgm: BOSS_ENDING_BGM.goodnight }, clockAt(20))).toBe(STORY_BGM.endOfDay);
    });

    it('follows the hour on a map with either track, and not on one with neither', () => {
        expect(placeTrackFollowsHour(EVENSONG)).toBe(true);
        expect(placeTrackFollowsHour({ duskBgm: BOSS_ENDING_BGM.goodnight })).toBe(true);
        expect(placeTrackFollowsHour(SQUARE)).toBe(true);
        expect(placeTrackFollowsHour({})).toBe(false);
    });
});

describe('placeTrackChange', () => {
    it('moves the map\'s own track to the hour\'s', () => {
        expect(placeTrackChange(SQUARE, NIGHT_TOWN_BGM, HUB_BGM)).toBe(NIGHT_TOWN_BGM);
        expect(placeTrackChange(SQUARE, HUB_BGM, NIGHT_TOWN_BGM)).toBe(HUB_BGM);
    });

    it('moves into and out of the dusk track, which is the map\'s own too', () => {
        expect(placeTrackChange(EVENSONG, BOSS_ENDING_BGM.goodnight, STORY_BGM.endOfDay)).toBe(BOSS_ENDING_BGM.goodnight);
        expect(placeTrackChange(EVENSONG, NIGHT_TOWN_BGM, BOSS_ENDING_BGM.goodnight)).toBe(NIGHT_TOWN_BGM);
        // The square has no dusk track: Goodnight playing there is a story's, left alone.
        expect(placeTrackChange(SQUARE, HUB_BGM, BOSS_ENDING_BGM.goodnight)).toBeNull();
    });

    it('leaves music that is not the map\'s alone: a story score, a bed\'s track, silence, or the right track already', () => {
        expect(placeTrackChange(SQUARE, NIGHT_TOWN_BGM, 'explorers_of_sky/1-26-team-skull')).toBeNull();
        expect(placeTrackChange(SQUARE, NIGHT_TOWN_BGM, null)).toBeNull();
        expect(placeTrackChange(SQUARE, NIGHT_TOWN_BGM, NIGHT_TOWN_BGM)).toBeNull();
    });
});
