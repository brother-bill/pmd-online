import * as THREE from 'three';

import type { PmdBillboard } from './pmd-billboard';

/** The frame a billboard shows, as a card of the world: its picture, its size, and how high its feet are in it. */
function frameInWorld({ mesh, worldPerTexel }: PmdBillboard) {
    const { uniforms } = mesh.material as THREE.ShaderMaterial;
    const anchor = uniforms['uAnchor'].value as THREE.Vector3;
    const texels = uniforms['uFrameTexels'].value as THREE.Vector2;
    return {
        texture: uniforms['uMap'].value as THREE.Texture,
        uv: uniforms['uUvRect'].value as THREE.Vector4,
        width: texels.x * worldPerTexel,
        height: texels.y * worldPerTexel,
        feet: (uniforms['uFeetTexels'].value as number) * worldPerTexel,
        anchor,
        sunStep: uniforms['uSunStep'].value as THREE.Vector3,
    };
}

/**
 * The live sprites' own shadows, cast by a view's shadow-casting light: each
 * billboard has a card that only the shadow map sees, the same frame of the
 * same sheet standing at its feet and turned to the light, so the shadow on
 * the floor and up the furniture is the Pokémon's shape as it moves.
 *
 * The billboard itself cannot cast: it is laid out on the screen's pixels,
 * and seen from the light it would be a sliver. Nor may it take its own
 * card's shadow: each reads its shadows half its width towards the light
 * (`uSunStep`), clear of its own card.
 *
 * All of it is read off the billboard's uniforms here, because the camp and
 * the lake draw the same billboards and carry none of this.
 */
export class PmdActorSunShadows {
    readonly group = new THREE.Group();
    /** Scratch: level, from the sprites to the light. */
    private readonly toLight = new THREE.Vector3();
    private readonly cards: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>[] = [];

    constructor(name: string) {
        this.group.name = name;
    }

    /** What a pass that draws every surface its own way must leave out. */
    meshes(): readonly THREE.Object3D[] {
        return this.cards;
    }

    /** Stand a card for each billboard shown, turned to `light`; none with no light, or one that casts nothing. After the billboards' `update`s. */
    lay(billboards: readonly { readonly billboard: PmdBillboard }[], light: THREE.DirectionalLight | null, camera: THREE.PerspectiveCamera): void {
        const toLight = light?.castShadow ? this.toLight.subVectors(light.position, light.target.position).setY(0).normalize() : null;
        const drawn = billboards.map(({ billboard }) => ({ mesh: billboard.mesh, ...frameInWorld(billboard) }));
        for (const { sunStep, width } of drawn) {
            if (toLight) sunStep.copy(toLight).multiplyScalar(width / 2);
            else sunStep.set(0, 0, 0);
        }
        const shown = toLight ? drawn.filter(({ mesh }) => mesh.visible) : [];
        while (this.cards.length < shown.length) this.cards.push(this.card());
        this.cards.forEach((card, i) => {
            card.visible = i < shown.length;
            if (!card.visible || !toLight) return;
            const { texture, uv, width, height, feet, anchor } = shown[i];
            // Turned about the upright to the light, its right side on the side the lens sees as right.
            const yaw = Math.atan2(toLight.x, toLight.z);
            const flipped = Math.cos(yaw) * camera.matrixWorld.elements[0] - Math.sin(yaw) * camera.matrixWorld.elements[2] < 0;
            const [left, right] = flipped ? [uv.z, uv.x] : [uv.x, uv.z];
            const uvs = card.geometry.getAttribute('uv');
            uvs.setXY(0, left, uv.w);
            uvs.setXY(1, right, uv.w);
            uvs.setXY(2, left, uv.y);
            uvs.setXY(3, right, uv.y);
            uvs.needsUpdate = true;
            card.material.map = texture;
            card.position.set(anchor.x, anchor.y + height / 2 - feet, anchor.z);
            card.rotation.y = yaw;
            card.scale.set(width, height, 1);
        });
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const { geometry, material } of this.cards) {
            geometry.dispose();
            material.dispose();
        }
        this.cards.length = 0;
    }

    private card(): THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial> {
        const material = new THREE.MeshBasicMaterial({ alphaTest: 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
        const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
        card.name = `${this.group.name}-card`;
        card.castShadow = true;
        this.group.add(card);
        return card;
    }
}
