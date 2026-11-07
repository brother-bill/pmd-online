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
import { LibGameButtonDirective, LibProgressBarComponent, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../core/services/dialog/dialog.service';
import { type InputDevice, InputDeviceService } from '../../core/services/input/input-device.service';
import { InputBindingsService } from '../../core/services/input/input-bindings.service';
import { ServerClock } from '../../core/services/clock/server-clock.service';
import { AssetService } from '../../core/services/asset.service';
import {
    type CatchDestination,
    type FishingCatchView,
    FishingService,
} from '../../core/services/fishing/fishing.service';
import { SaveService } from '../../core/services/save/save.service';
import { SceneService } from '../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../core/services/touch-device/view-3d-touch.service';
import { UiSettingsService } from '../../core/services/ui-settings/ui-settings.service';
import { View3dPinchHintComponent } from '../../shared/components/overlays/view-3d/view-3d-pinch-hint.component';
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
import { bindOrbitInput } from '../../shared/lib/three/orbit-input';
import { PhaserLoopPark } from '../../shared/lib/three/phaser-park';
import { ThreeAutoQuality } from '../../shared/lib/three/three-auto-quality';
import {
    LAKE_ACTION_KEYS,
    LAKE_PHASE_SCENE_KEYS,
    addedLines,
    lakeActionFor,
    lakeActionIdle,
    type LakePhase,
    type TacklePose,
} from './lake-reel';
import { lakeCanvasDevicePixels } from './lake-canvas-size';
import { lakeLightingPhase, lakeNightTarget, lakeTwilightAt } from './lake-time';
import { LakeQualitySettingService } from './lake-quality-setting.service';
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
/** A miss that came off the reel: hooked, then lost. */
const ESCAPED_RESULT = { glyph: '○', key: 'story.fishing.ui.phase.escaped' };

/** The reel's hold prompt follows the device in the player's hands, naming the button. */
const REEL_PROMPT_KEYS: Record<InputDevice, string> = {
    keyboard: 'story.fishing.ui.lake.reel.prompt.keyboard',
    gamepad: 'story.fishing.ui.lake.reel.prompt.gamepad',
    touch: 'story.fishing.ui.lake.reel.prompt.touch',
};

/** From this difficulty up the reel says it is a big one. */
const BIG_FISH_DIFF = 0.55;

const LAKE_PHASES = new Set<LakePhase>(['idle', 'starting', 'wait', 'bite', 'reel', 'landed', 'missed']);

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

const SCENE_KEYS = {
    day: 'story.fishing.ui.lake.scene.day',
    dawn: 'story.fishing.ui.lake.scene.dawn',
    dusk: 'story.fishing.ui.lake.scene.dusk',
    night: 'story.fishing.ui.lake.scene.night',
} as const;

/**
 * Whiscash Pond's lake (doc 44, F3D-1): the scene on its own three.js
 * canvas, filling the pond's full-view overlay (`PondOverlayComponent`).
 *
 * Only ever reached through the overlay's `@defer` block, so this file and
 * everything it imports — three.js above all — is one lazy chunk that is
 * requested when the pond is first opened, and never otherwise.
 *
 * Lifecycle (doc 44 §8.3):
 * - **Open:** the renderer is built on the first render after mount, and
 *   the party leader is put on the jetty (F3D-2) once the save answers; and
 *   Phaser's loop is put to sleep while the lake is up, so two WebGL
 *   contexts never both draw at 60 Hz on a phone. `sleep()`/`wake()` is the
 *   pair Phaser itself uses for a backgrounded tab; the walker cannot move
 *   anyway, because the overlay holds the UI capture.
 * - **Resize:** a ResizeObserver on the canvas, in DEVICE pixels. The
 *   overlay is zoomed by `--ui-magnification` as a CDK pane is, so CSS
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
 * - **The chrome** (Cast, Controls, Recentre — not on a touch device, where
 *   a pinch icon stands in its place until the first pinch — the overlay's
 *   Log / Rods / Leave) is `LibGamepadService`'s through the overlay's input claim: the
 *   d-pad walks focus, A clicks, B leaves.
 * - **The view** polls `activeGamepad()` once a frame and reads only what
 *   the chrome has not bound: the two sticks, the triggers' travel and R3 —
 *   and the strike button, but only while focus is on the lake rather than
 *   on another control, so an A that clicks "Log" does not also cast. On the
 *   action button the poll owns that A, and the bridge's click for the same
 *   press is ignored (`actionClick`). It
 *   reads nothing at all unless the overlay is the surface being driven
 *   (`DialogService.drivesInput`), so a panel or a prompt opened over the
 *   lake does not also swing the camera.
 * - **Keys** reach the view only while the canvas or action button has focus.
 *   The configured strike and camera keys are taken on the window's capture
 *   phase before the overlay's focus navigation. Tab and Esc remain the
 *   overlay's.
 * `LakesideCamera` owns what all of it MEANS; this only forwards events.
 *
 * The reel (F3D-5, doc 44 §2) is one button that follows the line (owner
 * playtest 2026-09-27): **Cast** at rest and after every result, *waiting*
 * while the line is out, **Catch it!** for `BALANCE.fishStrikeWindowMs`
 * after a bite. Nothing casts on its own — opening the pond does not, and a
 * catch or a miss hands the lake back to the player. The bite roll, landing,
 * inventory delivery and reward ledger are owned by `FishingService`.
 * - **The reel** (owner ask 2026-10-21, FriendSlop's hold-to-lift band): the
 *   strike hooks the fish and the same button, HELD, lifts the catch band
 *   (`reel-sim.ts`). Every hold source is merged into one edge for the
 *   service: the strike keys (until their keyup, wherever focus is), a
 *   pointer on the button, the reel panel or anywhere on the lake (a hold
 *   layer over the canvas, so the camera rests), the pad's strike buttons
 *   while down, and — for a screen reader, which cannot hold — a detail-0
 *   click that toggles it. The reel is local; peers only see the pose.
 *   Easy reel (Controls panel) widens the band and calms the fish.
 * - The action button supports the configured keyboard/gamepad binding,
 *   native keyboard activation, and touch pointerdown.
 * - Every frame advances the shared fishing session while a line is out.
 * - **Announcements** (§3.4) are the service's session log, rendered as this
 *   stage's `role="log"` polite region; the bite also goes to an assertive
 *   one. The canvas's name gains a phase line on each phase change.
 * - **Timing (WCAG 2.2.1)**: the Controls panel carries Patient fishing,
 *   which lifts the bite window entirely (same odds, no timer), and a miss
 *   says where to find it.
 */
@Component({
    imports: [LibGameButtonDirective, LibProgressBarComponent, View3dPinchHintComponent],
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
            @if (reel()) {
                <!-- Hold anywhere on the lake to reel (touch and mouse): the
                     whole scene is the reel's button while a fish is on, so
                     the camera rests. The named control is the action
                     button; this is the big target beside it. -->
                <div
                    class="hold-layer"
                    aria-hidden="true"
                    (pointerdown)="holdPointerDown($event)"
                    (pointerup)="holdPointerUp($event)"
                    (pointercancel)="holdPointerUp($event)"
                    (lostpointercapture)="holdPointerUp($event)"
                    (mousedown)="$event.preventDefault()"
                    (contextmenu)="$event.preventDefault()"></div>
            }
            <div class="stage-tools">
                <!-- The controls help (and the settings that change how the
                     lake plays), one press away rather than under the fold
                     (owner, 2026-09-24): a disclosure over the scene. -->
                <button
                    #controlsButton
                    type="button"
                    libGameBtn variant="secondary" class="stage-button"
                    aria-controls="lake-controls-panel"
                    [attr.aria-expanded]="controlsOpen()"
                    (click)="toggleControls()">
                    {{ t('story.fishing.ui.lake.controls.button') }}
                </button>
                <!-- A touch device has no Recenter (owner 2026-11-06, as the
                     camp): the drag and the pinch are the camera, and the
                     pinch icon says so until the first one. -->
                @if (touchDevice()) {
                    <app-view-3d-pinch-hint class="pinch-hint" />
                } @else {
                    <button type="button" libGameBtn variant="secondary" class="stage-button recentre" (click)="camera.recentre()">
                        {{ t('story.fishing.ui.lake.recentre') }}
                    </button>
                }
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
                    <button #controlsClose type="button" libGameBtn variant="secondary" class="stage-button" (click)="closeControls()">
                        {{ t('story.fishing.ui.lake.controls.close') }}
                    </button>
                </div>
                <p id="lake-controls-hint" class="controls-text">{{ controlsText() }}</p>
                <!-- WCAG 2.2.1: the one way to turn the bite's time limit
                     off, reachable before the first cast. -->
                <label class="setting">
                    <input
                        type="checkbox"
                        class="patient"
                        aria-describedby="lake-patient-hint"
                        [checked]="fishing.patientFishing()"
                        (change)="onPatientChange($event)" />
                    {{ t('story.fishing.ui.patient') }}
                </label>
                <p id="lake-patient-hint" class="controls-text hint">{{ t('story.fishing.ui.patientHint') }}</p>
                <!-- The reel's assist: a wider band and a calmer fish. -->
                <label class="setting">
                    <input
                        type="checkbox"
                        class="easy-reel"
                        aria-describedby="lake-easy-reel-hint"
                        [checked]="fishing.easyReel()"
                        (change)="onEasyReelChange($event)" />
                    {{ t('story.fishing.ui.easyReel') }}
                </label>
                <p id="lake-easy-reel-hint" class="controls-text hint">{{ t('story.fishing.ui.easyReelHint') }}</p>
                <!-- D9's quality step (F3D-7): Auto measures, Full and Light pin. -->
                <div class="time" role="group" [attr.aria-label]="t('story.fishing.ui.lake.quality.label')" aria-describedby="lake-quality-hint">
                    <span class="time-label" aria-hidden="true">{{ t('story.fishing.ui.lake.quality.label') }}</span>
                    @for (mode of qualityModes; track mode) {
                        <button
                            type="button"
                            libGameBtn variant="secondary" class="time-button"
                            [attr.aria-pressed]="lakeQuality.mode() === mode"
                            (click)="lakeQuality.setMode(mode)">
                            {{ t(qualityLabelKeys[mode]) }}
                        </button>
                    }
                </div>
                <p id="lake-quality-hint" class="controls-text hint">{{ qualityHint() }}</p>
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
            @if (reel(); as reel) {
                <!-- The reel (owner ask 2026-10-21, FriendSlop's band): the
                     water column with the catch band and the fish, the catch
                     meter beside it, and what to hold. Positions are the
                     game itself, so they move under reduced motion too; only
                     the fish's wiggle stops. -->
                <div
                    class="reel"
                    role="group"
                    [class.reel--still]="reduceMotion()"
                    [attr.aria-label]="t('story.fishing.ui.lake.reel.label')"
                    (pointerdown)="holdPointerDown($event)"
                    (pointerup)="holdPointerUp($event)"
                    (pointercancel)="holdPointerUp($event)"
                    (lostpointercapture)="holdPointerUp($event)"
                    (mousedown)="$event.preventDefault()"
                    (contextmenu)="$event.preventDefault()">
                    <p class="reel-title">{{ reelTitle() }}</p>
                    <div class="reel-body">
                        <div class="reel-column" aria-hidden="true">
                            <div
                                class="reel-band"
                                [class.reel-band--on]="reel.inZone"
                                [style.bottom.%]="reel.zonePos * 100"
                                [style.height.%]="reel.zoneSize * 100"></div>
                            <div class="reel-fish" [style.bottom.%]="reel.fish * 100">
                                <svg viewBox="0 0 32 20" width="30" height="19" focusable="false">
                                    <path d="M2 10 C8 1 20 1 25 10 C20 19 8 19 2 10 Z M25 10 L31 3 L31 17 Z" />
                                    <circle cx="8" cy="8.5" r="1.6" />
                                </svg>
                            </div>
                        </div>
                        <lib-progress-bar
                            class="reel-meter"
                            mode="determinate"
                            orientation="vertical"
                            [value]="reelMeterFill()"
                            [ariaValueText]="reelMeterValueText()"
                            [ariaLabel]="t('story.fishing.ui.lake.reel.meter')"
                            [style.--lib-pb-color]="reelMeterColour()" />
                    </div>
                    <p class="reel-state" [class.reel-state--on]="reel.inZone">
                        <span aria-hidden="true">{{ reel.inZone ? '●' : '○' }}</span>
                        {{ t(reel.inZone ? 'story.fishing.ui.lake.reel.on' : 'story.fishing.ui.lake.reel.off') }}
                    </p>
                    <p class="reel-prompt">{{ reelPrompt() }}</p>
                </div>
            }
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
                    @if (phase() === 'missed' && escaped() && !fishing.easyReel()) {
                        <p class="result-tip">{{ escapedTip() }}</p>
                    } @else if (phase() === 'missed' && !escaped() && !fishing.patientFishing()) {
                        <p class="result-tip">{{ missedTip() }}</p>
                    }
                </div>
            }
            <button
                #actionButton
                type="button"
                libGameBtn class="lake-action"
                [class.lake-action--reel]="action() === 'reel'"
                [attr.aria-disabled]="actionIdle() ? 'true' : null"
                [attr.aria-pressed]="action() === 'reel' ? (holding() ? 'true' : 'false') : null"
                (pointerdown)="actionPointer($event)"
                (pointerup)="holdPointerUp($event)"
                (pointercancel)="holdPointerUp($event)"
                (lostpointercapture)="holdPointerUp($event)"
                (contextmenu)="$event.preventDefault()"
                (keydown)="actionKey($event)"
                (click)="actionClick($event)">
                {{ t(actionKeys[action()]) }}
            </button>
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p class="interrupted-text">{{ t('story.fishing.ui.lake.interrupted') }}</p>
                    <button type="button" libGameBtn variant="secondary" class="action" (click)="leave.emit()">
                        {{ t('story.fishing.ui.leave') }}
                    </button>
                </div>
            }
        </div>
    `,
    styles: [
        `
            /* Screen space: this lives in the pond's zoomed overlay, so
               lengths are real authored px and text sizes are explicit, with
               an explicit unitless line-height (the zoom re-rounds normal). */
            :host {
                display: flex;
                flex-direction: column;
                height: 100%;
                min-height: 0;
            }
            /* The scene IS the view: it takes the whole overlay under the
               pond's bar, down to a floor it stays playable at. */
            .stage {
                position: relative;
                flex: 1 1 auto;
                min-height: 132px;
                background: #0b1422;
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
            /* The global ring (styles.scss) never draws on a canvas, so the
               scene draws its own, on :focus so the pad sees it too. */
            canvas.lake-canvas:focus {
                outline: 2px solid var(--pmd-gold, #ffd54a);
                outline-offset: -2px;
            }
            .stage-tools {
                position: absolute;
                top: 6px;
                right: 6px;
                display: flex;
                align-items: center;
                gap: 6px;
            }
            /* The pinch icon, sized with the buttons' text beside it. */
            .pinch-hint {
                order: -1;
                font-size: calc(14px * var(--ui-font-scale, 1));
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
                /* Capped by the stage and scrolling inside itself: where the
                   scene is short (200% on a small screen) the settings under
                   the controls line must stay reachable (1.4.10). */
                max-height: calc(100% - 20px - max(24px, 44px * var(--ui-dialog-zoom-inv, 1)));
                overflow-y: auto;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
                padding: 8px 10px;
                background: rgba(8, 14, 28, 0.92);
                /* A colour, not --pmd-menu-border: that token is a
                   border-IMAGE value (url(...) 8), which makes a border
                   shorthand invalid, so the declaration was dropped and no
                   edge drawn. White at 0.5 over this panel's rgba(8, 14, 28,
                   >= 0.85) is >= 4.4:1 (WCAG 1.4.11); --hud-panel-border, at
                   0.28, is only 2.4:1. */
                border: 1px solid rgba(255, 255, 255, 0.5);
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
            .controls-text.hint {
                opacity: 0.75;
            }
            .setting {
                display: flex;
                align-items: center;
                gap: 8px;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
                cursor: pointer;
                min-height: 24px;
            }
            .setting input {
                width: 14px;
                height: 14px;
                margin: 0;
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
                border: 1px solid rgba(255, 255, 255, 0.5);
                text-align: center;
            }
            .result-head,
            .result-name,
            .result-where,
            .result-tip {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .result-head {
                color: var(--pmd-gold, #ffd54a);
            }
            .result-tip {
                margin-top: 4px;
                opacity: 0.85;
            }
            .lake-action {
                position: absolute;
                right: 8px;
                bottom: 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px 16px;
            }
            .lake-action[aria-disabled='true'] {
                opacity: 0.6;
            }
            /* The reel's hold surface: over the scene, under every control. */
            .hold-layer {
                position: absolute;
                inset: 0;
                touch-action: none;
                cursor: pointer;
                -webkit-user-select: none;
                user-select: none;
                -webkit-touch-callout: none;
            }
            .reel {
                position: absolute;
                right: 8px;
                top: calc(12px + max(24px, 44px * var(--ui-dialog-zoom-inv, 1)));
                bottom: calc(16px + max(24px, 52px * var(--ui-dialog-zoom-inv, 1)));
                width: 132px;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 6px 8px;
                background: rgba(8, 14, 28, 0.82);
                /* White at 0.5 over this panel is >= 4.4:1 (1.4.11), as the controls panel. */
                border: 1px solid rgba(255, 255, 255, 0.5);
                border-radius: 8px;
                touch-action: none;
                -webkit-user-select: none;
                user-select: none;
                -webkit-touch-callout: none;
                cursor: pointer;
            }
            .reel-title,
            .reel-state,
            .reel-prompt {
                margin: 0;
                text-align: center;
                line-height: 1.35;
            }
            .reel-title {
                font-size: calc(11px * var(--ui-font-scale, 1));
                color: var(--pmd-gold, #ffd54a);
            }
            .reel-state,
            .reel-prompt {
                font-size: calc(9px * var(--ui-font-scale, 1));
            }
            .reel-state {
                color: #ffb4a8;
            }
            .reel-state--on {
                color: #a8f0a0;
            }
            .reel-body {
                flex: 1 1 auto;
                min-height: 80px;
                display: flex;
                gap: 8px;
                align-self: stretch;
                justify-content: center;
            }
            /* The water column (FriendSlop: a deep blue bar with depth lines). */
            .reel-column {
                position: relative;
                width: 52px;
                border-radius: 8px;
                border: 2px solid rgb(110, 170, 220);
                background:
                    repeating-linear-gradient(to top, transparent 0 calc(12.5% - 1px), rgba(255, 255, 255, 0.08) calc(12.5% - 1px) 12.5%),
                    linear-gradient(to top, rgb(10, 36, 64), rgb(22, 74, 118));
                overflow: hidden;
            }
            /* The catch band: bright with a solid edge while on the fish,
               dim with a dashed one while off it (the state line says it in
               words too, 1.4.1). */
            .reel-band {
                position: absolute;
                left: 3px;
                right: 3px;
                box-sizing: border-box;
                border-radius: 6px;
                background: rgba(115, 255, 90, 0.3);
                border: 2px dashed rgba(170, 255, 160, 0.75);
            }
            .reel-band--on {
                background: rgba(115, 255, 90, 0.6);
                border: 2px solid #d4ff3a;
            }
            .reel-fish {
                position: absolute;
                left: 50%;
                width: 30px;
                height: 19px;
                margin-left: -15px;
                transform: translateY(50%);
            }
            .reel-fish svg {
                display: block;
                fill: rgb(13, 20, 31);
                stroke: #fff6dc;
                stroke-width: 1.5;
                animation: reel-wiggle 0.45s ease-in-out infinite alternate;
            }
            .reel-fish circle {
                fill: #fff6dc;
                stroke: none;
            }
            .reel--still .reel-fish svg {
                animation: none;
            }
            @keyframes reel-wiggle {
                from {
                    transform: translateX(-3px) rotate(-6deg);
                }
                to {
                    transform: translateX(3px) rotate(6deg);
                }
            }
            /* The catch meter, a vertical lib-progress-bar: red when nearly
               lost, green when nearly landed (its colour is bound per frame).
               Height auto so the reel body's row stretches it to the column. */
            .reel-meter {
                --lib-pb-track: rgb(40, 44, 52);
                width: 14px;
                height: auto;
                border-radius: 7px;
                border: 1px solid rgba(255, 255, 255, 0.5);
            }
            /* While reeling the button is the big hold target: wider and taller. */
            .lake-action--reel {
                min-width: calc(132px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(52px * var(--ui-dialog-zoom-inv, 1));
                touch-action: none;
                -webkit-user-select: none;
                user-select: none;
                -webkit-touch-callout: none;
            }
            .lake-action--reel[aria-pressed='true'] {
                filter: brightness(1.2);
                outline: 2px solid var(--pmd-gold, #ffd54a);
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
        `,
    ],
})
export class LakesideViewComponent {
    /** The renderer failed; the only fallback is to leave the pond. */
    readonly leave = output<void>();

    protected readonly lakeQuality = inject(LakeQualitySettingService);
    private readonly clock = inject(ServerClock);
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
    /**
     * The line and bobber as the scene draws them. After a catch or a miss
     * they reel in before Cast is offered again (owner report 2026-10-05:
     * the bobber was left in the water under the Cast button). With no scene
     * there is nothing drawn to wait for, so this stays stowed.
     */
    private readonly tacklePose = signal<TacklePose>('stowed');
    protected readonly action = computed(() => lakeActionFor(this.phase(), this.tacklePose()));
    protected readonly actionIdle = computed(() => lakeActionIdle(this.phase(), this.tacklePose()));
    /** The reel's last frame while a fish is on, else null. */
    protected readonly reel = computed(() => (this.phase() === 'reel' ? (this.fishing.snapshot3d()?.reel ?? null) : null));
    /** The miss on show came off the reel: hooked, then lost. */
    protected readonly escaped = computed(() => this.phase() === 'missed' && this.fishing.snapshot3d()?.escaped === true);
    protected readonly result = computed(() => (this.escaped() ? ESCAPED_RESULT : (RESULTS[this.phase()] ?? null)));
    protected readonly reduceMotion = computed(() => this.uiSettings.reduceMotion());
    /** "Reel it in!", or "It's a big one!" for a hard fighter. */
    protected readonly reelTitle = computed(() =>
        this.t((this.reel()?.diff ?? 0) >= BIG_FISH_DIFF ? 'story.fishing.ui.lake.reel.big' : 'story.fishing.ui.phase.reel'),
    );
    /** What to hold, naming the button on the device in the player's hands. */
    protected readonly reelPrompt = computed(() =>
        this.t(REEL_PROMPT_KEYS[this.inputDevice.device()], {
            strike: this.inputDevice.binding(INPUT_ACTIONS.FISHING_STRIKE),
        }),
    );
    /** The meter's fill in percent, to a tenth (finer than a pixel, and no float tail in aria-valuenow). */
    protected readonly reelMeterFill = computed(() => Math.round((this.reel()?.progress ?? 0) * 1000) / 10);
    /** What a reader hears for the meter: tens, so they are not told every frame. */
    protected readonly reelMeterValueText = computed(() => `${Math.round((this.reel()?.progress ?? 0) * 10) * 10}%`);
    /** Red when nearly lost, green when nearly landed (FriendSlop's lerp); the height says it too. */
    protected readonly reelMeterColour = computed(() => {
        const k = this.reel()?.progress ?? 0;
        const mix = (a: number, b: number) => Math.round(a + (b - a) * k);
        return `rgb(${mix(255, 102)}, ${mix(90, 255)}, ${mix(64, 102)})`;
    });
    /** Is the reel being held right now (by anything)? */
    protected readonly holding = signal(false);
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
    private readonly autoQuality = new ThreeAutoQuality(this.lakeQuality, FISHING_3D.autoQuality);
    protected readonly interrupted = signal(false);

    /** The orbit controls are presentation only; the rod is not player-steered. */
    /** A phone or tablet: no Recenter button, and the pinch hint. */
    protected readonly touchDevice = inject(TouchDeviceService).isTouchDevice;
    private readonly touchPrefs = inject(View3dTouchService);
    readonly camera = new LakesideCamera({
        reducedMotion: this.uiSettings.reduceMotion(),
        onPinch: () => this.touchPrefs.markPinchLearned(),
    });
    protected readonly controlsKey = computed(() => CONTROLS_KEYS[this.inputDevice.device()]);
    protected readonly controlsText = computed(() =>
        this.t(this.controlsKey(), { strike: this.inputDevice.binding(INPUT_ACTIONS.FISHING_STRIKE) }),
    );
    /** The controls help panel over the scene (owner, 2026-09-24). */
    protected readonly controlsOpen = signal(false);
    /** While the panel is open the pad's B shuts it, not the pond. */
    private releaseControlsClaim: (() => void) | null = null;
    /** The escape card's pointer to Easy reel, naming the setting and where it lives. */
    protected readonly escapedTip = computed(() =>
        this.t('story.fishing.ui.lake.escapedTip', {
            easy: this.t('story.fishing.ui.easyReel'),
            controls: this.t('story.fishing.ui.lake.controls.button'),
        }),
    );
    /** The miss card's pointer to Patient fishing, naming the setting and where it lives. */
    protected readonly missedTip = computed(() =>
        this.t('story.fishing.ui.lake.missedTip', {
            patient: this.t('story.fishing.ui.patient'),
            controls: this.t('story.fishing.ui.lake.controls.button'),
        }),
    );

    /** `ServerClock.now()`, re-read every `clockCheckMs` and on each re-sync. */
    private readonly now = signal(this.clock.now());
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
    private readonly phaser = new PhaserLoopPark();
    private readonly previousStrikeButtons = new Set<number>();
    /**
     * False until the pad has been read once: an A still down from the walk
     * up to the pier is a button that was ALREADY held, not a press.
     */
    private strikePrimed = false;
    /**
     * What is holding the reel: keys (by physical code), pointers (by id), the
     * pad's strike buttons, and a latch a screen reader's activation toggles.
     * Any one of them holds; the service hears only the merged edge.
     */
    private readonly heldKeys = new Set<string>();
    private readonly heldPointers = new Set<number>();
    private padHeld = false;
    private holdLatch = false;

    constructor() {
        const destroyRef = inject(DestroyRef);
        const clock = setInterval(() => this.readClock(), FISHING_3D.clockCheckMs);
        const unsync = this.clock.onSync(() => this.readClock());
        void this.clock.ensureSynced();
        void this.fishing.loadSettings().catch(error => console.error('[Lakeside] settings could not be read', error));
        // At rest the lake is "ready to cast" — said from the first frame, not
        // only once a line has gone out and come back.
        this.phaseLine.set(this.phaseSceneLine(this.phase()));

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
                untracked(() => this.autoQuality.measure(() => this.scene));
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
                    onTacklePose: pose => this.tacklePose.set(pose),
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                });
            } catch (error) {
                console.error('[Lakeside] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.scene.setQuality(this.quality());
            this.phaser.park(this.scenes.getCurrentScene()?.game);
            this.fit(canvas);
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(entries => this.fit(canvas, entries[0]));
                observer.observe(canvas);
            }
            this.scene.start();
            this.autoQuality.measure(() => this.scene);
            // No cast here (owner playtest 2026-09-27): the lake opens at
            // rest, with Cast focused, and the player throws the line.
            void this.showLeader();
        });
        // Focus moves on to Cast once the lake is here — unless the player has
        // already gone somewhere more specific than the surface around it.
        afterNextRender(() => {
            const active = this.host.nativeElement.ownerDocument.activeElement;
            if (!active || active === active.ownerDocument.body || active.contains(this.host.nativeElement)) {
                this.actionButton().nativeElement.focus();
            }
        });

        this.bindReel();

        destroyRef.onDestroy(() => {
            // A cast never outlives the view drawing it.
            if (this.fishing.active()) void this.fishing.leave();
            clearInterval(clock);
            unsync();
            unbindInput();
            uninstallProbe();
            this.releaseControlsClaim?.();
            this.releaseControlsClaim = null;
            observer?.disconnect();
            this.autoQuality.cancel();
            this.scene?.dispose();
            this.scene = null;
            this.phaser.wake();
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

    /**
     * The one button, whatever it says now: Cast throws a line (from rest or
     * after a result), Catch it! strikes the bite, and a line in the water
     * has nothing to press for.
     */
    protected act(): void {
        // A press can arrive in the same task as the phase change it
        // follows (the strike that landed the catch, echoed), before the
        // edge effect has run: take the edge now, so a reel-in that has just
        // begun already holds Cast back.
        this.syncPhase();
        switch (this.action()) {
            case 'strike':
                this.fishing.press();
                break;
            case 'reel':
                // Held, not pressed: the caller records what is holding it.
                break;
            case 'cast':
                if (!this.interrupted()) void this.fishing.cast();
                break;
            default:
                break;
        }
    }

    /** Easy reel, from the Controls panel. Applies from the next strike. */
    protected onEasyReelChange(event: Event): void {
        void this.fishing.setEasyReel((event.target as HTMLInputElement).checked);
    }

    /** Patient fishing, from the Controls panel. Applies from the next cast. */
    protected onPatientChange(event: Event): void {
        void this.fishing.setPatientFishing((event.target as HTMLInputElement).checked);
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

    /** A mouse or a finger acts on pointerdown, not release. */
    protected actionPointer(event: PointerEvent): void {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.act();
        // The strike that hooked the fish keeps going as the reel's hold.
        if (this.phase() === 'reel') this.holdPointerDown(event);
    }

    /** A finger or the mouse on the reel (the button, the panel or the lake behind). */
    protected holdPointerDown(event: PointerEvent): void {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        if (this.phase() !== 'reel') return;
        event.preventDefault();
        try {
            (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
        } catch {
            // jsdom and some pens cannot capture; the release still lands on the element.
        }
        this.heldPointers.add(event.pointerId);
        this.syncHold();
    }

    protected holdPointerUp(event: PointerEvent): void {
        if (!this.heldPointers.delete(event.pointerId)) return;
        this.syncHold();
    }

    /** Space / Enter act on keydown — Space's own click waits for keyup. */
    protected actionKey(event: KeyboardEvent): void {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        // Cancelling the keydown also cancels the button's own click for it.
        event.preventDefault();
        if (!event.repeat) this.actAndHold(event);
    }

    /** A key press acts, and — once a fish is on — holds the reel until that key comes up. */
    private actAndHold(event: KeyboardEvent): void {
        this.act();
        if (this.phase() !== 'reel') return;
        this.heldKeys.add(event.code || event.key);
        this.syncHold();
    }

    /** Merge every hold source into one edge for the service. */
    private syncHold(): void {
        const on =
            this.phase() === 'reel' &&
            (this.heldKeys.size > 0 || this.heldPointers.size > 0 || this.padHeld || this.holdLatch);
        if (on === this.holding()) return;
        this.holding.set(on);
        this.fishing.setReelHold(on);
    }

    /** Drop every hold (the reel ended, the window lost focus). */
    private releaseHolds(): void {
        this.heldKeys.clear();
        this.heldPointers.clear();
        this.padHeld = false;
        this.holdLatch = false;
        this.syncHold();
    }

    /**
     * Only a click nobody pressed a pointer or a key for (detail 0): a
     * screen reader's activation, or the pad's A, which the dialog bridge
     * delivers as `element.click()`. A pointer's click already acted on
     * pointerdown.
     *
     * The pad's strike binding is the frame poll's (`checkStrikeButtons`,
     * rising edge only), so a detail-0 click while one of those buttons is
     * down is the bridge echoing that same press. Acting on both struck the
     * bite and then cast straight over the catch (owner bug, 2026-09-29) —
     * the touch deck's on-screen A takes the same two paths. An A that is
     * NOT the strike binding is still this button's click.
     */
    protected actionClick(event: MouseEvent): void {
        if (event.detail !== 0 || this.padStrikeDown()) return;
        // A screen reader's activation cannot hold: on the reel it toggles
        // the hold instead (press to lift, press again to let go).
        if (this.phase() === 'reel') {
            this.holdLatch = !this.holdLatch;
            this.syncHold();
            return;
        }
        this.act();
    }

    /** Is any button of the player's FISHING_STRIKE binding down on the pad right now? */
    private padStrikeDown(): boolean {
        const pad = activeGamepad();
        return (
            !!pad &&
            this.bindings.buttonsFor(INPUT_ACTIONS.FISHING_STRIKE).some(button => padButtonPressed(pad, button))
        );
    }

    /** One frame advances the camera and the shared fishing session. */
    private frame(dtSec: number): ReturnType<LakesideCamera['step']> {
        const raw = activeGamepad();
        const drives = this.dialogs.drivesInput(this.host.nativeElement);
        const pose = this.camera.step(dtSec, drives ? raw : null);
        this.checkStrikeButtons(raw, drives && this.focusOnLake());
        if (this.fishing.active()) {
            this.fishing.advance();
        }
        return pose;
    }

    private readClock(): void {
        this.now.set(this.clock.now());
    }

    /**
     * A rising edge of the player's FISHING_STRIKE binding casts or strikes.
     * The held set is tracked whether or not the lake may act, so an A that
     * closed a panel over the lake is still held when the lake gets the pad
     * back — and is not read as a fresh press there.
     */
    private checkStrikeButtons(pad: Gamepad | null, mayAct = true): void {
        if (!pad) {
            this.previousStrikeButtons.clear();
            this.strikePrimed = true;
            if (this.padHeld) {
                this.padHeld = false;
                this.syncHold();
            }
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
        const primed = this.strikePrimed;
        this.strikePrimed = true;
        if (risingEdge && primed && mayAct) this.act();
        // On the reel the same buttons are a hold, for as long as they stay down.
        const padHeld = this.phase() === 'reel' && primed && mayAct && pressed.size > 0;
        if (padHeld !== this.padHeld) {
            this.padHeld = padHeld;
            this.syncHold();
        }
    }

    /**
     * Is the pad's strike the lake's to take? Not while focus is on some
     * other control — there the same A is that control's click, and one
     * press must not open the Log and cast too.
     */
    private focusOnLake(): boolean {
        const active = this.host.nativeElement.ownerDocument.activeElement as HTMLElement | null;
        if (!active || active === this.canvas().nativeElement || active === this.actionButton().nativeElement) {
            return true;
        }
        return !active.matches('button, input, select, textarea, a[href], [role="button"], [role="checkbox"]');
    }

    /** Phase edges, stop results, the log and the catch — each once, as they change. */
    private bindReel(): void {
        effect(() => {
            const phase = this.phase();
            untracked(() => this.syncPhase(phase));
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

    private phaseSceneLine(phase: LakePhase): string | null {
        const key = LAKE_PHASE_SCENE_KEYS[phase];
        const params = phase === 'landed' ? { catch: this.fishing.lastCatch()?.label ?? '' } : undefined;
        return key ? this.t(key, params) : null;
    }

    /** Take the phase edge once, from whichever hears of it first: the effect or a press. */
    private syncPhase(phase: LakePhase = this.phase()): void {
        if (phase === this.lastPhase) return;
        this.lastPhase = phase;
        this.onPhaseEdge(phase);
    }

    private onPhaseEdge(phase: LakePhase): void {
        this.scene?.setReelPhase(phase);
        // Off the reel nothing holds: a key still down from it is not a hold on the next one.
        if (phase !== 'reel') this.releaseHolds();
        this.phaseLine.set(this.phaseSceneLine(phase));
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

    /** Forward the canvas's pointers and keys to the camera; returns the unbind. */
    private bindInput(canvas: HTMLCanvasElement): () => void {
        const action = this.actionButton().nativeElement;
        const host = this.host.nativeElement;
        return bindOrbitInput(canvas, this.camera, {
            keydown: event => {
                // Escape shuts the controls help first, from anywhere in the
                // view — stopped here, on the window's capture phase, so the
                // pond overlay's own Escape (on the document) never sees it.
                if (event.key === 'Escape' && this.controlsOpen() && host.contains(event.target as Node)) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.closeControls();
                    return 'done';
                }
                // The scene's configured strike works while focus is on either
                // the canvas or its action button. Other camera keys stay local.
                if ((event.target !== canvas && event.target !== action) || event.isComposing) return 'done';
                if (event.ctrlKey || event.metaKey || event.altKey) return 'done';
                const strike =
                    this.bindings.actionFor(event, [INPUT_ACTIONS.FISHING_STRIKE]) === INPUT_ACTIONS.FISHING_STRIKE;
                const canvasActivation = event.target === canvas && event.key === 'Enter';
                if (strike || canvasActivation) {
                    event.preventDefault();
                    event.stopPropagation();
                    if (!event.repeat) this.actAndHold(event);
                    return 'done';
                }
                // A camera key is stopped on the window's capture phase, so
                // the overlay's focus walk (arrows, WASD) does not hear it.
                // InputDeviceService's own window-capture listener was added
                // first, so the help line still flips to the keyboard's.
                return 'camera';
            },
            // Wherever focus has gone, the key that holds the reel lets go of it.
            keyup: event => {
                if (this.heldKeys.delete(event.code || event.key)) this.syncHold();
            },
            release: () => {
                if (this.heldKeys.size > 0) {
                    this.heldKeys.clear();
                    this.syncHold();
                }
            },
        });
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
            tacklePose: () => this.tacklePose(),
            description: () => this.description(),
        };
        api['lakeside'] = probe;
        return () => {
            if (api['lakeside'] === probe) delete api['lakeside'];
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
        if (this.fishing.active()) void this.fishing.leave();
        this.autoQuality.cancel();
        this.scene?.dispose();
        this.scene = null;
        this.interrupted.set(true);
        // Nothing of ours is drawing any more; the square may as well.
        this.phaser.wake();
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
}
