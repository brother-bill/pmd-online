import * as THREE from 'three';

/**
 * Turns a fetched `.glb` into a scene graph. The real one is
 * `createGltfParser`; a spec passes its own.
 */
export interface ModelParser {
    parse(data: ArrayBuffer, resourcePath: string): Promise<THREE.Object3D>;
    dispose(): void;
}

/** Where `angular.json` copies three's Draco decoder (`node_modules/three/examples/jsm/libs/draco/gltf`). */
export const DRACO_DECODER_PATH = '/draco/';

/** Where `angular.json` copies three's Basis transcoder for KTX2 textures (`node_modules/three/examples/jsm/libs/basis`). */
export const BASIS_TRANSCODER_PATH = '/basis/';

/**
 * GLTFLoader, DRACOLoader, the meshopt decoder and, given a renderer,
 * KTX2Loader, each behind a dynamic `import()`, so they form their own lazy
 * chunks and are fetched only when a shipped model is asked for
 * (`pmd-model-library-chunk.spec.ts` holds all four).
 */
export async function createGltfParser(
    decoderPath = DRACO_DECODER_PATH,
    ktx2?: { readonly renderer: THREE.WebGLRenderer; readonly transcoderPath?: string },
): Promise<ModelParser> {
    const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }, ktx2Module] = await Promise.all([
        import('three/addons/loaders/GLTFLoader.js'),
        import('three/addons/loaders/DRACOLoader.js'),
        import('three/addons/libs/meshopt_decoder.module.js'),
        ktx2 ? import('three/addons/loaders/KTX2Loader.js') : Promise.resolve(null),
    ]);
    const draco = new DRACOLoader().setDecoderPath(decoderPath);
    const gltf = new GLTFLoader().setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
    const basis = ktx2 && ktx2Module
        ? new ktx2Module.KTX2Loader().setTranscoderPath(ktx2.transcoderPath ?? BASIS_TRANSCODER_PATH).detectSupport(ktx2.renderer)
        : null;
    if (basis) gltf.setKTX2Loader(basis);
    return {
        parse: async (data, resourcePath) => {
            const { scene } = await gltf.parseAsync(data, resourcePath);
            dequantizeModel(scene);
            return scene;
        },
        dispose: () => {
            draco.dispose();
            basis?.dispose();
        },
    };
}

/**
 * A meshopt file's attributes as plain floats of their own. They arrive as
 * small integers, some interleaved, with the scale that undoes them on the
 * node. Drawn, that is the same model; but a view that bakes a node's matrix
 * into its geometry (`applyMatrix4`, the wild flowers' merge) would write
 * the result back into those integers and crush it. The download keeps the
 * whole saving; the vertices cost what they always did on the GPU, a few
 * percent of their model's texture.
 */
export function dequantizeModel(root: THREE.Object3D): void {
    const done = new Set<THREE.BufferGeometry>();
    root.traverse(node => {
        const { geometry } = node as Partial<THREE.Mesh>;
        if (!geometry || done.has(geometry)) return;
        done.add(geometry);
        for (const [name, attribute] of Object.entries(geometry.attributes)) {
            const { count, itemSize } = attribute;
            if (!(attribute as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute && attribute.array instanceof Float32Array) continue;
            const floats = new Float32Array(count * itemSize);
            for (let i = 0; i < count; i++) {
                for (let c = 0; c < itemSize; c++) floats[i * itemSize + c] = attribute.getComponent(i, c);
            }
            geometry.setAttribute(name, new THREE.BufferAttribute(floats, itemSize));
        }
    });
}
