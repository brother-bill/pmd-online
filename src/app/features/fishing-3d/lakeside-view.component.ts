import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    computed,
    effect,
    inject,
    output,
    signal,
    viewChild,
} from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../core/services/dialog/dialog.service';
import { type InputDevice, InputDeviceService } from '../../core/services/input/input-device.service';
import { AssetService } from '../../core/services/asset.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { FISHING_3D, LAKE_TIME_MODES, type LakeTimeMode } from '../../shared/config/fishing-3d.config';
import { activeGamepad } from '../../shared/lib/input/gamepad-poll';
import { lakeLightingPhase, lakeNightTarget } from './lake-time';
import { LakeTimeSettingService } from './lake-time-setting.service';
import { LakesideCamera } from './lakeside-camera';
import { LakesideScene } from './lakeside-scene';

/** Explicit, so every key is greppable (validate:story-keys). */
const TIME_LABEL_KEYS: Record<LakeTimeMode, string> = {
    clock: 'story.fishing.ui.lake.time.clock',
    day: 'story.fishing.ui.lake.time.day',
    night: 'story.fishing.ui.lake.time.night',
};

/** The help line under the scene follows the device in the player's hands. */
const CONTROLS_KEYS: Record<InputDevice, string> = {
    keyboard: 'story.fishing.ui.lake.controls.keyboard',
    gamepad: 'story.fishing.ui.lake.controls.gamepad',
    touch: 'story.fishing.ui.lake.controls.touch',
};

/** Wheel `deltaMode` → pixels: DOM_DELTA_LINE is ~16px, DOM_DELTA_PAGE a canvas. */
const WHEEL_LINE_PX = 16;

const SCENE_KEYS = {
    day: 'story.fishing.ui.lake.scene.day',
    twilight: 'story.fishing.ui.lake.scene.twilight',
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
 *   pixels are not what the canvas covers; `devicePixelContentBoxSize` is,
 *   with the painted rect as the fallback where a browser lacks it.
 * - **Close:** the scene disposes every geometry, material and texture, the
 *   renderer, and the context itself; Phaser wakes.
 * - **Context loss:** "The lake view was interrupted", and a button back to
 *   the 2D pond. No retry loop. A renderer that cannot be built at all
 *   (the gate passed, the driver said no) lands on the same message.
 *
 * Accessibility (§3.4): the canvas is `role="img"` with a name that states
 * the scene. `setSceneDescription()` is the hook later phases use to say
 * what is happening ("the bobber is floating"); it is a name that changes on
 * phase change, never per frame.
 *
 * Input (F3D-3, doc 44 §1.5) — the app's two input worlds, kept apart:
 * - **The chrome** (tabs, the time buttons, recentre, close) is
 *   `LibGamepadService`'s through the dialog bridge, exactly like every other
 *   dialog: the d-pad walks focus, A clicks, B closes, LB/RB change tabs —
 *   the strip's `pmdTabStrip*` and the bridge's `pmdDialog*` actions.
 * - **The view** polls `activeGamepad()` once a frame and reads only what
 *   the chrome has not bound: the two sticks, the triggers' travel and R3.
 *   It registers no pad actions of its own, so the two cannot fight over a
 *   button, and it reads nothing at all unless this dialog is the one being
 *   driven (`DialogService.drivesInput` — the dialog's `isUiCaptured`), so a
 *   confirm opened over the pond does not also swing the camera.
 * - **Keys** reach the view only while the canvas has focus, and are taken
 *   on the WINDOW's capture phase: that runs before the tab strip's
 *   document listener, so Q/E zoom here instead of changing tabs, and before
 *   the dialog's arrow walk, so an arrow orbits instead of moving focus. Tab
 *   and Esc are not ours and leave as always.
 * `LakesideCamera` owns what all of it MEANS; this only forwards events.
 */
@Component({
    selector: 'app-lakeside-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage">
            <!-- tabindex 0: the canvas takes focus so F3D-3's keys reach it,
                 and a screen reader can land on the scene to hear its name. -->
            <canvas
                #canvas
                class="lake-canvas"
                tabindex="0"
                role="img"
                [attr.aria-label]="description()"
                aria-describedby="lake-controls-hint"></canvas>
            <button type="button" class="pmd-button recentre" (click)="camera.recentre()">
                {{ t('story.fishing.ui.lake.recentre') }}
            </button>
            @if (wrangling()) {
                <!-- Touch's rod (doc 44 §1.5): one finger cannot both orbit
                     and pull. aria-hidden because it is the pointer copy of
                     the arrows and the left stick, which the help line names;
                     a press on either end pulls without dragging (2.5.7). -->
                <div
                    class="reel-pad"
                    aria-hidden="true"
                    (pointerdown)="reelDown($event)"
                    (pointermove)="reelMove($event)"
                    (pointerup)="reelUp()"
                    (pointercancel)="reelUp()"
                    (lostpointercapture)="reelUp()">
                    <span class="reel-knob" [style.left.%]="reelKnob()"></span>
                </div>
            }
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p class="interrupted-text">{{ t('story.fishing.ui.lake.interrupted') }}</p>
                    <button type="button" class="pmd-button action" (click)="leave.emit()">
                        {{ t('story.fishing.ui.lake.back2d') }}
                    </button>
                </div>
            }
        </div>
        <div class="time" role="group" [attr.aria-label]="t('story.fishing.ui.lake.time.label')" aria-describedby="lake-time-hint">
            <span class="time-label" aria-hidden="true">{{ t('story.fishing.ui.lake.time.label') }}</span>
            @for (mode of modes; track mode) {
                <button
                    type="button"
                    class="pmd-button time-button"
                    [attr.aria-pressed]="lakeTime.mode() === mode"
                    (click)="lakeTime.setMode(mode)">
                    {{ t(timeLabelKeys[mode]) }}
                </button>
            }
        </div>
        <p id="lake-time-hint" class="time-hint">{{ t('story.fishing.ui.lake.time.hint') }}</p>
        <p id="lake-controls-hint" class="time-hint">{{ t(controlsKey()) }}</p>
    `,
    styles: [
        `
            /* Screen space: this lives in a CDK pane, so lengths are real
               authored px and text sizes are explicit, with an explicit
               unitless line-height (the pane zoom re-rounds normal). */
            :host {
                display: flex;
                flex-direction: column;
                gap: 6px;
                height: 100%;
                min-height: 0;
            }
            .stage {
                position: relative;
                flex: 1;
                min-height: 0;
                background: #0b1422;
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
            }
            .lake-canvas {
                display: block;
                width: 100%;
                height: 100%;
                touch-action: none;
            }
            .lake-canvas:focus-visible {
                outline: 2px solid var(--pmd-gold, #ffd54a);
                outline-offset: -2px;
            }
            .recentre {
                position: absolute;
                top: 6px;
                right: 6px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                padding: 4px 10px;
                min-height: 24px;
            }
            .reel-pad {
                position: absolute;
                left: 8px;
                bottom: 8px;
                width: 40%;
                max-width: 220px;
                height: 44px;
                border: 1px solid var(--pmd-menu-border, rgba(255, 255, 255, 0.25));
                border-radius: 22px;
                background: rgba(8, 14, 28, 0.55);
                touch-action: none;
            }
            .reel-knob {
                position: absolute;
                top: 6px;
                width: 32px;
                height: 32px;
                margin-left: -16px;
                border-radius: 50%;
                background: var(--pmd-gold, #ffd54a);
                pointer-events: none;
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
    /** The player asked for the 2D pond back (after the context was lost). */
    readonly leave = output<void>();

    protected readonly lakeTime = inject(LakeTimeSettingService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly scenes = inject(SceneService);
    private readonly save = inject(SaveService);
    private readonly assets = inject(AssetService);
    private readonly trans = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly inputDevice = inject(InputDeviceService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

    protected readonly modes = LAKE_TIME_MODES;
    protected readonly timeLabelKeys = TIME_LABEL_KEYS;
    protected readonly interrupted = signal(false);

    /**
     * The orbit and everything that steers it. Public for F3D-5, which reads
     * `camera.pull()` as the rod's direction during the wrangle.
     */
    readonly camera = new LakesideCamera({ reducedMotion: this.uiSettings.reduceMotion() });
    protected readonly wrangling = signal(false);
    /** The reel pad's knob, 0..100% across, centred at rest. */
    protected readonly reelKnob = signal(50);
    protected readonly controlsKey = computed(() => CONTROLS_KEYS[this.inputDevice.device()]);

    /** Re-read every `clockCheckMs`, so dusk arrives while the tab is open. */
    private readonly now = signal(new Date());
    private readonly nightTarget = computed(() => lakeNightTarget(this.lakeTime.mode(), this.now()));
    private readonly sceneLine = signal<string | null>(null);

    /** The canvas's accessible name: what later phases say, else the setting. */
    protected readonly description = computed(
        () => this.sceneLine() ?? this.t(SCENE_KEYS[lakeLightingPhase(this.nightTarget())]),
    );

    private scene: LakesideScene | null = null;
    private parkedLoop: ParkableLoop | null = null;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const clock = setInterval(() => this.now.set(new Date()), FISHING_3D.clockCheckMs);

        effect(() => {
            const target = this.nightTarget();
            this.scene?.setNightTarget(target);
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

        let observer: ResizeObserver | null = null;
        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            unbindInput = this.bindInput(canvas);
            try {
                this.scene = new LakesideScene(canvas, {
                    night: this.nightTarget(),
                    reducedMotion: this.uiSettings.reduceMotion(),
                    camera: { step: dt => this.camera.step(dt, this.padForView()) },
                    onContextLost: () => this.interrupt(),
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                });
            } catch (error) {
                console.error('[Lakeside] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.parkPhaser();
            this.fit(canvas);
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(entries => this.fit(canvas, entries[0]));
                observer.observe(canvas);
            }
            this.scene.start();
            void this.showLeader();
        });

        destroyRef.onDestroy(() => {
            clearInterval(clock);
            unbindInput();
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

    /**
     * The wrangle is on or off (F3D-5, on the machine's phase): the left
     * stick and the arrows become the rod, and touch gets the reel pad.
     */
    setWrangling(on: boolean): void {
        this.camera.setWrangling(on);
        this.wrangling.set(on);
        this.reelKnob.set(50);
    }

    protected reelDown(event: PointerEvent): void {
        const pad = event.currentTarget as HTMLElement;
        pad.setPointerCapture?.(event.pointerId);
        this.reelMove(event);
    }

    protected reelMove(event: PointerEvent): void {
        const pad = event.currentTarget as HTMLElement;
        if (event.type === 'pointermove' && !pad.hasPointerCapture?.(event.pointerId)) return;
        const rect = pad.getBoundingClientRect();
        if (rect.width <= 0) return;
        const x = Math.min(1, Math.max(-1, ((event.clientX - rect.left) / rect.width) * 2 - 1));
        this.camera.setReelPad(x);
        this.reelKnob.set((x + 1) * 50);
    }

    protected reelUp(): void {
        this.camera.setReelPad(null);
        this.reelKnob.set(50);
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
        const keydown = (event: KeyboardEvent): void => {
            if (event.target !== canvas || event.isComposing) return;
            if (event.ctrlKey || event.metaKey || event.altKey) return;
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
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        // Nothing of ours is drawing any more; the square may as well.
        this.wakePhaser();
    }

    private fit(canvas: HTMLCanvasElement, entry?: ResizeObserverEntry): void {
        const dpr = window.devicePixelRatio || 1;
        const device = entry?.devicePixelContentBoxSize?.[0];
        if (device) {
            this.scene?.resize(device.inlineSize, device.blockSize, dpr);
            return;
        }
        const rect = canvas.getBoundingClientRect();
        this.scene?.resize(rect.width * dpr, rect.height * dpr, dpr);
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
