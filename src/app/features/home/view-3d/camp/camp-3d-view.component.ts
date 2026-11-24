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
    input,
    isDevMode,
    output,
    type OnInit,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { ConnectionHealthService, LibGameButtonDirective, LibGameStageDirective } from '@singularity/ngx-ui';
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
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { Home3dOverlayService } from '../../services/home-3d-overlay.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PageOwnerService, type PageOwner } from '../../../../core/services/input/page-owner.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { TouchDeviceService } from '../../../../core/services/touch-device/touch-device.service';
import { View3dTouchService } from '../../../../core/services/touch-device/view-3d-touch.service';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { View3dCameraToolsComponent, type View3dCameraTool } from '../../ui/view-3d-hint/view-3d-camera-tools.component';
import { DECORATE_BLOCK_KEYS } from '../../lib/decorate-entry';
import { View3dPinchHintComponent } from '../../ui/view-3d-hint/view-3d-pinch-hint.component';
import { View3dLabelComponent } from '../../ui/view-3d-hint/view-3d-label.component';
import { documentLabelEmPx, signAimed, signLabelFade } from '../../ui/view-3d-hint/view-3d-label-placement';
import { CAMP_3D } from '../../config/camp-3d.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import type { RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { getTerrain, type TerrainId } from '../../../../shared/config/terrain-registry';
import { emojiInkSegments, type InkSegment } from '../../../../shared/lib/canvas-text/ink-bounds';
import { CELL_PX } from '../../../../shared/lib/home-draw/furniture-draw';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { qualityOfPreset, type GraphicsChoicePreset, type GraphicsQuality } from '../../../../shared/lib/graphics/graphics-settings';
import { previewModelRegistry, storedModelPreview } from '../../../../shared/lib/three/model-preview';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import type { Home3dSheetLookup } from '../home/home-3d-art';
import type { Home3dCursorState } from '../home/home-3d-cursor';
import {
    home3dClientBox,
    home3dEditorCursorState,
    home3dEditorHighlight,
    home3dEditorNamedPiece,
    home3dEditorToolbarAnchor,
    home3dEditorToolbarSubject,
    home3dPieceList,
    home3dScreenBox,
} from '../home/home-3d-editor-surface';
import {
    home3dDrag,
    home3dDrop,
    home3dHover,
    home3dPress,
    home3dTap,
    home3dTriggersFree,
    type Home3dPointerIntents,
    type Home3dPointerPick,
} from '../home/home-3d-input';
import { camp3dCinematic } from './camp-3d-actors';
import { camp3dLotSigns, CAMP_3D_LOT_SIGN_CHIP_LIFT } from './camp-3d-lot-signs';
import {
    CAMP_3D_CAMERA_COMMANDS,
    Camp3dControls,
    bindCamp3dInput,
    camp3dCameraKeyGate,
    camp3dCameraRoutes,
    camp3dEditorKeyGate,
    ariaKeyShortcut,
    camp3dCameraCommand,
    camp3dCameraTools,
} from './camp-3d-input';
import { campTimeAtTime, campTimeBlend, type CampTimeBlend, type CampTimeOfDay } from './camp-time-of-day';
import { Camp3dScene, type Camp3dSceneOptions } from './camp-3d-scene';
import type { CampHeightfield } from './camp-heightfield';
import type { CampCrowns } from './camp-3d-foliage-geometry';
import { campHeightmapUrl, loadCampHeightfield } from './camp-heightmap';
import { labelFootY, promptChipFootY } from '../../../../shared/lib/three/prompt-chip';
import { ScreenShade, sameEmoteChips, type EmoteChip } from '../home/home-3d-walk-overlay';
import { editorCursorWords } from '../../lib/editor-cursor-words';
import { DOCUMENT } from '@angular/common';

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

/** The keys the walk itself answers to on this canvas, beside the camera's: the plot's directions and W/A/S/D. */
const WALK_KEY_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_RIGHT,
];

/** The touch panel's own two buttons' commands, beside the camera's (`pressTool`). */
export const PANEL_DECORATE = 'decorate';
export const PANEL_TO_2D = 'to2d';

let decorateReasonIds = 0;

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
 * On a touch device (`TouchDeviceService`) the walk's buttons are one
 * compact panel (owner 2026-11-23: "UI buttons take up too much space";
 * Decorate and "2D view" "should also just be icon buttons in the same
 * panel"): rotate left and right, zoom in and out, recenter, Decorate and
 * "2D view", all icons in 28 px boxes, two columns down the left edge
 * (`VIEW_3D_TOUCH_PANEL`), with no key text, and a pinch icon beside it
 * until the player first pinches. Editing on touch keeps the two turns
 * behind their fold toggle (owner 2026-11-06, remembered on the device,
 * `View3dTouchService`). A desktop keeps the full strip, Recenter with its
 * words, and Decorate and "2D view" stay the HUD dock's.
 *
 * On the way out everything is disposed, the context force-lost and Phaser
 * woken BEFORE the view reports itself gone (`Camp3dWalkService.attach`),
 * so a caller awaiting `leavePlot` gets a live 2D camp. A lost context, a
 * failed mount or a throwing frame says so through `lostContext`, which
 * the service turns into the host's alert, storing nothing.
 *
 * **Editor mode** (doc 77 §2.2 A5's view half, §2.3): given `editorSource`
 * (the room scene's yard camp, `Home3dOverlayService.attachYardCamp`, whose
 * `frame()` is null and whose `garden()` carries the editor's yard), the
 * view draws that camp instead of the walk's, and is the yard editor's
 * surface. The mode is fixed when the view starts (`ngOnInit`): a host with
 * another source mounts another view.
 *
 * - **No walk side effects.** It never `attach()`es to `Camp3dWalkService`,
 *   reports a camera yaw, holds a door's first frame or hands it a tap.
 * - **The room's rules.** The cursor, highlight and name chip come from
 *   `HomeEditorStore` through `home-3d-editor-surface.ts`, as the room's
 *   editor view reads them; the chip is `aria-hidden`. A pointer is
 *   `home3dHover` / `home3dTap` / `home3dPress` / `home3dDrag` /
 *   `home3dDrop` over the scene's yard picks (`Camp3dControls`' editor
 *   intents).
 * - **The piece toolbar** (#4474, doc 77 §2.4: both surfaces). The view
 *   publishes where the bar stands: the piece's box on screen, its corners
 *   (`home3dEditorToolbarAnchor`) projected through
 *   `Camp3dScene.yardToCanvas` as the name chip is, in client px
 *   into `HomePieceToolbarService`, and hides the name chip while the bar
 *   is up: the bar names the piece itself. A tap opens the bar through
 *   `home3dTap`, as in the room. Whoever mounts the view draws the bar.
 * - **Keys and pad.** The editor's keys stay the docked editor's
 *   (`camp3dEditorKeyGate`); the turns, zoom and recentre are the camera's
 *   on keys, pad and buttons, and on touch the two turn buttons stay. The
 *   triggers zoom only while no list pages on them (`cameraPages`, the
 *   room's rule).
 * - **Focus.** The canvas is ngx-ui's stage (`libGameStage`): in the tab
 *   order, its ring the library's, and focused once the camp is up.
 * - **Names.** The canvas is named for the yard as it stands (the room
 *   view's description, a deed's lot by its sign), described by the
 *   editor's keys and the turns, and `aria-keyshortcuts` lists them, all
 *   from the bindings.
 * - **Framing.** The camera frames the yard in what the docked palette
 *   leaves (`--home3d-dock-inset`, measured on the `.frame-area` probe).
 */
@Component({
    selector: 'app-camp-3d-view',
    imports: [LibGameButtonDirective, LibGameStageDirective, View3dCameraToolsComponent, View3dLabelComponent, View3dPinchHintComponent],
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.editing]': 'editing()' },
    /*
     * The template's notes, in its order. Kept out of the template string,
     * which the camp chunk's budget measures as shipped text
     * (`camp-3d-chunk.spec.ts`); a production build drops template comments
     * anyway, so this costs the chunk nothing.
     *
     * - The camera panel. Walking on a touch device (owner 2026-11-23) it is the
     *   compact panel: the five camera icons, then Decorate and "2D view" as
     *   icons too (`panelHudTools`), which the dock then leaves out
     *   (`View3dHudPanelService`); a refused Decorate is described by
     *   its reason, the sr-only line beside it. Editing on touch, the turns
     *   behind their fold toggle; a desktop, the full strip.
     *
     * - The yard editor over the camp (doc 77 §2.2): a stage the player steers,
     *   so it takes focus, and its two-tone ring is ngx-ui's (libGameStage, on
     *   this exact-size frame).
     *
     * - The framed area: the canvas less the docked palette's inset, which the
     *   overlay publishes. Measured, never seen.
     *
     * - A friend-plot slot's sign, its words over it as the 2D road paints them
     *   (doc 76 P4), only while the leader is near and the prompt is not already
     *   saying them. The canvas's name reads the prompt; this is the painted
     *   words' visual twin, aria-hidden, never read a second time.
     *
     * - The yard piece the editor's cursor is on, over its top. The docked
     *   editor already says it (its "On:" line); this is that line's visual
     *   twin, and is never read a second time. Not while the piece toolbar
     *   stands there: it names the piece itself.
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
     * - Auto's step down (#3531), said once on this device. The line's region is
     *   always in the DOM, so it is announced as it appears; its button sits
     *   outside it, so the button is not read twice.
     */
    template: `
        <div class="stage-corner" [class.touch]="touchDevice()">
            <app-view-3d-camera-tools class="stage-tools" [label]="t('story.home.view3d.camera.label')"
                [tools]="cameraButtons()" (pressed)="pressTool($event)" [panel]="touchPanel()"
                [collapsible]="touchDevice() && !touchPanel()" [toggleLabel]="t('story.home.view3d.camera.toggle')"
                [collapsed]="touchPrefs.toolsCollapsed()" (collapsedChange)="touchPrefs.setToolsCollapsed($event)" />
            @if (touchPanel() && decorateReason(); as reason) {
                <span class="sr-only" [id]="decorateReasonId">{{ reason }}</span>
            }
            @if (touchDevice()) {
                <app-view-3d-pinch-hint />
            }
        </div>
        @if (editing()) {
            <div class="stage-frame lib-game-stage-frame">
                <canvas
                    #canvas
                    libGameStage
                    role="img"
                    [attr.aria-keyshortcuts]="keyShortcuts()"
                    [attr.aria-label]="description()"
                    aria-describedby="camp3d-controls"></canvas>
            </div>
            <div #frameArea class="frame-area" aria-hidden="true"></div>
        } @else {
            <canvas
                #canvas
                role="img"
                [attr.aria-keyshortcuts]="keyShortcuts()"
                [attr.aria-label]="description()"
                aria-describedby="camp3d-controls"></canvas>
        }
        @for (sign of signChips(); track sign.slot) {
            <app-view-3d-label class="sign-chip" kind="sign" [text]="sign.text" [x]="sign.x" [y]="sign.y" [fade]="sign.fade" />
        }
        @if (!toolbar.anchor() && nameChip(); as name) {
            <app-view-3d-label class="name-chip" kind="name" [text]="name.text" [x]="name.x" [y]="name.y" inPane />
        }
        @if (promptChip(); as prompt) {
            <app-view-3d-label class="prompt-chip" kind="prompt" [text]="prompt.text" [x]="prompt.x" [y]="prompt.y" />
        }
        @for (line of chatChips(); track line.speaker) {
            <span class="chat-chip" aria-hidden="true" [style.left.px]="line.x" [style.top.px]="line.y">@for (run of line.runs; track $index) {<span [class.ink-shift]="run.shiftEm !== 0" [style.top.em]="run.shiftEm || null">{{ run.text }}</span>}</span>
        }
        @for (emote of emoteChips(); track $index) {
            <span class="emote-chip" aria-hidden="true" [style.left.px]="emote.x" [style.top.px]="emote.y" [style.color]="emote.color">{{ emote.glyph }}</span>
        }
        <div #shade class="screen-shade" aria-hidden="true"></div>
        @if (building()) {
            <p class="status" role="status">{{ t('story.home.view3d.camp.loading') }}</p>
        }
        <div class="graphics-notice" [class.shown]="stepDownNotice() !== null">
            <p role="status">{{ stepDownText() }}</p>
            @if (stepDownNotice() !== null) {
                <button type="button" libGameBtn variant="secondary" (click)="dismissStepDown()">{{ t('story.settings.video.stepDown.dismiss') }}</button>
            }
        </div>
        <p id="camp3d-controls" hidden>{{ t(editing() ? 'story.home.view3d.camp.editor-controls' : 'story.home.view3d.camp.controls', controlsParams()) }}</p>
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
     * - Touch: walking, the compact panel, which sizes itself
     *   (VIEW_3D_TOUCH_PANEL, 28px boxes); editing, the folding strip with a
     *   smaller tap floor (still over 2.5.8's 24px). No width cap to wrap
     *   either, and the pinch hint beside the panel's top.
     *
     * - The prompt and the slot signs are app-view-3d-label, which sizes and
     *   draws itself.
     *
     * - A speech bubble: dark text on white, as the 2D camp draws it (well over
     *   4.5:1).
     *
     * - An emoji run moved onto the capitals' middle (emojiInkSegments):
     *   relative, so the line box stays put.
     *
     * - A story's glyph: the 2D director's colour on its dark stroke (#20242c),
     *   bigger than a line of chat.
     *
     * - Over the canvas and its chips, under the camera tools and the notice
     *   (z-index 3), as 2D's fade is under the HUD.
     *
     * - Bottom left, clear of the HUD dock (bottom right) and the camera buttons
     *   (top left).
     *
     * - Editing, the view sits in the docked editor's zoomed full view (screen
     *   space, zoomed): real px through the zoom's inverse, as the room's editor
     *   view authors them, and a container, so a dock inset the overlay
     *   publishes in cqw resolves against this view's width. Its one font size
     *   is the walk's, on screen, restated through that inverse (owner
     *   2026-11-20: the camera bar went tiny in the editor; it was a fixed 16
     *   real px). ui-scale.config.spec.ts holds the two equal.
     *
     * - The stage ring's frame is exactly the canvas's box; the ring's width is
     *   3 real px through the zoom (ngx-ui's token).
     */
    styles: [`
        :host { position: relative; display: block; min-width: 0; min-height: 0; overflow: hidden; background: #0a0c14; font-size: max(12px, calc(12px * var(--ui-magnification, 3))); line-height: 1.35; font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif); }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        .stage-corner { position: absolute; top: 0.65em; left: 0.65em; z-index: 3; max-width: 45%; display: flex; align-items: center; gap: 0.4em; }
        .stage-corner.touch { top: 0.4em; left: 0.4em; max-width: none; align-items: flex-start; --view3d-tool-min: 32px; }
        .chat-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; max-width: 40%; padding: 0.3em 0.65em; background: #fff; color: #101722; border: 2px solid #101722; border-radius: 0.5em; overflow-wrap: anywhere; text-align: center; }
        .chat-chip .ink-shift { position: relative; }
        .emote-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 1.6em; line-height: 1; text-shadow: 0.08em 0 #20242c, -0.08em 0 #20242c, 0 0.08em #20242c, 0 -0.08em #20242c; }
        .screen-shade { position: absolute; inset: 0; z-index: 2; pointer-events: none; opacity: 0; background: #000; }
        .status { position: absolute; inset: 0; margin: 0; display: grid; place-content: center; color: #fff; pointer-events: none; }
        .graphics-notice { position: absolute; left: 0.65em; bottom: 0.65em; z-index: 3; max-width: 45%; display: none; align-items: center; gap: 0.6em; padding: 0.5em 0.8em; background: var(--pmd-panel-bg); border: var(--hud-panel-border); color: #fff; }
        .graphics-notice.shown { display: flex; }
        .graphics-notice p { margin: 0; }
        .graphics-notice .lib-game-btn { flex: none; min-width: max(44px, 2.2em); min-height: max(44px, 2.2em); }
        :host(.editing) { container-type: inline-size; font-size: calc(max(12px, calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333)); }
        :host(.editing) .stage-corner { max-width: calc(100% - var(--home3d-dock-inset, 0px)); --view3d-tool-min: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); }
        :host(.editing) .stage-corner.touch { --view3d-tool-min: calc(32px * var(--ui-dialog-zoom-inv, 0.3333)); }
        :host(.editing) .graphics-notice .lib-game-btn { min-width: max(calc(44px * var(--ui-dialog-zoom-inv, 0.3333)), 2.2em); min-height: max(calc(44px * var(--ui-dialog-zoom-inv, 0.3333)), 2.2em); }
        .stage-frame { width: 100%; height: 100%; --lib-game-ring-stage-width: calc(3px * var(--ui-dialog-zoom-inv, 1)); }
        .frame-area { position: absolute; top: 0; left: 0; height: 0; width: calc(100% - var(--home3d-dock-inset, 0px)); visibility: hidden; pointer-events: none; }
    `],
})
export class Camp3dViewComponent implements OnInit {
    /**
     * The docked editor's yard camp (doc 77 §2.2), or null for the walk. Read
     * once, as the view starts: it fixes the mode for the view's life.
     */
    readonly editorSource = input<PlotSceneSource | null>(null);
    /** The device lost the context, the camp could not be built, or a frame threw: back to 2D, the service's alert, nothing stored. */
    readonly lostContext = output<void>();
    /** The camp is built and drawing: its host may offer the one-time 2D hint. */
    readonly ready = output<void>();

    private readonly walk = inject(Camp3dWalkService);
    private readonly editor = inject(HomeEditorStore);
    private readonly documentRef = inject(DOCUMENT);
    /** The piece toolbar (#4474): drawn over the yard by whoever mounts the view, at the anchor this view publishes editing. */
    protected readonly toolbar = inject(HomePieceToolbarService);
    private readonly overlay = inject(Home3dOverlayService);
    private readonly pageOwners = inject(PageOwnerService);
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
    private readonly loadCrowns = inject(CAMP_3D_CROWNS);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    /**
     * Editing, the camera as a page owner that turns nothing (the room
     * editor view's): focus on the camp makes it the ACTIVE owner, so a
     * trigger pull there zooms and does not also turn the palette.
     */
    private readonly cameraPages: PageOwner = {
        element: this.host.nativeElement,
        selected: () => false,
        pageBy: () => undefined,
    };
    /** A phone or tablet: the compact strip, pinch to zoom. */
    protected readonly touchDevice = inject(TouchDeviceService).isTouchDevice;
    protected readonly touchPrefs = inject(View3dTouchService);
    private readonly injector = inject(Injector);
    private readonly hudPanel = inject(View3dHudPanelService);
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    /** The plot camera's fade over the camp (`PlotFrame.shade`), written straight to its style each frame. */
    private readonly shade = viewChild.required<ElementRef<HTMLElement>>('shade');
    /** Editing, the canvas less the docked palette's inset (`--home3d-dock-inset`): measured, never seen. */
    private readonly frameArea = viewChild<ElementRef<HTMLElement>>('frameArea');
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
    /** The editor's source, latched as the view starts; null for the walk. */
    private editSource: PlotSceneSource | null = null;
    /** True in editor mode (`editorSource` given), set once as the view starts. */
    protected readonly editing = signal(false);
    /** Undoes the walk's `attach()` (walk mode) and the camera's page-owner registration (editor mode). */
    private detach = (): void => undefined;
    private unpage = (): void => undefined;

    private readonly lookup: Home3dSheetLookup = key => this.sheets.get('objects', key);

    /** Editing, the cursor, footprint, verdict and piece in hand, as the scene's cursor draws them (`home3dEditorCursorState`). */
    private readonly cursorState = computed<Home3dCursorState | null>(() =>
        this.editing() ? home3dEditorCursorState(this.editor, this.lookup) : null);
    /**
     * The yard piece a mouse or pen is pointing at, empty-handed: VIEW-LOCAL
     * (it lights the piece and moves nothing in the store). Null over the
     * ground, off the canvas, and from any change to the yard until the
     * pointer next moves.
     */
    private readonly pointedPiece = signal<string | null>(null);
    /** Where a mouse or pen rests over the canvas, client px, from its last hover (`framed` re-picks there); null off it or once a button goes down. */
    private hoverAt: { readonly x: number; readonly y: number } | null = null;
    /** The selection highlight, empty-handed: the pointed piece, else the cursor's (`home3dEditorHighlight`). */
    private readonly highlighted = computed<string | null>(() =>
        this.editing() ? home3dEditorHighlight(this.editor, this.pointedPiece()) : null);
    /** What the name chip names, empty-handed, and its top in the yard's room space (`home3dEditorNamedPiece`). */
    private readonly namedPiece = computed(() => (this.editing() ? home3dEditorNamedPiece(this.editor) : null));
    /** The name chip over that piece. Set only when its words or its whole-px spot move. */
    protected readonly nameChip = signal<{ text: string; x: number; y: number } | null>(null);
    /** Where the piece toolbar stands: its piece's corners in the yard's room space (`home3dEditorToolbarAnchor`); null walking or with no bar. */
    private readonly toolbarCorners = computed(() => (this.editing() ? home3dEditorToolbarAnchor(this.editor, this.toolbar.mode()) : null));
    /** The placed yard piece the bar is for, measured as drawn (`home3dEditorToolbarSubject`); null carrying, walking or with no bar. */
    private readonly toolbarSubject = computed(() => (this.editing() ? home3dEditorToolbarSubject(this.editor, this.toolbar.mode()) : null));
    /** What `nameChip` was last worded from, so a still frame does not word it again. */
    private nameSaid: { key: string; lang: string; text: string } | null = null;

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

    /**
     * The compact touch panel (owner 2026-11-23): walking on a touch device,
     * every camera button and Decorate and "2D view" are icons in one small
     * panel (`View3dCameraToolsComponent.panel`).
     */
    protected readonly touchPanel = computed(() => this.touchDevice() && !this.editing());

    /**
     * The camera buttons, named, with the key each stands for (the lake's
     * strip is the same table): all five on a desktop, Recenter with its
     * words; all five as icons, then the panel's own two, on the touch
     * panel; the turns alone editing on touch.
     */
    protected readonly cameraButtons = computed((): readonly View3dCameraTool[] => {
        this.bindings.bindings();
        const panel = this.touchPanel();
        const camera = camp3dCameraTools({
            turnsOnly: this.touchDevice() && !panel,
            iconOnly: panel,
            name: key => this.t(key),
            keysFor: action => this.bindings.keysFor(action),
        });
        return panel ? [...camera, ...this.panelHudTools()] : camera;
    });

    /** Why Decorate does not open here, for the refused icon's description; empty where it opens. */
    protected readonly decorateReason = computed(() => {
        const entry = this.editor.entry();
        return entry.kind === 'blocked' ? this.t(DECORATE_BLOCK_KEYS[entry.block], { team: this.editor.plotTarget()?.hostName ?? '' }) : '';
    });
    protected readonly decorateReasonId = `camp3d-decorate-reason-${++decorateReasonIds}`;

    /**
     * Decorate (where the house editor's entry shows it at all: refused,
     * described by its reason, where it cannot open) and "2D view", as the
     * touch panel's icons, each with its key for `aria-keyshortcuts`.
     */
    private panelHudTools(): View3dCameraTool[] {
        const shortcut = (action: InputAction) => {
            const key = this.bindings.keysFor(action)[0];
            return key ? ariaKeyShortcut(key) : null;
        };
        const tools: View3dCameraTool[] = [];
        const entry = this.editor.entry();
        if (entry.kind !== 'hidden') {
            tools.push({
                command: PANEL_DECORATE,
                icon: 'edit',
                name: this.t('story.home.editor.action.decorate'),
                shortcut: shortcut(INPUT_ACTIONS.HOME_EDITOR),
                refused: entry.kind === 'blocked',
                describedBy: this.decorateReasonId,
            });
        }
        tools.push({ command: PANEL_TO_2D, icon: '2d', name: this.t('story.home.view3d.to-2d'), shortcut: shortcut(INPUT_ACTIONS.HOME_VIEW_3D) });
        return tools;
    }

    /**
     * What the canvas answers to, for `aria-keyshortcuts`: the directions
     * and W/A/S/D (the walk's, or the editor's cursor), then interact and the
     * 2D/3D toggle walking, or confirm and the Controls key editing, and the
     * camera's — all from the player's bindings, so a remap re-labels it.
     */
    protected readonly keyShortcuts = computed(() => {
        this.bindings.bindings();
        const verbs = this.editing()
            ? [INPUT_ACTIONS.HOME_CONFIRM]
            : [INPUT_ACTIONS.HOME_INTERACT, INPUT_ACTIONS.HOME_VIEW_3D];
        const tokens = [
            ...WALK_KEY_ACTIONS.flatMap(action => this.bindings.keysFor(action)),
            'w', 'a', 's', 'd',
            ...verbs.flatMap(action => this.bindings.keysFor(action)),
            ...Object.values(CAMP_3D_CAMERA_COMMANDS).flatMap(action => this.bindings.keysFor(action)),
            ...(this.editing() ? this.bindings.keysFor(INPUT_ACTIONS.HOME_CONTROLS) : []),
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
        const turns = {
            turnLeft: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_LEFT),
            turnRight: first(INPUT_ACTIONS.CAMP_CAMERA_TURN_RIGHT),
        };
        // Editing: how to aim and place, the turns, and which key lists every control (the room's line, plus the turns).
        if (this.editing()) {
            return {
                aim: WALK_KEY_ACTIONS.map(first).join(', '),
                place: first(INPUT_ACTIONS.HOME_CONFIRM),
                controls: first(INPUT_ACTIONS.HOME_CONTROLS),
                ...turns,
            };
        }
        return { interact: first(INPUT_ACTIONS.HOME_INTERACT), view: first(INPUT_ACTIONS.HOME_VIEW_3D), ...turns };
    });

    /**
     * Editing, the canvas's name: the yard as it stands (the room editor
     * view's words, which change as the yard does and never with the
     * camera), or a deed's lot by its sign. Nobody is home on the camp's
     * yard, so its residents are "none".
     */
    private readonly yardDescription = computed(() => {
        const room = this.editor.room();
        if (!room) return this.t('story.home.view3d.no-room');
        const pieces = home3dPieceList(room, (key, params) => this.t(key, params));
        const lot = this.editor.plotMode() ? this.overlay.sceneLot() : null;
        if (lot) {
            const sign = !lot.sold
                ? this.t('story.home.plots.sign.for-sale', { slot: lot.slot + 1 })
                : lot.holder ? this.t('story.home.plots.sign.owned', { team: lot.holder }) : this.t('story.home.view3d.lot-sold');
            const said = this.t('story.home.view3d.lot-description', { slot: lot.slot + 1, w: room.w, h: room.h, sign, pieces });
            return lot.sold ? said : `${said} ${this.t('story.home.plots.sign.show-home')}`;
        }
        return this.t('story.home.view3d.description', {
            room: this.roomName(room),
            w: room.w,
            h: room.h,
            pieces,
            residents: this.t('story.home.view3d.none'),
        });
    });

    /** The canvas's name: walking, the camp, then where the leader stands and the prompt; editing, the yard. Never the camera. */
    protected readonly description = computed(() => {
        // Editing, the yard, then where the cursor is and what stands there
        // (#4474 part 3: the Cursor pane's last two lines).
        if (this.editing()) {
            return `${this.yardDescription()} ${editorCursorWords(this.editor, (key, params) => this.t(key, params), this.documentRef.documentElement.lang)}`;
        }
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
            const limits = this.graphics.limits();
            untracked(() => this.scene?.setLimits(limits));
        });
        effect(() => {
            const reducedMotion = this.ui.reduceMotion();
            untracked(() => this.scene?.setReducedMotion(reducedMotion));
        });
        // Editing, the scene follows the store: the cursor and the piece in
        // hand, the highlight, and a yard that changed (what the pointer was
        // over may have moved or gone). Walking, none of these run.
        effect(() => {
            const cursor = this.cursorState();
            // Whether a pointer put it there changes only with the cursor itself.
            if (this.editing()) untracked(() => this.scene?.setCursor(cursor, this.editor.cursorByPointer()));
        });
        effect(() => {
            const highlighted = this.highlighted();
            if (this.editing()) untracked(() => this.scene?.setHighlight(highlighted));
        });
        effect(() => {
            if (!this.editing()) return;
            this.editor.room();
            untracked(() => this.pointedPiece.set(null));
        });

        afterNextRender(() => {
            const canvas = this.canvas().nativeElement;
            void this.mount(canvas).then(mounted => {
                if (!mounted || this.destroyed) return;
                const controls = this.controls;
                if (!controls) return;
                // Editing, the editor's keys stay the docked editor's; walking, the plot's stay the plot's.
                const gate = this.editing() ? camp3dEditorKeyGate : camp3dCameraKeyGate;
                unbind = bindCamp3dInput(canvas, controls, gate(this.bindings, () => this.driving()));
                // A button down ends the rest `framed` re-picks at: a right
                // drag slides the camera under a pointer that is moving.
                canvas.addEventListener('pointerdown', () => {
                    this.hoverAt = null;
                });
                observer = new ResizeObserver(() => this.fit(canvas));
                observer.observe(canvas);
                const frameArea = this.frameArea()?.nativeElement;
                if (frameArea) observer.observe(frameArea);
                uninstallProbe = this.installProbe();
                // The editor's yard is where a keyboard player starts from:
                // its keys are the editor's, and they work from here.
                if (this.editing()) canvas.focus();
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
            if (!this.editing()) {
                this.walk.reportCamera(null);
                this.hudPanel.hold(false);
            } else this.toolbar.setAnchor(null);
            this.releasePhaser();
            this.unpage();
            this.detach();
        });
    }

    /**
     * The mode, fixed for the view's life once its inputs are in: editing
     * with an `editorSource`, else walking. Walking, the view is counted by
     * the walk service from here, and released only once the scene is gone
     * and Phaser is awake (`onDestroy`): `leavePlot` awaits exactly that.
     * Editing, nothing of the walk's is touched.
     */
    ngOnInit(): void {
        const source = this.editorSource();
        if (source) {
            this.editSource = source;
            this.editing.set(true);
            this.facts = source.facts();
            this.unpage = this.pageOwners.register(this.cameraPages);
            return;
        }
        this.facts = this.walk.plotFacts();
        this.detach = this.walk.attach();
        // The touch panel carries Decorate and "2D view" while it stands, so
        // the dock leaves its own out; walking only, given back on the way out.
        effect(() => {
            const held = this.touchPanel();
            untracked(() => this.hudPanel.hold(held));
        }, { injector: this.injector });
    }

    /** The step-down notice's button: it has been read, and it goes. */
    protected dismissStepDown(): void {
        this.stepDownNotice.set(null);
    }

    /** Auto stepped down: say so, the first time on this device. */
    private onAutoStepDown(step: GraphicsStepDown): void {
        if (step.tell) this.stepDownNotice.set(step.preset);
    }

    /** A camera button: one step of the gesture it stands for; the touch panel's Decorate and "2D view" their own. */
    protected pressTool(command: string): void {
        if (command === PANEL_DECORATE) {
            this.editor.pressDecorate();
            return;
        }
        if (command === PANEL_TO_2D) {
            this.walk.to2d();
            return;
        }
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
        try {
            [field, gardenDay, crowns] = await Promise.all([
                this.loadField(facts.terrainId),
                this.garden.today().catch(() => undefined),
                this.loadCrowns(),
            ]);
        } catch (error) {
            this.crashReports.reportRejection('camp-3d/heightmap')(error);
            this.interrupt();
            return false;
        }
        if (this.destroyed || this.interrupted) return false;
        this.field = field;
        // The facts stay the ones the view opened on; the frame is live.
        // Editing, the frame is the editor source's (null: no walker) and its
        // garden carries the editor's yard, so the camp restages on a commit.
        const edit = this.editSource;
        const source: PlotSceneSource = edit
            ? { facts: () => facts, frame: () => edit.frame(), garden: () => edit.garden?.() ?? null }
            : { facts: () => facts, frame: () => this.walk.plotFrame() };
        try {
            this.scene = this.createScene(canvas, {
                source,
                field,
                crowns,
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
        const editing = this.editing();
        this.controls = new Camp3dControls(
            scene.stageCamera,
            camp3dCameraRoutes(this.bindings),
            () => this.touchPrefs.markPinchLearned(),
            // A tap stands a sitter up, or walks the leader to what it
            // landed on (owner 2026-11-21): the plot plans the walk.
            (x, y) => {
                if (this.driving() && !this.editing()) this.walk.tap(this.scene?.walkPick(this.canvasRect(), x, y) ?? null);
            },
            // Editing, a pointer means what it means in the room's editor (doc 77 §2.3).
            editing ? this.editorIntents() : undefined,
            // The held right button turns the leader to the ground under it, without a step.
            (x, y) => {
                if (!this.driving() || this.editing()) return;
                const at = this.scene?.groundAt(this.canvasRect(), x, y);
                if (at) this.walk.face(at);
            },
        );
        if (editing) {
            // The editor's cursor and highlight from the first frame; the
            // scene follows the cursor at the editor's distance from here.
            scene.setCursor(this.cursorState());
            scene.setHighlight(this.highlighted());
        } else {
            // The first frame counts as drawn (the door's curtain lifts) once the
            // house and the yard have their models, never on their 2D-art stand-ins.
            this.walk.holdFirstFrame(scene.propsSettled(), HOME_3D_WALK.firstFrameSettleMs);
        }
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
        const triggersFree = driving && home3dTriggersFree(this.host.nativeElement.ownerDocument.activeElement) && this.cameraOwnsPages();
        this.controls?.step(dt, driving ? activeGamepad() : null, triggersFree);
        if (now - this.timeCheckedMs >= CAMP_3D.timeCheckMs) {
            this.timeCheckedMs = now;
            scene.setTimeOfDay(this.timeOfDay());
        }
        // The walker's keys turn with the camera the screen shows (doc 77 §6,
        // W1), and the yard's Decorate keeps its framing (`decorate-return.ts`).
        if (!this.editSource) this.walk.reportCamera(scene.stageCamera);
        const frame = this.editSource ? this.editSource.frame() : this.walk.plotFrame();
        this.directCamera(scene, frame);
        this.updateFrame(scene, frame);
        if (this.editSource) {
            // The piece in hand under a resting pointer follows the yard as
            // the camera moves it. The camera holds still for a pointed
            // cursor (`HomeEditorStore.cursorByPointer`), but a turn, a zoom
            // or a resize still moves the yard under a pointer that has not
            // moved, and with no pointermove the ghost would stay on the cell
            // it was over before. Re-picked through the camera this frame
            // drew, the ghost is the cell a click now lands on, since a click
            // picks through that same camera; `previewAt` writes nothing for
            // the cell it already holds. Only while the cursor is still the
            // pointer's, so a key's cursor is never pulled back under the mouse.
            const at = this.hoverAt;
            if (at && this.editor.heldFurnitureId() && this.editor.cursorByPointer() && driving) {
                home3dHover(this.editor, this.pickAt(at.x, at.y), () => undefined);
            }
            this.updateNameChip(scene);
            this.updateToolbarAnchor(scene);
        }
    }

    /**
     * Editing, may a trigger pull zoom: no list pages on it (`cameraPages`
     * is the active owner, or there is none), the room editor view's rule.
     * Walking, nothing else pages, so always.
     */
    private cameraOwnsPages(): boolean {
        if (!this.editSource) return true;
        const pages = this.pageOwners.active();
        return pages === null || pages === this.cameraPages;
    }

    /**
     * The name chip, over the top of the yard piece the editor's cursor is
     * on, where the camera drew it this frame (`Camp3dScene.yardToCanvas`).
     * Whole px, and set only when its words or its spot change.
     */
    private updateNameChip(scene: Camp3dScene): void {
        const named = this.namedPiece();
        const canvas = this.canvas().nativeElement;
        const at = named ? scene.yardToCanvas(named.top, canvas.clientWidth, canvas.clientHeight) : null;
        if (!named || !at) {
            if (this.nameChip()) this.nameChip.set(null);
            return;
        }
        const lang = this.trans.getCurrentLang();
        const said = this.nameSaid;
        const text = said?.key === named.nameKey && said.lang === lang ? said.text : this.t(named.nameKey);
        this.nameSaid = { key: named.nameKey, lang, text };
        const x = Math.round(at.x);
        const y = Math.round(at.y);
        const chip = this.nameChip();
        if (chip?.text !== text || chip.x !== x || chip.y !== y) this.nameChip.set({ text, x, y });
    }

    /**
     * The piece toolbar's anchor: its piece's box on screen, in CLIENT px
     * (the bar is drawn outside this view). A placed piece is measured as
     * it is drawn (`Camp3dScene.pieceScreenBox`: its model's own vertices,
     * so the bar stands on the model's real top); the ghost, carrying, or a
     * piece not drawn yet, by its corners projected through
     * `Camp3dScene.yardToCanvas` as the name chip's top is
     * (`home3dScreenBox`). The service keeps it only when it moves. Editing
     * only (`framed`).
     */
    private updateToolbarAnchor(scene: Camp3dScene): void {
        const corners = this.toolbarCorners();
        const subject = this.toolbarSubject();
        const canvas = this.canvas().nativeElement;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const drawn = subject ? scene.pieceScreenBox(subject, w, h) : null;
        const box = drawn ?? (corners ? home3dScreenBox(corners, point => scene.yardToCanvas(point, w, h)) : null);
        if (!box) return this.toolbar.setAnchor(null);
        const rect = canvas.getBoundingClientRect();
        // Canvas px to client px: the full view's zoom is the rect over the layout box.
        this.toolbar.setAnchor(home3dClientBox(box, rect, w ? rect.width / w : 1));
    }

    /** A room's name, as the docked editor's room switch says it. */
    private roomName(room: RoomLayout): string {
        return this.t(`story.home.room.${room.id}`);
    }

    /** The editor's pointer over the yard (`Camp3dControls`' intents): the room editor view's verbs, over the scene's yard picks. */
    private editorIntents(): Home3dPointerIntents {
        const report = this.crashReports.reportRejection('camp-3d/place');
        return {
            hover: (x, y) => {
                this.hoverAt = { x, y };
                if (this.driving()) home3dHover(this.editor, this.pickAt(x, y), id => this.pointedPiece.set(id));
                else this.pointedPiece.set(null);
            },
            tap: (x, y) => {
                if (this.driving()) home3dTap(this.editor, this.pickAt(x, y), report);
            },
            leave: () => {
                this.hoverAt = null;
                this.pointedPiece.set(null);
            },
            press: (x, y) => this.driving() && home3dPress(this.editor, this.pickAt(x, y)),
            drag: (x, y) => {
                if (this.driving()) home3dDrag(this.editor, this.pickAt(x, y));
            },
            drop: (x, y) => {
                if (this.driving()) home3dDrop(this.editor, this.pickAt(x, y), report);
            },
        };
    }

    /** The canvas's client box, which a pointer's client px are read against. */
    private canvasRect(): DOMRect {
        return this.canvas().nativeElement.getBoundingClientRect();
    }

    /** The scene's yard picks at a client point, for the editor's verbs to choose between (`Home3dPointerPick`). */
    private pickAt(clientX: number, clientY: number): Home3dPointerPick {
        return aim => {
            const scene = this.scene;
            if (!scene) return null;
            const rect = this.canvas().nativeElement.getBoundingClientRect();
            if (aim === 'piece') return scene.pickPiece(rect, clientX, clientY);
            const cell = aim === 'free' ? scene.pickFree(rect, clientX, clientY) : scene.pick(rect, clientX, clientY);
            return cell ? { cell, instanceId: null } : null;
        };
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

    /**
     * Is the camera the thing input is for — the camp drawing, and nothing
     * raised over it? Editing, the view sits in the docked editor's own
     * surface, so it asks whether that surface drives input (the room
     * editor view's rule) rather than whether any dialog is open.
     */
    private driving(): boolean {
        if (!this.scene || this.interrupted) return false;
        return this.editSource ? this.dialogs.drivesInput(this.host.nativeElement) : !this.dialogs.hasOpenDialogs();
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
        // Editing, the yard is framed in what the docked palette leaves.
        if (this.editSource) this.scene?.setFrameInset(this.frameInset(rect.width));
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    /**
     * The share of the canvas's width, on the right, that the docked
     * palette covers: the overlay's `--home3d-dock-inset`, as the
     * `.frame-area` probe measures it (the room editor view's rule). Zero
     * walking, and zero when what it leaves is under `HOME_3D.minFrameShare`.
     */
    private frameInset(canvasWidth: number): number {
        const area = this.frameArea()?.nativeElement;
        if (!area || canvasWidth <= 0) return 0;
        const free = Math.min(1, Math.max(0, area.getBoundingClientRect().width / canvasWidth));
        return free < HOME_3D.minFrameShare ? 0 : 1 - free;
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
                /**
                 * The facts the camp was built from (`PlotFacts`): its yard and
                 * the grid's top-left among them, so a spec can hold a grown
                 * yard's pieces to where they stood (#4606). One key: the
                 * chunk is capped (`camp-3d-chunk.spec.ts`).
                 */
                facts: this.facts,
                /** The road sign's foot, lifted half a cell, in CSS px on the canvas; null off screen or with no sign. */
                signOnCanvas: this.signOnCanvas(),
                /** True in editor mode (doc 77 §2.2): the docked editor's yard over the camp. */
                editing: this.editing(),
                /**
                 * Editing, what the editor layer draws (`Camp3dScene.editorDrawn`:
                 * the cursor, its verdict, the ghost, the highlight and the
                 * see-through), the store's cursor cell, the piece a pointer
                 * points at, the name chip's words and where the piece
                 * toolbar stands (client px, null with no bar); null walking.
                 */
                editor: this.editing()
                    ? {
                        drawn: this.scene?.editorDrawn() ?? null,
                        cursor: this.editor.cursor(),
                        pointed: this.pointedPiece(),
                        name: this.nameChip()?.text ?? null,
                        toolbar: this.toolbar.anchor(),
                    }
                    : null,
            }),
            /**
             * Editing, where yard cell (x, y)'s centre is on screen, client px
             * (`Camp3dScene.cellToClient`), so a spec clicks the yard as a
             * player does; null walking, with no camp, or off the yard.
             */
            cellToClient: (x: number, y: number) => {
                const scene = this.scene;
                if (!this.editing() || !scene) return null;
                return scene.cellToClient(this.canvas().nativeElement.getBoundingClientRect(), { x, y });
            },
            /**
             * Walking, where plot px (x, y) on the ground is on screen, client
             * px (`Camp3dScene.plotToCanvas`), so a spec clicks the camp to walk
             * there as a player does; null editing, with no camp, or off the lens.
             */
            plotToClient: (x: number, y: number) => {
                const scene = this.scene;
                if (this.editing() || !scene) return null;
                const rect = this.canvasRect();
                // Projected straight onto the client box, so the full view's zoom is already in it.
                const at = scene.plotToCanvas(x, y, 0, rect.width, rect.height);
                return at ? { x: rect.left + at.x, y: rect.top + at.y } : null;
            },
            /**
             * Every drawn Pokémon against the house, world units
             * (`campWalkerClearance`, a dynamic import): the house's box, each body's
             * feet, reach and depth, and `clear` when no part of it is inside
             * the house (owner 2026-11-21). Null with no scene.
             */
            walkerClearance: async () => (await import('./camp-3d-probe')).campWalkerClearance(this.scene),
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
            /** Pin one preset (or 'auto', the software row under SwiftShader), as Settings → Video does: the flat-piece probe's sweep. */
            setPreset: (preset: GraphicsChoicePreset | 'auto') => this.graphics.setMode(preset),
            /** doc 79's look switches over this camp (`camp-3d-probe.ts`, a dynamic import no player fetches); null with no scene. */
            look: async () => (await import('./camp-3d-probe')).campLook(this.scene),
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
