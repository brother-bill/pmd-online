import { describe, expect, it, vi } from 'vitest';
import { FURNITURE_REGISTRY, getFurnitureDef } from '../../../shared/config/furniture-registry';
import { fakePhaserScene, makeSpriteManifest } from '../../../../testing/phaser-scene.fake';
import { propKey } from './interior-set';
import { PlotScene } from './plot.scene';

vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

const preload = (PlotScene.prototype as unknown as { onDistrictPreload(): void }).onDistrictPreload;

function setup() {
    const fake = fakePhaserScene(makeSpriteManifest([]));
    const subject = {
        load: fake.scene.load,
        textures: fake.scene.textures,
        assetService: { getAssetUrl: (path: string) => `https://assets.example/${path}` },
        sheetLoader: { preloadManifests: vi.fn() },
        particles: { preloadManifest: vi.fn() },
    };
    return { fake, subject };
}

describe('plot furniture preload', () => {
    it('registers the real pilot strip under the key used for turned props, beside its front art', () => {
        const { fake, subject } = setup();
        const def = getFurnitureDef('driftwood_table')!;
        preload.call(subject);
        expect(fake.loads).toContainEqual({
            kind: 'image', key: propKey(def, 1),
            urls: [`https://assets.example/objects/${def.turnaround!.sheet}.png`],
        });
        expect(fake.loads).toContainEqual({
            kind: 'image', key: propKey(def, 0),
            urls: [`https://assets.example/objects/${def.baseTexture}.png`],
        });
        expect(propKey(def, 1)).not.toBe(propKey(def, 0));
        fake.flush();
        expect(fake.scene.textures.exists(propKey(def, 1))).toBe(true);
        expect(fake.scene.textures.exists(propKey(def, 0))).toBe(true);
    });

    it('loads supported strips in preference to legacy side art and rejects unsupported names', () => {
        const { fake, subject } = setup();
        const pilot = getFurnitureDef('driftwood_table')!;
        const prefixes = ['Turn2', 'Turn4', 'Turn8', 'Turn3', 'Other'];
        // The scene reads the real registry; restore temporary rows even if
        // an assertion fails, since unit workers share module state.
        try {
            for (const prefix of prefixes) {
                const id = `preload-${prefix}`;
                FURNITURE_REGISTRY[id] = {
                    ...pilot, id, rotatedTexture: 'Legacy_Side.None',
                    turnaround: { ...pilot.turnaround!, sheet: `${prefix}_fixture` },
                };
            }
            preload.call(subject);
            for (const prefix of prefixes) {
                const def = FURNITURE_REGISTRY[`preload-${prefix}`];
                const supported = ['Turn2', 'Turn4', 'Turn8'].includes(prefix);
                const loads = fake.loads.filter(load => load.key === propKey(def, 1));
                expect(loads).toEqual([{
                    kind: 'image', key: propKey(def, 1),
                    urls: [`https://assets.example/objects/${supported ? def.turnaround!.sheet : def.rotatedTexture!}.png`],
                }]);
            }
        } finally {
            for (const prefix of prefixes) delete FURNITURE_REGISTRY[`preload-${prefix}`];
        }
    });

    it('does not queue already loaded furniture again on re-entry', () => {
        const { fake, subject } = setup();
        preload.call(subject);
        fake.flush();
        const count = fake.loads.filter(load => load.key.startsWith('furniture-')).length;
        preload.call(subject);
        expect(fake.loads.filter(load => load.key.startsWith('furniture-'))).toHaveLength(count);
    });

    it('keeps animated strips out of the still-image loader', () => {
        const { fake, subject } = setup();
        preload.call(subject);
        for (const def of Object.values(FURNITURE_REGISTRY).filter(row => row.animated)) {
            expect(fake.loads.some(load => load.key === propKey(def))).toBe(false);
        }
    });
});
