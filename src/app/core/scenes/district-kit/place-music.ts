import { lightingPhaseAtTime } from '../../../shared/lib/lighting/lighting-clock';
import type { DistrictDescriptor } from './district-descriptor';
import type { LightingClock } from './district-lighting';

/**
 * A town map's own track at this moment (owner 2026-11-29, the square and the
 * camp at night): its `nightBgm` while the lighting clock is in its `night`
 * phase, its `duskBgm` in its `dusk` phase (Evensong's tower, doc 71 A4-7c),
 * its `bgm` otherwise.
 *
 * The phase is the one the sky on screen is drawn from (`lightingPhaseAtTime`,
 * New York civil time, #1453), read through the map's live profile, so the
 * music never says night under a daytime sky: a player with Always daytime on
 * (or a map whose profile is) hears the day track at every hour, and a dev
 * hour pinned in Dev tools moves the music with the lamps. A map with no
 * outdoor `lighting` (an interior) has no dusk or night, whatever it declares.
 */
export function placeTrackAt(
    descriptor: Pick<DistrictDescriptor, 'bgm' | 'nightBgm' | 'duskBgm' | 'lighting'>,
    clock: Pick<LightingClock, 'now' | 'profile'>,
): string {
    const { nightBgm, duskBgm } = descriptor;
    if ((!nightBgm && !duskBgm) || !descriptor.lighting) return descriptor.bgm;
    const phase = lightingPhaseAtTime(clock.now(), clock.profile(descriptor.lighting));
    if (phase === 'night' && nightBgm) return nightBgm;
    if (phase === 'dusk' && duskBgm) return duskBgm;
    return descriptor.bgm;
}

/** Does the map's track follow the hour (a night or a dusk track)? `DistrictScene` checks only then. */
export function placeTrackFollowsHour(descriptor: Pick<DistrictDescriptor, 'nightBgm' | 'duskBgm'>): boolean {
    return !!(descriptor.nightBgm || descriptor.duskBgm);
}

/**
 * Which track a standing map should move its music to now, or null to leave
 * the music alone (`DistrictScene`'s night check).
 *
 * `now` is `placeTrackAt`'s choice at this moment and `playing` what
 * `MusicService` is playing. The music moves only while it is one of the
 * map's OWN tracks (its `bgm`, `nightBgm` or `duskBgm`) and not already the one the
 * hour asks for. A story scene's score, an ambient bed's track, a room's own
 * theme or silence belong to whoever started them, and they give the map its
 * track back through `mapMusic()`, which reads the hour itself.
 */
export function placeTrackChange(
    descriptor: Pick<DistrictDescriptor, 'bgm' | 'nightBgm' | 'duskBgm'>,
    now: string,
    playing: string | null,
): string | null {
    if (playing === null || playing === now) return null;
    const own = [descriptor.bgm, descriptor.nightBgm, descriptor.duskBgm];
    return own.includes(playing) ? now : null;
}
