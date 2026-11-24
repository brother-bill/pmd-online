import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { assetBase, DEFAULT_ASSET_BASE, describeAssetBase, resolveAssetBase } from './asset-base.ts';

test('no ASSET_BASE_URL, or an empty one, reads the default tree', () => {
    assert.deepEqual(resolveAssetBase({}), { url: DEFAULT_ASSET_BASE, fromEnv: false });
    assert.deepEqual(resolveAssetBase({ ASSET_BASE_URL: '' }), { url: DEFAULT_ASSET_BASE, fromEnv: false });
    assert.deepEqual(resolveAssetBase({ ASSET_BASE_URL: '   ' }), { url: DEFAULT_ASSET_BASE, fromEnv: false });
    assert.equal(DEFAULT_ASSET_BASE, 'https://assets.tahatime.com');
});

test('ASSET_BASE_URL wins, with its trailing slashes trimmed', () => {
    assert.deepEqual(resolveAssetBase({ ASSET_BASE_URL: 'http://localhost:8788' }), { url: 'http://localhost:8788', fromEnv: true });
    assert.deepEqual(resolveAssetBase({ ASSET_BASE_URL: ' http://localhost:8788/// ' }), { url: 'http://localhost:8788', fromEnv: true });
    assert.equal(resolveAssetBase({ ASSET_BASE_URL: 'https://example.test/tree/' }).url, 'https://example.test/tree');
});

test('anything but an http or https URL is refused before a request goes out', () => {
    assert.throws(() => resolveAssetBase({ ASSET_BASE_URL: 'localhost:8788' }), /must be an http or https URL/);
    assert.throws(() => resolveAssetBase({ ASSET_BASE_URL: 'file:///home/me/tree' }), /must be an http or https URL/);
    assert.throws(() => resolveAssetBase({ ASSET_BASE_URL: './my-tree' }), /is not a URL/);
});

test('a run prints which tree it read, and where that came from', () => {
    const lines: string[] = [];
    const url = assetBase({ script: 'audit-item-assets', env: { ASSET_BASE_URL: 'http://localhost:8788/' }, log: line => lines.push(line) });
    assert.equal(url, 'http://localhost:8788');
    assert.deepEqual(lines, ['[audit-item-assets] asset tree: http://localhost:8788 (from ASSET_BASE_URL)']);
    assert.equal(
        describeAssetBase(resolveAssetBase({}), 'x'),
        '[x] asset tree: https://assets.tahatime.com (the default; set ASSET_BASE_URL to read another tree)',
    );
});

test('the script name defaults to the running file, without its extension', () => {
    const lines: string[] = [];
    const argv1 = process.argv[1];
    process.argv[1] = '/repo/apps/pmd-online/scripts/audit-sprite-coverage.ts';
    try {
        assetBase({ env: {}, log: line => lines.push(line) });
    } finally {
        process.argv[1] = argv1;
    }
    assert.match(lines[0], /^\[audit-sprite-coverage\] asset tree: /);
});
