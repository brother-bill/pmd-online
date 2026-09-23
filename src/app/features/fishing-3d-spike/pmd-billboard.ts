import * as THREE from 'three';
import { BILLBOARD_FRAGMENT, BILLBOARD_VERTEX } from './spike-shaders';
import { integerTexelScale, pmdDirectionForView, pmdFrameAt, PMD_DIRECTIONS } from './spike-logic';

/**
 * A PMD SpriteCollab animation shown as a billboard in a three.js scene
 * (doc 44 §5). THROWAWAY — see spike-logic.ts.
 *
 * It reads the same CDN files `PokemonSpriteManager` does (`manifest.json`,
 * then `<Anim>-Anim.png` + `.json` for ONE animation), but not through it:
 * the manager is built on a Phaser scene's loader and texture registry, and
 * this page has no Phaser. The real implementation (doc 44 §5.4) decides
 * whether to share Phaser's already-decoded atlas or fetch its own.
 */

interface FrameRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface SpriteManifest {
    default_variant?: string;
    variants: Record<
        string,
        {
            animations: Record<string, { frame_width: number; frame_height: number; durations: number[] }>;
            metadata: { path: string };
        }
    >;
}

interface AtlasJson {
    frames: Record<string, { frame: FrameRect }>;
}

export interface BillboardView {
    camera: THREE.PerspectiveCamera;
    viewportPx: THREE.Vector2;
    tint: THREE.Color;
    snapped: boolean;
    worldPerTexel: number;
}

export class PmdBillboard {
    readonly mesh: THREE.Mesh;
    private readonly uniforms: Record<string, THREE.IUniform>;
    private row = PMD_DIRECTIONS.indexOf('up');
    private readonly camForward = new THREE.Vector3();
    private readonly camRight = new THREE.Vector3();

    private constructor(
        private readonly texture: THREE.Texture,
        private readonly frames: Map<string, FrameRect>,
        private readonly anim: string,
        private readonly frameSize: { w: number; h: number },
        private readonly durations: number[],
        private readonly feetTexels: number,
        /** World XZ direction the Pokemon faces — towards the water. */
        public facing: { x: number; z: number },
    ) {
        this.uniforms = {
            uMap: { value: texture },
            uAnchor: { value: new THREE.Vector3() },
            uFrameTexels: { value: new THREE.Vector2(frameSize.w, frameSize.h) },
            uFeetTexels: { value: feetTexels },
            uPxPerTexel: { value: 1 },
            uViewport: { value: new THREE.Vector2(1, 1) },
            uUvRect: { value: new THREE.Vector4(0, 0, 1, 1) },
            uSnap: { value: 1 },
            uWorldPerTexel: { value: 1 / 24 },
            uCamRight: { value: new THREE.Vector3(1, 0, 0) },
            uTint: { value: new THREE.Color(1, 1, 1) },
        };
        const geometry = new THREE.PlaneGeometry(1, 1);
        geometry.translate(0, 0.5, 0); // corners: x in [-0.5, 0.5], y in [0, 1]
        this.mesh = new THREE.Mesh(
            geometry,
            new THREE.ShaderMaterial({
                uniforms: this.uniforms,
                vertexShader: BILLBOARD_VERTEX,
                fragmentShader: BILLBOARD_FRAGMENT,
            }),
        );
        // The vertex shader places the quad itself; the geometry's bounds
        // say nothing about where it ends up.
        this.mesh.frustumCulled = false;
    }

    /** Fetch `<dex>`'s manifest and one animation atlas from the CDN. */
    static async load(
        cdnBase: string,
        dex: string,
        wanted: readonly string[],
        facing: { x: number; z: number },
    ): Promise<PmdBillboard> {
        const base = `${cdnBase.replace(/\/+$/, '')}/sprites/${dex}/`;
        const manifest = (await (await fetch(`${base}manifest.json`)).json()) as SpriteManifest;
        const variantId = manifest.default_variant ?? Object.keys(manifest.variants)[0];
        const variant = manifest.variants[variantId];
        const anim = wanted.find(a => variant.animations[a]) ?? Object.keys(variant.animations)[0];
        const meta = variant.animations[anim];
        const dir = `${base}${variant.metadata.path}/`;

        const [atlas, image] = await Promise.all([
            fetch(`${dir}${anim}-Anim.json`).then(r => r.json() as Promise<AtlasJson>),
            loadImage(`${dir}${anim}-Anim.png`),
        ]);

        const texture = new THREE.Texture(image);
        // Pixel art: no filtering, no mipmaps, and the sprite's own colours
        // written out unconverted (doc 44 §5.3).
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.colorSpace = THREE.NoColorSpace;
        texture.needsUpdate = true;

        const frames = new Map(Object.entries(atlas.frames).map(([k, v]) => [k, v.frame]));
        const first = frames.get(frameName(anim, 0, 0));
        const feet = first ? feetRow(image, first) : 0;
        return new PmdBillboard(
            texture,
            frames,
            anim,
            { w: meta.frame_width, h: meta.frame_height },
            meta.durations,
            feet,
            facing,
        );
    }

    get directionName(): string {
        return PMD_DIRECTIONS[this.row];
    }

    setAnchor(p: THREE.Vector3): void {
        (this.uniforms['uAnchor'].value as THREE.Vector3).copy(p);
    }

    /** Pick the row for the camera, the frame for the clock, and the scale. */
    update(elapsedMs: number, view: BillboardView): void {
        const cam = view.camera;
        cam.getWorldDirection(this.camForward);
        this.row = pmdDirectionForView(this.facing, { x: this.camForward.x, z: this.camForward.z }, this.row);
        const rect = this.frames.get(frameName(this.anim, this.row, pmdFrameAt(this.durations, elapsedMs)));
        if (rect) {
            const img = this.texture.image as HTMLImageElement;
            const W = img.naturalWidth;
            const H = img.naturalHeight;
            // three uploads with flipY, so image row 0 is v = 1.
            (this.uniforms['uUvRect'].value as THREE.Vector4).set(
                rect.x / W,
                1 - (rect.y + rect.h) / H,
                (rect.x + rect.w) / W,
                1 - rect.y / H,
            );
        }

        const anchor = this.uniforms['uAnchor'].value as THREE.Vector3;
        this.uniforms['uPxPerTexel'].value = integerTexelScale(
            view.worldPerTexel,
            cam.position.distanceTo(anchor),
            THREE.MathUtils.degToRad(cam.fov),
            view.viewportPx.y,
        );
        (this.uniforms['uViewport'].value as THREE.Vector2).copy(view.viewportPx);
        this.uniforms['uSnap'].value = view.snapped ? 1 : 0;
        this.uniforms['uWorldPerTexel'].value = view.worldPerTexel;
        this.camRight.set(-this.camForward.z, 0, this.camForward.x).normalize();
        (this.uniforms['uCamRight'].value as THREE.Vector3).copy(this.camRight);
        (this.uniforms['uTint'].value as THREE.Color).copy(view.tint);
    }

    /** Current integer scale, for the HUD. */
    get pxPerTexel(): number {
        return this.uniforms['uPxPerTexel'].value as number;
    }
}

function frameName(anim: string, row: number, frame: number): string {
    return `${anim}-Anim_${String(row).padStart(3, '0')}_${String(frame).padStart(3, '0')}.png`;
}

function loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(`sprite atlas failed to load: ${url}`));
        img.src = url;
    });
}

/**
 * Texels from the frame's bottom edge up to its lowest opaque row — where
 * the feet are. SpriteCollab frames centre the body with empty padding
 * below; anchoring the frame's bottom edge would float every Pokemon.
 */
function feetRow(image: HTMLImageElement, rect: FrameRect): number {
    const canvas = document.createElement('canvas');
    canvas.width = rect.w;
    canvas.height = rect.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return 0;
    ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, rect.w, rect.h);
    const data = ctx.getImageData(0, 0, rect.w, rect.h).data;
    for (let y = rect.h - 1; y >= 0; y--) {
        for (let x = 0; x < rect.w; x++) {
            if (data[(y * rect.w + x) * 4 + 3] > 0) return rect.h - 1 - y;
        }
    }
    return 0;
}
