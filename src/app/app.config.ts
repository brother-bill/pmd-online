import type { ApplicationConfig } from '@angular/core';
import {
    inject,
    provideAppInitializer,
    provideCheckNoChangesConfig,
    provideZonelessChangeDetection,
} from '@angular/core';
import { provideRouter, withNavigationErrorHandler } from '@angular/router';
import { appRoutes } from './app.routes';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
    API_AVAILABILITY_CONFIG,
    apiAvailabilityInterceptor,
    connectionHealthInterceptor,
    provideApiAvailability,
    provideConnectionHealth,
} from '@singularity/ngx-ui';
import { authInterceptor } from '@singularity/ngx-auth';
import { environment } from '../environments/environment';
import { provideTranslation } from '@singularity/ngx-utils';
import { providePmdSoundFx } from './shell/pmd-sound-fx.provider';
import { provideAmbience } from './core/services/ambience/ambience.providers';
import { provideAudioSettings } from './core/services/audio-settings/audio-settings.providers';
import { provideBuildStampedTranslations } from './shared/providers/build-stamped-translate-loader';
import { provideDocumentLanguage } from './shared/providers/document-language.provider';
import { provideFocusZoomReset } from './shared/providers/focus-zoom-reset.provider';
import { provideViewportScrollPin } from './shared/providers/viewport-scroll-pin.provider';
import { provideGameLanguage } from './shared/providers/game-language.provider';
import { BuildVersionService } from './core/services/build-version/build-version.service';
import { provideOfflineShell } from './core/services/app-update/worker-registration';
import { staleChunkNavigationError } from './core/services/app-update/app-update.service';
import { provideCrashReporting } from './core/services/crash-report/crash-reporting-error-handler';
import { provideTabCrashMarker } from './core/services/crash-report/tab-crash-marker';
import { CONNECTION_STATUS_URL } from './shared/config/connection.config';
import { provideInputGlyphDevice } from './core/services/input/input-glyph-device';
import { provideTouchMenuStick } from './core/services/input/touch-menu-stick';
import { providePmdAuth } from './core/services/auth/pmd-auth.providers';
import { provideTestApiLoader } from './shell/test-api-loader';
import { provideGameScenes } from './shell/game-scenes';
import { provideFigureSnapshot } from './shell/phaser-game/figure-snapshot.provider';
import { providePageLanguage } from './core/services/i18n/page-language';
import { provideUiText } from './core/services/i18n/ui-text';
import { provideMissionPlanAnswers } from './features/multiplayer/services/mission-plan-answer';
import { provideColliderMarkers, provideDevTools } from './features/dev-tools/services/debug-tools.service';
import { provideHandbook } from './features/wiki/services/journal/journal.service';
import { provideSceneLedgerScripts } from './features/town/services/scene-ledger-scripts';
import { provideSceneLedgerStage } from './features/town/services/story-stage/scene-ledger-stage.service';
import { provideFriendsDialog } from './features/home/ui/dialog/home-visit-dialog/home-visit-dialog.component';
import { provideWaresShop } from './features/town/ui/dialog/wares-shop-dialog/provide-wares-shop';
import { provideSquareBoardScenes } from './features/town/lib/board-notice/square-board-scenes';
import { providePierGuildMarks } from './features/town/services/guild-roll/pier-guild-marks';
import { provideStadiumGuildMarks } from './features/town/services/guild-roll/stadium-guild-marks';
import { provideSettingsDialog } from './features/settings/ui/dialog/settings-dialog/settings-dialog.component';
import { provideLocalTeamCard } from './features/settings/services/local-team-card';
import { provideControlsDialog } from './features/settings/ui/dialog/controls-dialog/controls-dialog.component';
import { provideIssueReportDialog } from './features/settings/ui/dialog/issue-report-dialog/issue-report-dialog.component';
import { providePlantingGuideDialog } from './features/home/ui/dialog/planting-guide-dialog/planting-guide-dialog.component';
import { provideMoveReplaceDialog } from './features/dungeon/ui/dialog/move-replace-dialog/move-replace-dialog.component';
import { provideLastRunLogDialog } from './features/dungeon/ui/dialog/dungeon-defeat-dialog/last-run-log-dialog.component';
import { provideLanternDialog } from './features/story/ui/dialog/lantern-dialog/lantern-dialog.component';
import { provideColosseumDailyBoard } from './features/colosseum/services/colosseum-daily-board.service';
import { provideLanternWall } from './features/story/services/lantern-wall.service';
import { provideSceneEditorDialog } from './features/player-stories/ui/dialog/scene-editor-dialog/scene-editor-dialog.component';
import { providePlayerStoryShelf } from './features/player-stories/services/player-story-shelf.lazy';
import { provideArrivalMoves } from './features/dungeon/services/arrival-moves.provider';
import { provideFloorChat } from './features/multiplayer/services/floor-chat';
import { provideGuildRoster } from './features/town/services/guild-roll/guild-roster.provider';
import { provideGuildGateBanner } from './features/town/services/guild-roll/guild-gate-banner';
import { provideGuildNightReport } from './features/town/services/guild-roll/guild-night-report.service';
import { providePartyRoster } from './features/multiplayer/services/party-roster';
import { provideDungeonFishing } from './features/fishing/services/dungeon-fishing.service';
import { provideRunMeal } from './features/restaurant/services/restaurant-records.service';
import { provideCarriedWallet } from './features/dungeon/lib/carried-wallet.provider';
import { provideRunRest } from './core/services/town-ledger/town-records.service';
import { provideCarriedEgg } from './features/town/services/egg.service';
import { providePieceHome } from './features/home/services/prize-home.lazy';
import { provideTradeFurniture } from './features/home/services/trade-furniture.lazy';
import { providePlayedBeats } from './features/story/services/played-beats';
import { provideMinigameVisits } from './core/services/play-numbers/minigame-visits.service';
import { provideRunNotes } from './core/services/play-numbers/play-numbers.service';
import { provideRunInPlay } from './features/dungeon/services/dungeon-run.service';
import { providePlayerNotices } from './features/player-notices/services/player-notices.service';
import { provideAllyOrdersSave } from './features/dungeon/services/ally-orders-save.service';
import { provideWorldRoom } from './features/multiplayer/services/party-session.service';
import { provideHelperBadge } from './features/multiplayer/services/helper-badge.service';
import { provideRhythmParty } from './features/rhythm/services/rhythm-transport';
import { provideGameClock } from './core/services/clock/game-clock';
import { provideNostrClock } from './features/multiplayer/services/nostr-clock';
import { providePartySelf } from './features/multiplayer/services/party-self.service';
import { deviceReportInterceptor } from './core/services/device-report/device-report.interceptor';
import { provideRosterRows } from './core/services/sync/roster-rows/roster-rows.service';
import { provideDeviceReport } from './core/services/device-report/device-report.providers';
import { provideDeviceReportView } from './features/home/services/device-report-view.provider';
import { provideHomeCompany } from './features/home/services/home-company.service';
import { provideHomeVisitorRetry } from './features/home/services/home-visitor-retry.service';
import { provideHome2dOnlyDevice } from './features/home/services/view-2d-only.service';
import { provideNoSnippetOverlayContainer } from './core/services/dialog/no-snippet-overlay-container';
import { provideOnlineUnavailableDialog } from './shared/components/dialog/online-unavailable-dialog/online-unavailable-dialog.component';
import { apiBase, apiConfigured, NO_API_BASE, offlineBuildInterceptor } from './shared/lib/http/online-features';

export const appConfig: ApplicationConfig = {
    providers: [
        // Uncaught throws and unhandled rejections go to the tracker, each
        // distinct message once (CrashReportService.captureUnhandled).
        provideCrashReporting(),
        // A tab the browser killed on screen is reported by the next page in it
        // (Safari's "A problem repeatedly occurred", docs/ios-compat-audit.md, section 7).
        provideTabCrashMarker(),
        provideZonelessChangeDetection(),
        provideCheckNoChangesConfig({
            interval: 2500, // run change detection every
            exhaustive: true, // check all components
        }),
        // A lazy route whose chunk a deploy removed reloads an old tab
        // onto the new build (PMD-ONLINE-7, AppUpdateService.chunkFailed).
        provideRouter(appRoutes, withNavigationErrorHandler(staleChunkNavigationError)),
        // The offline app shell (ngsw-config.json): a returning player boots
        // from local cache even when the CDN is slow. Registered once the app
        // is stable, or after 30s at most, so its prefetch never competes
        // with the boot's own downloads. Production only (environment.spec).
        // Not on a build this device's worker already failed to install
        // (worker-registration.ts): that browser plays from the network.
        provideOfflineShell(environment.serviceWorker),
        // offlineBuildInterceptor first: in the community build (no server) it
        // refuses every API request before anything else sees it, and passes
        // everything through in every other build. Then authInterceptor, so
        // its one refresh-and-retry on a 401 passes through the availability
        // and health interceptors like any request. deviceReportInterceptor
        // after it, so that retry is one more request it may report on.
        provideHttpClient(withInterceptors([
            offlineBuildInterceptor,
            authInterceptor,
            deviceReportInterceptor,
            apiAvailabilityInterceptor,
            connectionHealthInterceptor,
        ])),
        // The account session: ngx-auth's cookies, same-origin (doc 09 §3).
        providePmdAuth(),
        // What a signed-in player plays on (X-PMD-Device on a signed-in /pmd
        // request, deviceReportInterceptor above), and the view it names.
        provideDeviceReport(),
        provideDeviceReportView(),
        provideHome2dOnlyDevice(),
        // The API-down banner's monitor. A build with no server has no API to
        // watch: the config names a base nothing requests, and the monitor
        // never starts (no fetch wrapper, no probe on an `online` event).
        apiConfigured()
            ? provideApiAvailability({ apiBaseUrl: environment.apiBaseUrl, monitorFetch: true })
            : { provide: API_AVAILABILITY_CONFIG, useValue: { apiBaseUrl: NO_API_BASE } },
        // Slow or failing links, not only outages (2026-10-28: an edge that
        // took 5-20s per file left players on the loading screen, told
        // nothing). The API, the game's own files and the asset CDN all
        // count; the banner is ConnectionBannerComponent.
        provideConnectionHealth({
            apiBaseUrl: apiBase(),
            watchOrigins: [environment.assetBaseUrl],
            monitorFetch: true,
            observeResources: true,
            statusUrl: CONNECTION_STATUS_URL,
        }),
        provideTranslation('en'),
        // After provideTranslation, so its loader is the one kept: the packs
        // are fetched under the deploy's build stamp (a cached en.json from
        // the previous deploy rendered new keys raw — playtest 2026-09-27).
        provideBuildStampedTranslations(),
        // en/es/ja, in the language saved in Settings (else the browser's),
        // and bootstrap waits for that pack as it does for English.
        provideGameLanguage(),
        // <html lang> follows the active pack: the dialog heading's
        // fallback-face line box is keyed on :lang() (styles.scss).
        provideDocumentLanguage(),
        provideFocusZoomReset(),
        // The page back at scroll 0 when iOS leaves it scrolled after the keyboard closes.
        provideViewportScrollPin(),
        providePmdSoundFx(),
        // The sea at the Landing and the lake at the pond, at master × music, live, let go at every scene visit start (`AmbienceService`).
        provideAmbience(),
        // The quick mute's other half: silent while the page is hidden, when the player asked for it (`AudioSettingsService.start`).
        provideAudioSettings(),
        // Input glyphs follow the device the player actually used, touch included.
        provideInputGlyphDevice(),
        // One push of the on-screen stick is one menu step, not two.
        provideTouchMenuStick(),
        // The game reads the server's clock (`GAME_CLOCK`); without this it is the device's.
        provideGameClock(),
        // Trystero's Nostr timestamps read that clock too, so a device whose
        // own clock is off can still pair (`setSignalingClock`, doc 52 §8).
        provideNostrClock(),
        // This page's own peer id, known before anything reads it (`PartySessionService.selfId`).
        providePartySelf(),
        // Scenes draw physics bodies while the dev tools say so (`COLLIDER_MARKERS`).
        provideColliderMarkers(),
        // Scenes and menus ask the developer tools through `DEV_TOOLS`.
        provideDevTools(),
        // Scenes and menus open the handbook through `HANDBOOK`.
        provideHandbook(),
        // The Team Log's scene ledger replays from the screenplay (`SCENE_LEDGER_SCRIPTS`).
        provideSceneLedgerScripts(),
        provideSceneLedgerStage(),
        // The board notices staged on the square (doc 70 §10.1, #6490).
        provideSquareBoardScenes(),
        // The Guild by a dancer's name in the Stadium, which the town knows.
        provideStadiumGuildMarks(),
        // And by an angler's name on the shared pier.
        providePierGuildMarks(),
        // Its "Your stories" tab reads the player's own scene packs (`PLAYER_STORY_SHELF`, doc 90 §3).
        providePlayerStoryShelf(),
        // The lantern wall's queue sends the player's lantern after each landed save push (doc 92 §7).
        provideLanternWall(),
        // So does the Daily Card's result, for the friends ranking (doc 64 §16.7).
        provideColosseumDailyBoard(),
        // The visitor setting is sent again until the server has it (doc 22 §6.2).
        provideHomeVisitorRetry(),
        // Every dialog's container carries data-nosnippet: no search snippet
        // quotes a dialog raised during boot (no-snippet-overlay-container.ts).
        provideNoSnippetOverlayContainer(),
        // The dialogs another feature opens by key (`core/dialogs/`) and
        // that may open before the world is loaded, or from code that ships
        // at start-up. The ones only a scene opens come with the scenes'
        // chunk instead (`shell/world-dialogs.ts`), off the start-up path.
        provideFriendsDialog(),
        provideWaresShop(),
        provideSettingsDialog(),
        provideControlsDialog(),
        provideIssueReportDialog(),
        providePlantingGuideDialog(),
        provideMoveReplaceDialog(),
        provideLastRunLogDialog(),
        provideLanternDialog(),
        provideSceneEditorDialog(),
        // What an online-only dialog opens as in the community build (`online-only.ts`).
        provideOnlineUnavailableDialog(),
        // Menus list the live party's members (`PARTY_ROSTER`).
        providePartyRoster(),
        // The dungeon Menu's Chat row opens the live chat (`FLOOR_CHAT`).
        provideFloorChat(),
        // The Guild channel names guildmates from the Guild Roll's roster (`GUILD_ROSTER`).
        provideGuildRoster(),
        // What a dungeon, a café or a home says was done on guild night is told to the server (`GUILD_NIGHT_REPORT`).
        provideGuildNightReport(),
        // The minutes spent with somebody on one plot, which that report counts for a home visit.
        provideHomeCompany(),
        // The Guild's banner at the gate of its home of the week, which the town knows.
        provideGuildGateBanner(),
        // The dialog frame and the save notice read the loaded pack (`UI_TEXT`).
        provideUiText(),
        // The bag menus and quick items follow a language switch while open (`PAGE_LANGUAGE`).
        providePageLanguage(),
        // Arrivals from outside the game get a moveset the dungeon allows (`ARRIVAL_MOVES`).
        provideArrivalMoves(),
        // What a run takes from town: the café meal and a night's sleep (`RUN_MEAL`, `RUN_REST`).
        provideRunMeal(),
        // The wallet a dungeon run can spend from (owner 2026-12-06).
        provideCarriedWallet(),
        provideRunRest(),
        // The Egg a run walks in its bag (`CARRIED_EGG`, doc 91 §2.2).
        provideCarriedEgg(),
        // A cast into a floor's water: the player's rod, the roll and the catch's save (`DUNGEON_FISHING`, doc 27 §2.3).
        provideDungeonFishing(),
        // The save's played beats (`PLAYED_BEATS`): a story descent's dark band, a story emote.
        providePlayedBeats(),
        // Crafted furniture of the art packs goes to the packs' home (`PIECE_HOME`).
        providePieceHome(),
        // Furniture of that home on the trade table (`TRADE_FURNITURE`).
        provideTradeFurniture(),
        // How runs end is noted and sent from town (`RUN_NOTES`).
        provideRunNotes(),
        provideMinigameVisits(),
        // The cloud save's background checkpoint waits out a run in play (`RUN_IN_PLAY`).
        provideRunInPlay(),
        // The roster's changes go up as rows beside the save, on a server that keeps them (`ROSTER_ROWS_SYNC`, doc 96).
        provideRosterRows(),
        // A partner's tactic and switched-off moves, kept in the save between runs.
        provideAllyOrdersSave(),
        // Settings → Account's card reads a guest's team name and leader from the save (`LOCAL_TEAM_CARD`).
        provideLocalTeamCard(),
        // A teammate's mission-plan request is answered from this save (`MISSION_PLAN_ANSWERS`).
        provideMissionPlanAnswers(),
        // Zosma world rooms over the relay (`WORLD_ROOM`).
        provideWorldRoom(),
        // Online play closes for a notice to acknowledge or a ban (`ONLINE_PLAY_GATE`).
        providePlayerNotices(),
        // The owner-granted Helper badge follows the account session (`/pmd/players/me`'s `helper`).
        provideHelperBadge(),
        // Shared Stadium runs play over the party and the world (`RHYTHM_ROOMS`).
        provideRhythmParty(),
        // Every scene a handoff can name, by key (`SceneCatalog`).
        provideGameScenes(),
        // A dialog's picture of a Pokémon in what it wears, drawn by the running game (`FIGURE_SNAPSHOT`).
        provideFigureSnapshot(),
        // The developer gate loads the test API through this; the import is the shell's.
        provideTestApiLoader(),
        // Fired, not awaited: the promise is deliberately NOT returned, so
        // bootstrap never waits on the build stamp for the LABEL. It reads
        // 'dev' until the file lands, or forever if it does not. (The
        // translation loader above does wait on this same fetch, for its
        // cache-busting stamp — bounded by BALANCE.titleSequence.buildStampCapMs.)
        provideAppInitializer(() => {
            void inject(BuildVersionService).load();
        }),
    ],
};
