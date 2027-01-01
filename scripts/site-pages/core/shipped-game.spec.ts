/**
 * The static pages describe the game as it ships, with the art packs on.
 * Run on its own with plain node, this fails unless `shipped-game.ts` is
 * loaded first: `pnpm run test:site-pages` and `pnpm run test:dir` do.
 */
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { CRAFT_STATION_TABLE, WIKI_SECTIONS } from '../../../src/app/features/wiki/wiki.content.ts';
import { offeredCraftRecipes } from '../../../src/app/shared/config/craft-recipes.config.ts';
import { furnitureConverts, packsOn, yardPiecesOn } from '../../../src/app/shared/config/pack-assets.ts';
import { environment } from '../../../src/environments/environment.prod.ts';
import { builtSite } from './built-site.ts';
import { APP_ROOT } from './site.ts';

test('the switches stand as the production build has them', () => {
    assert.equal(packsOn(), environment.packsUrl !== '');
    assert.equal(furnitureConverts(), environment.furnitureConversion);
    assert.equal(yardPiecesOn(), environment.yardPieces);
});

test('the wiki’s tables were built after the switches, not before', () => {
    const counted = CRAFT_STATION_TABLE.rows.reduce((sum, row) => sum + Number(row[2]), 0);
    assert.equal(counted, offeredCraftRecipes().length);
    assert.ok(JSON.stringify(WIKI_SECTIONS.find(section => section.id === 'fishing')).includes('Orange telescope'));
});

test('the generator needs no flag for it: build.ts switches them on before any table is built', () => {
    const run = spawnSync(
        process.execPath,
        [
            '--experimental-transform-types', '--import', './scripts/ts-extension-resolver.mjs', '--input-type=module', '-e',
            `await import('./scripts/site-pages/core/build.ts');
             const { WIKI_SECTIONS } = await import('./src/app/features/wiki/wiki.content.ts');
             process.stdout.write(JSON.stringify(WIKI_SECTIONS.find(section => section.id === 'fishing')));`,
        ],
        { cwd: APP_ROOT, encoding: 'utf8', env: { ...process.env, NODE_OPTIONS: '', NODE_TEST_CONTEXT: undefined } },
    );
    assert.equal(run.status, 0, run.stderr);
    assert.ok(run.stdout.includes('Orange telescope') && !run.stdout.includes('Aquarium'));
});

test('the built pages describe the new rooms and only what can still be made or won', async () => {
    const { outDir } = await builtSite();
    const page = (name: string) => readFileSync(join(outDir, 'wiki', name, 'index.html'), 'utf8');
    assert.match(page('home'), /Every furnished room at Sudowoodo Wares is a set\./);
    assert.doesNotMatch(page('home'), /home editor|3D view button|Sets tab|A tent cannot be decorated/);
    assert.doesNotMatch(page('crafting'), /Lugia Statue|Bulbasaur Tent/);
    assert.match(page('fishing'), /Orange telescope/);
    assert.doesNotMatch(page('shops'), /home tables and furniture/);
});
