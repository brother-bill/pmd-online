import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    InjectionToken,
    afterNextRender,
    computed,
    effect,
    inject,
    isDevMode,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { ConnectionHealthService, LibGameButtonDirective, type LibIconName } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { environment } from '../../../../../environments/environment';
import { AssetService } from '../../../../core/services/asset.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { GraphicsAutoRun } from '../../../../core/services/graphics/graphics-auto-run';
import { GraphicsSettingsService, type GraphicsStepDown } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { Camp3dWalkService, type PlotFacts, type PlotFrame, type PlotSceneSource } from '../../services/camp-3d-walk.service';
import { GardenService } from '../../services/garden.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { View3dCameraToolsComponent, type View3dCameraTool } from '../../ui/view-3d-hint/view-3d-camera-tools.component';
import { View3dPinchHintComponent } from '../../ui/view-3d-hint/view-3d-pinch-hint.component';
import { View3dLabelComponent } from '../../ui/view-3d-hint/view-3d-label.component';
import { documentLabelEmPx, signAimed, signLabelFade } from '../../ui/view-3d-hint/view-3d-label-placement';
import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { getTerrain, type TerrainId } from '../../../../shared/config/terrain-registry';
import { emojiInkSegments, type InkSegment } from '../../../../shared/lib/canvas-text/ink-bounds';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { qualityOfPreset, type GraphicsQuality } from '../../../../shared/lib/graphics/graphics-settings';
import { previewModelRegistry, storedModelPreview } from '../../../../shared/lib/three/model-preview';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import { home3dTriggersFree } from '../home/home-3d-input';
import { camp3dCinematic } from './camp-3d-actors';
import { camp3dLotSigns, CAMP_3D_LOT_SIGN_CHIP_LIFT } from './camp-3d-lot-signs';
import {
    CAMP_3D_CAMERA_COMMANDS,
    Camp3dControls,
    bindCamp3dInput,
    camp3dCameraKeyGate,
    camp3dCameraRoutes,
    type Camp3dCameraCommand,
} from './camp-3d-input';
import { campTimeAtTime, campTimeBlend, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { Camp3dScene, type Camp3dSceneOptions } from './camp-3d-scene';
import type { CampHeightfield } from './camp-heightfield';
import { campHeightmapUrl, loadCampHeightfield } from './camp-heightmap';
import { labelFootY, promptChipFootY } from '../../../../shared/lib/three/prompt-chip';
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
export const CAMP_3D_HEIGHTFIELD = new InjectionToken<(terrain: TerrainId) => Promise<CampHeightfield>>(
    'CAMP_3D_HEIGHTFIELD',
    { providedIn: 'root', factory: () => terrain => loadCampHeightfield(campHeightmapUrl(terrain)) },
);

/** A binding token as `aria-keyshortcuts` spells a key (`'shift+z'` → `Shift+Z`, `arrowup` → `ArrowUp`). */
function ariaKey(token: string): string {
    const names: Readonly<Record<string, string>> = {
        ctrl: 'Control', alt: 'Alt', shift: 'Shift', space: 'Space', enter: 'Enter', escape: 'Escape',
        arrowup: 'ArrowUp', arrowdown: 'ArrowDown', arrowleft: 'ArrowLeft', arrowright: 'ArrowRight',
        backspace: 'Backspace', pageup: 'PageUp', pagedown: 'PageDown',
    };
    return token
        .split('+')
        .map(part => names[part] ?? (part.length === 1 ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1)))
        .join('+');
}

/** A friend-plot slot sign's words, over its top on the canvas, whole CSS px, and how much of them shows (`signLabelFade`). */
interface SignChip {
    readonly slot: number;
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly fade: number;
}

/** A chat line floated over its speaker, split into runs for the ink rule. */
interface ChatChip {
    speaker: string;
    text: string;
    runs: readonly InkSegment[];
    x: number;
    y: number;
}

/** One camera button: its command, its icon and its name's key. Literal keys, for `i18n-keys.spec.ts`. */
interface CameraButton {
    readonly command: Camp3dCameraCommand;
    readonly icon: LibIconName;
    readonly key: string;
}

/**
 * Every camera gesture's button twin (WCAG 2.5.7), in reading order; Recenter
 * last, with its words. On a touch device only the turns are drawn
 * (`TOUCH_COMMANDS`): zoom is a pinch, or the touch deck's L and R (the pad's
 * LT and RT, a single-pointer way in, 2.5.1), and the recentre is dropped
 * (owner 2026-11-06). Keys and the pad keep every command everywhere.
 */
const CAMERA_BUTTONS: readonly CameraButton[] = [
    { command: 'turnLeft', icon: 'rotate_left', key: 'story.home.view3d.camp.turn-left' },
    { command: 'turnRight', icon: 'rotate_right', key: 'story.home.view3d.camp.turn-right' },
    { command: 'zoomIn', icon: 'zoom_in', key: 'story.home.view3d.camera.zoom-in' },
    { command: 'zoomOut', icon: 'zoom_out', key: 'story.home.view3d.camera.zoom-out' },
    { command: 'recentre', icon: 'recenter', key: 'story.home.view3d.recentre' },
];

/** The camera buttons a touch device draws. */
const TOUCH_COMMANDS: ReadonlySet<Camp3dCameraCommand> = new Set(['turnLeft', 'turnRight']);

/** The keys the walk itself answers to on this canvas, beside the camera's: the plot's directions and W/A/S/D. */
const WALK_KEY_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_RIGHT,
];

/**
 * The camp's 3D view (ticket #3303, B3D-10): the outdoor plot drawn by
 * `Camp3dScene`, mounted IN PLACE in `#game-container` under the HUD — the
 * room walk view's shape (`Home3dViewComponent` in walk mode). It lives in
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
 * The prompt and the slot signs are `app-view-3d-label`, the room's too: a
 * HUD panel with the key drawn for the player's device. A sign's words show
 * only while the leader is near it, fading with distance, and step aside
 * while the prompt names it (`signLabelFade`, `signAimed`).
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
 * On a touch device (`TouchDeviceService`, owner 2026-11-06: the five
 * buttons took a quarter of a phone's screen) the strip is compact: the two
 * turns behind a toggle that folds them away (remembered on the device,
 * `View3dTouchService`), with a smaller tap floor, and a pinch icon beside
 * it until the player first pinches. A desktop keeps the full strip.
 *
 * On the way out everything is disposed, the context force-lost and Phaser
 * woken BEFORE the view reports itself gone (`Camp3dWalkService.attach`),
 * so a caller awaiting `leavePlot` gets a live 2D camp. A lost context, a
 * failed mount or a throwing frame says so through `lostContext`, which
 * the service turns into the host's alert, storing nothing.
 */
@Component({
    selector: 'app-camp-3d-view',
    imports: [LibGameButtonDirective, View3dCameraToolsComponent, View3dLabelComponent, View3dPinchHintComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage-corner" [class.touch]="touchDevice()">
            <app-view-3d-camera-tools class="stage-tools" [label]="t('story.home.view3d.camera.label')"
                [tools]="cameraButtons()" (pressed)="pressTool($event)"
                [collapsible]="touchDevice()" [toggleLabel]="t('story.home.view3d.camera.toggle')"
                [collapsed]="touchPrefs.toolsCollapsed()" (collapsedChange)="touchPrefs.setToolsCollapsed($event)" />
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
        @for (sign of signChips(); track sign.slot) {
            <!-- A friend-plot slot's sign, its words over it as the 2D
                 road paints them (doc 76 P4), only while the leader is
                 near and the prompt is not already saying them. The
                 canvas's name reads the prompt; this is the painted words'
                 visual twin, aria-hidden, never read a second time. -->
            <app-view-3d-label class="sign-chip" kind="sign" [text]="sign.text" [x]="sign.x" [y]="sign.y" [fade]="sign.fade" />
        }
        @if (promptChip(); as prompt) {
            <!-- The 2D Phaser text has no live region. The canvas names
                 the prompt; this visual twin (aria-hidden) must not
                 announce it again. -->
            <app-view-3d-label class="prompt-chip" kind="prompt" [text]="prompt.text" [x]="prompt.x" [y]="prompt.y" />
        }
        @for (line of chatChips(); track line.speaker) {
            <!-- A chat line over its speaker, as the 2D camp floats it
                 (doc 23 §2). The chat log already carries it to assistive
                 tech; this is its visual twin. -->
            <span class="chat-chip" aria-hidden="true" [style.left.px]="line.x" [style.top.px]="line.y">@for (run of line.runs; track $index) {<span [class.ink-shift]="run.shiftEm !== 0" [style.top.em]="run.shiftEm || null">{{ run.text }}</span>}</span>
        }
        @for (emote of emoteChips(); track $index) {
            <!-- A story's emotion glyph over a body, as the 2D camp pops it
                 (CutsceneDirector.emote). The story box carries the scene's
                 words; this is the glyph's visual twin. -->
            <span class="emote-chip" aria-hidden="true" [style.left.px]="emote.x" [style.top.px]="emote.y" [style.color]="emote.color">{{ emote.glyph }}</span>
        }
        <!-- The plot camera's fade or flash (sleep's fade to black), laid
             over the camp as 2D lays it over the plot. Set per frame. -->
        <div #shade class="screen-shade" aria-hidden="true"></div>
        @if (building()) {
            <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
        }
        <!-- Auto's step down (#3531), said once on this device. The line's
             region is always in the DOM, so it is announced as it appears;
             its button sits outside it, so the button is not read twice. -->
        <div class="graphics-notice" [class.shown]="stepDownNotice() !== null">
            <p role="status">{{ stepDownText() }}</p>
            @if (stepDownNotice() !== null) {
                <button type="button" libGameBtn variant="secondary" (click)="dismissStepDown()">{{ t('story.settings.video.stepDown.dismiss') }}</button>
            }
        </div>
        <p id="camp3d-controls" hidden>{{ t('story.home.view3d.camp.controls', controlsParams()) }}</p>
    `,
    styles: [`
        /* A canvas sibling (ui-scale.config.ts, screen space): nothing
           scales this view, so it magnifies ONE font size off
           --ui-magnification and authors every other length in em off it.
           Real px only for the tap-target floor (2.5.8, 44px) and the ring. */
        :host { position: relative; display: block; min-width: 0; min-height: 0; overflow: hidden; background: #0a0c14; font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif); }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        /* Top left: the HUD dock holds the bottom right, the hub clock the top right. */
        .stage-corner { position: absolute; top: 0.65em; left: 0.65em; z-index: 3; max-width: 45%; display: flex; align-items: center; gap: 0.4em; }
        /* Touch: a compact strip, a smaller tap floor (still over 2.5.8's 24px), no width cap to wrap it. */
        .stage-corner.touch { top: 0.4em; left: 0.4em; max-width: none; --view3d-tool-min: 32px; }
        /* The prompt and the slot signs are app-view-3d-label, which sizes and draws itself. */
        /* A speech bubble: dark text on white, as the 2D camp draws it (well over 4.5:1). */
        .chat-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; max-width: 40%; padding: 0.3em 0.65em; background: #fff; color: #101722; border: 2px solid #101722; border-radius: 0.5em; overflow-wrap: anywhere; text-align: center; }
        /* An emoji run moved onto the capitals' middle (emojiInkSegments): relative, so the line box stays put. */
        .chat-chip .ink-shift { position: relative; }
        /* A story's glyph: the 2D director's colour on its dark stroke (#20242c), bigger than a line of chat. */
        .emote-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 1.6em; line-height: 1; text-shadow: 0.08em 0 #20242c, -0.08em 0 #20242c, 0 0.08em #20242c, 0 -0.08em #20242c; }
        /* Over the canvas and its chips, under the camera tools and the notice (z-index 3), as 2D's fade is under the HUD. */
        .screen-shade { position: absolute; inset: 0; z-index: 2; pointer-events: none; opacity: 0; background: #000; }
        .status { position: absolute; inset: 0; margin: 0; display: grid; place-content: center; color: #fff; pointer-events: none; }
        /* Bottom left, clear of the HUD dock (bottom right) and the camera buttons (top left). */
        .graphics-notice { position: absolute; left: 0.65em; bottom: 0.65em; z-index: 3; max-width: 45%; display: none; align-items: center; gap: 0.6em; padding: 0.5em 0.8em; background: var(--hud-panel-bg); border: var(--hud-panel-border); color: #fff; }
        .graphics-notice.shown { display: flex; }
        .graphics-notice p { margin: 0; }
        .graphics-notice .lib-game-btn { flex: none; min-width: max(44px, 2.2em); min-height: max(44px, 2.2em); }
    `],
})
export class Camp3dViewComponent {
    /** The device lost the context, the camp could not be built, or a frame threw: back to 2D, the service's alert, nothing stored. */
    readonly lostContext = output<void>();
    /** The camp is built and drawing: its host may offer the one-time 2D hint. */
    readonly ready = output<void>();

    private readonly walk = inject(Camp3dWalkService);
    private readonly assets = inject(AssetService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);
    private readonly bindings = inject(InputBindingsService);
    private readonly sheets = inject(SheetLoaderService);
    /** The 2D plot's particle manifest: a watering's drops and splash play its sheets. */
    private readonly particles = inject(ParticleLoaderService);
    private readonly garden = inject(GardenService);
    private readonly scenes = inject(SceneService);
    private readonly trans = inject(TranslationService);
    private readonly ui = inject(UiSettingsService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly townLighting = inject(TownLightingService);
    private readonly connectionHealth = inject(ConnectionHealthService, { optional: true });
    private readonly createScene = inject(CAMP_3D_SCENE_FACTORY);
    private readonly loadField = inject(CAMP_3D_HEIGHTFIELD);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    /** A phone or tablet: the compact strip, pinch to zoom. */
    protected readonly touchDevice = inject(TouchDeviceService).isTouchDevice;
    protected readonly touchPrefs = inject(View3dTouchService);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    /** The plot camera's fade over the camp (`PlotFrame.shade`), written straight to its style each frame. */
    private readonly shade = viewChild.required<ElementRef<HTMLElement>>('shade');
    private readonly shadeLook = new ScreenShade();
    private readonly park = new PhaserLoopPark();
    private readonly autoRun = new GraphicsAutoRun(this.graphics, step => this.onAutoStepDown(step));
    private restoreCanvas = (): void => undefined;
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

    /** The camp's facts, read once as the view opens: what the scene builds and the canvas is named after. */
    private readonly facts: PlotFacts | null = this.walk.plotFacts();

    /** True until the camp is built and drawing. */
    protected readonly building = signal(true);
    /** Set only when its text or its whole-px spot moves: a new value is a change-detection pass. */
    protected readonly promptChip = signal<{ text: string; x: number; y: number } | null>(null);
    /** Chat lines over their speakers. Set only when one moves or changes. */
    protected readonly chatChips = signal<readonly ChatChip[]>([]);
    /** The friend-plot slot signs' words over them (`camp3dLotSigns`). Set only when one moves, changes, comes or goes. */
    protected readonly signChips = signal<readonly SignChip[]>([]);
    /** A story's emotion glyphs over their bodies (`PlotFrame.emotes`). Set only when one moves, comes or goes. */
    protected readonly emoteChips = signal<readonly EmoteChip[]>([]);
    /** The chips' font, read once: what an emoji run's shift is measured in. */
    private chipFontFamily: string | null = null;
    /** One label em in CSS px, and the canvas size and text size it was read at (`labelEmPx`). */
    private labelEm: { key: string; px: number } | null = null;
    private readonly walkPosition = signal('');
    /** What `walkPosition` was last worded from, so a still frame does not word it again. */
    private walkSaid: { x: number; y: number; prompt: string | null; lang: string } | null = null;

    /** The preset Auto stepped down to, while its once-a-device notice is up. */
    protected readonly stepDownNotice = signal<GraphicsStepDown['preset'] | null>(null);
    /** The notice's line; empty with none, so the always-present status region reads nothing. */
    protected readonly stepDownText = computed(() => {
        const preset = this.stepDownNotice();
        return preset ? this.t('story.settings.video.stepDown.line', { preset: this.t(`story.settings.video.preset.${preset}.name`) }) : '';
    });

    /** The first key of an action, as `aria-keyshortcuts` spells it, or null with none bound. */
    private shortcut(action: InputAction): string | null {
        const key = this.bindings.keysFor(action)[0];
        return key ? ariaKey(key) : null;
    }

    /** The camera buttons, named, with the key each stands for. */
    protected readonly cameraButtons = computed(() => {
        this.bindings.bindings();
        const touch = this.touchDevice();
        return CAMERA_BUTTONS.filter(button => !touch || TOUCH_COMMANDS.has(button.command)).map((button): View3dCameraTool => ({
            command: button.command,
            icon: button.icon,
            name: this.t(button.key),
            shortcut: this.shortcut(CAMP_3D_CAMERA_COMMANDS[button.command]),
            labelled: button.command === 'recentre',
        }));
    });

    /**
     * What the canvas answers to, for `aria-keyshortcuts`: the walk's
     * directions and W/A/S/D, interact, the 2D/3D toggle and the camera's —
     * all from the player's bindings, so a remap re-labels it.
     */
    protected readonly keyShortcuts = computed(() => {
        this.bindings.bindings();
        const tokens = [
            ...WALK_KEY_ACTIONS.flatMap(action => this.bindings.keysFor(action)),
            'w', 'a', 's', 'd',
            ...[INPUT_ACTIONS.HOME_INTERACT, INPUT_ACTIONS.HOME_VIEW_3D].flatMap(action => this.bindings.keysFor(action)),
            ...Object.values(CAMP_3D_CAMERA_COMMANDS).flatMap(action => this.bindings.keysFor(action)),
        ];
        return [...new Set(tokens.map(ariaKey))].join(' ');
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
            view: first(INPUT_ACTIONS.HOME_VIEW_3D),
            turnLeft: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT),
            turnRight: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT),
        };
    });

    /** The canvas's name: the camp, then where the leader stands and the prompt — never the camera. */
    protected readonly description = computed(() => {
        const terrain = this.facts ? getTerrain(this.facts.terrainId) : undefined;
        const camp = terrain ? this.t(terrain.nameKey) : this.t('story.home.view3d.none');
        const said = this.t('story.home.view3d.camp.description', { camp });
        const position = this.walkPosition();
        return position ? `${said} ${position}` : said;
    });

    constructor() {
        // Counted from construction, released only once the scene is gone and
        // Phaser is awake (below): `leavePlot` awaits exactly that.
        const detach = this.walk.attach();
        let unbind = (): void => undefined;
        let observer: ResizeObserver | null = null;
        let uninstallProbe = (): void => undefined;

        // Settings → Video applies live: the store's row and caps, whoever moved them.
        effect(() => {
            const settings = this.graphics.settings();
            untracked(() => this.scene?.setGraphics(settings));
        });
        effect(() => {
            const limits = this.graphics.limits();
            untracked(() => this.scene?.setLimits(limits));
        });
        effect(() => {
            const reducedMotion = this.ui.reduceMotion();
            untracked(() => this.scene?.setReducedMotion(reducedMotion));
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
            this.walk.reportCameraYaw(0);
            this.releasePhaser();
            detach();
        });
    }

    /** The step-down notice's button: it has been read, and it goes. */
    protected dismissStepDown(): void {
        this.stepDownNotice.set(null);
    }

    /** Auto stepped down: say so, the first time on this device. */
    private onAutoStepDown(step: GraphicsStepDown): void {
        if (step.tell) this.stepDownNotice.set(step.preset);
    }

    /** A camera button: one step of the gesture it stands for. */
    protected pressTool(command: string): void {
        const button = CAMERA_BUTTONS.find(candidate => candidate.command === command);
        if (button) this.controls?.press(button.command);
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
        try {
            [field, gardenDay] = await Promise.all([
                this.loadField(facts.terrainId),
                this.garden.today().catch(() => undefined),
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
                reducedMotion: this.ui.reduceMotion(),
                // Auto guesses from the new context's GPU before the camp is
                // built, so its first frame, its models' tier and its post
                // chain are the guess's: on a software rasteriser, Low's.
                graphics: gpu => {
                    this.autoRun.begin(gpu);
                    return this.graphics.settings();
                },
                limits: this.graphics.limits(),
                timeOfDay: this.timeOfDay(),
                gardenDay,
                models: {
                    // A model's HEAD or download past its bound is a slow edge: the banner's business.
                    onTimeout: (_url, elapsedMs) => this.connectionHealth?.record('timeout', elapsedMs),
                    // The tier manifest, and whatever the 2D camp fetched ahead.
                    manifest: () => this.prefetch.manifest(),
                    prefetched: this.prefetch,
                    // A staged model previewed as shipped (`model-preview.ts`): dev and the e2e build only.
                    registry: isDevMode() || environment.debugHooks ? previewModelRegistry(storedModelPreview()) : undefined,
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
            // A tap is the 2D plot's pointerdown (doc 77 §6, W2): the scene stands a sitter up.
            () => {
                if (this.driving()) this.walk.tap();
            },
        );
        // The first frame counts as drawn (the door's curtain lifts) once the
        // house and the yard have their models, never on their 2D-art stand-ins.
        this.walk.holdFirstFrame(scene.propsSettled(), HOME_3D_WALK.firstFrameSettleMs);
        // Phaser steps headless (the walker, the ghosts and the prompt keep
        // living) behind a hidden canvas: two WebGL renderers drawing every
        // frame is what a phone cannot afford.
        const game = this.scenes.getCurrentScene()?.game;
        this.park.simulate(game);
        const phaserCanvas = game?.canvas;
        if (phaserCanvas) {
            const visibility = phaserCanvas.style.visibility;
            phaserCanvas.style.visibility = 'hidden';
            this.restoreCanvas = () => { phaserCanvas.style.visibility = visibility; };
        }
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
        // The walker's keys turn with the camera the screen shows (doc 77 §6, W1).
        this.walk.reportCameraYaw(scene.stageCamera.azimuth);
        const frame = this.walk.plotFrame();
        this.directCamera(scene, frame);
        this.updateFrame(scene, frame);
    }

    /**
     * The director's camera, for the next draw: its centre while it has
     * stopped following the walker, and the player's framing back once it
     * follows again (a release with no cinematic does nothing).
     */
    private directCamera(scene: Camp3dScene, frame: PlotFrame | null): void {
        const goal = this.field ? camp3dCinematic(this.field, frame) : null;
        if (goal) scene.stageCamera.cinematic(goal);
        else scene.stageCamera.release();
    }

    /** The leader's square and the prompt, in words; the prompt and the chat lines as chips over the canvas. */
    private updateFrame(scene: Camp3dScene, frame: PlotFrame | null): void {
        this.shadeLook.apply(this.shade().nativeElement, frame?.shade);
        if (!frame) {
            this.walkSaid = null;
            this.walkPosition.set('');
            this.promptChip.set(null);
            if (this.chatChips().length) this.chatChips.set([]);
            if (this.signChips().length) this.signChips.set([]);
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
        const at = prompt ? scene.plotToCanvas(prompt.x, prompt.y, CAMP_3D.promptLiftWorld, width, height) : null;
        if (!prompt || !at) {
            this.promptChip.set(null);
        } else {
            // Whole px: a camera easing to rest moves the point by fractions
            // of one for many frames, and each would be a change-detection pass.
            const head = scene.plotToCanvas(frame.leader.x, frame.leader.y, CAMP_3D.chatHeadWorld, width, height);
            const chipX = Math.round(at.x);
            const chipY = Math.round(promptChipFootY(at.y, head?.y ?? null));
            const chip = this.promptChip();
            if (chip?.text !== prompt.text || chip.x !== chipX || chip.y !== chipY) this.promptChip.set({ text: prompt.text, x: chipX, y: chipY });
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
        this.updateSignChips(scene, frame, promptText, width, height);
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

    /**
     * Each standing slot sign's words over its top, where the camera drew
     * it this frame, in whole px; a sign behind the lens has none. The label
     * is the frame's, so a slot sold under the open view says so at once.
     */
    private updateSignChips(scene: Camp3dScene, frame: PlotFrame, prompt: string | null, width: number, height: number): void {
        const chips: SignChip[] = [];
        let head: { x: number; y: number } | null | undefined;
        for (const sign of camp3dLotSigns(this.facts, frame)) {
            // Near the leader only, and stepping aside while the prompt names it.
            const cells = Math.hypot(sign.x - frame.leader.x, sign.y - frame.leader.y) / CELL_PX;
            const fade = signAimed(prompt, sign.label) ? 0 : signLabelFade(cells);
            if (fade <= 0) continue;
            const at = scene.plotToCanvas(sign.x, sign.y, CAMP_3D_LOT_SIGN_CHIP_LIFT, width, height);
            if (!at) continue;
            head ??= scene.plotToCanvas(frame.leader.x, frame.leader.y, CAMP_3D.chatHeadWorld, width, height);
            const y = labelFootY(at, head, this.labelEmPx() * HOME_3D_WALK.labelLeaderClearanceEm);
            chips.push({ slot: sign.slot, text: sign.label, x: Math.round(at.x), y: Math.round(y), fade });
        }
        const current = this.signChips();
        const same = current.length === chips.length && current.every((chip, i) =>
            chip.slot === chips[i].slot && chip.text === chips[i].text && chip.x === chips[i].x && chip.y === chips[i].y && chip.fade === chips[i].fade);
        if (!same) this.signChips.set(chips);
    }

    /** One label em, CSS px (`documentLabelEmPx`), read again only when the canvas or the text size changes. */
    private labelEmPx(): number {
        const canvas = this.canvas().nativeElement;
        const key = `${canvas.clientWidth}x${canvas.clientHeight}@${this.ui.scale()}`;
        if (this.labelEm?.key !== key) this.labelEm = { key, px: documentLabelEmPx(this.host.nativeElement.ownerDocument, this.ui.scale()) };
        return this.labelEm.px;
    }

    private chipFont(): string {
        this.chipFontFamily ??= getComputedStyle(this.host.nativeElement).fontFamily || 'sans-serif';
        return this.chipFontFamily;
    }

    /** Is the camera the thing input is for — the camp drawing, and nothing raised over it? */
    private driving(): boolean {
        return !!this.scene && !this.interrupted && !this.dialogs.hasOpenDialogs();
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
        this.restoreCanvas();
        this.restoreCanvas = () => undefined;
    }

    private fit(canvas: HTMLCanvasElement): void {
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    /**
     * `__pmdTestApi.camp3d`: what the live renderer drew, the camera's stop,
     * and a bench — for the e2e seam and the PR's numbers. The bench is
     * doc 58 §1.7's: fps, buffer px, draw calls, live textures and the
     * window's peak JS heap, taken with Phaser stepping headless beside the
     * camp (as the walk runs) or, with `phaserParked`, asleep; the result
     * says which, and at what quality, so a pasted row stands on its own.
     * `e2e/probes/camp-3d-bench.spec.ts` takes it at the phone profile.
     */
    private signOnCanvas(): { x: number; y: number } | null {
        const sign = this.facts?.sign;
        const canvas = this.canvas().nativeElement;
        if (!sign || !canvas || !this.scene) return null;
        const rect = canvas.getBoundingClientRect();
        return this.scene.plotToCanvas(sign.x, sign.y, 0.5, rect.width, rect.height);
    }

    private installProbe(): () => void {
        const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
        if (!api) return () => undefined;
        const benchPark = new PhaserLoopPark();
        const probe = {
            state: () => ({
                frames: this.scene?.frameCount() ?? 0,
                quality: qualityOfPreset(this.graphics.preset()),
                graphics: {
                    mode: this.graphics.mode(),
                    preset: this.graphics.preset(),
                    settings: this.scene?.currentGraphics ?? null,
                    limits: this.scene?.currentLimits ?? null,
                },
                models: this.scene?.modelStats() ?? null,
                /** The GPU string Auto read (SwiftShader under CI's `--disable-gpu`). */
                gpu: this.scene?.gpuRenderer() ?? null,
                interrupted: this.interrupted,
                terrain: this.facts?.terrainId ?? null,
                timeOfDay: this.scene?.timeOfDay ?? null,
                /** How much of each row the light is: the town clock's blend, or a pin's row whole. */
                timeBlend: this.scene?.timeBlend ?? null,
                camera: this.scene?.cameraState() ?? null,
                stop: this.scene?.stageCamera.stop ?? null,
                /**
                 * What the plot turns its walker's keys by (`Camp3dWalkService.inputYaw`,
                 * doc 77 §6, W1): the azimuth the last drawn frame reported, so a walk
                 * that wants grid-aligned keys waits for 0 here, not for `stop`.
                 */
                inputYaw: this.walk.inputYaw(),
                dist: this.scene?.stageCamera.goal.dist ?? null,
                prompt: this.promptChip()?.text ?? null,
                counts: this.scene?.counts() ?? null,
                /** The road sign's foot, lifted half a cell, in CSS px on the canvas; null off screen or with no sign. */
                signOnCanvas: this.signOnCanvas(),
            }),
            /** Compare headless stepping with a sleeping loop; always restore it after the sample. */
            bench: async (ms = 500, phaserParked = false) => {
                if (phaserParked) benchPark.park(this.scenes.getCurrentScene()?.game);
                try {
                    const bench = await (this.scene?.bench(ms) ?? Promise.resolve(null));
                    const preset = this.graphics.preset();
                    return bench && { ...bench, phaser: phaserParked ? 'parked' : 'headless', preset, quality: qualityOfPreset(preset) };
                } finally {
                    benchPark.wake();
                }
            },
            /**
             * Hold the camp's drawing to `fps` frames a second, or lift the
             * hold with 0 (`Camp3dScene.pace`); false with no camp drawing.
             * Auto judges none of a paced view's frames: its run stops
             * here and begins again from the lifted pace, as on a fresh
             * view, so a probe's rate is never taken for the device's.
             */
            pace: (fps: number): boolean => {
                const scene = this.scene;
                if (!scene || this.interrupted) return false;
                const wasPaced = scene.paced;
                scene.pace(fps);
                if (scene.paced) this.autoRun.stop();
                else if (wasPaced) this.autoRun.begin(scene.gpuRenderer());
                return true;
            },
            /**
             * Pin a quality (or 'auto') as Settings → Video would: Full is the
             * High preset, Light the Low one. The phone probe benches both in one boot.
             */
            setQuality: (mode: GraphicsQuality | 'auto') => this.graphics.setMode(mode === 'auto' ? 'auto' : mode === 'light' ? 'low' : 'high'),
            /** Pin the camp's light ('day', 'golden', 'night'), or null to follow the town's clock again. */
            setTimeOfDay: (time: CampTimeOfDay | null) => {
                this.pinnedTime = time;
                this.scene?.setTimeOfDay(this.timeOfDay());
            },
        };
        api['camp3d'] = probe;
        return () => {
            benchPark.wake();
            if (api['camp3d'] === probe) delete api['camp3d'];
        };
    }
}
