import { signal, type ComponentRef } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { vi, type Mock } from 'vitest';

import { AssetService } from '../app/core/services/asset.service';
import { CrashReportService } from '../app/core/services/crash-report/crash-report.service';
import { DialogService } from '../app/core/services/dialog/dialog.service';
import { Camp3dWalkService, type PlotFacts, type PlotFrame } from '../app/core/services/home/camp-3d-walk.service';
import { GardenService } from '../app/core/services/home/garden.service';
import { InputBindingsService } from '../app/core/services/input/input-bindings.service';
import { SceneService } from '../app/core/services/scene/scene.service';
import { TownLightingService } from '../app/core/services/town-lighting/town-lighting.service';
import { UiSettingsService } from '../app/core/services/ui-settings/ui-settings.service';
import type { Camp3dBench, Camp3dScene, Camp3dSceneOptions } from '../app/features/camp-3d/camp-3d-scene';
import { CAMP_3D_HEIGHTFIELD, CAMP_3D_SCENE_FACTORY, Camp3dViewComponent } from '../app/features/camp-3d/camp-3d-view.component';
import type { CampHeightfield } from '../app/features/camp-3d/camp-heightfield';
import { SheetLoaderService } from '../app/shared/lib/dungeon/sheets/sheet-loader.service';
import { StageSetCamera } from '../app/shared/lib/three/stage-set-camera';
import { ThreeQualitySettingService, type ThreeQuality } from '../app/shared/lib/three/three-quality.service';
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
    readonly resize: Mock<(width: number, height: number, dpr: number) => void> = vi.fn();
    readonly setQuality: Mock<(quality: ThreeQuality) => void> = vi.fn();
    readonly setReducedMotion: Mock<(on: boolean) => void> = vi.fn();
    readonly setTimeOfDay: Mock<(time: string) => void> = vi.fn();
    readonly dispose: Mock<() => void> = vi.fn();
    readonly bench = vi.fn(async (ms: number): Promise<Camp3dBench> => ({
        frames: Math.round(ms / 50), fps: 20, bufferPx: { width: 640, height: 360 }, drawCalls: 41,
        textures: 9, geometries: 60, peakHeapBytes: null,
    }));
    /** Where a plot px lands on the canvas: x as is, y lifted by 100 px a world unit. */
    readonly plotToCanvas = vi.fn((px: number, py: number, lift: number) => ({ x: px + 0.4, y: py - lift * 100 }));
    timeOfDay = 'golden';
    currentQuality: ThreeQuality = 'full';
    frameCount = () => 7;
    /** A hardware GPU, so Auto benches as it does on a player's device. */
    gpuRenderer = () => 'ANGLE (Test GPU)';
    cameraState = () => ({ x: 0, y: 4, z: 6 });
    counts = () => ({ actors: 1, actorsShown: 1 });

    constructor(readonly canvas: HTMLCanvasElement, readonly options: Camp3dSceneOptions) {}

    /** One drawn frame: what the scene's RAF loop does after it renders. */
    frame(): void {
        this.options.framed?.();
    }
}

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

export interface Camp3dViewRig {
    readonly fixture: ComponentFixture<Camp3dViewComponent>;
    readonly el: HTMLElement;
    readonly scene: () => FakeCamp3dScene;
    readonly createScene: ReturnType<typeof vi.fn>;
    readonly loadField: ReturnType<typeof vi.fn>;
    readonly frame: ReturnType<typeof signal<PlotFrame | null>>;
    readonly lost: ReturnType<typeof vi.fn>;
    readonly detach: ReturnType<typeof vi.fn>;
    readonly attach: ReturnType<typeof vi.fn>;
    readonly reported: ReturnType<typeof vi.fn>;
    readonly game: {
        canvas: HTMLCanvasElement;
        loop: { callback: (time: number, delta: number) => void; sleep: ReturnType<typeof vi.fn>; wake: ReturnType<typeof vi.fn> };
        headlessStep: ReturnType<typeof vi.fn>;
    };
    readonly ownStep: ReturnType<typeof vi.fn>;
    readonly quality: {
        mode: ReturnType<typeof signal<'auto' | ThreeQuality>>;
        autoPicked: ReturnType<typeof signal<ThreeQuality | null>>;
        recordAuto: ReturnType<typeof vi.fn>;
        setMode: ReturnType<typeof vi.fn>;
    };
    readonly dialogsOpen: ReturnType<typeof signal<boolean>>;
    readonly bindings: InputBindingsService;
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
}

/** Configure TestBed and create the view (not yet rendered: call `settle`). */
export async function renderCamp3dView(options: Camp3dViewOptions): Promise<Camp3dViewRig> {
    const frame = signal<PlotFrame | null>(campFrame());
    const detach = vi.fn();
    const attach = vi.fn(() => detach);
    const reported = vi.fn();
    const ownStep = vi.fn();
    const game = {
        canvas: document.createElement('canvas'),
        loop: { callback: ownStep as (time: number, delta: number) => void, sleep: vi.fn(), wake: vi.fn() },
        headlessStep: vi.fn(),
    };
    game.canvas.style.visibility = 'visible';
    let made: FakeCamp3dScene | null = null;
    const createScene = vi.fn((canvas: HTMLCanvasElement, sceneOptions: Camp3dSceneOptions) => {
        made = new FakeCamp3dScene(canvas, sceneOptions);
        return made as unknown as Camp3dScene;
    });
    const loadField = vi.fn(options.field ?? (() => Promise.resolve(campTestField())));
    const mode = signal<'auto' | ThreeQuality>('full');
    const quality = {
        mode, autoPicked: signal<ThreeQuality | null>(null), recordAuto: vi.fn(),
        setMode: vi.fn((next: 'auto' | ThreeQuality) => mode.set(next)),
    };
    const dialogsOpen = signal(false);
    const facts = options.facts === undefined ? CAMP_FACTS : options.facts;
    // Noon by default: the town's `day` keyframe.
    const at = new Date(Date.UTC(2026, 10, 2, 17 + ((options.phaseHour ?? 12) - 12), 0));
    await TestBed.configureTestingModule({
        imports: [Camp3dViewComponent],
        providers: [
            { provide: AssetService, useValue: { getAssetUrl: (path: string) => path } },
            { provide: CrashReportService, useValue: { reportRejection: (where: string) => (error: unknown) => reported(where, error) } },
            { provide: DialogService, useValue: fakeDialogService({ hasOpenDialogs: vi.fn(() => dialogsOpen()) }) },
            { provide: Camp3dWalkService, useValue: { plotFacts: () => facts, plotFrame: () => frame(), attach } },
            { provide: GardenService, useValue: { today: () => Promise.resolve('2026-11-02') } },
            InputBindingsService,
            { provide: SceneService, useValue: { getCurrentScene: () => ({ game }) } },
            { provide: SheetLoaderService, useValue: { get: () => undefined } },
            { provide: TranslationService, useValue: options.translation },
            { provide: UiSettingsService, useValue: { reduceMotion: signal(false) } },
            { provide: ThreeQualitySettingService, useValue: quality },
            { provide: TownLightingService, useValue: { now: () => at, profile: () => ({}) } },
            { provide: CAMP_3D_SCENE_FACTORY, useValue: createScene },
            { provide: CAMP_3D_HEIGHTFIELD, useValue: loadField },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(Camp3dViewComponent);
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
        lost,
        detach,
        attach,
        reported,
        game,
        ownStep,
        quality,
        dialogsOpen,
        bindings: TestBed.inject(InputBindingsService),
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
