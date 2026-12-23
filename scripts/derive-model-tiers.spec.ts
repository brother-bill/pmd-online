import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { test } from 'node:test';
import { GRAPHICS } from '../src/app/shared/config/graphics.config.ts';
import {
    DEFAULT_OUT, SIMPLIFY_ERRORS, assetsHome, UNSHARP, mergeManifest, parseArgs, parseTierFile, tierFileName, tierPlan, withinTarget,
} from './derive-model-tiers.ts';
import { modelFilePath } from '../src/app/shared/config/model-registry.ts';
import { parseModelManifest } from '../src/app/shared/lib/graphics/model-tiers.ts';

test('the tier plan is the slice\'s table: largest first, a small prop at 0.3 of the triangles', () => {
    assert.deepEqual(tierPlan(false, null), [
        { tier: 'high', triangles: 45_000, textureSize: 2048, webpQuality: 88, unsharpSigma: 0 },
        { tier: 'desktop', triangles: 15_000, textureSize: 1024, webpQuality: 88, unsharpSigma: 0.7 },
        { tier: 'phone', triangles: 4_000, textureSize: 512, webpQuality: 82, unsharpSigma: 0.55 },
    ]);
    assert.deepEqual(tierPlan(true, null).map(plan => plan.triangles), [13_500, 4_500, 1_200]);
    assert.deepEqual(tierPlan(false, 'desktop').map(plan => plan.tier), ['desktop']);
    assert.equal(GRAPHICS.smallPropScale, 0.3);
    // Each preset's texture size is its model tier's.
    for (const preset of Object.values(GRAPHICS.presets)) assert.equal(GRAPHICS.tiers[preset.modelTier].textureSize, preset.textureSize);
});

test('simplify stops within 15 % of the target, on the slice\'s error ladder and unsharp mask', () => {
    assert.deepEqual(SIMPLIFY_ERRORS, [0.002, 0.006, 0.02, 0.06]);
    assert.equal(withinTarget(4_600, 4_000), true);
    assert.equal(withinTarget(4_601, 4_000), false);
    assert.deepEqual(UNSHARP, { m1: 0.6, m2: 1.4 });
});

test('a tier\'s file is named as the game fetches it', () => {
    const row = { path: 'models/house_house.glb', scale: 1, yOffset: 0, status: 'shipped' as const, tiered: true };
    for (const tier of ['phone', 'desktop', 'high'] as const) {
        assert.equal(`models/${tierFileName('house_house', tier)}`, modelFilePath(row, tier));
    }
});

test('the manifest keeps every other model, adds this one\'s sizes, and reads back as the game reads it', () => {
    const base = { models: { well: { phone: 10 }, house: { phone: 1, high: 3 } } };
    const merged = mergeManifest(base, 'house', { desktop: 2, high: 30 });
    assert.deepEqual(merged, { version: 1, models: { house: { phone: 1, high: 30, desktop: 2 }, well: { phone: 10 } } });
    assert.deepEqual(parseModelManifest(JSON.parse(JSON.stringify(merged))), { models: merged.models });
    assert.deepEqual(mergeManifest(null, 'barrel', { phone: 5 }), { version: 1, models: { barrel: { phone: 5 } } });
});

test('staging defaults to the asset pipeline folder, and PMD_ASSETS_HOME wins', () => {
    assert.equal(assetsHome({}, '/home/someone'), join('/home/someone', 'pokemon-assets', 'pipeline'));
    assert.equal(assetsHome({ PMD_ASSETS_HOME: '' }, '/home/someone'), join('/home/someone', 'pokemon-assets', 'pipeline'));
    assert.equal(assetsHome({ PMD_ASSETS_HOME: '/srv/pipeline' }, '/home/someone'), '/srv/pipeline');
    assert.equal(DEFAULT_OUT, join(assetsHome(), 'staging', 'models'));
});

test('the command line: derive, KTX2 by default, anything else refused', () => {
    assert.deepEqual(parseArgs(['derive', 'house.glb', 'house_house']), {
        command: 'derive', master: join(process.cwd(), 'house.glb'), id: 'house_house', small: false, textures: 'ktx2', only: null, out: DEFAULT_OUT,
    });
    const small = parseArgs(['derive', 'torch.glb', 'beach_tiki_torch', '--small', '--textures', 'webp', '--only', 'phone', '--out', '/tmp/m']);
    assert.deepEqual(small, {
        command: 'derive', master: join(process.cwd(), 'torch.glb'), id: 'beach_tiki_torch', small: true, textures: 'webp', only: 'phone', out: '/tmp/m',
    });
    assert.throws(() => parseArgs([]), /usage/);
    assert.throws(() => parseArgs(['derive', 'a.glb']), /usage/);
    assert.throws(() => parseArgs(['derive', 'a.glb', 'House']), /lower case/);
    assert.throws(() => parseArgs(['derive', 'a.glb', 'a', '--textures', 'png']), /ktx2 or webp/);
    assert.throws(() => parseArgs(['derive', 'a.glb', 'a', '--only', 'ultra']), /--only/);
    assert.throws(() => parseArgs(['derive', 'a.glb', 'a', '--force']), /unknown option/);
    assert.throws(() => parseArgs(['upload']), /usage/);
    assert.throws(() => parseArgs(['derive', 'a.glb', 'a', '--live']), /unknown option/);
});

test('compress reads a folder of tiers and writes another, never over the files it read', () => {
    assert.deepEqual(parseArgs(['compress', '/tmp/live', '--out', '/tmp/packed']), { command: 'compress', from: '/tmp/live', out: '/tmp/packed' });
    assert.throws(() => parseArgs(['compress', '/tmp/live']), /usage/);
    assert.throws(() => parseArgs(['compress', '/tmp/live', '--out', '/tmp/live/']), /usage/);
    assert.throws(() => parseArgs(['compress', '--out', '/tmp/packed']), /usage/);
});

test('a tier file\'s name gives its id and tier, and nothing else in the folder does', () => {
    assert.deepEqual(parseTierFile('house_house.phone.glb'), { id: 'house_house', tier: 'phone' });
    for (const name of ['manifest.json', 'house_house.glb', 'house_house.ultra.glb', 'House.phone.glb']) assert.equal(parseTierFile(name), null, name);
});
