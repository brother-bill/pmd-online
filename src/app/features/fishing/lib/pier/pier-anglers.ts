import { FISH_TIERS, type FishTier } from '../../../../shared/config/fishing/fishing.config';
import type { PeerPresence } from '../../../multiplayer/services/party-session.service';
import { FISHING_3D } from '../../config/fishing-3d.config';
import { FISHING_POOLS } from '../../config/fishing-pools.generated';
import type { PierPlace, PierStander } from './pier-places';

/**
 * Who is fishing on the shared pier, and what they hold up (doc 108 §3-§5).
 * Pure: the caller hands over the people it may show (`visibleTownPeers`, so
 * a muted stranger never gets here) and the time.
 */

const P = FISHING_3D.pier;

/** The lake's presence keys (doc 108 §5), all absent from an older game's record. */
export type PierPeer = PeerPresence & {
    /** 0 not at the lake, then `PHASES` from 1. */
    readonly fl?: number;
    /** The species held up, '' for an item or nothing. A claim: checked against the pond's pools. */
    readonly fc?: string;
    /** 1 when that one is shiny. A claim too. */
    readonly fcs?: number;
};

export type AnglerPhase = 'rest' | 'line-out' | 'bite' | 'reeling' | 'landed' | 'missed';

/** `fl` 1 to 6. */
const PHASES: readonly AnglerPhase[] = ['rest', 'line-out', 'bite', 'reeling', 'landed', 'missed'];

/** Is this player's lake open? The Landing's sign counts by it too. */
export function isLakeOpen(peer: PierPeer): boolean {
    return (peer.fl ?? 0) >= 1;
}

/** A Pokémon held up. The tier is the pond's own, never the sender's word. */
export interface PierCatch {
    readonly species: string;
    readonly tier: FishTier;
    readonly shiny: boolean;
}

const POND_TIERS: ReadonlyMap<string, FishTier> = new Map(
    FISH_TIERS.flatMap(tier => FISHING_POOLS[tier].map(entry => [entry.species, tier] as const)),
);

/** What a claim shows as: null for an item, and for a species the pond does not hold. */
export function pierCatch(species: string | undefined, shiny: number | undefined): PierCatch | null {
    const tier = POND_TIERS.get(species ?? '');
    return species && tier ? { species, tier, shiny: shiny === 1 } : null;
}

/** Worth a line of its own, and a cheer: rare, very rare or shiny. */
export function isRareCatch(held: PierCatch): boolean {
    return held.shiny || held.tier === 'rare' || held.tier === 'veryRare';
}

/** Another player on the pier. The same object for as long as nothing about them changes. */
export interface PierAngler extends PierStander {
    /**
     * The order this screen first saw them fishing, and their identity here:
     * it outlives their peer id, which changes when they join or leave your
     * party.
     */
    readonly arrival: number;
    readonly peer: PierPeer;
    readonly party: boolean;
    readonly phase: AnglerPhase;
    readonly held: PierCatch | null;
    /** When `held` comes down by itself, on the caller's clock. */
    readonly heldUntil: number;
    readonly place: PierPlace | null;
}

/** "Somebody landed a rare": a new object for each one. */
export interface RareCatch {
    /** The `arrival` of the angler who landed it. */
    readonly angler: number;
    readonly name: string;
    readonly caught: PierCatch;
    /** When, on the caller's clock. */
    readonly at: number;
}

/** What this screen has seen since the lake opened. */
export interface PierWatch {
    /** Longest here first. */
    readonly anglers: readonly PierAngler[];
    /** The arrivals whose line went out in this step. */
    readonly casts: ReadonlySet<number>;
    /** The last rare catch, while its angler is still here. */
    readonly rare: RareCatch | null;
    readonly nextArrival: number;
    /** When each peer id last had a catch shown; it outlives a leave, so leaving is no way round the gap. */
    readonly shownAt: ReadonlyMap<string, number>;
    readonly rareSaidAt: number;
}

export const EMPTY_WATCH: PierWatch = {
    anglers: [],
    casts: new Set(),
    rare: null,
    nextArrival: 0,
    shownAt: new Map(),
    rareSaidAt: -Infinity,
};

/**
 * The next state from what the last one saw. `visible` is everybody who may
 * be shown, fishing or not; `now` is in milliseconds and never goes back.
 *
 * A catch is news only when `fl` turns to 5 while we watch, so an angler
 * first seen holding one shows none. One that comes too soon after their
 * last (`catchGapMs`) is not shown at all, now or later.
 */
export function watchPier(before: PierWatch, visible: readonly PierPeer[], isPartyPeer: (peerId: string) => boolean, now: number): PierWatch {
    const known = new Map<string, PierAngler>();
    for (const angler of before.anglers) {
        for (const id of idsOf(angler.peer, angler.party)) if (!known.has(id)) known.set(id, angler);
    }

    const shownAt = new Map([...before.shownAt].filter(([, at]) => now - at < P.catchGapMs));
    const casts = new Set<number>();
    const seen: PierAngler[] = [];
    const newcomers: PierPeer[] = [];
    const claimed = new Set<PierAngler>();
    const landed: PierAngler[] = [];

    for (const peer of visible) {
        if (!isLakeOpen(peer)) continue;
        const party = isPartyPeer(peer.peerId);
        const was = idsOf(peer, party)
            .map(id => known.get(id))
            .filter(angler => angler !== undefined && !claimed.has(angler))
            .reduce((a, b) => (a && b && b.arrival > a.arrival ? a : b), undefined);
        if (!was) {
            newcomers.push(peer);
            continue;
        }
        claimed.add(was);

        const phase = phaseOf(peer);
        const turned = phase !== was.phase;
        if (turned && phase === 'line-out') casts.add(was.arrival);

        let { held, heldUntil } = was;
        if (phase !== 'landed' || now >= heldUntil) held = null;
        let shows = false;
        if (turned && phase === 'landed' && !shownAt.has(peer.peerId)) {
            held = pierCatch(peer.fc, peer.fcs);
            if (held) {
                shows = true;
                heldUntil = now + P.catchHoldMs;
                shownAt.set(peer.peerId, now);
            }
        }
        const same = peer === was.peer && party === was.party && !turned && held === was.held;
        const angler = same ? was : { ...was, peer, party, phase, held, heldUntil };
        seen.push(angler);
        if (shows) landed.push(angler);
    }
    seen.sort((a, b) => a.arrival - b.arrival);

    let nextArrival = before.nextArrival;
    for (const peer of newcomers.sort((a, b) => (a.peerId < b.peerId ? -1 : 1))) {
        seen.push({
            arrival: nextArrival++,
            peer,
            party: isPartyPeer(peer.peerId),
            phase: phaseOf(peer),
            held: null,
            heldUntil: 0,
            place: null,
        });
    }

    let { rare, rareSaidAt } = before;
    if (rare && !seen.some(angler => angler.arrival === rare?.angler)) rare = null;
    const news = landed.sort((a, b) => a.arrival - b.arrival).find(angler => angler.held && isRareCatch(angler.held));
    if (news?.held && now - rareSaidAt >= P.rareLineGapMs) {
        rare = { angler: news.arrival, name: news.peer.name, caught: news.held, at: now };
        rareSaidAt = now;
    }
    return { anglers: seen, casts, rare, nextArrival, shownAt, rareSaidAt };
}

/** When the next held catch comes down by itself, or null with none up. */
export function nextPutAway(anglers: readonly PierAngler[]): number | null {
    const times = anglers.filter(angler => angler.held).map(angler => angler.heldUntil);
    return times.length ? Math.min(...times) : null;
}

/**
 * The ids one player goes by: their own, and for a party member the one they
 * have in the world (`wid`). It is how a stranger you invite, or a
 * party-mate who leaves, stays the same angler at the same place.
 */
function idsOf(peer: PierPeer, party: boolean): string[] {
    return party && peer.wid ? [peer.peerId, peer.wid] : [peer.peerId];
}

function phaseOf(peer: PierPeer): AnglerPhase {
    return PHASES[(peer.fl ?? 0) - 1] ?? 'rest';
}
