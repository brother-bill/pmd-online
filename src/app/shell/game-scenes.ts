import { Scenes } from '../shared/enums/scenes';
import type { Provider } from '@angular/core';
import { SCENE_SOURCES } from '../core/scenes/scene-catalog';
import type { SceneSources } from '../core/scenes/scene-catalog';
import { PlotScene } from '../features/home/scenes/plot.scene';
import { BeachIntroScene } from '../features/story/scenes/beach-intro/beach-intro.scene';
import { PersonalityQuizScene } from '../features/story/scenes/personality-quiz/personality-quiz.scene';
import { GuildGroundsScene } from '../features/town/scenes/district/guild-grounds.scene';
import { LandingScene } from '../features/town/scenes/district/landing.scene';
import { HubWorldScene } from '../features/town/scenes/hub-world/hub-world.scene';

const region = () => import('../features/town/scenes/region/region.scene');

/**
 * Every scene a handoff can name, by key (`SceneCatalog`).
 *
 * This is the one place that knows which class answers to which key and
 * whether its code ships in the game's own chunk or is fetched at the door.
 * A scene asks for another by key (`BaseScene.transitionTo`); it never
 * imports it.
 *
 * `scene`: in the game chunk, there from the first frame of play.
 * `load`: a chunk of its own, fetched behind the loading curtain the first
 * time the door is used (`BaseScene.transitionToLazy`).
 *
 * Boot, Preloader, Intro, Title and MainMenu are not here: the game host
 * constructs those itself (`PhaserGameComponent.ngOnInit`), before any
 * handoff happens.
 */
export const GAME_SCENES: SceneSources = {
    [Scenes.HubWorld]: { scene: HubWorldScene },
    [Scenes.DistrictNorth]: { scene: GuildGroundsScene },
    [Scenes.DistrictSouth]: { scene: LandingScene },
    [Scenes.Plot]: { scene: PlotScene },
    [Scenes.PersonalityQuiz]: { scene: PersonalityQuizScene },
    [Scenes.BeachIntro]: { scene: BeachIntroScene },

    // The dungeon is its own chunk (#4924: the boot closure was over its
    // cap): the scene, its TurnEngine, the floor and arena builders and the
    // scene-only dialogs. Every door into it is a `transitionToLazy`, and
    // the game host warms the chunk at idle once the first world scene is
    // up (`SceneCatalog.prefetch`), so the tutorial never waits on it.
    [Scenes.Dungeon]: { load: () => import('../features/dungeon/scenes/dungeon.scene').then(m => m.DungeonScene) },
    [Scenes.HomeRoom]: { load: () => import('../features/home/scenes/home-room.scene').then(m => m.HomeRoomScene) },
    [Scenes.Zone]: { load: () => import('../features/town/scenes/zone/zone.scene').then(m => m.ZoneScene) },
    [Scenes.Club]: { load: () => import('../features/rhythm/scenes/club.scene').then(m => m.ClubScene) },
    [Scenes.Restaurant]: { load: () => import('../features/restaurant/scenes/restaurant.scene').then(m => m.RestaurantScene) },
    // The Lampkeepers' Guild's hall (R83), down the guild's stairs in the square.
    [Scenes.GuildHall]: { load: () => import('../features/town/scenes/district/guild-hall.scene').then(m => m.GuildHallScene) },
    // The Pelipper Post Office (doc 87 §2), behind the Guild Grounds' Pelipper door.
    [Scenes.PostOffice]: { load: () => import('../features/town/scenes/district/post-office.scene').then(m => m.PostOfficeScene) },
    [Scenes.Colosseum]: { load: () => import('../features/colosseum/scenes/colosseum.scene').then(m => m.ColosseumScene) },
    [Scenes.MapPreview]: { load: () => import('../features/dev-tools/scenes/backdrop-preview.scene').then(m => m.BackdropPreviewScene) },

    [Scenes.RegionSaltlight]: { load: () => region().then(m => m.SaltlightScene) },
    [Scenes.RegionSkyreach]: { load: () => region().then(m => m.SkyreachStepsScene) },
    [Scenes.RegionHalfturn]: { load: () => region().then(m => m.HalfturnScene) },
    [Scenes.RegionObservatory]: { load: () => region().then(m => m.ObservatoryScene) },
    [Scenes.RegionHarrowfield]: { load: () => region().then(m => m.HarrowfieldScene) },
    [Scenes.RegionLastlight]: { load: () => region().then(m => m.LastlightScene) },
    // The story sets (doc 70 §14.1): in the region chunk, reached only by a story's hand-off.
    [Scenes.SetHideout]: { load: () => region().then(m => m.HideoutSetScene) },
    [Scenes.SetTemporalSummit]: { load: () => region().then(m => m.TemporalSummitScene) },
    [Scenes.RegionEvensong]: { load: () => region().then(m => m.EvensongScene) },
};

/** The game's scenes, for the catalog (`app.config.ts`). */
export function provideGameScenes(): Provider {
    return { provide: SCENE_SOURCES, multi: true, useValue: GAME_SCENES };
}
