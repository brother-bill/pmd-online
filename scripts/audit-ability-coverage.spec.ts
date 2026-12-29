import { strict as assert } from 'node:assert';
import { test } from 'node:test';

import {
    AUDIT_TRACKING,
    calcCollisions,
    classify,
    holders,
    probeDamage,
    renderAudit,
    run,
    type AbilityRow,
    type AbilityState,
    type CandidateKind,
    type Holder,
    type Tracking,
} from './audit-ability-coverage.ts';

const bodies = holders();
const rows = classify(bodies);
const row = (name: string) => {
    const found = rows.find(r => r.name === name);
    assert.ok(found, name);
    return found;
};

test('the committed report is the one the script writes', () => {
    // `pnpm run audit:abilities -- --write` after any change to the table,
    // the damage path or the species' abilities.
    assert.equal(run(['--check']), 0);
});

test('the probe sees a damage half and misses an ability with none', () => {
    const jaw = probeDamage('Strong Jaw');
    assert.ok(jaw);
    assert.equal(jaw.side, 'attacker');
    assert.equal(probeDamage('Klutz'), undefined);
});

test('the reported abilities read as the players did (Discord, 2026-12-04 to 12-06)', () => {
    // Built by this pass: a row each, so the game shows its own line.
    assert.equal(row('Strong Jaw').state, 'works-damage');
    assert.equal(row('Water Bubble').state, 'works-damage');
    // Built since (#6486, part 21): Commander has no Dondozo to ride here,
    // so it raises a Dondozo teammate's stats instead, and Tatsugiri holds
    // something that works.
    assert.equal(row('Commander').state, 'works');
    assert.ok(!row('Commander').reliant.some(body => body.name === 'Tatsugiri'));
    // Built since (#6486): Fomantis held Leaf Guard alone, and it works now.
    assert.equal(row('Leaf Guard').state, 'works');
    assert.ok(!row('Leaf Guard').reliant.some(body => body.name === 'Fomantis'));
    // And Infiltrator: Dreepy's other ability works, so it was never reliant,
    // but the Cottonee line held only Infiltrator and Prankster.
    assert.equal(row('Infiltrator').state, 'works');
    assert.ok(!row('Prankster').reliant.some(body => body.name === 'Cottonee'));
    // And Healer, Audino's: Hatenna held nothing else that works, and does now.
    assert.equal(row('Healer').state, 'works');
    assert.ok(!row('Healer').reliant.some(body => body.name === 'Hatenna'));
    // And Klutz, the most common after it, with the berry abilities: Unnerve
    // was Calyrex's only ability, and Cheek Pouch the Skwovet line's and Maushold's.
    for (const name of ['Klutz', 'Unnerve', 'Cheek Pouch', 'Ripen', 'Cud Chew']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Cheek Pouch').reliant.some(body => body.name === 'Skwovet'));
    // And Prankster, the most common after them: Cottonee, Klefki and the
    // Impidimp line held nothing else that works, and do now. Armor Tail,
    // Dazzling and Queenly Majesty had only their damage half before.
    for (const name of ['Prankster', 'Triage', 'Stall', 'Mycelium Might', 'Armor Tail', 'Dazzling', 'Queenly Majesty']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Prankster').reliant.some(body => body.name === 'Klefki'));
    // And Regenerator, the most common after them, with the two other
    // abilities that act as their holder leaves the fight: Golisopod and
    // Wimpod held nothing else, and Gossifleur's Cotton Down is no longer
    // all it has.
    for (const name of ['Regenerator', 'Emergency Exit', 'Wimp Out']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Cotton Down').reliant.some(body => body.name === 'Gossifleur'));
    // And the stat changes when hit (#6486, part 8): Weak Armor had only
    // its damage half before, and Gimmighoul held Rattled alone and the
    // Wiglett line Rattled and Gooey.
    for (const name of [
        'Weak Armor', 'Stamina', 'Wind Rider', 'Rattled', 'Thermal Exchange', 'Water Compaction',
        'Cotton Down', 'Gooey', 'Justified', 'Steam Engine', 'Anger Shell', 'Berserk',
    ]) {
        assert.equal(row(name).state, 'works', name);
    }
    for (const name of ['Gimmighoul', 'Wiglett']) assert.ok(!row('Rattled').reliant.some(body => body.name === name), name);
    // And the knockout abilities (#6486, part 9): Moxie was the most common
    // ability left that did nothing, and Pyukumuku and Kingambit held
    // Innards Out and Supreme Overlord with nothing else that worked.
    for (const name of [
        'Moxie', 'Beast Boost', 'Chilling Neigh', 'Grim Neigh', 'Soul-Heart', 'Supreme Overlord', 'Innards Out',
    ]) {
        assert.equal(row(name).state, 'works', name);
    }
    // And travel speed and floor entry (#6486, part 10): Quick Feet was the
    // most common ability left that did nothing, Regigigas held Slow Start
    // with nothing else that worked, and Intrepid Sword and Dauntless Shield
    // had only their damage half.
    for (const name of ['Quick Feet', 'Slow Start', 'Supersweet Syrup', 'Intrepid Sword', 'Dauntless Shield']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Slow Start').reliant.some(body => body.name === 'Regigigas'));
    // And the afflictions the holder spreads (#6486, part 11): Poison Touch
    // was the most common ability left that did nothing, and the Salandit
    // and Glimmet lines held Corrosion and Toxic Debris with nothing else
    // that worked.
    for (const name of ['Poison Touch', 'Corrosion', 'Toxic Debris', 'Cursed Body', 'Toxic Chain', 'Poison Puppeteer']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Corrosion').reliant.some(body => body.name === 'Salandit'));
    assert.ok(!row('Toxic Debris').reliant.some(body => body.name === 'Glimmet'));
    // And the answers to a stat change (#6486, part 12): Defiant and
    // Competitive were the most common abilities left that did nothing, and
    // the Gothita line held Competitive with nothing else that worked.
    for (const name of ['Defiant', 'Competitive', 'Opportunist', 'Full Metal Body', 'Guard Dog']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Competitive').reliant.some(body => body.name === 'Gothita'));
    // And finding and taking items (#6486, part 13): Honey Gather was the
    // most common ability left that did nothing, and Yamper held Ball Fetch
    // with nothing else that worked.
    for (const name of ['Honey Gather', 'Ball Fetch', 'Magician', 'Pickpocket']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Ball Fetch').reliant.some(body => body.name === 'Yamper'));
    // And Frisk (owner 2026-12-29), declined until it showed the floor's
    // items on the map: nobody relies on a declined Frisk any more.
    assert.equal(row('Frisk').state, 'works');
    assert.deepEqual(row('Frisk').reliant, []);
    // And move type, weight and an extra hit (#6486, part 14): the three
    // that convert a Normal move and Parental Bond had only their damage
    // half, and Duraludon held Heavy Metal and Light Metal with nothing else
    // that worked.
    for (const name of ['Refrigerate', 'Aerilate', 'Pixilate']) assert.equal(row(name).state, 'works-damage', name);
    for (const name of ['Parental Bond', 'Heavy Metal', 'Light Metal', 'Stakeout']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Heavy Metal').reliant.some(body => body.name === 'Duraludon'));
    // And the highest stat, in sun or on Electric Terrain (#6486, part 15):
    // Protosynthesis was the most common ability left that did nothing, and
    // its holders and Quark Drive's had nothing else that worked.
    for (const name of ['Protosynthesis', 'Quark Drive']) assert.equal(row(name).state, 'works', name);
    assert.ok(!row('Protosynthesis').reliant.some(body => body.name === 'Great Tusk'));
    // And the damage auras (#6486, part 20): Charjabug and Stonjourner held
    // Battery and Power Spot with nothing else that worked, and the auras,
    // the Ruins, Prism Armor and Shadow Shield had only their damage half.
    for (const name of [
        'Battery', 'Power Spot', 'Friend Guard', 'Dark Aura', 'Fairy Aura', 'Aura Break',
        'Beads of Ruin', 'Sword of Ruin', 'Tablets of Ruin', 'Vessel of Ruin', 'Teravolt', 'Turboblaze',
    ]) {
        assert.equal(row(name).state, 'works', name);
    }
    for (const name of ['Prism Armor', 'Shadow Shield']) assert.equal(row(name).state, 'works-damage', name);
    assert.ok(!row('Battery').reliant.some(body => body.name === 'Charjabug'));
    assert.ok(!row('Power Spot').reliant.some(body => body.name === 'Stonjourner'));
    // With part 16's Seed Sower and Orichalcum Pulse, no ability is left
    // with only its damage half.
    assert.deepEqual(rows.filter(r => r.state === 'calc-only').map(r => r.name), []);
    // And the terrain and weather setters (#6486, part 16): Sand Spit was the
    // most common ability left that did nothing, Seed Sower and Orichalcum
    // Pulse had only their damage half, and the Tapus, Miraidon and Mega
    // Rayquaza held theirs with nothing else that worked.
    for (const name of [
        'Sand Spit', 'Seed Sower', 'Electric Surge', 'Grassy Surge', 'Misty Surge', 'Psychic Surge',
        'Hadron Engine', 'Orichalcum Pulse', 'Delta Stream',
    ]) {
        assert.equal(row(name).state, 'works', name);
    }
    for (const [name, holder] of [['Electric Surge', 'Tapu Koko'], ['Hadron Engine', 'Miraidon'], ['Delta Stream', 'Rayquaza-Mega']]) {
        assert.deepEqual(row(name).reliant, [], `${name}: ${holder}`);
    }
    // And charge, copying and partners (#6486, part 21), the last of the
    // audit: Oricorio held Dancer alone. RKS System is declined, for want of
    // a Memory to hold.
    for (const name of ['Wind Power', 'Electromorphosis', 'Dancer', 'Commander']) {
        assert.equal(row(name).state, 'works', name);
    }
    assert.ok(!row('Dancer').reliant.some(body => body.name === 'Oricorio'));
    assert.equal(row('RKS System').state, 'declined');
    // And the formes that change mid-floor (#6486, part 18): each is the one
    // ability of the one species that holds it.
    for (const name of ['Schooling', 'Shields Down', 'Hunger Switch', 'Zero to Hero', 'Stance Change', 'Tera Shift']) {
        assert.equal(row(name).state, 'works', name);
        assert.equal(row(name).reliant.length, 0, name);
    }
    // And the one-hit shields and disguises (#6486, part 19): Illusion, the
    // most common ability left that did nothing, and the three that are
    // their one species' only ability.
    for (const name of ['Illusion', 'Disguise', 'Ice Face', 'Gulp Missile']) {
        assert.equal(row(name).state, 'works', name);
        assert.equal(row(name).reliant.length, 0, name);
    }
    // And the ability swaps (#6486, part 17): Mummy left Yamask and
    // Cofagrigus with nothing that worked, Receiver Passimian and Wandering
    // Spirit Runerigus, and Trace is declined no more.
    for (const name of ['Mummy', 'Lingering Aroma', 'Wandering Spirit', 'Receiver', 'Trace']) {
        assert.equal(row(name).state, 'works', name);
        assert.equal(row(name).reliant.length, 0, name);
    }
});

test('lists no body whose second damage ability the calc never holds', () => {
    const lost = calcCollisions(rows, bodies);
    // Fixed by this pass: Thick Fat is applied outside the calc now.
    assert.ok(!lost.some(entry => entry.body.name === 'Azumarill'));
    // And Download (#6486): Porygon-Z keeps it beside Adaptability.
    assert.ok(!lost.some(entry => entry.body.name === 'Porygon-Z'));
    // And by the priority pass: Dazzling is the resolver's now, so the calc
    // holds Bruxish's Strong Jaw and loses nothing.
    assert.ok(!lost.some(entry => entry.body.name === 'Bruxish'));
    // And Alolan Persian's Technician (doc 109): its Fur Coat acts on the hits
    // it takes, so it no longer fills the calc's slot on its own attacks.
    // None is left.
    assert.deepEqual(lost, []);
});

/** A body for the tracking fixtures. */
function body(name: string, abilities: string[], inGame = true): Holder {
    return { name, num: 1, abilities, inGame };
}

/** An ability row for the tracking fixtures, with only what the sections read. */
function abilityRow(name: string, state: AbilityState, held: Holder[], extra: Partial<AbilityRow> = {}): AbilityRow {
    return { name, gen: 9, state, holders: held, reliant: [], mainSeries: `${name} in the main series.`, ...extra };
}

const alpha = body('Alpha', ['Leaf Guard']);
const beta = body('Beta', ['Healer', 'Klutz']);
const gamma = body('Gamma', ['Refrigerate', 'Pixilate'], false);
const fixtureBodies = [alpha, beta, gamma];
const probe = { side: 'defender', move: 'Tackle', hp: 1, ratio: 1.5 } as const;
/** Three inert abilities, two damage halves on one body (a collision), and one that works. */
const fixtureRows: AbilityRow[] = [
    abilityRow('Leaf Guard', 'inert', [alpha], { reliant: [alpha] }),
    abilityRow('Healer', 'inert', [beta]),
    abilityRow('Klutz', 'inert', [beta]),
    abilityRow('Refrigerate', 'calc-only', [gamma], { probe }),
    abilityRow('Pixilate', 'calc-only', [gamma], { probe }),
    abilityRow('Blaze', 'works', [body('Delta', ['Blaze'])]),
];

const fixtureTracking: Record<string, Tracking> = {
    inert: { ticket: '#7001' },
    'calc-only': { ticket: '#7002' },
    'calc-collision': { ticket: '#7003' },
    Healer: { none: 'Explorers of Sky has no allies to cure in a switch' },
    Pixilate: { ticket: 'api-time#620' },
};

/** The section of `text` under `## heading`, up to the next H2. */
function section(text: string, heading: string): string {
    const start = text.indexOf(`## ${heading}\n`);
    assert.notEqual(start, -1, `no ## ${heading}`);
    const end = text.indexOf('\n## ', start + 1);
    return text.slice(start, end === -1 ? undefined : end);
}

const bulletsOf = (text: string, heading: string) => section(text, heading).split('\n').filter(line => line.startsWith('- '));

type DocFinding = { line: number; rule: string; message: string };
async function docFollowups(text: string): Promise<DocFinding[]> {
    const check = (await import(new URL('./doc-followups/check.mjs', import.meta.url).href)) as {
        checkDoc: (path: string, text: string) => DocFinding[];
    };
    return check.checkDoc('docs/audit/ability-coverage.md', text);
}

test('renderAudit lists every candidate under Needs a decision, name first, in the report order', () => {
    const needs = bulletsOf(renderAudit(fixtureRows, fixtureBodies, fixtureTracking), 'Needs a decision');
    assert.deepEqual(
        needs.map(line => /^- \*\*(.+?)\*\*/.exec(line)?.[1]),
        ['Leaf Guard', 'Healer', 'Klutz', 'Refrigerate', 'Pixilate', 'Gamma'],
        'the inert abilities, the damage halves, then the collision; never an ability that works',
    );
    assert.match(needs[0], /does nothing; held by 1 species met in game \(1 in the dex, 1 of them with no other ability that works\)/);
    assert.match(needs[3], /only its damage half works \(into it: Tackle ×1\.50\)/);
    assert.match(needs[5], /holds only Refrigerate, so Pixilate's damage half never happens \(not met in game\)/);
});

test('renderAudit tracks every candidate under Open items: own rows first, then one bullet per kind', async () => {
    const text = renderAudit(fixtureRows, fixtureBodies, fixtureTracking);
    assert.deepEqual(bulletsOf(text, 'Open items'), [
        '- none (Explorers of Sky has no allies to cure in a switch) **Healer**: build it (it does nothing today).',
        '- api-time#620 **Pixilate**: give it a row and build the rest (only its damage half works today).',
        '- #7001 Build the 2 abilities that do nothing, most common first: Leaf Guard, Klutz.',
        '- #7002 Give the 1 ability with only their damage half a row of their own, and build the rest of each: Refrigerate.',
        '- #7003 Apply the second damage ability the calculator never sees: Gamma (Pixilate).',
    ]);
    assert.deepEqual(await docFollowups(text), [], 'lint:doc-followups passes on a fully tracked audit');
});

test('renderAudit renders a candidate with no tracking row as a bullet with no ticket, which lint:doc-followups fails', async () => {
    const text = renderAudit(fixtureRows, fixtureBodies, { inert: { ticket: '#7001' } });
    const open = bulletsOf(text, 'Open items');
    assert.deepEqual(open.slice(1), [
        '- **Refrigerate** (only its damage half) has no tracking row: add its ticket id, or none (<reason>), under its name or `calc-only` in `AUDIT_TRACKING` (`scripts/audit-ability-coverage.ts`).',
        '- **Pixilate** (only its damage half) has no tracking row: add its ticket id, or none (<reason>), under its name or `calc-only` in `AUDIT_TRACKING` (`scripts/audit-ability-coverage.ts`).',
        '- **Gamma** (a second damage ability the calculator never sees) has no tracking row: add its ticket id, or none (<reason>), under its name or `calc-collision` in `AUDIT_TRACKING` (`scripts/audit-ability-coverage.ts`).',
    ]);
    const lines = text.split('\n');
    assert.deepEqual(
        (await docFollowups(text)).map(f => `${f.rule} ${/\*\*(.+?)\*\*/.exec(lines[f.line - 1])?.[1]}`),
        ['a Refrigerate', 'a Pixilate', 'a Gamma'],
        'each untracked bullet fails rule (a), and every candidate is still named (no rule c)',
    );
});

test('renderAudit with no candidates says so in both sections', async () => {
    const text = renderAudit([fixtureRows[5]], [body('Delta', ['Blaze'])], fixtureTracking);
    assert.match(section(text, 'Needs a decision'), /\nNone today\.\n/);
    assert.match(section(text, 'Open items'), /\n- none \(the audit finds no ability left to build\)\n/);
    assert.deepEqual(await docFollowups(text), []);
});

test('every shipped tracking row opens with a ticket id or a reason, and covers every kind', () => {
    for (const [key, entry] of Object.entries(AUDIT_TRACKING)) {
        if ('ticket' in entry) assert.match(entry.ticket, /^(?:[A-Za-z][\w-]*)?#\d+$/, key);
        else assert.ok(entry.none.trim().length > 0, key);
    }
    for (const kind of ['inert', 'calc-only', 'calc-collision'] satisfies CandidateKind[]) assert.ok(AUDIT_TRACKING[kind], kind);
});

test('reads the forms a dungeon has, whose abilities no base species holds (doc 109)', () => {
    // It skipped every forme, so Gorilla Tactics' missing half was never reported.
    for (const name of ['Pastel Veil', 'Quick Draw', 'Tangling Hair', 'Surge Surfer']) assert.equal(row(name).state, 'works', name);
    assert.equal(row('Gorilla Tactics').state, 'works-damage');
    assert.deepEqual(rows.filter(r => r.state === 'inert').map(r => r.name).sort(), ['Curious Medicine', 'Mimicry']);
    assert.ok(row('Mimicry').reliant.some(holder => holder.name === 'Stunfisk-Galar'));
    // A forme no dungeon has is not counted.
    assert.ok(!bodies.some(holder => holder.name === 'Calyrex-Ice'));
});
