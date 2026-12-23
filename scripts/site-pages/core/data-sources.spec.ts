/**
 * The data the page tickets build from loads in plain Node, under
 * `scripts/ts-extension-resolver.mjs`, the way `build.ts` runs (#5123). A
 * module that stops loading here (a new import of Angular, Phaser or a
 * browser global at module scope) fails this spec before it fails the
 * production build.
 */
import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const SOURCES = [
    ['wiki content', '../../../src/app/features/wiki/wiki.content.ts', 'WIKI_SECTIONS'],
    ['dungeon registry', '../../../src/app/shared/config/dungeon-registry.ts', 'DUNGEON_REGISTRY'],
    ['item registry', '../../../src/app/shared/config/item-registry.ts', 'ITEM_REGISTRY'],
    ['camps', '../../../src/app/shared/config/terrain-registry.ts', 'CAMPS'],
    ['generated move data', '../../../src/app/shared/lib/pokemon-data/pmd-move-data.generated.ts', 'PMD_MOVE_DATA'],
    ['Friend Area prices', '../../../src/app/shared/lib/camp-housing/camps.config.ts', 'FRIEND_AREA_PRICE_TIER'],
    ['Friend Area names', '../../../src/app/features/wiki/lib/friend-area-home.ts', 'FRIEND_AREA_NAMES'],
    ['move mechanics audit', '../../audit-move-mechanics.ts', 'OWNER_LABEL'],
    ['move audit reference', '../../audit-move-mechanics.reference.ts', 'MD_REFERENCE'],
    ['move audit categories', '../../audit-move-mechanics.reference.ts', 'CATEGORY_TICKETS'],
    ['ability coverage audit', '../../audit-ability-coverage.ts', 'AUDIT_TRACKING'],
] as const;

for (const [what, specifier, name] of SOURCES) {
    test(`${what} (${name}) loads in Node and is not empty`, async () => {
        const module = (await import(specifier)) as Record<string, unknown>;
        const value = module[name];
        assert.ok(value && typeof value === 'object', `${name} is exported`);
        assert.ok(Object.keys(value).length > 0, `${name} has entries`);
    });
}

test('the counts the page tickets were scoped on', async () => {
    const { DUNGEON_REGISTRY } = await import('../../../src/app/shared/config/dungeon-registry.ts');
    const { CAMPS } = await import('../../../src/app/shared/config/terrain-registry.ts');
    const { WIKI_SECTIONS } = await import('../../../src/app/features/wiki/wiki.content.ts');
    assert.ok(DUNGEON_REGISTRY.every(dungeon => typeof dungeon.displayName === 'string' && dungeon.displayName.length > 0));
    assert.ok(CAMPS.length > 0);
    assert.ok(WIKI_SECTIONS.every(section => /^[a-z][a-z-]*$/.test(section.id)));
});
