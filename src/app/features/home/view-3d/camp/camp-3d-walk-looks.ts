import * as THREE from 'three';

import { HOME_3D } from '../../../../shared/config/home-3d.config';
import { PMD_GOLD } from '../../../../shared/config/ui-colours.config';
import { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import type { Camp3dProps } from './camp-3d-props';

/** The hover outline, in the room's gold. */
export function campOutline(): ObjectOutline {
    return new ObjectOutline({ colour: PMD_GOLD, widthPx: HOME_3D.highlight.outlinePx, name: 'camp-3d-outline' });
}

/**
 * Ask ahead for the two looks a walk puts on that the camp does not stand
 * in: the house seen through, and the hover outline. Each linked in the
 * frame that first drew it, 56 ms and 37 ms of a walk at the Spring (round
 * 8). In the editor's chunk, which lands behind the curtain (the camp's own
 * is at its cap).
 */
export function compileWalkLooks(
    props: Pick<Camp3dProps, 'houseObject' | 'houseSeeThrough' | 'setHouseSeeThrough'>,
    outline: Pick<ObjectOutline, 'outlined' | 'meshes' | 'set'> | null,
    compile: (objects: readonly THREE.Object3D[], whole: boolean) => void,
): void {
    const house = props.houseObject();
    if (house && !props.houseSeeThrough) {
        // On and off again before anything draws: a material keeps every program it has had.
        props.setHouseSeeThrough(() => true);
        compile([house], true);
        props.setHouseSeeThrough(() => false);
    }
    if (!outline || outline.outlined.length) return;
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    outline.set([box]);
    compile(outline.meshes(), false);
    outline.set([]);
    box.geometry.dispose();
    box.material.dispose();
}
