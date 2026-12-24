import type * as THREE from 'three';

import { createGltfParser, type ModelParser } from '../../../../shared/lib/three/model-parser';
import type { DecorPiece } from './pack-room-decor';
import type { PackPieces } from './pack-room-pieces';
import { pieceUrl } from './pack-yard';

/** Reads the packs' files: a room's, or a nature model's. */
export class PackFiles {
    private parser: Promise<ModelParser> | null = null;

    constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init)) {}

    /** The file a piece is in. */
    ofPiece(file: number, name = ''): Promise<THREE.Object3D> {
        return this.load(pieceUrl(file, name));
    }

    /** Bring what some pieces are in to where they are kept; a file that does not come is left out. */
    async into(pack: PackPieces, pieces: Iterable<Pick<DecorPiece, 'file' | 'name'>>): Promise<void> {
        const wanted = new Map([...pieces].filter(piece => !pack.holds(piece)).map(piece => [pieceUrl(piece.file, piece.name), piece]));
        await Promise.allSettled([...wanted.values()].map(async ({ file, name }) => pack.addFile(file, await this.ofPiece(file, name), name)));
    }

    async load(url: string): Promise<THREE.Object3D> {
        const response = await this.request(url);
        const name = url.slice(url.lastIndexOf('/') + 1);
        if (!response.ok) throw new Error(`${name}: ${response.status}`);
        const body = await response.arrayBuffer();
        this.parser ??= createGltfParser();
        const parser = await this.parser;
        // A file that will not parse is a failed file, whatever the parser threw.
        return parser.parse(body, url.slice(0, url.lastIndexOf('/') + 1)).catch((error: unknown) => {
            throw new Error(name, { cause: error });
        });
    }

    dispose(): void {
        void this.parser?.then(parser => parser.dispose(), () => undefined);
    }
}
