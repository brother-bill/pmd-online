import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    Injector,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../core/services/dialog/dialog.service';
import { type InputDevice, InputDeviceService } from '../../core/services/input/input-device.service';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { DailyCycleService } from '../../core/services/daily/daily-cycle.service';
import { AssetService } from '../../core/services/asset.service';
import {
    type CatchDestination,
    type FishingCatchView,
    FishingService,
} from '../../core/services/fishing/fishing.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { INPUT_ACTIONS } from '../../shared/config/input-bindings.config';
import {
    FISHING_3D,
    LAKE_QUALITY_MODES,
    type LakeQuality,
    type LakeQualityMode,
} from '../../shared/config/fishing-3d.config';
import type { FishTier } from '../../shared/config/fishing.config';
import { UI_SFX_VOLUME, type UiSfxKey } from '../../shared/config/ui-sfx.config';
import { activeGamepad, padButtonPressed } from '../../shared/lib/input/gamepad-poll';
import { getPMDSpriteInfo } from '../../shared/lib/pokemon-data';
import {
    LAKE_ACTION_KEYS,
    LAKE_PHASE_SCENE_KEYS,
    addedLines,
    lakeActionFor,
    lakeActionIdle,
    type LakePhase,
} from './lake-reel';
import { lakeCanvasDevicePixels } from './lake-canvas-size';
import { lakeLightingPhase, lakeNightTarget, lakeTwilightAt } from './lake-time';
import { LakeQualitySettingService, autoLakeQuality } from './lake-quality-setting.service';
import { LakesideCamera } from './lakeside-camera';
import { LakesideScene } from './lakeside-scene';

const QUALITY_LABEL_KEYS: Record<LakeQualityMode, string> = {
    auto: 'story.fishing.ui.lake.quality.auto',
    full: 'story.fishing.ui.lake.quality.full',
    light: 'story.fishing.ui.lake.quality.light',
};

/** The help line under the scene follows the device in the player's hands. */
const CONTROLS_KEYS: Record<InputDevice, string> = {
    keyboard: 'story.fishing.ui.lake.controls.keyboard',
    gamepad: 'story.fishing.ui.lake.controls.gamepad',
    touch: 'story.fishing.ui.lake.controls.touch',
};

/** Spelled out whole so validate:story-keys can see every one (the lake's card). */
const LANDED_IN_KEYS: Record<CatchDestination, string> = {
    bag: 'story.fishing.ui.landedIn.bag',
    storage: 'story.fishing.ui.landedIn.storage',
    held: 'story.fishing.ui.landedIn.held',
};

/** The result line's glyph and word: never colour alone (1.4.1). */
const RESULTS: Partial<Record<LakePhase, { glyph: string; key: string }>> = {
    landed: { glyph: '★', key: 'story.fishing.ui.phase.landed' },
    missed: { glyph: '○', key: 'story.fishing.ui.phase.missed' },
};

const LAKE_PHASES = new Set<LakePhase>(['idle', 'starting', 'wait', 'bite', 'landed', 'missed']);

/** The catch card's rarity words, spelled out for validate:story-keys. */
const TIER_KEYS: Record<FishTier, string> = {
    common: 'story.fishing.ui.tier.common',
    uncommon: 'story.fishing.ui.tier.uncommon',
    rare: 'story.fishing.ui.tier.rare',
    veryRare: 'story.fishing.ui.tier.veryRare',
    legendary: 'story.fishing.ui.tier.legendary',
};

/** Visible log lines on the stage; the whole session log is the service's. */
const LOG_LINES_SHOWN = 3;

/** Pad rumble lengths for the bite and catch. */
const RUMBLE_MS = { bite: 200, catch: 80 } as const;
const AUTO_RECAST_DELAY_MS = 2_500;

/** Wheel `deltaMode` → pixels: DOM_DELTA_LINE is ~16px, DOM_DELTA_PAGE a canvas. */
const WHEEL_LINE_PX = 16;

const SCENE_KEYS = {
    day: 'story.fishing.ui.lake.scene.day',
    dawn: 'story.fishing.ui.lake.scene.dawn',
    dusk: 'story.fishing.ui.lake.scene.dusk',
    night: 'story.fishing.ui.lake.scene.night',
} as const;

/** The slice of Phaser's `TimeStep` the lake parks. */
interface ParkableLoop {
    sleep(): void;
    wake(): void;
}

/**
 * The pond dialog's Lakeside 3D tab (doc 44, F3D-1): the lake, on its own
 * three.js canvas, inside the dialog's tab panel.
 *
 * Only ever reached through the pond dialog's `@defer` block, so this file
 * and everything it imports — three.js above all — is one lazy chunk that is
 * requested when the tab is first opened, and never otherwise.
 *
 * Lifecycle (doc 44 §8.3):
 * - **Open:** the renderer is built on the first render after mount, and
 *   the party leader is put on the jetty (F3D-2) once the save answers; and
 *   Phaser's loop is put to sleep while the lake is up, so two WebGL
 *   contexts never both draw at 60 Hz on a phone. `sleep()`/`wake()` is the
 *   pair Phaser itself uses for a backgrounded tab; the walker cannot move
 *   anyway, because the pond dialog already holds the UI capture.
 * - **Resize:** a ResizeObserver on the canvas, in DEVICE pixels. The dialog
 *   is a CDK pane (screen space, zoomed by `--ui-magnification`), so CSS
 *   pixels are not what the canvas covers. The painted rect times the DPR
 *   is, and `devicePixelContentBoxSize` is taken where it agrees with that
 *   (`lake-canvas-size.ts` — it does not always, F3D-7).
 * - **Close:** the scene disposes every geometry, material and texture, the
 *   renderer, and the context itself; Phaser wakes.
 * - **Context loss:** "The lake view was interrupted", and a button to
 *   leave the pond. No retry loop. A renderer that cannot be built at all
 *   (the gate passed, the driver said no) lands on the same message.
 *
 * Accessibility (§3.4): the canvas is `role="img"` with a name that states
 * the scene. `setSceneDescription()` is the hook later phases use to say
 * what is happening ("the bobber is floating"); it is a name that changes on
 * phase change, never per frame.
 *
 * Input (F3D-3, doc 44 §1.5) — the app's two input worlds, kept apart:
 * - **The chrome** (tabs, quality, recentre, close) is
 *   `LibGamepadService`'s through the dialog bridge, exactly like every other
 *   dialog: the d-pad walks focus, A clicks, B closes, LB/RB change tabs —
 *   the strip's `pmdTabStrip*` and the bridge's `pmdDialog*` actions.
 * - **The view** polls `activeGamepad()` once a frame and reads only what
 *   the chrome has not bound: the two sticks, the triggers' travel and R3.
 *   It registers no pad actions of its own, so the two cannot fight over a
 *   button, and it reads nothing at all unless this dialog is the one being
 *   driven (`DialogService.drivesInput` — the dialog's `isUiCaptured`), so a
 *   confirm opened over the pond does not also swing the camera.
 * - **Keys** reach the view only while the canvas or action button has focus.
 *   The configured strike and camera keys are taken on the window's capture
 *   phase before dialog tab and focus navigation. Tab and Esc remain owned by
 *   the dialog.
 * `LakesideCamera` owns what all of it MEANS; this only forwards events.
 *
 * The reel (F3D-5, doc 44 §2) has one action: the configured fishing strike
 * catches on a bite. The bite roll, landing, inventory delivery and reward
 * ledger are owned by `FishingService`.
 * - The action button supports the configured keyboard/gamepad binding,
 *   native keyboard activation, and touch pointerdown.
 * - Every frame advances the shared fishing session while the pond is open.
 * - **Announcements** (§3.4) are the service's session log, rendered as this
 *   stage's `role="log"` polite region; the bite also goes to an assertive
 *   one. The canvas's name gains a phase line on each phase change.
 * - **Feedback**: the service log announces bites, catches and misses; the
 *   canvas name and assertive bite region remain available to screen readers.
 * Opening the pond starts fishing. One configured strike during the bite
 * window lands the already-rolled catch; the view then starts another cast.
 */
@Component({
    selector: 'app-lakeside-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage" #stage [class.fullscreen]="fullscreen()">
            <!-- tabindex 0: the canvas takes focus so F3D-3's keys reach it,
                 and a screen reader can land on the scene to hear its name. -->
            <canvas
                #canvas
                class="lake-canvas"
                tabindex="0"
                role="img"
                [attr.aria-label]="description()"
                aria-describedby="lake-controls-hint"></canvas>
            <div class="stage-tools">
                <!-- Full screen (owner, 2026-09-24: "it looks really nice and
                     I'd like to see more of it"). The stage itself goes full
                     screen, so every control on the scene comes with it; the
                     rows under it (time of day, detail) stay behind. Hidden
                     where the browser cannot do it (iPhone Safari). -->
                @if (fullscreenAvailable) {
                    <button
                        type="button"
                        class="pmd-button stage-button"
                        [attr.aria-pressed]="fullscreen()"
                        (click)="toggleFullscreen()">
                        {{ t(fullscreen() ? 'story.fishing.ui.lake.fullscreen.exit' : 'story.fishing.ui.lake.fullscreen.enter') }}
                    </button>
                }
                <!-- The controls help, one press away rather than under the
                     fold (owner, 2026-09-24): a disclosure over the scene. -->
                <button
                    #controlsButton
                    type="button"
                    class="pmd-button stage-button"
                    aria-controls="lake-controls-panel"
                    [attr.aria-expanded]="controlsOpen()"
                    (click)="toggleControls()">
                    {{ t('story.fishing.ui.lake.controls.button') }}
                </button>
                <button type="button" class="pmd-button stage-button recentre" (click)="camera.recentre()">
                    {{ t('story.fishing.ui.lake.recentre') }}
                </button>
            </div>
            <!-- Always in the DOM, hidden when shut: the canvas's
                 aria-describedby still reads the controls line from it, and
                 a reader hears the same sentence the panel shows. Escape
                 (and the pad's B, through the input claim) shuts it and puts
                 focus back on the Controls button. -->
            <div
                #controlsPanel
                id="lake-controls-panel"
                class="controls-panel"
                role="dialog"
                aria-labelledby="lake-controls-title"
                aria-describedby="lake-controls-hint"
                [hidden]="!controlsOpen()">
                <!-- Close in the header, first: focusing it on open brings the
                     TOP of the panel into view where the scene is short. -->
                <div class="controls-head">
                    <p id="lake-controls-title" class="controls-title">{{ t('story.fishing.ui.lake.controls.title') }}</p>
                    <button #controlsClose type="button" class="pmd-button stage-button" (click)="closeControls()">
                        {{ t('story.fishing.ui.lake.controls.close') }}
                    </button>
                </div>
                <p id="lake-controls-hint" class="controls-text">{{ controlsText() }}</p>
            </div>
            <!-- The session log (§3.4): the service's lines, newest last.
                 Tracked by an id, not an index, so a full log dropping its
                 oldest line does not re-announce the ones still on show. -->
            <div class="log" role="log" aria-live="polite" [attr.aria-label]="t('story.fishing.ui.log')">
                @for (line of logLines(); track line.id) {
                    <p class="log-line">{{ line.text }}</p>
                }
            </div>
            <!-- The one time-critical moment, said at once (§3.4). -->
            <p class="sr-only" aria-live="assertive">{{ biteAlert() }}</p>
            @if (result(); as result) {
                <div class="result" [attr.data-phase]="phase()">
                    <p class="result-head">
                        <span aria-hidden="true">{{ result.glyph }}</span>
                        {{ t(result.key) }}
                    </p>
                    @if (phase() === 'landed' && fishing.lastCatch(); as caught) {
                        <p class="result-name">
                            {{ caught.label }}
                            @if (caught.sizeCm) {
                                {{ t('story.fishing.ui.sizeCm', { n: caught.sizeCm }) }}
                            }
                            @if (caught.tier) {
                                · {{ t(tierKeys[caught.tier]) }}
                            }
                            @if (caught.shiny) {
                                · ✦ {{ t('story.fishing.ui.shinyBadge') }}
                            }
                        </p>
                        @if (caught.landedIn) {
                            <p class="result-where">{{ t(landedInKeys[caught.landedIn]) }}</p>
                        }
                    }
                </div>
            }
            <button
                #actionButton
                type="button"
                class="pmd-button pmd-button--primary lake-action"
                [attr.aria-disabled]="actionIdle() ? 'true' : null"
                (pointerdown)="actionPointer($event)"
                (keydown)="actionKey($event)"
                (click)="actionClick($event)">
                {{ t(actionKeys[action()]) }}
            </button>
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p class="interrupted-text">{{ t('story.fishing.ui.lake.interrupted') }}</p>
                    <button type="button" class="pmd-button action" (click)="leave.emit()">
                        {{ t('story.fishing.ui.leave') }}
                    </button>
                </div>
            }
        </div>
        <!-- D9's quality step (F3D-7): Auto measures, Full and Light pin. -->
        <div class="time" role="group" [attr.aria-label]="t('story.fishing.ui.lake.quality.label')" aria-describedby="lake-quality-hint">
            <span class="time-label" aria-hidden="true">{{ t('story.fishing.ui.lake.quality.label') }}</span>
            @for (mode of qualityModes; track mode) {
                <button
                    type="button"
                    class="pmd-button time-button"
                    [attr.aria-pressed]="lakeQuality.mode() === mode"
                    (click)="lakeQuality.setMode(mode)">
                    {{ t(qualityLabelKeys[mode]) }}
                </button>
            }
        </div>
        <p id="lake-quality-hint" class="time-hint">{{ qualityHint() }}</p>
    `,
    styles: [
        `
            /* Screen space: this lives in a CDK pane, so lengths are real
               authored px and text sizes are explicit, with an explicit
               unitless line-height (the pane zoom re-rounds normal). */
            /* The view scrolls itself rather than being clipped (1.4.4, 1.4.10):
               at 200% the quality row and controls hint can outgrow the stage —
               the action button and help must remain reachable, with
               no way to reach them (F3D-7). */
            :host {
                display: flex;
                flex-direction: column;
                gap: 6px;
                height: 100%;
                min-height: 0;
                overflow-x: hidden;
                overflow-y: auto;
            }
            /* The scene never gives way to the text under it: it keeps the
               larger of most of the panel and a floor it stays playable at.
               Before this it was squeezed to a 16px strip at 200%,
               and to a letterbox at 1080p. The rest scrolls beneath. */
            .stage {
                position: relative;
                flex: 1 0 auto;
                min-height: max(70%, 132px);
                background: #0b1422;
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
            }
            /* Out of flow, so the stage sizes the canvas and never the other
               way round: in flow, its intrinsic height is the drawing
               buffer's, which the ResizeObserver sets from its height. */
            .lake-canvas {
                position: absolute;
                inset: 0;
                display: block;
                width: 100%;
                height: 100%;
                touch-action: none;
            }
            .lake-canvas:focus-visible {
                outline: 2px solid var(--pmd-gold, #ffd54a);
                outline-offset: -2px;
            }
            /* In full screen the UA sizes the stage to the screen (width and
               height 100%, which the pane's zoom does not scale) and the
               canvas's ResizeObserver redraws at the new device size. The
               zoom itself stays, so the buttons keep the size they had. */
            .stage.fullscreen {
                border: 0;
                min-height: 0;
            }
            .stage-tools {
                position: absolute;
                top: 6px;
                right: 6px;
                display: flex;
                gap: 6px;
            }
            /* Every button on the scene: sized to its words, never under a
               44 x 44 CSS px target for touch (2.5.8 asks 24). The pane is
               zoomed by the magnification, so the floor is divided by it —
               a plain 44px would be 132 real px at 1080p. */
            .stage-button,
            .lake-action {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 4px 10px;
                min-width: calc(44px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(44px * var(--ui-dialog-zoom-inv, 1));
            }
            .controls-panel {
                position: absolute;
                top: calc(14px + max(24px, 44px * var(--ui-dialog-zoom-inv, 1)));
                right: 6px;
                z-index: 2;
                max-width: min(300px, calc(100% - 12px));
                /* No height cap: where the scene is short (200% on a small
                   screen) the panel runs past it into the view's own scroll,
                   rather than scrolling inside itself behind a lone button. */
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
                padding: 8px 10px;
                background: rgba(8, 14, 28, 0.92);
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
            }
            .controls-panel[hidden] {
                display: none;
            }
            .controls-head {
                align-self: stretch;
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
            }
            .controls-title {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: var(--pmd-gold, #ffd54a);
            }
            .controls-text {
                margin: 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .interrupted {
                position: absolute;
                inset: 0;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 8px;
                padding: 8px;
                background: rgba(8, 14, 28, 0.88);
                text-align: center;
            }
            .interrupted-text {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .log {
                position: absolute;
                top: 6px;
                left: 6px;
                max-width: 55%;
                display: flex;
                flex-direction: column;
                gap: 2px;
                pointer-events: none;
            }
            .log-line {
                margin: 0;
                padding: 2px 6px;
                background: rgba(8, 14, 28, 0.72);
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .sr-only {
                position: absolute;
                width: 1px;
                height: 1px;
                margin: -1px;
                overflow: hidden;
                clip: rect(0 0 0 0);
                white-space: nowrap;
            }
            .result {
                position: absolute;
                left: 50%;
                bottom: 58px;
                transform: translateX(-50%);
                max-width: 80%;
                padding: 6px 10px;
                background: rgba(8, 14, 28, 0.85);
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
                text-align: center;
            }
            .result-head,
            .result-name,
            .result-where {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .result-head {
                color: var(--pmd-gold, #ffd54a);
            }
            .lake-action {
                position: absolute;
                right: 8px;
                bottom: 8px;
            }
            .lake-action[aria-disabled='true'] {
                opacity: 0.6;
            }
            .time {
                display: flex;
                align-items: center;
                flex-wrap: wrap;
                gap: 6px;
            }
            .time-label {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                color: var(--pmd-gold);
            }
            .time-button,
            .action {
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 4px 10px;
                min-height: 24px;
            }
            .time-button[aria-pressed='true'] {
                outline: 1px solid var(--pmd-gold, #ffd54a);
            }
            .time-hint {
                margin: 0;
                font-size: calc(9px * var(--ui-font-scale, 1));
                line-height: 1.35;
                opacity: 0.75;
            }
        `,
    ],
})
export class LakesideViewComponent {
    /** The renderer failed; the only fallback is to leave the pond. */
    readonly leave = output<void>();

    protected readonly lakeQuality = inject(LakeQualitySettingService);
    private readonly daily = inject(DailyCycleService);
    private readonly bindings = inject(InputBindingsService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly scenes = inject(SceneService);
    private readonly save = inject(SaveService);
    private readonly assets = inject(AssetService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly soundFx = inject(LibSoundFxService);
    protected readonly fishing = inject(FishingService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    private readonly actionButton = viewChild.required<ElementRef<HTMLButtonElement>>('actionButton');
    private readonly controlsButton = viewChild.required<ElementRef<HTMLButtonElement>>('controlsButton');
    private readonly controlsPanel = viewChild.required<ElementRef<HTMLElement>>('controlsPanel');
    private readonly controlsClose = viewChild.required<ElementRef<HTMLButtonElement>>('controlsClose');
    private readonly stage = viewChild.required<ElementRef<HTMLElement>>('stage');
    private readonly injector = inject(Injector);

    protected readonly actionKeys = LAKE_ACTION_KEYS;
    protected readonly landedInKeys = LANDED_IN_KEYS;

    /** The session's phase as this view sees it. */
    protected readonly phase = computed<LakePhase>(() => {
        const phase = this.fishing.phase();
        return LAKE_PHASES.has(phase as LakePhase)
            ? (phase as LakePhase)
            : 'idle';
    });
    protected readonly action = computed(() => lakeActionFor(this.phase()));
    protected readonly actionIdle = computed(() => lakeActionIdle(this.phase()));
    protected readonly result = computed(() => RESULTS[this.phase()] ?? null);
    protected readonly tierKeys = TIER_KEYS;
    /** The bite's assertive line: set on the edge, cleared when it passes. */
    protected readonly biteAlert = computed(() =>
        this.phase() === 'bite' ? this.t('story.fishing.msg.bite') : '',
    );
    protected readonly logLines = signal<readonly { id: number; text: string }[]>([]);
    private logId = 0;
    private shownMessages: readonly string[] = [];
    /** What the canvas's name adds for the reel's phase (§3.4). */
    private readonly phaseLine = signal<string | null>(null);
    private lastPhase: LakePhase = 'idle';

    protected readonly qualityModes = LAKE_QUALITY_MODES;
    protected readonly qualityLabelKeys = QUALITY_LABEL_KEYS;
    /** What the lake draws at: the pinned choice, or Auto's verdict (Full until it has one). */
    private readonly quality = computed<LakeQuality>(() => {
        const mode = this.lakeQuality.mode();
        return mode === 'auto' ? (this.lakeQuality.autoPicked() ?? 'full') : mode;
    });
    /** The detail hint, and under Auto what it settled on. */
    protected readonly qualityHint = computed(() => {
        const hint = this.t('story.fishing.ui.lake.quality.hint');
        const picked = this.lakeQuality.mode() === 'auto' ? this.lakeQuality.autoPicked() : null;
        if (!picked) return hint;
        return `${hint} ${this.t('story.fishing.ui.lake.quality.autoPicked', { mode: this.t(QUALITY_LABEL_KEYS[picked]) })}`;
    });
    private autoMeasuring = false;
    protected readonly interrupted = signal(false);

    /** The orbit controls are presentation only; the rod is not player-steered. */
    readonly camera = new LakesideCamera({ reducedMotion: this.uiSettings.reduceMotion() });
    protected readonly controlsKey = computed(() => CONTROLS_KEYS[this.inputDevice.device()]);
    protected readonly controlsText = computed(() =>
        this.t(this.controlsKey(), { strike: this.inputDevice.binding(INPUT_ACTIONS.FISHING_STRIKE) }),
    );
    /** The controls help panel over the scene (owner, 2026-09-24). */
    protected readonly controlsOpen = signal(false);
    /** While the panel is open the pad's B shuts it, not the pond. */
    private releaseControlsClaim: (() => void) | null = null;
    private releaseFullscreenClaim: (() => void) | null = null;

    /** The Fullscreen API on an element; iPhone Safari has none. */
    protected readonly fullscreenAvailable =
        typeof document !== 'undefined' && document.fullscreenEnabled === true;
    /** The stage is the full-screen element right now (Esc, F11 and the button all land here). */
    protected readonly fullscreen = signal(false);

    /** One server-time resolution, advanced with a monotonic clock while open. */
    private readonly now = signal(new Date());
    private readonly nightTarget = computed(() => lakeNightTarget(this.now()));
    /** Which twilight the blend passes through: dawn before noon, dusk after. */
    private readonly twilight = computed(() => lakeTwilightAt(this.now()));
    private readonly sceneLine = signal<string | null>(null);

    /**
     * The canvas's accessible name: an override when one is set, else the
     * setting, with the reel's phase line after it ("…under the moon and
     * stars. The bobber is floating.").
     */
    protected readonly description = computed(() => {
        const override = this.sceneLine();
        if (override !== null) return override;
        const setting = this.t(SCENE_KEYS[lakeLightingPhase(this.nightTarget(), this.twilight())]);
        const phase = this.phaseLine();
        return phase ? `${setting} ${phase}` : setting;
    });

    private scene: LakesideScene | null = null;
    private parkedLoop: ParkableLoop | null = null;
    private timeAnchorMs = Date.now();
    private monotonicAnchorMs = performance.now();
    private autoCastTimer: ReturnType<typeof setTimeout> | null = null;
    private readonly previousStrikeButtons = new Set<number>();
    private destroyed = false;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const clock = setInterval(() => this.advanceServerClock(), FISHING_3D.clockCheckMs);
        void this.resolveServerClock();

        effect(() => {
            const target = this.nightTarget();
            const twilight = this.twilight();
            this.scene?.setNightTarget(target, twilight);
        });

        effect(() => {
            const quality = this.quality();
            this.scene?.setQuality(quality);
        });
        // Auto with no verdict yet (the first lake of the session, or a
        // player who had pinned a choice from the start going back to Auto).
        effect(() => {
            if (this.lakeQuality.mode() === 'auto' && this.lakeQuality.autoPicked() === null) {
                untracked(() => this.measureAuto());
            }
        });

        // Both answers count (§3.1): the setting defaults from
        // prefers-reduced-motion and follows the in-game toggle once touched,
        // and a change while the lake is open lands at once.
        effect(() => {
            const reduce = this.uiSettings.reduceMotion();
            this.camera.setReducedMotion(reduce);
            this.scene?.setReducedMotion(reduce);
        });

        let unbindInput = (): void => undefined;
        let uninstallProbe = (): void => undefined;

        let observer: ResizeObserver | null = null;
        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            unbindInput = this.bindInput(canvas);
            uninstallProbe = this.installProbe();
            try {
                this.scene = new LakesideScene(canvas, {
                    night: this.nightTarget(),
                    twilight: this.twilight(),
                    reducedMotion: this.uiSettings.reduceMotion(),
                    camera: { step: dt => this.frame(dt) },
                    onContextLost: () => this.interrupt(),
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                });
            } catch (error) {
                console.error('[Lakeside] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.scene.setQuality(this.quality());
            this.parkPhaser();
            this.fit(canvas);
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(entries => this.fit(canvas, entries[0]));
                observer.observe(canvas);
            }
            this.scene.start();
            this.measureAuto();
            void this.fishing.start();
            void this.showLeader();
        });

        this.bindReel();

        const doc = this.host.nativeElement.ownerDocument;
        const onFullscreenChange = (): void => this.syncFullscreen();
        doc.addEventListener('fullscreenchange', onFullscreenChange);

        destroyRef.onDestroy(() => {
            this.destroyed = true;
            if (this.autoCastTimer !== null) clearTimeout(this.autoCastTimer);
            doc.removeEventListener('fullscreenchange', onFullscreenChange);
            this.releaseFullscreenClaim?.();
            this.releaseFullscreenClaim = null;
            // The pond closing (B, Leave) must not leave an empty black
            // screen behind: the stage was the full-screen element.
            if (doc.fullscreenElement && doc.fullscreenElement === this.stage().nativeElement) {
                void doc.exitFullscreen().catch(() => undefined);
            }
            // A cast never outlives the view drawing it.
            if (this.fishing.active()) void this.fishing.leave();
            clearInterval(clock);
            unbindInput();
            uninstallProbe();
            this.releaseControlsClaim?.();
            this.releaseControlsClaim = null;
            observer?.disconnect();
            this.scene?.dispose();
            this.scene = null;
            this.wakePhaser();
        });
    }

    /**
     * Name the scene for a screen reader — the §3.4 hook. Pass `null` to go
     * back to the time-of-day description. Call on phase change only.
     */
    setSceneDescription(line: string | null): void {
        this.sceneLine.set(line);
    }

    // ─── the reel ───

    /** One configured interaction catches only while the bobber is bitten. */
    protected act(): void {
        if (this.phase() === 'bite') this.fishing.press();
    }

    // ─── the controls help ───

    protected toggleControls(): void {
        if (this.controlsOpen()) this.closeControls();
        else this.openControls();
    }

    /**
     * Show the help and move into it: focus on its Close button, where a
     * reader hears the panel's name and the controls sentence (its label and
     * description), and the pad's walk and A are scoped to it by the claim.
     */
    private openControls(): void {
        this.controlsOpen.set(true);
        this.releaseControlsClaim?.();
        this.releaseControlsClaim = this.dialogs.claimInput({
            element: this.controlsPanel().nativeElement,
            cancel: () => this.closeControls(),
        });
        afterNextRender(() => this.controlsClose().nativeElement.focus(), { injector: this.injector });
    }

    /** Shut it — Close, Escape, the pad's B, or Controls again — and return focus to Controls. */
    protected closeControls(): void {
        if (!this.controlsOpen()) return;
        this.controlsOpen.set(false);
        this.releaseControlsClaim?.();
        this.releaseControlsClaim = null;
        this.controlsButton().nativeElement.focus();
    }

    // ─── full screen ───

    /** The button: enter, or leave. Esc and the pad's B leave too (the claim below). */
    protected toggleFullscreen(): void {
        const doc = this.host.nativeElement.ownerDocument;
        if (doc.fullscreenElement) {
            void doc.exitFullscreen().catch(() => undefined);
            return;
        }
        this.stage()
            .nativeElement.requestFullscreen()
            .catch((error: unknown) => console.warn('[Lakeside] full screen was refused', error));
    }

    /**
     * Follow the document, not the button: Esc, F11 and the browser's own UI
     * change it too. While full screen, the pad is claimed for the stage, so
     * the d-pad walks only the controls on the scene and B leaves full screen
     * instead of closing the pond behind it.
     */
    private syncFullscreen(): void {
        const doc = this.host.nativeElement.ownerDocument;
        const on = doc.fullscreenElement === this.stage().nativeElement;
        if (on === this.fullscreen()) return;
        this.fullscreen.set(on);
        this.releaseFullscreenClaim?.();
        this.releaseFullscreenClaim = null;
        if (on) {
            this.releaseFullscreenClaim = this.dialogs.claimInput({
                element: this.stage().nativeElement,
                cancel: () => void doc.exitFullscreen().catch(() => undefined),
            });
            // Keys go to the scene straight away (F3D-3 reads them off the canvas).
            this.canvas().nativeElement.focus();
        }
    }

    /** A mouse or a finger acts on pointerdown, not release. */
    protected actionPointer(event: PointerEvent): void {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.act();
    }

    /** Space / Enter act on keydown — Space's own click waits for keyup. */
    protected actionKey(event: KeyboardEvent): void {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        // Cancelling the keydown also cancels the button's own click for it.
        event.preventDefault();
        if (!event.repeat) this.act();
    }

    /**
     * Only a click nobody pressed a pointer or a key for: the pad's A, which
     * the dialog bridge delivers as `element.click()` (detail 0). A pointer's
     * click already acted on pointerdown.
     */
    protected actionClick(event: MouseEvent): void {
        if (event.detail === 0) this.act();
    }

    /** One frame advances the camera and the shared fishing session. */
    private frame(dtSec: number): ReturnType<LakesideCamera['step']> {
        const pad = this.padForView();
        const pose = this.camera.step(dtSec, pad);
        this.checkStrikeButtons(pad);
        if (this.fishing.active()) {
            this.fishing.advance();
        }
        return pose;
    }

    /** Use the day endpoint once, then advance that timestamp locally without polling. */
    private async resolveServerClock(): Promise<void> {
        const resolved = await this.daily.resolve();
        const timestamp = Date.parse(resolved.serverTime);
        if (!Number.isFinite(timestamp) || this.destroyed) return;
        this.timeAnchorMs = timestamp;
        this.monotonicAnchorMs = performance.now();
        this.now.set(new Date(timestamp));
    }

    private advanceServerClock(): void {
        this.now.set(new Date(this.timeAnchorMs + (performance.now() - this.monotonicAnchorMs)));
    }

    /** Detect a rising edge for the player's current FISHING_STRIKE binding. */
    private checkStrikeButtons(pad: Gamepad | null): void {
        if (!pad) {
            this.previousStrikeButtons.clear();
            return;
        }
        const pressed = new Set(
            this.bindings
                .buttonsFor(INPUT_ACTIONS.FISHING_STRIKE)
                .filter(button => padButtonPressed(pad, button)),
        );
        const risingEdge = [...pressed].some(button => !this.previousStrikeButtons.has(button));
        this.previousStrikeButtons.clear();
        for (const button of pressed) this.previousStrikeButtons.add(button);
        if (risingEdge && this.phase() === 'bite') this.act();
    }

    /** Phase edges, stop results, the log and the catch — each once, as they change. */
    private bindReel(): void {
        effect(() => {
            const phase = this.phase();
            if (phase === this.lastPhase) return;
            const was = this.lastPhase;
            this.lastPhase = phase;
            untracked(() => this.onPhaseEdge(phase, was));
        });

        effect(() => {
            const messages = this.fishing.messages();
            untracked(() => this.appendLog(messages));
        });

        // The catch leaps once the landing has published what it was.
        effect(() => {
            const caught = this.phase() === 'landed' ? this.fishing.lastCatch() : null;
            if (caught) untracked(() => this.drawCatch(caught));
        });
    }

    private onPhaseEdge(phase: LakePhase, was: LakePhase): void {
        this.scene?.setReelPhase(phase);
        const key = LAKE_PHASE_SCENE_KEYS[phase];
        const params = phase === 'landed' ? { catch: this.fishing.lastCatch()?.label ?? '' } : undefined;
        this.phaseLine.set(key ? this.t(key, params) : null);
        switch (phase) {
            case 'bite':
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
                this.rumble(RUMBLE_MS.bite);
                break;
            case 'landed':
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
                this.rumble(RUMBLE_MS.catch);
                break;
            case 'missed':
                this.playSfx('menuCancel', UI_SFX_VOLUME.menuNav);
                break;
            default:
                break;
        }
        // A fresh cast from the scene's own keys leaves focus on the scene;
        // a cast from the button leaves it on the button, where the pad's A is.
        if (was === 'idle' && phase === 'starting' && document.activeElement === document.body) {
            this.actionButton().nativeElement.focus();
        }
        if (phase === 'landed' || phase === 'missed') {
            if (this.autoCastTimer !== null) clearTimeout(this.autoCastTimer);
            this.autoCastTimer = setTimeout(() => {
                this.autoCastTimer = null;
                if (!this.destroyed && !this.interrupted()) {
                    this.fishing.end();
                    void this.fishing.start();
                }
            }, AUTO_RECAST_DELAY_MS);
        }
    }

    /** Only the lines the service ADDED since the last look get a node. */
    private appendLog(messages: readonly string[]): void {
        const fresh = messages.length === 0 ? [] : addedLines(this.shownMessages, messages);
        this.shownMessages = messages;
        if (messages.length === 0) {
            this.logLines.set([]);
            return;
        }
        if (fresh.length === 0) return;
        const next = [...this.logLines(), ...fresh.map(text => ({ id: ++this.logId, text }))];
        this.logLines.set(next.slice(-LOG_LINES_SHOWN));
    }

    private drawCatch(caught: FishingCatchView): void {
        if (!this.scene) return;
        if (caught.kind === 'pokemon' && caught.species) {
            const dexId = getPMDSpriteInfo(caught.species).spriteId;
            void this.scene.showCatch({ kind: 'pokemon', dexId, shiny: caught.shiny });
        } else if (caught.itemTexture) {
            void this.scene.showCatch({ kind: 'item', url: this.assets.getAssetUrl(`item/${caught.itemTexture}.png`) });
        }
    }

    private playSfx(key: UiSfxKey, volume: number): void {
        try {
            this.soundFx.play(key, { volume });
        } catch {
            /* sound not loaded — ignore */
        }
    }

    /** A pad rumble where the hardware has one. */
    private rumble(durationMs: number): void {
        try {
            const pad = activeGamepad() as
                | (Gamepad & { vibrationActuator?: { playEffect?: (type: string, params: object) => Promise<unknown> } })
                | null;
            void pad?.vibrationActuator?.playEffect?.('dual-rumble', {
                duration: durationMs,
                strongMagnitude: 0.6,
                weakMagnitude: 0.4,
            });
        } catch {
            /* no haptics — ignore */
        }
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** The pad for the view — none unless this dialog is the one being driven. */
    private padForView(): Gamepad | null {
        return this.dialogs.drivesInput(this.host.nativeElement) ? activeGamepad() : null;
    }

    /** Forward the canvas's pointers and keys to the camera; returns the unbind. */
    private bindInput(canvas: HTMLCanvasElement): () => void {
        const camera = this.camera;
        const win = canvas.ownerDocument.defaultView ?? window;

        const down = (event: PointerEvent): void => {
            // A mouse orbits on the primary button only; touch and pen always.
            if (event.pointerType === 'mouse' && event.button !== 0) return;
            try {
                canvas.setPointerCapture(event.pointerId);
            } catch {
                // Not every environment can capture (jsdom); the drag still works on the canvas.
            }
            camera.pointerDown(event.pointerId, event.clientX, event.clientY);
        };
        const move = (event: PointerEvent): void => camera.pointerMove(event.pointerId, event.clientX, event.clientY);
        const up = (event: PointerEvent): void => camera.pointerUp(event.pointerId);
        const wheel = (event: WheelEvent): void => {
            // Ours, not the dialog's scroll: the panel is sized to the stage.
            event.preventDefault();
            const scale =
                event.deltaMode === 1 ? WHEEL_LINE_PX : event.deltaMode === 2 ? canvas.clientHeight || 1 : 1;
            camera.wheel(event.deltaY * scale);
        };
        const action = this.actionButton().nativeElement;
        const host = this.host.nativeElement;
        const keydown = (event: KeyboardEvent): void => {
            // Escape shuts the controls help first, from anywhere in the
            // view — stopped here, on the window's capture phase, so the
            // dialog's own Escape (the CDK's, on the document) never sees it.
            if (event.key === 'Escape' && this.controlsOpen() && host.contains(event.target as Node)) {
                event.preventDefault();
                event.stopPropagation();
                this.closeControls();
                return;
            }
            // The scene's configured strike works while focus is on either
            // the canvas or its action button. Other camera keys stay local.
            if ((event.target !== canvas && event.target !== action) || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || event.altKey) return;
            const strike =
                this.bindings.actionFor(event, [INPUT_ACTIONS.FISHING_STRIKE]) === INPUT_ACTIONS.FISHING_STRIKE;
            const canvasActivation = event.target === canvas && event.key === 'Enter';
            if (strike || canvasActivation) {
                event.preventDefault();
                event.stopPropagation();
                if (!event.repeat) this.act();
                return;
            }
            if (!camera.keyDown(event.key)) return;
            // Stopped here, on the window's capture phase, so neither the tab
            // strip (Q/E) nor the dialog's walk (arrows, WASD) hears it.
            // InputDeviceService's own window-capture listener was added
            // first, so the help line still flips to the keyboard's.
            event.preventDefault();
            event.stopPropagation();
        };
        const keyup = (event: KeyboardEvent): void => camera.keyUp(event.key);
        const release = (): void => camera.releaseKeys();

        canvas.addEventListener('pointerdown', down);
        canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', up);
        canvas.addEventListener('pointercancel', up);
        canvas.addEventListener('lostpointercapture', up);
        canvas.addEventListener('wheel', wheel, { passive: false });
        canvas.addEventListener('blur', release);
        win.addEventListener('keydown', keydown, true);
        win.addEventListener('keyup', keyup, true);
        win.addEventListener('blur', release);
        return () => {
            canvas.removeEventListener('pointerdown', down);
            canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', up);
            canvas.removeEventListener('pointercancel', up);
            canvas.removeEventListener('lostpointercapture', up);
            canvas.removeEventListener('wheel', wheel);
            canvas.removeEventListener('blur', release);
            win.removeEventListener('keydown', keydown, true);
            win.removeEventListener('keyup', keyup, true);
            win.removeEventListener('blur', release);
        };
    }

    /**
     * `__pmdTestApi.lakeside` while the lake is up (F3D-7): the frame bench
     * (doc 44 §9.2) and what a reader would hear. Rides the test API's own
     * gate — dev builds, the e2e build's `debugHooks`, `?debug` — by only
     * attaching where that API already exists; a shipped build has none.
     */
    private installProbe(): () => void {
        const api = (window as unknown as { __pmdTestApi?: Record<string, unknown> }).__pmdTestApi;
        if (!api) return () => undefined;
        const probe = {
            bench: (ms = 5_000) => this.scene?.bench(ms) ?? Promise.resolve(null),
            phase: () => this.phase(),
            description: () => this.description(),
        };
        api['lakeside'] = probe;
        return () => {
            if (api['lakeside'] === probe) delete api['lakeside'];
        };
    }

    /**
     * Auto's measurement (D9): let the lake settle, bench its first seconds
     * at Full, and keep the verdict for the session — once, whichever lake
     * or visit gets there first. Nothing while a choice is pinned.
     */
    private measureAuto(): void {
        if (!this.scene || this.autoMeasuring) return;
        if (this.lakeQuality.mode() !== 'auto' || this.lakeQuality.autoPicked() !== null) return;
        this.autoMeasuring = true;
        const { warmupMs, sampleMs } = FISHING_3D.autoQuality;
        setTimeout(() => {
            const scene = this.scene;
            if (!scene) {
                this.autoMeasuring = false;
                return;
            }
            void scene.bench(sampleMs).then(bench => {
                this.autoMeasuring = false;
                if (bench && this.lakeQuality.mode() === 'auto') this.lakeQuality.recordAuto(autoLakeQuality(bench));
            });
        }, warmupMs);
    }

    /** The leader on the jetty; the partner stays home (doc 44 §1.2). */
    private async showLeader(): Promise<void> {
        try {
            const leader = await this.save.getLeader();
            if (!leader) return;
            await this.scene?.showLeader({ dexId: String(leader.dexNo), shiny: leader.shiny });
        } catch (error) {
            console.error('[Lakeside] leader could not be read', error);
        }
    }

    private interrupt(): void {
        if (this.autoCastTimer !== null) clearTimeout(this.autoCastTimer);
        this.autoCastTimer = null;
        if (this.fishing.active()) void this.fishing.leave();
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        // Nothing of ours is drawing any more; the square may as well.
        this.wakePhaser();
    }

    private fit(canvas: HTMLCanvasElement, entry?: ResizeObserverEntry): void {
        const dpr = window.devicePixelRatio || 1;
        const size = lakeCanvasDevicePixels(
            canvas.getBoundingClientRect(),
            dpr,
            entry?.devicePixelContentBoxSize?.[0],
        );
        this.scene?.resize(size.width, size.height, dpr);
    }

    private parkPhaser(): void {
        const loop = (this.scenes.getCurrentScene()?.game as { loop?: ParkableLoop } | undefined)?.loop;
        if (!loop) return;
        loop.sleep();
        this.parkedLoop = loop;
    }

    private wakePhaser(): void {
        this.parkedLoop?.wake();
        this.parkedLoop = null;
    }
}
