import type { FurnitureDef } from '../../../shared/config/furniture-registry';
import type { RgbaImage } from '../../../shared/lib/wardrobe/wardrobe-art';

type BoxViewRow = Pick<FurnitureDef, 'footprint' | 'art' | 'boxTop' | 'feet'>;

/** A box's cut and composed drawing, in display pixels (doc 58 §2.6). */
export function boxView(def: BoxViewRow, rot: number) {
    const w = def.art?.w ?? def.footprint.w * 16;
    const h = def.art?.h ?? def.footprint.h * 16;
    const top = def.boxTop!;
    const bottom = h - (def.feet ?? 0);
    const depth = def.footprint.h * 16;
    const odd = rot % 2 === 1;
    const width = odd ? depth : w;
    const topHeight = odd ? w * top / depth : top;
    return {
        w: width, h: topHeight + h - top,
        top: { x: 0, y: 0, w, h: top },
        front: { x: 0, y: top, w, h: bottom - top },
        topHeight, frontHeight: bottom - top,
        turn: rot % 4,
        // Scaling is applied after the exact quarter turn.
        scaleX: width / (odd ? top : w),
        scaleY: topHeight / (odd ? w : top),
        back: rot % 4 === 2,
    };
}

export function boxViewKey(id: string, rot: number): string {
    return `furniture-${id}-box-${rot}`;
}

/** The front's modal opaque RGB; ties choose the first encountered pixel. */
export function boxFrontColour(image: RgbaImage, top: number, bottom: number): readonly number[] {
    const counts = new Map<number, number>();
    let best = 0;
    let count = 0;
    for (let y = Math.floor(top); y < Math.ceil(bottom); y++) {
        for (let x = 0; x < image.width; x++) {
            const i = (y * image.width + x) * 4;
            if (image.data[i + 3] < 128) continue;
            const rgb = (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
            const n = (counts.get(rgb) ?? 0) + 1;
            counts.set(rgb, n);

        }
    }
    for (const [rgb, n] of counts) {
        if (n > count) { best = rgb; count = n; }
    }
    return [best >> 16, (best >> 8) & 255, best & 255];
}

/** Flat opaque back, shaded 35%, with the source picture's one-pixel ink edge. */
export function boxBack(image: RgbaImage, top: number, bottom: number): RgbaImage {
    const width = image.width;
    const height = Math.max(1, Math.round(bottom - top));
    const colour = boxFrontColour(image, top, bottom).map(c => Math.round(c * 0.65));
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const edge = x === 0 || y === 0 || x === width - 1 || y === height - 1;
            data.set([...(edge ? [99, 90, 99] : colour), 255], (y * width + x) * 4);
        }
    }
    return { width, height, data };
}

/** Exact quarter-turn sampling followed by nearest-neighbour resampling. */
export function composeBoxView(def: FurnitureDef, image: RgbaImage, rot: number): RgbaImage {
    const view = boxView(def, rot);
    const artW = def.art?.w ?? def.footprint.w * 16;
    const artH = def.art?.h ?? def.footprint.h * 16;
    const sourceTop = view.top.h * image.height / artH;
    const sourceBottom = (artH - (def.feet ?? 0)) * image.height / artH;
    const back = boxBack(image, sourceTop, sourceBottom);
    const width = Math.max(1, Math.round(view.w * image.width / artW));
    const height = Math.max(1, Math.round(view.h * image.height / artH));
    const topHeight = Math.max(1, Math.round(view.topHeight * image.height / artH));
    const frontHeight = Math.max(1, Math.round(view.frontHeight * image.height / artH));
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < Math.min(height, topHeight + frontHeight); y++) {
        for (let x = 0; x < width; x++) {
            let source = image;
            let sx: number;
            let sy: number;
            let shade = 1;
            if (y < topHeight) {
                const topRows = Math.max(1, Math.round(sourceTop));
                const odd = view.turn % 2 === 1;
                const tx = Math.floor((x + 0.5) * (odd ? topRows : image.width) / width);
                const ty = Math.floor((y + 0.5) * (odd ? image.width : topRows) / topHeight);
                // First sample the turned raster, then invert its exact quarter turn.
                const pixel = [
                    [tx, ty],
                    [ty, topRows - 1 - tx],
                    [image.width - 1 - tx, topRows - 1 - ty],
                    [image.width - 1 - ty, tx],
                ][view.turn];
                [sx, sy] = pixel;
            } else {
                source = view.back ? back : image;
                sx = Math.min(source.width - 1, Math.floor((x + 0.5) * source.width / width));
                sy = view.back
                    ? Math.min(back.height - 1, Math.floor((y - topHeight) * back.height / frontHeight))
                    : Math.min(image.height - 1, Math.floor(sourceTop + (y - topHeight) * (sourceBottom - sourceTop) / frontHeight));
                if (!view.back) shade = 0.8;
            }
            const i = (sy * source.width + sx) * 4;
            const target = (y * width + x) * 4;
            for (let c = 0; c < 3; c++) data[target + c] = Math.round(source.data[i + c] * shade);
            data[target + 3] = source.data[i + 3];
        }
    }
    return { width, height, data };
}

/** Additional top depth, leaving the original source pixels at their native display scale. */
export function floorTopExtension(def: Pick<FurnitureDef, 'floorTop' | 'art' | 'footprint'>, sourceHeight: number): number {
    if (!def.floorTop) return 0;
    const scale = (def.art?.h ?? def.footprint.h * 16) / sourceHeight;
    return Math.max(0, def.footprint.h * 16 - (def.floorTop.y + def.floorTop.h) * scale);
}

/** Insert blanket pixels inside the top, never beyond the headboard or below the feet. */
export function composeFloorTop(def: FurnitureDef, image: RgbaImage): RgbaImage {
    if (!def.floorTop) return image;
    const crop = def.floorTop;
    const artH = def.art?.h ?? def.footprint.h * 16;
    const extra = Math.round(floorTopExtension(def, image.height) * image.height / artH);
    const width = image.width;
    const height = image.height + extra;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        if (y < crop.y || y >= crop.y + extra) {
            const sy = y < crop.y ? y : y - extra;
            data.set(image.data.subarray(sy * width * 4, (sy + 1) * width * 4), y * width * 4);
        } else {
            const sy = crop.y + (y - crop.y) % crop.h;
            const start = (sy * width + crop.x) * 4;
            data.set(image.data.subarray(start, start + crop.w * 4), (y * width + crop.x) * 4);
        }
    }
    return { width, height, data };
}
