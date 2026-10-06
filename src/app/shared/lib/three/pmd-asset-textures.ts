import * as THREE from 'three';

interface AtlasFrame {
    frame: { x: number; y: number; w: number; h: number };
}

interface AtlasJson {
    frames: Record<string, AtlasFrame>;
}

/**
 * Textures cut from the same Phaser atlases and object sheets used by the 2D
 * game. A three.js view owns one registry and disposes it with its renderer.
 */
export class PmdAssetTextures {
    private readonly images = new Map<string, Promise<HTMLImageElement>>();
    private readonly atlases = new Map<string, Promise<AtlasJson>>();
    private readonly textures = new Map<string, Promise<THREE.Texture>>();
    private readonly made = new Set<THREE.Texture>();
    private disposed = false;

    constructor(private readonly resolveUrl: (relative: string) => string) {}

    image(relative: string): Promise<THREE.Texture> {
        return this.texture(`image:${relative}`, async () => this.textureFromImage(await this.loadImage(relative)));
    }

    atlasFrame(base: string, frameName: string): Promise<THREE.Texture> {
        return this.texture(`atlas:${base}:${frameName}`, async () => {
            const [atlas, image] = await Promise.all([this.loadAtlas(base), this.loadImage(`${base}.png`)]);
            const entry = atlas.frames[frameName];
            if (!entry) throw new Error(`atlas ${base} has no frame ${frameName}`);
            return this.textureFromImage(cropImage(image, entry.frame));
        });
    }

    /**
     * One rectangle of a plain image — the first frame of an `objects/`
     * strip, say, whose PNG is every frame side by side.
     */
    imageRegion(relative: string, region: { x: number; y: number; w: number; h: number }): Promise<THREE.Texture> {
        const { x, y, w, h } = region;
        return this.texture(`region:${relative}:${x},${y},${w},${h}`, async () =>
            this.textureFromImage(cropImage(await this.loadImage(relative), region)),
        );
    }

    dispose(): void {
        if (this.disposed) return;
        this.disposed = true;
        for (const texture of this.made) texture.dispose();
        this.made.clear();
        this.textures.clear();
        this.images.clear();
        this.atlases.clear();
    }

    private texture(key: string, make: () => Promise<THREE.Texture>): Promise<THREE.Texture> {
        if (this.disposed) return Promise.reject(new Error('PmdAssetTextures: disposed'));
        let pending = this.textures.get(key);
        if (!pending) {
            pending = make().then(texture => {
                if (this.disposed) {
                    texture.dispose();
                    throw new Error('PmdAssetTextures: disposed while loading');
                }
                this.made.add(texture);
                return texture;
            });
            this.textures.set(key, pending);
            pending.catch(() => this.textures.delete(key));
        }
        return pending;
    }

    private loadAtlas(base: string): Promise<AtlasJson> {
        let pending = this.atlases.get(base);
        if (!pending) {
            pending = fetch(this.resolveUrl(`${base}.json`)).then(response => {
                if (!response.ok) throw new Error(`${response.status} ${response.url}`);
                return response.json() as Promise<AtlasJson>;
            });
            this.atlases.set(base, pending);
        }
        return pending;
    }

    private loadImage(relative: string): Promise<HTMLImageElement> {
        let pending = this.images.get(relative);
        if (!pending) {
            pending = new Promise<HTMLImageElement>((resolve, reject) => {
                const image = new Image();
                image.crossOrigin = 'anonymous';
                image.onload = () => resolve(image);
                image.onerror = () => reject(new Error(`image did not load: ${relative}`));
                image.src = this.resolveUrl(relative);
            });
            this.images.set(relative, pending);
        }
        return pending;
    }

    private textureFromImage(image: TexImageSource): THREE.Texture {
        const texture = new THREE.Texture(image as THREE.Texture['image']);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.magFilter = THREE.NearestFilter;
        texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        texture.needsUpdate = true;
        return texture;
    }
}

function cropImage(image: HTMLImageElement, region: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
    const { x, y, w, h } = region;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D canvas is unavailable');
    context.imageSmoothingEnabled = false;
    context.drawImage(image, x, y, w, h, 0, 0, w, h);
    return canvas;
}
