import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { FURNITURE_REGISTRY, furnitureAnimation, type FurnitureDef } from '../../../../shared/config/furniture-registry';
import { roomModelId } from '../../../../shared/config/model-registry';
import { animatedObject } from '../../../../shared/config/animated-objects.config';
import type { PlacedItem, RoomLayout } from '../../../../shared/lib/home-layout/placement';
import { disposeObject } from '../../../../shared/lib/three/dispose-object';
import { cellPhase } from '../../../dungeon/lib/sheets/animated-prop';
import { camp3dPieceModelId } from '../../lib/camp-model-ids';
import type { Home3dArt, Home3dImageArt } from './home-3d-art';
import { home3dFurnitureArt } from './home-3d-art';
import { home3dPiece, type Home3dPiece } from './home-3d-layout';
import { home3dPieceMesh } from './home-3d-room';
import { Home3dDecalSampling } from './home-3d-decal';
import type { WalkEffectFrame } from '../../services/walk-frame';
import { Home3dStrips, home3dStripFrame, home3dStripFrameArt, home3dUsedStrips, type Home3dStripPlay, type Home3dStripUse } from './home-3d-strip';

/**
 * Animated furniture in the 3D views (gap 14 of the 2026-11-18 parity
 * audit). The example row is picked from the registry when the spec runs,
 * never named: an animated strip with a rate, no model in either view, and
 * drawn as a card or a decal. Two specs broke `main` on 2026-11-18 by
 * naming a row that later got a model.
 */

/** An animated row that stands as its picture in both views, from the live registry. */
function animatedRowWithoutModel(): FurnitureDef {
    const row = Object.values(FURNITURE_REGISTRY).find(def => {
        // A strip played by use (the diary) holds frame 0 on the clock: not this row.
        if (!furnitureAnimation(def) || furnitureAnimation(def)?.onUse || def.placeholder || roomModelId(def.id)) return false;
        const placed: PlacedItem = { instanceId: 'probe', furnitureId: def.id, x: 1, y: 1, rot: 0, layer: def.layer };
        if (camp3dPieceModelId(placed, null)) return false;
        const kind = home3dPiece({ id: 'main', w: 8, h: 8, placed: [placed] }, placed)?.kind;
        return kind === 'card' || kind === 'floor' || kind === 'wall';
    });
    if (!row) throw new Error('the registry has no animated row drawn as its own picture');
    return row;
}

const PLAY: Home3dStripPlay = { fps: 10, loop: true, phase: 0 };

describe('home3dStripFrame: the 2D prop\'s timing (`playAnimatedProp`)', () => {
    it('steps a frame every 1/fps and loops', () => {
        expect(home3dStripFrame(0, 4, PLAY, false)).toBe(0);
        expect(home3dStripFrame(150, 4, PLAY, false)).toBe(1);
        expect(home3dStripFrame(350, 4, PLAY, false)).toBe(3);
        expect(home3dStripFrame(450, 4, PLAY, false)).toBe(0);
    });

    it('holds frame 0 for the phase in whole frames first, so a bed does not sway in lockstep', () => {
        const late = { ...PLAY, phase: 2 };
        expect(home3dStripFrame(150, 4, late, false)).toBe(0);
        expect(home3dStripFrame(350, 4, late, false)).toBe(1);
        // A phase past the strip wraps, a negative one too, as 2D's modulo does.
        expect(home3dStripFrame(350, 4, { ...PLAY, phase: 6 }, false)).toBe(1);
        expect(home3dStripFrame(350, 4, { ...PLAY, phase: -2 }, false)).toBe(1);
    });

    it('plays a one-shot strip once and holds its last frame', () => {
        expect(home3dStripFrame(10_000, 4, { ...PLAY, loop: false }, false)).toBe(3);
    });

    it('holds frame 0 under Reduce Motion, for one frame, and with no rate', () => {
        expect(home3dStripFrame(350, 4, PLAY, true)).toBe(0);
        expect(home3dStripFrame(350, 1, PLAY, false)).toBe(0);
        expect(home3dStripFrame(350, 4, { ...PLAY, fps: 0 }, false)).toBe(0);
        expect(home3dStripFrame(Number.NaN, 4, PLAY, false)).toBe(0);
    });

    it('cuts frame n by moving the frame-0 rectangle along row 0', () => {
        const art: Home3dImageArt = { kind: 'image', image: 'objects/strip.png', region: { x: 0, y: 0, w: 32, h: 24 }, stripFrames: 4 };
        expect(home3dStripFrameArt(art, 3).region).toEqual({ x: 96, y: 0, w: 32, h: 24 });
        expect(art.region!.x).toBe(0);
    });
});

describe('Home3dStrips', () => {
    function piece(frames = 3, held?: () => boolean) {
        const group = new THREE.Group();
        const mesh = new THREE.Mesh();
        group.add(mesh);
        const material = new THREE.MeshLambertMaterial();
        const first = new THREE.Texture();
        material.map = first;
        const cut = new Map<number, THREE.Texture>();
        const load = vi.fn(async (art: Home3dImageArt) => {
            const texture = new THREE.Texture();
            cut.set(art.region!.x / 16, texture);
            return texture;
        });
        const art: Home3dImageArt = { kind: 'image', image: 'objects/strip.png', region: { x: 0, y: 0, w: 16, h: 16 }, stripFrames: frames };
        return { group, mesh, material, first, cut, load, entry: { mesh, material, art, frames, play: PLAY, load, ...(held ? { held } : {}) } };
    }

    it('cuts every other frame once, then swaps the map on the view\'s clock from the first step', async () => {
        const strips = new Home3dStrips();
        const one = piece();
        strips.add(one.entry);
        expect(one.load).toHaveBeenCalledTimes(2);
        await Promise.resolve();
        strips.step(1_000, false);
        expect(one.material.map).toBe(one.first);
        strips.step(1_150, false);
        expect(one.material.map).toBe(one.cut.get(1));
        strips.step(1_250, false);
        expect(one.material.map).toBe(one.cut.get(2));
        strips.step(1_350, false);
        expect(one.material.map).toBe(one.first);
    });

    it('holds frame one under Reduce Motion and while the piece is held (a seed, a wilt)', async () => {
        const strips = new Home3dStrips();
        let still = true;
        const one = piece(3, () => still);
        strips.add(one.entry);
        await Promise.resolve();
        strips.step(0, false);
        strips.step(150, false);
        expect(one.material.map).toBe(one.first);
        still = false;
        strips.step(150, true);
        expect(one.material.map).toBe(one.first);
        strips.step(150, false);
        expect(one.material.map).toBe(one.cut.get(1));
    });

    it('keeps the last frame while the next is still being cut, skips a piece out of the scene, and lets go on remove', () => {
        const strips = new Home3dStrips();
        const one = piece();
        const remove = strips.add(one.entry);
        strips.step(0, false);
        strips.step(150, false);
        expect(one.material.map).toBe(one.first);
        expect(strips.size).toBe(1);
        one.group.remove(one.mesh);
        strips.step(250, false);
        expect(one.material.map).toBe(one.first);
        remove();
        expect(strips.size).toBe(0);
    });

    it('takes no one-frame strip', () => {
        const strips = new Home3dStrips();
        strips.add(piece(1).entry);
        expect(strips.size).toBe(0);
    });

    it('runs a used strip (the diary) only on its run: forward open, held, then backward shut', async () => {
        const strips = new Home3dStrips();
        const one = piece(4);
        strips.add({ ...one.entry, play: { fps: 10, loop: false, phase: 0, onUse: true }, key: 'diary-1' });
        await Promise.resolve();
        // No run: the clock alone never opens it.
        strips.step(0, false);
        strips.step(5_000, false);
        expect(one.material.map).toBe(one.first);
        const used = new Map<string, Home3dStripUse>([['diary-1', { motion: 'open', startedMs: 5_000 }]]);
        strips.step(5_150, false, used);
        expect(one.material.map).toBe(one.cut.get(1));
        strips.step(9_000, false, used);
        expect(one.material.map).toBe(one.cut.get(3));
        used.set('diary-1', { motion: 'close', startedMs: 9_000 });
        strips.step(9_150, false, used);
        expect(one.material.map).toBe(one.cut.get(2));
        strips.step(9_400, false, used);
        expect(one.material.map).toBe(one.first);
        // Another piece's run moves nothing here.
        strips.step(9_500, false, new Map([['other', { motion: 'open', startedMs: 0 }]]));
        expect(one.material.map).toBe(one.first);
    });

    it('snaps a used strip to where its run ends under Reduce Motion', async () => {
        const strips = new Home3dStrips();
        const one = piece(4);
        strips.add({ ...one.entry, play: { fps: 10, loop: false, phase: 0, onUse: true }, key: 'diary-1' });
        await Promise.resolve();
        strips.step(0, true, new Map([['diary-1', { motion: 'open', startedMs: 0 }]]));
        expect(one.material.map).toBe(one.cut.get(3));
        strips.step(1, true, new Map([['diary-1', { motion: 'close', startedMs: 1 }]]));
        expect(one.material.map).toBe(one.first);
    });
});

describe('home3dUsedStrips: the frame\'s opening and closing effects', () => {
    const effect = (id: number, kind: WalkEffectFrame['kind'], instanceId?: string): WalkEffectFrame =>
        ({ id, kind, x: 0, y: 0, startedMs: id * 100, ...(instanceId ? { instanceId } : {}) });

    it('maps each opening and closing piece to its run, and nothing else', () => {
        const out = new Map<string, Home3dStripUse>([['stale', { motion: 'open', startedMs: 0 }]]);
        home3dUsedStrips([
            effect(1, 'ring', 'bell-1'),
            effect(2, 'opening', 'diary-1'),
            effect(3, 'closing', 'diary-2'),
            effect(4, 'opening'),
        ], out);
        expect([...out]).toEqual([
            ['diary-1', { motion: 'open', startedMs: 200 }],
            ['diary-2', { motion: 'close', startedMs: 300 }],
        ]);
        expect(home3dUsedStrips(undefined, out).size).toBe(0);
    });

    it('holds a used row\'s piece on frame 0 in the plain frame rule, and marks it on the piece', () => {
        expect(home3dStripFrame(10_000, 4, { fps: 8, loop: false, phase: 0, onUse: true }, false)).toBe(0);
        const diary = FURNITURE_REGISTRY['diary_purple']!;
        const placed: PlacedItem = { instanceId: 'diary-1', furnitureId: diary.id, x: 2, y: 3, rot: 0, layer: 'surface' };
        const host: PlacedItem = { instanceId: 'desk-1', furnitureId: 'desk_study', x: 2, y: 3, rot: 0, layer: 'object' };
        const piece3d = home3dPiece({ id: 'main', w: 8, h: 8, placed: [host, placed] }, placed);
        expect(piece3d?.strip).toEqual({ fps: 8, loop: false, phase: cellPhase(2, 3), onUse: true });
    });
});

describe('animated furniture in a 3D view (gap 14)', () => {
    it('carries its row\'s rate and its cell\'s phase on the piece, as the 2D prop plays it', () => {
        const def = animatedRowWithoutModel();
        const placed: PlacedItem = { instanceId: 'bed-1', furnitureId: def.id, x: 2, y: 3, rot: 0, layer: def.layer };
        const room: RoomLayout = { id: 'main', w: 8, h: 8, placed: [placed] };
        const spec = animatedObject(def.baseTexture)!;
        expect(home3dPiece(room, placed)!.strip).toEqual({ fps: spec.fps, loop: spec.loop, phase: cellPhase(2, 3) });
    });

    it('a still row carries no strip', () => {
        const still = Object.values(FURNITURE_REGISTRY).find(def => !def.animated && !def.placeholder && def.layer === 'object')!;
        const placed: PlacedItem = { instanceId: 'still-1', furnitureId: still.id, x: 1, y: 1, rot: 0, layer: still.layer };
        expect(home3dPiece({ id: 'main', w: 8, h: 8, placed: [placed] }, placed)!.strip).toBeUndefined();
    });

    it('plays its strip on its mesh once its picture is in, and stops when the mesh is freed', async () => {
        const def = animatedRowWithoutModel();
        const placed: PlacedItem = { instanceId: 'bed-2', furnitureId: def.id, x: 1, y: 1, rot: 0, layer: def.layer };
        const piece = home3dPiece({ id: 'main', w: 8, h: 8, placed: [placed] }, placed) as Home3dPiece;
        // A flower row: a floor piece, so its frames are sampled as its ground is (#4720).
        expect(piece.kind).toBe('floor');
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => ({
            image: 'strip.png', frame_width: 16, frame_height: 16, rows: 1, frames_per_row: 4,
        }))!;
        const textures = new Map<number, THREE.Texture>();
        const load = vi.fn(async (asked: Home3dArt) => {
            const x = asked.kind === 'image' ? asked.region?.x ?? 0 : 0;
            const texture = textures.get(x) ?? new THREE.Texture();
            textures.set(x, texture);
            return texture;
        });
        const strips = new Home3dStrips();
        const sampling = new Home3dDecalSampling();
        const group = new THREE.Group();
        const mesh = home3dPieceMesh(piece, art, { load }, () => true, { lit: true, strips, sampling });
        group.add(mesh);
        await vi.waitFor(() => expect(strips.size).toBe(1));
        // Every frame cut and sampled: a floor piece's frames are its own copies (#4720), one a frame.
        await vi.waitFor(() => expect(sampling.size).toBe(4));
        const material = mesh.material as THREE.MeshLambertMaterial;
        const spec = animatedObject(def.baseTexture)!;
        const phaseMs = (cellPhase(1, 1) % 4) * (1000 / spec.fps);
        strips.step(0, false);
        // The copy shares its picture with the registry's frame; only the sampling is its own.
        expect(material.map!.source).toBe(textures.get(0)!.source);
        expect(material.map).not.toBe(textures.get(0));
        strips.step(phaseMs + 1500 / spec.fps, false);
        expect(material.map!.source).toBe(textures.get(16)!.source);
        disposeObject(mesh);
        expect(strips.size).toBe(0);
        // …and its copies go with it; the registry's frames stay.
        expect(sampling.size).toBe(0);
    });

    it('stands on frame one without a strip player (the editor cursor\'s ghost)', async () => {
        const def = animatedRowWithoutModel();
        const placed: PlacedItem = { instanceId: 'bed-3', furnitureId: def.id, x: 1, y: 1, rot: 0, layer: def.layer };
        const piece = home3dPiece({ id: 'main', w: 8, h: 8, placed: [placed] }, placed) as Home3dPiece;
        const art = home3dFurnitureArt(piece.sheet, piece.animated, () => ({
            image: 'strip.png', frame_width: 16, frame_height: 16, rows: 1, frames_per_row: 4,
        }))!;
        const load = vi.fn(async () => new THREE.Texture());
        const mesh = home3dPieceMesh(piece, art, { load }, () => true);
        await vi.waitFor(() => expect((mesh.material as THREE.MeshBasicMaterial).map).not.toBeNull());
        expect(load).toHaveBeenCalledOnce();
        disposeObject(mesh);
    });
});
