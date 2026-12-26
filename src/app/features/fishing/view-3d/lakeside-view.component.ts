import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    ElementRef,
    afterNextRender,
    computed,
    effect,
    inject,
    input,
    isDevMode,
    linkedSignal,
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import {
    ConnectionHealthService,
    LibGameButtonDirective,
    LibGamepadHapticsService,
    LibProgressBarComponent,
    LibSoundFxService,
    type LibGamepadRumble,
} from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';

import { DialogService } from '../../../core/services/dialog/dialog.service';
import { formatBoundPrompt, type InputDevice, InputDeviceService } from '../../../core/services/input/input-device.service';
import { InputBindingsService } from '../../../core/services/input/input-bindings.service';
import { ServerClock } from '../../../core/services/clock/server-clock.service';
import { AssetService } from '../../../core/services/asset.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { GraphicsAutoRun } from '../../../core/services/graphics/graphics-auto-run';
import { ModelPrefetchService } from '../../../core/services/graphics/model-prefetch.service';
import { environment } from '../../../../environments/environment';
import { GraphicsSettingsService, type GraphicsStepDown } from '../../../core/services/graphics/graphics-settings.service';
import { graphicsStepDownNotice } from '../../../core/services/graphics/graphics-step-down-notice';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import {
    type CatchDestination,
    type FishingCatchView,
    FishingService,
} from '../services/fishing.service';
import type { AnglerPhase } from '../lib/pier/lake-phase';
import { LakeCheerService } from '../services/lake-cheer.service';
import { LakeSpeechService } from '../services/lake-speech.service';
import { PierService } from '../services/pier.service';
import { SaveService } from '../../../core/services/save/save.service';
import { SceneService } from '../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../../core/services/touch-device/view-3d-touch.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { PhoneLayoutService } from '../../dungeon/services/phone-layout/phone-layout.service';
import { PageOwnerService } from '../../../core/services/input/page-owner.service';
import { HudDockLaneComponent } from '../../../shared/components/overlays/hud-dock/hud-dock-lane.component';
import { HudDockService } from '../../../shared/components/overlays/hud-dock/hud-dock.service';
import { View3dCameraToolsComponent } from '../../home/ui/view-3d-hint/view-3d-camera-tools.component';
import { View3dPinchHintComponent } from '../../home/ui/view-3d-hint/view-3d-pinch-hint.component';
import {
    Camp3dControls,
    bindCamp3dInput,
    camp3dCameraCommand,
    camp3dCameraRoutes,
    camp3dCameraTools,
    type Camp3dKeyGate,
} from '../../home/view-3d/camp/camp-3d-input';
import { home3dTriggersFree } from '../../home/view-3d/home/home-3d-input';
import {
    CAMP_3D_CAMERA_ACTIONS,
    FISHING_ACTIONS,
    GLOBAL_ACTIONS,
    INPUT_ACTIONS,
    type InputAction,
} from '../../../shared/config/input-bindings.config';
import { pondRegistry } from '../../home/config/season-models.config';
import { campSeasonFor } from '../../../shared/config/pack-seasons.config';
import { FISHING_3D } from '../config/fishing-3d.config';
import type { FishTier } from '../../../shared/config/fishing/fishing.config';
import { BALANCE } from '../../../shared/config/balance.config';
import { UI_SFX_VOLUME, type UiSfxKey } from '../../../shared/config/ui-sfx.config';
import { keyName, padButtonName, padNamesJoined } from '../../../shared/lib/controls-labels/controls-labels';
import { activeGamepad, padButtonPressed } from '../../../shared/lib/input/gamepad-poll';
import { acceptsTypedText } from '../../../shared/lib/input/typed-text';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { spriteVariantFor } from '../../../shared/lib/sprites/sprite-variant';
import { PhaserLoopPark } from '../../../shared/lib/three/phaser-park';
import { previewModelRegistry, storedModelPreview } from '../../../shared/lib/three/model-preview';
import { StageSetCamera } from '../../../shared/lib/three/stage-set-camera';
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
import { lakeLightingPhase, lakeNightTarget, lakeTwilightAt, type LakePaletteStop } from './lake-time';
import { FestivalAfterglowService } from '../../story/services/festival-afterglow.service';
import { lakeOpenDistance } from './lake-layout';
import { LakesideLabelsComponent } from './lakeside-labels.component';
import { LakesideScene } from './lakeside-scene';

/**
 * The actions whose keys the camera must never take, whatever they are
 * bound to: the reel's strike, the pond's leave and the report shortcut.
 * Cheer's is the camera's too, for a player who bound it there, except while
 * there is somebody to cheer for (`isCheerKey`).
 */
const LAKE_RESERVED_KEYS: readonly InputAction[] = [...FISHING_ACTIONS, ...GLOBAL_ACTIONS].filter(action => action !== INPUT_ACTIONS.FISHING_CHEER);

/** The actions the lake answers on the pad, whatever they are bound to: such a button is not the emote wheel's. */
const LAKE_PAD_ACTIONS: readonly InputAction[] = [...FISHING_ACTIONS, ...CAMP_3D_CAMERA_ACTIONS];

/** The canvas's described-by line follows the device in the player's hands. */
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

/** What the card says once Keep or Let it go was chosen. */
const CHOICE_KEYS: Record<'kept' | 'released', string> = {
    kept: 'story.fishing.ui.choice.kept',
    released: 'story.fishing.ui.choice.released',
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
};

/** Visible log lines on the stage; the whole session log is the service's. */
const LOG_LINES_SHOWN = 3;

/**
 * Pad rumbles for the bite and the catch: the same two motors, the bite
 * held longer. The catch is the lib's `confirm` preset, which was lifted
 * from it.
 */
const RUMBLE: Readonly<Record<'bite' | 'catch', LibGamepadRumble>> = {
    bite: { strong: 0.6, weak: 0.4, durationMs: 200 },
    catch: { strong: 0.6, weak: 0.4, durationMs: 80 },
};

const SCENE_KEYS = {
    day: 'story.fishing.ui.lake.scene.day',
    dawn: 'story.fishing.ui.lake.scene.dawn',
    dusk: 'story.fishing.ui.lake.scene.dusk',
    night: 'story.fishing.ui.lake.scene.night',
} as const;

/** Said after the setting while a festival's lanterns are in the sky (`festival-afterglow.ts`). */
const SKY_LANTERNS_KEY = 'story.fishing.ui.lake.scene.lanterns';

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
 *   (the gate passed, the driver said no) lands on the same message, and so
 *   does a frame that throws, reported to `CrashReportService` first.
 * - **Detail** is Settings → Video's (#3531), the store the camp and the
 *   home room read, applied live by two effects (`setGraphics`,
 *   `setLimits`). Auto runs here as in the camp (`GraphicsAutoRun`): it
 *   guesses from the context's GPU before the first frame, probes the first
 *   frames, then watches, and a step down is said once per device.
 *
 * Accessibility (§3.4): the canvas is `role="img"` with a name that states
 * the scene. `setSceneDescription()` is the hook later phases use to say
 * what is happening ("the bobber is floating"); it is a name that changes on
 * phase change, never per frame.
 *
 * The camera (doc 56 §4, as the camp's): a `StageSetCamera` on
 * `FISHING_3D.camera`, with a fixed pitch, a few azimuth stops that lean
 * round the leader, a clamped zoom and the pivot held on the leader. Its
 * input is the camp's own, `Camp3dControls` over `camp3dCameraRoutes`, so
 * the player's camera bindings (`CAMP_CAMERA_TURN_*`, `HOME_CAMERA_ZOOM_*`,
 * `HOME_CAMERA_RECENTRE`) turn, zoom and recentre both views. No drag
 * orbits; the wheel and a pinch zoom. Every gesture has a named button
 * twin in the camp's strip (`View3dCameraToolsComponent`, WCAG 2.5.7) at
 * the top right: the full strip with Recenter labelled on a desktop; on a
 * touch device the compact one (the turns behind a fold the device
 * remembers, `View3dTouchService`) and the pinch hint beside it.
 *
 * Input (F3D-3, doc 44 §1.5) — the app's two input worlds, kept apart:
 * - **The chrome** (Cast, the camera strip, the overlay's Log / Rods /
 *   Leave) is `LibGamepadService`'s through the overlay's input claim: the
 *   d-pad walks focus, A clicks, B leaves.
 * - **The view** polls `activeGamepad()` once a frame and reads only what
 *   the chrome has not bound: the camera's pad routes (a right-stick flick
 *   turns, LT/RT zoom while no list pages on them, R3 recentres) — and the
 *   strike button, but only while focus is on the lake rather than on
 *   another control, so an A that clicks "Log" does not also cast. On the
 *   action button the poll owns that A, and the bridge's click for the same
 *   press is ignored (`actionClick`). It reads nothing at all unless the
 *   overlay is the surface being driven (`DialogService.drivesInput`), so a
 *   panel or a prompt opened over the lake does not also swing the camera.
 * - **Keys**: the configured strike (and Enter on the canvas) acts while
 *   the canvas or the action button has focus, on the window's capture
 *   phase before the overlay's focus navigation. The camera's keys are
 *   taken anywhere in the view (`lakeCameraKeyGate`), never one bound to
 *   the reel, the pond's leave or the report shortcut, and never typed
 *   text. Tab and Esc remain the overlay's.
 *
 * The reel (F3D-5, doc 44 §2) is one button that follows the line (owner
 * playtest 2026-09-27): **Cast** at rest and after every result, *waiting*
 * while the line is out, **Catch it!** once a bite is on, for as long as
 * the player takes: a bite has no timer (owner 2026-11-20). Nothing casts
 * on its own — opening the pond does not, and a catch or a miss hands the
 * lake back to the player. The bite roll, landing,
 * inventory delivery and reward ledger are owned by `FishingService`.
 * - **The reel** (owner ask 2026-10-21, FriendSlop's hold-to-lift band): the
 *   strike hooks the fish and the same button, HELD, lifts the catch band
 *   (`reel-sim.ts`). Every hold source is merged into one edge for the
 *   service: the strike keys (until their keyup, wherever focus is), a
 *   pointer on the button, the reel panel or anywhere on the lake (a hold
 *   layer over the canvas, so the camera rests), the pad's strike buttons
 *   while down, and — for a screen reader, which cannot hold — a detail-0
 *   click that toggles it. The reel is local; peers only see the pose.
 * - The action button supports the configured keyboard/gamepad binding,
 *   native keyboard activation, and touch pointerdown.
 * - Every frame advances the shared fishing session while a line is out.
 * - **The chat** (owner 2026-12-26) is the town's own widget, drawn here
 *   through the HUD dock (`HudDockView`) while no side panel is open
 *   (`covered`). At rest it leaves every key to the lake but its own (T, Y, /);
 *   composing it claims the pad and the arrow keys, so nothing typed casts or
 *   reels. The line stays out meanwhile: a bite waits, and closing the chat
 *   puts focus back on the action button.
 * - **The emote wheel** (doc 108 §4) opens over the lake while
 *   `emotesAllowed`. It claims the pad and holds focus while it is up, so no
 *   press made in it reaches the reel or the camera, and closing it puts focus
 *   back on the action button too. Where the chat rests as its icon, the
 *   wheel's own Emotes button docks beside it. A pad button the player has
 *   given the lake (`LAKE_PAD_ACTIONS`) is never the wheel's as well.
 * - **The other anglers' names, bubbles and emotes** (doc 108 §4) are
 *   `LakesideLabelsComponent`, placed on each drawn frame from the heads the
 *   scene reports; what is said is `LakeSpeechService`'s.
 * - **A rare catch** (doc 108 §4) is one line under the log and a Cheer
 *   button, `LakeCheerService`'s: they wait out your own bite, the reel and a
 *   side panel. Cheer is pressed with its own key or pad button
 *   (`FISHING_CHEER`) from anywhere on the lake, or the button, which never
 *   takes focus by itself; when it goes with focus on it, focus goes back to
 *   the action button.
 * - **Announcements** (§3.4) are the service's session log, rendered as this
 *   stage's `role="log"` polite region; the bite also goes to an assertive
 *   one. The canvas's name gains a phase line on each phase change.
 * - **Timing (WCAG 2.2.1)**: there is one fishing mechanic and it has no
 *   time limit: the bite waits for the strike, and the reel is as gentle as
 *   the old Easy reel option (`BALANCE.fishReel.calm`), one button held.
 */
@Component({
    imports: [HudDockLaneComponent, LakesideLabelsComponent, LibGameButtonDirective, LibProgressBarComponent, View3dCameraToolsComponent, View3dPinchHintComponent],
    providers: [LakeSpeechService, LakeCheerService],
    selector: 'app-lakeside-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        <div class="stage" [class.touch]="touchDevice()">
            <!-- tabindex 0: the canvas takes focus so F3D-3's keys reach it,
                 and a screen reader can land on the scene to hear its name. -->
            <canvas
                #canvas
                class="lake-canvas"
                tabindex="0"
                role="img"
                [attr.aria-label]="description()"
                aria-describedby="lake-controls-hint"></canvas>
            @if (sharedPier && !interrupted()) {
                <!-- Over the canvas and under everything pressed. -->
                <app-lakeside-labels />
            }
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
            <!-- The camera strip (the camp's, WCAG 2.5.7) at the top right,
                 clear of the log (top left) and the side panels (left);
                 on a touch device compact, with the pinch hint beside it. -->
            <div class="stage-corner" data-screen-notice-avoid>
                @if (touchDevice()) {
                    <app-view-3d-pinch-hint />
                }
                <app-view-3d-camera-tools class="stage-tools" [label]="t('story.home.view3d.camera.label')"
                    [tools]="cameraButtons()" (pressed)="pressTool($event)"
                    [collapsible]="touchDevice()" [toggleLabel]="t('story.home.view3d.camera.toggle')"
                    [collapsed]="touchPrefs.toolsCollapsed()" (collapsedChange)="touchPrefs.setToolsCollapsed($event)" />
            </div>
            <!-- What the canvas is described by: the reel and the camera, in
                 the keys or buttons of the device in hand. -->
            <p id="lake-controls-hint" hidden>{{ controlsText() }}</p>
            <!-- Everything drawn over the scene but the camera strip. The left
                 edge is one column, so nothing on it can cover anything else
                 on it: the log at the top, the result card and the chat at the
                 bottom. The reel and the action button hold the right edge. -->
            <div class="stage-hud">
                <div class="stage-top">
                    <!-- The session log (§3.4): the service's lines, newest last.
                         Tracked by an id, not an index, so a full log dropping its
                         oldest line does not re-announce the ones still on show. -->
                    <div class="log" role="log" aria-live="polite" [attr.aria-label]="t('story.fishing.ui.log')">
                        @for (line of logLines(); track line.id) {
                            <p class="log-line pmd-hud-panel" data-screen-notice-avoid>{{ line.text }}</p>
                        }
                    </div>
                    @if (sharedPier) {
                        <!-- Somebody's rare catch, and the cheer for it. The line's
                             box is always there, so it is a live region before it
                             has anything to say; the button is outside it. -->
                        <div class="news" [class.pmd-hud-panel]="cheers.line()" [attr.data-screen-notice-avoid]="cheers.line() ? '' : null">
                            <div role="status" data-said="news">
                                @if (cheers.line(); as line) {
                                    @for (one of [line]; track one.id) {
                                        <p class="news-line">{{ t(one.key, one.params) }}</p>
                                    }
                                }
                            </div>
                            @if (cheers.offered()) {
                                <button
                                    #cheerButton
                                    type="button"
                                    libGameBtn variant="secondary" class="stage-button pmd-hud-btn cheer"
                                    [attr.aria-label]="cheerName()"
                                    (click)="cheer()">
                                    {{ cheerPrompt() }}
                                </button>
                            }
                        </div>
                    }
                </div>
                <!-- The one time-critical moment, said at once (§3.4). -->
                <p class="sr-only" aria-live="assertive">{{ biteAlert() }}</p>
                @if (sharedPier) {
                    <!-- An emote on the pier, in words. A chat line is the chat's to say. -->
                    <div class="sr-only" role="status" data-said="emote">
                        @for (line of speech.said(); track line.id) {
                            <p>{{ line.text }}</p>
                        }
                    </div>
                }
                @if (reel(); as reel) {
                    <!-- The reel (owner ask 2026-10-21, FriendSlop's band): the
                         water column with the catch band and the fish, the catch
                         meter beside it, and what to hold. Positions are the
                         game itself, so they move under reduced motion too; only
                         the fish's wiggle stops. -->
                    <div
                        class="reel pmd-hud-panel"
                        data-screen-notice-avoid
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
                @if (shownResult(); as result) {
                    <!-- In the bottom-left corner, clear of the catch: it lands
                         beside the leader, in the middle of the lower third
                         (Discord 2026-12-12). The player can hide it, and the
                         next result brings it back (owner 2026-12-19). -->
                    <div class="result pmd-hud-panel" data-screen-notice-avoid [attr.data-phase]="phase()">
                        <div class="result-top">
                            <p class="result-head">
                                <span aria-hidden="true">{{ result.glyph }}</span>
                                {{ t(result.key) }}
                            </p>
                            <button
                                type="button"
                                libGameBtn variant="secondary" class="stage-button pmd-hud-btn result-hide"
                                [attr.aria-label]="t('story.fishing.ui.lake.hideResult')"
                                (click)="hideResult()">
                                <span aria-hidden="true">✕</span>
                            </button>
                        </div>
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
                            <!-- Keep or let it go (Discord 2026-12-08): a catch
                                 not chosen for is kept, so Cast stays the
                                 everyday path and these are the choice beside it. -->
                            @if (caught.choice === 'open') {
                                <p class="result-where" id="lake-choice-prompt">{{ t('story.fishing.ui.choice.prompt', { species: caught.label }) }}</p>
                                <div class="result-choice" role="group" aria-labelledby="lake-choice-prompt">
                                    <button type="button" libGameBtn variant="secondary" class="stage-button pmd-hud-btn" (click)="keepCatch()">
                                        {{ t('story.fishing.ui.choice.keep') }}
                                    </button>
                                    <button type="button" libGameBtn variant="secondary" class="stage-button pmd-hud-btn" (click)="releaseCatch()">
                                        {{ t('story.fishing.ui.choice.release') }}
                                    </button>
                                </div>
                            } @else if (caught.choice === 'kept' || caught.choice === 'released') {
                                <p class="result-where">{{ t(choiceKeys[caught.choice]) }}</p>
                            }
                        }
                    </div>
                }
                <button
                    #actionButton
                    type="button"
                    libGameBtn variant="secondary" class="lake-action pmd-hud-btn"
                    data-screen-notice-avoid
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
                <!-- The town's own chat (owner 2026-12-26), after Cast in the
                     Tab order, so Shift+Tab from Cast still reaches Keep and
                     Let it go: its resting panel on a computer, its icon on a
                     touch screen, whose composer is the lane beside the stage.
                     The Emotes button stands beside that icon. -->
                <app-hud-dock-lane class="chat-lane" [class.chat-lane--panel]="!chatCompact()" side="view" />
            </div>
            @if (interrupted()) {
                <!-- A scrim over the dead scene, and the pond's HUD card on it. -->
                <div class="interrupted" role="alert">
                    <div class="interrupted-card pmd-hud-panel">
                        <p class="interrupted-text">{{ t('story.fishing.ui.lake.interrupted') }}</p>
                        <button type="button" libGameBtn variant="secondary" class="stage-button pmd-hud-btn" (click)="leave.emit()">
                            {{ t('story.fishing.ui.leave') }}
                        </button>
                    </div>
                </div>
            }
        </div>
        @if (chatBeside()) {
            <app-hud-dock-lane class="chat-beside" side="beside" />
        }
    `,
    styles: [
        `
            /* Screen space: this lives in the pond's zoomed overlay, so
               lengths are real authored px and text sizes are explicit, with
               an explicit unitless line-height (the zoom re-rounds normal).
               Look (owner 2026-11-20, as the pond's bar): every card drawn
               over the lake (the log lines, the reel, the result, the
               interrupted card) wears .pmd-hud-panel, and
               every button .pmd-hud-btn's resting tokens (styles.scss), so
               the pond reads as one HUD in the game font. Those classes own
               the fill, the frame, the radius and the text colour; the rules
               here are layout and size only. Focus, hover, held (the reel's
               aria-pressed) and disabled are ngx-ui's. */
            :host {
                display: flex;
                height: 100%;
                min-height: 0;
            }
            /* The chat's composer on a phone or any touch screen: beside the
               scene, which gives up the room, so the bar, the reel and Cast
               are never under it. Upright it is a band over the scene, clear
               of the device's own keyboard; on its side a column to the left. */
            .chat-beside {
                order: -1;
                box-sizing: border-box;
                flex: 0 0 auto;
                width: max(44%, min(352px, 60vw));
                max-height: 100%;
                padding: 6px 0 6px 8px;
            }
            @media (orientation: portrait) {
                :host {
                    flex-direction: column;
                }
                .chat-beside {
                    width: auto;
                    max-height: 46%;
                    padding: 6px 8px;
                }
            }
            /* The scene IS the view: it takes the whole overlay under the
               pond's bar, down to a floor it stays playable at. */
            .stage {
                position: relative;
                flex: 1 1 0;
                min-width: 0;
                min-height: 132px;
                background: #0b1422;
                /* The camera strip's font: the camp's on screen, restated
                   through the pane's zoom (the camp editor's rule). Its tap
                   floor is 44 real px (2.5.8), 32 on the compact strip. The
                   reel reads both to sit under the strip. */
                --lake-tool-font: calc(max(12px, calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333));
                --view3d-tool-min: calc(44px * var(--ui-dialog-zoom-inv, 0.3333));
                /* The foot of the strip: its 6px inset, one button (the tap
                   floor or 1.6em of its font) and its 0.3em padding twice. */
                --lake-strip-foot: calc(6px + max(var(--view3d-tool-min), 1.6 * var(--lake-tool-font)) + 0.6 * var(--lake-tool-font));
            }
            .stage.touch {
                --view3d-tool-min: calc(32px * var(--ui-dialog-zoom-inv, 0.3333));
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
            /* The canvas still takes focus (tabindex 0: the strike and Enter
               act while it holds focus, and a screen reader lands on the
               scene to hear its name), and the global ring (ngx-ui's
               game-focus-ring, styles.scss) never draws on a canvas: its
               inset ring would paint under the drawn pixels. So the scene
               draws its own, on :focus so the pad sees it too. The one
               interaction rule left here (lib-allowlist.mjs). */
            canvas.lake-canvas:focus {
                outline: 2px solid var(--pmd-gold, #ffd54a);
                outline-offset: -2px;
            }
            .stage-corner {
                position: absolute;
                top: 6px;
                right: 6px;
                z-index: 1;
                max-width: calc(100% - 12px);
                display: flex;
                align-items: center;
                justify-content: flex-end;
                gap: 0.4em;
                font-size: var(--lake-tool-font);
                line-height: 1.35;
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
            /* The scrim is the HUD's translucent panel colour; the card on
               it is .pmd-hud-panel. */
            .interrupted {
                position: absolute;
                inset: 0;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 8px;
                background: var(--pmd-panel-bg);
            }
            .interrupted-card {
                max-width: min(360px, 90%);
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 8px;
                padding: 10px 14px;
                text-align: center;
            }
            .interrupted-text {
                margin: 0;
                font-size: calc(11px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .stage-hud {
                position: absolute;
                inset: 0;
                box-sizing: border-box;
                padding: 6px 8px 8px;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
                pointer-events: none;
            }
            .stage-hud > :is(.reel, .result, .lake-action) {
                pointer-events: auto;
            }
            /* The chat gives way before the log or the result does. */
            .chat-lane {
                flex: 0 1 auto;
                max-width: 100%;
            }
            /* The chat's icon and the Emotes button, side by side. The gap
               clears the unread count on the icon's corner. */
            .chat-lane:not(.chat-lane--panel) {
                flex-flow: row wrap;
                gap: 0.75em;
            }
            /* No wider than the result card, for its reason; the headroom is
               the panel's name and buttons, which ride its top edge. */
            .chat-lane--panel {
                width: 40%;
                padding-top: 0.6em;
            }
            .stage-top {
                flex: none;
                margin-bottom: auto;
                max-width: 55%;
                display: flex;
                flex-direction: column;
                align-items: flex-start;
                gap: 6px;
            }
            .news.pmd-hud-panel {
                padding: 4px 8px;
            }
            .news-line {
                margin: 0;
                overflow-wrap: anywhere;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .cheer {
                margin-top: 4px;
                pointer-events: auto;
            }
            .log {
                display: flex;
                flex-direction: column;
                gap: 2px;
                pointer-events: none;
            }
            /* Upright, the camera strip reaches over the left column, so the
               news starts under it, however few lines the log has. */
            @media (orientation: portrait) {
                .log:not(:last-child) {
                    min-height: calc(var(--lake-strip-foot) - 6px);
                }
            }
            .log-line {
                margin: 0;
                padding: 2px 6px;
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
            /* Bottom left, over the chat's place, and no wider than 40%:
               the leader and the catch stand at the middle of the scene
               (right of it on a portrait phone), so the card never covers
               what was caught. */
            .result {
                flex: none;
                max-width: 40%;
                box-sizing: border-box;
                padding: 6px 10px;
                text-align: start;
            }
            .result-top {
                display: flex;
                align-items: flex-start;
                justify-content: space-between;
                gap: 6px;
            }
            .result-hide {
                flex: none;
                padding: 2px 6px;
            }
            .result-head,
            .result-name,
            .result-where {
                margin: 0;
                font-size: calc(10px * var(--ui-font-scale, 1));
                line-height: 1.35;
            }
            .result-head {
                align-self: center;
                color: var(--pmd-gold, #ffd54a);
            }
            .result-choice {
                display: flex;
                flex-wrap: wrap;
                justify-content: flex-start;
                gap: 6px;
                margin-top: 4px;
            }
            .lake-action {
                position: absolute;
                right: 8px;
                bottom: 8px;
                font-size: calc(12px * var(--ui-font-scale, 1));
                padding: 6px 16px;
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
                /* Under the camera strip, with a 6px gap. */
                top: calc(var(--lake-strip-foot) + 6px);
                bottom: calc(16px + max(24px, 52px * var(--ui-dialog-zoom-inv, 1)));
                width: 132px;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                gap: 4px;
                padding: 6px 8px;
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
            /* Off the fish: the HUD's caution; on it: its clear-to-go. Never
               colour alone: the glyph (open or filled dot) and the words say
               it too (1.4.1). */
            .reel-state {
                color: var(--pmd-warn);
            }
            .reel-state--on {
                color: var(--pmd-ok);
            }
            .reel-body {
                flex: 1 1 auto;
                min-height: 80px;
                display: flex;
                gap: 8px;
                align-self: stretch;
                justify-content: center;
            }
            /* The water column (FriendSlop: a deep blue bar with depth lines),
               framed in the HUD's ring colour, 3:1 or better on the panel. */
            .reel-column {
                position: relative;
                width: 52px;
                border-radius: 6px;
                border: 2px solid var(--dhud-frame, rgba(168, 192, 255, 0.55));
                background:
                    repeating-linear-gradient(to top, transparent 0 calc(12.5% - 1px), rgba(255, 255, 255, 0.08) calc(12.5% - 1px) 12.5%),
                    linear-gradient(to top, rgb(10, 36, 64), rgb(22, 74, 118));
                overflow: hidden;
            }
            /* The catch band: the HUD's green (its HP-ok meter), bright with
               a solid edge while on the fish, dim with a dashed one in the
               dim text colour while off it (the state line says it in words
               too, 1.4.1). */
            .reel-band {
                position: absolute;
                left: 3px;
                right: 3px;
                box-sizing: border-box;
                border-radius: 4px;
                background: rgba(79, 209, 107, 0.28);
                border: 2px dashed var(--dhud-text-dim, #c6d0e8);
            }
            .reel-band--on {
                background: rgba(79, 209, 107, 0.6);
                border: 2px solid var(--dhud-hp-ok, #4fd16b);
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
                --lib-pb-track: var(--dhud-track, rgba(0, 0, 0, 0.6));
                width: 14px;
                height: auto;
                border-radius: 7px;
                border: 1px solid var(--dhud-frame, rgba(168, 192, 255, 0.55));
            }
            /* While reeling the button is the big hold target: wider and
               taller. Held, it is aria-pressed, ngx-ui's selected look. */
            .lake-action--reel {
                min-width: calc(132px * var(--ui-dialog-zoom-inv, 1));
                min-height: calc(52px * var(--ui-dialog-zoom-inv, 1));
                touch-action: none;
                -webkit-user-select: none;
                user-select: none;
                -webkit-touch-callout: none;
            }
        `,
    ],
})
export class LakesideViewComponent {
    /** A side panel of the pond's stands over the lake's left edge, where the chat is: the chat stands down. */
    readonly covered = input(false);
    /** The renderer failed; the only fallback is to leave the pond. */
    readonly leave = output<void>();

    private readonly graphics = inject(GraphicsSettingsService);
    /** The tier manifest and any model bytes fetched ahead, as the camp's view reads them. */
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly connectionHealth = inject(ConnectionHealthService, { optional: true });
    private readonly crashReports = inject(CrashReportService);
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
    private readonly haptics = inject(LibGamepadHapticsService);
    protected readonly fishing = inject(FishingService);
    private readonly afterglow = inject(FestivalAfterglowService);
    private readonly pier = inject(PierService);
    protected readonly speech = inject(LakeSpeechService);
    protected readonly cheers = inject(LakeCheerService);
    protected readonly sharedPier = BALANCE.sharedPier;
    private readonly labels = viewChild(LakesideLabelsComponent);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    private readonly actionButton = viewChild.required<ElementRef<HTMLButtonElement>>('actionButton');
    private readonly cheerButton = viewChild<ElementRef<HTMLButtonElement>>('cheerButton');

    protected readonly actionKeys = LAKE_ACTION_KEYS;
    protected readonly landedInKeys = LANDED_IN_KEYS;
    protected readonly choiceKeys = CHOICE_KEYS;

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
    /** The player hid the card; the next phase (a cast, then the next result) brings it back. */
    private readonly resultHidden = linkedSignal({ source: this.phase, computation: () => false });
    /** The result card on show: the result, unless the player hid it. */
    protected readonly shownResult = computed(() => (this.resultHidden() ? null : this.result()));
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

    /** Auto for this lake's life: the guess, the probe and the watch (#3531). */
    private readonly autoRun = new GraphicsAutoRun(this.graphics, step => this.onAutoStepDown(step));
    /**
     * Where Auto's step-down line is said: the one screen notice, as the camp
     * says it, clear of the chat, the deck and this lake's HUD, each of which
     * wears data-screen-notice-avoid (owner 2026-11-30).
     */
    private readonly notices = inject(ScreenNoticeService);
    protected readonly interrupted = signal(false);

    /** A phone or tablet: the compact camera strip and the pinch hint. */
    protected readonly touchDevice = inject(TouchDeviceService).isTouchDevice;
    protected readonly touchPrefs = inject(View3dTouchService);

    // ─── the chat over the lake ───

    private readonly dock = inject(HudDockService);
    private readonly phoneLayout = inject(PhoneLayoutService);
    /** A phone, or any touch screen: the reel, the result and Cast leave no room for a resting panel. */
    protected readonly chatCompact = computed(() => this.touchDevice() || this.phoneLayout.phone());
    /**
     * May the emote wheel open over the lake (doc 108 §4)? With no side
     * panel up, and never on the reel, whose button is a hold.
     */
    private readonly emotesAllowed = computed(() => BALANCE.sharedPier && !this.covered() && this.phase() !== 'reel');
    /** The composer stands beside the scene. */
    protected readonly chatBeside = computed(() => this.dock.items().some(item => item.side() === 'beside'));

    /** The lake's camera: presentation only, the rod is not player-steered. Its pivot is the leader, held. */
    readonly camera = new StageSetCamera({
        reducedMotion: this.uiSettings.reduceMotion(),
        config: FISHING_3D.camera,
        at: { x: FISHING_3D.leaderAnchor[0], z: FISHING_3D.leaderAnchor[2] },
    });
    /** The camp's camera input over that camera: the player's camera bindings, the wheel and a pinch. */
    private readonly controls = new Camp3dControls(this.camera, camp3dCameraRoutes(this.bindings), () =>
        this.touchPrefs.markPinchLearned(),
    );
    /** The camera strip's buttons, named, with the key each stands for: the camp's table. */
    protected readonly cameraButtons = computed(() => {
        this.bindings.bindings();
        return camp3dCameraTools({ turnsOnly: this.touchDevice(), name: key => this.t(key), keysFor: action => this.bindings.keysFor(action) });
    });
    protected readonly controlsKey = computed(() => CONTROLS_KEYS[this.inputDevice.device()]);
    /**
     * The canvas's description: the reel and the camera, each control named
     * from the player's bindings on the device in hand (`keyName` for a key,
     * the pad's own printing for a button), so a remap re-words it.
     */
    protected readonly controlsText = computed(() => {
        this.bindings.bindings();
        const device = this.inputDevice.device();
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        const family = this.inputDevice.padFamily();
        const named = (action: InputAction): string => {
            if (device === 'gamepad') {
                const buttons = this.bindings.buttonsFor(action).map(button => padButtonName(button, t, family));
                return buttons.length ? padNamesJoined(buttons, t) : this.t('story.controls.none');
            }
            const key = this.bindings.keysFor(action)[0];
            return key ? keyName(key, t) : this.t('story.controls.none');
        };
        return this.t(this.controlsKey(), {
            strike: named(INPUT_ACTIONS.FISHING_STRIKE),
            turnLeft: named(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT),
            turnRight: named(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT),
            zoomIn: named(INPUT_ACTIONS.HOME_CAMERA_ZOOM_IN),
            zoomOut: named(INPUT_ACTIONS.HOME_CAMERA_ZOOM_OUT),
            recentre: named(INPUT_ACTIONS.HOME_CAMERA_RECENTRE),
        });
    });

    /** Cheer, with the key or pad button that presses it; bare on touch. */
    protected readonly cheerPrompt = computed(() => this.inputDevice.boundPrompt(this.t('story.fishing.ui.pier.cheer'), INPUT_ACTIONS.FISHING_CHEER));
    /** The same for a screen reader, which reads a pad's glyph out as a symbol. */
    protected readonly cheerName = computed(() =>
        formatBoundPrompt(
            this.inputDevice.spokenBinding(INPUT_ACTIONS.FISHING_CHEER, (key, params) => this.t(key, params as Record<string, string | number>)),
            this.t('story.fishing.ui.pier.cheer'),
        ),
    );

    /** `ServerClock.now()`, re-read every `clockCheckMs` and on each re-sync. */
    private readonly now = signal(this.clock.now());
    private readonly nightTarget = computed(() => lakeNightTarget(this.now()));
    /** Which twilight the blend passes through: dawn before noon, dusk after. */
    private readonly twilight = computed(() => lakeTwilightAt(this.now()));
    private readonly sceneLine = signal<string | null>(null);
    /**
     * A Lantern Festival's afterglow lasts (owner, R14 point 30: "seeing the
     * lanterns in the sky while fishing"): read when the lake opens and at
     * each clock re-read, so the day's turn takes them down.
     */
    private readonly skyLanterns = signal(false);

    /**
     * The canvas's accessible name: an override when one is set, else the
     * setting, how many others are fishing (with none, nothing), and the
     * reel's phase line ("…under the moon and stars. One other is fishing
     * here. The bobber is floating.").
     */
    protected readonly description = computed(() => {
        const override = this.sceneLine();
        if (override !== null) return override;
        const place = this.t(SCENE_KEYS[lakeLightingPhase(this.nightTarget(), this.twilight())]);
        const others = this.pier.count();
        return [
            place,
            this.skyLanterns() && this.t(SKY_LANTERNS_KEY),
            others > 0 && (others === 1 ? this.t('story.fishing.ui.pier.othersOne') : this.t('story.fishing.ui.pier.others', { n: others })),
            this.phaseLine(),
        ]
            .filter(Boolean)
            .join(' ');
    });

    private scene: LakesideScene | null = null;
    private readonly phaser = new PhaserLoopPark();
    private readonly previousStrikeButtons = new Set<number>();
    /**
     * False until the pad has been read once: an A still down from the walk
     * up to the pier is a button that was ALREADY held, not a press.
     */
    private strikePrimed = false;
    private cheerPadDown = false;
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
        // At rest the lake is "ready to cast" — said from the first frame, not
        // only once a line has gone out and come back.
        this.phaseLine.set(this.phaseSceneLine(this.phase()));

        effect(() => {
            const target = this.nightTarget();
            const twilight = this.twilight();
            this.scene?.setNightTarget(target, twilight);
        });
        effect(() => {
            const on = this.skyLanterns();
            untracked(() => this.scene?.setSkyLanterns(on));
        });
        this.readAfterglow();
        // The pier's arms come up with the first other angler. They move no camera.
        effect(() => {
            const up = this.pier.armsUp();
            untracked(() => this.scene?.setPierArms(up));
        });
        effect(() => {
            const anglers = this.pier.anglers();
            untracked(() => this.scene?.setAnglers(anglers));
        });

        // The side panels stand where the news does.
        this.cheers.waitWhile(() => this.covered() || this.interrupted());
        // This runs before the template takes the button away, focus and all.
        effect(() => {
            if (this.cheers.offered()) return;
            const gone = untracked(this.cheerButton)?.nativeElement;
            if (!gone || gone !== gone.ownerDocument.activeElement) return;
            // The A that pressed it may still be down: on the action button that is not a cast.
            for (const button of this.strikesDown(activeGamepad())) this.previousStrikeButtons.add(button);
            this.actionButton().nativeElement.focus();
        });

        // The chat's place over the lake, while there is a lake to fish in
        // and no side panel over it.
        effect(onCleanup => {
            if (this.covered() || this.interrupted()) return;
            onCleanup(
                this.dock.openView({
                    compact: this.chatCompact,
                    focusBack: () => this.actionButton().nativeElement.focus(),
                    emotes: this.emotesAllowed,
                    takesPadButton: button => LAKE_PAD_ACTIONS.some(action => this.bindings.buttonsFor(action).includes(button)),
                }),
            );
        });
        // The camera reads the triggers itself, so it is the page owner a
        // pull goes to; only focus in the chat's log pages that instead.
        const unpage = inject(PageOwnerService).register({ element: this.host.nativeElement, pageBy: () => undefined });

        // Settings → Video applies live: the store's row and caps, whoever moved them.
        effect(() => {
            const settings = this.graphics.settings();
            const preset = this.graphics.preset();
            untracked(() => this.scene?.setGraphics(settings, preset));
        });
        effect(() => {
            const limits = this.graphics.limits();
            untracked(() => this.scene?.setLimits(limits));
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
            this.openCamera(canvas);
            try {
                // A staged model previewed as shipped (`model-preview.ts`): dev and the e2e build only.
                const previewed = isDevMode() || environment.debugHooks ? previewModelRegistry(storedModelPreview()) : undefined;
                const season = campSeasonFor('pond', this.clock.gameDay());
                this.scene = new LakesideScene(canvas, {
                    night: this.nightTarget(),
                    twilight: this.twilight(),
                    reducedMotion: this.uiSettings.reduceMotion(),
                    camera: { step: dt => this.frame(dt) },
                    onContextLost: () => this.interrupt(),
                    // A throwing frame stopped the loop: report it, then the
                    // lost context's way out.
                    onFrameError: error => {
                        this.crashReports.reportRejection('lakeside/frame')(error);
                        this.interrupt();
                    },
                    // Auto guesses from the new context's GPU before the lake
                    // is built, so its first frame is the guess's: on a
                    // software rasterizer, the software row's.
                    graphics: gpu => {
                        this.autoRun.begin(gpu);
                        return { settings: this.graphics.settings(), preset: this.graphics.preset() };
                    },
                    limits: this.graphics.limits(),
                    onTacklePose: pose => this.tacklePose.set(pose),
                    onDrawn: () => this.labels()?.place(visit => this.scene?.eachHead(visit)),
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                    // The near scenery's models (doc 44 §13), wired as the camp's view wires them.
                    models: {
                        // A model's HEAD or download past its bound is a slow edge: the banner's business.
                        onTimeout: (_url, elapsedMs) => this.connectionHealth?.record('timeout', elapsedMs),
                        manifest: () => this.prefetch.manifest(),
                        prefetched: this.prefetch,
                        registry: season ? pondRegistry(season, previewed) : previewed,
                    },
                    season: season ?? undefined,
                });
            } catch (error) {
                console.error('[Lakeside] renderer could not start', error);
                this.interrupt();
                return;
            }
            this.fishing.lakeOpened();
            this.scene.setSkyLanterns(this.skyLanterns());
            this.scene.setPierArms(this.pier.armsUp());
            this.scene.setAnglers(this.pier.anglers());
            this.phaser.park(this.scenes.getCurrentScene()?.game);
            this.fit(canvas);
            if (typeof ResizeObserver !== 'undefined') {
                observer = new ResizeObserver(entries => this.fit(canvas, entries[0]));
                observer.observe(canvas);
            }
            this.scene.start();
            // No cast here (owner playtest 2026-09-27): the lake opens at
            // rest, with Cast focused, and the player throws the line.
            // The others' pictures load after the leader's, and after the lake's.
            void this.showLeader().then(() => this.scene?.loadAnglers());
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
        this.speech.playOn(id => this.scene?.emoteDriver(id) ?? null);

        destroyRef.onDestroy(() => {
            this.fishing.lakeClosed();
            // A cast never outlives the view drawing it.
            if (this.fishing.active()) void this.fishing.leave();
            clearInterval(clock);
            unsync();
            unpage();
            unbindInput();
            uninstallProbe();
            observer?.disconnect();
            this.autoRun.stop();
            this.scene?.dispose();
            this.scene = null;
            this.phaser.wake();
        });
    }

    /**
     * Stand the camera where this visit opens, before the first frame:
     * further out when others are fishing already (`lakeOpenDistance`), and
     * Recenter's place until the lake closes.
     */
    private openCamera(canvas: HTMLCanvasElement): void {
        this.camera.fitTo(lakeOpenDistance(this.pier.armsUp(), canvas.getBoundingClientRect()));
        this.camera.settleOn(this.camera.pivot);
    }

    /** Auto stepped down: say so, the first time on this device, as the one screen notice. */
    private onAutoStepDown(step: GraphicsStepDown): void {
        if (step.tell) this.notices.show(graphicsStepDownNotice((key, params) => this.t(key, params), step.preset));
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
                if (this.interrupted()) break;
                void this.fishing.cast();
                // The new cast's own edge too, now: the last catch goes on
                // the press, not when the next frame hears of the line.
                this.syncPhase();
                break;
            default:
                break;
        }
    }

    /** Keep the catch on the card; focus goes back to Cast, the next thing to do. */
    protected keepCatch(): void {
        this.fishing.keepCatch();
        this.actionButton().nativeElement.focus();
    }

    /**
     * Hide the result card (owner 2026-12-19). An open Keep / Let it go goes
     * with it, which keeps the catch, as a cast over it does. Focus goes to
     * the action button, as after a choice.
     */
    protected hideResult(): void {
        this.resultHidden.set(true);
        this.actionButton().nativeElement.focus();
    }

    /** Let the catch on the card go; focus goes back to Cast at once, not after the write. */
    protected releaseCatch(): void {
        this.actionButton().nativeElement.focus();
        void this.fishing.releaseCatch();
    }

    /** Cheer for whoever landed the catch on show; refused by the chat, nothing changes. */
    protected cheer(): void {
        const angler = this.cheers.cheer();
        if (angler) this.scene?.cheerFor(angler.place);
    }

    /** A camera button: one step of the gesture it stands for. */
    protected pressTool(command: string): void {
        const known = camp3dCameraCommand(command);
        if (known) this.controls.press(known);
    }

    /** A mouse or a finger acts on pointerdown, not release. */
    protected actionPointer(event: PointerEvent): void {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.act();
        if (this.phase() !== 'reel') return;
        // The strike that hooked the fish keeps going as the reel's hold.
        this.holdPointerDown(event);
        // A finger moves focus only as it lifts, and the Emotes button is gone by then.
        this.actionButton().nativeElement.focus();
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
        return this.strikesDown(activeGamepad()).length > 0;
    }

    private strikesDown(pad: Gamepad | null): readonly number[] {
        return pad ? this.bindings.buttonsFor(INPUT_ACTIONS.FISHING_STRIKE).filter(button => padButtonPressed(pad, button)) : [];
    }

    /**
     * One frame advances the camera and the shared fishing session. The
     * camera's pad routes count only while the lake drives input, and its
     * triggers only while no list pages on them; the pivot never follows.
     */
    private frame(dtSec: number): ReturnType<StageSetCamera['step']> {
        this.autoRun.frame(performance.now());
        const raw = activeGamepad();
        const drives = this.dialogs.drivesInput(this.host.nativeElement);
        const triggersFree = drives && !this.chatFocused() && home3dTriggersFree(this.host.nativeElement.ownerDocument.activeElement);
        this.controls.step(dtSec, drives ? raw : null, triggersFree);
        const pose = this.camera.step(dtSec, null);
        this.checkStrikeButtons(raw, drives && this.focusOnLake());
        this.checkCheerButtons(raw, drives && !this.chatFocused());
        if (this.fishing.active()) {
            this.fishing.advance();
        }
        return pose;
    }

    private readClock(): void {
        this.now.set(this.clock.now());
        this.readAfterglow();
    }

    /** Is a festival's afterglow still on? (`FestivalAfterglowService`, never rejects.) */
    private readAfterglow(): void {
        void this.afterglow.current().then(festival => this.skyLanterns.set(festival !== null));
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
        const pressed = new Set(this.strikesDown(pad));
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

    /** A rising edge of the player's FISHING_CHEER binding cheers, whichever of the lake's controls has focus. */
    private checkCheerButtons(pad: Gamepad | null, mayAct: boolean): void {
        const down = !!pad && this.bindings.buttonsFor(INPUT_ACTIONS.FISHING_CHEER).some(button => padButtonPressed(pad, button));
        const pressed = down && !this.cheerPadDown;
        this.cheerPadDown = down;
        if (pressed && mayAct && this.cheers.offered()) this.cheer();
    }

    /**
     * Is the pad's strike the lake's to take? Not while focus is on some
     * other control — there the same A is that control's click, and one
     * press must not open the Log and cast too.
     */
    private focusOnLake(): boolean {
        if (this.chatFocused()) return false;
        const active = this.host.nativeElement.ownerDocument.activeElement as HTMLElement | null;
        if (!active || active === this.canvas().nativeElement || active === this.actionButton().nativeElement) {
            return true;
        }
        return !active.matches('button, input, select, textarea, a[href], [role="button"], [role="checkbox"]');
    }

    /** Is focus in the chat over the lake? What is pressed there is the chat's. */
    private chatFocused(): boolean {
        return !!this.host.nativeElement.ownerDocument.activeElement?.closest('app-hud-dock-lane');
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
                this.haptics.rumble(RUMBLE.bite);
                break;
            case 'landed':
                this.playSfx('menuConfirm', UI_SFX_VOLUME.textConfirm);
                this.haptics.rumble(RUMBLE.catch);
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
            const { form } = spriteVariantFor({ species: caught.species });
            void this.scene.showCatch({ kind: 'pokemon', dexId, shiny: caught.shiny, ...(form ? { form } : {}) });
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

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /**
     * The canvas's pointers and the window's keys: the camera's through the
     * camp's binding (`bindCamp3dInput`, behind `lakeCameraKeyGate`), and the
     * reel's strike beside it. Returns the unbind.
     */
    private bindInput(canvas: HTMLCanvasElement): () => void {
        const unbindCamera = bindCamp3dInput(canvas, this.controls, this.lakeCameraKeyGate(canvas));
        const win = canvas.ownerDocument.defaultView ?? window;
        const keydown = (event: KeyboardEvent): void => {
            if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
            const reels = this.isReelKey(event, canvas);
            if (!reels && !this.isCheerKey(event)) return;
            // Stopped on the window's capture phase, so neither the overlay's
            // focus walk nor the button's own activation hears it.
            event.preventDefault();
            event.stopPropagation();
            if (event.repeat) return;
            if (reels) this.actAndHold(event);
            else this.cheer();
        };
        // Wherever focus has gone, the key that holds the reel lets go of it.
        const keyup = (event: KeyboardEvent): void => {
            if (this.heldKeys.delete(event.code || event.key)) this.syncHold();
        };
        const blur = (): void => {
            if (this.heldKeys.size === 0) return;
            this.heldKeys.clear();
            this.syncHold();
        };
        win.addEventListener('keydown', keydown, true);
        win.addEventListener('keyup', keyup, true);
        win.addEventListener('blur', blur);
        return () => {
            unbindCamera();
            win.removeEventListener('keydown', keydown, true);
            win.removeEventListener('keyup', keyup, true);
            win.removeEventListener('blur', blur);
        };
    }

    /**
     * The reel's keys: the configured strike, or Enter on the canvas, while
     * focus is on the canvas or the action button.
     */
    private isReelKey(event: KeyboardEvent, canvas: HTMLCanvasElement): boolean {
        if (event.target !== canvas && event.target !== this.actionButton().nativeElement) return false;
        const strike = this.bindings.actionFor(event, [INPUT_ACTIONS.FISHING_STRIKE]) === INPUT_ACTIONS.FISHING_STRIKE;
        return strike || (event.target === canvas && event.key === 'Enter');
    }

    /** The configured Cheer, while it is offered and the lake drives input: never typed text, never the chat's. */
    private isCheerKey(event: KeyboardEvent): boolean {
        return (
            this.cheers.offered() &&
            this.lakeHears(event) &&
            this.bindings.actionFor(event, [INPUT_ACTIONS.FISHING_CHEER]) !== null
        );
    }

    /** Is a key pressed here the lake's to read: from inside the view, with nothing over it, and not typing? */
    private lakeHears(event: KeyboardEvent): boolean {
        const host = this.host.nativeElement;
        return (
            this.dialogs.drivesInput(host) &&
            event.target instanceof Node &&
            host.contains(event.target) &&
            !acceptsTypedText(event.target) &&
            !this.chatFocused()
        );
    }

    /**
     * May this key be the camera's? Only while the lake drives input, from
     * focus inside the view, never typed text, never the reel's keys (the
     * strike, Enter on the canvas) and never a key bound to a fishing action
     * or the report shortcut, so a remap can never make one key do two things.
     */
    private lakeCameraKeyGate(canvas: HTMLCanvasElement): Camp3dKeyGate {
        return event =>
            this.lakeHears(event) &&
            !this.isReelKey(event, canvas) &&
            !this.isCheerKey(event) &&
            this.bindings.actionFor(event, LAKE_RESERVED_KEYS) === null;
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
            graphics: () => ({
                mode: this.graphics.mode(),
                preset: this.graphics.preset(),
                drawn: this.scene?.graphicsState() ?? null,
            }),
            /** Resolves once every near-scenery model asked for has loaded or stayed its placeholder. */
            modelsSettled: () => this.scene?.modelsSettled() ?? Promise.resolve(),
            phase: () => this.phase(),
            /** The festival's sky lanterns: up or not; `on` puts them up or down until the next clock re-read (a capture's pin). */
            skyLanterns: (on?: boolean) => {
                if (on !== undefined) this.skyLanterns.set(on);
                return this.scene?.skyLanternsShown() ?? false;
            },
            tacklePose: () => this.tacklePose(),
            description: () => this.description(),
            // Doc 79's look switches and the capture script's pins (`lakeside-probe.ts`, a dynamic import no player fetches).
            look: async () => (await import('./lakeside-probe')).lakeLook(this.scene),
            pinStop: async (stop: LakePaletteStop | null) => (await import('./lakeside-probe')).pinLakeStop(this.scene, stop),
            freeze: async (ms: number | null) => (await import('./lakeside-probe')).freezeLake(this.scene, ms),
            frames: async () => (await import('./lakeside-probe')).lakeFrames(this.scene),
            toClient: async (x: number, y: number, z: number) => (await import('./lakeside-probe')).lakeToClient(this.scene, x, y, z),
            pieces: async (slot: string) => (await import('./lakeside-probe')).lakePieces(this.scene, slot),
            ground: async (x: number, z: number) => (await import('./lakeside-probe')).lakeGround(x, z),
            /** Stand `n` made-up anglers on the pier (0 clears it), each in `phase` or, without one, a mix. */
            stageAnglers: async (n: number, phase?: AnglerPhase) => (await import('./lakeside-probe')).stageAnglers(this.scene, n, phase),
            pose: async (pose: { az: number; dist: number; polar?: number } | null) => (await import('./lakeside-probe')).poseLake(this.scene, pose),
        };
        api['lakeside'] = probe;
        return () => {
            if (api['lakeside'] === probe) delete api['lakeside'];
        };
    }

    /** The leader on the jetty, as everybody else sees them; the partner stays home (doc 44 §1.2). */
    private async showLeader(): Promise<void> {
        try {
            // The pond is town: the Town look, the leader unless one is set.
            const leader = (await this.save.getTownLook()).look;
            if (!leader) return;
            this.speech.setSelf(leader);
            await this.scene?.showLeader({ dexId: String(leader.dexNo), ...spriteVariantFor(leader, 'held-stone') });
        } catch (error) {
            console.error('[Lakeside] leader could not be read', error);
        }
    }

    private interrupt(): void {
        this.fishing.lakeClosed();
        if (this.fishing.active()) void this.fishing.leave();
        this.autoRun.stop();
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
