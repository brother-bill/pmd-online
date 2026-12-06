import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
    bossKits,
    classify,
    enumerateMoves,
    mainQuestShape,
    renderAudit,
    riskFlags,
    runKits,
    type KitRequest,
    type MoveSources,
    type RunShape,
} from './audit-move-mechanics.ts';
import { getMoveMechanics } from '../src/app/shared/lib/pokemon-data/pmd-move-mechanics.ts';
import { bossLevel, clampSpawnLevel, dungeonEnemyLevel, dungeonLevel, getDungeonById, type DungeonDef } from '../src/app/shared/config/dungeon-registry.ts';

/** A world of three species, two runs' kits, one dojo bout and one starter. */
function fixtureSources(kits: readonly KitRequest[]): MoveSources & { calls: string[] } {
    const calls: string[] = [];
    const levelUp: Record<string, [number, string][]> = {
        Alpha: [[1, 'Tackle'], [10, 'Ember'], [30, 'Flamethrower']],
        Beta: [[1, 'Growl'], [25, 'Fake Out']],
        Gamma: [[1, 'Splash']],
    };
    return {
        calls,
        species: ['Alpha', 'Beta', 'Gamma'],
        levelUpMoves: async (species, level) => (levelUp[species] ?? []).filter(([lv]) => lv <= level).map(([, move]) => move),
        eggMoves: async species => (species === 'Beta' ? ['Encore'] : []),
        tmMoves: ['Protect'],
        defaultMoveset: async (species, level) => {
            calls.push(`default ${species} ${level}`);
            return (levelUp[species] ?? []).filter(([lv]) => lv <= level).map(([, move]) => move).slice(-4);
        },
        bossMoveset: async (species, level, bpCap) => {
            calls.push(`boss ${species} ${level} ${bpCap}`);
            return species === 'Alpha' ? ['Flamethrower', 'Overheat'] : ['Tackle'];
        },
        enemyKits: kits,
        dojo: [
            { species: 'Gamma', level: 12, moves: ['Bone Club'] },
            { species: 'Beta', level: 30 },
        ],
        starters: ['Alpha'],
        starterLevel: 5,
        starterHorizon: 20,
    };
}

test('runKits walks every floor, keeps each species and level once, then the bosses', () => {
    const shape: RunShape = {
        floors: 3,
        spawnsOn: floor => [
            { species: 'Alpha', level: 5 + Math.floor(floor / 2) },
            { species: 'Beta', level: 7 },
        ],
        bosses: bossKits(['Gamma'], 12, false, 60),
    };
    assert.deepEqual(runKits(shape), [
        { species: 'Alpha', level: 5, kit: 'default', boss: false },
        { species: 'Beta', level: 7, kit: 'default', boss: false },
        { species: 'Alpha', level: 6, kit: 'default', boss: false },
        { species: 'Gamma', level: 12, kit: 'boss', bpCap: 60, boss: true },
    ]);
});

test('bossKits gives a swarm the level kit and a lone guardian the boss kit', () => {
    assert.deepEqual(bossKits(['Bidoof', 'Bidoof'], 8, true, 60), [
        { species: 'Bidoof', level: 8, kit: 'default', boss: true },
        { species: 'Bidoof', level: 8, kit: 'default', boss: true },
    ]);
    assert.deepEqual(bossKits(['Articuno'], 12, false, 70), [{ species: 'Articuno', level: 12, kit: 'boss', bpCap: 70, boss: true }]);
});

test('mainQuestShape reads bands, the ramp, an explicit level fitted to the floor, and the guardian', () => {
    const def: DungeonDef = {
        id: 'fixture-woods',
        index: 9,
        displayName: 'Fixture Woods',
        tileset: 'TinyWoods',
        floors: 6,
        boss: { species: 'Gamma', dexNo: 3 },
        themeTags: ['forest'],
    };
    const shape = mainQuestShape(def, [
        { species: 'Alpha', weight: 10 },
        { species: 'Beta', weight: 5, floors: [4, 6] },
        { species: 'Gamma', weight: 1, level: 99 },
    ]);
    assert.equal(shape.floors, 6);
    const dl = dungeonLevel(def.index);
    assert.deepEqual(shape.spawnsOn(1), [
        { species: 'Alpha', level: dungeonEnemyLevel(def, 1) },
        { species: 'Gamma', level: clampSpawnLevel(99, dl, 1, def.floors) },
    ]);
    assert.deepEqual(
        shape.spawnsOn(5).map(spawn => spawn.species),
        ['Alpha', 'Beta', 'Gamma'],
        'a banded entry spawns inside its band only',
    );
    assert.ok(shape.spawnsOn(1).every(spawn => spawn.level < bossLevel(dl)), 'an explicit level never reaches the boss');
    assert.equal(shape.bosses.length, 1);
    assert.equal(shape.bosses[0].kit, 'boss');
    assert.equal(shape.bosses[0].level, bossLevel(dl));
});

test('mainQuestShape fights each forme of a phases boss with its own boss kit', () => {
    const def: DungeonDef = {
        id: 'fixture-cave',
        index: 22,
        displayName: 'Fixture Cave',
        tileset: 'MeteorCave',
        floors: 4,
        boss: { species: 'Deoxys', dexNo: 386, script: 'phases', phases: ['Deoxys-Defense', 'Deoxys-Attack'] },
        themeTags: ['space'],
    };
    assert.deepEqual(
        mainQuestShape(def, []).bosses.map(boss => `${boss.species} ${boss.kit}`),
        ['Deoxys-Defense boss', 'Deoxys-Attack boss'],
    );
});

test('mainQuestShape gives Frosty Forest\'s Articuno its EoS level kit, as the boss floor does', () => {
    const def = getDungeonById('frosty-forest')!;
    assert.deepEqual(
        mainQuestShape(def, []).bosses.map(boss => `${boss.species} ${boss.kit}`),
        ['Articuno default'],
    );
});

test('enumerateMoves records every route: learnsets, eggs, TMs, enemies, bosses, the dojo and starters', async () => {
    const sources = fixtureSources([
        { species: 'Alpha', level: 12, kit: 'default', boss: false },
        { species: 'Alpha', level: 12, kit: 'default', boss: false },
        { species: 'Alpha', level: 40, kit: 'boss', bpCap: 90, boss: true },
    ]);
    const usage = await enumerateMoves(sources);

    assert.deepEqual(
        [...usage.keys()].sort(),
        ['Bone Club', 'Ember', 'Encore', 'Fake Out', 'Flamethrower', 'Growl', 'Overheat', 'Protect', 'Splash', 'Tackle'],
    );
    assert.deepEqual([...usage.get('Flamethrower')!.learnset], ['Alpha']);
    assert.deepEqual([...usage.get('Encore')!.egg], ['Beta']);
    assert.equal(usage.get('Protect')!.tm, true);
    assert.deepEqual([...usage.get('Ember')!.enemies], ['Alpha'], 'the level-12 spawn kit');
    assert.equal(usage.get('Flamethrower')!.enemies.size, 0, 'learned at 30, so no level-12 spawn has it');
    assert.deepEqual([...usage.get('Overheat')!.bosses], ['Alpha'], 'only the boss kit carries it');
    assert.deepEqual([...usage.get('Bone Club')!.dojo], ['Gamma'], 'an authored kit is taken as written');
    assert.deepEqual([...usage.get('Fake Out')!.dojo], ['Beta'], 'a bout with no kit fights with its level-30 default');
    assert.deepEqual([...usage.get('Ember')!.starters], ['Alpha'], 'learned by level 20');
    assert.equal(usage.get('Flamethrower')!.starters.size, 0, 'learned after level 20');
    assert.deepEqual([...usage.get('Tackle')!.starters], ['Alpha'], 'the level-5 kit');

    assert.equal(sources.calls.filter(call => call === 'default Alpha 12').length, 1, 'one kit build per species and level');
    assert.ok(sources.calls.includes('boss Alpha 40 90'), 'a boss kit is built at its own cap');
});

test('classify puts used and risk-flagged moves in the priority subset and names who owns each gap', async () => {
    const usage = await enumerateMoves(
        fixtureSources([{ species: 'Beta', level: 30, kit: 'default', boss: false }]),
    );
    const rows = classify(usage);
    const row = (name: string) => rows.find(r => r.name === name)!;

    assert.deepEqual(rows.map(r => r.name), [...rows.map(r => r.name)].sort((a, b) => a.localeCompare(b, 'en')));
    assert.equal(row('Fake Out').priority, true, 'an enemy kit carries it');
    assert.ok(row('Fake Out').risks.includes('chain cringe'));
    assert.ok(row('Fake Out').sources.includes('cringe chance eos'), 'EoS cringe chance, not the dex 100%');
    assert.equal(row('Splash').priority, false, 'learnset only, no risk');
    assert.deepEqual(row('Splash').gaps, []);
    assert.equal(row('Protect').priority, false);

    const text = renderAudit(rows);
    assert.match(text, /^# 83a\. Move balance audit/);
    assert.match(text, /\| Fake Out \| ✓ \| flinch, range \|/);
});

test('riskFlags flags the counter moves that send back at least the whole hit survived', () => {
    for (const name of ['Counter', 'Payback', 'Mirror Coat', 'Bide', 'Revenge', 'Avalanche', 'Comeuppance']) {
        assert.ok(riskFlags(name, getMoveMechanics(name)).includes('KO reflected'), name);
    }
    // Half the hit: never more than the holder had, so no reflected flag.
    assert.ok(!riskFlags('Metal Burst', getMoveMechanics('Metal Burst')).includes('KO reflected'));
    assert.ok(!riskFlags('Tackle', getMoveMechanics('Tackle')).includes('KO reflected'));
});
