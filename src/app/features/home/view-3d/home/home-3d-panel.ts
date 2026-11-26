import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { BOX_INK_MAX } from '../../../../shared/lib/home-draw/box-views';
import type { RgbaImage } from '../../../../shared/lib/wardrobe/wardrobe-art';
import type { Home3dWallDecal } from './home-3d-layout';

/**
 * A wall piece as a lit PANEL with depth (#4720, the wall rows): its front
 * is the picture, standing `panel.depth` proud of the wall face, and its
 * edges run from the front back into the wall, cut from the picture's own
 * border pixels as a box's sides are cut from its art (`home-3d-box.ts`,
 * `box-views.ts`):
 *
 *  - an edge stands on every side of every opaque texel whose neighbor
 *    there is clear (or off the picture), so a wreath's ring, a clock's
 *    round face or a rack's pegs each get their own outline, never the
 *    canvas's rectangle;
 *  - each edge wears the body color nearest it: the first opaque texel
 *    inward that is not outline ink (`BOX_INK_MAX`), as a box's side does,
 *    sampled from the picture itself (its UV held on that texel's centre,
 *    so the crisp sampler reads it exactly and one material draws front
 *    and edges in one call). A run of edges along one line in one color is
 *    one quad;
 *  - every face carries its true normal (the front +z, an edge its own
 *    side), so the key light, a lamp and the shadow map meet the panel as
 *    they meet the wall behind it, and its edges catch the light or turn
 *    from it;
 *  - the edges reach `HOME_3D.wallPanel.embed` on behind the face, inside
 *    the wall's thickness, so no sliver of light shows between panel and
 *    wall at any stop of the stage camera, and nothing lies in the face's
 *    plane to fight it for depth;
 *  - with the wall's occlusion map (`Home3dPanelWall.occlusion`), every
 *    vertex reads it at its own place on the face (`uv1`), so a panel by
 *    the floor or the beam is shaded as the paper round it is.
 *
 * Before its pixels are read (or where they cannot be), the panel is its
 * picture's rectangle with four plain edges (`home3dPanelGeometry` with no
 * image). Three-free apart from the geometry, so a spec reads the cut back.
 */

/** The wall face's occlusion map and where a point of the face lies on it. */
export interface Home3dPanelOcclusion {
    /** The back wall's own `aoMap`, read on uv channel 1, which the wall's geometry carries too. */
    readonly map: THREE.Texture;
    /** The map's (u, v) at world (x, y) on the face. */
    uvAt(x: number, y: number): readonly [number, number];
}

/**
 * What a panel hangs on. `build` is `home3dPanelGeometry`, handed in by
 * whoever draws a wall (the room, the editor's ghost) rather than imported
 * by the shared piece builder, so a view with no wall (the camp) never
 * bundles it. `occlusion` is the wall's shade, where it has one.
 */
export interface Home3dPanelWall {
    readonly build: typeof home3dPanelGeometry;
    readonly occlusion?: Home3dPanelOcclusion | null;
}

/** A texel the GPU keeps under the pieces' `alphaTest` of 0.5 (`box-views.ts`' rule). */
const OPAQUE_ALPHA = 128;

/** How many texels inward an edge looks past outline ink for its body color. */
const INK_REACH = 3;

/** One side of a texel: which way its edge faces, in picture px (x right, y down). */
type Side = 'left' | 'right' | 'top' | 'bottom';

const STEP: Readonly<Record<Side, readonly [number, number]>> = {
    left: [-1, 0],
    right: [1, 0],
    top: [0, -1],
    bottom: [0, 1],
};

/** One edge quad, in picture px: a run along one line, and the texel its color is read from. */
export interface Home3dPanelEdge {
    readonly side: Side;
    /** The line the run lies on: a column boundary for `left`/`right`, a row boundary for `top`/`bottom`. */
    readonly line: number;
    /** The run along that line, `from` to `to` (exclusive), in rows or columns. */
    readonly from: number;
    readonly to: number;
    /** The texel whose color the run wears. */
    readonly texel: { readonly x: number; readonly y: number };
}

function opaqueAt(image: RgbaImage, x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < image.width && y < image.height && image.data[(y * image.width + x) * 4 + 3] >= OPAQUE_ALPHA;
}

function inkAt(image: RgbaImage, x: number, y: number): boolean {
    const i = (y * image.width + x) * 4;
    return Math.max(image.data[i], image.data[i + 1], image.data[i + 2]) <= BOX_INK_MAX;
}

/** The texel an edge on `side` of (x, y) wears: the first opaque, non-ink texel inward, else (x, y) itself. */
function edgeTexel(image: RgbaImage, x: number, y: number, side: Side): { x: number; y: number } {
    const [dx, dy] = STEP[side];
    for (let k = 0; k <= INK_REACH; k++) {
        const tx = x - dx * k;
        const ty = y - dy * k;
        if (!opaqueAt(image, tx, ty)) break;
        if (!inkAt(image, tx, ty)) return { x: tx, y: ty };
    }
    return { x, y };
}

function rgbKey(image: RgbaImage, texel: { x: number; y: number }): number {
    const i = (texel.y * image.width + texel.x) * 4;
    // Alpha past the cut is the same edge to the eye: only the color tells runs apart.
    return (image.data[i] << 16) | (image.data[i + 1] << 8) | image.data[i + 2];
}

/** One texel's edge on a line: the texel it wears and that texel's color. */
interface EdgeTexel {
    readonly texel: { readonly x: number; readonly y: number };
    readonly key: number;
}

/**
 * Walk one line's `count` texels and close a run wherever the edge stops
 * or changes color: `edgeAt` is the edge at step `i`, or null for none.
 */
function runsAlong(count: number, edgeAt: (i: number) => EdgeTexel | null, push: (from: number, to: number, texel: EdgeTexel['texel']) => void): void {
    let from = 0;
    let open: EdgeTexel | null = null;
    for (let i = 0; i <= count; i++) {
        const edge = i < count ? edgeAt(i) : null;
        if (open && (!edge || edge.key !== open.key)) {
            push(from, i, open.texel);
            open = null;
        }
        if (edge && !open) {
            open = edge;
            from = i;
        }
    }
}

/**
 * Every edge of a picture's silhouette (`OPAQUE_ALPHA`), as runs: one per
 * stretch of one line where the edge faces one way and wears one color.
 */
export function home3dPanelEdges(image: RgbaImage): Home3dPanelEdge[] {
    const edges: Home3dPanelEdge[] = [];
    const { width, height } = image;
    const edgeAt = (x: number, y: number, side: Side): EdgeTexel | null => {
        const [dx, dy] = STEP[side];
        if (!opaqueAt(image, x, y) || opaqueAt(image, x + dx, y + dy)) return null;
        const texel = edgeTexel(image, x, y, side);
        return { texel, key: rgbKey(image, texel) };
    };
    for (const side of ['left', 'right'] as const) {
        for (let x = 0; x < width; x++) {
            const line = side === 'left' ? x : x + 1;
            runsAlong(height, y => edgeAt(x, y, side), (from, to, texel) => edges.push({ side, line, from, to, texel }));
        }
    }
    for (const side of ['top', 'bottom'] as const) {
        for (let y = 0; y < height; y++) {
            const line = side === 'top' ? y : y + 1;
            runsAlong(width, x => edgeAt(x, y, side), (from, to, texel) => edges.push({ side, line, from, to, texel }));
        }
    }
    return edges;
}

/** The four edges of a whole rectangle `width` x `height`, plain (they wear the picture's middle). */
function rectangleEdges(width: number, height: number): Home3dPanelEdge[] {
    const middle = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
    return [
        { side: 'left', line: 0, from: 0, to: height, texel: middle },
        { side: 'right', line: width, from: 0, to: height, texel: middle },
        { side: 'top', line: 0, from: 0, to: width, texel: middle },
        { side: 'bottom', line: height, from: 0, to: width, texel: middle },
    ];
}

/**
 * A panel's geometry in its mesh's frame: the mesh at the piece's point
 * (`x`, `y` its centre, `z` its front), `scale.x` -1 when it is flipped.
 * The front is the picture's rectangle at z 0, cut by its alpha; the edges
 * run back to `-(depth + embed)`. With `image` (the picture's pixels in
 * PNG row order, `home3dBoxPixels`), the edges follow its silhouette
 * (`home3dPanelEdges`); without, they are the rectangle's four.
 */
export function home3dPanelGeometry(
    piece: Pick<Home3dWallDecal, 'x' | 'y' | 'w' | 'h' | 'flipX' | 'panel'>,
    image: RgbaImage | null,
    wall: Home3dPanelWall | null = null,
): THREE.BufferGeometry {
    const width = image?.width ?? Math.max(1, Math.round(piece.w / (HOME_3D.cellWorld / 16)));
    const height = image?.height ?? Math.max(1, Math.round(piece.h / (HOME_3D.cellWorld / 16)));
    const edges = image ? home3dPanelEdges(image) : rectangleEdges(width, height);
    const back = -((piece.panel?.depth ?? 0) + HOME_3D.wallPanel.embed);
    const lx = (px: number) => (px / width - 0.5) * piece.w;
    const ly = (py: number) => (0.5 - py / height) * piece.h;

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    /**
     * One quad, wound counter-clockwise seen from its normal's side (a
     * double-sided lit face takes its normal's sign from the winding):
     * `corners` are in that order unless `reversed`.
     */
    const quad = (
        corners: readonly (readonly [number, number, number])[], normal: readonly [number, number, number],
        uv: (i: number) => readonly [number, number], reversed = false,
    ) => {
        const first = positions.length / 3;
        corners.forEach((corner, i) => {
            positions.push(...corner);
            normals.push(...normal);
            uvs.push(...uv(i));
        });
        index.push(...(reversed ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]).map(i => first + i));
    };

    // The front: the whole picture, cut by its alpha (u left to right, v = 1 at the top, as PlaneGeometry lays it).
    const hw = piece.w / 2;
    const hh = piece.h / 2;
    const frontUv = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;
    quad([[-hw, -hh, 0], [hw, -hh, 0], [hw, hh, 0], [-hw, hh, 0]], [0, 0, 1], i => frontUv[i]);

    for (const edge of edges) {
        // The texel's centre: the crisp sampler reads exactly that texel's color all along the edge.
        const at = [(edge.texel.x + 0.5) / width, 1 - (edge.texel.y + 0.5) / height] as const;
        if (edge.side === 'left' || edge.side === 'right') {
            const x = lx(edge.line);
            const top = ly(edge.from);
            const bottom = ly(edge.to);
            // Bottom, top, then back into the wall: counter-clockwise from the left.
            quad([[x, bottom, 0], [x, top, 0], [x, top, back], [x, bottom, back]], [edge.side === 'left' ? -1 : 1, 0, 0], () => at, edge.side === 'right');
        } else {
            const y = ly(edge.line);
            const left = lx(edge.from);
            const right = lx(edge.to);
            // Left, right, then back into the wall: counter-clockwise from above.
            quad([[left, y, 0], [right, y, 0], [right, y, back], [left, y, back]], [0, edge.side === 'top' ? 1 : -1, 0], () => at, edge.side === 'bottom');
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    if (wall?.occlusion) panelOcclusionUvs(geometry, piece, wall.occlusion);
    return geometry;
}

/** Each vertex's place on the wall's occlusion map, as `uv1` (a flipped panel's mesh mirrors x about its centre). */
function panelOcclusionUvs(geometry: THREE.BufferGeometry, piece: Pick<Home3dWallDecal, 'x' | 'y' | 'flipX'>, occlusion: Home3dPanelOcclusion): void {
    const position = geometry.getAttribute('position');
    const uv1 = new Float32Array(position.count * 2);
    for (let k = 0; k < position.count; k++) {
        const local = position.getX(k);
        const [u, v] = occlusion.uvAt(piece.x + (piece.flipX ? -local : local), piece.y + position.getY(k));
        uv1[k * 2] = u;
        uv1[k * 2 + 1] = v;
    }
    geometry.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
}
