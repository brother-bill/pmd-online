import { inject } from '@angular/core';
import { LibGamepadButton } from '@singularity/ngx-ui';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { AssetService } from '../../../core/services/asset.service';
import { HeldKeys } from '../../../shared/lib/input/held-keys';
import { activeGamepad, padButtonPressed, padVector } from '../../../shared/lib/input/gamepad-poll';
import { clamp } from '../../../shared/lib/util/clamp';

/** What a backdrop preview shows: one painting, by its CDN key. */
export interface BackdropPreviewData {
    /** CDN key of the painting (`feature/zone/mt-thunder.png`). */
    image: string;
}

/** Pan speed in screen px a second at any zoom, so a big painting is not slower to cross. */
export const BACKDROP_PAN_PX_PER_S = 520;
/** Zoom steps a held key or shoulder button moves a second. */
export const BACKDROP_ZOOM_PER_S = 1.6;
export const BACKDROP_MIN_ZOOM = 0.25;
export const BACKDROP_MAX_ZOOM = 6;

/**
 * The zoom that fits a `width`×`height` painting inside the view, kept to
 * whole steps above 1 so pixel art stays crisp, and never below the floor.
 */
export function fitBackdropZoom(viewW: number, viewH: number, width: number, height: number): number {
    if (width <= 0 || height <= 0 || viewW <= 0 || viewH <= 0) return 1;
    const fit = Math.min(viewW / width, viewH / height);
    const crisp = fit >= 1 ? Math.floor(fit) : fit;
    return clamp(crisp, BACKDROP_MIN_ZOOM, BACKDROP_MAX_ZOOM);
}

/**
 * One frame of free-camera input: arrows / WASD and the left stick pan,
 * `+`/`=` / `-` (or Q / E) and the shoulder buttons zoom. Pure, so the
 * scene's update is one call and a spec can drive it without Phaser.
 */
export function backdropCameraStep(
    camera: { scrollX: number; scrollY: number; zoom: number },
    input: { left: boolean; right: boolean; up: boolean; down: boolean; zoomIn: boolean; zoomOut: boolean; stick: { x: number; y: number } },
    deltaMs: number,
): { scrollX: number; scrollY: number; zoom: number } {
    const seconds = Math.max(0, deltaMs) / 1000;
    const x = (input.right ? 1 : 0) - (input.left ? 1 : 0) + input.stick.x;
    const y = (input.down ? 1 : 0) - (input.up ? 1 : 0) + input.stick.y;
    const pan = (BACKDROP_PAN_PX_PER_S * seconds) / camera.zoom;
    const zoomDir = (input.zoomIn ? 1 : 0) - (input.zoomOut ? 1 : 0);
    const zoom = clamp(camera.zoom * Math.pow(BACKDROP_ZOOM_PER_S, zoomDir * seconds), BACKDROP_MIN_ZOOM, BACKDROP_MAX_ZOOM);
    return { scrollX: camera.scrollX + clamp(x, -1, 1) * pan, scrollY: camera.scrollY + clamp(y, -1, 1) * pan, zoom };
}

/** The texture key a previewed painting is loaded under — its own, never a zone's. */
export function backdropTextureKey(image: string): string {
    return `map-preview:${image}`;
}

/**
 * A developer map preview of a painting that has no walkable map of its own
 * (Dev tools → Maps → Map browser): a boss arena's backdrop, a story
 * stage's painting. It draws the painting and a free camera, and nothing
 * else — no walker, no story, no fight, no save read or write. Return is
 * the preview banner's (`MapPreviewService.returnFromPreview`).
 */
export class BackdropPreviewScene extends BaseScene {
    private readonly assets = inject(AssetService);
    private image = '';
    private keys?: HeldKeys;

    constructor() {
        super(Scenes.MapPreview);
    }

    protected override onInit(data?: object): void {
        this.image = (data as Partial<BackdropPreviewData> | undefined)?.image ?? '';
    }

    protected override onPreload(): void {
        const key = backdropTextureKey(this.image);
        if (this.image && !this.textures.exists(key)) this.load.image(key, this.assets.getAssetUrl(this.image));
    }

    protected override onCreate(): void {
        const camera = this.cameras.main;
        camera.setBackgroundColor('#0a0c14');
        const key = backdropTextureKey(this.image);
        if (!this.textures.exists(key)) return;
        const painting = this.add.image(0, 0, key).setOrigin(0);
        camera.setZoom(fitBackdropZoom(camera.width, camera.height, painting.width, painting.height));
        camera.centerOn(painting.width / 2, painting.height / 2);
        this.keys = new HeldKeys(window);
    }

    protected override onUpdate(_time: number, delta: number): void {
        const keys = this.keys;
        if (!keys) return;
        const pad = activeGamepad();
        const camera = this.cameras.main;
        const next = backdropCameraStep(camera, {
            left: keys.isDown('arrowleft') || keys.isDown('a'),
            right: keys.isDown('arrowright') || keys.isDown('d'),
            up: keys.isDown('arrowup') || keys.isDown('w'),
            down: keys.isDown('arrowdown') || keys.isDown('s'),
            zoomIn: keys.isDown('+') || keys.isDown('=') || keys.isDown('e') || padButtonPressed(pad, LibGamepadButton.RB),
            zoomOut: keys.isDown('-') || keys.isDown('q') || padButtonPressed(pad, LibGamepadButton.LB),
            stick: padVector(pad),
        }, delta);
        camera.setZoom(next.zoom);
        camera.setScroll(next.scrollX, next.scrollY);
    }

    protected override onShutdown(): void {
        this.keys?.dispose();
        this.keys = undefined;
    }
}
