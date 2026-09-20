import { Scenes } from '../enums/scenes';

/**
 * The scene registry (doc 32 §6, H1).
 *
 * One table describing every Phaser scene the game can be standing in, so
 * the three things that used to hold their own hand-maintained copy of that
 * list read it instead:
 *
 * - `PresenceLocation` — what a peer's presence record says about where it
 *   is. It USED to be a literal union in `party-session.service.ts`, which
 *   meant adding a district touched the service, the sidebar and the chat
 *   widget separately, and forgetting one of them was silent.
 * - `WORLD_SCENES` (the chat pill's mount list) — derived from `world` here.
 * - The party sidebar's "where is this teammate" label — derived from
 *   `locationKey` here.
 *
 * The rule for `world`: a scene you can be standing in WITH A PARTY. Boot,
 * Preloader, MainMenu and PersonalityQuiz are pre-game, and a chat pill
 * floating over the title card is noise rather than an affordance.
 */
export interface SceneRegistryEntry {
    key: Scenes;
    /** A place you can stand in with a party (chat pill, presence, ghosts). */
    world: boolean;
    /**
     * The presence tag this scene broadcasts. Omitted for pre-game scenes
     * (nothing to tell a peer about) — the dungeon's is `'dungeon'`, and
     * every outdoor map has its own so ghosts never cross maps.
     */
    presence?: PresenceLocation;
    /**
     * i18n key naming the place in the party sidebar. The dungeon's label is
     * the FLOOR ("B3F"), which needs a parameter, so it has none here and
     * the sidebar keeps that one branch.
     */
    locationKey?: string;
}

/**
 * Where a peer's x/y live: 'dungeon' positions are grid tiles on `floor`,
 * every other location is scene pixels on that map. Missing (older payloads)
 * reads as 'dungeon' to keep floor-ghost behaviour.
 *
 * Doc 19 §8 anticipated the districts; doc 32 §4 adds them.
 */
export type PresenceLocation = 'hub' | 'dungeon' | 'plot' | 'north' | 'south';

export const SCENE_REGISTRY: readonly SceneRegistryEntry[] = [
    { key: Scenes.Boot, world: false },
    { key: Scenes.Preloader, world: false },
    { key: Scenes.MainMenu, world: false },
    { key: Scenes.PersonalityQuiz, world: false },
    {
        key: Scenes.HubWorld,
        world: true,
        presence: 'hub',
        locationKey: 'story.party.location.hub',
    },
    { key: Scenes.HomeRoom, world: true, presence: 'plot', locationKey: 'story.party.location.plot' },
    { key: Scenes.Dungeon, world: true, presence: 'dungeon' },
    {
        key: Scenes.Plot,
        world: true,
        presence: 'plot',
        locationKey: 'story.party.location.plot',
    },
    {
        key: Scenes.DistrictNorth,
        world: true,
        presence: 'north',
        locationKey: 'story.party.location.north',
    },
    {
        key: Scenes.DistrictSouth,
        world: true,
        presence: 'south',
        locationKey: 'story.party.location.south',
    },
    /**
     * The club (doc 26 §10.4). `world: false` for now — it is a place you can
     * stand in, but there is no presence tag for it yet and inventing one
     * would put a location on the wire that no peer knows how to render.
     * Multiplayer (doc 26 §10.6) adds `presence: 'club'` here, to the
     * `PresenceLocation` union and to the sidebar's label, together.
     */
    { key: Scenes.Club, world: false },
];

/** Scene keys you can be standing in with a party (the chat pill's list). */
export const WORLD_SCENES: readonly string[] = SCENE_REGISTRY.filter(
    entry => entry.world,
).map(entry => entry.key);

/** Every presence tag a client may broadcast — the registry's own answer. */
export const PRESENCE_LOCATIONS: readonly PresenceLocation[] = SCENE_REGISTRY.map(
    entry => entry.presence,
).filter((location): location is PresenceLocation => !!location);

/**
 * The sidebar label for a presence tag, or undefined when the place needs a
 * parameter to name (the dungeon: "B{{floor}}F").
 */
export function locationKeyFor(location: PresenceLocation | undefined): string | undefined {
    return SCENE_REGISTRY.find(entry => entry.presence === location)?.locationKey;
}

/** The presence tag a scene key broadcasts, if it is a world scene. */
export function presenceForScene(key: string): PresenceLocation | undefined {
    return SCENE_REGISTRY.find(entry => entry.key === key)?.presence;
}
