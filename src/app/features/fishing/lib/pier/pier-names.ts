import { FISHING_3D } from '../../config/fishing-3d.config';
import type { PierAngler } from './pier-anglers';

/**
 * Whose name shows over their head (doc 108 §4), as arrivals: your party,
 * the nearest few, and whoever holds a catch up or just spoke (`speaking`,
 * arrivals too). Nearest is by place, so nobody's name comes and goes as
 * the camera turns. The "Fishing now" list names everyone.
 */
export function namedAnglers(anglers: readonly PierAngler[], speaking: ReadonlySet<number>): ReadonlySet<number> {
    const nearest = anglers
        .filter(angler => angler.place !== null)
        .sort((a, b) => a.place!.index - b.place!.index)
        .slice(0, FISHING_3D.pier.labels.nearestNamed);
    const named = anglers.filter(angler => angler.party || angler.held !== null || speaking.has(angler.arrival));
    return new Set([...nearest, ...named].map(angler => angler.arrival));
}
