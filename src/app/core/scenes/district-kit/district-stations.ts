import type { TownFeatureId } from '../../../shared/config/town/town-features';
import type { HubCastId } from '../../../shared/config/town/hub-chatter';
import type { Direction8 } from '../../../shared/types/grid';
import type { InteractableTalk } from './district-interactables';

/**
 * A townsfolk SEATED at a station's table (doc 26 §2, doc 32 §3).
 *
 * The Play Yard's three boards had nobody at them: the opening cutscene
 * staged Alakazam and Bidoof itself, and its closing `stage.destroyAll()`
 * took them away with the camera — so the one time a player ever saw the
 * yard being played was the one time they could not join in, and every visit
 * afterwards was three empty tables.
 *
 * The seat is declared HERE, next to the table it belongs to, and the
 * cutscene asks the station for it (`stationSitterPoint`). That is the whole
 * point of the field: two places that both know where Alakazam sits will
 * drift the first time a table moves, and this map's tables come off
 * `north.json`'s own anchors, so they CAN move without anyone editing a
 * number.
 *
 * Deliberately not spelled as `npcId` on the row itself, which is the other
 * way this could have gone: `npcId` means KEEPER, and a keeper drags the
 * whole counter along with it — the walk-up prompt's owner, the
 * forgotten-tint pass, a chatter cast id, and `district-station-reach`'s
 * both-ways rule that a keeper standing on walkable ground MUST declare
 * `swappable`. PMDO cut a hole in the obstacle layer under every stump
 * table, so that rule would have demanded the player be able to shove
 * Alakazam out of his chair by walking into him. A sitter is scenery that
 * happens to be a species.
 */
export interface StationSitter {
    /** Padded dex id, the way a keeper's `npcId` is. */
    npcId: string;
    /** Species name, for the sprite loader's cache key. */
    npcName: string;
    /** Seat offset from the station's point, in map px. */
    dx: number;
    dy: number;
    /** Which way they look while sitting — at the board, not at the player. */
    facing: Direction8;
    /**
     * What they say when walked up to, if anything. Declared here, the sitter
     * becomes an interactable at its seat (`sitterInteractable`): "Talk to
     * <species>", with the sitter's own portrait unless `speaker` names
     * another. The table's own prompt is untouched — the two are separate
     * walk-up targets and the nearer one wins.
     */
    talk?: Omit<InteractableTalk, 'kind'>;
}

/**
 * One counter on an outdoor map, as data (doc 32 §3, H2/H3).
 *
 * Hoisted out of `guild-grounds-stations.ts` the moment a second district
 * wanted the same row shape: the Landing's three (doc 32 §6 H3) are the
 * square's own `pond`, `post` and `spring`, declared exactly the way the
 * Guild Grounds' nine are. Nothing here is a coordinate typed against a
 * screenshot — every row names a point on the map's own "Stations" object
 * layer (the painted maps ship their anchors, unlike the square), and `x`/`y`
 * are only the fallback for a map that loses one.
 *
 * Free of Phaser and of Angular on purpose: `district-station-reach.spec.ts`
 * walks every one of these to prove it can be reached, and importing a scene
 * would drag the whole graph into a jsdom worker.
 */
export interface DistrictStationDef<Key extends string = string> {
    key: Key;
    /**
     * Point name on the map's "Stations" object layer. PMDO's own names are
     * used where the place already exists on the painting (`ferry` is the
     * dock, `shop` the market counter); the rest are added to the map by
     * hand, marked as such.
     */
    anchor: string;
    /** Fallback position — only used if the map loses its anchor point. */
    x: number;
    y: number;
    /**
     * i18n key for the keyboard/gamepad walk-up prompt. Required for every
     * authored station — omit it ONLY alongside `label` below.
     */
    labelKey?: string;
    /**
     * Already-resolved prompt name, winning over `labelKey`. Exactly one
     * station uses it, and it could not use a key: the square's daily visitor is
     * named by SPECIES, which `StoryStateService.speciesName` has localised
     * already and which has no `story.*` key of its own.
     */
    label?: string;
    /** Padded dex id of the keeper (omit for a table / a sign). */
    npcId?: string;
    /** Species name, for the sprite loader's cache key. */
    npcName?: string;
    /**
     * Non-default sprite variant for the keeper — the purple Kecleon behind
     * the TM counter is 0352's '0001'. The manager is cached per SPECIES, so
     * the switch is global and has to be switched back once the idle is
     * playing (see `DistrictScene.createStations`).
     */
    npcVariant?: string;
    /** Shiny coat — the day's visitor rolls one roughly once a month. */
    shiny?: boolean;
    /**
     * This keeper stands on ground a player walks over, so walking into them
     * trades the two places instead of passing through them (`keeper-swap.ts`,
     * owner 2026-09-20).
     *
     * Declared rather than derived, and the declaration is CHECKED both ways
     * by the map's reach spec against its real collider fixture:
     *
     * - a keeper whose post is standable ground MUST set this, because a
     *   keeper you walk straight through is the bug this exists for;
     * - a keeper whose post is inside the obstacle layer MUST NOT, because
     *   the swap would put the player on a tile the map has no floor on.
     *   That is every counter in town — the two Kecleon brothers, Kangaskhan,
     *   Persian, Chansey, the mega-stone brother, Pelipper, Whiscash — all of
     *   whom the painting stands BEHIND their counter, served across it.
     *
     * Nothing here makes a keeper solid. The reachable set a map's reach spec
     * floods is still exactly the map's own geometry, which is what keeps
     * `src/testing/station-reach.ts` honest.
     */
    swappable?: boolean;
    /**
     * How near the walk-up prompt offers this station, world px, when nearer
     * than the map's `BALANCE.walkUpPromptRadiusPx` (`nearestWithin`'s
     * `reachPx`). For a station whose neighbour stands closer than two
     * radii: the square's bulletin board is sized to its own art, so the
     * walk to the Dungeon Gate past it names the gate and not the board
     * (owner playtest 2026-11-22). Absent: the map's radius.
     */
    promptReachPx?: number;
    /**
     * The keeper's sprite set when they do more than stand
     * (`sprite-animation-sets.ts`): Spinda walks her café between shifts
     * (`restaurant/ambience/spinda-rounds.ts`), so hers is
     * `HUB_NPC_ANIMATIONS`. Absent: `HUB_STATION_ANIMATIONS`, the one Idle
     * every other keeper plays.
     */
    keeperAnimations?: readonly string[];
    /**
     * A keeper served across a PAINTED counter (the Guild Grounds' stalls,
     * owner 2026-10-27: "they need to stand higher up, behind their
     * counters"). The station point stays where it is, on the counter, so
     * the walk-up prompt answers from the customer side exactly as before;
     * the keeper stands `keeperDy` px above it (negative: up the map,
     * behind the counter), and `front` is the counter itself, cut from the
     * painting and drawn over the keeper's lower body. It sorts at the
     * counter's own bottom edge (`front.y + front.h`), so the keeper,
     * whose feet are above that edge, draws behind it and a player on the
     * customer side, whose feet are below it, draws in front.
     */
    behindCounter?: {
        readonly keeperDy: number;
        /** The counter in painting px: the rows that hide the keeper's feet and lower body. */
        readonly front: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
    };
    /** Draw a table prop here (the Play Yard's three games, doc 26 §2). */
    table?: boolean;
    /** Somebody permanently sat at this table (see `StationSitter`). */
    sitter?: StationSitter;
    /**
     * Town feature owning this station (doc 19). Declared, not enforced: a
     * station's real gate is the scene's `stationForgotten()`. Where a scene
     * gates one (the dojo, the pond, the café) it reads this feature's row
     * through `FeatureGateService.isRemembered()`, the read the Charter page
     * renders; the trade post declares its feature but is not gated.
     */
    feature?: TownFeatureId;
    /**
     * How this station renders while its gate is shut (doc 19's fiction):
     *
     * - `hidden` (the default) — no keeper at all, the way the square drew
     *   the closed dojo: the walk-up prompt and dialog state the gate.
     * - `gray` — the keeper IS standing there, tinted out, which is how the
     *   square drew the forgotten pond (Whiscash asleep in the mud). The
     *   pond's rendering moved south with the pond (doc 32 §6 H3).
     */
    forgottenAs?: 'hidden' | 'gray';
    /**
     * Ambient-chatter identity (doc 20 §5). The cast id IS the station key
     * wherever the square already had one, so the moved neighbours keep
     * every line they had — see `district-chatter.ts`.
     */
    cast?: HubCastId;
}

/** Forgotten-place keeper tint — the square's own (doc 19). */
export const FORGOTTEN_TINT = 0x9aa0a8;

/**
 * Where a station's sitter sits, and which way they face — the ONE
 * derivation, read by the scene that stages them and by the cutscene that
 * stages its own cast on the same seats.
 *
 * `point` is the station's LIVE position (the map's anchor where it has one,
 * the row's fallback where it does not), so a table that moves on the
 * painting takes its chair with it.
 */
export function stationSitterPoint(
    station: DistrictStationDef,
    point: { x: number; y: number },
): { x: number; y: number; facing: Direction8 } | null {
    const sitter = station.sitter;
    if (!sitter) return null;
    return { x: point.x + sitter.dx, y: point.y + sitter.dy, facing: sitter.facing };
}
