import type { TownFeatureId } from '../../../shared/config/town-features';
import type { HubCastId } from '../../../shared/config/hub-chatter';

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
     * i18n key for the walk-up label. Required for every authored station —
     * omit it ONLY alongside `label` below.
     */
    labelKey?: string;
    /**
     * Already-resolved label, winning over `labelKey`. Exactly one station in
     * town uses it, and it could not use a key: the square's daily visitor is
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
     * Label colour override. One station in town has one: the dungeon gate,
     * gold since doc 08 because it is the way out of the map. Everything
     * else is white, or the forgotten gray.
     */
    labelColor?: string;
    /** Second, smaller line under the label (the gate's "Start your adventure!"). */
    sublabelKey?: string;
    /**
     * Lift this station's label clear of its neighbour's, in world px.
     *
     * Only ever needed by two counters served across the SAME stall, which is
     * one pair in town: doc 32 §3's owner correction (playtest 2026-09-15) put
     * the TM Kecleon back beside his brother on the square's north-west
     * carpet, 24px apart, and two 12px labels centred 24px apart overlap for
     * the whole length of both words. Anything further apart than a stall does
     * not need this — the 64px rule the reach specs enforce already keeps
     * labels from touching, which is why H4 could delete the four-brother
     * offsets outright.
     */
    labelOffsetY?: number;
    /** Draw a table prop here (the Play Yard's three games, doc 26 §2). */
    table?: boolean;
    /**
     * Town feature owning this station (doc 19). Declared, not enforced: a
     * station's real gate is the scene's `stationForgotten()`, which reads
     * whatever the station read before it moved (`dojoDoorsOpen` for the
     * dojo, the `square.pond` beat for the pond). H2/H3 are moves, so what is
     * gated is exactly what was gated in the square.
     */
    feature?: TownFeatureId;
    /**
     * How this station renders while its gate is shut (doc 19's fiction):
     *
     * - `hidden` (the default) — no keeper at all, the way the square drew
     *   the closed dojo: a gray sign and a closed line.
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

/** Forgotten-place label colour and tint — the square's own (doc 19). */
export const FORGOTTEN_LABEL_COLOR = '#8892a8';
export const FORGOTTEN_TINT = 0x9aa0a8;
