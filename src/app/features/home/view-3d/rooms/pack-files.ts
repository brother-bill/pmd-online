import * as THREE from 'three';

import { createGltfParser, type ModelParser } from '../../../../shared/lib/three/model-parser';
import { namesFor, type DecorPiece } from './pack-room-decor';
import { readRoomFacts, type RoomFacts } from './pack-room-facts';
import type { PackPieces } from './pack-room-pieces';
import { NATURE_FILE, PACK_PIECE_URL, pieceUrl } from './pack-yard';

type Wanted = Pick<DecorPiece, 'file' | 'name'>;

/**
 * Reads the packs' files. A piece is a small file of its own, its room's
 * facts and its pictures files that it shares; a whole room is read only to
 * be looked at as the pack arranged it.
 */
export class PackFiles {
    private parser: Promise<ModelParser> | null = null;
    private readonly facts = new Map<number, Promise<RoomFacts>>();
    private readonly paints = new Map<string, Promise<THREE.Material>>();

    constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init)) {}

    /** A whole room as the pack arranged it, and its facts. */
    async ofRoom(file: number): Promise<{ readonly root: THREE.Object3D; readonly facts: RoomFacts }> {
        const [facts, { children: [room] }] = await Promise.all([this.factsOf(file), this.packed(`${PACK_PIECE_URL}${file}/room.glb`)]);
        if (!room) throw new Error(`Room_${file}: nothing in it`);
        room.removeFromParent();
        return { root: room, facts };
    }

    /** Tell where some rooms' pieces stood. A room that does not answer is left out. */
    async know(pack: PackPieces, files: Iterable<number>): Promise<void> {
        await Promise.allSettled([...new Set(files)].filter(file => !pack.knows(file)).map(async file => pack.addFacts(await this.factsOf(file))));
    }

    /** Bring some pieces to where they are kept; one that does not come is left out. */
    async into(pack: PackPieces, pieces: Iterable<Wanted>): Promise<void> {
        const wanted = new Map([...pieces].map(piece => [`${piece.file}/${piece.name}`, piece]));
        await Promise.allSettled([...wanted.values()].map(piece => this.bring(pack, piece)));
    }

    /** Bring one piece, which throws when it does not come. */
    async bring(pack: PackPieces, { file, name }: Wanted): Promise<void> {
        if (pack.has(file, name)) return;
        if (file === NATURE_FILE) {
            pack.addModel(name, await this.packed(pieceUrl(file, name)));
            return;
        }
        const facts = await this.factsOf(file);
        pack.addFacts(facts);
        const known = namesFor(name).find(each => facts.pieces.has(each));
        if (known === undefined) throw new Error(`Room_${file}: no ${name}`);
        if (!pack.has(file, known)) pack.addPiece(file, known, await this.packed(pieceUrl(file, known)));
    }

    async load(url: string): Promise<THREE.Object3D> {
        const response = await this.fetched(url);
        const body = await response.arrayBuffer();
        this.parser ??= createGltfParser();
        const parser = await this.parser;
        // A file that will not parse is a failed file, whatever the parser threw.
        return parser.parse(body, url.slice(0, url.lastIndexOf('/') + 1)).catch((error: unknown) => {
            throw new Error(url.slice(url.lastIndexOf('/') + 1), { cause: error });
        });
    }

    /** A file of `split-pieces.mjs`, its shapes at their own size again and painted. */
    async packed(url: string): Promise<THREE.Object3D> {
        const root = await this.load(url);
        const sized = new Set<THREE.BufferGeometry>();
        const dressing: Promise<void>[] = [];
        root.traverse(object => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            const { geometry } = mesh;
            const packed = geometry.userData['q'] as readonly [number, number, number, number] | undefined;
            if (packed && !sized.has(geometry)) {
                const [scale, x, y, z] = packed;
                geometry.scale(scale, scale, scale).translate(x, y, z);
                geometry.computeBoundingBox();
                geometry.computeBoundingSphere();
            }
            sized.add(geometry);
            const bare = mesh.material as THREE.MeshStandardMaterial;
            const key = bare.userData['paint'] as string | undefined;
            if (key === undefined) return;
            dressing.push(this.paint(key).then(paint => {
                mesh.material = copyOf(paint, bare);
                bare.dispose();
            }));
        });
        await Promise.all(dressing);
        return root;
    }

    dispose(): void {
        void this.parser?.then(parser => parser.dispose(), () => undefined);
    }

    private async fetched(url: string): Promise<Response> {
        const response = await this.request(url);
        if (!response.ok) throw new Error(`${url.slice(url.lastIndexOf('/') + 1)}: ${response.status}`);
        return response;
    }

    private factsOf(file: number): Promise<RoomFacts> {
        return once(this.facts, file, async () => {
            const facts = readRoomFacts(file, await (await this.fetched(`${PACK_PIECE_URL}${file}.json`)).json());
            if (!facts) throw new Error(`Room_${file}: no facts`);
            return facts;
        });
    }

    private paint(key: string): Promise<THREE.Material> {
        return once(this.paints, key, async () => {
            let found: THREE.Material | null = null;
            (await this.load(`${PACK_PIECE_URL}paint/${key}.glb`)).traverse(object => {
                const mesh = object as THREE.Mesh;
                if (!mesh.isMesh) return;
                found = mesh.material as THREE.Material;
                mesh.geometry.dispose();
            });
            if (!found) throw new Error(`${key}: no paint`);
            return found;
        });
    }
}

/** Asked for once however many want it, and again after it failed. */
function once<K, V>(kept: Map<K, Promise<V>>, key: K, ask: () => Promise<V>): Promise<V> {
    const known = kept.get(key);
    if (known) return known;
    const asked = ask();
    kept.set(key, asked);
    asked.catch(() => kept.delete(key));
    return asked;
}

/** The paint for one piece, to be freed with it: its pictures are read once for all of them. */
function copyOf(paint: THREE.Material, { vertexColors, flatShading }: THREE.MeshStandardMaterial): THREE.Material {
    const copy = paint.clone() as THREE.MeshStandardMaterial;
    for (const [name, value] of Object.entries(copy)) if (value instanceof THREE.Texture) Object.assign(copy, { [name]: value.clone() });
    return Object.assign(copy, { vertexColors, flatShading });
}
