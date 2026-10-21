import { lightingCanvas } from '../../../shared/lib/lighting/lighting-textures';
import type { CanvasFactory } from '../../../shared/lib/lighting/lighting-textures';
import { parseSquareDecorManifest } from './square-decor';
import type { SquareDecorManifest } from './square-decor';

/**
 * A stand-in for the operator's decor, for `__pmdTestApi.squareDecorFixture`
 * while the real sheets do not exist yet: a two-frame lamp post and a
 * four-frame flower, ONE placement each, near the square's spawn, and a
 * cloud shadow. The sheets are drawn here and handed over as `data:` URLs,
 * so the probe exercises the whole path (the parser, the loader, the depth
 * bands, the glow and the drift) with nothing on the CDN.
 *
 * The art obeys the contract it stands in for: horizontal strips, binary
 * alpha, a handful of colours, and a soft cloud no darker than 0.35.
 */
export interface SquareDecorFixture {
    readonly manifest: SquareDecorManifest;
    readonly cloudShadowUrl: string;
}

/**
 * World px, drawn 1:1 on whichever square is up: beside the shipped
 * square's spawn (300, 300), and on v3 on the grass west of the guild's
 * plaza, near its spawn (480, 420).
 */
export const FIXTURE_PLACEMENTS = [
    { id: 'fixture-lamp-post', x: 400, y: 440 },
    { id: 'fixture-flower', x: 420, y: 452 },
] as const;

function strip(
    makeCanvas: CanvasFactory,
    frame: [number, number],
    frames: number,
    draw: (ctx: CanvasRenderingContext2D, index: number, left: number) => void,
): string {
    const canvas = makeCanvas(frame[0] * frames, frame[1]);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Decor fixture canvas unavailable');
    for (let index = 0; index < frames; index++) draw(ctx, index, index * frame[0]);
    return canvas.toDataURL('image/png');
}

function cloud(makeCanvas: CanvasFactory, size: number): string {
    const canvas = makeCanvas(size, size);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Decor fixture canvas unavailable');
    const data = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        // A soft blob, tileable because it fades out before every edge.
        const d = Math.hypot((x + 0.5) / size * 2 - 1, (y + 0.5) / size * 2 - 1);
        const alpha = Math.max(0, 1 - d) * 0.35;
        data.data.set([40, 44, 70, Math.round(alpha * 255)], (y * size + x) * 4);
    }
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL('image/png');
}

export function squareDecorFixture(makeCanvas: CanvasFactory = lightingCanvas): SquareDecorFixture {
    const lamp = strip(makeCanvas, [16, 40], 2, (ctx, index, left) => {
        ctx.fillStyle = '#3a3048';
        ctx.fillRect(left + 7, 8, 2, 32);
        ctx.fillRect(left + 4, 38, 8, 2);
        ctx.fillStyle = index === 0 ? '#ffd35c' : '#ffbe3a';
        ctx.fillRect(left + 4, 2, 8, 7);
    });
    const flower = strip(makeCanvas, [16, 16], 4, (ctx, index, left) => {
        const sway = [0, 1, 0, -1][index];
        ctx.fillStyle = '#3f8f3a';
        ctx.fillRect(left + 7, 7, 2, 9);
        ctx.fillStyle = '#e8506a';
        ctx.fillRect(left + 5 + sway, 2, 6, 6);
    });
    const { manifest } = parseSquareDecorManifest({
        cell: 24,
        sprites: [
            { id: 'fixture-lamp-post', sheet: lamp, frame: [16, 40], frames: 2, fps: 2, layer: 'below', anchor: [0.5, 1] },
            { id: 'fixture-flower', sheet: flower, frame: [16, 16], frames: 4, fps: 4, layer: 'below', anchor: [0.5, 1] },
        ],
        placements: FIXTURE_PLACEMENTS,
    });
    if (!manifest) throw new Error('Decor fixture does not parse');
    return { manifest, cloudShadowUrl: cloud(makeCanvas, 128) };
}
