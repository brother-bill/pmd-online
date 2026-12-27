/**
 * Can every room of the walk-in shop be walked into, wherever the day's roll
 * puts it? Each of `ROLLED_ROOMS` is stood in all five places at once, laid
 * out as the stage does it (`stocked`, `clearedShop`), and walked by the
 * furniture's real surfaces, as `PackSet` reads them. The spec
 * (`pack-room-shop-ways.spec.ts`) has the hardest rooms only, by what this
 * writes for it with `--write`: names, places, sizes and outlines, no art.
 *
 * It takes a few minutes, and the server of the packs has to be up.
 *
 * Run: pnpm run check:shop-ways [-- --write] [-- 11,416]   (PMD_PACKS_URL for another server)
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as THREE from 'three';

import { readLooks } from '../src/app/features/home/view-3d/rooms/home-looks.ts';
import { HomeKit } from '../src/app/features/home/view-3d/rooms/home-shell.ts';
import { PackFiles } from '../src/app/features/home/view-3d/rooms/pack-files.ts';
import { IN_THE_WAY, STEPPED_OVER } from '../src/app/features/home/view-3d/rooms/pack-room.ts';
import type { DecorPiece } from '../src/app/features/home/view-3d/rooms/pack-room-decor.ts';
import { needsShape, shapeOf } from '../src/app/features/home/view-3d/rooms/pack-room-footprint.ts';
import { PackPieces, packLayout } from '../src/app/features/home/view-3d/rooms/pack-room-pieces.ts';
import { alongSurface } from '../src/app/features/home/view-3d/rooms/pack-room-set.ts';
import { clearedShop, counterOf, stocked } from '../src/app/features/home/view-3d/rooms/pack-room-shop-stock.ts';
import { HARD_ROOMS, ShopCells, walkShop, type FurnishedRoom } from '../src/app/features/home/view-3d/rooms/pack-room-shop-walk.testing.ts';
import { ROLLED_ROOMS, shopFloor } from '../src/app/features/home/view-3d/rooms/pack-room-wares.ts';

// What the loader of the models asks a browser for. No picture is looked at.
Object.assign(globalThis, { self: globalThis, createImageBitmap: async () => ({ width: 1, height: 1, close: () => undefined }) });

const args = process.argv.slice(2).filter(arg => arg !== '--');
const write = args.includes('--write');
const only = args.find(arg => /^\d/.test(arg))?.split(',').map(Number);
const server = process.env['PMD_PACKS_URL'] ?? 'http://127.0.0.1:8098/';
const files = new PackFiles((url, init) => fetch(String(url).startsWith('blob:') ? String(url) : new URL(String(url).slice(String(url).indexOf('pack/')), server), init));
const looks = readLooks(await (await fetch(new URL('pack/shell/shell.json', server))).json());
const kit = new HomeKit(await files.packed('pack/piece/shell.glb'), new Map(looks.windows.map(window => [window.id, window])));

/** Mark what stands in a body's way of a part of a set. */
function read(root: THREE.Object3D, cells: ShopCells): void {
    root.updateMatrixWorld(true);
    root.traverse(object => {
        const mesh = object as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
        if (!mesh.isMesh) return;
        const shape = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        shape.computeBoundingBox();
        const size = shape.boundingBox!.getSize(new THREE.Vector3());
        if (Math.max(size.x, size.y, size.z) >= STEPPED_OVER && !mesh.material.transparent) alongSurface(shape, 0.07, (x, y, z) => { if (y > IN_THE_WAY.from && y < IN_THE_WAY.to) cells.mark(x, z); });
        shape.dispose();
    });
}

function short(value: number): number {
    return Number(value.toFixed(3));
}

const kept: FurnishedRoom[] = [];
const total = { cases: 0, before: 0, after: 0, pieces: 0, moved: 0, left: 0, ms: 0 };
for (const { file } of ROLLED_ROOMS) {
    if (only ? !only.includes(file) : write && !HARD_ROOMS.includes(file)) continue;
    const [part] = shopFloor([file, file, file, file, file]).parts;
    const [home, stock, keeper] = [part.home!, part.stock!, part.keeper!];
    const pack = new PackPieces([{ part, root: kit.build(home) }]);
    await files.know(pack, [file, keeper.file]);
    const its = stocked(pack, home, stock);
    const till = counterOf(pack, home, keeper)!;
    await files.into(pack, [...its, ...till.pieces]);
    const from = performance.now();
    const cleared = clearedShop(pack, home, stock, its);
    total.ms += performance.now() - from;
    const walked = (pieces: readonly DecorPiece[]): ReturnType<typeof walkShop> => {
        const cells = new ShopCells(home);
        // The set's middle is at 0; its one part is built where the layout has it.
        const [{ root }] = pack.build([...pieces, ...till.pieces]);
        const { x, z } = packLayout([part]).at(part);
        root.position.set(x, 0, z);
        read(root, cells);
        return walkShop(home, cells);
    };
    const [before, after] = [walked(its), walked(cleared)];
    const blocked = (walks: typeof before): typeof before => walks.filter(({ into, onward }) => !into || !onward);
    total.cases += after.length;
    total.before += blocked(before).length;
    total.after += blocked(after).length;
    const stood = new Map(its.map(piece => [piece.id, piece]));
    const own = cleared.filter(({ on }) => on === null);
    total.pieces += its.filter(({ on }) => on === null).length;
    total.moved += own.filter(({ id, x, z, turn }) => { const was = stood.get(id)!; return was.x !== x || was.z !== z || was.turn !== turn; }).length;
    total.left += its.filter(({ on }) => on === null).length - own.length;
    for (const { place, free, reached } of blocked(after)) console.log(`room ${file} at ${place}: ${reached.toFixed(1)} of ${free.toFixed(1)} m2 walked to`);
    if (write) {
        const { room, pieces } = pack.furnished(file)!;
        const heights = new Map(its.map(({ name, y }) => [name, y]));
        const shapes: Record<string, [number, number, string]> = {};
        for (const { name, size } of pieces) {
            const root = needsShape(size) && heights.has(name) ? pack.single(file, name) : null;
            if (!root) continue;
            const { cols, rows, levels } = shapeOf(root, size, heights.get(name)!);
            const runs: [number, number][] = [];
            for (const bits of levels) if (runs.at(-1)?.[1] === bits) runs.at(-1)![0]++; else runs.push([1, bits]);
            shapes[name] = [cols, rows, runs.map(run => run.join('*')).join()];
        }
        kept.push({
            file, room: { minX: short(room.minX), maxX: short(room.maxX), minZ: short(room.minZ), maxZ: short(room.maxZ) }, shapes,
            pieces: pieces.map(piece => ({ ...piece, x: short(piece.x), y: short(piece.y), z: short(piece.z), standoff: short(piece.standoff), size: [short(piece.size[0]), short(piece.size[1]), short(piece.size[2])] as const })),
        });
    }
}
console.log(`${total.cases} rooms in place: ${total.before} blocked as furnished, ${total.after} once cleared. ${total.pieces} pieces: ${total.moved} moved, ${total.left} left out. ${(total.ms / (total.cases / 5)).toFixed(0)} ms a shop.`);
if (write) writeFileSync(join(dirname(fileURLToPath(import.meta.url)), '../src/app/features/home/view-3d/rooms/pack-room-shop-walk.fixture.json'), `[\n${kept.map(room => JSON.stringify(room)).join(',\n')}\n]\n`);
process.exitCode = total.after ? 1 : 0;
