/** Offline collision authoring. White mask pixels (or HSL matches) are walkable.
 * Usage: author:zone-collision <slug> --painting <png> --mask <png>
 *   or --hsl <hue-min,hue-max,saturation-min,lightness-min,lightness-max>
 * Defaults: public/feature/zone/<slug>.png → public/maps/zone-<slug>.json.
 * --image sets the CDN-relative painting path; --overlay writes a before/after SVG.
 * HSL is a seed for manual review, not a guarantee that doors are reachable.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../src/app/shared/lib/wardrobe/wardrobe-art.ts';
import { extractWaterMask, type PixelBuffer, type WaterMaskSpec } from '../src/app/features/town/scenes/district/district-water-mask.ts';
import { readDistrictMap, type MapRect, type TiledMapJson } from '../src/app/features/town/scenes/district/district-map.ts';

const GRID = 8;

export function walkablePixels(image: PixelBuffer, hsl?: WaterMaskSpec): Uint8Array {
    if (image.data.length !== image.width * image.height * 4) throw new Error('Invalid RGBA buffer');
    const pixels = hsl ? extractWaterMask(image, hsl).data : new Uint8Array(image.width * image.height);
    for (let p = 0; p < pixels.length; p++) {
        const i = p * 4;
        if (!hsl) pixels[p] = Number(image.data[i] >= 128 && image.data[i + 1] >= 128 && image.data[i + 2] >= 128);
        if (image.data[i + 3] !== 255) pixels[p] = 0;
    }
    return pixels;
}

/** Horizontal blocked runs merge vertically only when their extents match.
 * Conservative coverage: every pixel in an 8px cell must be walkable.
 */
export function mergeObstacles(width: number, height: number, walkable: Uint8Array): MapRect[] {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 ||
        walkable.length !== width * height) {
        throw new Error('Painting dimensions must be positive integers and match the mask');
    }
    const rects: MapRect[] = [];
    let previous = new Map<string, MapRect>();
    for (let y = 0; y < height; y += GRID) {
        const blocked: boolean[] = [];
        for (let x = 0; x < width; x += GRID) {
            let solid = false;
            for (let dy = 0; dy < Math.min(GRID, height - y); dy++) {
                for (let dx = 0; dx < Math.min(GRID, width - x); dx++) {
                    if (!walkable[(y + dy) * width + x + dx]) solid = true;
                }
            }
            blocked.push(solid);
        }
        const next = new Map<string, MapRect>();
        for (let cell = 0; cell < blocked.length;) {
            if (!blocked[cell]) { cell++; continue; }
            const start = cell;
            while (blocked[cell]) cell++;
            const x = start * GRID;
            const w = Math.min(cell * GRID, width) - x;
            const key = `${x}:${w}`;
            const old = previous.get(key);
            const rect = old ?? { x, y, w, h: 0 };
            rect.h += Math.min(GRID, height - y);
            if (!old) rects.push(rect);
            next.set(key, rect);
        }
        previous = next;
    }
    return rects;
}

type AuthoredMap = TiledMapJson & { nextobjectid?: number; nextlayerid?: number };

export function authorMap(width: number, height: number, image: string, walkable: Uint8Array, existing?: AuthoredMap): AuthoredMap {
    const rects = mergeObstacles(width, height, walkable);
    if (existing && (existing.width * existing.tilewidth !== width || existing.height * existing.tileheight !== height)) {
        throw new Error('Painting dimensions changed; migrate hand-authored coordinates before re-running');
    }
    // Tiled's grid is metadata; collision rectangles still use native pixels.
    // A 1px metadata grid preserves odd-sized captures without padding art.
    const mapGrid = width % GRID || height % GRID ? 1 : GRID;
    const map = existing ? structuredClone(existing) : {
        type: 'map', version: '1.10', tiledversion: '1.10.2', orientation: 'orthogonal',
        renderorder: 'right-down', infinite: false, tilesets: [],
        width: width / mapGrid, height: height / mapGrid, tilewidth: mapGrid, tileheight: mapGrid,
        layers: [
            { id: 1, type: 'imagelayer', name: 'Below Player', image, visible: true, opacity: 1, x: 0, y: 0 },
            { id: 2, type: 'objectgroup', name: 'obstacles', objects: [] },
            { id: 3, type: 'objectgroup', name: 'Stations', objects: [] },
            { id: 4, type: 'objectgroup', name: 'Exits', objects: [] },
        ],
    };
    const retained = map.layers.filter(layer => layer.name !== 'obstacles');
    let objectId = Math.max(0, ...retained.flatMap(layer => (layer.objects ?? []).map(object =>
        (object as { id?: number }).id ?? 0))) + 1;
    const objects = rects.map(rect => ({ id: objectId++, name: '', type: '', x: rect.x, y: rect.y,
        width: rect.w, height: rect.h, rotation: 0, visible: true }));
    let found = false;
    map.layers = map.layers.map(layer => {
        if (layer.name !== 'obstacles') return layer;
        if (found) throw new Error('Multiple obstacles layers');
        found = true;
        return { ...layer, type: 'objectgroup', objects };
    });
    const layerId = Math.max(0, ...map.layers.map(layer => (layer as { id?: number }).id ?? 0)) + 1;
    if (!found) map.layers.push({ id: layerId, name: 'obstacles', type: 'objectgroup', objects } as typeof map.layers[number]);
    return { ...map, nextobjectid: objectId, nextlayerid: found ? layerId : layerId + 1 };
}

/** Self-contained review artifact: original collision beside regenerated collision. */
export function overlaySvg(png: Uint8Array, map: TiledMapJson, before?: TiledMapJson): string {
    const data = readDistrictMap(map);
    const escape = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
    const panel = (title: string, colliders: ReturnType<typeof readDistrictMap>['colliders'], offset: number) =>
        `<g transform="translate(${offset},32)"><image width="${data.widthPx}" height="${data.heightPx}" href="data:image/png;base64,${Buffer.from(png).toString('base64')}"/>` +
        colliders.map(c => c.kind === 'rect'
            ? `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}"/>`
            : `<circle cx="${c.cx}" cy="${c.cy}" r="${c.r}"/>`).join('') +
        `<text x="4" y="-10" fill="white" stroke="none">${escape(title)}</text></g>`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${data.widthPx * 2 + 16}" height="${data.heightPx + 32}" style="background:#222" fill="#ff3344" fill-opacity="0.25" stroke="#ff3344" stroke-width="1">` +
        panel('Before', before ? readDistrictMap(before).colliders : [], 0) +
        panel('After', data.colliders, data.widthPx + 16) + '</svg>';
}

export function run(args: string[]): void {
    const [slug, ...flags] = args;
    if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('Supply a lowercase zone slug');
    const options = new Map<string, string>();
    for (let i = 0; i < flags.length; i += 2) {
        if (!['--painting', '--mask', '--hsl', '--image', '--output', '--overlay'].includes(flags[i]) ||
            !flags[i + 1] || options.has(flags[i])) throw new Error(`Invalid option: ${flags[i]}`);
        options.set(flags[i], flags[i + 1]);
    }
    if (options.has('--mask') === options.has('--hsl')) throw new Error('Supply exactly one of --mask or --hsl');
    const imagePath = options.get('--image') ?? `feature/zone/${slug}.png`;
    const paintingPath = options.get('--painting') ?? resolve('public', imagePath);
    const png = readFileSync(paintingPath);
    const decode = (bytes: Uint8Array) => decodePng(bytes, data => new Uint8Array(inflateSync(data)));
    const painting = decode(png);
    let source: PixelBuffer = painting;
    let hsl: WaterMaskSpec | undefined;
    if (options.has('--mask')) {
        source = decode(readFileSync(options.get('--mask')!));
        if (source.width !== painting.width || source.height !== painting.height) throw new Error('Mask and painting dimensions must match');
    } else {
        const values = options.get('--hsl')!.split(',').map(Number);
        if (values.length !== 5 || values.some(v => !Number.isFinite(v)) ||
            values[0] < 0 || values[1] > 360 || values[0] > values[1] ||
            values[2] < 0 || values[2] > 1 || values[3] < 0 || values[4] > 1 || values[3] > values[4]) {
            throw new Error('HSL needs hue min/max (0…360), saturation floor and lightness min/max (0…1)');
        }
        hsl = { hue: [values[0], values[1]], minSaturation: values[2], minLightness: values[3], maxLightness: values[4], erode: 0, minRegionPx: 1 };
    }
    const output = options.get('--output') ?? resolve('public/maps', `zone-${slug}.json`);
    const existing = existsSync(output) ? JSON.parse(readFileSync(output, 'utf8')) as AuthoredMap : undefined;
    const map = authorMap(painting.width, painting.height, imagePath, walkablePixels(source, hsl), existing);
    const overlay = options.get('--overlay');
    if (overlay) { mkdirSync(dirname(overlay), { recursive: true }); writeFileSync(overlay, overlaySvg(png, map, existing)); }
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(map, null, 2) + '\n');
    console.log(`${output}: ${readDistrictMap(map).colliders.length} rectangles; review collision and author Stations/Exits by hand`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
    try { run(process.argv.slice(2)); }
    catch (error) { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; }
}
