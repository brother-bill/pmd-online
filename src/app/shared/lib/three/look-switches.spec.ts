import * as THREE from 'three';
import { describe, expect, it } from 'vitest';

import { CAMP_3D } from '../../../features/home/config/camp-3d.config';
import { BALANCE } from '../../config/balance.config';
import { lightingAtMinute } from '../lighting/lighting-clock';
import { HEMISPHERE_SPLIT, LOOK_SWITCHES, LookSwitches, pinnedTownLight, type LookSwitchName, type LookTarget } from './look-switches';
import { OUTLINE_MESH } from './object-outline';
import { MODEL_FILE } from './pmd-model-library';

/** A renderer with what the switches touch: its tone curve and exposure, and its shadow map's switch. */
function fakeRenderer(toneMapping: THREE.ToneMapping, shadows: boolean): THREE.WebGLRenderer {
    return { toneMapping, toneMappingExposure: 0.9, shadowMap: { enabled: shadows } } as unknown as THREE.WebGLRenderer;
}

interface Room {
    readonly target: LookTarget;
    readonly scene: THREE.Scene;
    readonly renderer: THREE.WebGLRenderer;
    readonly ambient: THREE.AmbientLight;
    readonly key: THREE.DirectionalLight;
    readonly model: THREE.Mesh;
    readonly modelMaterial: THREE.MeshStandardMaterial;
    readonly decal: THREE.Mesh;
    readonly decalMaterial: THREE.MeshBasicMaterial;
    readonly blobs: THREE.Group;
    readonly blobMaterial: THREE.MeshBasicMaterial;
    readonly sprite: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
    readonly aoCalls: boolean[];
}

/**
 * A view in miniature: a flat ambient and a shadow-casting key, one glTF
 * model (PBR, metallic, marked with its file), one unlit decal, a contact
 * shadow group, one sprite with a tint uniform, fog and an AO pass.
 */
function room(opts: { toneMapping?: THREE.ToneMapping; shadows?: boolean; fog?: boolean; ao?: boolean } = {}): Room {
    const scene = new THREE.Scene();
    const renderer = fakeRenderer(opts.toneMapping ?? THREE.NoToneMapping, opts.shadows ?? true);
    const ambient = new THREE.AmbientLight(0xfff1d2, 2.4);
    const key = new THREE.DirectionalLight(0xffe4b0, 2.2);
    key.castShadow = opts.shadows ?? true;
    scene.add(ambient, key);
    if (opts.fog) scene.fog = new THREE.Fog(0x8899aa, 1, 10);

    const map = new THREE.Texture();
    const modelMaterial = new THREE.MeshStandardMaterial({ color: 0x884422, map, metalness: 1, roughness: 0.4 });
    const model = new THREE.Mesh(new THREE.BoxGeometry(), modelMaterial);
    const root = new THREE.Group();
    root.userData[MODEL_FILE] = 'models/crate.glb';
    root.add(model);
    // A second mesh sharing the material: the copy is shared too.
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), modelMaterial));
    scene.add(root);

    const decalMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, map, alphaTest: 0.5, side: THREE.DoubleSide });
    const decal = new THREE.Mesh(new THREE.PlaneGeometry(), decalMaterial);
    scene.add(decal);

    const blobMaterial = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true });
    const blobs = new THREE.Group();
    blobs.name = 'home-3d-shadows-group';
    blobs.add(new THREE.Mesh(new THREE.PlaneGeometry(), blobMaterial));
    scene.add(blobs);

    const sprite = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { uTint: { value: new THREE.Color(0.5, 0.4, 0.8) } } }));
    scene.add(sprite);

    const aoCalls: boolean[] = [];
    const target: LookTarget = {
        renderer,
        scene,
        post: () => (opts.ao ? { ambientOcclusion: aoCalls.at(-1) ?? true, setAmbientOcclusion: on => aoCalls.push(on) } : null),
        ambient,
        sprites: () => [sprite],
        pieceObjects: id => (id === 'crate#1' ? [root] : []),
    };
    return { target, scene, renderer, ambient, key, model, modelMaterial, decal, decalMaterial, blobs, blobMaterial, sprite, aoCalls };
}

/** What the renderer does at the start of a render: the scene's own hook. */
function render(r: Room): void {
    const none = null as never;
    r.scene.onBeforeRender(r.renderer, r.scene, new THREE.Camera(), none, none, none);
}

/** Everything the switches can change, in one comparable record. */
function snapshot(r: Room): unknown {
    const lights: string[] = [];
    r.scene.traverse(object => {
        if ((object as THREE.Light).isLight) lights.push(`${object.type}:${object.visible}:${(object as THREE.Light).castShadow}`);
    });
    return {
        tone: r.renderer.toneMapping,
        shadows: r.renderer.shadowMap.enabled,
        fog: r.scene.fog,
        lights,
        model: r.model.material,
        decal: r.decal.material,
        blobs: r.blobs.visible,
        hook: r.scene.onBeforeRender,
        children: r.scene.children.length,
    };
}

describe('look switches (doc 79)', () => {
    it('lists every switch with shipped first', () => {
        for (const states of Object.values(LOOK_SWITCHES)) expect(states[0]).toBe('shipped');
        expect(Object.keys(LOOK_SWITCHES)).toEqual([
            'toneCurve', 'modelMaterials', 'shadowMap', 'contactShadows', 'ambientOcclusion', 'ambientFill', 'fog', 'spriteTint', 'unlit',
        ]);
    });

    it('starts at shipped and changes nothing until a switch is set', () => {
        const r = room({ fog: true, ao: true });
        const before = snapshot(r);
        const switches = new LookSwitches(r.target);
        expect(Object.values(switches.states()).every(state => state === 'shipped')).toBe(true);
        expect(snapshot(r)).toEqual(before);
    });

    it('restores every object each switch touched, one at a time and all at once', () => {
        const r = room({ fog: true, ao: true });
        const before = snapshot(r);
        const switches = new LookSwitches(r.target);
        for (const [name, states] of Object.entries(LOOK_SWITCHES) as [LookSwitchName, readonly string[]][]) {
            // The room's tone curve is none already: only ACES is a flip.
            for (const state of states.slice(1).filter(state => !(name === 'toneCurve' && state === 'none'))) {
                expect(switches.set(name, state).applied, `${name}=${state}`).toBe(true);
                expect(switches.set(name, 'shipped').applied).toBe(true);
                expect(snapshot(r), `${name}=${state} restored`).toEqual(before);
            }
        }
        for (const [name, states] of Object.entries(LOOK_SWITCHES) as [LookSwitchName, readonly string[]][]) switches.set(name, states.at(-1)!);
        expect(snapshot(r)).not.toEqual(before);
        switches.restore();
        expect(snapshot(r)).toEqual(before);
        expect(r.aoCalls).toEqual([false, true, false, true]);
    });

    it('flips the tone curve to the named one at the view\'s exposure', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        expect(switches.set('toneCurve', 'none')).toMatchObject({ applied: false, note: 'already none' });
        const version = r.modelMaterial.version;
        const report = switches.set('toneCurve', 'aces');
        expect(report).toMatchObject({ applied: true, note: 'exposure 0.900' });
        expect(r.renderer.toneMapping).toBe(THREE.ACESFilmicToneMapping);
        // Every program is rebuilt for the new curve.
        expect(r.modelMaterial.version).toBeGreaterThan(version);
    });

    it('copies the models\' PBR materials as Lambert with the same map and colour, shared where they were', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        expect(switches.set('modelMaterials', 'lambert')).toMatchObject({ applied: true, touched: 1 });
        const lambert = r.model.material as THREE.MeshLambertMaterial;
        expect(lambert.isMeshLambertMaterial).toBe(true);
        expect(lambert.map).toBe(r.modelMaterial.map);
        expect(lambert.color.getHex()).toBe(0x884422);
        // The decal is not a model's: it stays unlit.
        expect(r.decal.material).toBe(r.decalMaterial);
        const meshes = r.scene.children.find(child => child.userData[MODEL_FILE])!.children as THREE.Mesh[];
        expect(meshes[1].material).toBe(lambert);

        switches.set('modelMaterials', 'dielectric');
        const dielectric = r.model.material as THREE.MeshStandardMaterial;
        expect(dielectric.isMeshStandardMaterial).toBe(true);
        expect(dielectric).not.toBe(r.modelMaterial);
        expect(dielectric.metalness).toBe(0);
        expect(dielectric.roughness).toBe(0.4);
        expect(r.modelMaterial.metalness).toBe(1);
    });

    it('keeps a patched material rather than lose its patch', () => {
        const r = room();
        r.decalMaterial.onBeforeCompile = () => undefined;
        const report = new LookSwitches(r.target).set('unlit', 'lit');
        expect(report).toMatchObject({ applied: false, note: 'no unlit surface' });
        expect(r.decal.material).toBe(r.decalMaterial);
    });

    it('lights the unlit surfaces but never the contact blobs', () => {
        const r = room();
        new LookSwitches(r.target).set('unlit', 'lit');
        const lit = r.decal.material as THREE.MeshLambertMaterial;
        expect(lit.isMeshLambertMaterial).toBe(true);
        expect(lit.map).toBe(r.decalMaterial.map);
        expect(lit.alphaTest).toBe(0.5);
        expect(lit.side).toBe(THREE.DoubleSide);
        expect((r.blobs.children[0] as THREE.Mesh).material).toBe(r.blobMaterial);
    });

    it('turns the shadow map and every casting light off', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        expect(switches.set('shadowMap', 'off')).toMatchObject({ applied: true, touched: 1 });
        expect(r.renderer.shadowMap.enabled).toBe(false);
        expect(r.key.castShadow).toBe(false);
        expect(new LookSwitches(room({ shadows: false }).target).set('shadowMap', 'off')).toMatchObject({ applied: false });
    });

    it('swaps the flat ambient for a hemisphere of the same mean, following the ambient every render', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        switches.set('ambientFill', 'hemisphere');
        const hemi = r.scene.children.find(child => (child as THREE.HemisphereLight).isHemisphereLight) as THREE.HemisphereLight;
        expect(r.ambient.visible).toBe(false);
        const mean = hemi.color.clone().add(hemi.groundColor).multiplyScalar(0.5);
        expect(mean.getHex()).toBe(r.ambient.color.getHex());
        expect(hemi.intensity).toBe(2.4);
        expect(hemi.color.r / r.ambient.color.r).toBeCloseTo(1 + HEMISPHERE_SPLIT);
        // The view re-reads its light (the hour moved): the next render follows it.
        r.ambient.color.set(0x334466);
        r.ambient.intensity = 1.5;
        render(r);
        expect(hemi.color.clone().add(hemi.groundColor).multiplyScalar(0.5).getHex()).toBe(0x334466);
        expect(hemi.intensity).toBe(1.5);
    });

    it('whites the sprites\' tint after the view wrote it, every render', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        switches.set('spriteTint', 'white');
        expect(r.sprite.material.uniforms['uTint'].value.getHex()).toBe(0xffffff);
        r.sprite.material.uniforms['uTint'].value.setRGB(0.2, 0.2, 0.2);
        render(r);
        expect(r.sprite.material.uniforms['uTint'].value.getHex()).toBe(0xffffff);
    });

    it('reports what the view has none of, and flips nothing', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        expect(switches.set('fog', 'off')).toMatchObject({ applied: false, note: 'no fog' });
        expect(switches.set('ambientOcclusion', 'off')).toMatchObject({ applied: false });
        expect(switches.states().fog).toBe('shipped');
    });

    it('refuses a switch or a state it does not have', () => {
        const switches = new LookSwitches(room().target);
        expect(() => switches.set('bloom' as LookSwitchName, 'off')).toThrow(/no look switch/);
        expect(() => switches.set('fog', 'on')).toThrow(/no state 'on'/);
    });

    it('hides one piece or the sprites for a mask, and shows them again', () => {
        const r = room();
        const switches = new LookSwitches(r.target);
        expect(switches.hidePiece('crate#1')).toBe(1);
        expect(switches.hideSprites()).toBe(1);
        expect(r.sprite.visible).toBe(false);
        // The view shows its actors again in its draw: the next render hides them again.
        r.sprite.visible = true;
        render(r);
        expect(r.sprite.visible).toBe(false);
        switches.restore();
        expect(r.scene.onBeforeRender).toBe(THREE.Object3D.prototype.onBeforeRender);
        expect(r.sprite.visible).toBe(true);
        expect(r.scene.children.every(child => child.visible)).toBe(true);
    });
});

describe('look switches: outline rings', () => {
    it('hides the outline rings drawn now until restore', () => {
        const r = room();
        const ring = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
        ring.userData[OUTLINE_MESH] = true;
        r.model.add(ring);
        const switches = new LookSwitches(r.target);
        expect(switches.hideOutlines()).toBe(1);
        expect(ring.visible).toBe(false);
        // The per-piece mask's `show` leaves them hidden: they stay down for the whole read.
        switches.show();
        expect(ring.visible).toBe(false);
        switches.restore();
        expect(ring.visible).toBe(true);
    });
});

describe('pinned town light (home3d.setTimeOfDay)', () => {
    it('lights the room at the town keyframe each camp row stands for', () => {
        const at = (phase: string) => lightingAtMinute(BALANCE.lighting.keyframes.find(frame => frame.phase === phase)!.minute, { reducedMotion: true });
        expect(pinnedTownLight('day')).toEqual(at('day'));
        expect(pinnedTownLight('golden')).toEqual(at('evening'));
        expect(pinnedTownLight('night')).toEqual(at('night'));
        // The room's dusk: the town's dusk keyframe, the sun gone but not yet night.
        expect(pinnedTownLight('dusk')).toEqual(at('dusk'));
        expect(pinnedTownLight('dusk')).toMatchObject({ duskMix: 1, nightStrength: 0 });
        expect(pinnedTownLight('day').nightStrength).toBe(0);
        expect(pinnedTownLight('night').nightStrength).toBe(1);
        // The camp reads those same keyframes as wholly its rows.
        expect(CAMP_3D.timeCurve.day).toEqual({ day: 1, golden: 0, night: 0 });
        expect(CAMP_3D.timeCurve.evening).toEqual({ day: 0, golden: 1, night: 0 });
        expect(CAMP_3D.timeCurve.night).toEqual({ day: 0, golden: 0, night: 1 });
    });
});
