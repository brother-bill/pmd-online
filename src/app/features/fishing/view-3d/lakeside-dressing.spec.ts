import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { MODEL_FILE, PmdModelLibrary } from '../../../shared/lib/three/pmd-model-library';
import type { LakePlacement } from './lake-layout';
import { applyMaterialGrade, compileMaterialGrade, MATERIAL_GRADE_DISPLAY } from '../../../shared/lib/three/material-grade';
import { FURNITURE_MATERIAL_GRADES } from '../../../shared/config/furniture-material-grades.config';
import { LAKE_GRADE_DISPLAY, lakeModelLook, LakesideDressing, type LakeModelSource } from './lakeside-dressing';

/**
 * The lake's dressing (doc 44 §13): a slot draws its placeholder until its
 * model is in, then the model, at the piece's place, turn and model scale;
 * the scatter thins by batch; a tier change asks again; and what the
 * dressing made is freed with it.
 */

function piece(slot: string, x: number, extra: Partial<LakePlacement> = {}): LakePlacement {
    return { slot: slot as LakePlacement['slot'], x, y: 0, z: 0, yaw: 0, modelScale: 4 / 3, placeholder: 'stand', thinned: true, ...extra };
}

/** A model whose one mesh the spec can find, carrying its file's URL as the library's clones do. */
function model(url: string): THREE.Object3D {
    const root = new THREE.Group();
    root.userData[MODEL_FILE] = url;
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ color: new THREE.Color(0.5, 0.5, 0.5) })));
    return root;
}

/** A source that answers each ask when told to. */
function deferredSource() {
    const asks: { id: string; placeholder: THREE.Object3D; resolve: (o: THREE.Object3D) => void }[] = [];
    const source: LakeModelSource = {
        load: (id, placeholder) => new Promise(resolve => asks.push({ id, placeholder, resolve })),
    };
    return { source, asks };
}

function meshes(dressing: LakesideDressing, prefix: string): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    dressing.group.traverse(child => {
        if ((child as THREE.InstancedMesh).isInstancedMesh && child.name.startsWith(prefix)) out.push(child as THREE.InstancedMesh);
    });
    return out;
}

const all = (full: number) => full;

describe('LakesideDressing', () => {
    it('draws the placeholder until the model is in, then the model at the piece\'s scale and turn', async () => {
        const { source, asks } = deferredSource();
        const stand = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        const pieces = [piece('scenery_conifer_a', 1), piece('scenery_conifer_a', 5, { yaw: Math.PI / 2 })];
        const dressing = new LakesideDressing(pieces, source, { stand });
        dressing.applyShare(all);
        const [placeholder] = meshes(dressing, 'lake-placeholder:stand');
        expect(placeholder.count).toBe(2);
        expect(placeholder.visible).toBe(true);
        // The placeholder stands at its own size: never the model's scale.
        const m = new THREE.Matrix4();
        placeholder.getMatrixAt(0, m);
        expect(new THREE.Vector3().setFromMatrixScale(m).x).toBeCloseTo(1, 9);

        expect(asks.map(ask => ask.id)).toEqual(['scenery_conifer_a']);
        asks[0].resolve(model('models/scenery_conifer_a.desktop.glb'));
        await dressing.settled();
        const [drawn] = meshes(dressing, 'lake-model:scenery_conifer_a');
        expect(drawn.count).toBe(2);
        expect(placeholder.visible).toBe(false);
        drawn.getMatrixAt(1, m);
        const at = new THREE.Vector3();
        const turn = new THREE.Quaternion();
        const scale = new THREE.Vector3();
        m.decompose(at, turn, scale);
        expect(at.x).toBeCloseTo(5, 6);
        expect(scale.x).toBeCloseTo(4 / 3, 6);
        expect(new THREE.Euler().setFromQuaternion(turn).y).toBeCloseTo(Math.PI / 2, 6);
        expect(dressing.counts()).toEqual({ placed: 2, shown: 2, models: 1, modelPieces: 2 });
        dressing.dispose();
    });

    it('keeps the placeholder for good when the library hands it back (a placeholder row, or a miss)', async () => {
        const source: LakeModelSource = { load: (_id, placeholder) => Promise.resolve(placeholder) };
        const stand = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        const dressing = new LakesideDressing([piece('lake_jetty', 0, { thinned: false })], source, { stand });
        dressing.applyShare(() => 0);
        await dressing.settled();
        // The set is never thinned, even at a share of nothing.
        expect(meshes(dressing, 'lake-placeholder:stand')[0].count).toBe(1);
        expect(meshes(dressing, 'lake-model:')).toEqual([]);
        dressing.dispose();
    });

    it('a slot with no placeholder draws nothing until its model is in', async () => {
        const { source, asks } = deferredSource();
        const dressing = new LakesideDressing([piece('bench', 0, { placeholder: null, thinned: false })], source, {});
        dressing.applyShare(all);
        expect(meshes(dressing, '')).toEqual([]);
        asks[0].resolve(model('models/bench.desktop.glb'));
        await dressing.settled();
        expect(meshes(dressing, 'lake-model:bench')[0].count).toBe(1);
        dressing.dispose();
    });

    it('thins each batch by its own count, the first pieces first, and asks for no model the setting shows none of', () => {
        const { source, asks } = deferredSource();
        const stand = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        const other = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        const pieces = [
            ...[0, 1, 2, 3].map(i => piece('lake_pebbles', i, { placeholder: 'stand' })),
            ...[0, 1].map(i => piece('lake_pebbles', 10 + i, { placeholder: 'other' })),
        ];
        const dressing = new LakesideDressing(pieces, source, { stand, other });
        dressing.applyShare(() => 0);
        expect(asks).toEqual([]);
        dressing.applyShare(full => Math.ceil(full / 2));
        expect(meshes(dressing, 'lake-placeholder:stand')[0].count).toBe(2);
        expect(meshes(dressing, 'lake-placeholder:other')[0].count).toBe(1);
        expect(dressing.counts().shown).toBe(3);
        expect(asks).toHaveLength(1);
        dressing.dispose();
    });

    it('asks again on a tier change, keeping the old model until the new file is in', async () => {
        const { source, asks } = deferredSource();
        const dressing = new LakesideDressing([piece('crate', 0, { placeholder: null })], source, {});
        dressing.applyShare(all);
        const phone = model('models/crate.phone.glb');
        asks[0].resolve(phone);
        await dressing.settled();
        expect(dressing.modelObjects()).toEqual([phone]);
        const reload = dressing.reloadModels();
        expect(asks).toHaveLength(2);
        expect(dressing.modelObjects()).toEqual([phone]);
        const high = model('models/crate.high.glb');
        asks[1].resolve(high);
        await reload;
        expect(dressing.modelObjects()).toEqual([high]);
        expect(meshes(dressing, 'lake-model:crate')).toHaveLength(1);
        dressing.dispose();
    });

    it('answers each shown piece\'s base as it stands, for the contact shadows, and a new version when that changes', async () => {
        const { source, asks } = deferredSource();
        const stand = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1, 0.5), new THREE.MeshBasicMaterial());
        const pieces = [piece('crate', 2, { y: 0.3, z: 6 }), piece('crate', 4, { y: 0.45, z: -2, yaw: Math.PI / 2 })];
        const dressing = new LakesideDressing(pieces, source, { stand });
        const before = dressing.version;
        dressing.applyShare(all);
        expect(dressing.version).toBeGreaterThan(before);
        // The placeholder at its own size.
        expect(dressing.footprints().map(f => [f.x, f.z, f.w, f.d, f.onDeck])).toEqual([
            [2, 6, 0.5, 0.5, false],
            [4, -2, 0.5, 0.5, true],
        ]);
        // The model's box, off-centre in x, at the piece's scale and turn.
        const crate = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.6, 0.3), new THREE.MeshStandardMaterial());
        body.position.x = 0.15;
        crate.add(body);
        const version = dressing.version;
        asks[0].resolve(crate);
        await dressing.settled();
        expect(dressing.version).toBeGreaterThan(version);
        const [first, turned] = dressing.footprints();
        const k = 4 / 3;
        expect(first.x).toBeCloseTo(2 + 0.15 * k, 6);
        expect(first.w).toBeCloseTo(0.6 * k, 6);
        expect(first.d).toBeCloseTo(0.3 * k, 6);
        // Turned a quarter: the offset along x is now along -z.
        expect(turned.x).toBeCloseTo(4, 6);
        expect(turned.z).toBeCloseTo(-2 - 0.15 * k, 6);
        expect(turned.yaw).toBe(Math.PI / 2);
        dressing.applyShare(() => 1);
        expect(dressing.footprints()).toHaveLength(1);
        dressing.dispose();
    });

    it('stands the pier\'s arms and moves the pieces in their way, and puts them back, asking for no model twice', async () => {
        const { source, asks } = deferredSource();
        const stand = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        const dressing = new LakesideDressing(
            [
                piece('lake_jetty', 0, { thinned: false }),
                piece('lake_lily_pads', -4, { placeholder: null, thinned: false, arms: 'down' }),
                piece('crate', 7, { placeholder: null, thinned: false }),
                piece('lake_jetty', 5, { thinned: false, arms: 'up' }),
                piece('lake_jetty', -5, { thinned: false, arms: 'up' }),
                piece('lake_lily_pads', -9, { placeholder: null, thinned: false, arms: 'up' }),
            ],
            source,
            { stand },
        );
        const xs = (mesh: THREE.InstancedMesh) =>
            Array.from({ length: mesh.count }, (_, i) => {
                const m = new THREE.Matrix4();
                mesh.getMatrixAt(i, m);
                return new THREE.Vector3().setFromMatrixPosition(m).x;
            });
        dressing.applyShare(all);
        const [jetty] = meshes(dressing, 'lake-placeholder:stand');
        const alone = { placed: 3, shown: 3, models: 0, modelPieces: 0 };
        expect(xs(jetty)).toEqual([0]);
        expect(dressing.counts()).toEqual(alone);
        const version = dressing.version;
        dressing.setArms(true);
        // The placeholder until the model is in, then the model, with room for all three.
        expect(xs(jetty)).toEqual([0, 5, -5]);
        expect(dressing.version).toBeGreaterThan(version);
        for (const ask of asks) ask.resolve(model(`models/${ask.id}.desktop.glb`));
        await dressing.settled();
        expect(xs(meshes(dressing, 'lake-model:lake_jetty')[0])).toEqual([0, 5, -5]);
        expect(xs(meshes(dressing, 'lake-model:lake_lily_pads')[0])).toEqual([-9]);
        // A new setting keeps them.
        dressing.applyShare(() => 0);
        expect(dressing.counts()).toEqual({ placed: 5, shown: 5, models: 3, modelPieces: 5 });
        dressing.setArms(false);
        expect(xs(meshes(dressing, 'lake-model:lake_jetty')[0])).toEqual([0]);
        expect(xs(meshes(dressing, 'lake-model:lake_lily_pads')[0])).toEqual([-4]);
        expect(xs(meshes(dressing, 'lake-model:crate')[0])).toEqual([7]);
        expect(dressing.counts()).toEqual({ ...alone, models: 3, modelPieces: 3 });
        expect(asks.map(ask => ask.id)).toEqual(['lake_jetty', 'lake_lily_pads', 'crate']);
        dressing.dispose();
        dressing.setArms(true);
        expect(dressing.group.children.every(slot => slot.children.length === 0)).toBe(true);
    });

    it('frees its instances and placeholders on dispose, and leaves the library\'s models to the library', async () => {
        const { source, asks } = deferredSource();
        const standGeo = new THREE.BoxGeometry();
        const standMat = new THREE.MeshBasicMaterial();
        const dressing = new LakesideDressing([piece('barrel', 0)], source, { stand: new THREE.Mesh(standGeo, standMat) });
        const parent = new THREE.Scene();
        parent.add(dressing.group);
        dressing.applyShare(all);
        const file = model('models/barrel.desktop.glb');
        asks[0].resolve(file);
        await dressing.settled();
        const fileGeo = (file.children[0] as THREE.Mesh).geometry;
        const freed = { stand: vi.spyOn(standGeo, 'dispose'), mat: vi.spyOn(standMat, 'dispose'), file: vi.spyOn(fileGeo, 'dispose') };
        dressing.dispose();
        expect(parent.children).toEqual([]);
        expect(freed.stand).toHaveBeenCalledOnce();
        expect(freed.mat).toHaveBeenCalledOnce();
        expect(freed.file).not.toHaveBeenCalled();
        // A model landing after dispose stands nowhere.
        dressing.applyShare(all);
        expect(dressing.modelObjects()).toEqual([]);
    });
});

describe('lakeModelLook (doc 44 §5.3)', () => {
    it('has a graded model\'s grade read display values, under the grade\'s own define', () => {
        expect(LAKE_GRADE_DISPLAY).toBe(MATERIAL_GRADE_DISPLAY);
        const material = new THREE.MeshStandardMaterial();
        applyMaterialGrade(material, compileMaterialGrade(FURNITURE_MATERIAL_GRADES['crate']));
        const root = new THREE.Mesh(new THREE.BoxGeometry(), material);
        lakeModelLook(root);
        expect(material.defines).toEqual({ STANDARD: '', [MATERIAL_GRADE_DISPLAY]: '' });
        // The grade's hook is kept: the define only picks its display branch.
        const shader = { fragmentShader: THREE.ShaderLib.standard.fragmentShader, vertexShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
        material.onBeforeCompile(shader, {} as THREE.WebGLRenderer);
        expect(shader.fragmentShader).toContain(`#ifdef ${MATERIAL_GRADE_DISPLAY}`);
        expect(shader.fragmentShader).toContain('pmdLinearToDisplay( pmdMaterialGrade( pmdDisplayToLinear( diffuseColor.rgb ) ) )');
    });

    it('reads a file\'s textures as stored and its linear factors as display values, once a material', () => {
        const map = new THREE.Texture();
        map.colorSpace = THREE.SRGBColorSpace;
        const material = new THREE.MeshStandardMaterial({ map });
        material.color.setRGB(0.214, 0.214, 0.214, THREE.LinearSRGBColorSpace);
        const root = new THREE.Group();
        root.add(new THREE.Mesh(new THREE.BoxGeometry(), material), new THREE.Mesh(new THREE.BoxGeometry(), material));
        lakeModelLook(root);
        expect(map.colorSpace).toBe(THREE.NoColorSpace);
        // 0.214 linear is ~0.5 on screen: the value it was painted as.
        expect(material.color.r).toBeCloseTo(0.5, 2);
        lakeModelLook(root);
        expect(material.color.r).toBeCloseTo(0.5, 2);
    });

    it('still holds over the stage material rule: the jetty as the library hands it over is matte, then read as stored', async () => {
        const map = new THREE.Texture();
        map.colorSpace = THREE.SRGBColorSpace;
        const normalMap = new THREE.Texture();
        const packed = new THREE.Texture();
        // The file's factors, with a packed metal-rough map on top (the one file in the set that has one).
        const material = new THREE.MeshStandardMaterial({ map, normalMap, metalnessMap: packed, roughnessMap: packed, metalness: 0, roughness: 0.9 });
        material.color.setRGB(0.214, 0.214, 0.214, THREE.LinearSRGBColorSpace);
        const library = new PmdModelLibrary({
            resolveUrl: relative => `https://cdn.test/${relative}`,
            registry: { lake_jetty: { path: 'models/lake_jetty.glb', scale: 1, yOffset: 0, status: 'shipped' } },
            fetch: (async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) })) as unknown as typeof fetch,
            createParser: async () => ({
                parse: async () => new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material)),
                dispose: () => undefined,
            }),
            misses: new Set(),
        });
        const jetty = await library.load('lake_jetty', new THREE.Object3D());
        expect([material.metalness, material.roughness, material.metalnessMap, material.roughnessMap]).toEqual([0, 1, null, null]);
        lakeModelLook(jetty);
        expect(map.colorSpace).toBe(THREE.NoColorSpace);
        expect(normalMap.colorSpace).toBe(THREE.NoColorSpace);
        expect(material.color.r).toBeCloseTo(0.5, 2);
        // The lake's pass touches colors and textures only: the rule's factors stand.
        expect([material.metalness, material.roughness]).toEqual([0, 1]);
        library.dispose();
    });
});
