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
    type AuditTracking,
    type KitRequest,
    type MoveGap,
    type MoveRow,
    type MoveSources,
    type MoveUsage,
    type RunShape,
} from './audit-move-mechanics.ts';
import { AUDIT_TRACKING, CATEGORY_TICKETS, UNCHECKED_GROUP } from './audit-move-mechanics.reference.ts';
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
    // A row's own list replaces the guardian kit too (a Pit trial's `bossPitKit`).
    assert.deepEqual(bossKits(['Cosmog'], 100, false, 70, () => ['Psychic']), [
        { species: 'Cosmog', level: 100, kit: 'named', moves: ['Psychic'], boss: true },
    ]);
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

test('mainQuestShape gives Western Cave\'s Mewtwo the kit its registry row names, as the boss floor does', () => {
    const def = getDungeonById('western-cave')!;
    assert.deepEqual(
        mainQuestShape(def, []).bosses.map(boss => `${boss.species} ${boss.kit} ${boss.moves?.join('/')}`),
        ['Mewtwo named Disable/Confusion/Barrier'],
    );
});

test('enumerateMoves takes a named boss kit as written', async () => {
    const sources = fixtureSources([{ species: 'Gamma', level: 10, kit: 'named', moves: ['Barrier'], boss: true }]);
    const usage = await enumerateMoves(sources);
    assert.deepEqual([...usage.get('Barrier')!.bosses], ['Gamma']);
    assert.ok(!sources.calls.some(call => call.includes('Gamma 10')), 'no kit was built for it');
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

test('classify reads doc 06 section 3.11\'s eleven checked Scarlet and Violet TMs as their reference rows say, once a kit reaches them', () => {
    // A disc reaching each move puts it in the priority subset, which is what
    // the TM rule's spec asks of doc 83 (doc 06 section 3.11, build item 2).
    // Supercell Slam differed until crash damage on a miss landed (#6485),
    // Grassy Glide until its dash on Grassy Terrain did, and Alluring Voice
    // and Burning Jealousy until their status on a target whose stats rose
    // this turn (#7114).
    const same = [
        'Fire Pledge', 'Grass Pledge', 'Water Pledge', 'Flip Turn', 'Temper Flare', 'Tera Blast', 'Supercell Slam',
        'Grassy Glide', 'Alluring Voice', 'Burning Jealousy',
    ];
    const differs: Record<string, string> = {
        Poltergeist: 'none',
    };
    const usage = new Map<string, MoveUsage>();
    for (const name of [...same, ...Object.keys(differs)]) {
        usage.set(name, { learnset: new Set(), egg: new Set(), tm: true, enemies: new Set(['Alpha']), bosses: new Set(), dojo: new Set(), starters: new Set() });
    }
    const rows = classify(usage);
    for (const row of rows) {
        assert.equal(row.priority, true, row.name);
        assert.equal(row.unchecked, null, `${row.name} has its MD_REFERENCE row`);
        if (same.includes(row.name)) {
            assert.deepEqual(row.gaps, [], `${row.name} reads same`);
        } else {
            assert.deepEqual(row.gaps.map(gap => gap.owner), [differs[row.name]], `${row.name} differs, owned by its category`);
        }
    }
    assert.equal(rows.length, 11);
});

test('riskFlags flags the counter moves that send back at least the whole hit survived', () => {
    for (const name of ['Counter', 'Payback', 'Mirror Coat', 'Bide', 'Revenge', 'Avalanche', 'Comeuppance']) {
        assert.ok(riskFlags(name, getMoveMechanics(name)).includes('KO reflected'), name);
    }
    // Half the hit: never more than the holder had, so no reflected flag.
    assert.ok(!riskFlags('Metal Burst', getMoveMechanics('Metal Burst')).includes('KO reflected'));
    // Shell Trap answers with a strike through the damage calc, not a share of the hit.
    assert.ok(!riskFlags('Shell Trap', getMoveMechanics('Shell Trap')).includes('KO reflected'));
    assert.ok(!riskFlags('Tackle', getMoveMechanics('Tackle')).includes('KO reflected'));
});

/** A priority row for the tracking sections, with only what they read. */
function trackedRow(name: string, fields: { gaps?: MoveGap[]; unchecked?: string }): MoveRow {
    return {
        name,
        id: name.toLowerCase().replace(/[^a-z0-9]/g, ''),
        eos: false,
        categories: [],
        sources: [],
        usage: { learnset: new Set(), egg: new Set(), tm: false, enemies: new Set(['Alpha']), bosses: new Set(), dojo: new Set(), starters: new Set() },
        risks: [],
        priority: true,
        gaps: fields.gaps ?? [],
        unchecked: fields.unchecked ?? null,
    };
}

const statGap: MoveGap = { gap: 'no stage reset', owner: 'stat-stages', file: 'stat-stages.ts', source: 'https://bulbapedia.bulbagarden.net/wiki/Clear_Smog_(move)' };
const unownedGap: MoveGap = { gap: 'high crit ratio ignored', owner: 'none', file: 'combat-resolver.ts', source: 'doc 83 §4.1' };

/** The fixture audit: one category-owned difference, one unowned, three unchecked moves and one move with nothing to say. */
const trackingRows: MoveRow[] = [
    trackedRow('Clear Smog', { gaps: [statGap] }),
    trackedRow('Leaf Blade', { gaps: [unownedGap] }),
    trackedRow('Bolt Beak', { unchecked: 'Power doubles if user moves before the target.' }),
    trackedRow('Jaw Lock', { unchecked: 'Prevents both user and target from switching out.' }),
    trackedRow('Stored Power', { unchecked: ' + 20 power for each of the user\'s stat boosts.' }),
    trackedRow('Tackle', {}),
];

const tracked: AuditTracking = {
    candidates: {
        [UNCHECKED_GROUP]: { ticket: '#7001' },
        jawlock: { none: 'Rescue Team DX has no switching' },
        leafblade: { ticket: 'api-time#620' },
    },
    categories: { 'stat-stages': { ticket: '#7002' } },
};

/** The section of `text` under `## heading`, up to the next H2. */
function section(text: string, heading: string): string {
    const start = text.indexOf(`## ${heading}\n`);
    assert.notEqual(start, -1, `no ## ${heading}`);
    const end = text.indexOf('\n## ', start + 1);
    return text.slice(start, end === -1 ? undefined : end);
}

type DocFinding = { line: number; rule: string; message: string };
async function docFollowups(text: string): Promise<DocFinding[]> {
    const check = (await import(new URL('./doc-followups/check.mjs', import.meta.url).href)) as {
        checkDoc: (path: string, text: string) => DocFinding[];
    };
    return check.checkDoc('docs/design/83-move-balance-audit.md', text);
}

test('renderAudit lists each unowned difference and unchecked move under Needs a decision, name first', () => {
    const needs = section(renderAudit(trackingRows, tracked), 'Needs a decision');
    const bullets = needs.split('\n').filter(line => line.startsWith('- '));
    assert.deepEqual(
        bullets.map(line => /^- \*\*(.+?)\*\*/.exec(line)?.[1]),
        ['Leaf Blade', 'Bolt Beak', 'Jaw Lock', 'Stored Power'],
        'the unowned difference, then the unchecked moves; never a category-owned difference or a settled move',
    );
    assert.match(bullets[0], /high crit ratio ignored \(`combat-resolver\.ts`, doc 83 §4\.1\)/);
    assert.match(bullets[3], /the dex says "\+ 20 power/, 'the dex line trimmed');
});

test('renderAudit tracks every candidate under Open items: own rows, the unchecked group, and category tickets', async () => {
    const text = renderAudit(trackingRows, tracked);
    const open = section(text, 'Open items').split('\n').filter(line => line.startsWith('- '));
    assert.deepEqual(open, [
        '- api-time#620 **Leaf Blade**: high crit ratio ignored (`combat-resolver.ts`, doc 83 §4.1).',
        "- none (Rescue Team DX has no switching) **Jaw Lock**: check it against Bulbapedia's Mystery Dungeon data.",
        '- #7001 Check the 2 moves not yet checked against Bulbapedia: Bolt Beak, Stored Power. Each check adds the move to `MD_REFERENCE`.',
        "- #7002 The stat moves category's differences: Clear Smog (no stage reset).",
    ]);
    assert.deepEqual(await docFollowups(text), [], 'lint:doc-followups passes on a fully tracked audit');
});

test('renderAudit renders a candidate with no tracking row as a bullet with no ticket, which lint:doc-followups fails', async () => {
    const text = renderAudit(trackingRows, { candidates: { leafblade: { ticket: '#7003' } }, categories: {} });
    const open = section(text, 'Open items').split('\n').filter(line => line.startsWith('- '));
    assert.deepEqual(open.slice(1), [
        '- **Bolt Beak** (not yet checked against Bulbapedia) has no tracking row: add its ticket id, or none (<reason>), to `AUDIT_TRACKING` in `scripts/audit-move-mechanics.reference.ts`.',
        '- **Jaw Lock** (not yet checked against Bulbapedia) has no tracking row: add its ticket id, or none (<reason>), to `AUDIT_TRACKING` in `scripts/audit-move-mechanics.reference.ts`.',
        '- **Stored Power** (not yet checked against Bulbapedia) has no tracking row: add its ticket id, or none (<reason>), to `AUDIT_TRACKING` in `scripts/audit-move-mechanics.reference.ts`.',
        '- The stat moves category has no ticket in `CATEGORY_TICKETS` (`scripts/audit-move-mechanics.reference.ts`) for: Clear Smog (no stage reset).',
    ]);
    const findings = await docFollowups(text);
    const lines = text.split('\n');
    assert.deepEqual(
        findings.map(f => `${f.rule} ${/\*\*(.+?)\*\*|The (.+?) category/.exec(lines[f.line - 1])?.slice(1).find(Boolean)}`),
        ['a Bolt Beak', 'a Jaw Lock', 'a Stored Power', 'a stat moves'],
        'each untracked bullet fails rule (a), and every candidate is still named (no rule c)',
    );
});

test('renderAudit with no candidates says so in both sections', async () => {
    const text = renderAudit([trackedRow('Tackle', {})], tracked);
    assert.match(section(text, 'Needs a decision'), /\nNone today\.\n/);
    assert.match(section(text, 'Open items'), /\n- none \(the audit finds no difference and no unchecked move\)\n/);
    assert.deepEqual(await docFollowups(text), []);
});

test('classify reads the three moves modern learnsets put in an enemy kit (#6785), and Freeze-Dry, as their reference rows say', async () => {
    // Hawlucha, Primeape and Tauros spawn knowing the three since the dungeon
    // reads modern level-up lists. Flying Press and Freeze-Dry shared one
    // type-effectiveness seam, fixed on 2026-12-16: both are checked and
    // match, so neither is a candidate any more. Raging Bull matches too
    // since it breaks screens by Brick Break's rule (2026-12-19), and Rage
    // Fist counts the hits its user took on the floor (#7114, 2026-12-19).
    const differs: Record<string, string | null> = {
        'Flying Press': null,
        'Freeze-Dry': null,
        'Rage Fist': null,
        'Raging Bull': null,
    };
    const usage = new Map<string, MoveUsage>();
    for (const name of Object.keys(differs)) {
        usage.set(name, { learnset: new Set(['Alpha']), egg: new Set(), tm: false, enemies: new Set(['Alpha']), bosses: new Set(), dojo: new Set(), starters: new Set() });
    }
    const rows = classify(usage);
    for (const row of rows) {
        const owner = differs[row.name];
        assert.equal(row.priority, true, row.name);
        assert.equal(row.unchecked, null, `${row.name} has its MD_REFERENCE row`);
        assert.deepEqual(row.gaps.map(gap => gap.owner), owner ? [owner] : [], `${row.name}: ${owner ? `differs, owned by ${owner}` : 'matches'}`);
    }
    for (const id of ['flyingpress', 'freezedry', 'ragefist']) assert.equal(AUDIT_TRACKING[id], undefined, `${id} needs no tracking row`);
    const open = section(renderAudit(rows), 'Open items');
    assert.doesNotMatch(open, /\*\*Flying Press\*\*/);
    assert.doesNotMatch(open, /\*\*Freeze-Dry\*\*/);
    assert.doesNotMatch(open, /Rage Fist/);
    assert.deepEqual(await docFollowups(renderAudit(rows)), []);
});

test('every shipped tracking row opens with a ticket id or a reason', () => {
    for (const [key, row] of [...Object.entries(AUDIT_TRACKING), ...Object.entries(CATEGORY_TICKETS)]) {
        if ('ticket' in row) assert.match(row.ticket, /^(?:[A-Za-z][\w-]*)?#\d+$/, key);
        else assert.ok(row.none.trim().length > 0, key);
    }
});
