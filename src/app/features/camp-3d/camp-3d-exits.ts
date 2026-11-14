import * as THREE from 'three';

import type { PlotExitFact } from '../../core/services/home/camp-3d-walk.service';
import type { CampBiomeTimeOfDay } from '../../shared/config/camp-biome.config';
import { CAMP_3D } from '../../shared/config/camp-3d.config';
import { CampLightColumn } from './camp-3d-light-column';
import type { CampWorld } from './camp-world';

/**
 * The camp's ways off it, in 3D (owner playtest 2026-11-13): the twin of the
 * 2D map's `DistrictExitMarkers`, drawn from the same `PlotExitFact`s.
 *
 * - **The trigger, washed gold on the ground**: one quad per exit, exactly
 *   the trigger's rect, its corners on the ground the walker stands on
 *   (`walkHeightAt`), lifted `CAMP_3D.exit.wash.lift` so it never fights it.
 * - **A low gold shaft** on the trigger's middle: the Spring's light column
 *   at `CAMP_3D.exit.beacon`'s size, so the way out reads from across the
 *   camp at any camera angle.
 *
 * The road patch leading in is the ground's own dirt (`exitTrail`, a trail
 * in `campWorld`), and the words are the 2D prompt's, which the view
 * already floats as its prompt chip. Nothing here is a collider: leaving is
 * the 2D plot's.
 */
export class CampExits {
    readonly group = new THREE.Group();
    readonly beacons: CampLightColumn[] = [];
    private readonly washMaterial: THREE.MeshBasicMaterial;
    private readonly washes: THREE.Mesh[] = [];

    constructor(world: CampWorld, exits: readonly PlotExitFact[]) {
        this.group.name = 'camp-3d-exits';
        const { wash, beacon } = CAMP_3D.exit;
        this.washMaterial = new THREE.MeshBasicMaterial({
            color: wash.colour, transparent: true, opacity: wash.opacity, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
        });
        const perPx = world.field.worldPerPx;
        for (const exit of exits) {
            const { x, y, w, h } = exit.trigger;
            const corners = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([px, py]) => {
                const wx = px * perPx;
                const wz = py * perPx;
                return new THREE.Vector3(wx, world.walkHeightAt(wx, wz) + wash.lift, wz);
            });
            const geometry = new THREE.BufferGeometry().setFromPoints(corners);
            geometry.setIndex([0, 2, 1, 1, 2, 3]);
            const mesh = new THREE.Mesh(geometry, this.washMaterial);
            mesh.name = 'camp-3d-exit-wash';
            mesh.renderOrder = 2;
            this.washes.push(mesh);
            this.group.add(mesh);

            const cx = (x + w / 2) * perPx;
            const cz = (y + h / 2) * perPx;
            const column = new CampLightColumn({ ...beacon, x: x + w / 2, y: y + h / 2 }, new THREE.Vector3(cx, world.walkHeightAt(cx, cz), cz));
            column.mesh.name = 'camp-3d-exit-beacon';
            this.beacons.push(column);
            this.group.add(column.mesh);
        }
    }

    /** What the AO pass must not see: every wash and shaft. */
    get hiddenFromAo(): THREE.Object3D[] {
        return [...this.washes, ...this.beacons.map(beacon => beacon.mesh)];
    }

    setTime(time: CampBiomeTimeOfDay): void {
        for (const beacon of this.beacons) beacon.setTime(time);
    }

    setClock(seconds: number): void {
        for (const beacon of this.beacons) beacon.setClock(seconds);
    }

    dispose(): void {
        this.group.removeFromParent();
        for (const mesh of this.washes) mesh.geometry.dispose();
        this.washMaterial.dispose();
        for (const beacon of this.beacons) beacon.dispose();
        this.washes.length = 0;
        this.beacons.length = 0;
    }
}
