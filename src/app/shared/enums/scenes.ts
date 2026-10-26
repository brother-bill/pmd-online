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
     * A developer map preview of a painting with no walkable map of its own
     * (a boss arena's backdrop, a story stage): Settings → Developer → Map
     * browser, behind the developer-settings gate. Never reached in play.
     */
    MapPreview = 'MapPreviewScene',
}
