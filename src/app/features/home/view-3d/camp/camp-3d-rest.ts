import * as THREE from 'three';

/**
 * What a camp nobody looks at gives back to the graphics card: every picture
 * its things are painted with, and the sun's shadow map. The next draw gives
 * each to the card again. What was drawn on the card itself stays, for
 * nothing would draw it anew. A chunk of its own: only a door needs it.
 */
export function freePictures(scene: THREE.Object3D, shadows: { invalidate(): void }): void {
    scene.traverse(object => {
        if (object instanceof THREE.DirectionalLight) {
            object.shadow.map?.dispose();
            object.shadow.map = null;
        }
        const { material } = object as THREE.Mesh;
        for (const each of Array.isArray(material) ? material : material ? [material] : []) {
            const uniforms = each instanceof THREE.ShaderMaterial ? Object.values(each.uniforms).map(({ value }) => value as unknown) : [];
            for (const value of [...Object.values(each) as unknown[], ...uniforms]) {
                if (value instanceof THREE.Texture && !value.isRenderTargetTexture && !(value instanceof THREE.DepthTexture)) value.dispose();
            }
        }
    });
    shadows.invalidate();
}
