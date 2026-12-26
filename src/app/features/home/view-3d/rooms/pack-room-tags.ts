import * as THREE from 'three';

/** Its lettering on screen, CSS px at the UI's size of 1 and at the least; and how sharp its picture is, px. */
const TEXT = 13;
const LEAST = 14;
const PX = 64;
/** The lettering's part of a tag's height. */
const FONT = 0.62;
const MOST = 9;
/** Over everything, a see-through wall's veil too. */
const ORDER = 1000;

/** How much of a view `height` CSS px high a tag over it takes, so its lettering reads like the panel's beside it, on a phone too. */
export function tagShare(height: number, magnification: number): number {
    return Math.min(0.12, Math.max(LEAST, TEXT * magnification) / FONT / Math.max(1, height));
}

export interface PricedPiece {
    readonly id: string;
    readonly price: string;
    readonly box: THREE.Box3;
    /** Whatever else is there, this has its tag: who keeps the shop. */
    readonly always?: boolean;
}

/** Price tags over the biggest pieces of the room the buyer is in, always the same size on screen. */
export class PriceTags {
    readonly group = new THREE.Group();
    private readonly made = new Map<string, { readonly material: THREE.SpriteMaterial; readonly wide: number }>();
    private shown = '';
    private high = 0.034;

    constructor(private readonly fovDeg: number) {
        this.group.name = 'pack-room-tags';
    }

    /** Tag these, the set's space; the same ones again cost nothing. */
    show(pieces: readonly PricedPiece[]): void {
        const size = new THREE.Vector3();
        const bulk = ({ box }: PricedPiece): number => {
            box.getSize(size);
            return size.x * size.y + size.y * size.z + size.x * size.z;
        };
        const chosen = [...pieces].sort((a, b) => Number(b.always ?? false) - Number(a.always ?? false) || bulk(b) - bulk(a)).slice(0, MOST);
        const key = chosen.map(({ id, price }) => `${id} ${price}`).join();
        if (key === this.shown) return;
        this.shown = key;
        this.group.clear();
        for (const { id, price, box } of chosen) {
            const { material, wide } = this.tag(price);
            const sprite = new THREE.Sprite(material);
            box.getCenter(sprite.position);
            sprite.position.y = Math.min(box.max.y + 0.12, 2.6);
            sprite.userData['wide'] = wide;
            sprite.userData['id'] = id;
            this.fit(sprite);
            sprite.renderOrder = ORDER;
            this.group.add(sprite);
        }
    }

    /** How much of the view's height a tag takes (`tagShare`). */
    size(share: number): void {
        this.high = share;
        for (const sprite of this.group.children) this.fit(sprite);
    }

    private fit(sprite: THREE.Object3D): void {
        const high = this.high * 2 * Math.tan(THREE.MathUtils.degToRad(this.fovDeg) / 2);
        sprite.scale.set(high * (sprite.userData['wide'] as number), high, 1);
    }

    /** Leave out a tag that would lie over a bigger piece's, from where the lens is; with a piece chosen, every other's, and `without` one that something else stands for. */
    part(lens: THREE.PerspectiveCamera, only: string | null = null, without: string | null = null): void {
        const high = this.high * 2;
        const at = new THREE.Vector3();
        const taken: { readonly x: number; readonly y: number; readonly half: number }[] = [];
        for (const sprite of this.group.children) {
            sprite.getWorldPosition(at).project(lens);
            const half = (this.high * sprite.scale.x) / sprite.scale.y / lens.aspect;
            sprite.visible = at.z < 1 && (only === null || sprite.userData['id'] === only) && sprite.userData['id'] !== without && taken.every(({ x, y, half: other }) => Math.abs(x - at.x) > half + other || Math.abs(y - at.y) > high);
            if (sprite.visible) taken.push({ x: at.x, y: at.y, half });
        }
    }

    dispose(): void {
        for (const { material } of this.made.values()) {
            material.map?.dispose();
            material.dispose();
        }
        this.made.clear();
        this.group.clear();
    }

    private tag(price: string): { readonly material: THREE.SpriteMaterial; readonly wide: number } {
        const known = this.made.get(price);
        if (known) return known;
        const canvas = document.createElement('canvas');
        const ink = canvas.getContext('2d')!;
        const font = `${PX * FONT}px 'Pokemon-MD', 'Pixel Operator', sans-serif`;
        ink.font = font;
        canvas.width = Math.ceil(ink.measureText(price).width + PX * 0.7);
        canvas.height = PX;
        ink.font = font;
        ink.fillStyle = '#081022e6';
        ink.beginPath();
        ink.roundRect(1, 1, canvas.width - 2, PX - 2, PX * 0.22);
        ink.fill();
        ink.strokeStyle = ink.fillStyle = '#ffd76a';
        ink.lineWidth = 3;
        ink.stroke();
        ink.textAlign = 'center';
        ink.textBaseline = 'middle';
        ink.fillText(price, canvas.width / 2, PX / 2 + 1);
        const map = new THREE.CanvasTexture(canvas);
        map.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.SpriteMaterial({ map, sizeAttenuation: false, depthTest: false, depthWrite: false, toneMapped: false });
        const tag = { material, wide: canvas.width / PX };
        this.made.set(price, tag);
        return tag;
    }
}
