import type { GraphicsPreset, GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { FISHING_3D } from '../../config/fishing-3d.config';

/**
 * Who stands where on the shared pier (doc 108 §3). You are always in the
 * middle, at the end of the jetty; these are the places of everyone else, as
 * this screen lays them out. Pure: no clock, no Angular, no three.js.
 */

const P = FISHING_3D.pier;

/** One place for another angler. `PIER_PLACES` holds the only instances, so two are the same place when they are the same object. */
export interface PierPlace {
    /** 0 is the nearest; the arms come before the shore. */
    readonly index: number;
    readonly on: 'arm' | 'shore';
    /** Which side of you: 1 is +x (your right, facing the water), -1 is -x. */
    readonly side: 1 | -1;
    /** 0 for the place nearest you on this side of the arm or the shore. */
    readonly step: number;
}

/** Every place, nearest first: the arms, then the shore, each alternating sides. */
export const PIER_PLACES: readonly PierPlace[] = [...row('arm', P.armPlaces, 0), ...row('shore', P.shorePlaces, P.armPlaces)];

function row(on: PierPlace['on'], count: number, from: number): PierPlace[] {
    return Array.from({ length: count }, (_, i): PierPlace => ({ index: from + i, on, side: i % 2 === 0 ? 1 : -1, step: Math.floor(i / 2) }));
}

/** World x and z of a place on an arm; on the shore, x and how far inland of the waterline there. */
export type PierSpot =
    | { readonly on: 'arm'; readonly x: number; readonly z: number }
    | { readonly on: 'shore'; readonly x: number; readonly inland: number };

export function pierSpot(place: PierPlace): PierSpot {
    const { first, spacing } = P[place.on];
    const x = place.side * (first + place.step * spacing);
    return place.on === 'arm' ? { on: 'arm', x, z: FISHING_3D.leaderAnchor[2] } : { on: 'shore', x, inland: P.shore.inland };
}

/** What a place is given by. */
export interface PierStander {
    /** Unique, and lower for whoever has been here longer. */
    readonly arrival: number;
    readonly party: boolean;
    /** The place they have, or null for somebody who has none yet. */
    readonly place: PierPlace | null;
}

/**
 * Give everyone a place.
 *
 *  - A place is kept until its angler leaves.
 *  - A free arm place is for the first on the shore (the party, then the
 *    longest here), who takes it at their next cast: `casts` holds the
 *    arrivals whose line went out just now.
 *  - Somebody new takes the nearest arm place that nobody ahead of them is
 *    waiting for, and otherwise the nearest place on the shore.
 *
 * Past every place (a full world and a party-mate outside it), `place` stays
 * null: counted and listed, drawn nowhere, and first in line when one frees.
 * An angler whose place did not change is returned as the same object.
 */
export function placeAnglers<T extends PierStander>(anglers: readonly T[], casts: ReadonlySet<number>): T[] {
    const places = new Map(anglers.map(angler => [angler.arrival, angler.place]));
    const taken = new Set(places.values());
    const free = (on: PierPlace['on']): PierPlace[] => PIER_PLACES.filter(place => place.on === on && !taken.has(place));
    const move = (arrival: number, to: PierPlace): void => {
        taken.delete(places.get(arrival) ?? null);
        taken.add(to);
        places.set(arrival, to);
    };
    const ranked = [...anglers].sort((a, b) => Number(b.party) - Number(a.party) || a.arrival - b.arrival);

    const arms = free('arm');
    const next = ranked.filter(angler => angler.place?.on === 'shore').slice(0, arms.length);
    for (const angler of next) {
        if (casts.has(angler.arrival)) move(angler.arrival, arms.shift()!);
    }

    let waitingAhead = 0;
    for (const { arrival } of ranked) {
        if (!places.get(arrival)) {
            const freeArms = free('arm');
            const to = freeArms.length > waitingAhead ? freeArms[0] : free('shore')[0];
            if (to) move(arrival, to);
        }
        if (places.get(arrival)?.on !== 'arm') waitingAhead++;
    }

    return anglers.map(angler => {
        const place = places.get(angler.arrival) ?? null;
        return place === angler.place ? angler : { ...angler, place };
    });
}

/** How many places, nearest first, Settings → Video draws: `preset` is null for a Custom row. */
export function pierDrawnCount(settings: Pick<GraphicsSettings, 'renderScale' | 'textureSize'>, preset: GraphicsPreset | null): number {
    if (preset) return P.drawn[preset];
    if (settings.renderScale < P.customLowBelowRenderScale) return P.drawn.low;
    return settings.textureSize >= P.customAllFromTextureSize ? P.drawn.high : P.drawn.medium;
}

/** Is somebody at this place drawn, with `drawnCount` places drawn? By place, so nobody blinks out when another angler arrives. */
export function isPlaceDrawn(place: PierPlace | null, drawnCount: number): boolean {
    return place !== null && place.index < drawnCount;
}
