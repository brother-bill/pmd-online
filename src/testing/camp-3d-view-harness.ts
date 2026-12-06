import { computed, signal, type ComponentRef, type Signal, type WritableSignal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { vi, type Mock } from 'vitest';

import { AssetService } from '../app/core/services/asset.service';
import { CrashReportService } from '../app/core/services/crash-report/crash-report.service';
import { GraphicsSettingsService } from '../app/core/services/graphics/graphics-settings.service';
import { DialogService } from '../app/core/services/dialog/dialog.service';
import { Camp3dWalkService, type PlotFacts, type PlotFrame, type PlotSceneSource } from '../app/features/home/services/camp-3d-walk.service';
import type { WalkShadeFrame } from '../app/features/home/services/walk-frame';
import { GardenService } from '../app/features/home/services/garden.service';
import { Home3dOverlayService } from '../app/features/home/services/home-3d-overlay.service';
import { HomeEditorStore } from '../app/features/home/services/home-editor.store';
import type { DecorateEntry } from '../app/features/home/lib/decorate-entry';
import { HomePieceToolbarService, type PieceToolbarAnchor } from '../app/features/home/services/home-piece-toolbar.service';
import type { PieceToolbarMode } from '../app/features/home/config/piece-toolbar.config';
import type { FurnitureDef } from '../app/shared/config/furniture-registry';
import type { Cell, PlacedItem, RoomLayout } from '../app/shared/lib/home-layout/placement';
import type { Camp3dEditorDrawn } from '../app/features/home/view-3d/camp/camp-3d-editor';
import { InputBindingsService } from '../app/core/services/input/input-bindings.service';
import { SceneService } from '../app/core/services/scene/scene.service';
import { TownLightingService } from '../app/core/services/scene-lighting/town-lighting.service';
import { UiSettingsService } from '../app/core/services/ui-settings/ui-settings.service';
import { TouchDeviceService } from '../app/core/services/touch-device/touch-device.service';
import type { Camp3dBench, Camp3dScene, Camp3dSceneOptions } from '../app/features/home/view-3d/camp/camp-3d-scene';
import { CAMP_3D_CROWNS, CAMP_3D_HEIGHTFIELD, CAMP_3D_SCENE_FACTORY, Camp3dViewComponent } from '../app/features/home/view-3d/camp/camp-3d-view.component';
import { CAMP_CROWNS } from '../app/features/home/view-3d/camp/camp-3d-crowns';
import type { CampHeightfield } from '../app/features/home/view-3d/camp/camp-heightfield';
import type { CampTimeBlend, CampTimeOfDay } from '../app/features/home/view-3d/camp/camp-time-of-day';
import { SheetLoaderService } from '../app/core/services/sheet-loader/sheet-loader.service';
import { StageSetCamera } from '../app/shared/lib/three/stage-set-camera';
import {
    DEFAULT_GRAPHICS_LIMITS,
    graphicsPreset,
    type GraphicsChoicePreset,
    type GraphicsLimits,
    type GraphicsSettings,
} from '../app/shared/lib/graphics/graphics-settings';
import type { PmdModelLibraryStats } from '../app/shared/lib/three/pmd-model-library';
import { campTestField } from './camp-3d-field';
import { fakeDialogService } from './fakes/dialog';
import type { FakeTranslation } from './fakes/translation';

/**
 * The camp's 3D view for a spec (`camp-3d-view.component.spec.ts`,
 * `camp-3d-a11y.spec.ts`): Angular, the view, its input and its chips are
 * real; the scene is a fake at the GPU boundary (`CAMP_3D_SCENE_FACTORY`)
 * with a real `StageSetCamera`, and the heightmap is the test field.
 */
export class FakeCamp3dScene {
    readonly stageCamera = new StageSetCamera({ reducedMotion: true });
    readonly start: Mock<() => void> = vi.fn();
    readonly propsSettled: Mock<() => Promise<void>> = vi.fn(() => Promise.resolve());
    readonly houseSettled: Mock<() => Promise<void>> = vi.fn(() => Promise.resolve());
    /** The reveal's required set (`Camp3dScene.revealReady`): in at once unless a spec holds it. */
    readonly revealReady: Mock<(limitMs: number) => Promise<void>> = vi.fn(() => Promise.resolve());
    /** The host's word that the reveal is on screen (`Camp3dScene.revealShown`). */
    readonly revealShown: Mock<() => void> = vi.fn();
    readonly resize: Mock<(width: number, height: number, dpr: number) => void> = vi.fn();
    readonly setGraphics: Mock<(settings: GraphicsSettings) => void> = vi.fn();
    readonly setLimits: Mock<(limits: GraphicsLimits) => void> = vi.fn();
    /** A probe's draw-rate ceiling, as the real scene keeps it (`Camp3dScene.pace`). */
    readonly pace: Mock<(fps: number) => void> = vi.fn((fps: number) => { this.paceFps = fps > 0 ? fps : 0; });
    private paceFps = 0;
    /** The GPU string the context tells: Auto's first input. A hardware GPU unless a spec says otherwise, so Auto benches as it does on a player's device. */
    readonly gpuRenderer: Mock<() => string> = vi.fn(() => this.gpu);
    readonly setReducedMotion: Mock<(on: boolean) => void> = vi.fn();
    readonly setTimeOfDay: Mock<(time: CampTimeOfDay | CampTimeBlend) => void> = vi.fn();
    readonly dispose: Mock<() => void> = vi.fn();
    readonly bench = vi.fn(async (ms: number): Promise<Camp3dBench> => ({
        frames: Math.round(ms / 50), fps: 20, bufferPx: { width: 640, height: 360 }, drawCalls: 41,
        textures: 9, geometries: 60, peakHeapBytes: null,
    }));
    /** Where a plot px lands on the canvas: x as is, y lifted by 100 px a world unit. */
    readonly plotToCanvas = vi.fn((px: number, py: number, lift: number) => ({ x: px + 0.4, y: py - lift * 100 }));
    /** A head's height as the scene draws its actors (`Camp3dScene.actorLift`): this fake draws them true to size. */
    readonly actorLift = vi.fn((_px: number, _py: number, lift: number) => lift);
    /** The walk's click (`Camp3dScene.walkPick`): the client point itself as plot px, nothing hit. */
    readonly walkPick = vi.fn((_rect: Home3dViewRect, x: number, y: number): { point: { x: number; y: number }; piece: string | null } | null => ({ point: { x, y }, piece: null }));
    /** The held right button's ground (`Camp3dScene.groundAt`): the client point itself as plot px. */
    readonly groundAt = vi.fn((_rect: Home3dViewRect, x: number, y: number): { x: number; y: number } | null => ({ x, y }));
    timeOfDay = 'golden';
    timeBlend: CampTimeBlend = { day: 0, golden: 1, night: 0 };
    currentGraphics: GraphicsSettings = graphicsPreset('high');
    currentLimits: GraphicsLimits = DEFAULT_GRAPHICS_LIMITS;
    modelStats = (): PmdModelLibraryStats => ({ tier: this.currentGraphics.modelTier, files: [] });
    frameCount = () => 7;
    get paced(): boolean {
        return this.paceFps > 0;
    }
    cameraState = () => ({ x: 0, y: 4, z: 6 });
    counts = () => ({ actors: 1, actorsShown: 1 });

    // ─── the editor layer (doc 77 §2.2), as `Camp3dScene` exposes it ───
    readonly setCursor: Mock<(state: Home3dCursorState | null, holdFollow?: boolean) => void> = vi.fn();
    readonly setHighlight: Mock<(instanceId: string | null) => void> = vi.fn();
    readonly setFrameInset: Mock<(fraction: number) => void> = vi.fn();
    /** The yard cell under a client point: one cell per 10 client px from the canvas's corner. */
    readonly pick: Mock<(rect: Home3dViewRect, x: number, y: number) => Cell | null> = vi.fn((rect: Home3dViewRect, x: number, y: number) =>
        ({ x: Math.floor((x - rect.left) / 10), y: Math.floor((y - rect.top) / 10) }));
    readonly pickFree: Mock<(rect: Home3dViewRect, x: number, y: number) => Cell | null> = vi.fn((rect: Home3dViewRect, x: number, y: number) =>
        ({ x: (x - rect.left) / 10, y: (y - rect.top) / 10 }));
    /** The standing piece under a point: `pieceAt`'s answer, else `pick`'s cell. */
    pieceAt: Home3dPick | null = null;
    readonly pickPiece: Mock<(rect: Home3dViewRect, x: number, y: number) => Home3dPick | null> = vi.fn((rect: Home3dViewRect, x: number, y: number) =>
        this.pieceAt ?? { cell: this.pick(rect, x, y)!, instanceId: null });
    readonly cellToClient: Mock<(rect: Home3dViewRect, cell: Cell) => { x: number; y: number } | null> = vi.fn((rect: Home3dViewRect, cell: Cell) =>
        ({ x: rect.left + cell.x * 10 + 5, y: rect.top + cell.y * 10 + 5 }));
    /** A yard point on the canvas: x and z by 10 px a unit, y lifted by 10 px a unit. */
    readonly yardToCanvas: Mock<(point: { x: number; y: number; z: number }) => { x: number; y: number } | null> = vi.fn((point: { x: number; y: number; z: number }) =>
        ({ x: point.x * 10 + 100.4, y: point.z * 10 - point.y * 10 + 100 }));
    /** A yard piece's box as drawn (`Camp3dScene.pieceScreenBox`): null (nothing drawn here) unless a spec stands one. */
    readonly pieceScreenBox: Mock<(instanceId: string, width: number, height: number) => { left: number; top: number; right: number; bottom: number } | null> =
        vi.fn(() => null);
    readonly editorDrawn: Mock<() => Camp3dEditorDrawn | null> = vi.fn(() => ({
        cursor: true, cursorCrossed: false, ghost: false, ghostKind: null, highlighted: null, seeThrough: [], scenerySeeThrough: [], houseSeeThrough: false,
    }));

    constructor(readonly canvas: HTMLCanvasElement, readonly options: Camp3dSceneOptions, private readonly gpu = 'ANGLE (Test GPU)') {
        // The real scene's order: the settings are resolved once, from the
        // new context's GPU string, before anything is built.
        const graphics = options.graphics;
        if (typeof graphics === 'function') this.currentGraphics = graphics(this.gpuRenderer());
        else if (graphics) this.currentGraphics = graphics;
    }

    /** One drawn frame: what the scene's RAF loop does after it renders. */
    frame(): void {
        this.options.framed?.();
    }
}

/*
 * The room's cursor and pick types, as the camp scene takes them: read off
 * `Camp3dScene`, so this file never imports `view-3d/home` (whose importers
 * `home-3d-chunk.spec.ts` counts).
 */
type Home3dCursorState = Parameters<Camp3dScene['setCursor']>[0];
type Home3dViewRect = Parameters<Camp3dScene['pick']>[0];
type Home3dPick = NonNullable<ReturnType<Camp3dScene['pickPiece']>>;

export const CAMP_FACTS: PlotFacts = {
    terrainId: 'forest',
    painting: { key: 'forest-below', image: 'feature/district/forest.png', w: 320, h: 320 },
    yardOrigin: { x: 96, y: 96 },
    yard: null,
    house: null,
    sign: { x: 260, y: 150 },
};

export function campFrame(overrides: Partial<PlotFrame> = {}): PlotFrame {
    return {
        terrainId: 'forest',
        leader: { species: 'Pikachu', variant: {}, x: 120, y: 136, dir: 'down', moving: false, running: false, sitting: false },
        ghosts: [{ id: 'friend', species: 'Eevee', variant: {}, x: 200, y: 140, dir: 'left', moving: false }],
        residents: [],
        prompt: null,
        chat: [],
        pickups: [],
        stageActors: [],
        camera: { x: 120, y: 136, following: true },
        ...overrides,
    };
}

/** The yard the editor rigs open on: 6 x 5, a crate at (1, 1). */
export const EDITOR_YARD: RoomLayout = {
    id: 'yard',
    w: 6,
    h: 5,
    placed: [{ instanceId: 'crate-1', furnitureId: 'crate', x: 1, y: 1, rot: 0, layer: 'floor' } as PlacedItem],
} as RoomLayout;

/** `HomeEditorStore`, as far as the camp's editor mode reads and calls it. */
export interface FakeHomeEditor {
    readonly room: WritableSignal<RoomLayout | undefined>;
    readonly cursor: WritableSignal<Cell>;
    readonly heldDef: WritableSignal<FurnitureDef | undefined>;
    readonly fineSteps: WritableSignal<boolean>;
    readonly plotMode: WritableSignal<boolean>;
    readonly rot: WritableSignal<number>;
    readonly validity: WritableSignal<{ ok: boolean } | null>;
    readonly itemUnderCursor: () => PlacedItem | undefined;
    readonly heldFurnitureId: () => string | null;
    readonly cursorByPointer: () => boolean;
    readonly previewAt: Mock<(cell: Cell) => void>;
    readonly placeAt: Mock<(cell: Cell) => Promise<boolean>>;
    readonly setCursor: Mock<(cell: Cell) => void>;
    /** The Decorate entry (`HomeEditorStore.entry`): in the yard, the press walks in; a spec sets another. */
    readonly entry: WritableSignal<DecorateEntry>;
    readonly pressDecorate: Mock<() => boolean>;
    readonly plotTarget: WritableSignal<{ hostName: string } | null>;
}

function fakeHomeEditor(): FakeHomeEditor {
    const room = signal<RoomLayout | undefined>(EDITOR_YARD);
    const cursor = signal<Cell>({ x: 1, y: 1 });
    const heldDef = signal<FurnitureDef | undefined>(undefined);
    // As the store: a pointer's moves are the pointer's until anything else moves the cursor (`HomeEditorStore.cursorByPointer`).
    const pointed = signal<Cell | null>(null);
    const pointTo = (cell: Cell): void => {
        cursor.set(cell);
        pointed.set(cell);
    };
    const cursorByPointer = computed(() => pointed() !== null && pointed() === cursor());
    const itemUnderCursor = computed(() => {
        const c = cursor();
        return room()?.placed.find(item => item.x === Math.floor(c.x) && item.y === Math.floor(c.y));
    });
    return {
        room,
        cursor,
        heldDef,
        fineSteps: signal(false),
        plotMode: signal(false),
        rot: signal(0),
        validity: signal(null),
        itemUnderCursor,
        heldFurnitureId: computed(() => heldDef()?.id ?? null),
        cursorByPointer,
        previewAt: vi.fn((cell: Cell) => {
            const now = cursor();
            if (!cursorByPointer() || now.x !== cell.x || now.y !== cell.y) pointTo(cell);
        }),
        placeAt: vi.fn((cell: Cell) => {
            pointTo(cell);
            return Promise.resolve(true);
        }),
        setCursor: vi.fn(pointTo),
        entry: signal<DecorateEntry>({ kind: 'walk-in' }),
        pressDecorate: vi.fn(() => true),
        plotTarget: signal<{ hostName: string } | null>(null),
    };
}

/** The docked editor's yard camp (`Home3dOverlayService.attachYardCamp`'s shape): its facts, no walker, the editor's yard as its garden. */
export function editorYardSource(facts: PlotFacts = { ...CAMP_FACTS, yard: EDITOR_YARD }): PlotSceneSource & {
    readonly facts: Mock<() => PlotFacts>;
    readonly frame: Mock<() => PlotFrame | null>;
    readonly garden: Mock<() => { yard: RoomLayout | null; day: string | null }>;
} {
    return {
        facts: vi.fn(() => facts),
        frame: vi.fn(() => null),
        garden: vi.fn(() => ({ yard: facts.yard, day: null })),
    };
}

export interface Camp3dViewRig {
    readonly fixture: ComponentFixture<Camp3dViewComponent>;
    readonly el: HTMLElement;
    readonly scene: () => FakeCamp3dScene;
    readonly createScene: ReturnType<typeof vi.fn>;
    readonly loadField: ReturnType<typeof vi.fn>;
    readonly frame: ReturnType<typeof signal<PlotFrame | null>>;
    /** `Camp3dWalkService.partingFrame`: the camera's cover as the plot was left; null unless a spec sets it. */
    readonly parting: WritableSignal<{ readonly shade: WalkShadeFrame } | null>;
    readonly lost: ReturnType<typeof vi.fn>;
    readonly detach: ReturnType<typeof vi.fn>;
    readonly attach: ReturnType<typeof vi.fn>;
    readonly reported: ReturnType<typeof vi.fn>;
    /** `Camp3dWalkService.holdFirstFrame`: what the view's first frame was held on. */
    readonly holdFirstFrame: ReturnType<typeof vi.fn>;
    /** `Camp3dWalkService.reportCamera`: the camera the view hands the walker after each frame, null on its way out. */
    readonly reportCamera: ReturnType<typeof vi.fn>;
    /** `Camp3dWalkService.tap`: a tap or click on the canvas, handed to the plot (doc 77 §6, W2). */
    readonly tap: ReturnType<typeof vi.fn>;
    /** `Camp3dWalkService.face`: the held right button's ground point, handed to the plot. */
    readonly face: ReturnType<typeof vi.fn>;
    /** `Camp3dWalkService.pointsAt`: the plot's answer for the pointing hand (owner report 2026-12-06); false unless a spec says. */
    readonly pointsAt: Mock<(at: { point: { x: number; y: number }; piece: string | null } | null) => boolean>;
    /** `Camp3dWalkService.to2d`: the touch panel's "2D view". */
    readonly to2d: ReturnType<typeof vi.fn>;
    readonly game: {
        canvas: HTMLCanvasElement;
        loop: { callback: (time: number, delta: number) => void; sleep: ReturnType<typeof vi.fn>; wake: ReturnType<typeof vi.fn> };
        headlessStep: ReturnType<typeof vi.fn>;
    };
    readonly ownStep: ReturnType<typeof vi.fn>;
    /** Settings → Video's store, the real one (localStorage is reset per test). */
    readonly graphics: GraphicsSettingsService;
    readonly dialogsOpen: ReturnType<typeof signal<boolean>>;
    /** Editing, whether the docked editor's surface drives input (`DialogService.drivesInput`); true unless a spec says not. */
    readonly drivesInput: ReturnType<typeof signal<boolean>>;
    readonly bindings: InputBindingsService;
    /** The editor store's stand-in (editor mode reads it; walking, nothing does). */
    readonly editor: FakeHomeEditor;
    /**
     * `HomePieceToolbarService`, as far as the view reads and calls it: which
     * bar is up (a spec sets it), the anchor the view publishes, and the call.
     */
    readonly toolbar: {
        readonly mode: WritableSignal<PieceToolbarMode | null>;
        readonly anchor: Signal<PieceToolbarAnchor | null>;
        readonly setAnchor: Mock<(anchor: PieceToolbarAnchor | null) => void>;
    };
    /** The deed's lot the scene names (`Home3dOverlayService.sceneLot`), for a lot's description. */
    readonly sceneLot: WritableSignal<{ slot: number; sold: boolean; holder: string | null } | null>;
    /** Let the mount's awaits land, then render. */
    settle(): Promise<void>;
    /** One frame drawn, then render. */
    draw(): void;
}

export interface Camp3dViewOptions {
    readonly translation: FakeTranslation;
    readonly facts?: PlotFacts | null;
    readonly field?: () => Promise<CampHeightfield>;
    readonly phaseHour?: number;
    /** Settings → Video's choice as the view opens; absent, High, so Auto measures nothing unless a spec asks. */
    readonly graphicsMode?: GraphicsChoicePreset | 'auto';
    /** The GPU string the fake context tells; absent, a hardware GPU. */
    readonly gpu?: string;
    /** A phone or tablet (`TouchDeviceService`); absent, a desktop. */
    readonly touch?: boolean;
    /** Editor mode's source (doc 77 §2.2); absent, the walk. */
    readonly editorSource?: PlotSceneSource;
}

/** Configure TestBed and create the view (not yet rendered: call `settle`). */
export async function renderCamp3dView(options: Camp3dViewOptions): Promise<Camp3dViewRig> {
    const frame = signal<PlotFrame | null>(campFrame());
    const parting = signal<{ readonly shade: WalkShadeFrame } | null>(null);
    const detach = vi.fn();
    const attach = vi.fn(() => detach);
    const reported = vi.fn();
    const holdFirstFrame = vi.fn();
    // The service echoes the last reported camera's azimuth as its `inputYaw` while the view is open.
    let cameraYaw = 0;
    const reportCamera = vi.fn((camera: { azimuth: number } | null) => { cameraYaw = camera?.azimuth ?? 0; });
    const inputYaw = () => cameraYaw;
    const tap = vi.fn();
    const face = vi.fn();
    const pointsAt = vi.fn((_at: { point: { x: number; y: number }; piece: string | null } | null) => false);
    const to2d = vi.fn();
    const ownStep = vi.fn();
    const game = {
        canvas: document.createElement('canvas'),
        loop: { callback: ownStep as (time: number, delta: number) => void, sleep: vi.fn(), wake: vi.fn() },
        headlessStep: vi.fn(),
    };
    game.canvas.style.visibility = 'visible';
    let made: FakeCamp3dScene | null = null;
    const createScene = vi.fn((canvas: HTMLCanvasElement, sceneOptions: Camp3dSceneOptions) => {
        made = new FakeCamp3dScene(canvas, sceneOptions, options.gpu);
        return made as unknown as Camp3dScene;
    });
    const loadField = vi.fn(options.field ?? (() => Promise.resolve(campTestField())));
    const dialogsOpen = signal(false);
    const drivesInput = signal(true);
    const editor = fakeHomeEditor();
    const toolbarMode = signal<PieceToolbarMode | null>(null);
    const toolbarAt = signal<PieceToolbarAnchor | null>(null);
    const toolbar = {
        mode: toolbarMode,
        // The service's own rule: the published point, while there is a bar.
        anchor: computed(() => (toolbarMode() ? toolbarAt() : null)),
        setAnchor: vi.fn((anchor: PieceToolbarAnchor | null) => toolbarAt.set(anchor ? { ...anchor } : null)),
    };
    const sceneLot = signal<{ slot: number; sold: boolean; holder: string | null } | null>(null);
    const facts = options.facts === undefined ? CAMP_FACTS : options.facts;
    // Noon by default: the town's `day` keyframe.
    const at = new Date(Date.UTC(2026, 10, 2, 17 + ((options.phaseHour ?? 12) - 12), 0));
    await TestBed.configureTestingModule({
        imports: [Camp3dViewComponent],
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: CrashReportService, useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) } },
            {
                provide: DialogService,
                useValue: fakeDialogService({ hasOpenDialogs: vi.fn(() => dialogsOpen()), drivesInput: vi.fn(() => drivesInput()) }),
            },
            { provide: HomeEditorStore, useValue: editor },
            { provide: HomePieceToolbarService, useValue: toolbar },
            { provide: Home3dOverlayService, useValue: { sceneLot } },
            { provide: Camp3dWalkService, useValue: { plotFacts: () => facts, plotFrame: () => frame(), partingFrame: () => parting(), attach, holdFirstFrame, whenDrawn: () => Promise.resolve(), reportCamera, inputYaw, tap, face, pointsAt, to2d } },
            { provide: GardenService, useValue: { today: () => Promise.resolve('2026-11-02') } },
            InputBindingsService,
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: TranslationService, useValue: options.translation },
            { provide: UiSettingsService, useValue: { reduceMotion: signal(false), scale: signal(1) } },
            { provide: TouchDeviceService, useValue: { isTouchDevice: signal(options.touch ?? false) } },
            { provide: TownLightingService, useValue: { now: () => at, profile: () => ({}) } },
            { provide: CAMP_3D_SCENE_FACTORY, useValue: createScene },
            { provide: CAMP_3D_HEIGHTFIELD, useValue: loadField },
            // The crowns' chunk, as a module already in hand: no lazy load left in flight past a test.
            { provide: CAMP_3D_CROWNS, useValue: () => Promise.resolve(CAMP_CROWNS) },
        ],
    }).compileComponents();
    const graphics = TestBed.inject(GraphicsSettingsService);
    graphics.setMode(options.graphicsMode ?? 'high');
    const fixture = TestBed.createComponent(Camp3dViewComponent);
    if (options.editorSource) fixture.componentRef.setInput('editorSource', options.editorSource);
    const lost = vi.fn();
    fixture.componentInstance.lostContext.subscribe(lost);
    const el: HTMLElement = fixture.nativeElement;
    document.body.append(el);
    return {
        fixture,
        el,
        scene: () => {
            if (!made) throw new Error('no scene was built');
            return made;
        },
        createScene,
        loadField,
        frame,
        parting,
        lost,
        detach,
        holdFirstFrame,
        reportCamera,
        tap,
        face,
        pointsAt,
        to2d,
        attach,
        reported,
        game,
        ownStep,
        graphics,
        dialogsOpen,
        drivesInput,
        bindings: TestBed.inject(InputBindingsService),
        editor,
        toolbar,
        sceneLot,
        settle: async () => {
            fixture.detectChanges();
            await fixture.whenStable();
            for (let i = 0; i < 10; i++) await Promise.resolve();
            fixture.detectChanges();
        },
        draw: () => {
            made?.frame();
            fixture.detectChanges();
        },
    };
}

/** Destroy the view and take its element out of the document. */
export function destroyCamp3dView(rig: Camp3dViewRig | undefined): void {
    if (!rig) return;
    (rig.fixture.componentRef as ComponentRef<unknown>).destroy();
    rig.el.remove();
}
