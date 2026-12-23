import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { createGltfParser, dequantizeModel } from './model-parser';

/** A box from (1, 0, -1) to (3, 4, 1), quantized and meshopt-compressed by glTF-Transform (2026-12-20), as the model tiers will be. */
const MESHOPT_BOX = [
    'Z2xURgIAAABoBQAA3AQAAEpTT057ImFzc2V0Ijp7ImdlbmVyYXRvciI6ImdsVEYtVHJhbnNmb3JtIHY0LjUuMSIsInZlcnNpb24iOiIyLjAifSwiYWNjZXNz',
    'b3JzIjpbeyJ0eXBlIjoiU0NBTEFSIiwiY29tcG9uZW50VHlwZSI6NTEyMywiY291bnQiOjM2LCJub3JtYWxpemVkIjpmYWxzZSwiYnl0ZU9mZnNldCI6MCwi',
    'YnVmZmVyVmlldyI6MH0seyJ0eXBlIjoiVkVDMyIsImNvbXBvbmVudFR5cGUiOjUxMjIsImNvdW50Ijo4LCJtYXgiOlsxNjM4NiwzMjc2NywxNjM4Nl0sIm1p',
    'biI6Wy0xNjM4NiwtMzI3NjcsLTE2Mzg2XSwibm9ybWFsaXplZCI6dHJ1ZSwiYnl0ZU9mZnNldCI6MCwiYnVmZmVyVmlldyI6MX1dLCJidWZmZXJWaWV3cyI6',
    'W3siYnVmZmVyIjoxLCJieXRlT2Zmc2V0IjowLCJieXRlTGVuZ3RoIjo3MiwidGFyZ2V0IjozNDk2MywiZXh0ZW5zaW9ucyI6eyJFWFRfbWVzaG9wdF9jb21w',
    'cmVzc2lvbiI6eyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjAsImJ5dGVMZW5ndGgiOjI5LCJtb2RlIjoiVFJJQU5HTEVTIiwiYnl0ZVN0cmlkZSI6MiwiY291',
    'bnQiOjM2fX19LHsiYnVmZmVyIjoxLCJieXRlT2Zmc2V0Ijo3MiwiYnl0ZUxlbmd0aCI6NjQsInRhcmdldCI6MzQ5NjIsImJ5dGVTdHJpZGUiOjgsImV4dGVu',
    'c2lvbnMiOnsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iOnsiYnVmZmVyIjowLCJieXRlT2Zmc2V0IjozMiwiYnl0ZUxlbmd0aCI6NzcsIm1vZGUiOiJBVFRS',
    'SUJVVEVTIiwiYnl0ZVN0cmlkZSI6OCwiY291bnQiOjh9fX1dLCJidWZmZXJzIjpbeyJieXRlTGVuZ3RoIjoxMTJ9LHsiYnl0ZUxlbmd0aCI6MTM2LCJleHRl',
    'bnNpb25zIjp7IkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIjp7ImZhbGxiYWNrIjp0cnVlfX19XSwibWF0ZXJpYWxzIjpbeyJuYW1lIjoibSIsInBick1ldGFs',
    'bGljUm91Z2huZXNzIjp7fX1dLCJtZXNoZXMiOlt7Im5hbWUiOiJib3giLCJwcmltaXRpdmVzIjpbeyJhdHRyaWJ1dGVzIjp7IlBPU0lUSU9OIjoxfSwibW9k',
    'ZSI6NCwibWF0ZXJpYWwiOjAsImluZGljZXMiOjB9XX1dLCJub2RlcyI6W3sibmFtZSI6ImJveCIsInRyYW5zbGF0aW9uIjpbMiwyLDBdLCJzY2FsZSI6WzIs',
    'MiwyXSwibWVzaCI6MH1dLCJzY2VuZXMiOlt7Im5vZGVzIjpbMF19XSwiZXh0ZW5zaW9uc1VzZWQiOlsiRVhUX21lc2hvcHRfY29tcHJlc3Npb24iLCJLSFJf',
    'bWVzaF9xdWFudGl6YXRpb24iXSwiZXh0ZW5zaW9uc1JlcXVpcmVkIjpbIkVYVF9tZXNob3B0X2NvbXByZXNzaW9uIiwiS0hSX21lc2hfcXVhbnRpemF0aW9u',
    'Il19IHAAAABCSU4A4fAgMBEAFSAWAAM1AwB2h1ZneKmGZYlomAFpAAAAAACgAQMDAAAIBwEDAwAA/f4CADQ0MAAAAAABBmQAAAEwMAAACAcBMDAAAP3+AAAA',
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD+vwGA/r8AAAAAAA==',
].join('');

/** In this realm's ArrayBuffer: jsdom's TextEncoder hands back Node's, which GLTFLoader's instanceof check does not recognize. */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
    const data = new ArrayBuffer(bytes.length);
    new Uint8Array(data).set(bytes);
    return data;
}

describe('createGltfParser', () => {
    it('loads GLTFLoader with a Draco decoder and reads a glTF scene', async () => {
        const parser = await createGltfParser('/draco/');
        const gltf = JSON.stringify({
            asset: { version: '2.0' },
            scene: 0,
            scenes: [{ nodes: [0] }],
            nodes: [{ name: 'stand-in' }],
        });
        const scene = await parser.parse(bufferOf(new TextEncoder().encode(gltf)), '');
        expect(scene.getObjectByName('stand-in')).toBeDefined();
        parser.dispose();
    });

    it('reads a meshopt-compressed file, its vertices plain floats a matrix can be baked into', async () => {
        const parser = await createGltfParser();
        const scene = await parser.parse(bufferOf(Uint8Array.from(atob(MESHOPT_BOX), char => char.charCodeAt(0))), '');
        scene.updateMatrixWorld(true);
        let mesh!: THREE.Mesh;
        scene.traverse(node => {
            if (node instanceof THREE.Mesh) mesh = node;
        });
        const position = mesh.geometry.getAttribute('position');
        expect(position).toBeInstanceOf(THREE.BufferAttribute);
        expect(position.array).toBeInstanceOf(Float32Array);
        const baked = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        baked.computeBoundingBox();
        const { min, max } = baked.boundingBox!;
        [1, 0, -1, 3, 4, 1].forEach((value, i) => expect([...min.toArray(), ...max.toArray()][i]).toBeCloseTo(value, 2));
        parser.dispose();
    });
});

describe('dequantizeModel', () => {
    it('unpacks interleaved and normalized integers, and leaves floats as they are', () => {
        const geometry = new THREE.BufferGeometry();
        const packed = new THREE.InterleavedBuffer(new Int16Array([1, 2, 3, 0, 4, 5, 6, 0]), 4);
        const uv = new THREE.BufferAttribute(new Float32Array([0, 1, 1, 0]), 2);
        geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(packed, 3, 0));
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array([127, 0, 0, 0, -127, 0]), 3, true));
        geometry.setAttribute('uv', uv);
        dequantizeModel(new THREE.Group().add(new THREE.Mesh(geometry)));
        expect([...geometry.getAttribute('position').array]).toEqual([1, 2, 3, 4, 5, 6]);
        expect([...geometry.getAttribute('normal').array]).toEqual([1, 0, 0, 0, -1, 0]);
        expect(geometry.getAttribute('uv')).toBe(uv);
    });
});
