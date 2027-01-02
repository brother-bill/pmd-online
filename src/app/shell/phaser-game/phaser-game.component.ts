import Phaser from 'phaser';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { SparArenaEntryService } from '../../features/multiplayer/services/spar-arena-entry.service';
import { AppUpdateWindowService } from '../app-update/app-update-window.service';
import { PartyInviteService } from '../../features/multiplayer/services/party-invite.service';
import { PartyStoryListener } from '../../features/player-stories/services/party-story-listener';
import { WorldRestartNoticeService } from '../../features/multiplayer/services/world-restart-notice.service';
import { FriendMessagesService } from '../../features/multiplayer/services/friend-messages.service';
import { GuildMessagesService } from '../../features/multiplayer/services/guild-messages.service';
import { GuildNightMeetingsService } from '../../features/town/services/guild-roll/guild-night-meetings.service';
import { GuildNightService } from '../../features/town/services/guild-roll/guild-night.service';
import { OpenRoomConsentService } from '../../features/multiplayer/services/open-room-consent.service';
import { PartyWorldOfferService } from '../../features/multiplayer/services/party-world-offer.service';
import { OlderPageNoticeService } from '../../features/multiplayer/services/older-page-notice.service';
import { TradePromptService } from '../../features/multiplayer/services/trade-prompt.service';
import { PartyRejoinService } from '../../features/multiplayer/services/party-rejoin.service';
import { PartyLinkHealthService } from '../../features/multiplayer/services/party-link-health.service';
import { WorldAvailabilityService } from '../../features/multiplayer/services/world-availability.service';
import type { AfterViewInit, OnDestroy, OnInit, Signal } from '@angular/core';
import {
    ChangeDetectionStrategy,
    Component,
    ElementRef,
    Injector,
    computed,
    effect,
    inject,
    isDevMode,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { BootScene } from '../scenes/boot/boot.scene';
import { SceneCatalog } from '../../core/scenes/scene-catalog';
import { warmDungeonAtIdle } from './dungeon-warmup';
import { whenIdle } from './when-idle';
import { FigureSnapshotHost } from './figure-snapshot.provider';
import { loadCosmeticFit } from '../../shared/lib/sprites/cosmetic-fit';
import { BALANCE } from '../../shared/config/balance.config';
import { PreloaderScene } from '../scenes/preloader/preloader.scene';
import { IntroScene } from '../../features/story/scenes/intro/intro.scene';
import { IntroSkipComponent } from '../../features/story/ui/intro-skip/intro-skip.component';
import { TitleScene } from '../scenes/title/title.scene';
import { CommonModule } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { BaseUiOverlayComponent } from './base-ui/base-ui-overlay.component';
import { SceneService } from '../../core/services/scene/scene.service';
import { map } from 'rxjs/operators';
import { UiOverlayAssetLoaderService } from '../../core/services/ui-overlay-asset-loader/ui-overlay-asset-loader.service';
import { MainMenuScene } from '../scenes/main-menu/main-menu.scene';
import { InjectableService } from '../../core/services/injectable/injectable.service';
import { TranslationService } from '@singularity/ngx-utils';
import { AssetService } from '../../core/services/asset.service';
import { AudioGraphService } from '../../core/services/audio-graph/audio-graph.service';
import { AudioSettingsService } from '../../core/services/audio-settings/audio-settings.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { TouchDeckService } from '../../core/services/touch-device/touch-deck.service';
import { UprightLayoutService } from '../../core/services/touch-device/upright-layout.service';
import { TouchDeviceService } from '../../core/services/touch-device/touch-device.service';
import {
    GAME_HEIGHT,
    NARROW_PORTRAIT_QUERY,
    PORTRAIT_FILL_SCENES,
    gameWidthForBox,
    gameWidthForViewport,
} from '../../core/components/phaser-game/game-aspect';
import { TOUCH_DEVICE_QUERY } from '../../core/services/touch-device/touch-device.service';
import { DungeonMoveWheelComponent } from '../../features/dungeon/ui/hud/dungeon-move-wheel.component';
import { DungeonItemWheelComponent } from '../../features/dungeon/ui/hud/dungeon-item-wheel.component';
import { TouchControlsComponent } from '../../features/dungeon/ui/touch-controls/touch-controls.component';
import { ChatWidgetComponent } from '../../features/multiplayer/ui/chat/chat-widget.component';
import { DebugMenuComponent } from '../../features/dev-tools/ui/debug-menu/debug-menu.component';
import { DebugToolsService } from '../../features/dev-tools/services/debug-tools.service';
import { StoryDevStateService } from '../../core/services/dev-state/story-dev-state.service';
import { environment } from '../../../environments/environment';
import { HudDockComponent } from '../../shared/components/overlays/hud-dock/hud-dock.component';
import { RestaurantCompactHudComponent } from '../../features/restaurant/ui/hud/restaurant-compact-hud.component';
import { EmoteWheelComponent } from '../../features/multiplayer/ui/emote-wheel/emote-wheel.component';
import { PartyRejoinBannerComponent } from '../../features/multiplayer/ui/party-rejoin/party-rejoin-banner.component';
import { PartySceneWaitComponent } from '../../features/multiplayer/ui/scene-wait/party-scene-wait.component';
import { TransferNoticeBannerComponent } from '../../shared/components/overlays/transfer-notice/transfer-notice-banner.component';
import { ChatUnlockNoticeComponent } from '../../features/town/ui/chat-unlock-notice/chat-unlock-notice.component';
import { GiftPromptComponent } from '../../features/town/ui/gift-prompt/gift-prompt.component';
import { PlayerCardComponent } from '../../features/town/ui/player-card/player-card.component';
import { MapPreviewBannerComponent } from '../../features/dev-tools/ui/map-preview/map-preview-banner.component';
import { StoryDevBannerComponent } from '../../features/dev-tools/ui/story-dev/story-dev-banner.component';
import { SceneLedgerStageService } from '../../features/town/services/story-stage/scene-ledger-stage.service';
import { SceneReplayBannerComponent } from '../../features/town/ui/scene-replay/scene-replay-banner.component';
import { GatheringLineComponent } from '../../features/town/ui/gathering-line/gathering-line.component';
import { PondOverlayComponent } from '../../features/fishing/ui/pond/pond-overlay.component';
import { PondOverlayService } from '../../features/fishing/services/pond-overlay.service';
import { PlainRoomNoticeService } from '../../features/home/services/plain-room-notice.service';
import { View3dFallbackNoticeComponent } from '../../features/home/ui/view-3d-hint/view-3d-fallback-notice.component';
import { Camp3dWalkHostComponent } from '../../features/home/ui/camp-3d/camp-3d-walk-host.component';
import { Camp3dWalkService } from '../../features/home/services/camp-3d-walk.service';
import { Colosseum3dHostComponent } from '../../features/colosseum/ui/colosseum-3d-host.component';
import { Colosseum3dViewService } from '../../features/colosseum/services/colosseum-3d-view.service';
import { ScreenNoticeComponent } from '../../shared/components/overlays/screen-notice/screen-notice.component';
import { scopeGameKeyboardCapture } from '../../shared/lib/input/scope-phaser-keyboard';
import { releaseGameLostTouches } from '../../shared/lib/input/release-lost-touches';
import { keepGameClockRealTime } from '../../shared/lib/time/game-clock';
import { keepTweensOffClockSteps } from '../../shared/lib/time/tween-clock';
import { guardBackgroundSfx } from '../../shared/lib/audio/background-sfx';
import { installDevicePixelCanvas } from '../../shared/lib/canvas-text/device-pixel-canvas';
import { installCanvasTint } from '../../shared/lib/rendering/canvas-tint';
import { installOrphanedFrameGuard, orphanedFrameReport } from '../../shared/lib/rendering/orphaned-frames';
import { setCanvasTextScale } from '../../shared/lib/canvas-text/screen-text-size';
import { MENU_BORDER_PATH } from '../../shared/config/menu-border.config';
import { TitleVideoService } from '../../core/services/title-video/title-video.service';
import { CrashReportService } from '../../core/services/crash-report/crash-report.service';
import { SPRITE_FALLBACK_WHERE, provideSpriteFallback, spriteFallbackMessage } from '../../shared/lib/pokemon-sprite/sprite-fallback';
import { IssueReportShortcutComponent } from '../../features/settings/ui/issue-report-shortcut/issue-report-shortcut.component';
import { MuteShortcutComponent } from '../../features/settings/ui/mute-shortcut/mute-shortcut.component';
import { TouchButtonsShortcutComponent } from '../../features/settings/ui/touch-buttons-shortcut/touch-buttons-shortcut.component';
import { PerformanceOverlayComponent } from '../../features/settings/ui/performance-overlay/performance-overlay.component';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { INPUT_ACTIONS } from '../../shared/config/input-bindings.config';
import { ChatService } from '../../features/multiplayer/services/chat.service';
import { HubMenuService } from '../../core/services/town-menu/hub-menu.service';
import { RhythmService } from '../../features/rhythm/services/rhythm.service';
import { DungeonTurnStore } from '../../features/dungeon/lib/turn-system/dungeon-turn.store';
import { HudArrangeService } from '../../features/dungeon/services/hud-arrange/hud-arrange.service';
import { BootWatchService } from '../../core/services/boot-watch/boot-watch.service';
import { retireBootSplash } from '../../core/boot/boot-splash';
import { prefersReducedMotion } from '../../shared/lib/motion/reduced-motion';
import { RenderFailurePageComponent } from './render-failure/render-failure-page.component';
import {
    createGameOrFailure,
    describeError,
    gpuFacts,
    guardShaderPrograms,
    guardTextureUploads,
    probeWebGl,
    renderFailureReport,
    shaderFailureReport,
    type RenderFailure,
    type ShaderFailure,
} from './webgl-support';
import { guardGamepadShape } from './gamepad-shape-guard';
import { guardJsonFiles } from './json-file-guard';
import { framebufferFailureReport, guardFramebuffers, type FramebufferFailure } from './webgl-framebuffer-guard';
import {
    guardPrograms,
    guardTextures,
    textureFailureReport,
    type TextureFailure,
} from './webgl-resource-guard';
import { watchLostContext } from './webgl-context-watch';
import { blackPictureReport, rebuildGraphics, watchBlackPicture, type PictureRemedy } from './black-picture-watch';
import { BaseScene } from '../../core/scenes/base/base.scene';
import { FailedRequestsService } from '../../core/services/failed-requests/failed-requests.service';
import { GraphicsSettingsService } from '../../core/services/graphics/graphics-settings.service';
import { gpuLimits } from '../../shared/lib/rendering/gpu-limits';
import { requestSimpleGraphics, takeSimpleGraphicsRequest } from './simple-graphics-request';
import { loopStoppedReport, watchGameLoop } from './game-loop-watch';
import { raiseStoppedLoopCard } from './stopped-loop-card';
import { uncaughtBefore } from '../../core/services/crash-report/recent-errors';
import { DialogService } from '../../core/services/dialog/dialog.service';
import { SceneLoadingService } from '../../core/services/scene/scene-loading.service';
import { webglRendererName } from '../../shared/lib/rendering/software-renderer';

@Component({
    selector: 'app-phaser-game',
    templateUrl: 'phaser-game.component.html',
    styleUrls: ['./phaser-game.component.scss'],
    standalone: true,
    imports: [
        CommonModule,
        BaseUiOverlayComponent,
        TouchControlsComponent,
        DungeonMoveWheelComponent,
        DungeonItemWheelComponent,
        ChatWidgetComponent,
        DebugMenuComponent,
        HudDockComponent,
        RestaurantCompactHudComponent,
        EmoteWheelComponent,
        PartyRejoinBannerComponent,
        PartySceneWaitComponent,
        TransferNoticeBannerComponent,
        ChatUnlockNoticeComponent,
        GiftPromptComponent,
        PlayerCardComponent,
        MapPreviewBannerComponent,
        StoryDevBannerComponent,
        SceneReplayBannerComponent,
        GatheringLineComponent,
        PondOverlayComponent,
        ScreenNoticeComponent,
        View3dFallbackNoticeComponent,
        Camp3dWalkHostComponent,
        Colosseum3dHostComponent,
        IssueReportShortcutComponent,
        MuteShortcutComponent,
        PerformanceOverlayComponent,
        TouchButtonsShortcutComponent,
        IntroSkipComponent,
        RenderFailurePageComponent,
    ],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        '[class.portrait-fill]': 'portraitFill()',
        '[class.upright]': "upright()?.place === 'floor'",
        '[class.upright-row-low]': '!!upright()?.rowLow',
        '[class.upright-grows]': '!!upright()?.grows',
        '[class.touch-deck-hidden]': 'touchDevice.isTouchDevice() && !touchDeck()',
        // Settings, Touch button size and Swap sides: the stylesheet makes the buttons' sizes of the one.
        '[style.--pmd-touch-size]': 'uiSettings.touchButtonSize() / 100',
        '[class.touch-swapped]': 'uiSettings.touchSidesSwapped()',
    },
})
export class PhaserGameComponent implements OnInit, AfterViewInit, OnDestroy {
    protected readonly touchDevice = inject(TouchDeviceService);
    protected readonly pond = inject(PondOverlayService);
    protected readonly plainRoomNotice = inject(PlainRoomNoticeService);
    /** The camp's in-place 3D view and its dock toggle (#3303). */
    protected readonly camp3dWalk = inject(Camp3dWalkService);
    /** colo3d lane: the Colosseum's in-place 3D view, under the HUD. */
    protected readonly colosseum3d = inject(Colosseum3dViewService);
    private readonly injectableService = inject(InjectableService);
    private readonly sceneService = inject(SceneService);
    private readonly translationService = inject(TranslationService);
    private readonly uiOverlayAssetLoaderService = inject(UiOverlayAssetLoaderService);
    private readonly assetService = inject(AssetService);
    private readonly audioSettings = inject(AudioSettingsService);
    private readonly audioGraph = inject(AudioGraphService);
    protected readonly uiSettings = inject(UiSettingsService);
    private readonly titleVideo = inject(TitleVideoService);
    private readonly crashReports = inject(CrashReportService);
    private readonly inputBindings = inject(InputBindingsService);
    private readonly chat = inject(ChatService);
    private readonly hubMenu = inject(HubMenuService);
    private readonly rhythm = inject(RhythmService);
    protected readonly dungeon = inject(DungeonTurnStore);
    protected readonly hudArrange = inject(HudArrangeService);
    private readonly bootWatch = inject(BootWatchService);
    private readonly sceneLoading = inject(SceneLoadingService);
    private readonly dialogs = inject(DialogService);
    private readonly figureSnapshots = inject(FigureSnapshotHost);
    private readonly graphics = inject(GraphicsSettingsService);

    /**
     * Why this browser cannot draw the game with WebGL, while the
     * render-failure page is up instead of it (`webgl-support.ts`); null
     * otherwise, including once the player chose the Canvas renderer.
     */
    protected readonly renderFailure = signal<RenderFailure | null>(null);
    /** The one handled report a session sends for it, whatever the page's later fate. */
    private renderFailureReported = false;

    /** The report shortcut's routes — the Controls screen's, remaps included. */
    protected readonly reportBinding = computed(() =>
        this.inputBindings.bindings()[INPUT_ACTIONS.ISSUE_REPORT],
    );

    /**
     * Whether a surface that is live right now owns the report's pad button.
     * The rhythm game (SELECT leaves it,
     * and every other button is a lane) and the menus each take the whole
     * pad while open. Chat takes only SELECT, and only while its toggle
     * would act, which it declares itself (`selectToggleLive`), so a report
     * remapped off SELECT still works beside the chat pill. Dialogs need no
     * entry: `IssueReportInputService` already refuses over one.
     */
    protected readonly reportPadClaimed = computed(
        () =>
            this.rhythm.active() ||
            this.hubMenu.open() ||
            this.dungeon.groundMenuOpen() ||
            this.dungeon.moveWheelOpen() ||
            this.dungeon.hudFocusActive() ||
            this.chat.emoteWheelOpen() ||
            (this.chat.selectToggleLive() &&
                this.reportBinding().buttons.includes(LibGamepadButton.SELECT)),
    );

    /** The intro film's layer (doc 40 §3) — above the canvas, below nothing. */
    protected readonly introLayer = viewChild<ElementRef<HTMLDivElement>>('introLayer');

    /**
     * The scene up now fills an upright touch screen above the deck
     * (`PORTRAIT_FILL_SCENES`, game-aspect.ts). The host class is all the CSS
     * reads, and only inside its portrait touch query and the narrow upright
     * window's (`NARROW_PORTRAIT_QUERY`), so a desktop window wider than a
     * phone and a phone on its side never notice it.
     */
    /** The touch deck is up (`TouchDeckService.shown`, which everything that makes room for it reads too). */
    protected readonly touchDeck = inject(TouchDeckService).shown;
    private readonly uprightLayout = inject(UprightLayoutService);
    /** How a floor and the town use a phone held upright; null on every other screen. */
    protected readonly upright = this.uprightLayout.plan;

    protected readonly portraitFill = computed(() =>
        PORTRAIT_FILL_SCENES.has(this.sceneService.currentScene()?.scene.key ?? ''),
    );
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly portraitTouch = window.matchMedia(`${TOUCH_DEVICE_QUERY} and (orientation: portrait)`);
    /** A window held upright no wider than a phone: the fill takes the whole window (game-aspect.ts). */
    private readonly narrowPortrait = window.matchMedia(NARROW_PORTRAIT_QUERY);
    /** The portrait fill is on: a fill scene, on a screen whose CSS sizes the canvas box from what is left. */
    private fillsBox(): boolean {
        return (this.portraitFill() && (this.portraitTouch.matches || this.narrowPortrait.matches)) || !!this.upright()?.grows;
    }
    /** Watches the canvas box, which is what the portrait fill sizes the game from. */
    private boxObserver?: ResizeObserver;

    //  https://newdocs.phaser.io/docs/3.70.0/Phaser.Types.Core.GameConfig
    private config: Phaser.Types.Core.GameConfig = {
        parent: 'game-container',
        // WebGL, asked for outright. `probeWebGl` has already said it is
        // there; AUTO would quietly fall back to Canvas instead, which this
        // game supports only as the player's own choice from the
        // render-failure page (`playOnCanvas`).
        type: Phaser.WEBGL,
        // never add zoom to this config. set it on camera in runtime
        scale: {
            width: 1920,
            height: GAME_HEIGHT,
            mode: Phaser.Scale.FIT,
        },
        physics: {
            default: 'arcade',
            arcade: {
                gravity: { y: 0, x: 0 },
                debug: isDevMode(),
            },
        },
        input: {
            gamepad: true,
            keyboard: true,
            mouse: true,
            touch: true,
            // 3 = two simultaneous touch points (pinch zoom) + one spare;
            // Phaser's docs recommend one more than you actually need
            activePointers: 3,
        },
        backgroundColor: '#000000',
        render: {
            antialias: false,
            pixelArt: true,
            roundPixels: true,
        },
    };
    private game?: Phaser.Game;

    readonly uiOverlayReady: Signal<boolean>;

    private readonly devTools = inject(DebugToolsService);
    /**
     * May the Dev tools hub be mounted? Its component is deferred on this
     * (PMD-04, 2026-12-13: a chunk off the boot path), and behind a closed
     * gate it renders nothing and F3 is the browser's, so a player never
     * fetches it. The test is the hub's own asset-gallery gate
     * (`DebugMenuComponent.galleryAllowed`): the gate, or a dev or e2e build,
     * where the gallery opens from `__pmdTestApi` with no flag.
     */
    protected readonly devToolsMountable = computed(
        () => isDevMode() || environment.debugHooks || this.devTools.canUseDevTools(),
    );
    /** The story browser's dev slot is up, over a reload too: its banner's `@defer`. */
    protected readonly storyDevSlot = inject(StoryDevStateService).devSlot;

    constructor() {
        inject(FailedRequestsService).start();
        inject(SparArenaEntryService).start();
        inject(TouchDeckService).start();
        this.uprightLayout.start();
        // Started here, not by whoever asks first: its OTHER job is
        // answering a teammate's "where is the party?", and that question can
        // land at any moment — including before this client has ever opened
        // the banner it also drives.
        inject(PartyRejoinService).start();
        // A party link that stays degraded is reported once per kind per
        // session, with nobody pressing anything (owner 2026-12-02).
        inject(PartyLinkHealthService).start();
        // And Zosma reading "unavailable": a breadcrumb, one report per cause
        // per session, and a re-check that recovers by itself (owner 2026-12-02).
        inject(WorldAvailabilityService).start();
        // The same for Zosma's party invites (doc 50 §7a.2): one can land
        // before this client has opened the world roster that sends them.
        inject(PartyInviteService).start();
        // And Zosma's restart notice: the relay can say it at any moment in town.
        inject(WorldRestartNoticeService).start();
        // And Friends chat (doc 84 §4): a friend's direct message, or a new
        // relay session that wants the friends token again, can come at any
        // moment. Inert while "Friends can message me" is off (the default).
        inject(FriendMessagesService).start();
        // And the Guild channel (doc 102 §4, idea 3), on the same token.
        // Inert while its own switch is off (the default).
        inject(GuildMessagesService).start();
        // And guild night (doc 102 §4, idea 7): it can start wherever a member
        // who said they would come is playing. Inert with no night read.
        inject(GuildNightService).start();
        // And whom the player meets on it (doc 107 §3). Inert with no Guild,
        // or on a server with the reward off.
        inject(GuildNightMeetingsService).start();
        // And the town's "Your party is in Chertan" (doc 50 §7a.2): a party
        // split across two worlds is asked once, in town, whether to move.
        inject(PartyWorldOfferService).start();
        // And for a party room open without the online-play notice accepted
        // (a guest who signed in under one): it is shown at a quiet moment.
        inject(OpenRoomConsentService).start();
        // And for a teammate whose page is on another build, which cannot
        // link to this one: whichever of the two is ours, the player hears it.
        inject(OlderPageNoticeService).start();
        // And for a party member's trade request (doc 54 §6.2). Starting it
        // also makes the trade session's boot call, which rolls the trade
        // ledger forward before gameplay can move a bag stack (TR-2, TR-4).
        inject(TradePromptService).start();
        // And a party member's story (doc 90 §9): an offer can land at any
        // moment, and asks this player whether to watch it.
        inject(PartyStoryListener).start();
        // A scene ledger replay's parked save, left by a reload mid-replay,
        // goes back before the player plays on (`SceneLedgerStageService`).
        inject(SceneLedgerStageService).start();
        // And for a new version that waits: its window goes up in town, at
        // home or on the main menu, never over something a reload would spoil.
        inject(AppUpdateWindowService).start();
        // The dungeon is a lazy chunk: fetch it at idle once the player is
        // past the main menu, so the first door into it (the tutorial) never
        // waits (`warmDungeonAtIdle`).
        this.cancelDungeonWarmup = warmDungeonAtIdle(
            () => this.sceneService.currentScene()?.scene.key,
            inject(SceneCatalog),
            inject(Injector),
        );
        // Where each body's hat and glasses sit, facing by facing
        // (`cosmetic-fit.ts`): a lazy chunk, fetched at the first idle. A
        // worn piece sits on its slot's default seat until it lands and is
        // re-seated the frame it does; a failed fetch leaves the defaults.
        this.cancelCosmeticFit = whenIdle(
            () => void loadCosmeticFit().catch(this.crashReports.reportRejection('cosmetic-fit/load')),
            BALANCE.sceneLoading.prefetchIdleTimeoutMs,
        );
        // Match the game's internal aspect to the VIEWPORT so FIT fills the
        // window edge-to-edge instead of pillarboxing it (no grey side bars
        // — the camera just shows more world horizontally). The DOM HUD
        // sizes its design box from the container (base-ui-overlay), so
        // nothing crops. Viewport, not screen — browser chrome changes the
        // usable aspect, and rotation or a window resize re-runs the math
        // via the resize listener below (setGameSize mid-session). What each
        // device gets, and where the bars come back, is game-aspect.ts.
        const width = gameWidthForViewport(window.innerWidth, window.innerHeight, this.touchDevice.isTouchDevice());
        (this.config.scale as Phaser.Types.Core.ScaleConfig).width = width;
        setGameAspect(width);

        // Every in-game one-shot routes through Phaser's global sound
        // manager — the user's master × sfx gain scales them all here.
        // This one is already iOS-safe and must stay that way: the config
        // below never sets `audio.disableWebAudio`, so Phaser builds a
        // WebAudioSoundManager and `sound.volume` writes ITS master gain
        // node. The music had to be rebuilt on a GainNode for the same
        // reason (AudioGraphService) — `el.volume` is read-only on iOS, so
        // any SFX path that grew its own media element would be deaf to
        // this slider on every iPhone.
        effect(() => {
            const gain = this.audioSettings.sfxGain();
            if (this.game) this.game.sound.volume = gain;
        });
        // Canvas text cannot read --ui-magnification, so the player's text
        // size reaches the speech bubbles here instead: they read it per
        // frame (screen-text-size.ts) and re-raster on the next one.
        effect(() => {
            const textScale = this.uiSettings.scale();
            if (this.game) setCanvasTextScale(this.game, textScale);
        });

        this.uiOverlayAssetLoaderService.loadFont();
        this.uiOverlayAssetLoaderService.loadBorderImage(
            this.assetService.getAssetUrl(MENU_BORDER_PATH),
        );

        // Scene, TRANSLATIONS, FONT, border. The middle two were named the
        // other way round until 2026-09-22 — harmless only because the gate
        // ANDs all four, and exactly the kind of thing that stops being
        // harmless the first time someone reads one of them on its own.
        const translationReady = toSignal(this.translationService.loaded$, { initialValue: false });
        const fontReady = toSignal(this.uiOverlayAssetLoaderService.fontLoaded$, { initialValue: false });
        const borderReady = toSignal(
            this.uiOverlayAssetLoaderService.borderState$.pipe(
                map(s => s.status !== 'loading'), // "true" once attempt is done
            ),
            { initialValue: false },
        );
        this.uiOverlayReady = computed(
            () => !!this.sceneService.currentScene() && translationReady() && fontReady() && borderReady(),
        );

        effect(() => this.reportStalledCard());
        raiseStoppedLoopCard(this.sceneLoading, () => this.dialogs.hasOpenDialogs() || !!this.renderFailure());

        // Into or out of a portrait-fill scene: the box changes shape with the
        // host class, so re-fit once Angular has applied it.
        effect(() => {
            this.portraitFill();
            this.upright();
            untracked(() => requestAnimationFrame(() => this.refit()));
        });
    }

    /**
     * Re-fit the game's internal width to the screen. Normally the viewport's
     * shape (game-aspect.ts); in a portrait-fill scene on an upright touch
     * screen, the canvas box's own, which the CSS sizes to what the deck
     * leaves (in a narrow upright window, to the whole window). The container mirrors the game's ACTUAL width, so a change
     * under the threshold cannot leave FIT a sliver of band.
     */
    private refit(): void {
        if (!this.game) return;
        const box = this.host.nativeElement.querySelector<HTMLElement>('#game-container');
        const fill = this.fillsBox() && !!box && box.clientHeight > 0;
        // Upright on a phone, the picture does not move with the address bar
        const stable = this.uprightLayout.stableScreen();
        const width = fill
            ? gameWidthForBox(box.clientWidth, box.clientHeight)
            : gameWidthForViewport(stable?.width ?? window.innerWidth, stable?.height ?? window.innerHeight, this.touchDevice.isTouchDevice());
        // Measure the box BEFORE resizing. Phaser lays the canvas out against
        // its cached parent size and re-measures only after that, with no
        // second layout, and its periodic check then finds nothing new: the
        // square's first fill on a phone drew a 142x180 canvas in a 390x495
        // box (polish pass 2026-11-22).
        const scale = this.game.scale;
        const boxMoved = scale.getParentBounds();
        // The fill's box is the canvas itself, so it is matched closely; the
        // viewport's shape keeps its old 8 px of slack.
        if (Math.abs(scale.gameSize.width - width) >= (fill ? 2 : 8)) {
            scale.setGameSize(width, GAME_HEIGHT);
        } else if (boxMoved) {
            scale.refresh();
        }
        setGameAspect(this.game.scale.gameSize.width);
    }

    /** Rotation, browser-chrome show-hide and a desktop window resize
     *  change the usable aspect — re-fit the game world so the canvas keeps
     *  filling it. */
    private readonly onViewportResize = () => {
        clearTimeout(this.resizeDebounce);
        this.resizeDebounce = window.setTimeout(() => this.refit(), 150);
    };
    private resizeDebounce = 0;
    private releaseKeyboardScope?: () => void;
    private releaseLostTouches?: () => void;
    private restoreGameClock?: () => void;
    private restoreTweenClock?: () => void;
    private releaseDevicePixels?: () => void;
    private releaseCanvasTint?: () => void;
    private releaseOrphanGuard?: () => void;
    /** Orphaned-frame reports already sent this page, by scene and object type. */
    private readonly orphansReported = new Set<string>();
    private releaseSfxGuard?: () => void;
    private releaseLoopWatch?: () => void;
    private releaseContextWatch?: () => void;
    private releasePictureWatch?: () => void;
    /** What a black picture was already reported for (`blackPictureReport`): each remedy once a page. */
    private readonly blackPictureReported = new Set<PictureRemedy>();
    /** The last visit whose stalled card was reported. */
    private stalledVisitReported?: number;
    private releaseFigureSnapshots?: () => void;
    /** The one stopped-loop report a page sends (`loopStoppedReport`). */
    private loopStopReported = false;
    private releaseTextureGuard?: () => void;
    private releaseShaderGuard?: () => void;
    private releaseFramebufferGuard?: () => void;
    private releaseResourceGuards?: () => void;
    private releaseJsonGuard?: () => void;
    private releaseGamepadGuard?: () => void;
    /** Shader failures already reported this page (`shaderFailureReport`). */
    private readonly shaderFailuresReported = new Set<string>();
    /** Framebuffer failures already reported this page (`framebufferFailureReport`). */
    private readonly framebufferFailuresReported = new Set<string>();
    /** The texture failure already reported this page (`textureFailureReport`). */
    private readonly textureFailuresReported = new Set<string>();
    private readonly cancelDungeonWarmup: () => void;
    private readonly cancelCosmeticFit: () => void;

    ngOnDestroy() {
        this.cancelDungeonWarmup();
        this.cancelCosmeticFit();
        window.removeEventListener('resize', this.onViewportResize);
        this.boxObserver?.disconnect();
        this.releaseGameHooks();
        this.releaseTextureGuard?.();
        this.releaseShaderGuard?.();
        this.releaseFramebufferGuard?.();
        this.releaseResourceGuards?.();
        this.releaseJsonGuard?.();
        this.releaseGamepadGuard?.();
        clearTimeout(this.resizeDebounce);
    }

    /**
     * Undo what `startGame` installed on its game (a prototype patch among
     * them). Not the texture guard: it sits on that game's own renderer, and
     * a game stopped mid-boot still has uploads queued that it must catch.
     */
    private releaseGameHooks(): void {
        for (const release of [
            this.releaseKeyboardScope,
            this.releaseLostTouches,
            this.restoreGameClock,
            this.restoreTweenClock,
            this.releaseDevicePixels,
            this.releaseCanvasTint,
            this.releaseOrphanGuard,
            this.releaseSfxGuard,
            this.releaseLoopWatch,
            this.releaseContextWatch,
            this.releasePictureWatch,
            this.releaseFigureSnapshots,
        ]) {
            release?.();
        }
        this.releaseKeyboardScope = undefined;
        this.releaseLostTouches = undefined;
        this.restoreGameClock = undefined;
        this.restoreTweenClock = undefined;
        this.releaseDevicePixels = undefined;
        this.releaseCanvasTint = undefined;
        this.releaseOrphanGuard = undefined;
        this.releaseSfxGuard = undefined;
        this.releaseLoopWatch = undefined;
        this.releaseContextWatch = undefined;
        this.releasePictureWatch = undefined;
        this.releaseFigureSnapshots = undefined;
    }

    /**
     * The intro film's layer is DECLARED in this component's template (one
     * place to read what sits above the canvas) and OWNED by the service,
     * whose element outlives three Phaser scenes — see TitleVideoService.
     *
     * Attached here rather than in `ngOnInit` because a `viewChild` is not
     * resolved yet at that point. Angular runs this in the same synchronous
     * change-detection pass, and Phaser boots its first scene a frame later
     * (`SceneManager.bootQueue` waits on the game's READY event), so the
     * preloader always finds the host.
     */
    ngAfterViewInit() {
        const layer = this.introLayer()?.nativeElement;
        if (layer) this.titleVideo.attach(layer);
        // The portrait fill's box moves with the deck (a chat composer, the
        // browser's bars), not only with the window: follow the box itself.
        const box = this.host.nativeElement.querySelector<HTMLElement>('#game-container');
        if (box && typeof ResizeObserver !== 'undefined') {
            this.boxObserver = new ResizeObserver(() => {
                if (this.fillsBox()) this.onViewportResize();
            });
            this.boxObserver.observe(box);
        }
    }

    ngOnInit() {
        window.addEventListener('resize', this.onViewportResize);
        // Asked for on the page before this reload (`playOnCanvas`).
        if (takeSimpleGraphicsRequest()) {
            this.startGame(Phaser.CANVAS);
            return;
        }
        // No WebGL, or a browser that will not let a picture into it: the
        // page, not a splash that never lifts (PMD-ONLINE-1M, -1D).
        const failure = probeWebGl(document);
        if (failure) {
            this.showRenderFailure(failure);
            return;
        }
        this.startGame(Phaser.WEBGL);
    }

    /** Try again: a reload, since turning acceleration or a setting on takes one anyway. */
    protected retryRenderer(): void {
        this.bootWatch.reload();
    }

    /**
     * The player's choice from the render-failure page: the game on Phaser's
     * Canvas renderer, which draws without WebGL. Its gaps have fallbacks
     * (`shared/lib/rendering/canvas-renderer.ts` lists them): tint from
     * pre-tinted frames (`installCanvasTint`, below), the Colosseum's crowd
     * on plain sprites, drawn frames for NineSlices, banded gradients, and
     * a district's night as a MULTIPLY overlay. Filters, particle tints and
     * the 3D views (fishing among them, WebGL2 only) stay off.
     *
     * With a game still behind the page (its context lost for good), it
     * starts from a fresh page instead: that session's stores and scenes
     * belong to the WebGL game.
     */
    protected playOnCanvas(): void {
        if (this.game) {
            requestSimpleGraphics();
            this.bootWatch.reload();
            return;
        }
        this.renderFailure.set(null);
        this.startGame(Phaser.CANVAS);
    }

    /**
     * The page, and one handled report with the GPU facts. A game already
     * built (a texture upload refused during its own boot) is stopped: its
     * loop destroys it on the first step, canvas and all.
     */
    private showRenderFailure(failure: RenderFailure): void {
        this.releaseGameHooks();
        const game = this.game;
        this.game = undefined;
        game?.destroy(true);
        this.presentRenderFailure(failure);
    }

    /**
     * The game's WebGL context was lost and has not come back
     * (`watchLostContext`): the same page, over a game that is paused, not
     * destroyed, because a browser can still give the context back.
     */
    private onContextStayedLost(game: Phaser.Game): void {
        if (game !== this.game) return;
        game.pause();
        this.presentRenderFailure({ reason: 'no-webgl', stage: 'lost' });
    }

    /** …and it did: Phaser has rebuilt everything, so the player is back where they were. */
    private onContextRecovered(game: Phaser.Game): void {
        if (game !== this.game) return;
        this.renderFailure.set(null);
        game.resume();
    }

    /** The scene the picture watch asks; none under the loading card, which is meant to be black. */
    private pictureScene(): BaseScene | null {
        const scene = this.sceneService.getCurrentScene();
        return scene instanceof BaseScene && !this.sceneLoading.curtain() ? scene : null;
    }

    private presentRenderFailure(failure: RenderFailure): void {
        // The splash and the slow-boot watch belong to a boot that is over.
        retireBootSplash(document, { reducedMotion: prefersReducedMotion() });
        this.bootWatch.finish();
        this.renderFailure.set(failure);
        if (this.renderFailureReported) return;
        this.renderFailureReported = true;
        const report = renderFailureReport(failure, gpuFacts(document));
        this.crashReports.captureDegradation(report.where, report.message, report.tags);
    }

    /**
     * A texture upload the browser refused (`guardTextureUploads`). While
     * Phaser is still booting, the game cannot start: the page. Once it is
     * running, that one picture stays blank and is reported once; the player
     * plays on rather than losing the game to it.
     */
    private onTextureBlocked(game: Phaser.Game, error: unknown): void {
        // A game already stopped for this: its queued uploads say nothing new.
        if (game !== this.game) return;
        if (!game.isRunning) {
            this.showRenderFailure({ reason: 'blocked', stage: 'texture', error: describeError(error) });
            return;
        }
        this.crashReports.captureDegradation('texture-upload-blocked', 'A texture upload was blocked by the browser', {
            error: describeError(error).slice(0, 200),
        });
    }

    /**
     * The town has been black with nothing to say why (`watchBlackPicture`).
     * The camera is opened again, or the graphics are built afresh at the next
     * step down (Auto's own), and what is still black then gets the
     * render-failure page, whose Try again and simple graphics are the ways
     * out there are. Each step is reported once a page.
     */
    private onBlackPicture(game: Phaser.Game, step: PictureRemedy, blackMs: number): void {
        if (game !== this.game) return;
        const scene = this.sceneService.getCurrentScene();
        if (!this.blackPictureReported.has(step)) {
            this.blackPictureReported.add(step);
            const report = blackPictureReport(step, { blackMs, scene: scene?.scene.key ?? null, gpu: gpuLimits(game.renderer)?.name ?? null });
            this.crashReports.captureDegradation(report.where, report.message, report.tags);
        }
        if (step === 'open-camera') {
            if (scene instanceof BaseScene) scene.reopenPicture();
            return;
        }
        if (step === 'rebuild-graphics') {
            this.graphics.autoStepDown(true);
            rebuildGraphics(game.renderer);
            return;
        }
        game.pause();
        this.presentRenderFailure({ reason: 'no-webgl', stage: 'black' });
    }

    /** A card that stalled is what a player calls a black screen: said once a visit, where nothing else threw. */
    private reportStalledCard(): void {
        const curtain = this.sceneLoading.curtain();
        if (!curtain?.stalled || curtain.canReload || curtain.visit === this.stalledVisitReported) return;
        this.stalledVisitReported = curtain.visit;
        this.crashReports.captureDegradation('scene-loading-stalled', 'A scene did not finish loading', { scene: curtain.target });
    }

    /**
     * Phaser's loop stopped stepping (`watchGameLoop`): a loading curtain
     * down now, or put down later, stalls with Reload instead of waiting on
     * a scene that can never arrive, a scene already up gets the same card
     * (`raiseStoppedLoopCard`), and the page reports it once, with the error
     * thrown just before.
     */
    private onLoopStopped(game: Phaser.Game, stalledMs: number): void {
        if (game !== this.game) return;
        this.sceneLoading.loopStopped();
        if (this.loopStopReported) return;
        this.loopStopReported = true;
        const steppedAt = performance.now() - stalledMs;
        const thrown = uncaughtBefore(this.crashReports.uncaughtErrors(), steppedAt);
        const report = loopStoppedReport({
            stalledMs,
            thrown: thrown && { error: thrown.error, beforeMs: steppedAt - thrown.at },
            scene: this.sceneService.currentScene()?.scene.key,
            curtain: this.sceneLoading.curtain()?.target,
        });
        this.crashReports.captureDegradation(report.where, report.message, report.tags, 'warning', report.extra);
    }

    /** One handled report per program that would not build (`guardShaderPrograms`); the game plays on. */
    private onShaderFailed(game: Phaser.Game, failure: ShaderFailure): void {
        if (game !== this.game) return;
        const gl = (game.renderer as { gl?: WebGLRenderingContext | null } | null)?.gl;
        const report = shaderFailureReport(
            failure,
            failure.contextLost ? null : webglRendererName(gl),
            this.shaderFailuresReported,
        );
        if (report) this.crashReports.captureDegradation(report.where, report.message, report.tags);
    }

    /**
     * A framebuffer Phaser could not build (`guardFramebuffers`,
     * PMD-ONLINE-2W). On a lost context it is rebuilt when the context comes
     * back: reported once, nothing else. On a live one the GPU cannot draw
     * into a texture: while Phaser is still booting, the page with "Play with
     * simple graphics"; once it is running, that one target is drawn without
     * and reported once, and the player plays on.
     */
    private onFramebufferFailed(game: Phaser.Game, failure: FramebufferFailure): void {
        if (game !== this.game) return;
        if (!failure.contextLost && !game.isRunning) {
            this.showRenderFailure({ reason: 'no-webgl', stage: 'framebuffer', error: failure.error });
            return;
        }
        const gl = (game.renderer as { gl?: WebGLRenderingContext | null } | null)?.gl;
        const report = framebufferFailureReport(
            failure,
            failure.contextLost ? null : webglRendererName(gl),
            this.framebufferFailuresReported,
        );
        if (report) this.crashReports.captureDegradation(report.where, report.message, report.tags);
    }

    /**
     * A texture that could not be made on a context going away
     * (`guardTextures`, PMD-ONLINE-H1): Phaser makes it on the restore.
     * Reported once.
     */
    private onTextureFailed(game: Phaser.Game, failure: TextureFailure): void {
        if (game !== this.game) return;
        const report = textureFailureReport(failure, this.textureFailuresReported);
        if (report) this.crashReports.captureDegradation(report.where, report.message, report.tags);
    }

    private startGame(type: number): void {
        // The front door, in the order it happens (doc 40): Boot → Preloader
        // → Intro → Title → MainMenu. Every one of them is DI-constructed so
        // its `inject()` calls resolve; the preloader registers the three it
        // is handed and decides which of them the player actually sees.
        const preloader = this.injectableService.createInjectableClass(PreloaderScene, [
            this.injectableService.createInjectableClass(IntroScene),
            this.injectableService.createInjectableClass(TitleScene),
            this.injectableService.createInjectableClass(MainMenuScene),
        ]);
        this.config.scene = new BootScene(preloader, this.assetService);
        // A JSON file that arrives cut off fails like any other file, with
        // `loaderror`, instead of a SyntaxError nobody answers. Before the
        // game, whose first scene starts loading at once; kept until the
        // component goes, and the last start's undone first.
        this.releaseJsonGuard?.();
        this.releaseJsonGuard = guardJsonFiles(Phaser.Loader?.FileTypes?.JSONFile?.prototype);
        // …and a controller that starts reporting fewer buttons or axes reads
        // them as let go of, instead of a throw that stops the loop
        // (PMD-ONLINE-CR, gamepad-shape-guard.ts). Kept and undone the same.
        this.releaseGamepadGuard?.();
        this.releaseGamepadGuard = guardGamepadShape(Phaser.Input?.Gamepad?.Gamepad);
        const built = createGameOrFailure(() => new Phaser.Game({ ...this.config, type }));
        if ('failure' in built) {
            this.showRenderFailure(built.failure);
            return;
        }
        const game = built.game;
        this.game = game;
        // A dialog's figure pictures are drawn on this game (`FIGURE_SNAPSHOT`)
        this.releaseFigureSnapshots = this.figureSnapshots.attach(game);
        // Phaser's first uploads (its default textures) run from an image's
        // onload after the constructor returns, out of reach of the catch.
        this.releaseTextureGuard = guardTextureUploads(game.renderer, error => this.onTextureBlocked(game, error));
        // …and a shader program the GPU will not build (or that fails on a
        // context the browser just took away) is drawn without, reported
        // once, instead of a throw that stops the loop (PMD-ONLINE-27)
        this.releaseShaderGuard = guardShaderPrograms(game.renderer, failure => this.onShaderFailed(game, failure));
        // …and a framebuffer it cannot build (a filter or render texture made
        // while the context is lost, or a GPU that will not draw into a
        // texture) no longer throws out of the scene that asked for it
        // (PMD-ONLINE-2W). Kept, like the two above, until the component goes:
        // a game stopped mid-boot can still be asked for one.
        if (type === Phaser.WEBGL) {
            this.releaseFramebufferGuard = guardFramebuffers(
                Phaser.Renderer?.WebGL?.Wrappers?.WebGLFramebufferWrapper?.prototype,
                game.renderer,
                failure => this.onFramebufferFailed(game, failure),
            );
            // …nor does a texture or a program, made or rebuilt while the
            // context goes away (PMD-ONLINE-H1, -3M): the restore finishes,
            // and the next one builds what this one could not
            const releaseTextures = guardTextures(
                Phaser.Renderer?.WebGL?.Wrappers?.WebGLTextureWrapper?.prototype,
                game.renderer,
                failure => this.onTextureFailed(game, failure),
            );
            const releasePrograms = guardPrograms(
                Phaser.Renderer?.WebGL?.Wrappers?.WebGLProgramWrapper?.prototype,
                game.renderer,
                failure => this.onShaderFailed(game, failure),
            );
            this.releaseResourceGuards = () => {
                releaseTextures();
                releasePrograms();
            };
            // …and a context that never comes back is said, not left as a
            // frozen picture (webgl-context-watch.ts)
            this.releaseContextWatch = watchLostContext(game, {
                stayedLost: () => this.onContextStayedLost(game),
                recovered: () => this.onContextRecovered(game),
            });
            // …nor a town that is up and draws nothing but black, which no
            // event announces (black-picture-watch.ts)
            this.releasePictureWatch = watchBlackPicture(game, () => this.pictureScene(), {
                remedy: (step, blackMs) => this.onBlackPicture(game, step, blackMs),
            });
            // Asked while the context can still answer, for a later report.
            gpuLimits(game.renderer);
        }
        // The walker's keys (SPACE, arrows, WASD) are captured window-wide
        // the moment a scene builds its player; scope the preventDefault so
        // a focused control keeps its own keyboard behaviour (2.1.1)
        this.releaseKeyboardScope = scopeGameKeyboardCapture(this.game);
        // …and a finger whose touchend never reached Phaser (its target left
        // the page mid-touch, like a move wheel spoke) is let go of, instead
        // of a pointer held down for the rest of the session that reads as a
        // pinch (release-lost-touches.ts)
        this.releaseLostTouches = releaseGameLostTouches(this.game);
        // …and the clock the walker moves on tracks wall time at any frame
        // rate: Phaser clamps its delta to one 60fps frame while the window
        // is unfocused and for its first 120 frames, which below 60fps is a
        // slow-motion switch on the whole simulation (see game-clock.ts)
        this.restoreGameClock = keepGameClockRealTime(this.game);
        // …and its tweens, the one clock Phaser reads off Date.now(), carry on
        // through a backward wall-clock step instead of standing still for
        // its whole length (the boss transition's stripes; see tween-clock.ts)
        this.restoreTweenClock = keepTweensOffClockSteps(this.game, Phaser.Tweens.TweenManager.prototype);
        // …and the canvas's backing store is one pixel per DEVICE pixel, not
        // a 1920x1080 image the browser stretches nearest-neighbour by 1.33
        // or 0.67 — the grain on every world label and bubble (R22). The game
        // size above is untouched; see device-pixel-canvas.ts
        this.releaseDevicePixels = installDevicePixelCanvas(this.game);
        // …and on the Canvas renderer ("Play with simple graphics"), which
        // draws no tint, a tinted sprite is drawn from a tinted copy of its
        // frame: the black shadows and silhouettes, hit flashes, the stairs'
        // and the sides' colors (canvas-tint.ts; a no-op on WebGL)
        this.releaseCanvasTint = installCanvasTint(this.game);
        // …and a texture removed while something still shows one of its
        // frames leaves that object blank, never holding a dead frame that
        // throws inside Phaser's step and stops the game for good (Sentry
        // PMD-ONLINE-M, -N, -31; "frozen in town", dec7). A running scene's
        // loss is still a fault in whatever freed the art: reported once per
        // scene and object type a page, with the object's name, the removal
        // path and the freeing call's stack (orphaned-frames.ts).
        this.releaseOrphanGuard = installOrphanedFrameGuard(this.game, orphan => {
            const report = orphanedFrameReport(orphan);
            if (this.orphansReported.has(report.message)) return;
            this.orphansReported.add(report.message);
            this.crashReports.captureDegradation(report.where, report.message, report.tags, 'warning', report.extra);
        });
        // …and a sprite whose art cannot be drawn falls back (base coat →
        // Substitute → placeholder) through the asset base every other load
        // uses, leaving one warning per distinct failure rather than a throw
        // from inside the walker's frame (owner report 2026-09-30)
        provideSpriteFallback(this.game, {
            resolveUrl: rel => this.assetService.getAssetUrl(rel),
            report: fault =>
                this.crashReports.captureDegradation(SPRITE_FALLBACK_WHERE, spriteFallbackMessage(fault), { ...fault }),
        });
        // The effect above only re-fires on slider changes — apply the
        // persisted gain to the freshly created game once here
        this.game.sound.volume = this.audioSettings.sfxGain();
        // …and a sound asked for while the tab is hidden is dropped rather
        // than queued on a suspended context to burst out, all at once, when
        // the player comes back; an unfocused window on another monitor
        // plays live (owner report 2026-10-27; see background-sfx.ts)
        this.releaseSfxGuard = guardBackgroundSfx(this.game.sound, {
            gain: () => this.audioSettings.sfxGain(),
            onHold: listener => this.audioGraph.onHold(listener),
        });
        setCanvasTextScale(this.game, this.uiSettings.scale());
        // …and a loop that stopped for good (a throw inside Phaser's frame
        // step ends its requestAnimationFrame chain) turns a loading curtain
        // into a stalled card with Reload, rather than one that lifts onto a
        // frozen picture or waits on it forever (#6007, game-loop-watch.ts),
        // and puts that card up over a scene that was already on screen
        this.releaseLoopWatch = watchGameLoop(game, {
            stopped: stalledMs => this.onLoopStopped(game, stalledMs),
            resumed: () => this.sceneLoading.loopResumed(),
        });
        // setTimeout(() => {
        //     this.game?.destroy(true);
        // }, 30000);
    }
}

/** The game's aspect, for the container CSS (and the touch chat dock). */
function setGameAspect(gameWidth: number): void {
    document.documentElement.style.setProperty('--pmd-game-aspect', String(gameWidth / GAME_HEIGHT));
}
