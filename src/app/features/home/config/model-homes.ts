import { EXTERIOR_ID } from '../../../shared/lib/home-layout/placement';
import type { HomeSnapshot } from '../../../shared/lib/home-snapshot/home-snapshot';
import type { PlacedItem, RoomLayout } from '../../../shared/lib/home-layout/placement';
import { getFurnitureDef } from '../../../shared/config/furniture-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';

/**
 * The three model homes (design doc 22 §3.1, §6.3) — the neighbours on the
 * west road, authored into the map and into this file.
 *
 * They are the **offline face of the directory** (doc 19 §7): with the API
 * down, the Visit dialog is not an error and not a spinner — it is three
 * houses you can actually walk through, plus a line about a quiet road. They
 * are also the tutorial: a player who has never decorated anything can see
 * what a decorated house looks like before spending a single Poké.
 *
 * Because they are authored, they never fail, never load and never need a
 * network. `MODEL_HOMES` is a plain constant; the visit path treats a model
 * home exactly as it treats a peer's snapshot, which is what keeps visiting
 * one code path instead of two.
 *
 * What stands indoors in 3D is `model-home-rooms.ts`; the `rooms` here are the
 * yard and the plain 2D room's.
 *
 * The cast is doc 20's (doc 22 §3.1): the Bidoof gang's "investment
 * property", Chansey's filed-and-labelled house, and one that is boarded up
 * and gray, for later.
 */

/** A model home, plus who it belongs to. */
export interface ModelHome {
    /** Stable id — the visit target key is `model:<id>`. */
    id: string;
    /** Flavour line shown on the directory card (`story.home.visit.model.*`). */
    blurbKey: string;
    /**
     * The team's name as a player reads it (`story.home.visit.model_team.*`).
     * `snapshot.teamName` stays the English, the words a reader with no
     * pack shows (`modelHomeEntries`).
     */
    teamNameKey: string;
    snapshot: HomeSnapshot;
}

/**
 * A model neighbour's rank, as the two fields a published card carries. The
 * glyph is READ from the ladder rather than typed out again: rank.config is
 * the one place a tier's badge is defined, and an authored card is still a
 * card (doc 04 §Badges).
 */
function rank(tier: number): { badge: string; rankTier: number } {
    const row = RANK_TIERS.find(t => t.tier === tier) ?? RANK_TIERS[0];
    return { badge: row.badge.glyph, rankTier: row.tier };
}

/** Terse row builder — the layouts below are data, and should read as data. */
function at(furnitureId: string, x: number, y: number, rot: 0 | 1 | 2 | 3 = 0): PlacedItem {
    const def = getFurnitureDef(furnitureId);
    return {
        instanceId: `${furnitureId}-model-${x}-${y}`,
        furnitureId,
        x,
        y,
        rot,
        // The registry owns the layer everywhere else (home-snapshot.ts), so
        // it owns it here too — a model home must not be the one place a
        // layer can drift from its piece.
        layer: def?.layer ?? 'object',
    };
}

function room(id: string, w: number, h: number, placed: PlacedItem[], skin?: {
    wallpaper?: { tileset: string; variant: string };
    floor?: { tileset: string; variant: string };
}): RoomLayout {
    return { id, w, h, placed, ...skin };
}

/**
 * The Bidoof gang's plot. They bought it as an *investment*. There is a
 * tent in the yard, a sign with their name on it, and inside: crates.
 */
const BIDOOF: ModelHome = {
    id: 'bidoof',
    blurbKey: 'story.home.visit.model.bidoof',
    teamNameKey: 'story.home.visit.model_team.bidoof',
    snapshot: {
        tier: 1,
        // A camp each, picked to read as the neighbour it belongs to (doc 33
        // §3, W5a): the Bidoof gang bought the cheapest ground on the road.
        terrain: 'cavestop',
        house: 'house',
        rooms: [
            room('main', 8, 6, [
                at('bidoof_plaque', 3, 0),
                at('crate', 1, 1),
                at('crate', 2, 1),
                at('barrel', 6, 1),
                at('lantern_paper', 6, 4),
            ]),
            // The yard is the ground within `yardRadiusByTier` of the door
            // now (doc 33 §3, W5a), so a tier-1 model yard is 7×7 with the
            // door dead centre at (3,3) — which is why nothing below stands
            // there. (It was 5×5 until the default grew a ring, #4606: every
            // piece moved one cell right and down, so it stands where it did.)
            room(EXTERIOR_ID, 7, 7, [
                at('tent', 1, 1),
                at('sign', 5, 1),
                at('campfire', 1, 5),
                at('crate', 5, 5),
            ]),
        ],
        residents: [{ species: 'Bidoof', shiny: false }],
        teamName: 'Team Bidoof',
        leaderSpecies: 'Bidoof',
        ...rank(2),
        visibility: 'public',
        updatedAt: '',
    },
};

/**
 * Chansey's house: everything filed, everything labelled, a tea set laid out
 * for a visitor who has not arrived yet. Form 9-C is in the bookshelf.
 */
const CHANSEY: ModelHome = {
    id: 'chansey',
    blurbKey: 'story.home.visit.model.chansey',
    teamNameKey: 'story.home.visit.model_team.chansey',
    snapshot: {
        tier: 2,
        terrain: 'spring',
        house: 'house',
        rooms: [
            room('main', 12, 8, [
                at('painting_small', 2, 0),
                at('window', 7, 0),
                at('clock', 10, 0),
                at('bookshelf', 1, 1),
                at('bookshelf', 2, 1),
                at('bookshelf', 3, 1),
                at('bookshelf', 4, 1),
                at('table', 5, 3),
                at('teaset', 5, 3),
                at('vase', 6, 3),
                at('chair_wood', 4, 3),
                at('chair_wood', 7, 3),
                at('rug_long', 4, 6),
                at('bed', 9, 4),
                at('lamp', 8, 1),
                at('plant_leafy', 11, 6),
                // A window box of flowers, three in a row (doc 30 A6): the
                // model homes are the tutorial for decorating, and animated
                // decorations are the thing a still catalogue row cannot
                // show. Three ADJACENT ones on purpose — they are drawn a
                // few frames apart, so a row of them sways like a row of
                // flowers instead of one flower drawn three times.
                at('flowers_town_3', 1, 6),
                at('flowers_town_3', 2, 6),
                at('flowers_town_3', 3, 6),
                at('flowers_tropical_2', 6, 6),
            ]),
            // Tier 2: 7×7, door at (3,3).
            room(EXTERIOR_ID, 7, 7, [
                at('flowerbed', 0, 0),
                at('flowerbed', 2, 0),
                at('mailbox', 6, 0),
                at('bench', 5, 2),
                at('lantern_stone', 6, 5),
            ]),
        ],
        residents: [
            { species: 'Chansey', shiny: false },
            { species: 'Marill', shiny: false },
        ],
        teamName: 'Guild Records',
        leaderSpecies: 'Chansey',
        ...rank(4),
        visibility: 'public',
        updatedAt: '',
    },
};

/**
 * The boarded house. Somebody lived here. The directory lists it because the
 * road does, and walking in is the point: doc 22's west road "went gray with
 * everything else nobody was keeping lit". Nobody lives here yet.
 */
const BOARDED: ModelHome = {
    id: 'boarded',
    blurbKey: 'story.home.visit.model.boarded',
    teamNameKey: 'story.home.visit.model_team.boarded',
    snapshot: {
        tier: 1,
        terrain: 'forest',
        house: 'house',
        rooms: [
            room('main', 8, 6, [
                at('painting_small', 5, 0),
                at('crate', 1, 4),
                at('barrel', 6, 2),
                at('candle', 1, 4),
            ]),
            // Tier 1: 7×7, door at (3,3); the 5×5 pieces moved one cell right and down (#4606).
            room(EXTERIOR_ID, 7, 7, [at('fence', 1, 1), at('fence', 2, 1), at('pot', 5, 5)]),
        ],
        residents: [],
        teamName: 'Nobody',
        leaderSpecies: 'Unknown',
        ...rank(1),
        visibility: 'public',
        updatedAt: '',
    },
};

export const MODEL_HOMES: readonly ModelHome[] = [BIDOOF, CHANSEY, BOARDED] as const;

export function getModelHome(id: string): ModelHome | undefined {
    return MODEL_HOMES.find(home => home.id === id);
}
