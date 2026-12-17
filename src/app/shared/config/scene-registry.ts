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
    /**
     * This scene binds ENTER to something of its own, so chat must not
     * take it while the scene holds its live claim (`sceneClaimsEnter`, then
     * `EnterClaimService.held`). The club holds it only while a walk-up is
     * in range, so Enter opens chat anywhere else on the floor (player
     * report 2026-12-06: "in the stadium Enter does not open chat, only T").
     *
     * Owner, 2026-09-21: Enter with no menu open opens the chat composer.
     * But the club binds Enter to "use the thing in front of you", and the
     * hub bound it to the dungeon gate from launch until 2026-11-01 — a
     * collision real enough that the two-client harness carried a retry
     * loop around it. "When no menu is open" cannot be decided per call site
     * without somebody guessing, so it is decided HERE, once, and both
     * worlds read it: the Angular widget skips Enter on a claiming scene (so
     * the keystroke reaches Phaser at all), and the claiming scene's own
     * handler is what acts on it. `scene-registry.spec.ts` fails if a scene
     * grows a `keydown-ENTER` handler without saying so on this line.
     *
     * The hub's claim went on 2026-11-01 (owner: "when I press enter key in
     * the hubworld plaza, it opens up the dungeon gate map no matter where I
     * am … it should not be accessible through enter like that, since chat
     * is managed by the enter key"). The gate is position-based now
     * (`gate-step-in.ts`) with the `[E]` / pad-X prompt where the layout has
     * no trigger, and Enter in the square is chat's, as everywhere else.
     */
    claimsEnter?: boolean;
    /**
     * The Esc / START menu (doc 08, once the Tab menu) is available on this
     * scene.
     *
     * `HubMenuComponent` is mounted ONCE, outside the overlay's scene switch,
     * the way fishing and the note highway are — it used to be mounted only
     * under `HubWorldScene`, and since the component is where the menu's keys
     * are bound, the menu simply did not exist in the districts, the Stadium,
     * the plot or the house (owner, 2026-09-22: "Tab does nothing outside the
     * square"). This column is what the one mounted component asks instead.
     *
     * The rule: a town-side scene, i.e. a `world` scene that is not the
     * dungeon — the floor has its own ground menu on the same keys
     * (`dungeon-ground-menu.component.ts`), and two menus on one key is the
     * collision this flag exists to keep declared in one place. Pre-game
     * scenes have no bag, no team and no leader to show.
     *
     * Declared per entry rather than derived from `world && key !== Dungeon`
     * so that a new scene has to answer the question — the same reason
     * `claimsEnter` is a column and not a scan.
     */
    hubMenu?: boolean;
    /**
     * Escape with nothing open opens the Esc / START menu here, the way the
     * mainline games put the menu on B (owner's ticket, 2026-10-12). Escape
     * is the game's one menu key, and Tab is the browser's (owner
     * 2026-12-01), so this is true on every `hubMenu` scene.
     *
     * It replaced the square's own Escape → audio settings handler, and the
     * settings are one row of the menu now. Only meaningful on a `hubMenu`
     * scene. A scene that binds Escape for something else may only say true
     * when it vetoes the menu whenever that binding is live — the café,
     * whose Escape is the solo pause during a service and whose
     * `hubMenuAllowed` refuses the menu then — because one press that both
     * did that and opened the menu is exactly the double action the deleted
     * handler's guards existed to prevent. `scene-registry.spec.ts` holds
     * the list of scenes that bind Escape.
     */
    escOpensMenu?: boolean;
    /**
     * The hub clock (`HubClockComponent`) shows here: a town map under the
     * shared outdoor lighting, so the hour and phase it names are the ones
     * on screen (owner 2026-10-27). The square and the Guild Grounds.
     */
    townClock?: boolean;
}

/**
 * Where a peer's x/y live: 'dungeon' positions are grid tiles on `floor`,
 * every other location is scene pixels on that map. Missing (older payloads)
 * reads as 'dungeon' to keep floor-ghost behaviour.
 *
 * Doc 19 §8 anticipated the districts; doc 32 §4 adds them.
 */
export type PresenceLocation =
    | 'hub'
    | 'dungeon'
    | 'zone'
    | 'plot'
    | 'north'
    | 'south'
    | 'club'
    | 'restaurant';

export const SCENE_REGISTRY: readonly SceneRegistryEntry[] = [
    { key: Scenes.Boot, world: false },
    { key: Scenes.Preloader, world: false },
    // The front door (doc 40). Pre-game for the same reason MainMenu is: a
    // chat pill floating over the intro film is noise, and there is no party
    // yet to tell anything to.
    { key: Scenes.Intro, world: false },
    { key: Scenes.Title, world: false },
    { key: Scenes.MainMenu, world: false },
    { key: Scenes.PersonalityQuiz, world: false },
    // The cold open on the beach (doc 15 A1-1). Pre-game as far as the town
    // is concerned: the hero has no team, no bag and no party to talk to
    // yet, and a chat pill over the first scene of the story is noise.
    { key: Scenes.BeachIntro, world: false },
    // A developer's look at a backdrop (Dev tools → Maps → Map browser):
    // not a place a party can stand, and nothing to tell a peer about.
    { key: Scenes.MapPreview, world: false },
    {
        key: Scenes.HubWorld,
        world: true,
        townClock: true,
        presence: 'hub',
        locationKey: 'story.party.location.hub',
        // Enter is chat's here since 2026-11-01: the gate opens by stepping
        // onto it (gate-step-in.ts) or by its [E] prompt, never by a key
        // pressed from anywhere in the square (see `claimsEnter`).
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.HomeRoom,
        world: true,
        presence: 'plot',
        locationKey: 'story.party.location.plot',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.Zone,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    // The floor has its own ground menu on Esc / START — see `hubMenu`.
    { key: Scenes.Dungeon, world: true, presence: 'dungeon' },
    {
        key: Scenes.Plot,
        world: true,
        presence: 'plot',
        locationKey: 'story.party.location.plot',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.DistrictNorth,
        world: true,
        townClock: true,
        presence: 'north',
        locationKey: 'story.party.location.north',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.DistrictSouth,
        world: true,
        presence: 'south',
        locationKey: 'story.party.location.south',
        hubMenu: true,
        escOpensMenu: true,
    },
    /**
     * The Stadium (doc 26 §10.4/§10.6).
     *
     * `world: true` since 2026-09-21, and the three things that follow from it
     * are the whole of the club's multiplayer (owner: "players aren't able to
     * see each other in there … their body remains in the hub world while they
     * are in the dance floor"):
     *
     * - a peer who walks in now says `location: 'club'`, which is what takes
     *   their body OUT of the Guild Grounds. Before this tag existed the club
     *   simply never announced a departure, so every other client kept drawing
     *   the last outdoor position it had been told about — a corpse on the lawn;
     * - `peersIn('club')` is then the guest list the dance floor renders, which
     *   is how two people in the room see each other at all;
     * - and the chat pill, the emote wheel and the sidebar label come with
     *   `world: true`, because all three read this table.
     *
     * The room is PER PARTY, not one shared hall for the world — not by a
     * decision taken here, but because presence rides the party's own Trystero
     * room, so `peersIn` can only ever answer with people you are already
     * playing with. See `ClubScene`'s header for the trade-off.
     */
    {
        key: Scenes.Club,
        world: true,
        presence: 'club',
        locationKey: 'story.party.location.club',
        // Enter is one of the club's three "use it" keys (club.scene.ts), at
        // a walk-up only; away from one it opens chat (EnterClaimService).
        claimsEnter: true,
        hubMenu: true,
        // The doorway leaves; Escape is the menu's here too (2026-12-01).
        escOpensMenu: true,
    },
    /**
     * Spinda's Café (doc 45 §4.1). A world scene for the Stadium's reasons:
     * a peer who walks in says `location: 'restaurant'`, which takes their
     * body off the Guild Grounds and puts it in the dining room, and the
     * Grounds' facade reads the same tag to light its chimney. Enter is left
     * to chat — the kitchen's interact is E / A, never Enter.
     */
    {
        key: Scenes.Restaurant,
        world: true,
        presence: 'restaurant',
        locationKey: 'story.party.location.restaurant',
        hubMenu: true,
        // Between services Escape opens the menu as on every town map.
        // During one it is the solo pause (restaurant.scene.ts), and the
        // scene vetoes the menu then (`hubMenuAllowed`), so one press is
        // never both.
        escOpensMenu: true,
    },
    /**
     * Marowak's Colosseum (doc 64 §7). Phase 1 is a solo run, so it is not a
     * world scene yet: no presence tag, no peers in the stands (phase 4 adds
     * the `colosseum` presence with the party book). No Tab menu either — the
     * betting panels own the keyboard, and Escape leaves between bouts.
     */
    { key: Scenes.Colosseum, world: false },
    /**
     * The Lampkeepers' Guild's hall (R83), down the guild's stairs in the
     * square (doc 87 §3). A town map like the districts: the menu, Escape, the clock and
     * ghosts. Its presence is a `zone` location whose `zoneId` is
     * `guild-hall` (`GUILD_HALL_ZONE_ID`), the region maps' shape, because a
     * presence tag of its own is a `pmd-contracts` change
     * (`WORLD_PRESENCE_LOCATIONS`, which the relay validates). So in Zosma
     * the hall is in no world room, as a region map is, and the party sees
     * whoever is in the hall with them.
     */
    {
        key: Scenes.GuildHall,
        world: true,
        townClock: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    /**
     * The Pelipper Post Office (doc 87 §2), behind the Guild Grounds'
     * Pelipper door: the guild hall's shape for the reason given there. A
     * `zone` location whose `zoneId` is `post-office` (`POST_OFFICE_ZONE_ID`),
     * named on a party card by its `placeKey`.
     */
    {
        key: Scenes.PostOffice,
        world: true,
        townClock: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    /**
     * The region maps (doc 68 §5, `features/town/scenes/region/`). A `zone` location
     * whose `zoneId` is `region:<id>`, so ghosts stay on their own map, and
     * whose `placeKey` names the region on party cards.
     */
    {
        key: Scenes.RegionSaltlight,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.RegionSkyreach,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.RegionHalfturn,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.RegionObservatory,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.RegionHarrowfield,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.RegionLastlight,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },    /** Evensong (doc 71 A4-7c): a story place walked like a region map, `zoneId` `region:evensong`. */
    {
        key: Scenes.RegionEvensong,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    /**
     * The story sets (doc 70 §14.1, `region/story-sets.ts`): region scenes
     * with no region. A `zone` location whose `zoneId` is `set:<id>`, so no
     * world room and no region's ghosts; the menu and Escape as on a region,
     * for a player left standing on one when its scene could not be told.
     * Team Rascal's hideout (A3-3b, A3-4a), then the Temporal Tower summit
     * (A3-2a).
     */
    {
        key: Scenes.SetHideout,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
    {
        key: Scenes.SetTemporalSummit,
        world: true,
        presence: 'zone',
        locationKey: 'story.party.location.zone',
        hubMenu: true,
        escOpensMenu: true,
    },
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

/**
 * True when this scene has its own use for ENTER, so chat must leave the
 * key alone there whenever the scene holds `EnterClaimService`'s claim (see
 * `claimsEnter`). An unknown key — a scene that is not
 * registered at all — reads as "does not claim it", which is the safe
 * answer: chat opening is recoverable, a swallowed keystroke is not.
 */
export function sceneClaimsEnter(key: string): boolean {
    return SCENE_REGISTRY.find(entry => entry.key === key)?.claimsEnter === true;
}

/**
 * True when the Tab / START menu belongs on this scene (see `hubMenu`).
 *
 * An unknown key — a scene that is not registered at all — reads as "no
 * menu", which is the safe answer here and the opposite of the default
 * `sceneClaimsEnter` takes: this one decides whether Tab is SWALLOWED, and
 * a swallowed Tab on an unknown scene is a keyboard trap (WCAG 2.1.2).
 */
export function sceneHasHubMenu(key: string | undefined): boolean {
    return SCENE_REGISTRY.find(entry => entry.key === key)?.hubMenu === true;
}

/**
 * True when Escape, with nothing open, opens the Tab / START menu on this
 * scene (see `escOpensMenu`). An unknown key reads as "no": a scene nobody
 * declared keeps its Escape to itself.
 */
export function sceneHasTownClock(key: string | undefined): boolean {
    return SCENE_REGISTRY.find(entry => entry.key === key)?.townClock === true;
}

export function sceneEscOpensMenu(key: string | undefined): boolean {
    const entry = SCENE_REGISTRY.find(candidate => candidate.key === key);
    return entry?.hubMenu === true && entry.escOpensMenu === true;
}
