import type { BeamManifest, SheetManifest } from '../app/features/dungeon/lib/sheets/sheet-manifest';

/**
 * Fixture manifests for the flat sheet categories (design doc 30 §3).
 *
 * Shapes are copied from the real `icon/manifest.json` and
 * `beam/manifest.json` on the CDN, trimmed to the cases that matter:
 * a one-row strip, a multi-row sheet, a stretch body (`<tile>×1`), a
 * tiled body (Lightning's 32×128) and the 1×1 placeholders the dump uses
 * to say "this beam has no tail / no head".
 */

export function iconManifestFixture(): SheetManifest {
    return {
        version: '1.0',
        category: 'icon',
        count: 2,
        frame_ms: null,
        sheets: [
            {
                key: 'Arrow_Down_Blue.None',
                name: 'Arrow_Down_Blue',
                suffix: 'None',
                image: 'Arrow_Down_Blue.None.png',
                json: 'Arrow_Down_Blue.None.json',
                width: 176,
                height: 16,
                rows: 1,
                frames_per_row: 11,
                frame_width: 16,
                frame_height: 16,
                row_directions: ['down'],
                flip_hint: false,
            },
            {
                // Not a real icon — a two-row sheet, so the row→direction
                // animation split has something to be wrong about.
                key: 'Sleep.Dir2',
                name: 'Sleep',
                suffix: 'Dir2',
                image: 'Sleep.Dir2.png',
                json: 'Sleep.Dir2.json',
                width: 320,
                height: 64,
                rows: 2,
                frames_per_row: 10,
                frame_width: 32,
                frame_height: 32,
                row_directions: ['down', 'up'],
                flip_hint: false,
            },
        ],
    };
}

export function beamManifestFixture(): BeamManifest {
    return {
        version: '1.0',
        category: 'beam',
        count: 3,
        frame_ms: null,
        beams: [
            {
                key: 'Beam',
                name: 'Beam',
                total_frames: 2,
                frame_ms: null,
                layers: {
                    Head: layer('Beam', 'Head', 64, 32, 2, 32, 32, false),
                    Body: layer('Beam', 'Body', 64, 1, 2, 32, 1, true),
                    Tail: layer('Beam', 'Tail', 84, 42, 2, 42, 42, false),
                },
            },
            {
                // 128-tall bolt: a solid body, tiled rather than stretched.
                key: 'Lightning',
                name: 'Lightning',
                total_frames: 6,
                frame_ms: null,
                layers: {
                    Head: layer('Lightning', 'Head', 192, 32, 6, 32, 32, false),
                    Body: layer('Lightning', 'Body', 192, 128, 6, 32, 128, false),
                    Tail: layer('Lightning', 'Tail', 6, 1, 6, 1, 1, false),
                },
            },
            {
                // Arrival/departure column: head + body, no tail.
                key: 'Column_Blue',
                name: 'Column_Blue',
                total_frames: 14,
                frame_ms: null,
                layers: {
                    Head: layer('Column_Blue', 'Head', 448, 32, 14, 32, 32, false),
                    Body: layer('Column_Blue', 'Body', 448, 1, 14, 32, 1, true),
                    Tail: layer('Column_Blue', 'Tail', 14, 1, 14, 1, 1, false),
                },
            },
        ],
    };
}

function layer(
    beam: string,
    name: string,
    width: number,
    height: number,
    frames: number,
    frameWidth: number,
    frameHeight: number,
    stretch: boolean,
) {
    return {
        image: `${beam}/${name}.png`,
        json: `${beam}/${name}.json`,
        width,
        height,
        frames,
        frame_width: frameWidth,
        frame_height: frameHeight,
        frame_prefix: `${beam}.${name}.None_000_`,
        stretch,
    };
}
