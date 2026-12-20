import { GROUND_TIMBER } from '../../../../core/scenes/district-kit/district-ground-surfaces';
import { PmdSpeechBubbleComponent } from '../../../../shared/components/speech-bubble/pmd-speech-bubble.component';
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
    output,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import * as THREE from 'three';
import { TranslationService } from '@singularity/ngx-utils';

import { AssetService } from '../../../../core/services/asset.service';
import { CrashReportService } from '../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { GraphicsSettingsService } from '../../../../core/services/graphics/graphics-settings.service';
import { ModelPrefetchService } from '../../../../core/services/graphics/model-prefetch.service';
import { View3dHandoverService, reportNextFrame } from '../../services/view-3d-handover.service';
import { Home3dOverlayService, type Home3dRoomFrame } from '../../services/home-3d-overlay.service';
import { Home3dWalkService } from '../../services/home-3d-walk.service';
import { HomeEditorStore } from '../../services/home-editor.store';
import { HomePieceToolbarService } from '../../services/home-piece-toolbar.service';
import { InputBindingsService } from '../../../../core/services/input/input-bindings.service';
import { PageOwnerService, type PageOwner } from '../../../../core/services/input/page-owner.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { placeOrbitCamera } from '../../../../shared/lib/three/orbit-placement';
import { PhaserLoopPark } from '../../../../shared/lib/three/phaser-park';
import { TownLightingService } from '../../../../core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { HOME_3D_STAGE } from '../../config/home-3d-stage.config';
import { HOME_3D_WALK } from '../../config/home-3d-walk.config';
import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { HOME_3D_CAMERA_ACTIONS, INPUT_ACTIONS, type InputAction } from '../../../../shared/config/input-bindings.config';
import { keyName } from '../../../../shared/lib/controls-labels/controls-labels';
import { HOME_STYLES, homeStyleTrim, roomSurfaces } from '../../../../shared/config/home/home-style.config';
import { PLOT_SIGN_ART } from '../../config/friend-plots';
import { SheetLoaderService } from '../../../../core/services/sheet-loader/sheet-loader.service';
import { ParticleLoaderService } from '../../../dungeon/lib/particle/particle-loader.service';
import type { Cell, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { MAIN_ROOM_ID, backRoomDoorCells } from '../../../../shared/lib/home-layout/placement';
import { isOutdoorRoom } from '../../../../shared/lib/home-draw/yard-ground';
import { lightingAtTime } from '../../../../shared/lib/lighting/lighting-clock';
import type { LightingFrame } from '../../../../shared/lib/lighting/lighting.types';
import { emojiInkSegments, type InkSegment } from '../../../../shared/lib/canvas-text/ink-bounds';
import { activeGamepad } from '../../../../shared/lib/input/gamepad-poll';
import { camp3dHouseModelIds } from '../../lib/camp-model-ids';
import { home3dFurnitureArt, home3dHouseArt, home3dLotSignArt, home3dSurfaceArt, type Home3dSheetLookup } from './home-3d-art';
import type { Home3dCursorState } from './home-3d-cursor';
import {
    home3dClientBox,
    home3dEditorCursorState,
    home3dEditorHighlight,
    home3dEditorNamedPiece,
    home3dEditorToolbarAnchor,
    home3dEditorToolbarSubject,
    home3dPieceList,
    home3dScreenBox,
} from './home-3d-editor-surface';
import { home3dFrameDistance, home3dVisibleHalfWidth } from './home-3d-frame';
import {
    HOME_3D_CAMERA_COMMANDS,
    Home3dControls,
    bindHome3dInput,
    home3dCameraKeyGate,
    home3dCameraTarget,
    home3dCameraRoutes,
    home3dDrag,
    home3dDrop,
    home3dHover,
    home3dPress,
    home3dTap,
    home3dTriggersFree,
    type Home3dCameraButton,
    type Home3dPointerPick,
} from './home-3d-input';
import {
    HOME_3D_WORLD_PER_PX,
    home3dLotSignPoint,
    home3dShell,
    home3dYardShell,
    type Home3dShell,
    type Home3dYardShell,
} from './home-3d-layout';
import type { Home3dRoomArt, Home3dYardArt } from './home-3d-room';
import { home3dModelRegistry } from './home-3d-models';
import { Home3dScene, type Home3dSceneResident } from './home-3d-scene';
import { Home3dStageCamera } from './home-3d-stage-camera';
import { Home3dCameraCarry } from './home-3d-camera-carry';
import { LibGameButtonDirective, type LibIconName } from '@singularity/ngx-ui';
import { VIEW_3D_ZOOM_GROUP_KEY, View3dCameraToolsComponent, type View3dCameraTool } from '../../ui/view-3d-hint/view-3d-camera-tools.component';
import { PANEL_DECORATE, PANEL_RESIDENTS, PANEL_TO_2D, view3dHudTools } from '../../ui/view-3d-hint/view-3d-hud-tools';
import { View3dHudPanelService } from '../../services/view-3d-hud-panel.service';
import { View3dPhoneService } from '../../services/view-3d-phone.service';
import { labelFootY, promptChipFootY } from '../../../../shared/lib/three/prompt-chip';
import { View3dLabelComponent } from '../../ui/view-3d-hint/view-3d-label.component';
import { documentLabelEmPx, signAimed, signLabelFade } from '../../ui/view-3d-hint/view-3d-label-placement';
import { ScreenShade, sameEmoteChips, type EmoteChip } from './home-3d-walk-overlay';
import { editorCursorWords } from '../../lib/editor-cursor-words';
import { DOCUMENT } from '@angular/common';
import { documentLocale } from '../../../../shared/lib/util/intl-locale';

/** The editor's keys the canvas answers to: its four directions and confirm. W/A/S/D are fixed beside them. */
const CANVAS_EDITOR_ACTIONS: readonly InputAction[] = [
    INPUT_ACTIONS.HOME_UP,
    INPUT_ACTIONS.HOME_LEFT,
    INPUT_ACTIONS.HOME_DOWN,
    INPUT_ACTIONS.HOME_RIGHT,
];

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

/** A chat line floated over its speaker, split into runs for the ink rule. */
interface ChatChip {
    speaker: string;
    text: string;
    runs: readonly InkSegment[];
    x: number;
    y: number;
}

/** One camera button: its command, its icon and its name's key. */
interface CameraButton {
    readonly command: Home3dCameraButton;
    readonly icon: LibIconName;
    readonly key: string;
}

/**
 * Every gesture's button twin (WCAG 2.5.7), in reading order. Literal keys,
 * for `i18n-keys.spec.ts`. Zoom alone: nothing turns the camera (owner
 * playtest 2026-10-27), so there is no look or Plan/Stage button.
 */
const CAMERA_BUTTONS: readonly CameraButton[] = [
    { command: 'zoomIn', icon: 'zoom_in', key: 'story.home.view3d.camera.zoom-in' },
    { command: 'zoomOut', icon: 'zoom_out', key: 'story.home.view3d.camera.zoom-out' },
    { command: 'recentre', icon: 'recenter', key: 'story.home.view3d.recentre' },
];

/**
 * The home's 3D view (ticket #1583): the room being decorated, drawn in
 * three.js, and since step 3 edited in it too. It lives in the lazy
 * `features/home/view-3d/home` chunk, behind the editor and walk hosts' two @defer sites.
 *
 * `HomeEditorStore` is the one authority, as it is in 2D. This view draws
 * the store's room, cursor and piece in hand (walk mode draws the room the
 * scene draws instead, `room`: a visitor's is the host's), and turns a pointer into a
 * cell (`Home3dScene.pick`, a `THREE.Raycaster`) for the same store calls
 * the 2D scene makes: `previewAt` on hover, `placeAt` on a tap with a piece
 * in hand, `setCursor` on a tap without — at the anchor of the piece whose
 * picture was clicked (`Home3dScene.pickPiece`), else the floor cell. An
 * empty-handed hover only lights the piece it points at (`highlighted`).
 * With empty hands the cursor is a pointer, as in 2D: its outline is the
 * whole footprint of the piece it is on (`home3dEmptyHandCursor`, through
 * `home3dEditorCursorState`), lit, and
 * named by a chip over its top (`nameChip`, `aria-hidden`: the docked
 * editor's "On:" line already says it). With a piece in hand the cursor
 * shows where it lands (`Home3dCursor`), and while there is a cursor the
 * scene draws whatever stands in front of it see-through — never in walk
 * mode, which has no cursor. No rule lives here — the verdict,
 * the refusal and its words are the store's, and the docked editor beside
 * the room (`Home3dOverlayComponent`) shows and speaks them. Its keys and
 * pad are the editor's own; this view adds only the camera
 * (`Home3dControls`), on keys and buttons the editor does not use.
 *
 * The camera is Paper Mario's stage (`Home3dStageCamera`, doc 56 §4): a
 * fixed yaw and pitch that nothing turns, a zoom, and a follow along x —
 * the leader in walk mode, the editor's cursor in the editor. The room is
 * framed in the part of the canvas the docked palette leaves, which the
 * overlay publishes as `--home3d-dock-inset` (the `.frame-area` probe
 * measures it, so this view never reads the editor's layout).
 *
 * The room keeps simulating while this renderer draws its live actor frame.
 * On the way out everything is disposed and the context is force-lost.
 *
 * Settings → Video (`GraphicsSettingsService`, the camp's presets) applies
 * live, as it does in the camp: the row and the caps go to the scene
 * (`Home3dScene.setGraphics` / `setLimits`) whenever either moves. The
 * room never measures for Auto (the camp earns that verdict, doc 67 §9);
 * it tells the store which GPU its context runs on before the first frame
 * (`tellGpu`), so a software rasterizer draws at the `software` row and a
 * device with no verdict yet at the guess from its real GPU.
 *
 * A friend-plot slot's view (doc 22 §6.4, doc 58 §1.6) is the one outdoor
 * room walk mode draws, and only ever read-only: the show home and its
 * "For sale" sign while unsold, the holder's pieces and their name sign once
 * sold. The sign stands in the lot's front margin (`home3dLotSignPoint`);
 * its words are a chip over it, and the canvas's name says them. The
 * editor mode here draws house rooms only: every yard, a deed holder's lot
 * included, is edited over its 3D camp (`Camp3dViewComponent` in editor
 * mode), or in 2D where it has no camp (doc 77 §2.1, A5, owner 2026-11-20).
 *
 * Accessibility: the canvas is focusable, an `img` named by a description
 * of the room as it stands now (it changes as the room does, never with the
 * camera), described by a SHORT line (aim, place, and the key for every
 * control), with `aria-keyshortcuts` from the bindings and a two-tone focus
 * ring.
 * Every camera gesture has a named button.
 */
@Component({
    imports: [LibGameButtonDirective, View3dCameraToolsComponent, View3dLabelComponent, PmdSpeechBubbleComponent],
    selector: 'app-home-3d-view',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: { '[class.walk-view]': 'walk()' },
    template: `
        <app-view-3d-camera-tools class="stage-tools" [label]="t('story.home.view3d.camera.label')"
            [tools]="cameraButtons()" (pressed)="pressTool($event)" [panel]="phone()" />
        <div class="stage">
            <canvas
                #canvas
                [attr.tabindex]="walk() ? -1 : 0"
                role="img"
                [attr.aria-keyshortcuts]="keyShortcuts()"
                [attr.aria-label]="description()"
                aria-describedby="home3d-controls"></canvas>
            <!-- The framed area: the stage less the docked palette's inset,
                 which the overlay publishes. Measured, never seen. -->
            <div #frameArea class="frame-area" aria-hidden="true"></div>
            @if (walk() && promptChip(); as prompt) {
                <!-- The 2D Phaser text has no live region. The canvas names
                     the prompt; this visual twin must not announce it again. -->
                <app-view-3d-label class="prompt-chip" kind="prompt" [text]="prompt.text" [x]="prompt.x" [y]="prompt.y" />
            }
            @if (walk()) {
                @for (line of chatChips(); track line.speaker) {
                    <!-- A chat line over its speaker, as the 2D room floats
                         it (doc 23 §2). The chat log already carries it to
                         assistive tech; this is its visual twin. -->
                    <span class="chat-chip" aria-hidden="true" [style.left.px]="line.x" [style.top.px]="line.y"><app-pmd-speech-bubble class="chat-bubble" tone="light">@for (run of line.runs; track $index) {<span [class.ink-shift]="run.shiftEm !== 0" [style.top.em]="run.shiftEm || null">{{ run.text }}</span>}</app-pmd-speech-bubble></span>
                }
                @for (emote of emoteChips(); track $index) {
                    <!-- A story's emotion glyph over a body, as the 2D room
                         pops it (CutsceneDirector.emote): the story box
                         carries the words; this is the glyph's visual twin. -->
                    <span class="emote-chip" aria-hidden="true" [style.left.px]="emote.x" [style.top.px]="emote.y" [style.color]="emote.color">{{ emote.glyph }}</span>
                }
            }
            <!-- The room camera's fade or flash (sleep's fade to black),
                 laid over the room as 2D lays it. Set per frame. -->
            <div #shade class="screen-shade" aria-hidden="true"></div>
            @if (signChip(); as sign) {
                <!-- The slot's sign, its words over it as the 2D road paints
                     them (walking, only near it). The canvas's name already
                     reads them; this is their visual twin, aria-hidden, and
                     is never read a second time. -->
                <app-view-3d-label class="sign-chip" kind="sign" [text]="sign.text" [x]="sign.x" [y]="sign.y" [fade]="sign.fade" [inPane]="!walk()" />
            }
            @if (!walk() && !toolbar.anchor() && nameChip(); as name) {
                <!-- The piece the cursor is on, over its top. The canvas's
                     name already says it (#4474 part 3: "Under the cursor");
                     this is its visual twin, and is never read a second time.
                     Not while the piece toolbar stands there: it names the
                     piece itself. -->
                <app-view-3d-label class="name-chip" kind="name" [text]="name.text" [x]="name.x" [y]="name.y" inPane />
            }
            @if (interrupted()) {
                <div class="interrupted" role="alert">
                    <p>{{ t('story.home.view3d.fallback') }}</p>
                    <button type="button" libGameBtn variant="secondary" (click)="close()">
                        {{ t('story.home.view3d.to-2d') }}
                    </button>
                </div>
            }
        </div>
        <!-- The canvas's description: SHORT, and for a reader only (a
             hidden element is still read when aria-describedby names it). The
             long controls sentence that sat under the room until 2026-10-07
             is the Controls dialog's "Home in 3D" section now (owner
             playtest: "should be in an options menu"); this names the two
             things a reader needs first and the key that lists the rest. -->
        <p id="home3d-controls" hidden>{{ t(walk() ? 'story.home.view3d.walk-controls' : 'story.home.view3d.controls-short', controlsParams()) }}</p>
    `,
    styles: [`
        /* Screen space inside the full view's zoom (FullViewComponent):
           lengths that must be real pixels divide by it. */
        :host { position: relative; display: flex; flex-direction: column; min-width: 0; min-height: 0; font-family: var(--ui-font-family, 'Pokemon-MD', sans-serif); }
        /* A container, so a length the overlay publishes in cqw (the dock
           inset) resolves against the stage's own width. */
        .stage { position: relative; flex: 1 1 auto; min-height: calc(132px * var(--ui-dialog-zoom-inv, 0.3333)); background: #0a0c14; overflow: hidden; container-type: inline-size; }
        .frame-area { position: absolute; top: 0; left: 0; height: 0; width: calc(100% - var(--home3d-dock-inset, 0px)); visibility: hidden; pointer-events: none; }
        canvas { display: block; width: 100%; height: 100%; touch-action: none; outline: none; }
        /* The focus ring is two-tone, white over black, so it holds at least
           3:1 against whatever the room behind it is papered with (WCAG
           2.4.7, 1.4.11). The black half is the stage's, drawn over the
           canvas edge, because a canvas paints over its own inset shadow.
           On :focus, not :focus-visible: the pad focuses this canvas too, and
           the global ring (styles.scss) never draws on a canvas. */
        canvas:focus { outline: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)) solid #fff; outline-offset: calc(-3px * var(--ui-dialog-zoom-inv, 0.3333)); }
        .stage:has(> canvas:focus)::after { content: ''; position: absolute; inset: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)); border: calc(3px * var(--ui-dialog-zoom-inv, 0.3333)) solid #000; pointer-events: none; z-index: 1; }
        /* Top LEFT: the docked editor takes the right-hand side. Walking, inside the screen's safe area (--view3d-safe-*, the walk host's). */
        /* The camera strip (View3dCameraToolsComponent, the camp's too) sizes
           in em off its own font size: in walk mode a canvas sibling's one
           magnified size, the camp's and the HUD dock's, and in the editor's
           zoomed full view that SAME size on screen, through the zoom's
           inverse (owner 2026-11-20: a fixed 16 real px went tiny there),
           with the 44px tap floor the same way. ui-scale.config.spec.ts
           holds the two equal. */
        .stage-tools { position: relative; flex: 0 0 auto; align-self: flex-start; z-index: 3; max-width: calc(100% - var(--home3d-dock-inset, 0px)); margin: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); font-size: calc(max(12px, calc(12px * var(--ui-magnification, 3))) * var(--ui-dialog-zoom-inv, 0.3333)); --view3d-tool-min: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); }
        :host(.walk-view) .stage-tools { position: absolute; top: var(--view3d-safe-top, 0px); left: var(--view3d-safe-left, 0px); margin: 0.65em; max-width: 45%; font-size: max(12px, calc(12px * var(--ui-magnification, 3))); --view3d-tool-min: 44px; }
        .stage-tools.touch-panel { max-width: calc(100% - var(--home3d-dock-inset, 0px) - calc(16px * var(--ui-dialog-zoom-inv, 0.3333))); --view3d-px: calc(1px * var(--ui-dialog-zoom-inv, 0.3333)); }
        :host(.walk-view) .stage-tools.touch-panel { max-width: calc(100% - 1.3em - var(--view3d-safe-left, 0px) - var(--view3d-safe-right, 0px)); --view3d-px: 1px; }
        /* The prompt, the slot sign and the name are app-view-3d-label: it
           sizes itself as a canvas sibling, or through the editor's zoom
           (inPane), and draws its own panel. */
        /* A speech bubble: the 2D room's own (app-pmd-speech-bubble, light: navy on cream, well over 4.5:1, box and tail one outline). */
        /* The wrapper hangs from the head point by its bottom, the bubble's tail included. */
        .chat-chip { position: absolute; display: flex; flex-direction: column; align-items: center; transform: translate(-50%, -100%); pointer-events: none; max-width: 40%; }
        .chat-bubble { display: block; padding: 4px 8px; color: #1d1f3e; line-height: 1.35; overflow-wrap: anywhere; text-align: center; }
        /* An emoji run moved onto the capitals' middle (emojiInkSegments): relative, so the line box stays put. */
        .chat-chip .ink-shift { position: relative; }
        /* A story's glyph: the 2D director's colour on its dark stroke (#20242c). */
        .emote-chip { position: absolute; transform: translate(-50%, -100%); pointer-events: none; font-size: 1.6em; line-height: 1; text-shadow: 0.08em 0 #20242c, -0.08em 0 #20242c, 0 0.08em #20242c, 0 -0.08em #20242c; }
        /* Over the canvas and its chips, under the camera tools (z-index 3) and the lost-context notice. */
        .screen-shade { position: absolute; inset: 0; z-index: 2; pointer-events: none; opacity: 0; background: #000; }
        .interrupted { position: absolute; inset: 0; z-index: 4; display: grid; place-content: center; gap: calc(8px * var(--ui-dialog-zoom-inv, 0.3333)); text-align: center; background: #17130f; }
        .interrupted p { margin: 0; line-height: 1.35; }
        .interrupted .lib-game-btn { min-height: calc(44px * var(--ui-dialog-zoom-inv, 0.3333)); }
    `],
})
export class Home3dViewComponent {
    /** Back to the 2D room: the overlay takes the surface down. */
    readonly walk = input(false);
    readonly leave = output<void>();
    /** The view cannot draw (a lost context, a failed mount, a throwing frame); emitted once. */
    readonly lostContext = output<void>();
    /** The renderer and its input are mounted; hosts may now offer the controls hint. */
    readonly ready = output<void>();

    private readonly assets = inject(AssetService);
    private readonly crashReports = inject(CrashReportService);
    private readonly dialogs = inject(DialogService);
    private readonly editor = inject(HomeEditorStore);
    private readonly documentRef = inject(DOCUMENT);
    /** The piece toolbar (#4474): drawn by the overlay over the room, at the anchor this view publishes. */
    protected readonly toolbar = inject(HomePieceToolbarService);
    private readonly scenes = inject(SceneService);
    private readonly park = new PhaserLoopPark();
    private readonly overlay = inject(Home3dOverlayService);
    private readonly bindings = inject(InputBindingsService);
    private readonly sheets = inject(SheetLoaderService);
    /** The 2D room's particle manifest: the room's ambience plays its sheets. */
    private readonly particles = inject(ParticleLoaderService);
    private readonly trans = inject(TranslationService);
    private readonly ui = inject(UiSettingsService);
    private readonly townLighting = inject(TownLightingService);
    private readonly graphics = inject(GraphicsSettingsService);
    private readonly prefetch = inject(ModelPrefetchService);
    private readonly walkHost = inject(Home3dWalkService);
    private readonly handover = inject(View3dHandoverService);
    /** The camera a Decorate swap hands from one view to the next. */
    private readonly cameraCarry = inject(Home3dCameraCarry);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
    private readonly pageOwners = inject(PageOwnerService);
    /**
     * The camera, as a page owner that turns nothing: it reads the triggers
     * itself, as its zoom. Focus on the room makes it the ACTIVE owner, so a
     * pull there zooms and does not also turn the palette; a pull anywhere
     * else in the surface pages the palette and does not zoom. Never the
     * frame's pick otherwise (`selected`), so with a palette showing and
     * focus elsewhere the palette is the one spoken to.
     */
    private readonly cameraPages: PageOwner = {
        element: this.host.nativeElement,
        selected: () => false,
        pageBy: () => undefined,
    };
    private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
    /** The room camera's fade over the room (`Home3dRoomFrame.shade`), written straight to its style each frame. */
    private readonly shade = viewChild.required<ElementRef<HTMLElement>>('shade');
    private readonly shadeLook = new ScreenShade();
    private readonly frameArea = viewChild.required<ElementRef<HTMLElement>>('frameArea');

    /**
     * What the canvas answers to, for `aria-keyshortcuts`: the editor's
     * cursor keys and confirm, W/A/S/D, and the camera's — all from the
     * player's bindings, so a remap re-labels it.
     */
    protected readonly keyShortcuts = computed(() => {
        this.bindings.bindings();
        const tokens = [
            ...CANVAS_EDITOR_ACTIONS.flatMap(action => this.bindings.keysFor(action)),
            'w', 'a', 's', 'd',
            ...(this.walk() ? [INPUT_ACTIONS.HOME_INTERACT, INPUT_ACTIONS.HOME_VIEW_3D] : [INPUT_ACTIONS.HOME_CONFIRM]).flatMap(action => this.bindings.keysFor(action)),
            ...HOME_3D_CAMERA_ACTIONS.flatMap(action => this.bindings.keysFor(action)),
            ...this.bindings.keysFor(INPUT_ACTIONS.HOME_CONTROLS),
        ];
        return [...new Set(tokens.map(ariaKey))].join(' ');
    });

    /**
     * The short description's keys, in words, from the bindings: how to aim,
     * how to place, and which key lists every control.
     */
    protected readonly controlsParams = computed(() => {
        this.bindings.bindings();
        const t = (key: string, params?: object) => this.t(key, params as Record<string, string | number>);
        const first = (action: InputAction) => {
            const key = this.bindings.keysFor(action)[0];
            return key ? keyName(key, t) : this.t('story.controls.none');
        };
        return {
            aim: CANVAS_EDITOR_ACTIONS.map(first).join(', '),
            place: first(INPUT_ACTIONS.HOME_CONFIRM),
            controls: first(INPUT_ACTIONS.HOME_CONTROLS),
            interact: first(INPUT_ACTIONS.HOME_INTERACT),
            view: first(INPUT_ACTIONS.HOME_VIEW_3D),
        };
    });
    /**
     * The phone HUD (`View3dPhoneService`, owner 2026-11-30): the camera's
     * buttons as one row of icons, zoom in and out one control, Recenter
     * without its words; walking, Residents, Decorate and "2D view" join it.
     * The row (`.stage-tools.touch-panel`) is as wide as its 44 real px
     * buttons and never wider than the stage less its margins, past which
     * it scrolls sideways rather than wrapping to a second row; its px are
     * real px through `--view3d-px` (the zoom's inverse in the editor, 1 on
     * the canvas). The styles say none of this: the chunk's budget counts
     * their text.
     */
    protected readonly phone = inject(View3dPhoneService).isPhone;
    private readonly hudPanel = inject(View3dHudPanelService);
    /** Walking on a phone: the row holds the house's HUD buttons, and the dock leaves its own out. */
    protected readonly holdsHud = computed(() => this.walk() && this.phone());
    /**
     * The camera buttons, named, with the key each stands for (the camp's
     * strip, `View3dCameraToolsComponent`): Recenter with its words on a
     * desktop; on a phone all icons, and walking the house's three after them.
     */
    protected readonly cameraButtons = computed(() => {
        this.bindings.bindings();
        const phone = this.phone();
        const zoom = this.t(VIEW_3D_ZOOM_GROUP_KEY);
        const camera = CAMERA_BUTTONS.map((button): View3dCameraTool => {
            const key = this.bindings.keysFor(HOME_3D_CAMERA_COMMANDS[button.command])[0];
            return {
                command: button.command,
                icon: button.icon,
                name: this.t(button.key),
                shortcut: key ? ariaKey(key) : null,
                labelled: button.command === 'recentre' && !phone,
                group: phone && button.command !== 'recentre' ? zoom : null,
            };
        });
        if (!this.holdsHud()) return camera;
        return [...camera, ...view3dHudTools({
            // A friend plot (doc 22 §6.4) has a lot, not a house: nobody lives there.
            residents: this.editor.insideHouse() && !this.editor.plotTarget(),
            decorate: this.editor.entry(),
            team: this.editor.plotTarget()?.hostName ?? '',
            name: (key, params) => this.t(key, params),
            shortcut: action => {
                const key = this.bindings.keysFor(action)[0];
                return key ? ariaKey(key) : null;
            },
        })];
    });
    protected readonly interrupted = signal(false);
    private requiredArtPending = true;

    /** Who was home when the view opened. Read once for the room description; rendered actors come from the live frame. */
    private readonly facts = this.overlay.sceneFacts();
    private readonly residents: readonly Home3dSceneResident[] = this.facts?.residents ?? [];
    private readonly style = HOME_STYLES[this.facts?.style ?? 'house'];
    /** The room they are standing in — the scene's: the residents are not drawn, or named, in another. */
    private readonly residentsRoomId = this.overlay.sceneRoom()?.id ?? null;

    /**
     * The room this view draws. Walk mode draws the room the SCENE is
     * drawing: for a visitor that is the host's room from the visit snapshot
     * (doc 58 §1.6), never their own save. The editor is owner-only (MP-1),
     * so it draws the editor's.
     */
    private readonly room = computed(() => this.walk() ? this.overlay.sceneRoom() : this.editor.room());

    /**
     * The friend-plot slot walk mode is showing, or null in a house room.
     * The editor never draws one here: a deed's lot, like every yard, is
     * edited over its 3D camp or in 2D (doc 77 §2.1, A5).
     */
    private readonly lot = computed(() => this.walk() ? this.overlay.sceneLot() : null);

    /**
     * What the slot's sign says, in the 2D road sign's words: "For sale"
     * while unsold, the holder's plot once sold — or plain "Sold" until
     * their name has been read.
     */
    private readonly lotSignText = computed(() => {
        const lot = this.lot();
        if (!lot) return null;
        if (!lot.sold) return this.t('story.home.plots.sign.for-sale', { slot: lot.slot + 1 });
        return lot.holder ? this.t('story.home.plots.sign.owned', { team: lot.holder }) : this.t('story.home.view3d.lot-sold');
    });

    /** The stage camera; `mount` builds a fresh one. */
    camera = new Home3dStageCamera({ reducedMotion: this.ui.reduceMotion() });

    /** Keys, buttons and gestures for the camera, and what a pointer means for the editor. */
    controls = this.buildControls(false);

    /** The canvas's name: the room as it stands, never the camera — it does not change while you look around. */
    protected readonly description = computed(() => {
        const room = this.describe(this.room());
        // Editing, where the cursor is and what stands there (#4474 part 3:
        // the Cursor pane's last two lines, the 2D room's description too).
        if (!this.walk()) return `${room} ${editorCursorWords(this.editor, (key, params) => this.t(key, params), documentLocale(this.documentRef))}`;
        const position = this.walkPosition();
        return position ? `${room} ${position}` : room;
    });
    /** Set only when its text or its whole-px spot moves: a new value is a change-detection pass. */
    protected readonly promptChip = signal<{ text: string; x: number; y: number } | null>(null);
    /** The editor's twin of the prompt chip: the name of the piece the cursor is on, empty-handed. Set as sparingly. */
    protected readonly nameChip = signal<{ text: string; x: number; y: number } | null>(null);
    /** Chat lines over their speakers, walk mode only (doc 23 §2). Set only when one moves or changes. */
    protected readonly chatChips = signal<readonly ChatChip[]>([]);
    /** A story's emotion glyphs over their bodies (`Home3dRoomFrame.emotes`). Set only when one moves, comes or goes. */
    protected readonly emoteChips = signal<readonly EmoteChip[]>([]);
    /** The chips' font, read once: what an emoji run's shift is measured in. */
    private chipFontFamily: string | null = null;
    private readonly chatPoint = new THREE.Vector3();
    /** The slot sign's words over it, in walk mode and on a lot the editor decorates. Set as sparingly. */
    protected readonly signChip = signal<{ text: string; x: number; y: number; fade: number } | null>(null);
    /**
     * Walk mode's leader this frame, for the sign's fade and clearance: its
     * feet in room world units and its head on the canvas; null in the
     * editor or before a frame.
     */
    private leaderSpot: { worldX: number; worldZ: number; head: { x: number; y: number }; prompt: string | null } | null = null;
    /** One label em in CSS px, and the canvas size and text size it was read at. */
    private labelEm: { key: string; px: number } | null = null;
    /** What `nameChip` was last worded from, so a still frame does not word it again. */
    private nameSaid: { key: string; lang: string; text: string } | null = null;
    private readonly walkPosition = signal('');
    /** What `walkPosition` was last worded from, so a still frame does not word it again. */
    private walkSaid: { x: number; y: number; prompt: string | null; lang: string } | null = null;
    /** The room's shell, built when the room changes rather than every frame. */
    private readonly shell = computed(() => {
        const room = this.room();
        return room ? home3dShell(room) : null;
    });
    private readonly promptCamera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, 1, HOME_3D.cameraNear, HOME_3D.cameraFar);
    private readonly promptPoint = new THREE.Vector3();

    /** The editor's cursor, footprint, verdict and piece in hand, as the 3D cursor draws them (`home3dEditorCursorState`). */
    private readonly cursorState = computed<Home3dCursorState | null>(() =>
        this.walk() ? null : home3dEditorCursorState(this.editor, this.lookup));

    /**
     * The piece a mouse or pen is pointing at, empty-handed — VIEW-LOCAL: it
     * lights the piece and moves nothing in the store, so the keyboard's
     * cursor stays where the keys left it. Null over the floor, off the
     * canvas, and from any change to the room until the pointer next moves.
     */
    private readonly pointedPiece = signal<string | null>(null);

    /** The selection highlight, empty-handed: the pointed piece, else the cursor's (`home3dEditorHighlight`). */
    private readonly highlighted = computed<string | null>(() =>
        this.walk() ? null : home3dEditorHighlight(this.editor, this.pointedPiece()));

    /** What the name chip names, empty-handed, and its top (`home3dEditorNamedPiece`). */
    private readonly namedPiece = computed(() => this.walk() ? null : home3dEditorNamedPiece(this.editor));

    /** Where the piece toolbar stands: its piece's corners, world units (`home3dEditorToolbarAnchor`); null with no bar. */
    private readonly toolbarCorners = computed(() => this.walk() ? null : home3dEditorToolbarAnchor(this.editor, this.toolbar.mode()));
    /** The placed piece the bar is for, measured as drawn (`home3dEditorToolbarSubject`); null carrying or with no bar. */
    private readonly toolbarSubject = computed(() => this.walk() ? null : home3dEditorToolbarSubject(this.editor, this.toolbar.mode()));

    private readonly lookup: Home3dSheetLookup = key => this.sheets.get('objects', key);
    private scene: Home3dScene | null = null;
    private destroyed = false;
    /** A probe's pinned light (`home3d.setTimeOfDay`), for captures at one hour; null follows the town. */
    private pinnedLight: LightingFrame | null = null;
    private left = false;
    /** The canvas's width over its height. */
    private aspect = 1;
    /** The framed area's: the canvas less the docked palette. */
    private frameAspect = 1;
    /** The editor's cursor as the follow last saw it; a new cell is followed again after a slide. */
    private trackedCursor: Cell | null = null;
    /** False from a slide until the cursor next moves: the stage stays where the hand put it. */
    private followCursor = true;

    constructor() {
        let unbind = (): void => undefined;
        let observer: ResizeObserver | null = null;
        let uninstallProbe = (): void => undefined;
        let unregisterPicture = (): void => undefined;
        let detachCamera = (): void => undefined;
        const unpage = this.pageOwners.register(this.cameraPages);
        // This view draws the piece toolbar, so Enter and A open it here (#4474).
        const undraw = this.toolbar.attachView();

        // Walking on a phone the row carries Residents, Decorate and "2D
        // view", so the dock leaves its own out; given back on the way out.
        effect(() => {
            const held = this.holdsHud();
            untracked(() => {
                if (this.walk()) this.hudPanel.hold(held);
            });
        });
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
            this.camera.setReducedMotion(reducedMotion);
            this.scene?.setReducedMotion(reducedMotion);
        });
        // The room follows the editor: a placement, a pick-up, an undo, a
        // swatch or another room is drawn as soon as the store has it. In
        // walk mode it follows the scene (a visitor's door to another room).
        effect(() => {
            const room = this.room();
            untracked(() => {
                // What the pointer was over may have moved or gone.
                this.pointedPiece.set(null);
                if (room && this.scene) this.scene.showRoom(room, this.artFor(room), this.surfaceKey(room));
            });
        });
        effect(() => {
            const cursor = this.cursorState();
            untracked(() => this.scene?.setCursor(cursor));
        });
        effect(() => {
            const highlighted = this.highlighted();
            untracked(() => this.scene?.setHighlight(highlighted));
        });

        afterNextRender(() => {
            if (this.destroyed || this.left) return;
            const canvas = this.canvas().nativeElement;
            if (!this.mount(canvas)) return;
            unbind = bindHome3dInput(canvas, this.controls, home3dCameraKeyGate(this.bindings, () => this.driving()));
            observer = new ResizeObserver(() => this.fit(canvas));
            observer.observe(canvas);
            observer.observe(this.frameArea().nativeElement);
            uninstallProbe = this.installProbe();
            // Its picture, for a Decorate swap to hold while the next view
            // builds (`View3dHandoverService`): rendered and read on demand.
            unregisterPicture = this.handover.registerView(canvas, () => this.scene?.redraw());
            // Its camera, for the view a swap brings up next to carry on from.
            detachCamera = this.cameraCarry.attach(() => ({ room: this.cameraRoomKey(this.room()), state: this.camera.state }));
            // The surface took focus first so its name was read; the room
            // is where a keyboard player starts from — its keys are the
            // editor's, and they work from here.
            const mounted = this.scene;
            if (mounted) void mounted.whenReady().then(success => {
                if (this.destroyed || this.left || this.scene !== mounted || this.interrupted()) return;
                if (!success) { this.supportFailure(); return; }
                this.requiredArtPending = false;
                if (!this.walk()) canvas.focus();
                this.ready.emit();
                void this.reportFirstFrame(mounted);
            });
        });

        inject(DestroyRef).onDestroy(() => {
            this.destroyed = true;
            unpage();
            unbind();
            observer?.disconnect();
            uninstallProbe();
            unregisterPicture();
            detachCamera();
            this.scene?.dispose();
            this.scene = null;
            this.toolbar.setAnchor(null);
            undraw();
            if (this.walk()) this.hudPanel.hold(false);
            this.releasePhaser();
        });
    }

    protected close(): void {
        if (this.left) return;
        this.left = true;
        this.leave.emit();
    }

    /** A camera button: one step of the gesture it stands for; the phone row's Residents, Decorate and "2D view" their own. */
    protected pressTool(command: string): void {
        if (command === PANEL_RESIDENTS) {
            this.hudPanel.requestResidents();
            return;
        }
        if (command === PANEL_DECORATE) {
            this.editor.pressDecorate();
            return;
        }
        if (command === PANEL_TO_2D) {
            this.close();
            return;
        }
        const button = CAMERA_BUTTONS.find(candidate => candidate.command === command);
        if (button) this.controls.press(button.command);
    }

    protected t(key: string, params?: Record<string, string | number>): string {
        const value = this.trans.instant(key, params);
        return typeof value === 'string' ? value : key;
    }

    /** Build the renderer while the room continues simulating. False when there is nothing to draw or no context. */
    private mount(canvas: HTMLCanvasElement): boolean {
        const room = this.room();
        if (!room || this.destroyed) {
            // Nothing to draw is a failed mount: the host's way back to 2D.
            if (!this.destroyed) this.interrupt();
            return false;
        }
        try {
            const walk = this.walk();
            this.camera = new Home3dStageCamera({ reducedMotion: this.ui.reduceMotion() });
            this.controls = this.buildControls(walk);
            // Step computes the follow before the scene reads its target.
            const camera = {
                step: (dt: number, frame: Home3dRoomFrame | null) => this.cameraFrame(dt, frame),
                targetX: () => this.camera.followX,
            };
            this.scene = new Home3dScene(
                canvas,
                room,
                {
                    resolveAssetUrl: rel => this.assets.getAssetUrl(rel),
                    // Built once a tick (`PlotScene.home3dFrame`), and shared
                    // by the camera, the prompt chip and the actors.
                    frame: () => this.overlay.roomFrame(),
                    framed: frame => {
                        this.updateWalkFrame(frame);
                        this.updateNameChip();
                        this.updateToolbarAnchor();
                        this.updateSignChip();
                    },
                    camera,
                    onContextLost: () => this.interrupt(),
                    // A throwing frame stopped the loop: report it, then the
                    // lost context's way back to 2D, alert and all.
                    onFrameError: error => {
                        this.crashReports.reportRejection('home-3d/frame')(error);
                        this.interrupt();
                    },
                    reducedMotion: this.ui.reduceMotion(),
                    art: this.artFor(room),
                    // The town's light, on the town's clock — what the 2D
                    // plot and the yard pane are lit by.
                    outdoorLight: () => this.pinnedLight ?? lightingAtTime(this.townLighting.now(), this.townLighting.profile({})),
                    // The structure's own light, where the room names none (as in 2D).
                    style: this.style.id,
                    // Settings → Video, read once the context can say which
                    // GPU it runs on: its first frame, its models' tier and
                    // its shadow map are the store's row for that GPU.
                    graphics: gpu => {
                        this.tellGpu(gpu);
                        return this.graphics.settings();
                    },
                    limits: this.graphics.limits(),
                    // The furniture's models, at the video preset's tier (the
                    // scene's); a staging server (`?assets=`) also asks for unshipped slots.
                    models: {
                        registry: home3dModelRegistry(!!this.assets.getBaseOverride()),
                        manifest: () => this.prefetch.manifest(),
                        prefetched: this.prefetch,
                    },
                    // The room's ambience: the sheet the 2D room would play.
                    particleSheet: key => this.particles.sheet(key),
                    // The day the room scene draws its beds on; each frame carries it on.
                    gardenDay: this.facts?.gardenDay,
                    // The hover outline, its own chunk: asked for at the first draw, here before the first hover.
                    loadOutline: () => import('../../../../shared/lib/three/object-outline-rings'),
                    // The post chain (GTAO and bloom), its own chunk: asked for only where the video setting wants AO (`home3dPostWanted`).
                    loadPost: () => import('../../../../shared/lib/three/stage-post'),
                },
                this.surfaceKey(room),
            );
            // The rest of the build, still inside the catch and before Phaser
            // is handed over: a throw here used to leave a frozen room behind
            // a 3D canvas that never drew (owner 2026-11-19). The loop's
            // first frame waits for the next animation frame, by which time
            // Phaser is headless below.
            this.scene.setCursor(this.cursorState());
            this.scene.setHighlight(this.highlighted());
            // The room keeps simulating so the frame reports live resident movement.
            this.fit(canvas);
            // A Decorate swap (walk mode to the docked editor, or back) is
            // the same room on the same stage: the first frame is the last
            // view's, and the camera eases from there to this view's fit.
            // From 2D the camera stands on its fit and leader at once, and
            // walking in swings down from the 2D view's overhead angle to
            // the stage (a snap under reduced motion); the editor opens on it.
            const carried = this.cameraCarry.take(this.cameraRoomKey(room));
            if (carried && this.handover.holding()) {
                this.camera.resume(carried);
            } else {
                this.camera.settle();
                if (walk) this.camera.enter();
            }
            this.scene.start();
        } catch (error) {
            console.error('[Home3D] renderer could not start', error);
            this.interrupt();
            return false;
        }
        // A start that already failed (its context lost, its first frame
        // thrown) has disposed the scene: Phaser is never handed to it.
        if (!this.scene) return false;
        // In both modes Phaser steps headless (residents keep moving) behind
        // a hidden canvas: two WebGL renderers drawing every frame is what
        // a phone cannot afford. The park shows the canvas again on
        // Phaser's first drawn frame, never the stale one.
        this.park.simulate(this.scenes.getCurrentScene()?.game, { hideCanvas: true });
        return true;
    }

    /**
     * What Auto reads off this device, from the GPU string the new context
     * tells, before the room draws: a software rasterizer's verdict is the
     * `software` row at once, and a device Auto has no verdict on yet stands
     * at the guess from its real GPU rather than the blind one. Never a
     * probe or a watch: the 3D camp measures (`GraphicsAutoRun`).
     */
    private tellGpu(gpu: string): void {
        const device = this.graphics.device(gpu);
        this.graphics.noteSoftwareRenderer(device);
        if (this.graphics.autoWanted()) this.graphics.recordAutoGuess(device);
    }

    /**
     * What the room is papered with: the room's swatches, else the
     * structure's style. The YARD has neither (`roomSurfaces` is null for it,
     * owner playtest 2026-10-07): it stands on its camp, `yardArt`.
     */
    private artFor(room: RoomLayout): Home3dRoomArt {
        const furniture = (piece: Parameters<Home3dRoomArt['furniture']>[0]) =>
            home3dFurnitureArt(piece.sheet, piece.animated, this.lookup);
        const surfaces = roomSurfaces(room, this.style);
        if (!surfaces) {
            const none = { art: null, repeatY: 1 };
            return { floor: none, wall: none, trim: homeStyleTrim(this.style.id), furniture, yard: this.yardArt(room) };
        }
        // A style's own surfaces stand at its albedo; a player's swatch as it is.
        const albedo = HOME_3D.surfaces.styleAlbedo[this.style.id];
        return {
            floor: { ...home3dSurfaceArt(surfaces.floor, 'floor', false, this.lookup), albedo: room.floor ? 1 : albedo.floor },
            wall: { ...home3dSurfaceArt(surfaces.wall, 'wall', surfaces.wallIsFace, this.lookup), albedo: surfaces.wallIsFace ? albedo.wall : 1 },
            trim: homeStyleTrim(this.style.id),
            furniture,
            backDoor: this.backDoor(room),
        };
    }

    /** The back room's door in this room's back wall (`backRoomDoor`): the main room of a house that has one. */
    private backDoor(room: RoomLayout): Cell | null {
        return this.facts?.backRoom && room.id === MAIN_ROOM_ID ? backRoomDoorCells(room).wall : null;
    }

    /**
     * The yard's camp ground and structure, from the room scene's facts — the
     * same cut of the same painting, and the same sheet, the 2D yard pane
     * draws. Without facts (no room scene) it is generic grass and no house.
     * An authored house (`visual`) hands over both of its sheets whole; one
     * this manifest no longer describes is drawn as before, its first cell.
     * The house also names the camp's model chain for itself
     * (`camp3dHouseModelIds` over its `structure` and `intended`, doc 77
     * §3.2, B1), so the yard stands the camp's house model where one comes
     * and the sheet is only its placeholder and fallback. A slot's show home
     * is a house like any other here.
     */
    private yardArt(room: RoomLayout): Home3dYardArt {
        const facts = this.facts?.yard ?? null;
        const ground = facts?.ground ?? null;
        const cut = ground && isOutdoorRoom(room) ? ground.cut : null;
        const house = facts?.house ?? null;
        const houseArt = (house?.visual ? home3dHouseArt(house.visual, this.lookup) : null)
            ?? (house ? home3dFurnitureArt(house.sheet, true, this.lookup) : null);
        // A slot's view stands its sign, feet on its point, as the road does.
        const sign = this.lot() && isOutdoorRoom(room)
            ? { w: PLOT_SIGN_ART.w, h: PLOT_SIGN_ART.feetRow, at: home3dLotSignPoint(room) }
            : null;
        return {
            // A structure with no picture still stands its model, as on the camp.
            shell: home3dYardShell(room, cut, house, sign),
            ground: ground && cut ? { kind: 'image', image: ground.image, region: cut.region } : null,
            house: houseArt,
            houseModels: house ? camp3dHouseModelIds(house) : [],
            houseSetbacks: house?.modelSetbacks ?? {},
            sign: sign ? home3dLotSignArt() : null,
            onSupportFailure: () => this.supportFailure(),
            supports: (facts?.supports ?? []).map(tile => ({
                at: tile.at,
                art: { kind: 'image' as const, image: GROUND_TIMBER.image, region: tile.source },
            })),
        };
    }

    /** Changes exactly when `artFor` would paint the shell differently. */
    private surfaceKey(room: RoomLayout): string {
        if (isOutdoorRoom(room)) {
            const lot = this.lot();
            return JSON.stringify([room.id, room.w, room.h, this.facts?.yard, lot ? [lot.slot, lot.sold] : null]);
        }
        return JSON.stringify([room.id, room.w, room.h, room.wallpaper ?? null, room.floor ?? null, this.backDoor(room)]);
    }

    private supportFailure(): void {
        if (this.destroyed || this.left || this.interrupted()) return;
        this.interrupt();
        // Walk mode's existing lost-context host restores 2D; the editor uses its leave host.
        if (!this.walk()) this.close();
    }

    /**
     * A lost context, a failed mount or a throwing frame: say so, free what
     * is left, give the game its loop back, and tell the host, in BOTH modes
     * (owner 2026-11-19): walk mode's host and the editor's full view each
     * take the view down onto 2D and hold 3D off for the session
     * (`Home3dWalkService.fail`). The panel this raises is only what shows
     * until they do.
     */
    private interrupt(): void {
        this.scene?.dispose();
        this.scene = null;
        if (!this.interrupted()) this.lostContext.emit();
        this.interrupted.set(true);
        this.releasePhaser();
    }

    private releasePhaser(): void {
        this.park.wake();
    }

    /** Which room a camera frames, for `Home3dCameraCarry`: a swap hands the camera on only within one room. */
    private cameraRoomKey(room: RoomLayout | undefined | null): string {
        return room ? `${room.id}:${room.w}x${room.h}` : '';
    }

    /** Keys, buttons and gestures for this mode's camera; walk mode's pointer means nothing to the editor. */
    private buildControls(walk: boolean): Home3dControls {
        const target = home3dCameraTarget(this.camera, () => this.worldPerPx(), () => {
            this.followCursor = false;
        });
        // Walk mode's pointer (doc 77 §6, W2; owner 2026-11-21): a tap
        // stands a sitter up or walks the leader there, the held right
        // button faces the pointer, and hovering does nothing.
        const intents = walk
            ? {
                hover: () => undefined,
                tap: (x: number, y: number) => this.walkTap(x, y),
                face: (x: number, y: number) => this.walkFace(x, y),
            }
            : {
                hover: (x: number, y: number) => this.hover(x, y),
                tap: (x: number, y: number) => this.tap(x, y),
                leave: () => this.pointedPiece.set(null),
                press: (x: number, y: number) => this.press(x, y),
                drag: (x: number, y: number) => this.drag(x, y),
                drop: (x: number, y: number) => this.drop(x, y),
            };
        return new Home3dControls(target, intents, home3dCameraRoutes(this.bindings), { walk });
    }

    /** How far one CSS px of the canvas reaches at the pivot, world units: a slide's scale. */
    private worldPerPx(): number {
        const height = this.canvas().nativeElement.getBoundingClientRect().height;
        if (height <= 0) return 0;
        return (2 * home3dVisibleHalfWidth(this.camera.goal.dist, 1)) / height;
    }

    /**
     * One camera frame: the pad, when this surface is the one driving it —
     * the bound buttons, and the triggers while no list has focus and no list is the page
     * owner a pull goes to (`cameraPages`) — the held camera keys, and the
     * follow along x: the leader in walk mode, the cursor in the editor.
     */
    private cameraFrame(dtSec: number, frame: Home3dRoomFrame | null) {
        const pad = this.driving() ? activeGamepad() : null;
        const pages = this.pageOwners.active();
        const triggersFree =
            home3dTriggersFree(this.host.nativeElement.ownerDocument.activeElement) &&
            (pages === null || pages === this.cameraPages);
        this.controls.step(dtSec, pad, triggersFree);
        const pose = this.camera.step(dtSec);
        const room = this.room();
        if (!room) return pose;
        const halfWidth = room.w * HOME_3D.cellWorld / 2;
        const visible = home3dVisibleHalfWidth(pose.dist, this.frameAspect);
        const reducedMotion = this.ui.reduceMotion();
        if (this.walk()) {
            const leader = frame?.leader;
            if (leader) this.camera.track(leader.x * HOME_3D_WORLD_PER_PX - halfWidth, halfWidth, visible, dtSec, reducedMotion);
            return pose;
        }
        // The editor follows its cursor to the edge of the view, not to
        // its centre, and not at all from a slide until the cursor moves.
        const cursor = this.editor.cursor();
        if (cursor.x !== this.trackedCursor?.x || cursor.y !== this.trackedCursor.y) {
            this.trackedCursor = cursor;
            this.followCursor = true;
        }
        const rect = this.cursorState()?.rect;
        const target = this.followCursor && rect ? (rect.u0 + rect.u1) / 2 : this.camera.followX;
        this.camera.track(target, halfWidth, visible, dtSec, reducedMotion, visible - HOME_3D_STAGE.cursorMargin);
        return pose;
    }

    /** Semantic position is independent of the camera; only the visual chip is projected. */
    private updateWalkFrame(frame: Home3dRoomFrame | null): void {
        const room = this.room();
        const shell = this.shell();
        // The editor lays no fade; walking, no frame holds the one on screen (`applyFrame`).
        if (this.walk()) this.shadeLook.applyFrame(this.shade().nativeElement, frame);
        else this.shadeLook.apply(this.shade().nativeElement, null);
        this.leaderSpot = null;
        if (!this.walk() || !frame || !room || !shell) {
            this.walkSaid = null;
            this.walkPosition.set('');
            this.promptChip.set(null);
            if (this.chatChips().length) this.chatChips.set([]);
            if (this.emoteChips().length) this.emoteChips.set([]);
            return;
        }
        const cellPx = HOME_3D.cellWorld / HOME_3D_WORLD_PER_PX;
        const x = Math.floor(frame.leader.x / cellPx) + 1;
        const y = Math.floor(frame.leader.y / cellPx) + 1;
        const said = this.walkSaid;
        const promptText = frame.prompt?.text ?? null;
        const lang = this.trans.getCurrentLang();
        if (!said || said.x !== x || said.y !== y || said.prompt !== promptText || said.lang !== lang) {
            this.walkSaid = { x, y, prompt: promptText, lang };
            this.walkPosition.set(this.t('story.home.view3d.walk-position', {
                x, y, prompt: promptText ?? this.t('story.home.view3d.none'),
            }));
        }
        const prompt = frame.prompt;
        const at = this.scene?.cameraState();
        if (!at) {
            this.promptChip.set(null);
            if (this.chatChips().length) this.chatChips.set([]);
            if (this.emoteChips().length) this.emoteChips.set([]);
            return;
        }
        const canvas = this.canvas().nativeElement;
        const centre = shell.centre;
        this.promptCamera.aspect = this.aspect;
        this.promptCamera.position.set(at.x, at.y, at.z);
        this.promptCamera.lookAt(this.camera.followX, centre.y, centre.z);
        this.promptCamera.updateProjectionMatrix();
        this.promptCamera.updateMatrixWorld();
        this.updateChatChips(frame, room, canvas);
        this.updateEmoteChips(frame, room, canvas);
        // The walker's head, through the same camera: no label hangs over
        // the walker (promptChipFootY, labelFootY), and the sign fades with
        // the feet's distance from it (updateSignChip, after this).
        const leaderWorldX = frame.leader.x * HOME_3D_WORLD_PER_PX - room.w * HOME_3D.cellWorld / 2;
        const leaderWorldZ = frame.leader.y * HOME_3D_WORLD_PER_PX - room.h * HOME_3D.cellWorld / 2;
        this.chatPoint.set(leaderWorldX, this.headLift(leaderWorldX, leaderWorldZ), leaderWorldZ).project(this.promptCamera);
        const headY = (1 - this.chatPoint.y) / 2 * canvas.clientHeight;
        this.leaderSpot = {
            worldX: leaderWorldX,
            worldZ: leaderWorldZ,
            head: { x: (this.chatPoint.x + 1) / 2 * canvas.clientWidth, y: headY },
            prompt: prompt?.text ?? null,
        };
        if (!prompt) {
            this.promptChip.set(null);
            return;
        }
        this.promptPoint.set(prompt.x * HOME_3D_WORLD_PER_PX - room.w * HOME_3D.cellWorld / 2,
            0, prompt.y * HOME_3D_WORLD_PER_PX - room.h * HOME_3D.cellWorld / 2).project(this.promptCamera);
        // CSS px inside the stage, including when an ancestor applies zoom.
        // Whole px: a camera easing to rest moves the point by fractions of
        // one for many frames, and each would be a change-detection pass.
        const chipX = Math.round((this.promptPoint.x + 1) / 2 * canvas.clientWidth);
        const chipY = Math.round(promptChipFootY((1 - this.promptPoint.y) / 2 * canvas.clientHeight, headY));
        const chip = this.promptChip();
        if (chip?.text === prompt.text && chip.x === chipX && chip.y === chipY) return;
        this.promptChip.set({ text: prompt.text, x: chipX, y: chipY });
    }

    private chipFont(): string {
        this.chipFontFamily ??= getComputedStyle(this.host.nativeElement).fontFamily || 'sans-serif';
        return this.chipFontFamily;
    }

    /**
     * How high over feet at world `x`, `z` a head is DRAWN (`HOME_3D.chatHeadWorld`
     * at the size the scene draws its actors, `Home3dScene.actorLift`): what a
     * chat line, a glyph and the walker's own label spot hang from.
     */
    private headLift(x: number, z: number): number {
        return this.scene?.actorLift(x, z, HOME_3D.chatHeadWorld) ?? HOME_3D.chatHeadWorld;
    }

    /**
     * Each chat line over its speaker's head — the walker for 'self', else
     * that ghost — through the prompt's camera. Whole px, and set only when
     * a line or a spot changes, as the prompt chip is.
     */
    private updateChatChips(frame: Home3dRoomFrame, room: { w: number; h: number }, canvas: HTMLCanvasElement): void {
        const chips: ChatChip[] = [];
        for (const line of frame.chat ?? []) {
            const body = line.speaker === 'self' ? frame.leader : frame.ghosts.find(ghost => ghost.id === line.speaker);
            if (!body) continue;
            const bodyX = body.x * HOME_3D_WORLD_PER_PX - room.w * HOME_3D.cellWorld / 2;
            const bodyZ = body.y * HOME_3D_WORLD_PER_PX - room.h * HOME_3D.cellWorld / 2;
            this.chatPoint.set(bodyX, this.headLift(bodyX, bodyZ), bodyZ).project(this.promptCamera);
            const known = this.chatChips().find(chip => chip.speaker === line.speaker && chip.text === line.text);
            chips.push({
                speaker: line.speaker,
                text: line.text,
                // The ink rule the 2D bubble keeps (`ink-bounds.ts`): emoji on
                // the capitals' middle. Measured once per line, not per frame.
                runs: known?.runs ?? emojiInkSegments(line.text, this.chipFont()),
                x: Math.round((this.chatPoint.x + 1) / 2 * canvas.clientWidth),
                y: Math.round((1 - this.chatPoint.y) / 2 * canvas.clientHeight),
            });
        }
        const now = this.chatChips();
        const same = now.length === chips.length && now.every((chip, i) =>
            chip.speaker === chips[i].speaker && chip.text === chips[i].text && chip.x === chips[i].x && chip.y === chips[i].y);
        if (!same) this.chatChips.set(chips);
    }

    /**
     * Each story glyph over its body's head, through the prompt's camera, as
     * a chat line is: whole px, and set only when one moves, comes or goes.
     */
    private updateEmoteChips(frame: Home3dRoomFrame, room: { w: number; h: number }, canvas: HTMLCanvasElement): void {
        const chips: EmoteChip[] = [];
        for (const emote of frame.emotes ?? []) {
            const emoteX = emote.x * HOME_3D_WORLD_PER_PX - room.w * HOME_3D.cellWorld / 2;
            const emoteZ = emote.y * HOME_3D_WORLD_PER_PX - room.h * HOME_3D.cellWorld / 2;
            this.chatPoint.set(emoteX, this.headLift(emoteX, emoteZ), emoteZ).project(this.promptCamera);
            chips.push({
                glyph: emote.glyph,
                color: emote.color,
                x: Math.round((this.chatPoint.x + 1) / 2 * canvas.clientWidth),
                y: Math.round((1 - this.chatPoint.y) / 2 * canvas.clientHeight),
            });
        }
        if (!sameEmoteChips(this.emoteChips(), chips)) this.emoteChips.set(chips);
    }

    /**
     * The name chip, over the top of the piece the cursor is on, where the
     * camera draws it this frame. Whole px, and set only when its words or
     * its spot change, as the prompt chip is.
     */
    private updateNameChip(): void {
        const named = this.namedPiece();
        const canvas = this.canvas().nativeElement;
        const at = named && this.scene ? this.scene.toCanvas(named.top, canvas.clientWidth, canvas.clientHeight) : null;
        if (!named || !at) {
            this.nameChip.set(null);
            return;
        }
        const lang = this.trans.getCurrentLang();
        const said = this.nameSaid;
        const text = said?.key === named.nameKey && said.lang === lang ? said.text : this.t(named.nameKey);
        this.nameSaid = { key: named.nameKey, lang, text };
        const x = Math.round(at.x);
        const y = Math.round(at.y);
        const chip = this.nameChip();
        if (chip?.text === text && chip.x === x && chip.y === y) return;
        this.nameChip.set({ text, x, y });
    }

    /**
     * The piece toolbar's anchor: its piece's box on screen, in CLIENT px
     * (the bar is drawn outside this view). A placed piece is measured as
     * it is drawn this frame (`Home3dScene.pieceScreenBox`: its model's own
     * vertices, so the bar stands on the model's real top, not its
     * picture's nominal height); the ghost, or a piece not drawn yet, by
     * its corners (`home3dScreenBox`). The service keeps it only when it
     * moves, so a still camera costs nothing.
     */
    private updateToolbarAnchor(): void {
        const corners = this.toolbarCorners();
        const subject = this.toolbarSubject();
        const scene = this.scene;
        const canvas = this.canvas().nativeElement;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const drawn = subject && scene ? scene.pieceScreenBox(subject, w, h) : null;
        const box = drawn ?? (corners && scene ? home3dScreenBox(corners, point => scene.toCanvas(point, w, h)) : null);
        if (!box) return this.toolbar.setAnchor(null);
        const rect = canvas.getBoundingClientRect();
        // Canvas px to client px: the surface's zoom is the rect over the layout box.
        this.toolbar.setAnchor(home3dClientBox(box, rect, w ? rect.width / w : 1));
    }

    /**
     * The slot sign's words, over its top where the camera draws it this
     * frame — in walk mode and on a lot the editor decorates. Whole px, and
     * set only when its words or its spot change, as the prompt chip is.
     */
    private updateSignChip(): void {
        const text = this.lotSignText();
        const top = text ? this.scene?.lotSignTop() ?? null : null;
        const canvas = this.canvas().nativeElement;
        const at = top && this.scene ? this.scene.toCanvas(top, canvas.clientWidth, canvas.clientHeight) : null;
        // Walking, the words show near the sign and fade with distance, as the
        // camp's do, and step aside while the prompt names the sign; the
        // editor, which is looking at the lot rather than walking it, keeps
        // them, and so does a walk before its first frame has a leader.
        const leader = this.walk() ? this.leaderSpot : null;
        const fade = !text || !top || !leader ? 1 : signAimed(leader.prompt, text) ? 0
            : signLabelFade(Math.hypot(top.x - leader.worldX, top.z - leader.worldZ) / HOME_3D.cellWorld);
        if (!text || !at || fade <= 0) {
            this.signChip.set(null);
            return;
        }
        const x = Math.round(at.x);
        const y = Math.round(leader ? labelFootY(at, leader.head, this.labelEmPx(canvas) * HOME_3D_WALK.labelLeaderClearanceEm) : at.y);
        const chip = this.signChip();
        if (chip?.text === text && chip.x === x && chip.y === y && chip.fade === fade) return;
        this.signChip.set({ text, x, y, fade });
    }

    /** One label em, CSS px (`documentLabelEmPx`), read again only when the canvas or the text size changes. */
    private labelEmPx(canvas: HTMLCanvasElement): number {
        const key = `${canvas.clientWidth}x${canvas.clientHeight}@${this.ui.scale()}`;
        if (this.labelEm?.key !== key) this.labelEm = { key, px: documentLabelEmPx(this.host.nativeElement.ownerDocument, this.ui.scale()) };
        return this.labelEm.px;
    }

    /** Is this surface the thing input is for (no prompt raised over it)? */
    private driving(): boolean {
        if (this.requiredArtPending || !this.scene?.isReady() || this.interrupted()) return false;
        return this.walk() ? !this.dialogs.hasOpenDialogs() : this.dialogs.drivesInput(this.host.nativeElement);
    }

    private canvasRect(): DOMRect | null {
        return this.scene ? this.canvas().nativeElement.getBoundingClientRect() : null;
    }

    /** The raycasts at a client point, for `home3dHover` / `home3dTap` to choose between. */
    private pickAt(clientX: number, clientY: number): Home3dPointerPick {
        return aim => {
            const rect = this.canvasRect();
            if (!rect || !this.scene) return null;
            if (aim === 'piece') return this.scene.pickPiece(rect, clientX, clientY);
            const cell = aim === 'free' ? this.scene.pickFree(rect, clientX, clientY) : this.scene.pick(rect, clientX, clientY);
            return cell ? { cell, instanceId: null } : null;
        };
    }

    /** A mouse or pen over the room (`home3dHover`): preview the piece in hand, or point at a piece. */
    private hover(clientX: number, clientY: number): void {
        if (this.walk() || !this.driving()) {
            this.pointedPiece.set(null);
            return;
        }
        home3dHover(this.editor, this.pickAt(clientX, clientY), id => this.pointedPiece.set(id));
    }

    /** A tap or a click on the room (`home3dTap`): place, or aim. */
    private tap(clientX: number, clientY: number): void {
        if (!this.walk() && this.driving()) home3dTap(this.editor, this.pickAt(clientX, clientY), this.crashReports.reportRejection('home-3d/place'));
    }

    /**
     * Walk mode's tap or click (owner 2026-11-21): what it landed on, to the
     * scene, which stands a sitter up or walks the leader there. The piece
     * drawn under it (`Home3dScene.pickPiece`, at its anchor cell) and the
     * floor point (`pick`'s `free` aim, room tiles), or null off the room.
     */
    private walkTap(clientX: number, clientY: number): void {
        if (!this.walk() || !this.driving()) return;
        const rect = this.canvasRect();
        const scene = this.scene;
        const hit = rect && scene ? scene.pickPiece(rect, clientX, clientY) : null;
        const point = rect && scene ? scene.pick(rect, clientX, clientY, 'free') : null;
        this.overlay.sceneTap(hit && point ? { cell: hit.cell, point, piece: hit.instanceId } : null);
    }

    /** Walk mode's held right button: the floor point under it (room tiles), which the scene turns the leader to face. */
    private walkFace(clientX: number, clientY: number): void {
        if (!this.walk() || !this.driving()) return;
        const rect = this.canvasRect();
        const point = rect && this.scene ? this.scene.pick(rect, clientX, clientY, 'free') : null;
        if (point) this.overlay.sceneFace(point);
    }

    /** A primary press (`home3dPress`): under Free placement it arms a drag of the piece in hand. */
    private press(clientX: number, clientY: number): boolean {
        return !this.walk() && this.driving() && home3dPress(this.editor, this.pickAt(clientX, clientY));
    }

    /** An armed press moving (`home3dDrag`): the piece follows the pointer. */
    private drag(clientX: number, clientY: number): void {
        if (!this.walk() && this.driving()) home3dDrag(this.editor, this.pickAt(clientX, clientY));
    }

    /** An armed press let go (`home3dDrop`): the piece goes down there. */
    private drop(clientX: number, clientY: number): void {
        if (!this.walk() && this.driving()) home3dDrop(this.editor, this.pickAt(clientX, clientY), this.crashReports.reportRejection('home-3d/place'));
    }

    /**
     * Frame the room in the area the docked palette leaves: the lens's
     * centre moves there (`Home3dScene.setFrameInset`) and the distance is
     * the one that holds the room at every pitch the mode can reach
     * (`home3dFrameDistance`) — the yard by the same rule as a room. The
     * editor fits the whole room; walk mode on a portrait screen fits its
     * depth and follows the leader along x. Where even the farthest zoom
     * cannot hold a room's width, the follow takes over there too.
     */
    private fit(canvas: HTMLCanvasElement): void {
        const rect = canvas.getBoundingClientRect();
        this.aspect = Math.max(rect.width / Math.max(rect.height, 1), HOME_3D_WALK.minAspect);
        const inset = this.frameInset(rect.width);
        this.frameAspect = Math.max(this.aspect * (1 - inset), HOME_3D_WALK.minAspect);
        const shell = this.shell();
        if (shell && rect.width > 0 && rect.height > 0) {
            const walk = this.walk();
            const room = this.room();
            // The yard's facade stands above its ground, so the fit holds it
            // too: a slot's view where walk mode fits the whole width (a
            // portrait phone follows along x instead). The editor draws no
            // yard here (doc 77 A5: it is the camp view's).
            const fitsYard = !!room && isOutdoorRoom(room) && walk && rect.width >= rect.height;
            const yard = fitsYard ? this.yardArt(room).shell : null;
            this.camera.fitTo(yard ? home3dYardDistance(shell, yard, this.frameAspect) : home3dFrameDistance(shell, {
                pitches: [HOME_3D_STAGE.pitch],
                aspect: this.frameAspect,
                fitWidth: !walk || rect.width >= rect.height,
            }));
        }
        this.scene?.setFrameInset(inset);
        const dpr = window.devicePixelRatio || 1;
        this.scene?.resize(Math.round(rect.width * dpr), Math.round(rect.height * dpr), dpr);
    }

    /**
     * The share of the canvas's width, on the right, that the docked
     * palette covers — the overlay's `--home3d-dock-inset`, as the
     * `.frame-area` probe measures it. Zero without one (walk mode), and
     * zero when what it leaves is under `HOME_3D.minFrameShare`.
     */
    private frameInset(canvasWidth: number): number {
        if (canvasWidth <= 0) return 0;
        const free = Math.min(1, Math.max(0, this.frameArea().nativeElement.getBoundingClientRect().width / canvasWidth));
        return free < HOME_3D.minFrameShare ? 0 : 1 - free;
    }

    private describe(room: RoomLayout | undefined): string {
        if (!room) return this.t('story.home.view3d.no-room');
        const lot = this.lot();
        const sign = this.lotSignText();
        if (lot && sign) {
            // A slot's view: its sign's words, then what stands on it. The
            // show home is named by the road sign's own line about it.
            const said = this.t('story.home.view3d.lot-description', {
                slot: lot.slot + 1, w: room.w, h: room.h, sign, pieces: this.pieceList(room),
            });
            return lot.sold ? said : `${said} ${this.t('story.home.plots.sign.show-home')}`;
        }
        const residents = room.id === this.residentsRoomId ? this.residents.map(resident => resident.species) : [];
        const list = (items: string[]) => (items.length ? items.join(', ') : this.t('story.home.view3d.none'));
        return this.t('story.home.view3d.description', {
            room: this.t(`story.home.room.${room.id}`),
            w: room.w,
            h: room.h,
            pieces: this.pieceList(room),
            residents: list(residents),
        });
    }

    /** The room's pieces by name, a repeated one counted once (`home3dPieceList`, the camp editor's too). */
    private pieceList(room: RoomLayout): string {
        return home3dPieceList(room, (key, params) => this.t(key, params));
    }

    /**
     * The first frame worth showing (`FullViewHost.whenDrawn`): the room's
     * pictures and models in, or their time up, and then one more frame
     * drawn with them. Walk mode's door cover waits for it, and so does a
     * Decorate swap's held picture (`View3dHandoverService`) for either
     * surface: walk mode's host, or the docked editor's.
     */
    private async reportFirstFrame(mounted: Home3dScene): Promise<void> {
        const host = { reportDrawn: () => (this.walk() ? this.walkHost : this.overlay).reportDrawn() };
        const ready = mounted.whenSettled(HOME_3D_WALK.firstFrameSettleMs);
        await reportNextFrame(host, ready, mounted, () => !this.destroyed && this.scene === mounted, HOME_3D_WALK.firstFrameSettleMs);
    }

    /**
     * `__pmdTestApi.home3d`, where the test API is on: its whole body is the
     * probe's chunk (`installRoomProbe` in `home-3d-probe.ts`, a dynamic
     * import no player fetches), so it costs the room's chunk nothing
     * (`home-3d-chunk.spec.ts`; moved 2026-11-25 to pay for the pieces'
     * contact shadows, #4819). It appears once that chunk lands; the
     * returned call takes it down, or stops it going up.
     */
    private installProbe(): () => void {
        if (!(window as unknown as { __pmdTestApi?: unknown }).__pmdTestApi) return () => undefined;
        let uninstall: (() => void) | null = null;
        let gone = false;
        void import('./home-3d-probe').then(
            chunk => {
                // Its members, private here, are read there by name (`RoomProbeView`).
                if (!gone) uninstall = chunk.installRoomProbe(this as unknown as Parameters<typeof chunk.installRoomProbe>[0]);
            },
            () => undefined,
        );
        return () => {
            gone = true;
            uninstall?.();
        };
    }
}

/** Fit a yard's actual vertical facade as well as its ground: walk mode's
 * friend-plot slot view (its show home). The outdoor room shell has no back
 * wall, so fitting it alone omits the house roof. Use the renderer's native
 * coordinates and the camera's one angle (yaw 0, `pitch`), without changing
 * the house size, pivot or materials. (The editor's yard was fitted this way
 * too until doc 77 A5 moved it onto the 3D camp.) */
export function home3dYardDistance(
    shell: Home3dShell,
    yard: Home3dYardShell,
    aspect: number,
    pitch: number = HOME_3D_STAGE.pitch,
): number {
    const points: THREE.Vector3[] = [];
    const addGround = (rect: Home3dYardShell['pane']) => {
        for (const x of [rect.x - rect.w / 2, rect.x + rect.w / 2])
            for (const z of [rect.z - rect.d / 2, rect.z + rect.d / 2]) points.push(new THREE.Vector3(x, 0, z));
    };
    addGround(shell.floor);
    addGround(yard.pane);
    const house = yard.house;
    if (house) for (const x of [house.x - house.w / 2, house.x + house.w / 2])
        for (const y of [0, house.h]) points.push(new THREE.Vector3(x, y, house.z));
    const camera = new THREE.PerspectiveCamera(HOME_3D.cameraFovDeg, Math.max(aspect, HOME_3D_WALK.minAspect), HOME_3D.cameraNear, HOME_3D.cameraFar);
    const pivot = new THREE.Vector3(shell.centre.x, shell.centre.y, shell.centre.z);
    const limit = 1 - HOME_3D.frameMargin;
    const holds = (distance: number) => {
        placeOrbitCamera(camera, pivot, { dist: distance, polar: pitch, az: 0 });
        return points.every(point => {
            const at = point.clone().project(camera);
            return at.z > -1 && at.z < 1 && Math.abs(at.x) <= limit && Math.abs(at.y) <= limit;
        });
    };
    let near = HOME_3D_STAGE.minDistance, far = HOME_3D_STAGE.maxDistance;
    for (let step = 0; step < 40; step++) {
        const mid = (near + far) / 2;
        if (holds(mid)) far = mid; else near = mid;
    }
    return far;
}
