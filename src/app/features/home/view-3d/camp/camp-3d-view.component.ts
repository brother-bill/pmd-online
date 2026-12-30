import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    InjectionToken,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    isDevMode,
    output,
    type OnInit,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { PmdSpeechBubbleComponent } from '../../../../shared/components/speech-bubble/pmd-speech-bubble.component';
import { ConnectionHealthService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { environment } from '../../../../../environments/environment';
import { AssetService } from '../../../../core/services/asset.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { GraphicsAutoRun } from '../../../../core/services/graphics/graphics-auto-run';
import { GraphicsSettingsService, type GraphicsStepDown } from '../../../../core/services/graphics/graphics-settings.service';
import { graphicsStepDownNotice } from '../../../../core/services/graphics/graphics-step-down-notice';
import { ScreenNoticeService } from '../../../../core/services/screen-notice/screen-notice.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { Camp3dWalkService, type PlotFacts, type PlotFrame, type PlotSceneSource, type PlotTap } from '../../services/camp-3d-walk.service';
import { GardenService } from '../../services/garden.service';
import { HomeSongService } from '../../services/home-song.service';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { ariaKeyShortcut } from '../../lib/aria-key-shortcut';
import { HomeEditorStore } from '../../services/home-editor.store';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { InputDeviceService } from '../../../../core/services/input/input-device.service';
import { ServerClock } from '../../../../core/services/clock/server-clock.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { View3dCameraToolsComponent, type View3dCameraTool } from '../../ui/view-3d-hint/view-3d-camera-tools.component';
import { pressView3dHudTool, view3dHudTools } from '../../ui/view-3d-hint/view-3d-hud-tools';
import { View3dPhoneService } from '../../services/view-3d-phone.service';
import { View3dPinchHintComponent } from '../../ui/view-3d-hint/view-3d-pinch-hint.component';
import { View3dLabelComponent } from '../../ui/view-3d-hint/view-3d-label.component';
import { CAMP_3D } from '../../config/camp-3d.config';
import { loadCampSeason } from '../../lib/camp-season-load';
import type { CampSeasonSet } from './camp-3d-season';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { getTerrain, type TerrainId } from '../../../../shared/config/terrain-registry';
import { emojiInkSegments, type InkSegment } from '../../../../shared/lib/canvas-text/ink-bounds';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { previewModelRegistry, storedModelPreview } from '../../../../shared/lib/three/model-preview';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import { home3dTriggersFree } from '../home/home-3d-input';
import { camp3dCinematic } from './camp-3d-actors';
import {
    CAMP_3D_CAMERA_COMMANDS,
    Camp3dControls,
    bindCamp3dInput,
    camp3dCameraKeyGate,
    camp3dCameraRoutes,
    camp3dCameraCommand,
    camp3dCameraTools,
} from './camp-3d-input';
import { campTimeAtTime, campTimeBlend, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { Camp3dScene, type Camp3dSceneOptions } from './camp-3d-scene';
import type { CampHeightfield } from './camp-heightfield';
import type { CampCrowns } from './camp-3d-foliage-geometry';
import { campHeightmapUrl, loadCampHeightfield } from './camp-heightmap';
import { campPromptFoot } from '../../lib/camp-hud-focus';
import { ScreenShade, sameEmoteChips, type EmoteChip } from '../home/home-3d-walk-overlay';

/**
 * The GPU and the network, as the view reaches them: the scene on a canvas,
 * and a camp's decoded heightmap. Tokens so a spec hands in a headless scene
 * and a test field; the defaults are the real ones.
 */
export const CAMP_3D_SCENE_FACTORY = new InjectionToken<(canvas: HTMLCanvasElement, options: Camp3dSceneOptions) => Camp3dScene>(
    'CAMP_3D_SCENE_FACTORY',
    { providedIn: 'root', factory: () => (canvas, options) => new Camp3dScene(canvas, options) },
);
/**
 * The bushes' and shrubs' builds (`camp-3d-crowns.ts`): a chunk of their own,
 * asked for beside the heightmap, so the view's chunk stays under
 * `CAMP_3D.maxGzipBytes`. A token so a spec hands in the module itself.
 */
export const CAMP_3D_CROWNS = new InjectionToken<() => Promise<CampCrowns>>(
    'CAMP_3D_CROWNS',
    { providedIn: 'root', factory: () => () => import('./camp-3d-crowns').then(chunk => chunk.CAMP_CROWNS) },
);
export const CAMP_3D_HEIGHTFIELD = new InjectionToken<(terrain: TerrainId) => Promise<CampHeightfield>>(
    'CAMP_3D_HEIGHTFIELD',
    { providedIn: 'root', factory: () => terrain => loadCampHeightfield(campHeightmapUrl(terrain)) },
);

/** A chat line floated over its speaker, split into runs for the ink rule. */
interface ChatChip {
    speaker: string;
    text: string;
    runs: readonly InkSegment[];
    x: number;
    y: number;
}

/** The keys the walk itself answers to on this canvas, beside the camera's: the plot's directions and W/A/S/D. */
const WALK_KEY_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_RIGHT,
];

/**
 * The camp's 3D view (ticket #3303, B3D-10): the outdoor plot drawn by
 * `Camp3dScene`, mounted IN PLACE in `#game-container` under the HUD — It
 * lives in
 * the lazy `features/home/view-3d/camp` chunk behind `Camp3dWalkHostComponent`'s one
 * @defer.
 *
 * The plot SCENE stays the one authority: it keeps simulating headless
 * (`PhaserLoopPark.simulate`, its canvas hidden and never destroyed), so the
 * walker, the colliders, the walk-up prompt, `E`, the pickups and the party
 * are exactly the 2D camp's, heard on Phaser's own keys and pad. This view
 * draws the plot's frame (`Camp3dWalkService.plotFrame`) once per animation
 * frame and adds only the camera (`Camp3dControls`).
 *
 * The prompt and the chat lines are DOM chips projected over the canvas
 * from the frame, `aria-hidden`: the 2D text has no live region either, the
 * chat log already reads the lines, and the canvas's name says the prompt.
 * The prompt is `app-view-3d-label`, the room's too: a HUD panel with the
 * key drawn for the player's device. The camp has one signpost, the road
 * sign, and no sign words float over the camp.
 *
 * A story plays here as it does in 2D (B3D-12): the plot's `CutsceneStage`
 * cast is in the frame and the scene draws it, and while the director's
 * camera has stopped following the walker the stage-set camera is handed
 * its centre (`StageSetCamera.cinematic`), and handed back (`release`) the
 * frame the follow resumes. Reduced motion snaps both, as it snaps every
 * ease of that camera. No prompt chip is shown while a story is on.
 *
 * Accessibility: the canvas is an `img`, named by the camp and where the
 * leader stands, in squares, with the current prompt; it is described by
 * one short line of keys, carries `aria-keyshortcuts` from the bindings,
 * and is not focusable at all: the walk's keys are heard on the window, so
 * focus stays where the player had it and the view traps nothing. Every camera gesture has a named button.
 *
 * On a phone (`View3dPhoneService`: a touch screen, or a window as narrow
 * as one) the walk's buttons are ONE row (owner 2026-11-23: "UI buttons
 * take up too much space"; 2026-11-30: the two-column panel "takes up too
 * much height", and the toolbar should scroll sideways rather than stack):
 * rotate left and right, zoom in and out as one control, recenter and
 * Decorate, all icons in 44 px boxes (`VIEW_3D_PHONE_ROW`), with no key
 * text, scrolling sideways where it does not fit, and a pinch icon beside it
 * until the player first pinches. A desktop keeps the full strip, Recenter with its words, and
 * Decorate stays the HUD dock's.
 *
 * On the way out everything is disposed, the context force-lost and Phaser
 * woken BEFORE the view reports itself gone (`Camp3dWalkService.attach`),
 * so a caller awaiting `leavePlot` gets a live 2D camp. A lost context, a
 * failed mount or a throwing frame says so through `lostContext`, which
 * the service turns into the host's alert, storing nothing.
 */
@Component({
    selector: 'app-camp-3d-view',
    imports: [View3dCameraToolsComponent, View3dLabelComponent, View3dPinchHintComponent, PmdSpeechBubbleComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    /*
     * The template's notes, in its order. Kept out of the template string,
     * which the camp chunk's budget measures as shipped text
     * (`camp-3d-chunk.spec.ts`); a production build drops template comments
     * anyway, so this costs the chunk nothing.
     *
     * - The camera buttons. Walking on a phone (owner 2026-11-23, 2026-11-30)
     *   it is the one-row panel: the five camera icons, then Decorate and "2D
     *   view" as icons too (`view3dHudTools`), which the dock then leaves out
     *   (`View3dHudPanelService`); a refused Decorate is described by its
     *   reason, an sr-only line the toolbar draws; a desktop, the full strip.
     *
     * - The 2D Phaser text has no live region. The canvas names the prompt; this
     *   visual twin (aria-hidden) must not announce it again.
     *
     * - A chat line over its speaker, as the 2D camp floats it (doc 23 §2). The
     *   chat log already carries it to assistive tech; this is its visual twin.
     *
     * - A story's emotion glyph over a body, as the 2D camp pops it
     *   (CutsceneDirector.emote). The story box carries the scene's words; this
     *   is the glyph's visual twin.
     *
     * - The plot camera's fade or flash (sleep's fade to black), laid over the
     *   camp as 2D lays it over the plot. Set per frame.
     *
     * - The camera tools wear data-screen-notice-avoid: Auto's step down (#3531)
     *   is said by the one screen notice (ScreenNoticeService, owner 2026-11-30),
     *   which stands clear of them, the chat and the HUD dock.
     */
    template: `
        <div class="stage-corner" [class.touch]="touchDevice()" [class.row]="phoneRow()" data-screen-notice-avoid>
            <app-view-3d-camera-tools class="stage-tools" [label]="t('story.home.view3d.camera.label')"
                [tools]="cameraButtons()" drawn (pressed)="pressTool($event)" [panel]="phoneRow()" />
            @if (touchDevice()) {
                <app-view-3d-pinch-hint />
            }
        </div>
        <canvas
            #canvas
            role="img"
            [attr.aria-keyshortcuts]="keyShortcuts()"
            [attr.aria-label]="description()"
            aria-describedby="camp3d-controls"></canvas>
        @if (promptChip(); as prompt) {
            <app-view-3d-label class="prompt-chip" kind="prompt" [text]="prompt.text" [x]="prompt.x" [y]="prompt.y" />
        }
        @for (line of chatChips(); track line.speaker) {
            <span class="chat-chip" aria-hidden="true" [style.left.px]="line.x" [style.top.px]="line.y"><app-pmd-speech-bubble class="chat-bubble" tone="light">@for (run of line.runs; track $index) {<span [class.ink-shift]="run.shiftEm !== 0" [style.top.em]="run.shiftEm || null">{{ run.text }}</span>}</app-pmd-speech-bubble></span>
        }
        @for (emote of emoteChips(); track $index) {
            <span class="emote-chip" aria-hidden="true" [style.left.px]="emote.x" [style.top.px]="emote.y" [style.color]="emote.color">{{ emote.glyph }}</span>
        }
        <div #shade class="screen-shade" aria-hidden="true"></div>
        @if (building()) {
            <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
        }
        <p id="camp3d-controls" hidden>{{ t('story.home.view3d.camp.controls', controlsParams()) }}</p>
    `,
    /*
     * The styles' notes, in their order, kept out of the styles string for
     * the same reason.
     *
     * - A canvas sibling (ui-scale.config.ts, screen space): nothing scales this
     *   view, so it magnifies ONE font size off --ui-magnification and authors
     *   every other length in em off it. Real px only for the tap-target floor
     *   (2.5.8, 44px) and the ring.
     *
     * - Top left: the HUD dock holds the bottom right, the hub clock the top
     *   right.
     *
     * - The phone row (VIEW_3D_PHONE_ROW, 44px boxes), which sizes itself:
     *   capped at the view's width less its insets, so a row too long for it
     *   scrolls sideways instead of wrapping.
     *
     * - The prompt is app-view-3d-label, which sizes and draws itself.
     *
     * - A speech bubble: the 2D camp's own (`app-pmd-speech-bubble`, light:
     *   navy on cream, well over 4.5:1, box and tail one outline).
     *
     * - An emoji run moved onto the capitals' middle (emojiInkSegments):
     *   relative, so the line box stays put.
     *
     * - A story's glyph: the 2D director's colour on its dark stroke (#20242c),
     *   bigger than a line of chat.
     *
     * - Over the canvas and its chips, under the camera tools (z-index 3), as
     *   2D's fade is under the HUD.
     *
     * - The corner and the notice stand inside the screen's safe area
     *   (`--view3d-safe-*`, the notch and the home indicator, which the walk
     *   host publishes).
     */
    // .chat-chip hangs from the head point by its bottom, the bubble's tail included (said here: a comment in the template ships).
    styles: [`
        :host { position: relative; display: block; min-width: 0; min-height: 0; overflow: hidden; background: #0a0c14; font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif); }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        .stage-corner { position: absolute; top: calc(0.65em + var(--view3d-safe-top, 0px)); left: calc(0.65em + var(--view3d-safe-left, 0px)); z-index: 3; max-width: 66%; display: flex; align-items: center; gap: 0.4em; }
        .stage-corner:is(.touch, .row) { top: calc(0.4em + var(--view3d-safe-top, 0px)); left: calc(0.4em + var(--view3d-safe-left, 0px)); align-items: flex-start; }
        .stage-corner.touch { max-width: none; --view3d-tool-min: 32px; }
        .stage-corner.row { max-width: calc(100% - 0.8em - var(--view3d-safe-left, 0px) - var(--view3d-safe-right, 0px)); }
        .chat-chip { position: absolute; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); pointer-events: none; max-width: 40%; }
        .chat-bubble { display: block; padding: 0.3em 0.65em; color: #1d1f3e; overflow-wrap: anywhere; text-align: center; }
        .chat-chip .ink-shift { position: relative; }
        .emote-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 1.6em; line-height: 1; text-shadow: 0.08em 0 #20242c, -0.08em 0 #20242c, 0 0.08em #20242c, 0 -0.08em #20242c; }
        .screen-shade { position: absolute; inset: 0; z-index: 2; pointer-events: none; opacity: 0; background: #000; }
        .status { position: absolute; inset: 0; margin: 0; display: grid; place-content: center; color: #fff; pointer-events: none; }
    `],
})
export class Camp3dViewComponent implements OnInit {
    /** The device lost the context, the camp could not be built, or a frame threw: back to 2D, the service's alert, nothing stored. */
    readonly lostContext = output<void>();
    /** The camp is built and drawing: its host may offer the one-time 2D hint. */
    readonly ready = output<void>();

    private readonly walk = inject(Camp3dWalkService);
    /** Decorate, as the house's store offers it (`HomeEditorStore.entry`). */
    private readonly home = inject(HomeEditorStore);
    private readonly assets = inject(AssetService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly input = inject(InputDeviceService);
    private readonly sheets = inject(SheetLoaderService);
    /** The 2D plot's particle manifest: a watering's drops and splash play its sheets. */
    private readonly particles = inject(ParticleLoaderService);
    private readonly garden = inject(GardenService);
    private readonly scenes = inject(SceneService);
    private readonly trans = inject(TranslationService);
    private readonly ui = inject(UiSettingsService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly clock = inject(ServerClock);
    private readonly townLighting = inject(TownLightingService);
    private readonly connectionHealth = inject(ConnectionHealthService, { optional: true });
    private readonly createScene = inject(CAMP_3D_SCENE_FACTORY);
    private readonly loadField = inject(CAMP_3D_HEIGHTFIELD);
    private readonly loadCrowns = inject(CAMP_3D_CROWNS);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    /** A phone or tablet: the compact strip, pinch to zoom. */
    protected readonly touchDevice = inject(TouchDeviceService).isTouchDevice;
    protected readonly touchPrefs = inject(View3dTouchService);
    private readonly injector = inject(Injector);
    private readonly hudPanel = inject(View3dHudPanelService);
    private readonly songs = inject(HomeSongService);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    /** The plot camera's fade over the camp (`PlotFrame.shade`), written straight to its style each frame. */
    private readonly shade = viewChild.required<ElementRef<HTMLElement>>('shade');
    private readonly shadeLook = new ScreenShade();
    private readonly park = new PhaserLoopPark();
    private readonly autoRun = new GraphicsAutoRun(this.graphics, step => this.onAutoStepDown(step));
    private scene: Camp3dScene | null = null;
    /** The camp's ground, once loaded: where the director's camera centre lands. */
    private field: CampHeightfield | null = null;
    private controls: Camp3dControls | null = null;
    private destroyed = false;
    private interrupted = false;
    /** The last `framed` call's time, ms, for the controls' step. */
    private lastStepMs = 0;
    /** When the time of day was last read off the town's clock, ms. */
    private timeCheckedMs = -Infinity;

    /** The camp's facts, read once as the view starts (`ngOnInit`): what the scene builds and the canvas is named after. */
    private facts: PlotFacts | null = null;
    /** Undoes the walk's `attach()` (walk mode) and the camera's page-owner registration (editor mode). */
    private detach = (): void => undefined;


    /** True until the camp is built and drawing. */
    protected readonly building = signal(true);
    /** Set only when its text or its whole-px spot moves: a new value is a change-detection pass. */
    protected readonly promptChip = signal<{ text: string; x: number; y: number } | null>(null);
    /** Chat lines over their speakers. Set only when one moves or changes. */
    protected readonly chatChips = signal<readonly ChatChip[]>([]);
    /** A story's emotion glyphs over their bodies (`PlotFrame.emotes`). Set only when one moves, comes or goes. */
    protected readonly emoteChips = signal<readonly EmoteChip[]>([]);
    /** The chips' font, read once: what an emoji run's shift is measured in. */
    private chipFontFamily: string | null = null;
    private readonly walkPosition = signal('');
    /** What `walkPosition` was last worded from, so a still frame does not word it again. */
    private walkSaid: { x: number; y: number; prompt: string | null; lang: string } | null = null;

    /** Where Auto's step-down line is said: the one screen notice, clear of the chat and the HUD (owner 2026-11-30). */
    private readonly notices = inject(ScreenNoticeService);

    /** A phone (`View3dPhoneService`): a touch screen, or a window as narrow as one. */
    private readonly phone = inject(View3dPhoneService).isPhone;
    /** The camera buttons as the one icon row, on a phone. */
    protected readonly phoneRow = computed(() => this.phone());

    /**
     * The camera buttons, named, with the key each stands for (the lake's
     * strip is the same table): all five as icons, then Decorate.
     */
    protected readonly cameraButtons = computed((): readonly View3dCameraTool[] => {
        this.bindings.bindings();
        const camera = camp3dCameraTools({
            iconOnly: true,
            name: key => this.t(key),
            keysFor: action => this.bindings.keysFor(action),
        });
        return [...camera, ...this.panelHudTools()];
    });


    /**
     * Decorate (where the house editor's entry shows it at all: refused,
     * described by its reason, where it cannot open), an icon on the
     * phone's row and in words elsewhere, with its key for
     * `aria-keyshortcuts`, then the song at home.
     */
    private panelHudTools(): View3dCameraTool[] {
        return view3dHudTools({
            editor: this.home,
            songs: this.songs,
            prompt: this.phone() ? undefined : this.input,
            name: (key, params) => this.t(key, params),
            shortcut: action => {
                const key = this.bindings.keysFor(action)[0];
                return key ? ariaKeyShortcut(key) : null;
            },
        });
    }

    /**
     * What the canvas answers to, for `aria-keyshortcuts`: the directions
     * and W/A/S/D, then interact, and the camera's — all from the player's bindings, so a remap re-labels it.
     */
    protected readonly keyShortcuts = computed(() => {
        this.bindings.bindings();
        const tokens = [
            ...WALK_KEY_ACTIONS.flatMap(action => this.bindings.keysFor(action)),
            'w', 'a', 's', 'd',
            ...this.bindings.keysFor(INPUT_ACTIONS.HOME_INTERACT),
            ...Object.values(CAMP_3D_CAMERA_COMMANDS).flatMap(action => this.bindings.keysFor(action)),
        ];
        return [...new Set(tokens.map(ariaKeyShortcut))].join(' ');
    });

    /** The short description's keys, in words, from the bindings. */
    protected readonly controlsParams = computed(() => {
        this.bindings.bindings();
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        const first = (action: InputAction) => {
            const key = this.bindings.keysFor(action)[0];
            return key ? keyName(key, t) : this.t('story.controls.none');
        };
        return {
            interact: first(INPUT_ACTIONS.HOME_INTERACT),
            turnLeft: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT),
            turnRight: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT),
        };
    });

    /** The canvas's name: the camp, then where the leader stands and the prompt. Never the camera. */
    protected readonly description = computed(() => {
        const terrain = this.facts ? getTerrain(this.facts.terrainId) : undefined;
        const camp = terrain ? this.t(terrain.nameKey) : this.t('story.home.view3d.none');
        const said = this.t('story.home.view3d.camp.description', { camp });
        const position = this.walkPosition();
        return position ? `${said} ${position}` : said;
    });

    constructor() {
        let unbind = (): void => undefined;
        let observer: ResizeObserver | null = null;
        let uninstallProbe = (): void => undefined;

        // Settings → Video applies live: the store's row and caps, whoever moved them.
        effect(() => {
            const settings = this.graphics.settings();
            untracked(() => this.scene?.setGraphics(settings));
        });
        effect(() => {
            const limits = this.graphics.campLimits();
            untracked(() => this.scene?.setLimits(limits));
        });
        effect(() => {
            const reducedMotion = this.ui.reduceMotion();
            untracked(() => this.scene?.setReducedMotion(reducedMotion));
        });
        // Indoors nothing of the camp is drawn.
        effect(() => {
            const resting = this.walk.resting();
            untracked(() => this.scene?.rest(resting));
        });
        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            void this.mount(canvas).then(mounted => {
                if (!mounted || this.destroyed) return;
                const controls = this.controls;
                if (!controls) return;
                unbind = bindCamp3dInput(canvas, controls, camp3dCameraKeyGate(this.bindings, () => this.driving()));
                observer = new ResizeObserver(() => this.fit(canvas));
                observer.observe(canvas);
                uninstallProbe = this.installProbe();
                this.ready.emit();
            });
        });

        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            unbind();
            observer?.disconnect();
            this.autoRun.stop();
            uninstallProbe();
            this.scene?.dispose();
            this.scene = null;
            this.walk.reportCamera(null);
            this.hudPanel.hold(false);
            this.releasePhaser();
            this.detach();
        });
    }

    /**
     * The view is counted by the walk service from here, and released only
     * once the scene is gone and Phaser is awake (`onDestroy`): `leavePlot`
     * awaits exactly that. The row carries Decorate (owner 2026-12-26), so
     * the dock leaves its own out until the view goes.
     */
    ngOnInit(): void {
        this.facts = this.walk.plotFacts();
        this.detach = this.walk.attach();
        this.hudPanel.hold(true);
    }

    /** Auto stepped down: say so, the first time on this device, as the one screen notice. */
    private onAutoStepDown(step: GraphicsStepDown): void {
        if (step.tell) this.notices.show(graphicsStepDownNotice((key, params) => this.t(key, params), step.preset));
    }

    /** A camera button: one step of the gesture it stands for; Decorate and the song their own. */
    protected pressTool(command: string): void {
        if (pressView3dHudTool(command, { editor: this.home, songs: this.songs })) return;
        const known = camp3dCameraCommand(command);
        if (known) this.controls?.press(known);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * Build the camp while the plot keeps simulating: the heightmap and the
     * garden's day first, then the scene, then Phaser goes headless behind
     * a hidden canvas. False — and the lost context's way out — when there
     * is no camp, no heightmap or no context.
     */
    private async mount(canvas: HTMLCanvasElement): Promise<boolean> {
        const facts = this.facts;
        if (!facts) {
            this.interrupt();
            return false;
        }
        let field: CampHeightfield;
        let gardenDay: string | undefined;
        let crowns: CampCrowns;
        let season: CampSeasonSet | null;
        try {
            [field, gardenDay, crowns, season] = await Promise.all([
                this.loadField(facts.terrainId),
                this.garden.today().catch(() => undefined),
                this.loadCrowns(),
                loadCampSeason(facts.terrainId, this.clock.gameDay(), this.crashReports.reportRejection('camp-3d/season')),
            ]);
        } catch (error) {
            this.crashReports.reportRejection('camp-3d/heightmap')(error);
            this.interrupt();
            return false;
        }
        if (this.destroyed || this.interrupted) return false;
        this.field = field;
        // The facts stay the ones the view opened on; the frame is live.
        const source: PlotSceneSource = { facts: () => facts, frame: () => this.walk.plotFrame() };
        try {
            this.scene = this.createScene(canvas, {
                source,
                field,
                crowns,
                season,
                resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                sheets: key => this.sheets.get('objects', key),
                // A watering's drops and splash: the sheets the 2D plot plays.
                particleSheet: key => this.particles.sheet(key),
                onContextLost: () => this.interrupt(),
                // A throwing frame stopped the loop: report it, then the lost
                // context's way back to 2D, alert and all.
                onFrameError: error => {
                    this.crashReports.reportRejection('camp-3d/frame')(error);
                    this.interrupt();
                },
                framed: () => this.framed(),
                // The hand over a way out, a walk-up or a piece (owner report 2026-12-06).
                pointsAt: (at: PlotTap | null) => this.driving() && this.walk.pointsAt(at),
                reducedMotion: this.ui.reduceMotion(),
                // The first frame waits for what the player stands on and walks into; the set dressing streams in after.
                staged: true,
                // Auto guesses from the new context's GPU before the camp is
                // built, so its first frame, its models' tier and its post
                // chain are the guess's: on a software rasteriser, Low's.
                graphics: gpu => {
                    this.autoRun.begin(gpu);
                    return this.graphics.settings();
                },
                limits: this.graphics.campLimits(),
                timeOfDay: this.timeOfDay(),
                gardenDay,
                models: {
                    // A model's HEAD or download past its bound is a slow edge: the banner's business.
                    onTimeout: (_url, elapsedMs) => this.connectionHealth?.record('timeout', elapsedMs),
                    // The tier manifest, and whatever the 2D camp fetched ahead.
                    manifest: () => this.prefetch.manifest(),
                    prefetched: this.prefetch,
                    // A staged model previewed as shipped (`model-preview.ts`): dev and the e2e build only.
                    registry: season?.registry ?? (isDevMode() || environment.debugHooks ? previewModelRegistry(storedModelPreview()) : undefined),
                },
            });
        } catch (error) {
            console.error('[Camp3D] renderer could not start', error);
            this.interrupt();
            return false;
        }
        // Phaser goes hidden and headless below, so a throw in what is left
        // of the build must give it back: uncaught, it left a frozen camp
        // behind a 3D canvas that never drew (owner 2026-11-19).
        try {
            this.startScene(canvas, this.scene);
        } catch (error) {
            this.crashReports.reportRejection('camp-3d/build')(error);
            this.interrupt();
            return false;
        }
        return true;
    }

    /** The rest of the build once the scene exists: its controls, Phaser handed over, the first size, the loop. */
    private startScene(canvas: HTMLCanvasElement, scene: Camp3dScene): void {
        this.controls = new Camp3dControls(
            scene.stageCamera,
            camp3dCameraRoutes(this.bindings),
            () => this.touchPrefs.markPinchLearned(),
            // A tap stands a sitter up, or walks the leader to what it
            // landed on (owner 2026-11-21): the plot plans the walk.
            (x, y) => {
                if (this.driving()) this.walk.tap(this.scene?.walkPick(this.canvasRect(), x, y) ?? null);
            },
            // The held right button turns the leader to the ground under it, without a step.
            (x, y) => {
                if (!this.driving()) return;
                const at = this.scene?.groundAt(this.canvasRect(), x, y);
                if (at) this.walk.face(at);
            },
        );
        // The first frame counts as drawn (the door's curtain lifts) once the
        // reveal's required set is in (`Camp3dScene.revealReady`): the house
        // and the yard with their models, never their 2D-art stand-ins, the
        // leader's sprite and the programs compiled. The yard and the leader
        // wait within the limit; the house is waited for whatever it takes,
        // as a curtain lifting before it shows a camp with no house. The
        // lawn, the wild flowers and the landscaping stream in after it.
        this.walk.holdFirstFrame(Promise.resolve(), 0, scene.revealReady(HOME_3D_WALK.firstFrameSettleMs));
        // The set dressing streams in once the curtain is off the reveal.
        void this.walk.whenDrawn().then(() => {
            if (this.scene === scene) scene.revealShown();
        });
        // Phaser steps headless (the walker, the ghosts and the prompt keep
        // living) behind a hidden canvas: two WebGL renderers drawing every
        // frame is what a phone cannot afford. The park shows the canvas
        // again on Phaser's first drawn frame, never the stale one.
        this.park.simulate(this.scenes.getCurrentScene()?.game, { hideCanvas: true });
        this.fit(canvas);
        this.lastStepMs = performance.now();
        scene.start();
        this.building.set(false);
    }

    /** A probe's pinned time of day (`camp3d.setTimeOfDay`), for screenshots at one light; null follows the town. */
    private pinnedTime: CampTimeOfDay | null = null;

    /** The town's clock now, as the camp's blend of its three rows (`campTimeAtTime`); a probe's pin is that row whole. */
    private timeOfDay(): CampTimeBlend {
        if (this.pinnedTime) return campTimeBlend(this.pinnedTime);
        return campTimeAtTime(this.townLighting.now(), this.townLighting.profile({}));
    }

    /**
     * After each drawn frame: the camera's input for the next one, the time
     * of day now and then, and the chips and the canvas's name from the
     * plot's frame, where the camera just drew it.
     */
    private framed(): void {
        const scene = this.scene;
        if (!scene) return;
        const now = performance.now();
        const dt = Math.min(0.1, Math.max(0, now - this.lastStepMs) / 1000);
        this.lastStepMs = now;
        this.autoRun.frame(now);
        const driving = this.driving();
        const triggersFree = driving && home3dTriggersFree(this.host.nativeElement.ownerDocument.activeElement);
        this.controls?.step(dt, driving ? activeGamepad() : null, triggersFree);
        if (now - this.timeCheckedMs >= CAMP_3D.timeCheckMs) {
            this.timeCheckedMs = now;
            scene.setTimeOfDay(this.timeOfDay());
        }
        // The walker's keys turn with the camera the screen shows (doc 77 §6,
        // W1), and a camp staged anew keeps its framing (`yard-spot.ts`).
        this.walk.reportCamera(scene.stageCamera, scene);
        const frame = this.walk.plotFrame();
        this.directCamera(scene, frame);
        this.updateFrame(scene, frame);
    }

    /** The canvas's client box, which a pointer's client px are read against. */
    private canvasRect(): DOMRect {
        return this.canvas().nativeElement.getBoundingClientRect();
    }

    /**
     * The director's camera, for the next draw: its centre while it has
     * stopped following the walker, and the player's framing back once it
     * follows again (a release with no cinematic does nothing).
     */
    private directCamera(scene: Camp3dScene, frame: PlotFrame | null): void {
        const goal = this.field ? camp3dCinematic(this.field, frame, CAMP_3D.cinematic) : null;
        if (goal) scene.stageCamera.cinematic(goal);
        else scene.stageCamera.release();
    }

    /** The leader's square and the prompt, in words; the prompt and the chat lines as chips over the canvas. */
    private updateFrame(scene: Camp3dScene, frame: PlotFrame | null): void {
        // No frame (the plot's source gone on the way out): the camera's
        // cover as the plot was left, which is where a fade-out ends (its
        // last step lands as the source goes, `partingFrame`), else the
        // fade held where it stands (`applyFrame`).
        this.shadeLook.applyFrame(this.shade().nativeElement, frame ?? this.walk.partingFrame());
        if (!frame) {
            this.walkSaid = null;
            this.walkPosition.set('');
            this.promptChip.set(null);
            if (this.chatChips().length) this.chatChips.set([]);
            if (this.emoteChips().length) this.emoteChips.set([]);
            return;
        }
        const x = Math.floor(frame.leader.x / CELL_PX) + 1;
        const y = Math.floor(frame.leader.y / CELL_PX) + 1;
        // A story on (its cast on stage, or the director's camera away from
        // the walker) shows no prompt: the 2D walker is not taking input.
        const prompt = frame.stageActors.length || !frame.camera.following ? null : frame.prompt;
        const promptText = prompt?.text ?? null;
        const lang = this.trans.getCurrentLang();
        const said = this.walkSaid;
        if (!said || said.x !== x || said.y !== y || said.prompt !== promptText || said.lang !== lang) {
            this.walkSaid = { x, y, prompt: promptText, lang };
            this.walkPosition.set(this.t('story.home.view3d.walk-position', {
                x, y, prompt: promptText ?? this.t('story.home.view3d.none'),
            }));
        }
        const canvas = this.canvas().nativeElement;
        const width = canvas.clientWidth;
        const height = canvas.clientHeight;
        const at = prompt && scene.plotToCanvas(prompt.x, prompt.y, prompt.lift, width, height);
        if (!prompt || !at) {
            this.promptChip.set(null);
        } else {
            // Whole px: a camera easing to rest moves the point by fractions
            // of one for many frames, and each would be a change-detection pass.
            const head = scene.plotToCanvas(frame.leader.x, frame.leader.y, CAMP_3D.chatHeadWorld, width, height);
            const { x, y } = campPromptFoot(at, head, canvas);
            const chip = this.promptChip();
            if (chip?.text !== prompt.text || chip.x !== x || chip.y !== y) this.promptChip.set({ text: prompt.text, x, y });
        }
        const chips: ChatChip[] = [];
        for (const line of frame.chat) {
            const body = line.speaker === 'self' ? frame.leader : frame.ghosts.find(ghost => ghost.id === line.speaker);
            const spot = body ? scene.plotToCanvas(body.x, body.y, CAMP_3D.chatHeadWorld, width, height) : null;
            if (!spot) continue;
            const known = this.chatChips().find(chip => chip.speaker === line.speaker && chip.text === line.text);
            chips.push({
                speaker: line.speaker,
                text: line.text,
                // The ink rule the 2D bubble keeps (`ink-bounds.ts`): emoji on
                // the capitals' middle. Measured once per line, not per frame.
                runs: known?.runs ?? emojiInkSegments(line.text, this.chipFont()),
                x: Math.round(spot.x),
                y: Math.round(spot.y),
            });
        }
        const current = this.chatChips();
        const same = current.length === chips.length && current.every((chip, i) =>
            chip.speaker === chips[i].speaker && chip.text === chips[i].text && chip.x === chips[i].x && chip.y === chips[i].y);
        if (!same) this.chatChips.set(chips);
        this.updateEmoteChips(scene, frame, width, height);
    }

    /** Each story glyph over its body's head, where the camera drew it this frame, in whole px; one behind the lens has none. */
    private updateEmoteChips(scene: Camp3dScene, frame: PlotFrame, width: number, height: number): void {
        const chips: EmoteChip[] = [];
        for (const emote of frame.emotes ?? []) {
            const at = scene.plotToCanvas(emote.x, emote.y, CAMP_3D.chatHeadWorld, width, height);
            if (at) chips.push({ glyph: emote.glyph, color: emote.color, x: Math.round(at.x), y: Math.round(at.y) });
        }
        const current = this.emoteChips();
        if (!sameEmoteChips(current, chips)) this.emoteChips.set(chips);
    }

    private chipFont(): string {
        this.chipFontFamily ??= getComputedStyle(this.host.nativeElement).fontFamily || 'sans-serif';
        return this.chipFontFamily;
    }

    /**
     * Is the camera the thing input is for — the camp drawing, and nothing
     * raised over it?
     */
    private driving(): boolean {
        if (!this.scene || this.interrupted) return false;
        return !this.dialogs.hasOpenDialogs();
    }

    /** A lost context or a failed mount: free what is left, give the game its loop back, and say so. */
    private interrupt(): void {
        if (this.interrupted) return;
        this.interrupted = true;
        this.autoRun.stop();
        this.scene?.dispose();
        this.scene = null;
        this.building.set(false);
        this.releasePhaser();
        if (!this.destroyed) this.lostContext.emit();
    }

    private releasePhaser(): void {
        this.park.wake();
    }

    private fit(canvas: HTMLCanvasElement): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    /**
     * `__pmdTestApi.camp3d`, where the test API is on: its whole body is the
     * probe's chunk (`installCampProbe` in `camp-3d-probe.ts`, a dynamic
     * import no player fetches), so it costs the camp's chunk nothing
     * (`camp-3d-chunk.spec.ts`; moved 2026-11-25 to pay for the pieces'
     * contact shadows, #4819). It appears once that chunk lands; the
     * returned call takes it down, or stops it going up.
     */
    private installProbe(): () => void {
        if (!(window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi) return () => undefined;
        let uninstall: (() => void) | null = null;
        let gone = false;
        void import('./camp-3d-probe').then(
            chunk => {
                // Its members, private here, are read there by name (`CampProbeView`).
                if (!gone) uninstall = chunk.installCampProbe(this as unknown as Parameters<typeof chunk.installCampProbe>[0]);
            },
            () => undefined,
        );
        return () => {
            gone = true;
            uninstall?.();
        };
    }
}
