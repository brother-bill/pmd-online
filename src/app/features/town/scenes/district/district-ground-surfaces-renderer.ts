import { SceneLoadVisit } from '../../../../shared/lib/dungeon/scene-load-visit';
import type Phaser from 'phaser';
import type { MapRect } from './district-map';
import type { GroundSurface } from './district-ground-surfaces';
import { GROUND_TIMBER, groundSupportTiles } from './district-ground-surfaces';
import { registerDistrictArt } from './district-lighting';
import { DISTRICT_DEPTHS } from './district-plumbing';
import type { LightingRegistration } from '../../../../shared/lib/lighting/lighting.types';

export const GROUND_TIMBER_TEXTURE = 'district-ground:Floor_Home_House.None';

/** Load only explicit authored supports; a cancelled loader cannot hold a visit open. */
export async function loadGroundSurfaceTimber(scene: Phaser.Scene, surfaces: readonly GroundSurface[], url: () => string): Promise<void> {
    if (!surfaces.length || scene.textures.exists(GROUND_TIMBER_TEXTURE)) return;
    const visit = new SceneLoadVisit(scene);
    try {
        visit.check();
        scene.load.image(GROUND_TIMBER_TEXTURE, url());
        await visit.start();
        visit.check();
    } finally { visit.close(); }
}

/** A missing, tainted, transparent or changed sheet cannot grant walkable water. */
export function groundTimberReady(scene: Phaser.Scene): boolean {
    if (!scene.textures.exists(GROUND_TIMBER_TEXTURE)) return false;
    try {
        const texture = scene.textures.get(GROUND_TIMBER_TEXTURE);
        const frame = texture.get('__BASE');
        if (frame.realWidth !== GROUND_TIMBER.repeat || frame.realHeight !== GROUND_TIMBER.repeat) return false;
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = GROUND_TIMBER.repeat;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return false;
        context.drawImage(texture.getSourceImage() as CanvasImageSource, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return false;
        return true;
    } catch { return false; }
}

/** Owns exactly the displayed patches and their lighting, with idempotent visit cleanup. */
export class DistrictGroundSurfaces {
    private readonly mounted: readonly GroundSurface[];
    get rendered(): readonly GroundSurface[] { return this.dead ? Object.freeze([]) : this.mounted; }
    private readonly images: Phaser.GameObjects.Image[] = [];
    private readonly lights: LightingRegistration[] = [];
    private dead = false;
    private readonly shutdown = () => this.destroy();

    constructor(private readonly scene: Phaser.Scene, surfaces: readonly GroundSurface[], options: {
        clip?: MapRect; offset?: { x: number; y: number }; depth?: number;
    } = {}) {
        const rendered: GroundSurface[] = [];
        if (surfaces.length && groundTimberReady(scene)) {
            try {
                const texture = scene.textures.get(GROUND_TIMBER_TEXTURE);
                for (const tile of groundSupportTiles(surfaces, options.clip)) {
                    const { x, y, w, h } = tile.source;
                    const name = `ground:${x},${y},${w},${h}`;
                    if (!texture.has(name)) texture.add(name, 0, x, y, w, h);
                    const image = scene.add.image(tile.at.x + (options.offset?.x ?? 0), tile.at.y + (options.offset?.y ?? 0), GROUND_TIMBER_TEXTURE, name)
                        .setOrigin(0).setDepth(options.depth ?? DISTRICT_DEPTHS.patch);
                    this.images.push(image);
                    const light = registerDistrictArt(scene, { sprite: image, kind: 'surface' });
                    if (light) this.lights.push(light);
                }
                rendered.push(...surfaces);
            } catch {
                this.clear(); rendered.length = 0;
            }
        }
        this.mounted = Object.freeze(rendered);
        scene.events.once('shutdown', this.shutdown);
        scene.events.once('destroy', this.shutdown);
    }
    private clear(): void {
        for (const light of this.lights.splice(0)) light.destroy();
        for (const image of this.images.splice(0)) image.destroy();
    }
    destroy(): void {
        if (this.dead) return;
        this.dead = true;
        this.clear();
        this.scene.events.off('shutdown', this.shutdown);
        this.scene.events.off('destroy', this.shutdown);
    }
}
