/**
 * The world scenes' chunk: the six scenes Play leads to (the square, the
 * Guild Grounds, the Landing, the camp, the quiz and the beach), and through
 * them the district plumbing, the square's cutscenes and the dialogs only a
 * world scene opens.
 *
 * Until 2026-12-18 they were bundled into the game chunk, which put ~1 MB
 * on the boot path that the title screen and the main menu never run (the
 * boot closure had reached 10.5 MiB against its 10 MiB cap,
 * `scripts/boot-js.mjs`). The catalog now fetches this module the first time
 * a door names one of them (`shell/game-scenes.ts`), and the preloader warms
 * it once loading is done, beside the Pokémon dex, so Play finds it in.
 *
 * Nothing else imports these classes by value (`game-scenes.spec.ts`); this
 * file and the catalog's `import()` are the one way in.
 *
 * The dialogs those scenes open by key come with it (`world-dialogs.ts`).
 */
import './world-dialogs';

export { PlotScene } from '../features/home/scenes/plot.scene';
export { BeachIntroScene } from '../features/story/scenes/beach-intro/beach-intro.scene';
export { PersonalityQuizScene } from '../features/story/scenes/personality-quiz/personality-quiz.scene';
export { GuildGroundsScene } from '../features/town/scenes/district/guild-grounds.scene';
export { LandingScene } from '../features/town/scenes/district/landing.scene';
export { HubWorldScene } from '../features/town/scenes/hub-world/hub-world.scene';
