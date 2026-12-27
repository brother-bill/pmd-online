import { initialFloorState, upsertPeer } from './floor-state';
import {
    fitStrikeOutcome,
    parseCombatSheet,
    parseFloorEvent,
    parseFloorIntent,
    parseFloorSnapshot,
    parseIntentEnvelope,
    parseLogLine,
    parseMissionPlanResponse,
} from './parse';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CombatSheet, FloorEventBody, FloorIntent, ReplicatedHit } from './protocol';

/**
 * The host-authoritative combat wire (doc 55 §4.2, ticket 3): every new kind
 * has a parse row, and each row both passes the game's own traffic and
 * refuses a forged or oversize payload. Nothing sends these yet — tickets
 * 5–9 do — so this spec is what holds the contract until they land.
 */

/** Through JSON, the way the bytes actually cross the wire. */
const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

const event = (body: unknown) => parseFloorEvent(wire({ seq: 7, floor: 2, body }));

const SHEET: CombatSheet = {
    species: 'Cyndaquil',
    level: 12,
    levelCap: 10,
    hp: 30,
    maxHp: 34,
    atk: 20,
    def: 15,
    spAtk: 24,
    spDef: 18,
    speed: 22,
    ability: 'Blaze',
    heldItem: 'power_band',
    iqSkills: ['Type-Advantage Master'],
    statuses: ['burn'],
    statStages: { atk: 12, def: 10, accuracy: 8 },
    combatBonuses: { atk: 3, spAtk: 2 },
    gender: 'M',
    travelSpeed: 1,
    moves: ['Ember', 'Tackle', 'Smokescreen'],
    moveLinks: [true, false],
    charging: 'Solar Beam',
    lastDamageTaken: { physical: 7 },
};

const HIT: ReplicatedHit = {
    targetEnemyId: 'enemy-3',
    damage: 18,
    crit: true,
    eff: 2,
    status: ['burn'],
    boosts: { def: -2 },
    hpAfter: 4,
    fainted: false,
};

const STRIKE_RESOLVED: FloorEventBody = {
    kind: 'strikeResolved',
    peerId: 'bbb-peer',
    seq: 41,
    moveName: 'Ember',
    direction: 'up-right',
    at: { x: 6, y: 5 },
    spd: 1,
    strikes: [
        {
            vfx: [{ particleKey: 'ember', attacker: { x: 6, y: 5 }, target: { x: 7, y: 4 } }],
            sfx: { outcome: 'hit', eff: 2, impactMs: 120 },
            hits: [HIT],
        },
        { vfx: [], hits: [{ targetEnemyId: 'enemy-3', damage: 0, miss: true }] },
    ],
    self: { damage: 3, heal: 1, status: ['burn'], boosts: { atk: 1 } },
    log: [
        { key: 'dungeon.log.attack.used', params: { name: 'Cyndaquil', move: 'Ember' } },
        {
            key: 'dungeon.log.stat.fell',
            params: { name: 'Rattata', stat: { key: 'dungeon.log.stat.name.def' }, amount: 2 },
        },
    ],
};

/** A `{ key }` chain `levels` deep: the line, its param, that param's param… */
function nested(levels: number): unknown {
    let line: unknown = { key: 'dungeon.log.stat.name.atk' };
    for (let i = 1; i < levels; i++) line = { key: 'dungeon.log.stat.rose', params: { stat: line } };
    return line;
}

describe('host-authoritative combat: intents (doc 55 §4.2)', () => {
    const intents: FloorIntent[] = [
        {
            kind: 'strike',
            moveName: 'Ember',
            direction: 'up-right',
            spd: 2,
            sheet: SHEET,
            hitDelayMs: 300,
            animMs: 640,
        },
        {
            kind: 'strike',
            moveName: 'Ember',
            paidMoves: ['Ember', 'Growl'],
            direction: 'down',
            sheet: { moves: ['Ember', 'Tackle', 'Growl'], moveLinks: [true, true] },
        },
        { kind: 'strike', direction: 'down', sheet: {} },
        { kind: 'strike', struggle: true, direction: 'down', sheet: {} },
        {
            kind: 'useItem',
            itemKey: 'oran_berry',
            target: 'ccc-friend',
            spd: 1,
            sheet: SHEET,
            action: 'use',
            direction: 'up-right',
        },
        { kind: 'useItem', itemKey: 'oran_berry' },
        {
            kind: 'throwItem',
            itemKey: 'gravelerock',
            direction: 'right',
            spd: 1,
            sheet: SHEET,
            hitDelayMs: 220,
            animMs: 520,
        },
        { kind: 'peerCue', cue: 'levelUp', level: 13 },
        { kind: 'peerCue', cue: 'megaEvolve', forme: 'Mega-X' },
        { kind: 'peerCue', cue: 'eat' },
        { kind: 'peerCue', cue: 'give', itemKey: 'power_band', targetPeerId: 'ccc-friend' },
    ];

    it.each(intents.map(intent => [intent.kind, intent] as const))('%s round-trips', (_kind, intent) => {
        expect(parseFloorIntent(wire(intent))).toEqual(intent);
    });

    it('a strike rides the ordinary envelope, whose seq is its action id', () => {
        const envelope = { from: 'bbb-peer', floor: 2, seq: 41, sentAt: 1000, intent: intents[0] };
        expect(parseIntentEnvelope(wire(envelope))).toEqual(envelope);
    });

    it.each([
        ['no sheet', { kind: 'strike', direction: 'down' }],
        ['a sheet that is not a record', { kind: 'strike', direction: 'down', sheet: [] }],
        ['a direction that is not one of the eight', { kind: 'strike', direction: 'north', sheet: {} }],
        ['an empty move name', { kind: 'strike', moveName: '', direction: 'down', sheet: {} }],
        ['Struggle beside a move name', { kind: 'strike', struggle: true, moveName: 'Ember', direction: 'down', sheet: {} }],
        ['a Struggle flag that is not true', { kind: 'strike', struggle: 1, direction: 'down', sheet: {} }],
        ['a paid move that is not on the sheet', { kind: 'strike', moveName: 'Ember', paidMoves: ['Ember', 'Surf'], direction: 'down', sheet: { moves: ['Ember'] } }],
        ['paid moves past the longest chain', { kind: 'strike', moveName: 'Ember', paidMoves: Array(BALANCE.maxLinkedMoves + 1).fill('Ember'), direction: 'down', sheet: { moves: ['Ember'] } }],
        ['paid moves that are not a list', { kind: 'strike', moveName: 'Ember', paidMoves: 'Ember', direction: 'down', sheet: { moves: ['Ember'] } }],
        ['paid moves beside the regular attack', { kind: 'strike', paidMoves: ['Ember'], direction: 'down', sheet: { moves: ['Ember'] } }],
        ['a forged swing length', { kind: 'strike', direction: 'down', sheet: {}, animMs: 600_000 }],
        ['a throw without a valid combat sheet', { kind: 'throwItem', direction: 'down', itemKey: 'gravelerock', sheet: { gender: 'X' } }],
        ['a throw with an invalid direction', { kind: 'throwItem', direction: 'north', itemKey: 'gravelerock', sheet: {} }],
        ['an item this build does not know', { kind: 'useItem', itemKey: 'master_ball_9000' }],
        ['an item use with an invalid facing', { kind: 'useItem', itemKey: 'oran_berry', direction: 'north' }],
        ['a malformed sheet on an item use', { kind: 'useItem', itemKey: 'oran_berry', sheet: { gender: 'X' } }],
        ['an unknown cue', { kind: 'peerCue', cue: 'dance' }],
        ['a level past every bound', { kind: 'peerCue', cue: 'levelUp', level: 1e9 }],
    ])('refuses %s', (_why, raw) => {
        expect(parseFloorIntent(wire(raw))).toBeNull();
    });
});

describe('the CombatSheet validator clamps numbers and refuses shapes', () => {
    it('passes an honest body through unchanged', () => {
        expect(parseCombatSheet(wire(SHEET))).toEqual(SHEET);
    });

    it('clamps every number into its bound instead of refusing the body', () => {
        expect(
            parseCombatSheet({
                level: 999,
                levelCap: 0,
                hp: 90,
                maxHp: 40,
                atk: -5,
                speed: 5e9,
                statStages: { atk: 30, def: -3, speed: 10.6 },
                combatBonuses: { atk: 5e9 },
                travelSpeed: 9,
                lastDamageTaken: { special: -4, physical: 5e9 },
            }),
        ).toEqual({
            level: 200,
            levelCap: 1,
            hp: 40,
            maxHp: 40,
            atk: 0,
            speed: 1_000_000,
            statStages: { atk: 20, def: 0, speed: 11 },
            combatBonuses: { atk: 1_000_000 },
            travelSpeed: 4,
            lastDamageTaken: { special: 0, physical: 1_000_000 },
        });
        expect(parseCombatSheet({ travelSpeed: 0.1 })).toEqual({ travelSpeed: 0.5 });
    });

    it.each([
        ['a non-number stat', { atk: '20' }],
        ['NaN, which JSON turns into null', wire({ hp: NaN })],
        ['Infinity', { level: Infinity }],
        ['a stage key the engine does not have', { statStages: { luck: 10 } }],
        ['a bonus key the engine does not have', { combatBonuses: { hp: 10 } }],
        ['an oversize species label', { species: 'x'.repeat(65) }],
        ['an IQ skill list longer than the IQ table', { iqSkills: Array.from({ length: 200 }, (_, i) => `s${i}`) }],
        ['a status list that is not a list', { statuses: 'burn' }],
        ['a gender that is neither M nor F', { gender: 'N' }],
        ['a moveset longer than four slots', { moves: ['A', 'B', 'C', 'D', 'E'] }],
        ['a link flag that is not a boolean', { moveLinks: [1] }],
        ['an empty charging move', { charging: '' }],
        ['a damage memory for a category that does not exist', { lastDamageTaken: { status: 3 } }],
        ['a forme species that is not a label', { formeSpecies: 7 }],
        ['an empty forme species', { formeSpecies: '' }],
    ])('refuses %s', (_why, raw) => {
        expect(parseCombatSheet(raw)).toBeNull();
    });

    it("keeps a move's forme the battle-formes table names, in the table's spelling", () => {
        const sheet = { species: 'Meloetta', formeSpecies: 'Meloetta-Pirouette' };
        expect(parseCombatSheet(wire(sheet))).toEqual(sheet);
        expect(parseCombatSheet({ formeSpecies: 'meloetta pirouette' })).toEqual({ formeSpecies: 'Meloetta-Pirouette' });
    });

    it('clamps a forme the table does not name to none, the base forme, rather than refuse the body', () => {
        expect(parseCombatSheet({ species: 'Deoxys', formeSpecies: 'Deoxys-Attack' })).toEqual({
            species: 'Deoxys',
        });
    });

    it("keeps an ability's forme, which the table names beside the moves' (#6486, part 18)", () => {
        expect(parseCombatSheet({ species: 'Aegislash', formeSpecies: 'aegislash-blade' })).toEqual({
            species: 'Aegislash',
            formeSpecies: 'Aegislash-Blade',
        });
    });
});

describe('CombatSheet.moveRanks: clamped slot by slot, never refused (doc 87 §6)', () => {
    it('passes an honest rank list through, parallel to the moves', () => {
        const sheet = { moves: ['Ember', 'Tackle', 'Smokescreen'], moveRanks: [3, 1, 1] };
        expect(parseCombatSheet(wire(sheet))).toEqual(sheet);
    });

    it('clamps each entry to 1..5 rather than refusing the sheet', () => {
        expect(
            parseCombatSheet({ moves: ['A', 'B', 'C', 'D'], moveRanks: [9, 0, -3, 2.7] }),
        ).toEqual({ moves: ['A', 'B', 'C', 'D'], moveRanks: [5, 1, 1, 2] });
    });

    it('reads an entry that is not a finite number as rank 1', () => {
        expect(parseCombatSheet(wire({ moveRanks: ['5', null, NaN, true] }))).toEqual({ moveRanks: [1, 1, 1, 1] });
        expect(parseCombatSheet({ moveRanks: [Infinity, 4] })).toEqual({ moveRanks: [1, 4] });
    });

    it('leaves a sheet without the field without it: every move at rank 1, as an older build sends', () => {
        const sheet = parseCombatSheet(wire({ ...SHEET }));
        expect(sheet).toEqual(SHEET);
        expect(sheet).not.toHaveProperty('moveRanks');
    });

    it('keeps the first four slots of an extra-long list, and the rest of the sheet', () => {
        expect(parseCombatSheet(wire({ ...SHEET, moveRanks: [2, 3, 4, 5, 5, 5, 5, 5, 5] }))).toEqual({
            ...SHEET,
            moveRanks: [2, 3, 4, 5],
        });
        expect(parseCombatSheet({ moveRanks: Array.from({ length: 10_000 }, () => 5) })?.moveRanks).toHaveLength(4);
    });

    it('drops a field that is not a list, rather than refuse the strike it rides', () => {
        expect(parseCombatSheet({ species: 'Cyndaquil', moveRanks: 5 })).toEqual({ species: 'Cyndaquil' });
        expect(parseCombatSheet({ species: 'Cyndaquil', moveRanks: { Ember: 5 } })).toEqual({ species: 'Cyndaquil' });
    });
});

describe('strikeResolved.foeHurtBy: the moves the attacker earns its own rank points from (doc 87 §6)', () => {
    it('round-trips a linked chain’s list, in cast order', () => {
        const body = { ...STRIKE_RESOLVED, foeHurtBy: ['Ember', 'Tackle'] };
        expect(event(body)?.body).toEqual(body);
    });

    it('leaves an older host’s event without it', () => {
        expect(event(STRIKE_RESOLVED)?.body).not.toHaveProperty('foeHurtBy');
    });

    it.each([
        ['a list that is not a list', 'Ember'],
        ['a move that is not a label', [7]],
        ['a list longer than a moveset', ['A', 'B', 'C', 'D', 'E']],
        ['an empty list', []],
    ])('drops %s and keeps the outcome', (_why, foeHurtBy) => {
        expect(event({ ...STRIKE_RESOLVED, foeHurtBy })?.body).toEqual(STRIKE_RESOLVED);
    });
});

describe('host-authoritative combat: events (doc 55 §4.2)', () => {
    const bodies: FloorEventBody[] = [
        STRIKE_RESOLVED,
        {
            kind: 'strikeResolved',
            peerId: 'aaa-host',
            seq: 1,
            moveName: 'attack',
            direction: 'down',
            at: { x: 1, y: 1 },
            strikes: [],
            log: [],
        },
        {
            kind: 'strikeResolved',
            peerId: 'aaa-host',
            seq: 2,
            moveName: 'Tackle',
            regular: true,
            direction: 'down',
            at: { x: 1, y: 1 },
            strikes: [],
            log: [],
        },
        { kind: 'enemyDefeated', enemyId: 'enemy-3', byPeerId: 'bbb-peer', participants: ['bbb-peer'], regularOnly: true },
        { kind: 'enemyDefeated', enemyId: 'enemy-4', byPeerId: 'bbb-peer', regularOnly: false },
        { kind: 'strikeRefused', peerId: 'bbb-peer', seq: 41, reason: 'allowance' },
        { kind: 'strikeRefused', peerId: 'bbb-peer', seq: 42, reason: 'sheet' },
        {
            kind: 'itemUsed',
            peerId: 'bbb-peer',
            seq: 43,
            itemKey: 'oran_berry',
            action: 'throw',
            direction: 'up-right',
            at: { x: 6, y: 5 },
            flight: { from: { x: 6, y: 5 }, to: { x: 8, y: 3 }, pierce: true, impactMs: 180 },
            displacement: { from: { x: 7, y: 4 }, to: { x: 6, y: 4 } },
            vfx: [{ particleKey: 'oran', attacker: { x: 6, y: 5 }, target: { x: 7, y: 4 } }],
            spd: 1,
            hits: [HIT],
            self: { heal: 10 },
            log: [{ key: 'dungeon.log.item.warped', params: { name: 'Rattata' } }],
        },
        { kind: 'itemUsed', peerId: 'bbb-peer', seq: 44, itemKey: 'oran_berry', log: [] },
        { kind: 'peerCue', peerId: 'bbb-peer', cue: 'levelUp', level: 13 },
        { kind: 'peerCue', peerId: 'bbb-peer', cue: 'megaEvolve', forme: 'Mega' },
        { kind: 'peerCue', peerId: 'bbb-peer', cue: 'give', itemKey: 'power_band', targetPeerId: 'ccc-friend' },
        { kind: 'peerCue', peerId: 'bbb-peer', cue: 'formeChange', forme: 'Meloetta-Pirouette' },
        { ...STRIKE_RESOLVED, moveName: 'Relic Song', self: { forme: 'Meloetta-Pirouette' } },
    ];

    it.each(bodies.map(body => [body.kind, body] as const))('%s round-trips', (_kind, body) => {
        expect(event(body)).toEqual({ seq: 7, floor: 2, body });
    });

    it("keeps a strike's self forme only when the battle-formes table names it, and refuses a non-label", () => {
        const spelled = event({ ...STRIKE_RESOLVED, self: { forme: 'meloetta' } })?.body;
        expect(spelled?.kind === 'strikeResolved' ? spelled.self : undefined).toEqual({ forme: 'Meloetta' });
        const unknown = event({ ...STRIKE_RESOLVED, self: { heal: 2, forme: 'Deoxys-Attack' } })?.body;
        expect(unknown?.kind === 'strikeResolved' ? unknown.self : undefined).toEqual({ heal: 2 });
        // Stance Change's Blade Forme rides back from the floor host (#6486, part 18).
        const blade = event({ ...STRIKE_RESOLVED, self: { forme: 'Aegislash-Blade' } })?.body;
        expect(blade?.kind === 'strikeResolved' ? blade.self : undefined).toEqual({ forme: 'Aegislash-Blade' });
        expect(event({ ...STRIKE_RESOLVED, self: { forme: 3 } })).toBeNull();
    });

    it("keeps a strike's self ability only when the dex knows it, and refuses a non-label (#6486, part 17)", () => {
        const mummy = event({ ...STRIKE_RESOLVED, self: { ability: 'mummy' } })?.body;
        expect(mummy?.kind === 'strikeResolved' ? mummy.self : undefined).toEqual({ ability: 'Mummy' });
        const unknown = event({ ...STRIKE_RESOLVED, self: { heal: 2, ability: 'Not An Ability' } })?.body;
        expect(unknown?.kind === 'strikeResolved' ? unknown.self : undefined).toEqual({ heal: 2 });
        expect(event({ ...STRIKE_RESOLVED, self: { ability: 3 } })).toBeNull();
    });

    it("carries the moves a strike got sealed, and refuses a list that is not one (doc 88 §8 EX-6b)", () => {
        const sealed = event({ ...STRIKE_RESOLVED, self: { sealed: ['Tackle'] } })?.body;
        expect(sealed?.kind === 'strikeResolved' ? sealed.self : undefined).toEqual({ sealed: ['Tackle'] });
        expect(event({ ...STRIKE_RESOLVED, self: { sealed: 'Tackle' } })).toBeNull();
        expect(event({ ...STRIKE_RESOLVED, self: { sealed: ['Tackle', 3] } })).toBeNull();
        expect(event({ ...STRIKE_RESOLVED, self: { sealed: Array(20).fill('Tackle') } })).toBeNull();
    });

    it('carries hpAfter and fainted on an enemyActed hit, and leaves an older host\'s hit as it was', () => {
        const fresh = event({
            kind: 'enemyActed', enemyId: 'enemy-3', action: 'attack', direction: 'down',
            hits: [{ targetEnemyId: 'enemy-4', damage: 9, hpAfter: 0, fainted: true }],
        });
        expect(fresh?.body).toMatchObject({ hits: [{ hpAfter: 0, fainted: true }] });

        const legacy = event({
            kind: 'enemyActed', enemyId: 'enemy-3', action: 'attack', direction: 'down',
            hits: [{ targetPeerId: 'bbb-peer', damage: 9 }],
        });
        const hit = legacy?.body.kind === 'enemyActed' ? legacy.body.hits?.[0] : undefined;
        expect(hit).toBeDefined();
        expect('hpAfter' in hit!).toBe(false);
        expect('fainted' in hit!).toBe(false);
    });

    // Doc 55 ticket 8's follow-up: a thrown Lum Berry's cure and a thrown
    // Doom Seed's level ride the hit, so every copy of the enemy agrees.
    const THROWN: Extract<FloorEventBody, { kind: 'itemUsed' }> = {
        kind: 'itemUsed', peerId: 'bbb-peer', seq: 46, itemKey: 'lum_berry', action: 'throw',
        hits: [{ targetEnemyId: 'enemy-3', damage: 0, cured: ['sleep', 'poison'], levelAfter: 6, hpAfter: 30 }],
        log: [{ key: 'dungeon.log.item.level-down', params: { name: 'Rattata', item: 'Doom Seed', level: 6 } }],
    };
    const thrownHit = (over: Record<string, unknown>) => ({ ...THROWN, hits: [{ ...THROWN.hits![0], ...over }] });

    it('carries a hit’s cured statuses and level, and leaves an older host’s hit without them', () => {
        expect(event(THROWN)).toEqual({ seq: 7, floor: 2, body: THROWN });
        const legacy = event({ ...THROWN, hits: [{ targetEnemyId: 'enemy-3', damage: 0, hpAfter: 30 }] });
        const hit = legacy?.body.kind === 'itemUsed' ? legacy.body.hits?.[0] : undefined;
        expect(hit).toBeDefined();
        expect('cured' in hit!).toBe(false);
        expect('levelAfter' in hit!).toBe(false);
    });

    it('carries the forme a hit left the target’s ability in, only as the battle-formes table spells one (#6486, part 19)', () => {
        const busted = event(thrownHit({ formeAfter: 'mimikyu-busted' }))?.body;
        const hit = busted?.kind === 'itemUsed' ? busted.hits?.[0] : undefined;
        expect(hit?.formeAfter).toBe('Mimikyu-Busted');
        const unknown = event(thrownHit({ formeAfter: 'Pikachu-Rock-Star' }))?.body;
        const kept = unknown?.kind === 'itemUsed' ? unknown.hits?.[0] : undefined;
        // An unknown forme costs the field, never the hit.
        expect(kept).toEqual(THROWN.hits![0]);
    });

    it('carries the warp a player\'s own bag item rolled, for a player only and only as `true` (doc 88 §8 EX-6c)', () => {
        const read = (over: Record<string, unknown>) => {
            const body = event(thrownHit(over))?.body;
            return body?.kind === 'itemUsed' ? body.hits?.[0] : undefined;
        };
        expect(read({ targetEnemyId: undefined, targetPeerId: 'p2', warp: true })?.warp).toBe(true);
        expect(read({ warp: true })).toEqual(THROWN.hits![0]);
        expect(read({ targetEnemyId: undefined, targetPeerId: 'p2', warp: 'yes' })).not.toHaveProperty('warp');
    });

    it('carries the type a player\'s own bag item took, for a player only and only one of the 18 (doc 88 §8 EX-6g)', () => {
        const read = (over: Record<string, unknown>) => {
            const body = event(thrownHit(over))?.body;
            return body?.kind === 'itemUsed' ? body.hits?.[0] : undefined;
        };
        expect(read({ targetEnemyId: undefined, targetPeerId: 'p2', typeShift: 'Ghost' })?.typeShift).toBe('Ghost');
        expect(read({ typeShift: 'Ghost' })).toEqual(THROWN.hits![0]);
        expect(read({ targetEnemyId: undefined, targetPeerId: 'p2', typeShift: 'Sound' })).not.toHaveProperty('typeShift');
    });

    it('drops a hit field it does not know — how an older client reads a newer host’s hit', () => {
        const body = event(thrownHit({ fromTheFuture: ['x'] }))?.body;
        const hit = body?.kind === 'itemUsed' ? body.hits?.[0] : undefined;
        expect(hit).toEqual(THROWN.hits![0]);
    });

    it.each([
        ['a cured field that is not a list', thrownHit({ cured: 'sleep' })],
        ['a cured status that is not a label', thrownHit({ cured: [7] })],
        ['a cured list past its bound', thrownHit({ cured: Array.from({ length: 200 }, () => 'sleep') })],
        ['a level of 0', thrownHit({ levelAfter: 0 })],
        ['a level past the wire’s bound', thrownHit({ levelAfter: 201 })],
        ['a fractional level', thrownHit({ levelAfter: 6.5 })],
        ['a level that is not a number', thrownHit({ levelAfter: '6' })],
    ])('refuses a thrown hit with %s', (_why, body) => {
        expect(event(body)).toBeNull();
    });

    const resolved = (over: Record<string, unknown>) => ({ ...STRIKE_RESOLVED, ...over });
    const swing = STRIKE_RESOLVED.kind === 'strikeResolved' ? STRIKE_RESOLVED.strikes[0] : undefined;

    it.each([
        ['a seq of 0 (envelope seqs start at 1)', resolved({ seq: 0 })],
        ['no tile', resolved({ at: undefined })],
        ['no log', resolved({ log: undefined })],
        ['a strikes list past its bound', resolved({ strikes: Array.from({ length: 17 }, () => swing) })],
        ['a log past its bound', resolved({ log: Array.from({ length: 65 }, () => ({ key: 'dungeon.log.x' })) })],
        [
            'a swing with too many hits',
            resolved({ strikes: [{ vfx: [], hits: Array.from({ length: 33 }, () => HIT) }] }),
        ],
        ['a swing without its vfx list', resolved({ strikes: [{ hits: [] }] })],
        ['a negative hpAfter', resolved({ strikes: [{ vfx: [], hits: [{ ...HIT, hpAfter: -1 }] }] })],
        ['a fractional hpAfter', resolved({ strikes: [{ vfx: [], hits: [{ ...HIT, hpAfter: 1.5 }] }] })],
        ['a non-boolean fainted', resolved({ strikes: [{ vfx: [], hits: [{ ...HIT, fainted: 1 }] }] })],
        [
            'a malformed item flight',
            {
                kind: 'itemUsed', peerId: 'bbb-peer', seq: 45, itemKey: 'oran_berry', log: [],
                flight: { from: { x: 1, y: 1 }, to: { x: 2, y: 2 }, pierce: 'yes' },
            },
        ],
        [
            'a malformed hit displacement',
            resolved({ strikes: [{ vfx: [], hits: [{ ...HIT, displacement: { from: { x: 1, y: 1 } } }] }] }),
        ],
        ['an item use with an invalid impact timing', { kind: 'itemUsed', peerId: 'p', seq: 1, itemKey: 'oran_berry', log: [], hitDelayMs: 600_000 }],
        ['negative self-damage', resolved({ self: { damage: -4 } })],
        ['a log line outside the combat log', resolved({ log: [{ key: 'story.hub.welcome' }] })],
        ['an unknown refusal', { kind: 'strikeRefused', peerId: 'bbb-peer', seq: 1, reason: 'because' }],
        ['an item use without its log', { kind: 'itemUsed', peerId: 'bbb-peer', seq: 1, itemKey: 'oran_berry' }],
        ['an item use of an unknown item', { kind: 'itemUsed', peerId: 'p', seq: 1, itemKey: 'nope', log: [] }],
        ['a cue event without its peer', { kind: 'peerCue', cue: 'eat' }],
    ])('refuses %s', (_why, body) => {
        expect(event(body)).toBeNull();
    });
});

describe('per-hit log grouping: ReplicatedHit.logTo (doc 55 §4.2)', () => {
    const line = (n: number) => ({ key: 'dungeon.log.attack.used', params: { n } });
    const LOG = [line(0), line(1), line(2), line(3)];
    /** A two-swing strike: hits a, b in the first swing, c in the second. */
    const strike = (a?: unknown, b?: unknown, c?: unknown) => ({
        ...STRIKE_RESOLVED,
        strikes: [
            { vfx: [], hits: [{ ...HIT, logTo: a }, { targetEnemyId: 'enemy-4', damage: 3, logTo: b }] },
            { vfx: [], hits: [{ targetEnemyId: 'enemy-5', damage: 0, miss: true, logTo: c }] },
        ],
        log: LOG,
    });
    const strikeLogTo = (body: unknown) => {
        const parsed = event(body)?.body;
        expect(parsed?.kind).toBe('strikeResolved');
        return parsed?.kind === 'strikeResolved'
            ? parsed.strikes.flatMap(s => s.hits).map(hit => ('logTo' in hit ? hit.logTo : 'absent'))
            : [];
    };
    const item = (hits: unknown[]) => ({
        kind: 'itemUsed', peerId: 'bbb-peer', seq: 47, itemKey: 'oran_berry', action: 'throw', hits, log: LOG,
    });
    const itemLogTo = (body: unknown) => {
        const parsed = event(body)?.body;
        expect(parsed?.kind).toBe('itemUsed');
        return parsed?.kind === 'itemUsed' ? (parsed.hits ?? []).map(hit => ('logTo' in hit ? hit.logTo : 'absent')) : [];
    };

    it('round-trips a valid grouping across the strikes, equal ends and the full log included', () => {
        const body = strike(1, 1, 4);
        expect(event(body)).toEqual({ seq: 7, floor: 2, body });
        expect(strikeLogTo(strike(0, 2, 3))).toEqual([0, 2, 3]);
        expect(itemLogTo(item([{ ...HIT, logTo: 2 }, { targetEnemyId: 'enemy-4', damage: 1, logTo: 4 }]))).toEqual([2, 4]);
    });

    it('leaves a hit without the field as it was, and checks the next one against the last that had it', () => {
        expect(strikeLogTo(strike(2, undefined, 3))).toEqual([2, 'absent', 3]);
        expect(strikeLogTo(strike(undefined, undefined, undefined))).toEqual(['absent', 'absent', 'absent']);
    });

    it.each([
        ['past the log’s end', strike(1, 5, 4), [1, 'absent', 4]],
        ['past the wire’s log bound', strike(1, 65, 4), [1, 'absent', 4]],
        ['negative', strike(-1, 2, 4), ['absent', 2, 4]],
        ['fractional', strike(1, 2.5, 4), [1, 'absent', 4]],
        ['not a number', strike('1', 2, 4), ['absent', 2, 4]],
        ['NaN, which JSON turns into null', wire(strike(1, NaN, 4)), [1, 'absent', 4]],
    ])('drops a logTo that is %s, and keeps the event and the hit', (_why, body, expected) => {
        expect(strikeLogTo(body)).toEqual(expected);
        const parsed = event(body)?.body;
        expect(parsed?.kind === 'strikeResolved' && parsed.strikes[0].hits[1].damage).toBe(3);
    });

    it('drops a logTo that goes backwards, across a swing boundary too', () => {
        expect(strikeLogTo(strike(3, 2, 4))).toEqual([3, 'absent', 4]);
        expect(strikeLogTo(strike(1, 3, 2))).toEqual([1, 3, 'absent']);
        expect(itemLogTo(item([{ ...HIT, logTo: 3 }, { targetEnemyId: 'enemy-4', damage: 1, logTo: 1 }]))).toEqual([3, 'absent']);
    });

    it('drops an itemUsed logTo past its log, and against an empty log', () => {
        expect(itemLogTo(item([{ ...HIT, logTo: 5 }]))).toEqual(['absent']);
        expect(itemLogTo({ ...item([{ ...HIT, logTo: 1 }]), log: [] })).toEqual(['absent']);
        expect(itemLogTo({ ...item([{ ...HIT, logTo: 0 }]), log: [] })).toEqual([0]);
    });

    it('drops it on an enemyActed hit, which has no log to index', () => {
        const parsed = event({
            kind: 'enemyActed', enemyId: 'enemy-3', action: 'attack', direction: 'down',
            hits: [{ targetPeerId: 'bbb-peer', damage: 9, logTo: 0 }],
        })?.body;
        const hit = parsed?.kind === 'enemyActed' ? parsed.hits?.[0] : undefined;
        expect(hit).toEqual({ targetPeerId: 'bbb-peer', damage: 9 });
    });

    it('fitStrikeOutcome moves each logTo with the lines that survive the trim', () => {
        const foreign = { key: 'story.hub.welcome' };
        const fit = fitStrikeOutcome({
            log: [line(0), foreign, line(1), line(2)],
            strikes: [{ vfx: [], hits: [{ ...HIT, logTo: 3 }, { ...HIT, logTo: 4 }, { ...HIT }] }],
        });
        expect(fit.log).toEqual([line(0), line(1), line(2)]);
        expect(fit.strikes[0].hits.map(hit => hit.logTo)).toEqual([2, 3, undefined]);
        expect('logTo' in fit.strikes[0].hits[2]).toBe(false);
        const long = fitStrikeOutcome({
            log: Array.from({ length: 70 }, (_, i) => line(i)),
            strikes: [{ vfx: [], hits: [{ ...HIT, logTo: 70 }, { ...HIT, logTo: -1 }] }],
        });
        expect(long.strikes[0].hits[0].logTo).toBe(64);
        expect('logTo' in long.strikes[0].hits[1]).toBe(false);
    });
});

describe('parseLogLine (doc 30 §1.7 lines on the wire)', () => {
    it('passes a combat line, with or without params, and nested lines', () => {
        expect(parseLogLine({ key: 'dungeon.log.party.strike-lost' })).toEqual({
            key: 'dungeon.log.party.strike-lost',
        });
        const line = {
            key: 'dungeon.log.stat.rose',
            params: { name: 'Pikachu', amount: 2, empty: '', stat: { key: 'dungeon.log.stat.name.atk' } },
        };
        expect(parseLogLine(wire(line))).toEqual(line);
    });

    it("accepts the turn system's story.dungeon stragglers, and nothing else outside dungeon.log", () => {
        expect(parseLogLine({ key: 'story.dungeon.item.no-effect' })).not.toBeNull();
        expect(parseLogLine({ key: 'story.dungeon.status.unaffected' })).not.toBeNull();
        expect(parseLogLine({ key: 'story.hub.welcome' })).toBeNull();
        expect(parseLogLine({ key: 'dungeon.logx' })).toBeNull();
        expect(parseLogLine({ key: '' })).toBeNull();
    });

    it('passes entity-ref params and an explicit tone (doc 69 §5.1)', () => {
        const line = {
            key: 'dungeon.log.combat.took-damage',
            params: { name: { ref: 'foe', name: 'Rattata' }, damage: 4, hp: 2, maxHp: 6 },
            tone: 'hit',
        };
        expect(parseLogLine(wire(line))).toEqual(line);
        expect(parseLogLine({ key: 'dungeon.log.x', params: { name: { ref: 'nemesis', name: 'A' } } })).toBeNull();
        expect(parseLogLine({ key: 'dungeon.log.x', params: { name: { ref: 'foe', name: 'x'.repeat(129) } } })).toBeNull();
        expect(parseLogLine({ key: 'dungeon.log.x', params: { name: { ref: 'foe' } } })).toBeNull();
        expect(parseLogLine({ key: 'dungeon.log.x', tone: 'loud' })).toBeNull();
    });

    it('bounds nesting depth', () => {
        expect(parseLogLine(nested(3))).not.toBeNull();
        expect(parseLogLine(nested(4))).toBeNull();
        expect(parseLogLine(nested(500))).toBeNull();
    });

    it.each([
        ['a key that is not a string', { key: 7 }],
        ['an oversize key', { key: `dungeon.log.${'x'.repeat(100)}` }],
        ['params that are not a record', { key: 'dungeon.log.x', params: ['a'] }],
        ['too many params', {
            key: 'dungeon.log.x',
            params: Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`p${i}`, i])),
        }],
        ['an oversize string param', { key: 'dungeon.log.x', params: { name: 'x'.repeat(129) } }],
        ['a boolean param', { key: 'dungeon.log.x', params: { ok: true } }],
        ['a null param (JSON NaN)', wire({ key: 'dungeon.log.x', params: { damage: NaN } })],
        ['a nested line outside the combat log', { key: 'dungeon.log.x', params: { s: { key: 'story.hub.x' } } }],
        ['a record that is not a line', 'dungeon.log.x'],
    ])('refuses %s', (_why, raw) => {
        expect(parseLogLine(raw)).toBeNull();
    });
});

describe('FloorSimState.combat in a snapshot', () => {
    const base = upsertPeer(initialFloorState(2, 'aaa-host'), 'aaa-host', { x: 5, y: 5 }, 0);

    it("keeps 'host' and leaves a legacy floor without the field", () => {
        expect(parseFloorSnapshot(wire({ ...base, combat: 'host' }))?.combat).toBe('host');
        const legacy = parseFloorSnapshot(wire(base));
        expect(legacy).not.toBeNull();
        expect('combat' in legacy!).toBe(false);
    });

    it('refuses any other combat model', () => {
        expect(parseFloorSnapshot(wire({ ...base, combat: 'peer' }))).toBeNull();
        expect(parseFloorSnapshot(wire({ ...base, combat: true }))).toBeNull();
    });
});

describe('FloorSimState.enemyRegularOnly in a snapshot (regular-only EXP)', () => {
    const base = upsertPeer(initialFloorState(2, 'aaa-host'), 'aaa-host', { x: 5, y: 5 }, 0);

    it('keeps an HP mark and a mixed one, and leaves an older snapshot without the field', () => {
        const ledger = { 'enemy-0': 12, 'enemy-1': 'mixed' as const, 'enemy-2': 0 };
        expect(parseFloorSnapshot(wire({ ...base, enemyRegularOnly: ledger }))?.enemyRegularOnly).toEqual(ledger);
        expect('enemyRegularOnly' in parseFloorSnapshot(wire(base))!).toBe(false);
    });

    it('refuses a mark that is neither', () => {
        expect(parseFloorSnapshot(wire({ ...base, enemyRegularOnly: { 'enemy-0': -1 } }))).toBeNull();
        expect(parseFloorSnapshot(wire({ ...base, enemyRegularOnly: { 'enemy-0': 'half' } }))).toBeNull();
    });
});

describe('FloorSimState.enemyDefeatedBy in a snapshot', () => {
    const base = upsertPeer(initialFloorState(2, 'aaa-host'), 'aaa-host', { x: 5, y: 5 }, 0);

    it('keeps who landed each kill, and leaves an older snapshot without the field', () => {
        const by = { 'enemy-0': 'bbb-guest', 'enemy-1': 'aaa-host' };
        expect(parseFloorSnapshot(wire({ ...base, enemyDefeatedBy: by }))?.enemyDefeatedBy).toEqual(by);
        expect('enemyDefeatedBy' in parseFloorSnapshot(wire(base))!).toBe(false);
    });

    it('refuses a killer that is no id', () => {
        expect(parseFloorSnapshot(wire({ ...base, enemyDefeatedBy: { 'enemy-0': 7 } }))).toBeNull();
        expect(parseFloorSnapshot(wire({ ...base, enemyDefeatedBy: ['bbb-guest'] }))).toBeNull();
    });
});

describe('MissionPlanResponse.cleared (doc 55 §4.7)', () => {
    const response = { requestId: 3, dungeonId: 'tiny-woods', missions: [] };

    it('keeps a real boolean, either way', () => {
        expect(parseMissionPlanResponse({ ...response, cleared: true })).toEqual({ ...response, cleared: true });
        expect(parseMissionPlanResponse({ ...response, cleared: false })).toEqual({ ...response, cleared: false });
    });

    it("leaves an older build's answer without the field", () => {
        const parsed = parseMissionPlanResponse(response);
        expect(parsed).toEqual(response);
        expect('cleared' in parsed!).toBe(false);
    });

    it('refuses anything that is not a boolean', () => {
        expect(parseMissionPlanResponse({ ...response, cleared: 'yes' })).toBeNull();
        expect(parseMissionPlanResponse({ ...response, cleared: 1 })).toBeNull();
    });

    it('keeps a member\'s floor offer, and refuses one that is not a leader and names (doc 88 §8, EX-6d)', () => {
        const floorOffer = { leader: 'Kecleon', items: ['kecleon_torc'] };
        expect(parseMissionPlanResponse({ ...response, floorOffer })).toEqual({ ...response, floorOffer });
        for (const bad of [null, 'Kecleon', { items: [] }, { leader: 'Kecleon' }, { leader: 'Kecleon', items: [3] }]) {
            expect(parseMissionPlanResponse({ ...response, floorOffer: bad })).toBeNull();
        }
    });
});
