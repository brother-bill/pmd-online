import { GRAPHICS } from '../../config/graphics.config';
import type { ModelTier } from '../../config/model-registry';
import { isSoftwareRenderer } from '../rendering/software-renderer';
import { isRecord } from '../util/is-record';

/**
 * The 3D views' video settings (#3531): what a scene is told to draw at,
 * and the rules for picking it. Pure — no three.js — so a settings dialog
 * and the main chunk can read it without the renderer.
 *
 * A scene takes a whole `GraphicsSettings` (`Camp3dScene.setGraphics`), not
 * a preset name, so a Custom row (one control changed off a preset) is the
 * same call. The numbers are `GRAPHICS.presets`.
 */

export type GraphicsPreset = keyof typeof GRAPHICS.presets;

/**
 * Low to Ultra: the presets a player can choose (Settings → Video), and the
 * order Auto's probe and watch step through.
 */
export const GRAPHICS_PRESET_ORDER = ['low', 'medium', 'high', 'ultra'] as const satisfies readonly GraphicsPreset[];

/** A preset a player can choose: every one but `software`. */
export type GraphicsChoicePreset = (typeof GRAPHICS_PRESET_ORDER)[number];

/**
 * The row below Low that only Auto picks, and only on a software rasteriser
 * (`guessGraphicsPreset`): never offered as a choice, never stepped to or
 * from by the probe or the watch.
 */
export const SOFTWARE_PRESET = 'software' satisfies GraphicsPreset;

/** Every preset a stored Auto verdict may name. */
const GRAPHICS_PRESETS: readonly GraphicsPreset[] = [SOFTWARE_PRESET, ...GRAPHICS_PRESET_ORDER];

/** Which of a model's derived GLB tiers to load (`<id>.<tier>.glb`): the model registry's. */
export type { ModelTier } from '../../config/model-registry';

export interface GraphicsSettings {
    readonly modelTier: ModelTier;
    /** The texture edge a model tier ships at, px. */
    readonly textureSize: number;
    /** The sun's shadow map edge, px; 0 turns the shadow map off. */
    readonly shadowMapSize: number;
    readonly ambientOcclusion: boolean;
    readonly bloom: boolean;
    /** The share of the scattered ground cover drawn, 0..1. */
    readonly foliageDensity: number;
    /** World units: nothing past it is drawn, and the fog closes at it. */
    readonly drawDistance: number;
    /** Multiplies the device pixel ratio (clamped to `GRAPHICS.maxDevicePixelRatio`). */
    readonly renderScale: number;
    /** World units: a tree past it is a baked billboard, not a mesh. */
    readonly impostorFrom: number;
    /**
     * Multiplies the ground's vertex spacing outside the camp
     * (`CAMP_3D.world.coarseStep`); 1 on every player preset.
     */
    readonly groundStepScale: number;
    /** The share of the scattered flowers, ferns, bushes and rocks drawn, after the density; 1 on every player preset. */
    readonly coverShare: number;
    /** World units from the camp's centre: past it, only `farTreeShare` of the trees are drawn. */
    readonly thinTreesFrom: number;
    /** The share of the trees past `thinTreesFrom` drawn; 1 on every player preset. */
    readonly farTreeShare: number;
    /** The most pixels a view's picture has, however large its canvas; 0, on every player preset, is no limit. */
    readonly maxPixels: number;
    /** Light dense shapes at their vertices, with no multisampled edges: the software row's alone. */
    readonly plainLight: boolean;
}

export function graphicsPreset(preset: GraphicsPreset): GraphicsSettings {
    return GRAPHICS.presets[preset];
}

/**
 * The two-step names the camp's phone budget and probe are measured in
 * (`CAMP_3D.drawBudget`, `e2e/probes/camp-3d-bench.spec.ts`): Full is the
 * High preset and Light the Low one. The same strings as `ThreeQuality`,
 * declared here so the main chunk need not reach into `shared/lib/three`.
 */
export type GraphicsQuality = 'full' | 'light';

export function graphicsForQuality(quality: GraphicsQuality): GraphicsSettings {
    return graphicsPreset(quality === 'light' ? 'low' : 'high');
}

/** A preset as the two-step names say it: High is Full, Low is Light, anything else none. */
export function qualityOfPreset(preset: GraphicsPreset | null): GraphicsQuality | null {
    return preset === 'high' ? 'full' : preset === 'low' ? 'light' : null;
}

/**
 * A preset as the 2D zone ambience reads it (`ZoneAmbienceDependencies.quality`):
 * Low and the software row are Light, every other preset Full. Custom (null)
 * is Full: its rows are 3D levers, and a player who tuned them did not ask
 * the painting's lava, lights and lamps to thin out.
 */
export function ambienceQualityOfPreset(preset: GraphicsPreset | null): GraphicsQuality {
    return preset === 'low' || preset === SOFTWARE_PRESET ? 'light' : 'full';
}

/**
 * The renderer's pixel ratio: the device's, clamped to the player's cap
 * (absent, `GRAPHICS.maxDevicePixelRatio`), times the render scale, and
 * no more than gives a canvas of `size` (CSS px) the row's `maxPixels`.
 */
export function graphicsPixelRatio(
    settings: Pick<GraphicsSettings, 'renderScale' | 'maxPixels'>,
    devicePixelRatio: number,
    devicePixelRatioCap: number = GRAPHICS.maxDevicePixelRatio,
    size?: { readonly width: number; readonly height: number },
): number {
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const ratio = Math.min(dpr, devicePixelRatioCap) * settings.renderScale;
    const area = size ? size.width * size.height : 0;
    return settings.maxPixels > 0 && area > 0 ? Math.min(ratio, Math.sqrt(settings.maxPixels / area)) : ratio;
}

/**
 * What Settings → Video is set to: Auto, one of the four presets, or Custom
 * (a preset with one Advanced control changed: the slice's rule, "changing
 * any single control switches the preset to Custom"). Never `software`:
 * that is a verdict of Auto's, not a choice.
 */
export type GraphicsMode = 'auto' | GraphicsChoicePreset | 'custom';

export const GRAPHICS_MODES: readonly GraphicsMode[] = ['auto', ...GRAPHICS_PRESET_ORDER, 'custom'];

export function isGraphicsMode(value: unknown): value is GraphicsMode {
    return typeof value === 'string' && (GRAPHICS_MODES as readonly string[]).includes(value);
}

/** A preset an Auto verdict may name, `software` included. */
export function isGraphicsPreset(value: unknown): value is GraphicsPreset {
    return typeof value === 'string' && (GRAPHICS_PRESETS as readonly string[]).includes(value);
}

/**
 * The two limits beside the preset: neither is a column of the slice's
 * table, so changing one never makes the preset Custom.
 */
export interface GraphicsLimits {
    /** `devicePixelRatio` is clamped to this before the render scale multiplies it. */
    readonly devicePixelRatioCap: number;
    /** Frames per second the view draws at most; 0 is no cap. */
    readonly fpsCap: number;
}

export const DEFAULT_GRAPHICS_LIMITS: GraphicsLimits = {
    devicePixelRatioCap: GRAPHICS.maxDevicePixelRatio,
    fpsCap: 0,
};

/** The Advanced controls, each a column of `GraphicsSettings` (the texture size carries its model tier). */
export type GraphicsControl =
    | 'textureSize'
    | 'shadowMapSize'
    | 'ambientOcclusion'
    | 'bloom'
    | 'foliageDensity'
    | 'drawDistance'
    | 'renderScale';

/** The model tier that ships textures of `size`: the nearest of `GRAPHICS.controls.textureSizes`. */
export function tierForTextureSize(size: number): { readonly size: number; readonly tier: ModelTier } {
    const rows = GRAPHICS.controls.textureSizes;
    return rows.reduce((best, row) => (Math.abs(row.size - size) < Math.abs(best.size - size) ? row : best), rows[0]);
}

/** `value` on the control's range: clamped, then snapped to its step (an unreadable value is `fallback`). */
function onRange(value: number, range: { readonly min: number; readonly max: number; readonly step: number }, fallback: number): number {
    if (!Number.isFinite(value)) return fallback;
    const clamped = Math.min(range.max, Math.max(range.min, value));
    const steps = Math.round((clamped - range.min) / range.step);
    // Rounded to the step's decimals, so 0.35 + 13 × 0.05 is 1, not 0.9999…
    return Math.min(range.max, Number((range.min + steps * range.step).toFixed(4)));
}

function nearestOf(value: number, choices: readonly number[]): number {
    return choices.reduce((best, choice) => (Math.abs(choice - value) < Math.abs(best - value) ? choice : best), choices[0]);
}

/**
 * `base` with one Advanced control changed, every value held to the
 * control's own choices. A texture size moves the model tier with it, and a
 * draw distance pulls the impostor distance in to it (a tree past the draw
 * distance is not drawn at all).
 */
export function withGraphicsControl<K extends GraphicsControl>(base: GraphicsSettings, control: K, value: GraphicsSettings[K]): GraphicsSettings {
    const { controls } = GRAPHICS;
    switch (control) {
        case 'textureSize': {
            const row = tierForTextureSize(Number(value));
            return { ...base, textureSize: row.size, modelTier: row.tier };
        }
        case 'shadowMapSize':
            return { ...base, shadowMapSize: nearestOf(Number(value), controls.shadowMapSizes) };
        case 'ambientOcclusion':
            return { ...base, ambientOcclusion: value === true };
        case 'bloom':
            return { ...base, bloom: value === true };
        case 'foliageDensity':
            return { ...base, foliageDensity: onRange(Number(value), controls.foliageDensity, base.foliageDensity) };
        case 'drawDistance': {
            const drawDistance = onRange(Number(value), controls.drawDistance, base.drawDistance);
            return { ...base, drawDistance, impostorFrom: Math.min(base.impostorFrom, drawDistance) };
        }
        case 'renderScale':
            // The player says how sharp: the software row's limit would leave the control doing nothing.
            return { ...base, renderScale: onRange(Number(value), controls.renderScale, base.renderScale), maxPixels: 0 };
        default:
            return base;
    }
}

/** `value` held to 0..1, or `fallback` when it is not a number. */
function share(value: number, fallback: number): number {
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : fallback;
}

/**
 * A stored Custom row, read back: every column from `fallback` that is
 * missing or unreadable, then each held to its control (so a hand-edited
 * value cannot ask the renderer for a 64k shadow map), and the software
 * row's levers to their ranges. Null for no record.
 */
export function parseGraphicsSettings(value: unknown, fallback: GraphicsSettings): GraphicsSettings | null {
    if (!isRecord(value)) return null;
    const num = (key: keyof GraphicsSettings): number => {
        const v = value[key];
        return typeof v === 'number' && Number.isFinite(v) ? v : (fallback[key] as number);
    };
    const bool = (key: 'ambientOcclusion' | 'bloom' | 'plainLight'): boolean => (typeof value[key] === 'boolean' ? (value[key] as boolean) : fallback[key]);
    let settings: GraphicsSettings = {
        ...fallback,
        impostorFrom: Math.max(0, num('impostorFrom')),
        groundStepScale: Math.min(GRAPHICS.maxGroundStepScale, Math.max(1, num('groundStepScale'))),
        coverShare: share(num('coverShare'), fallback.coverShare),
        thinTreesFrom: Math.max(0, num('thinTreesFrom')),
        farTreeShare: share(num('farTreeShare'), fallback.farTreeShare),
        plainLight: bool('plainLight'),
    };
    settings = withGraphicsControl(settings, 'textureSize', num('textureSize'));
    settings = withGraphicsControl(settings, 'shadowMapSize', num('shadowMapSize'));
    settings = withGraphicsControl(settings, 'ambientOcclusion', bool('ambientOcclusion'));
    settings = withGraphicsControl(settings, 'bloom', bool('bloom'));
    settings = withGraphicsControl(settings, 'foliageDensity', num('foliageDensity'));
    settings = withGraphicsControl(settings, 'drawDistance', num('drawDistance'));
    settings = withGraphicsControl(settings, 'renderScale', num('renderScale'));
    return { ...settings, maxPixels: Math.max(0, num('maxPixels')) };
}

/** Stored limits, read back: each one of its control's choices, else the default. */
export function parseGraphicsLimits(value: unknown): GraphicsLimits {
    if (!isRecord(value)) return DEFAULT_GRAPHICS_LIMITS;
    const { devicePixelRatioCaps, fpsCaps } = GRAPHICS.controls;
    const dpr = value['devicePixelRatioCap'];
    const fps = value['fpsCap'];
    return {
        devicePixelRatioCap: (devicePixelRatioCaps as readonly unknown[]).includes(dpr) ? (dpr as number) : DEFAULT_GRAPHICS_LIMITS.devicePixelRatioCap,
        fpsCap: (fpsCaps as readonly unknown[]).includes(fps) ? (fps as number) : DEFAULT_GRAPHICS_LIMITS.fpsCap,
    };
}

/** One preset down, or the same at Low or `software`: the watchdog's step. It never steps to `software`. */
export function stepDownGraphicsPreset(preset: GraphicsPreset): GraphicsPreset {
    if (preset === SOFTWARE_PRESET) return preset;
    const index = GRAPHICS_PRESET_ORDER.indexOf(preset);
    return GRAPHICS_PRESET_ORDER[Math.max(0, index - 1)];
}

/** What Auto knows about the device before it has drawn a frame. */
export interface GraphicsDevice {
    /** The unmasked GPU string (`WEBGL_debug_renderer_info`), or '' where it is hidden. */
    readonly gpu: string;
    /** `navigator.deviceMemory`, GB, where the browser tells; an iPhone's that hides it is `GRAPHICS.auto.hiddenIphoneMemoryGb`. */
    readonly memoryGb?: number;
    /** A phone or tablet: its user agent says so, or its screen is phone-sized (`UI_PHONE_LAYOUT_QUERY`). */
    readonly mobile: boolean;
}

/** What `detectGraphicsDevice` reads off `navigator`: a spec hands in its own. */
export interface GraphicsNavigator {
    readonly userAgent?: string;
    readonly deviceMemory?: unknown;
    readonly userAgentData?: { readonly mobile?: unknown } | null;
}

const MOBILE_USER_AGENT = /android|iphone|ipad|ipod|mobile/i;

/** An iPhone's user agent, in any of its browsers. Not a bare "iPhone": an iPod's says "CPU iPhone OS" too. */
const IPHONE_USER_AGENT = /\(iPhone;/;

/** `navigator.deviceMemory` where the browser tells a usable one, GB. */
function toldMemoryGb(nav: GraphicsNavigator | undefined): number | undefined {
    const told = nav?.deviceMemory;
    return typeof told === 'number' && Number.isFinite(told) && told > 0 ? told : undefined;
}

/** An iPhone whose browser hides its memory: the device Auto starts at Low (`GRAPHICS.auto.hiddenIphoneMemoryGb`). */
export function isIphoneHidingMemory(nav: GraphicsNavigator | undefined): boolean {
    return toldMemoryGb(nav) === undefined && IPHONE_USER_AGENT.test(nav?.userAgent ?? '');
}

/**
 * Auto's inputs: the GPU string the view's own context tells, the memory
 * and kind of device `navigator` tells, and whether the screen is
 * phone-sized (`PhoneLayoutService.phone`). No iPhone browser tells its
 * memory, so an iPhone is given a small one rather than the default.
 */
export function detectGraphicsDevice(gpu: string, nav: GraphicsNavigator | undefined, phoneScreen: boolean): GraphicsDevice {
    const uaMobile = nav?.userAgentData?.mobile === true || MOBILE_USER_AGENT.test(nav?.userAgent ?? '');
    const memoryGb = isIphoneHidingMemory(nav) ? GRAPHICS.auto.hiddenIphoneMemoryGb : toldMemoryGb(nav);
    return {
        gpu,
        ...(memoryGb === undefined ? {} : { memoryGb }),
        mobile: uaMobile || phoneScreen,
    };
}

function memoryOf(device: Pick<GraphicsDevice, 'memoryGb'>): number {
    return device.memoryGb ?? GRAPHICS.auto.defaultMemoryGb;
}

/**
 * Does the device draw on a software rasteriser (SwiftShader, llvmpipe,
 * softpipe, Windows' Basic Render Driver)? The graphics notice's rule
 * (`isSoftwareRenderer`) over the GPU string; '' (hidden) is not.
 */
export function isSoftwareGraphicsDevice(device: Pick<GraphicsDevice, 'gpu'>): boolean {
    return isSoftwareRenderer({ canvasFallback: false, rendererName: device.gpu });
}

/** The highest preset Auto picks (`GRAPHICS.auto.maxPreset`): High and Ultra are opt-in only. */
export const AUTO_MAX_PRESET: GraphicsChoicePreset = GRAPHICS.auto.maxPreset;

/**
 * A preset held to Auto's ceiling (`AUTO_MAX_PRESET`): anything above it is
 * the ceiling, anything at or below it (and `software`) stays. Never applied
 * to a preset the player chose.
 */
export function capAutoGraphicsPreset(preset: GraphicsPreset): GraphicsPreset {
    if (preset === SOFTWARE_PRESET) return preset;
    return GRAPHICS_PRESET_ORDER.indexOf(preset) > GRAPHICS_PRESET_ORDER.indexOf(AUTO_MAX_PRESET) ? AUTO_MAX_PRESET : preset;
}

/**
 * Auto's first guess: a software renderer is `software`, the row below
 * Low; a phone GPU Medium with enough memory, else Low; Intel integrated
 * Medium; a discrete GPU with enough memory Ultra; anything else High;
 * and then no higher than `AUTO_MAX_PRESET` (Medium), so a strong desktop
 * is Medium too.
 */
export function guessGraphicsPreset(device: GraphicsDevice): GraphicsPreset {
    return capAutoGraphicsPreset(deviceGraphicsPreset(device));
}

/** The guess's ladder before Auto's ceiling. */
function deviceGraphicsPreset(device: GraphicsDevice): GraphicsPreset {
    const gpu = device.gpu.toLowerCase();
    const memory = memoryOf(device);
    if (isSoftwareGraphicsDevice(device)) return SOFTWARE_PRESET;
    if (device.mobile || /mali|adreno|powervr|apple gpu/.test(gpu)) {
        return memory >= GRAPHICS.auto.mobileMediumMinGb ? 'medium' : 'low';
    }
    if (/intel|uhd|iris/.test(gpu)) return 'medium';
    if (memory >= GRAPHICS.auto.ultraMinGb && /rtx|radeon rx|geforce gtx 1[6-9]|apple m[2-9]/.test(gpu)) return 'ultra';
    return 'high';
}

/**
 * Auto's one correction after its probe: a step down when slow, up when
 * fast on a big device, never above `AUTO_MAX_PRESET`. `software` stays:
 * on a software rasteriser the renderer string, not the rate, is the verdict.
 */
export function probeGraphicsPreset(guess: GraphicsPreset, fps: number, device: Pick<GraphicsDevice, 'memoryGb'>): GraphicsPreset {
    if (guess === SOFTWARE_PRESET) return guess;
    const index = GRAPHICS_PRESET_ORDER.indexOf(guess);
    const { stepDownBelowFps, stepUpAboveFps, stepUpMinGb } = GRAPHICS.probe;
    if (fps < stepDownBelowFps && index > 0) return capAutoGraphicsPreset(GRAPHICS_PRESET_ORDER[index - 1]);
    if (fps > stepUpAboveFps && index < GRAPHICS_PRESET_ORDER.length - 1 && memoryOf(device) >= stepUpMinGb) {
        return capAutoGraphicsPreset(GRAPHICS_PRESET_ORDER[index + 1]);
    }
    return capAutoGraphicsPreset(guess);
}

/** `gl.RENDERER`, by value, so a spec's stand-in context needs no constants. */
const GL_RENDERER = 0x1f01;

/**
 * The GPU string a WebGL context will tell: the unmasked one
 * (`WEBGL_debug_renderer_info`). Where the browser hides that extension,
 * the plain `RENDERER` string, but only when it names a software
 * rasteriser: any other masked string ("WebKit WebGL") says nothing about
 * the GPU, so it reads as '' (hidden), as it always has.
 */
export function readGpuRenderer(gl: Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>): string {
    const info = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null;
    if (!info) {
        const masked: unknown = gl.getParameter(GL_RENDERER);
        return typeof masked === 'string' && isSoftwareRenderer({ canvasFallback: false, rendererName: masked }) ? masked : '';
    }
    const value: unknown = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return typeof value === 'string' ? value : '';
}

/**
 * What the performance overlay reads off a 3D view's renderer: the part of
 * three's `WebGLRenderer` it needs, by shape, so this module (the main
 * chunk's) never imports three.js.
 */
export interface LiveRenderer {
    readonly info: {
        /** three clears the counters at every `render` call while this is on, so only the last pass is left to read. */
        autoReset: boolean;
        reset(): void;
        readonly render: { readonly calls: number; readonly triangles: number };
    };
    /** The view's canvas: its `width` and `height` are the drawing buffer's. */
    readonly domElement: { readonly width: number; readonly height: number };
    getContext(): Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>;
}

/**
 * The renderer of every 3D view up now, newest last. A view adds its own
 * when it is built and takes it out when it is disposed (`releaseRenderer`);
 * that is the whole hook, and it costs a view nothing per frame. The performance overlay
 * (`PerformanceSampler`) reads the set, and only while it is shown.
 */
export const LIVE_RENDERERS = new Set<LiveRenderer>();

/** Frees a view's renderer: off `LIVE_RENDERERS`, its programs and render lists, then the context itself. */
export function releaseRenderer(renderer: LiveRenderer & {
    dispose(): void;
    /** A headless spec's renderer may carry none. */
    readonly renderLists?: { dispose(): void };
    forceContextLoss(): void;
}): void {
    LIVE_RENDERERS.delete(renderer);
    renderer.dispose();
    renderer.renderLists?.dispose();
    renderer.forceContextLoss();
}

/** The GPU a renderer's context runs on (`readGpuRenderer`), for Auto's first guess; '' where hidden or the context is gone. */
export function webglGpuRenderer(renderer: Pick<LiveRenderer, 'getContext'>): string {
    try {
        return readGpuRenderer(renderer.getContext());
    } catch {
        return '';
    }
}

/**
 * Auto's probe as frames arrive: the rate between frame `fromFrame` and
 * frame `toFrame` (`GRAPHICS.probe`), counted from the first frame this
 * sees. `frame()` answers that rate once, on the last frame, and null on
 * every other.
 */
export class GraphicsFrameProbe {
    private frames = 0;
    private startMs: number | null = null;
    private done = false;

    constructor(private readonly config: Pick<typeof GRAPHICS.probe, 'fromFrame' | 'toFrame'> = GRAPHICS.probe) {}

    get finished(): boolean {
        return this.done;
    }

    frame(nowMs: number): number | null {
        if (this.done) return null;
        this.frames += 1;
        if (this.frames === this.config.fromFrame) this.startMs = nowMs;
        if (this.frames < this.config.toFrame || this.startMs === null) return null;
        this.done = true;
        const elapsed = nowMs - this.startMs;
        return elapsed > 0 ? ((this.config.toFrame - this.config.fromFrame) * 1000) / elapsed : Infinity;
    }
}

/**
 * Auto's watch (`GRAPHICS.watchdog`): `frame()` answers true once the view
 * has drawn under `belowFps` for `forMs` on end, then starts over. It
 * judges whole seconds, so one slow frame in a smooth second is not
 * slowness, and a gap over `gapMs` between frames (a hidden tab) starts the
 * window again.
 */
export class GraphicsFpsWatchdog {
    private lastMs: number | null = null;
    private secondStart = 0;
    private secondFrames = 0;
    private slowSince: number | null = null;

    constructor(private readonly config: typeof GRAPHICS.watchdog = GRAPHICS.watchdog) {}

    /** Does an fps cap leave the watch anything to judge? A cap at or under its threshold is the player's chosen rate. */
    static watches(fpsCap: number, config: typeof GRAPHICS.watchdog = GRAPHICS.watchdog): boolean {
        return fpsCap === 0 || fpsCap > config.belowFps;
    }

    reset(): void {
        this.lastMs = null;
        this.slowSince = null;
        this.secondFrames = 0;
    }

    frame(nowMs: number): boolean {
        if (this.lastMs === null || nowMs - this.lastMs > this.config.gapMs) {
            this.lastMs = nowMs;
            this.secondStart = nowMs;
            this.secondFrames = 0;
            this.slowSince = null;
            return false;
        }
        this.lastMs = nowMs;
        this.secondFrames += 1;
        const elapsed = nowMs - this.secondStart;
        if (elapsed < 1000) return false;
        const fps = (this.secondFrames * 1000) / elapsed;
        if (fps >= this.config.belowFps) this.slowSince = null;
        else this.slowSince ??= this.secondStart;
        this.secondStart = nowMs;
        this.secondFrames = 0;
        if (this.slowSince !== null && nowMs - this.slowSince >= this.config.forMs) {
            this.slowSince = null;
            return true;
        }
        return false;
    }
}

/**
 * The fps cap's gate (`GraphicsLimits.fpsCap`), asked on every animation
 * frame: is this one due a draw? A tick up to a quarter of the interval
 * early still draws, so a 60 cap on a 60 Hz display that jitters draws every
 * frame, and a 30 cap draws every other; a view that fell behind starts
 * the count again rather than drawing a burst to catch up. 0 is no cap.
 */
export class GraphicsFrameCap {
    private nextMs: number | null = null;

    constructor(private fps = 0) {}

    setFps(fps: number): void {
        if (fps === this.fps) return;
        this.fps = fps;
        this.nextMs = null;
    }

    due(nowMs: number): boolean {
        if (this.fps <= 0) return true;
        const interval = 1000 / this.fps;
        if (this.nextMs !== null && nowMs < this.nextMs - interval / 4) return false;
        this.nextMs = this.nextMs === null || nowMs - this.nextMs > interval ? nowMs + interval : this.nextMs + interval;
        return true;
    }
}
