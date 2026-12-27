import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { PackFiles } from './pack-files';
import { PackPieces, yardGround } from './pack-room-pieces';
import { NATURE_FILE, yardSet } from './pack-yard';

/** A flat triangle a unit across, as `split-pieces.mjs` writes one: `q` undoes its scale, and `paint` names its material. */
function triangle(name: string, { extras = {}, material = {}, scale = 1 }: { extras?: object; material?: object; scale?: number } = {}): string {
    const position = new Float32Array([-1, 0, 0, 1, 0, 0, 0, 1, 0]);
    return JSON.stringify({
        asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name, extras }],
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0, extras: { q: [scale, 5, 1, 0] } }] }],
        materials: [{ name: 'wood', ...material }],
        accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [-1, 0, 0], max: [1, 1, 0] }],
        bufferViews: [{ buffer: 0, byteLength: 36 }], buffers: [{ byteLength: 36, uri: `data:application/octet-stream;base64,${Buffer.from(position.buffer).toString('base64')}` }],
    });
}

/** The same triangle some times over, under one node. */
function roomOf(names: readonly string[]): string {
    const one = JSON.parse(triangle('room'));
    return JSON.stringify({ ...one, nodes: [{ name: 'room', children: names.map((_, i) => i + 1) }, ...names.map(name => ({ name, mesh: 0 }))] });
}

const FACTS = {
    floorY: 0.4, room: { minX: -2, maxX: 2, minZ: -4, maxZ: 4 },
    pieces: { R7_Sofa_1: { anchor: [5, 0.6, 0], size: [4, 2, 0], standoff: 0.5, faces: 90 }, R7_Lamp_1: { anchor: [0, 2, 0], size: [1, 1, 1], standoff: 0.1, mount: 'wall', on: 'R7_Sofa_1' }, R7_Book: { anchor: [0, 0, 0], size: [1, 1, 1] }, R7_Book_2: { anchor: [0, 0, 0], size: [1, 1, 1] } },
};

function start() {
    const files: Record<string, string> = {
        '7.json': JSON.stringify(FACTS), '7/R7_Sofa_1.glb': triangle('R7_Sofa_1', { scale: 2, material: { extras: { paint: 'wood-1' } } }), '7/R7_Lamp_1.glb': triangle('R7_Lamp_1', { material: { extras: { paint: 'wood-1' } } }),
        '7/room.glb': roomOf(['R7_Sofa_1', 'R7_Lamp_1']), '7/R7_Book.glb': triangle('R7_Book'), '7/R7_Book_2.glb': triangle('R7_Book_2'),
        'paint/wood-1.glb': triangle('paint', { material: { pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } } }), 'nature/oak.glb': triangle('oak', { extras: { box: [-3, 0, -1, 1, 6, 3] } }),
    };
    const request = vi.fn(async (url: string) => {
        const body = files[url.slice(url.indexOf('pack/piece/') + 11)];
        return body ? new Response(body) : new Response('', { status: 404 });
    });
    const [part] = yardSet({ w: 7, d: 7, taken: [] }).parts;
    return { request, files: new PackFiles(request as unknown as typeof fetch), pack: new PackPieces([{ part, root: yardGround(part.yard!) }]), asked: () => request.mock.calls.map(([url]) => url.slice(url.indexOf('pack/piece/') + 11)) };
}

describe('the packs’ files', () => {
    it('bring a piece by itself, as large as it is and painted, and know how its room held it up', async () => {
        const { files, pack, asked } = start();
        await files.into(pack, [{ file: 7, name: 'R7_Sofa' }]);
        expect(asked().sort()).toEqual(['7.json', '7/R7_Sofa_1.glb', 'paint/wood-1.glb']);
        expect(pack.ways({ file: 7, name: 'R7_Sofa' })).toEqual({ mount: 'stand', faces: 90, standoff: 0.5, high: 0.6 });
        const [{ root }] = pack.build([{ id: 'a', file: 7, name: 'R7_Sofa', x: 1, y: 0, z: 2, turn: 0, on: null }]);
        const sofa = root.children.find(({ name }) => name === 'R7_Sofa_1') as THREE.Mesh;
        const box = new THREE.Box3().setFromObject(sofa, true);
        expect(box.max.x - box.min.x).toBeCloseTo(4);
        expect((sofa.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff0000);
    });

    it('ask for a room’s facts and for a paint once, and say how the whole room stood without its models', async () => {
        const { files, pack, asked } = start();
        await files.know(pack, [7, 7, 8]);
        expect(asked().sort()).toEqual(['7.json', '8.json']);
        expect(pack.furnished(8)).toBeNull();
        expect(pack.furnished(7)?.room).toEqual(FACTS.room);
        expect(pack.furnished(7)?.pieces.map(({ name, on, mount }) => [name, on, mount])).toEqual([['R7_Sofa_1', null, 'stand'], ['R7_Lamp_1', 'R7_Sofa_1', 'wall'], ['R7_Book', null, 'stand'], ['R7_Book_2', null, 'stand']]);
        expect(pack.has(7, 'R7_Sofa_1')).toBe(false);
        await files.into(pack, [{ file: 7, name: 'R7_Sofa_1' }, { file: 7, name: 'R7_Lamp_1' }, { file: 7, name: 'R7_Nothing_1' }]);
        expect(asked().filter(url => url !== '8.json').sort()).toEqual(['7.json', '7/R7_Lamp_1.glb', '7/R7_Sofa_1.glb', 'paint/wood-1.glb']);
        expect(pack.has(7, 'R7_Lamp_1')).toBe(true);
    });

    it('stand a thinned tree where the whole one stood, and ask again for what did not come', async () => {
        const { files, pack, request } = start();
        request.mockImplementationOnce(async () => new Response('', { status: 503 }));
        await files.into(pack, [{ file: NATURE_FILE, name: 'oak' }]);
        expect(pack.has(NATURE_FILE, 'oak')).toBe(false);
        await files.into(pack, [{ file: NATURE_FILE, name: 'oak' }]);
        expect(pack.bulk({ file: NATURE_FILE, name: 'oak' })).toBe(4 * 6 * 4);
    });

    it('do not take a piece for another whose name is the start of its own', async () => {
        const { files, pack } = start();
        await files.into(pack, [{ file: 7, name: 'R7_Book' }]);
        expect(pack.has(7, 'R7_Book_2')).toBe(false);
        await files.into(pack, [{ file: 7, name: 'R7_Book_2' }]);
        expect(pack.nameIn(7, 'R7_Book_2')).toBe('R7_Book_2');
    });

    it('bring a whole room with how its pieces stood, whatever its packed shapes say', async () => {
        const { files, asked } = start();
        const { root, facts } = await files.ofRoom(7);
        expect(asked().sort()).toEqual(['7.json', '7/room.glb']);
        const { first } = new PackPieces([{ part: { file: 7, col: 0, row: 0 }, root }], [facts]);
        expect(first.map(({ name, y, on }) => [name, y, on])).toEqual([['R7_Sofa_1', 0.6, null], ['R7_Lamp_1', 2, '0.0/R7_Sofa_1']]);
    });

    it('let go of a piece that nothing needs, and keep the rest of its room', async () => {
        const { files, pack } = start();
        await files.into(pack, [{ file: 7, name: 'R7_Sofa_1' }, { file: 7, name: 'R7_Lamp_1' }]);
        expect(pack.letGo([{ file: 7, name: 'R7_Sofa' }]).map(({ name }) => name)).toEqual(['R7_Lamp_1']);
        expect([pack.has(7, 'R7_Sofa_1'), pack.has(7, 'R7_Lamp_1')]).toEqual([true, false]);
    });
});
