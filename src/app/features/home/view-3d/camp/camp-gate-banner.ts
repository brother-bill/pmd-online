import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { liftCardNormals, standingCard } from '../../../../shared/lib/three/card-lighting';
import { ContactShadows, contactBlobOver, contactFootprintFlat } from '../../../../shared/lib/three/contact-shadows';
import { HIDDEN_FROM_AO } from '../../../../shared/lib/three/hidden-from-ao';
import { CAMP_3D } from '../../config/camp-3d.config';
import { GATE_BANNER_GROUP } from '../../config/gate-banner.config';
import type { CampStage } from '../rooms/yard-camp-stage';

/** What the dark round its foot lies under, plot px: the post and a little of the cloth over it. */
const FOOT_W = 10;

/**
 * The Guild's banner at the camp's gate in 3D (doc 102 §4 idea 6): the 2D
 * camp's own picture of it, standing on the same point at the same size, its
 * front to the camp's open side as the road sign's is, and lit as the camp's
 * other standing pictures are, by day and by night. A chunk of its own: most
 * homes have none.
 */
export class CampGateBanner {
    private readonly group = new THREE.Group();
    private readonly geometry: THREE.PlaneGeometry;
    private readonly material: THREE.MeshLambertMaterial;
    private readonly texture: THREE.CanvasTexture;
    private readonly shadow = new ContactShadows(`${GATE_BANNER_GROUP}-shadow`, HOME_3D.shadowAlpha, 1, 'footprint');

    constructor(stage: Pick<CampStage, 'scene' | 'field'>, picture: HTMLCanvasElement, at: { readonly x: number; readonly y: number }) {
        const { worldPerPx } = stage.field;
        const [width, height] = [picture.width * worldPerPx, picture.height * worldPerPx];
        this.texture = new THREE.CanvasTexture(picture);
        this.texture.colorSpace = THREE.SRGBColorSpace;
        this.geometry = new THREE.PlaneGeometry(width, height).translate(0, height / 2, 0);
        liftCardNormals(this.geometry);
        this.material = standingCard(new THREE.MeshLambertMaterial({ map: this.texture, alphaTest: 0.5, side: THREE.DoubleSide }));
        const mesh = new THREE.Mesh(this.geometry, this.material);
        mesh.name = GATE_BANNER_GROUP;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.name = GATE_BANNER_GROUP;
        this.group.userData[HIDDEN_FROM_AO] = true;
        this.group.position.set(at.x * worldPerPx, stage.field.heightAt(at.x, at.y), at.y * worldPerPx);
        this.shadow.set([contactBlobOver(contactFootprintFlat(0, CAMP_3D.view.shadowLift, 0, FOOT_W * worldPerPx))]);
        this.group.add(mesh, this.shadow.group);
        stage.scene.add(this.group);
    }

    dispose(): void {
        this.group.removeFromParent();
        this.geometry.dispose();
        this.material.dispose();
        this.texture.dispose();
        this.shadow.dispose();
    }
}
