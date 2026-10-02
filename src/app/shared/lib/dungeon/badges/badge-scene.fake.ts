import {
    fakePhaserScene,
    makeSpriteManifest,
    type FakePhaserScene,
} from '../../../../../testing/phaser-scene.fake';
import MANIFEST from '../../../../../testing/fixtures/icon-manifest.json';

/** Real frame geometry for the badge renderer, on the shared Phaser double. */
export function fakeBadgeScene(): FakePhaserScene {
    const fake = fakePhaserScene(makeSpriteManifest(['Idle']));
    const sprite = fake.scene.add.sprite.bind(fake.scene.add);
    fake.scene.add.sprite = (...args) => {
        const created = sprite(...args);
        const sheet = MANIFEST.sheets.find(row => `sheet:icon:${row.key}` === args[2]);
        const height = sheet?.frame_height ?? 24;
        Object.defineProperty(created, 'height', { value: height });
        Object.defineProperty(created, 'displayHeight', { get: () => height * created.scaleY });
        // Keep the shared fake's string texture ledger intact for assertions,
        // while anchors expose Phaser's texture object to the measurement.
        const texture = { key: String(args[2]), frames: {}, getSourceImage: () => null };
        return new Proxy(created, {
            get: (target, key, receiver): unknown => key === 'texture'
                ? texture
                : Reflect.get(target, key, receiver),
        });
    };
    return fake;
}
