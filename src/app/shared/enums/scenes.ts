export enum Scenes {
    Boot = 'BootScene',
    Preloader = 'PreloaderScene',
    MainMenu = 'MainMenuScene',
    PersonalityQuiz = 'PersonalityQuizScene',
    HubWorld = 'HubWorldScene',
    Dungeon = 'DungeonScene',
    Plot = 'PlotScene',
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
}
