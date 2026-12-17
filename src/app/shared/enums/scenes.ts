export enum Scenes {
    Boot = 'BootScene',
    Preloader = 'PreloaderScene',
    /**
     * The front door (doc 40), between the preloader and the menu on EVERY
     * page load: `Intro` is the 19-second film, `Title` is "Press START".
     * `?title=0` sends the preloader straight to `MainMenu` instead — every
     * e2e spec and probe passes it, which is why those two keys almost never
     * appear in a test transcript.
     */
    Intro = 'IntroScene',
    Title = 'TitleScene',
    MainMenu = 'MainMenuScene',
    PersonalityQuiz = 'PersonalityQuizScene',
    /**
     * Act 1's cold open (doc 15 A1-1): the beach at dusk where the hero
     * wakes and the Partner finds them. Played once, between the quiz (or
     * the menu's Play) and the first arrival in the square.
     */
    BeachIntro = 'BeachIntroScene',
    HubWorld = 'HubWorldScene',
    Dungeon = 'DungeonScene',
    Plot = 'PlotScene',
    Zone = 'ZoneScene',
    HomeRoom = 'HomeRoomScene',
    /**
     * The two town districts (doc 32 §2). Their scenes land with H2/H3; the
     * keys exist from H1 because the scene REGISTRY is what `WORLD_SCENES`,
     * presence and the party sidebar now derive from, and a district that is
     * only half-registered is exactly the drift doc 32 §6 asks H1 to prevent.
     */
    DistrictNorth = 'DistrictNorthScene',
    DistrictSouth = 'DistrictSouthScene',
    /**
     * The Stadium's club floor (doc 26 §10.4) — a one-screen interior, not a
     * walkable map, reached from whichever district ends up holding its door.
     */
    Club = 'ClubScene',
    /**
     * Spinda's Café (doc 45 §4.1) — a generated one-screen room on the
     * district lineage, reached from its door on the Guild Grounds.
     */
    Restaurant = 'RestaurantScene',
    /**
     * Marowak's Colosseum (doc 64): the betting arena, reached from its gate
     * on the Guild Grounds or the dojo dialog's Colosseum tab. Solo in
     * phase 1, so not a world scene yet (no presence tag).
     */
    Colosseum = 'ColosseumScene',
    /**
     * The Lampkeepers' Guild's hall (R83): the room the A1-4 induction is
     * played in, walkable. Reached down the guild's stairs in the square
     * (doc 87 §3), and a district map like any other (`guild-hall.scene.ts`).
     */
    GuildHall = 'GuildHallScene',
    /**
     * The Pelipper Post Office (doc 87 §2): the room behind the Guild
     * Grounds' Pelipper door, where the postmaster and the sorter keep the
     * Trade Post. A district map like the guild hall (`post-office.scene.ts`).
     */
    PostOffice = 'PostOfficeScene',
    /**
     * A developer map preview of a painting with no walkable map of its own
     * (a boss arena's backdrop, a story stage): Dev tools → Maps → Map
     * browser, behind the developer-settings gate. Never reached in play.
     */
    MapPreview = 'MapPreviewScene',
    /**
     * The region maps (doc 68 §5, doc 69 R2): each region's own walkable
     * map, reached from the Dungeon Gate's Visit [region]
     * (`features/town/scenes/region/`). Saltlight is the Sealed Coast's, Skyreach
     * Steps the Spine of the Sky's.
     */
    RegionSaltlight = 'SaltlightScene',
    RegionSkyreach = 'SkyreachStepsScene',
    /** Halfturn, the Riven Hours' ferry village (doc 70 §2). */
    RegionHalfturn = 'HalfturnScene',
    /** The Observatory, the Northern Reach's snow camp (doc 70 §2.1). */
    RegionObservatory = 'ObservatoryScene',
    /** Harrowfield, the Hollow Crown's harvest village (doc 71 §2). */
    RegionHarrowfield = 'HarrowfieldScene',
    /** Lastlight, the World's Edge's lamp at the end of the road (doc 71 §2). */
    RegionLastlight = 'LastlightScene',
    /**
    /**
     * The story sets (doc 70 §14.1): a walkable map for a beat that has no
     * place of its own, told on it when the square hands the beat over
     * (R85) and reached no other way (no Visit on the gate). Team Rascal's
     * hideout behind the old mill, A3-3b's and A3-4a's.
     */
    SetHideout = 'HideoutSetScene',
    /** The top of Temporal Tower at dusk, A3-2a's story set. */
    SetTemporalSummit = 'TemporalSummitScene',
    /**
     * Evensong, the Partner's town after the epilogue (doc 71 A4-7c, §15
     * item 14): a story place, not a `REGIONS` row, walked like a region map.
     */
    RegionEvensong = 'EvensongScene',
}
