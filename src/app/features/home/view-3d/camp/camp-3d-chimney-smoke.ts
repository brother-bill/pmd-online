import { hashString } from '@singularity/pmd-contracts';
import * as THREE from 'three';

import { CAMP_3D } from '../../config/camp-3d.config';
import { CAMP_3D_VFX } from '../../config/camp-3d-vfx.config';
import { campHouseChimney } from '../../config/camp-house-chimneys.config';
import type { GraphicsSettings } from '../../../../shared/lib/graphics/graphics-settings';
import { campFireAlive, type CampChimneySmokeLayer } from './camp-3d-fire-host';
import { CampSmokeColumn } from './camp-3d-smoke';
import { asCampTimeBlend, type CampTimeBlend } from './camp-time-of-day';

/**
 * Smoke from the camp house's chimney (the chimney smoke ticket,
 * 2026-11-25): the effects chunk's half, beside `camp-3d-piece-flames.ts`,
 * so none of it is in the camp chunk.
 *
 * - **Where**: the flue `CAMP_HOUSE_CHIMNEYS` names for the model standing
 *   as the house (`userData.model`, which `Camp3dProps.swapIn` stamps), its
 *   `top` taken from the model's own units through the library's scene node
 *   (the root's one child: the row's `scale`, `yOffset` and `frontYaw`) and
 *   the root's own place and fit. Read each draw, so the smoke follows
 *   whatever stands: a model tier swapped in by `reloadModels`, a house the
 *   props stand anew, or none (the facade while its model loads, a model
 *   with no flue).
 * - **What**: one `CampSmokeColumn` of the `chimney` kind
 *   (`CAMP_3D_VFX.chimney`), narrower and paler than a campfire's, lit by
 *   the time of day the props hand it, its height times the house's fit.
 * - **When**: all day and all night; presentation only. None under reduced
 *   motion (smoke frozen in the air has no still shape: `CampFire`'s rule),
 *   and none on Low or the software row (`campFireAlive`), which never fetch
 *   this chunk.
 */

const flue = new THREE.Vector3();

/** A chimney's column, built for one house model at one height. */
interface ChimneyColumn {
    readonly key: string;
    readonly smoke: CampSmokeColumn;
}

export class CampChimneySmoke implements CampChimneySmokeLayer {
    readonly mesh = new THREE.Group();
    private readonly time = { value: 0 };
    private column: ChimneyColumn | null = null;
    private blend: CampTimeBlend = asCampTimeBlend(CAMP_3D.look.defaultTime);
    private alive = true;

    constructor() {
        this.mesh.name = 'camp-3d-chimney-smoke';
    }

    /** The column's mesh while one is built, for GTAO's list. */
    get meshes(): readonly THREE.Object3D[] {
        return this.column ? [this.column.smoke.mesh] : [];
    }

    /** One draw while the column shows, none otherwise. */
    get drawCalls(): number {
        return this.column?.smoke.mesh.visible ? 1 : 0;
    }

    /** Medium and up draw it; Low and the software row none. */
    applyGraphics(settings: Pick<GraphicsSettings, 'foliageDensity'>): void {
        this.alive = campFireAlive(settings);
        if (!this.alive && this.column) this.column.smoke.mesh.visible = false;
    }

    setTimeOfDay(blend: CampTimeBlend): void {
        this.blend = blend;
        this.column?.smoke.setTimeOfDay(blend);
    }

    /**
     * This draw: the column on the flue of `house` (the props' house as it
     * stands, or null), climbing by `seconds` (the camp's clock).
     */
    step(house: THREE.Object3D | null, seconds: number, reducedMotion: boolean): void {
        const id: unknown = house?.userData['model'];
        const chimney = typeof id === 'string' ? campHouseChimney(id) : null;
        const node = house?.children[0];
        if (!house || !chimney || !node || !this.alive || reducedMotion) {
            if (this.column) this.column.smoke.mesh.visible = false;
            return;
        }
        const fit = house.scale.x;
        const column = this.columnFor(id as string, CAMP_3D_VFX.chimney.smoke.height * fit);
        node.updateWorldMatrix(true, false);
        node.localToWorld(flue.set(...chimney.top));
        this.mesh.updateWorldMatrix(true, false);
        this.mesh.worldToLocal(flue);
        column.mesh.position.copy(flue);
        column.mesh.updateWorldMatrix(false, false);
        column.mesh.visible = true;
        this.time.value = seconds;
        column.step(seconds);
    }

    dispose(): void {
        this.column?.smoke.dispose();
        this.column = null;
        this.mesh.removeFromParent();
    }

    /** The column for this house model at this height: the one standing, or a new one in its place. */
    private columnFor(id: string, height: number): CampSmokeColumn {
        const key = `${id}@${height.toFixed(4)}`;
        if (this.column?.key === key) return this.column.smoke;
        this.column?.smoke.dispose();
        const smoke = new CampSmokeColumn({ kind: CAMP_3D_VFX.chimney.smoke.kind, height, seed: hashString(`chimney:${id}`), time: this.time });
        smoke.mesh.name = 'camp-3d-chimney-smoke-column';
        smoke.setTimeOfDay(this.blend);
        this.mesh.add(smoke.mesh);
        this.column = { key, smoke };
        return smoke;
    }
}

/** The camp house's chimney smoke (`CampFireVfxChunk.campChimneySmoke`). */
export function campChimneySmoke(): CampChimneySmokeLayer {
    return new CampChimneySmoke();
}
