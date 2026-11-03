import { GRAPHICS } from '../../config/graphics.config';
import type { ModelTier } from '../../config/model-registry';
import type { ThreeQuality } from './three-quality.service';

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

/** Low to Ultra: the order Auto's probe steps through. */
export const GRAPHICS_PRESET_ORDER: readonly GraphicsPreset[] = ['low', 'medium', 'high', 'ultra'];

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
}

export function graphicsPreset(preset: GraphicsPreset): GraphicsSettings {
    return GRAPHICS.presets[preset];
}

/**
 * The bridge from today's two-step quality setting (`ThreeQualitySettingService`)
 * until the presets have their own control: Full is High, Light is Low.
 */
export function graphicsForQuality(quality: ThreeQuality): GraphicsSettings {
    return graphicsPreset(quality === 'light' ? 'low' : 'high');
}

/** The renderer's pixel ratio: the device's, clamped, times the render scale. */
export function graphicsPixelRatio(settings: Pick<GraphicsSettings, 'renderScale'>, devicePixelRatio: number): number {
    const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
    return Math.min(dpr, GRAPHICS.maxDevicePixelRatio) * settings.renderScale;
}

/** What Auto knows about the device before it has drawn a frame. */
export interface GraphicsDevice {
    /** The unmasked GPU string (`WEBGL_debug_renderer_info`), or '' where it is hidden. */
    readonly gpu: string;
    /** `navigator.deviceMemory`, GB, where the browser tells. */
    readonly memoryGb?: number;
    /** A phone or tablet user agent. */
    readonly mobile: boolean;
}

function memoryOf(device: Pick<GraphicsDevice, 'memoryGb'>): number {
    return device.memoryGb ?? GRAPHICS.auto.defaultMemoryGb;
}

/**
 * Auto's first guess: a software renderer is Low; a phone GPU Medium with
 * enough memory, else Low; Intel integrated Medium; a discrete GPU with
 * enough memory Ultra; anything else High.
 */
export function guessGraphicsPreset(device: GraphicsDevice): GraphicsPreset {
    const gpu = device.gpu.toLowerCase();
    const memory = memoryOf(device);
    if (isSoftwareGpu(gpu)) return 'low';
    if (device.mobile || /mali|adreno|powervr|apple gpu/.test(gpu)) {
        return memory >= GRAPHICS.auto.mobileMediumMinGb ? 'medium' : 'low';
    }
    if (/intel|uhd|iris/.test(gpu)) return 'medium';
    if (memory >= GRAPHICS.auto.ultraMinGb && /rtx|radeon rx|geforce gtx 1[6-9]|apple m[2-9]/.test(gpu)) return 'ultra';
    return 'high';
}

/** A software rasteriser (SwiftShader, llvmpipe): no GPU behind the context at all. */
export function isSoftwareGpu(gpu: string): boolean {
    return /swiftshader|llvmpipe|software/i.test(gpu);
}

/** Auto's one correction after its probe: a step down when slow, up when fast on a big device. */
export function probeGraphicsPreset(guess: GraphicsPreset, fps: number, device: Pick<GraphicsDevice, 'memoryGb'>): GraphicsPreset {
    const index = GRAPHICS_PRESET_ORDER.indexOf(guess);
    const { stepDownBelowFps, stepUpAboveFps, stepUpMinGb } = GRAPHICS.probe;
    if (fps < stepDownBelowFps && index > 0) return GRAPHICS_PRESET_ORDER[index - 1];
    if (fps > stepUpAboveFps && index < GRAPHICS_PRESET_ORDER.length - 1 && memoryOf(device) >= stepUpMinGb) {
        return GRAPHICS_PRESET_ORDER[index + 1];
    }
    return guess;
}

/** The GPU string a WebGL context will tell, or '' where the browser hides it. */
export function readGpuRenderer(gl: Pick<WebGLRenderingContext, 'getExtension' | 'getParameter'>): string {
    const info = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null;
    if (!info) return '';
    const value: unknown = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    return typeof value === 'string' ? value : '';
}
