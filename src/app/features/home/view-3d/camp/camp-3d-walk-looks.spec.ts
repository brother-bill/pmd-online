import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

import { ObjectOutline } from '../../../../shared/lib/three/object-outline-rings';
import { compileWalkLooks } from './camp-3d-walk-looks';

describe('compileWalkLooks', () => {
    function props(house: THREE.Object3D | null, seeThrough = false) {
        const state = { houseSeeThrough: seeThrough, houseObject: () => house, setHouseSeeThrough: vi.fn((hides: (o: THREE.Object3D) => boolean) => { state.houseSeeThrough = hides(house!); }) };
        return state;
    }

    it('compiles the house while it is seen through and the outline\'s hull, and leaves both as they were', () => {
        const house = new THREE.Group();
        const camp = props(house);
        const outline = new ObjectOutline({ colour: 0xffcc00, widthPx: 2, name: 'camp-3d-outline' });
        const asked: { names: string[]; whole: boolean; faded: boolean }[] = [];
        compileWalkLooks(camp, outline, (objects, whole) => {
            asked.push({ names: objects.map(object => ((object as THREE.Mesh).material as THREE.Material | undefined)?.name ?? 'house'), whole, faded: camp.houseSeeThrough });
        });
        expect(asked).toEqual([
            { names: ['house'], whole: true, faded: true },
            { names: ['camp-3d-outline:hull'], whole: false, faded: false },
        ]);
        expect(camp.houseSeeThrough).toBe(false);
        expect(outline.meshes()).toEqual([]);
        outline.dispose();
    });

    it('leaves a house already seen through and a ring already drawn alone', () => {
        const camp = props(new THREE.Group(), true);
        const outline = new ObjectOutline({ colour: 0xffcc00, widthPx: 2 });
        const ringed = new THREE.Mesh(new THREE.BoxGeometry());
        outline.set([ringed]);
        const compile = vi.fn();
        compileWalkLooks(camp, outline, compile);
        compileWalkLooks(props(null), null, compile);
        expect(compile).not.toHaveBeenCalled();
        expect(camp.setHouseSeeThrough).not.toHaveBeenCalled();
        expect(outline.outlined).toEqual([ringed]);
        outline.dispose();
    });
});
