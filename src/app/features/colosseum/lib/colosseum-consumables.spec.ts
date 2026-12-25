import { mulberry32 } from '@singularity/pmd-contracts';
import { BALANCE } from '../../../shared/config/balance.config';
import { ITEM_REGISTRY, getItemDef } from '../../../shared/config/item-registry';
import { TYPE_PARTICLE_FALLBACK } from '../../../shared/config/type-particle-fallback';
import { gameplayRng, resetGameplayRng, seedGameplayRng } from '../../../shared/lib/util/rng';
import { hasStatus } from '../../dungeon/lib/turn-system/status-engine';
import {
    COLOSSEUM_CONSUMABLES,
    CONSUMABLE_IDS,
    isConsumableId,
    orbReach,
    rollConsumable,
    rollPouch,
    rollStallStacks,
    useCapRefusal,
    useTurnOpen,
} from './colosseum-consumables';
import { fingerprintProbe } from './colosseum-fingerprint';
import { ColosseumSim, formationArea } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup, ColosseumSide, ConsumableUse } from './colosseum-types';

const C = BALANCE.colosseum;

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const times = (n: number, spec: ColosseumFighterSpec) => Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));

/** Tackle only, and the front lines `frontGap` apart: turn 1 is all walking, so a bell token's effect is what turn 1 shows. */
const RATTATA = f('Rattata', 14, ['Tackle']);
const DUEL: ColosseumMatchup = { id: 'spec', bout: 0, archetype: 'spec', red: times(2, RATTATA), blue: times(2, RATTATA), pit: { w: 16, h: 10 } };

type ItemEvent = Extract<ColosseumEvent, { k: 'item' }>;

function play(m: ColosseumMatchup, seed: number, uses: readonly (ConsumableUse & { side?: ColosseumSide })[] = []): ColosseumEvent[] {
    const sim = new ColosseumSim(m, { seed, record: true });
    for (const u of uses) expect(sim.useConsumable(u.turn, u.item, u.target, u.side)).toBeNull();
    const out: ColosseumEvent[] = [];
    while (!sim.result) out.push(...sim.step());
    return out;
}

function items(events: readonly ColosseumEvent[]): ItemEvent[] {
    return events.filter((e): e is ItemEvent => e.k === 'item');
}

/** A sim with one bell token used, and turn 1 played. */
function bell(use: Omit<ConsumableUse, 'turn'>, side: ColosseumSide = 'red', m = DUEL) {
    const sim = new ColosseumSim(m, { seed: 1, record: true });
    const opening = new Map(sim.entities.map(e => [e.id, { ...e.position }]));
    expect(sim.useConsumable(0, use.item, use.target, side)).toBeNull();
    const events = sim.step();
    const item = items(events);
    expect(item).toHaveLength(1);
    return { sim, events, opening, item: item[0]!, body: (id: string) => sim.entities.find(e => e.id === id)! };
}

/** FNV-1a, as the fingerprint hashes. */
function fnv(h: number, s: string): number {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}

beforeEach(() => {
    // RangeResolver traces every strike at debug level.
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the token table', () => {
    it('is drawn from the item registry: the item texture, and its particle (or a CDN-checked one for a seed)', () => {
        const checked = new Set([
            ...Object.values(TYPE_PARTICLE_FALLBACK),
            // The registry's particles are CDN-verified (its own comment says so).
            ...Object.values(ITEM_REGISTRY).map(def => def.particle).filter((p): p is string => !!p),
        ]);
        for (const id of CONSUMABLE_IDS) {
            const token = COLOSSEUM_CONSUMABLES[id];
            const def = getItemDef(id)!;
            expect(token.id).toBe(id);
            expect(token.icon).toBe(def.texture);
            expect(token.family).toBe(def.category);
            expect(token.particle).toBe(def.particle ?? token.particle);
            expect(checked.has(token.particle), `${id}: ${token.particle}`).toBe(true);
            expect(token.name).toBe(`story.colosseum.consumable.${id}.name`);
            expect(token.text).toBe(`story.colosseum.consumable.${id}.text`);
        }
    });

    it('aims seeds at one fighter and orbs at a square, every number from BALANCE.colosseum', () => {
        for (const id of CONSUMABLE_IDS) {
            const token = COLOSSEUM_CONSUMABLES[id];
            expect(token.area).toBe(token.family === 'orb' ? 'square' : 'one');
            if (token.area === 'square') expect(token.params).toMatchObject({ size: C.orbRadius * 2 + 1, max: C.orbMaxTargets });
        }
        expect(COLOSSEUM_CONSUMABLES.blast_seed.effect).toEqual({ kind: 'damage', pct: C.blastSeedPct });
        expect(COLOSSEUM_CONSUMABLES.heal_seed.effect).toEqual({ kind: 'cure', pct: C.healSeedPct });
        expect(COLOSSEUM_CONSUMABLES.violent_seed.effect).toEqual({ kind: 'stages', stats: ['atk', 'spAtk'], delta: C.violentSeedStages });
        expect(COLOSSEUM_CONSUMABLES.reviver_seed.effect).toEqual({ kind: 'reviver', hpPct: C.reviverSeedHpPct });
        expect(Object.keys(C.consumableWeights).sort()).toEqual([...CONSUMABLE_IDS].sort());
    });

    it('offers no orb that means nothing in an open pit', () => {
        for (const id of ['escape_orb', 'warp_orb', 'wonder_orb', 'luminous_orb', 'warp_seed']) expect(isConsumableId(id)).toBe(false);
    });
});

describe('offers', () => {
    it('rolls a Spoils pouch of one token from the seed alone', () => {
        const a = rollPouch(mulberry32(42));
        expect(rollPouch(mulberry32(42))).toEqual(a);
        expect(a.count).toBe(C.pouchCount);
        expect(isConsumableId(a.item)).toBe(true);
    });

    it('stocks the stall with different tokens, seeds by twos and orbs singly', () => {
        for (let seed = 1; seed <= 50; seed++) {
            const stacks = rollStallStacks(mulberry32(seed));
            expect(stacks).toHaveLength(C.stallTokens);
            expect(new Set(stacks.map(s => s.item)).size).toBe(C.stallTokens);
            for (const s of stacks) expect(s.count).toBe(C.stackCount[COLOSSEUM_CONSUMABLES[s.item].family]);
        }
        expect(rollStallStacks(mulberry32(9))).toEqual(rollStallStacks(mulberry32(9)));
    });

    it('rolls every token by its weight, and never an excluded one', () => {
        const rng = mulberry32(7);
        const seen = new Map<string, number>();
        for (let i = 0; i < 4000; i++) {
            const id = rollConsumable(rng, new Set(['blast_seed']));
            seen.set(id, (seen.get(id) ?? 0) + 1);
        }
        expect(seen.has('blast_seed')).toBe(false);
        expect(seen.size).toBe(CONSUMABLE_IDS.length - 1);
        expect(seen.get('sleep_seed')!).toBeGreaterThan(seen.get('slumber_orb')! * 2);
    });
});

describe('the use cap', () => {
    it('allows itemsPerBout a bout and one a turn, the bell a turn of its own', () => {
        expect(useCapRefusal([], 0)).toBeNull();
        expect(useCapRefusal([{ turn: 0 }], 1)).toBeNull();
        expect(useCapRefusal([{ turn: 3 }], 3)).toBe('turnTaken');
        expect(useCapRefusal(Array.from({ length: C.itemsPerBout }, (_, i) => ({ turn: i })), 9)).toBe('cap');
    });

    it('takes the bell only before the first turn, and only turns not yet played', () => {
        expect(useTurnOpen(0, 0)).toBe(true);
        expect(useTurnOpen(0, 1)).toBe(false);
        expect(useTurnOpen(1, 0)).toBe(true);
        expect(useTurnOpen(3, 3)).toBe(false);
        expect(useTurnOpen(4, 3)).toBe(true);
        expect(useTurnOpen(-1, 0)).toBe(false);
        expect(useTurnOpen(1.5, 0)).toBe(false);
    });

    it('is enforced by the sim, per side, and a refused use changes nothing', () => {
        const sim = new ColosseumSim(DUEL, { seed: 3, record: true });
        expect(sim.useConsumable(0, 'sleep_seed', 'b0')).toBeNull();
        expect(sim.useConsumable(0, 'stun_seed', 'b1')).toBe('turnTaken');
        expect(sim.useConsumable(2, 'stun_seed', 'b1')).toBeNull();
        expect(sim.useConsumable(3, 'blast_seed', 'b1')).toBe('cap');
        // Blue's cap is its own.
        expect(sim.useConsumable(2, 'blast_seed', 'r0', 'blue')).toBeNull();
        sim.step();
        expect(sim.useConsumable(0, 'heal_seed', 'r0', 'blue')).toBe('past');
        expect(sim.useConsumable(1, 'heal_seed', 'b0', 'blue')).toBe('past');
    });

    it('refuses a token aimed wrong', () => {
        const sim = new ColosseumSim(DUEL, { seed: 3 });
        expect(sim.useConsumable(1, 'blast_seed', 'r1')).toBe('target');
        expect(sim.useConsumable(1, 'heal_seed', 'b0')).toBe('target');
        expect(sim.useConsumable(1, 'blast_seed', 'nobody')).toBe('target');
        expect(sim.useConsumable(1, 'blast_seed', { x: 3, y: 3 })).toBe('target');
        expect(sim.useConsumable(1, 'slumber_orb', 'b0')).toBe('target');
        expect(sim.useConsumable(1, 'slumber_orb', { x: 16, y: 3 })).toBe('target');
        expect(sim.useConsumable(1, 'slumber_orb', { x: 2.5, y: 3 })).toBe('target');
        expect(sim.useConsumable(1, 'escape_orb' as never, { x: 3, y: 3 })).toBe('unknown');
        sim.run();
        expect(sim.useConsumable(99, 'slumber_orb', { x: 3, y: 3 })).toBe('over');
    });
});

describe('each token in the pit', () => {
    it('Blast Seed: blastSeedPct of the target’s max HP, as damage', () => {
        const { item, body, opening } = bell({ item: 'blast_seed', target: 'b0' });
        const dmg = Math.round((body('b0').stats.maxHp * C.blastSeedPct) / 100);
        expect(item).toMatchObject({ item: 'blast_seed', side: 'red', targets: ['b0'], effects: [{ id: 'b0', dmg }] });
        expect(item.at).toEqual(opening.get('b0'));
        expect(body('b0').stats.hp).toBe(body('b0').stats.maxHp - dmg);
    });

    it('Blast Seed: a knock-out ends the bout before anyone moves', () => {
        const m: ColosseumMatchup = { ...DUEL, blue: [RATTATA] };
        const sim = new ColosseumSim(m, { seed: 1, record: true });
        sim.entities.find(e => e.id === 'b0')!.stats.hp = 1;
        expect(sim.useConsumable(0, 'blast_seed', 'b0')).toBeNull();
        const events = sim.step();
        expect(events.map(e => e.k)).toEqual(['item', 'faint', 'end']);
        expect(sim.result).toMatchObject({ winner: 'red', reason: 'ko', turns: 1, strikes: 0 });
    });

    it.each([
        ['sleep_seed', 'sleep'],
        ['stun_seed', 'paralysis'],
    ] as const)('%s: %s on one foe', (id, status) => {
        const { item, body } = bell({ item: id, target: 'b1' });
        expect(item.effects).toEqual([{ id: 'b1', status }]);
        expect(hasStatus(body('b1'), status)).toBe(true);
        expect(hasStatus(body('b0'), status)).toBe(false);
    });

    it('a status the pit refuses does not take: a Lum Berry side shrugs off a Sleep Seed', () => {
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true, kits: { blue: [{ id: 'l', rarity: 'uncommon', affixes: [], effects: [{ kind: 'immune' }] }] } });
        sim.useConsumable(0, 'sleep_seed', 'b0');
        const [item] = items(sim.step());
        expect(item).toMatchObject({ targets: ['b0'], effects: [] });
    });

    it('Heal Seed: cures every affliction, keeps a Protect, and heals healSeedPct', () => {
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true });
        const r0 = sim.entities.find(e => e.id === 'r0')!;
        r0.stats.hp = Math.floor(r0.stats.maxHp / 2);
        r0.statuses = [
            { type: 'poison', turnsLeft: 5 },
            { type: 'protect', turnsLeft: 5 },
        ];
        const before = r0.stats.hp;
        expect(sim.useConsumable(0, 'heal_seed', 'r0')).toBeNull();
        const [item] = items(sim.step());
        const healed = Math.round((r0.stats.maxHp * C.healSeedPct) / 100);
        expect(item!.effects).toEqual([{ id: 'r0', cured: ['poison'], healed }]);
        expect(hasStatus(r0, 'poison')).toBe(false);
        expect(r0.stats.hp).toBe(before + healed);
    });

    it('Violent Seed: Attack and Sp. Atk up violentSeedStages', () => {
        const { item, body } = bell({ item: 'violent_seed', target: 'r1' });
        const d = C.violentSeedStages;
        expect(item.effects).toEqual([{ id: 'r1', stages: { atk: d, spAtk: d } }]);
        expect(body('r1').stats.statStages.atk).toBe(10 + d);
        expect(body('r1').stats.statStages.spAtk).toBe(10 + d);
        expect(body('r0').stats.statStages.atk).toBe(10);
    });

    it('Reviver Seed: held, the ally gets up once at reviverSeedHpPct, and the next knock-out is final', () => {
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true });
        const r0 = sim.entities.find(e => e.id === 'r0')!;
        expect(sim.useConsumable(0, 'reviver_seed', 'r0')).toBeNull();
        // Blue's two Blast Seeds, on a body brought down to 1 HP each time.
        expect(sim.useConsumable(2, 'blast_seed', 'r0', 'blue')).toBeNull();
        expect(sim.useConsumable(3, 'blast_seed', 'r0', 'blue')).toBeNull();
        expect(items(sim.step())[0]!.effects).toEqual([{ id: 'r0', held: true }]);
        r0.stats.hp = 1;
        const second = sim.step();
        const hp = Math.round((r0.stats.maxHp * C.reviverSeedHpPct) / 100);
        expect(second).toContainEqual({ k: 'kit', id: 'r0', effect: 'revive' });
        expect(second).toContainEqual({ k: 'tick', id: 'r0', dmg: 0, healed: hp });
        expect(second.some(e => e.k === 'faint' && e.id === 'r0')).toBe(false);
        r0.stats.hp = 1;
        const third = sim.step();
        expect(third.some(e => e.k === 'faint' && e.id === 'r0')).toBe(true);
        expect(r0.stats.hp).toBe(0);
    });

    it('Reviver Seed: spent before the kit’s revives, which stay for another body', () => {
        const kit = { red: [{ id: 'r', rarity: 'rare' as const, affixes: [], effects: [{ kind: 'revive' as const, share: 0.5, hpPct: 30 }] }] };
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true, kits: kit });
        const r0 = sim.entities.find(e => e.id === 'r0')!;
        sim.useConsumable(0, 'reviver_seed', 'r0');
        sim.useConsumable(2, 'blast_seed', 'r0', 'blue');
        sim.step();
        r0.stats.hp = 1;
        // Up at the seed's share, not the kit's 30%.
        const hp = Math.round((r0.stats.maxHp * C.reviverSeedHpPct) / 100);
        expect(sim.step()).toContainEqual({ k: 'tick', id: 'r0', dmg: 0, healed: hp });
        // The kit's one revive (half of two) is still there.
        expect((sim as unknown as { sideKit: Record<ColosseumSide, { revives: number }> }).sideKit.red.revives).toBe(1);
    });

    it.each([
        ['slumber_orb', 'sleep'],
        ['petrify_orb', 'petrified'],
        ['totter_orb', 'confusion'],
    ] as const)('%s: %s on every foe in the square', (id, status) => {
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true });
        const centre = { ...sim.entities.find(e => e.id === 'b0')!.position };
        sim.useConsumable(0, id, centre);
        const [item] = items(sim.step());
        expect(item!.at).toEqual(centre);
        expect([...item!.targets].sort()).toEqual(['b0', 'b1']);
        expect(item!.effects).toEqual(item!.targets.map(t => ({ id: t, status })));
    });

    it('All-Protect Orb: Protect for allProtectTurns on allies in the square, never on a foe', () => {
        const sim = new ColosseumSim(DUEL, { seed: 1, record: true });
        const centre = { ...sim.entities.find(e => e.id === 'r0')!.position };
        sim.useConsumable(0, 'all_protect_orb', centre);
        const [item] = items(sim.step());
        expect([...item!.targets].sort()).toEqual(['r0', 'r1']);
        expect(item!.effects).toEqual(item!.targets.map(t => ({ id: t, status: 'protect' })));
        // One turn: laid at the start of turn 1, gone by its end.
        for (const e of sim.entities) expect(hasStatus(e, 'protect')).toBe(false);
    });

    it('an orb touches at most orbMaxTargets, nearest the centre first, and only inside its square', () => {
        // Fifteen foes packed 3 × 5 inside the placement area: every one is in the square.
        const pit = { w: 16, h: 10 };
        const area = formationArea(pit, 'blue');
        const tiles = Array.from({ length: 15 }, (_, i) => ({ x: area.x0 + (i % 3), y: 2 + Math.floor(i / 3) }));
        const m: ColosseumMatchup = { ...DUEL, blue: times(15, RATTATA), pit };
        const sim = new ColosseumSim(m, { seed: 1, record: true, formation: { blue: tiles } });
        const centre = { x: area.x0 + 1, y: 4 };
        const at = new Map(sim.entities.map(e => [e.id, { ...e.position }]));
        sim.useConsumable(0, 'slumber_orb', centre);
        const [item] = items(sim.step());
        expect(item!.targets).toHaveLength(C.orbMaxTargets);
        const dist = (id: string) => Math.max(Math.abs(at.get(id)!.x - centre.x), Math.abs(at.get(id)!.y - centre.y));
        expect(item!.targets.map(dist)).toEqual([0, 1, 1, 1, 1, 1, 1, 1]);
    });

    it('orbReach: the square, nearest first, ties in the order given, capped', () => {
        const at = (x: number, y: number, id: string) => ({ id, position: { x, y } });
        const bodies = [at(9, 9, 'far'), at(7, 5, 'edge'), at(5, 6, 'b'), at(5, 5, 'mid'), at(4, 4, 'a')];
        expect(orbReach({ x: 5, y: 5 }, bodies).map(b => b.id)).toEqual(['mid', 'b', 'a', 'edge']);
    });

    it('a seed whose target is down by its turn is spent on nothing', () => {
        const sim = new ColosseumSim({ ...DUEL, blue: times(3, RATTATA) }, { seed: 1, record: true });
        sim.useConsumable(1, 'sleep_seed', 'b2');
        sim.entities.find(e => e.id === 'b2')!.stats.hp = 0;
        const [item] = items(sim.step());
        expect(item).toMatchObject({ item: 'sleep_seed', targets: [], effects: [] });
    });

    it('resolves at the start of the turn it was saved for, not before', () => {
        const sim = new ColosseumSim(DUEL, { seed: 4, record: true });
        sim.useConsumable(3, 'stun_seed', 'b0');
        expect(items(sim.step())).toEqual([]);
        expect(items(sim.step())).toEqual([]);
        const third = sim.step();
        expect(third[0]).toMatchObject({ k: 'item', item: 'stun_seed' });
    });
});

describe('determinism', () => {
    afterEach(() => resetGameplayRng());

    const BIG: ColosseumMatchup = {
        id: 'spec',
        bout: 2,
        archetype: 'spec',
        red: times(4, f('Machop', 18, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])),
        blue: times(5, f('Geodude', 17, ['Rock Throw', 'Tackle', 'Defense Curl', 'Magnitude'])),
        pit: { w: 18, h: 12 },
    };
    const USES: (ConsumableUse & { side?: ColosseumSide })[] = [
        { turn: 0, item: 'slumber_orb', target: { x: 11, y: 5 } },
        { turn: 4, item: 'violent_seed', target: 'r0' },
        { turn: 3, item: 'blast_seed', target: 'r1', side: 'blue' },
    ];

    it('the same seed and the same uses play the same bout, whatever order the uses were given in', () => {
        for (const seed of [1, 2, 3]) {
            const a = play(BIG, seed, USES);
            expect(play(BIG, seed, [...USES].reverse())).toEqual(a);
            expect(items(a)).toHaveLength(USES.length);
            expect(a).not.toEqual(play(BIG, seed));
        }
    });

    it('a bout with no uses plays exactly the events it played before tokens existed', () => {
        // Hashed from the sim at 929aa0dd, before this file existed: the
        // fingerprint probe's matchups on seeds it does not use, logs and
        // results. Re-hashed at simVersion c756b77b (#3268), when an area
        // move began resolving its targets one at a time, and at 4caea36c
        // (dungeon moves 1/2), when Focus Energy began doing something, and
        // at d2420d4e (dungeon moves 2/2), when the foe and floor status
        // moves joined the movesets, at 4c24a7e6 (2026-12-03), when damage began
        // reading stat stages off the EoS table (+10 is ×2.25, not ×4), and
        // when the flinch moves took their EoS cringe chances (#5461), when
        // stat moves took EoS's stage counts (Swords Dance +2 steps, not +4;
        // doc 83 §4.9), at 63262338 (2026-12-05), when the fixed, one-hit KO
        // and HP-based damage rules were held to EoS (#5461) on top of them,
        // at dbedbb25, when every EoS move took its Explorers range (Leer
        // and Tail Whip in front, Rock Slide off the room, the range and field
        // ticket), and when the status moves and side effects took EoS's
        // accuracy, chances and durations with the sleep and paralysis guard
        // (#5461's status ticket), when the binding moves took EoS's 10%
        // constriction and a hold joined that guard (doc 83 §3.9), when a
        // Pokémon took both of its abilities (Explorers of Sky) and the
        // regular attack's type swap reached the calc, at bf060ee5, when
        // the charge, out-of-view, recharge and Set Damage rules were held to
        // EoS (doc 83 §3.8 and §3.17), at ecd95fd8 (2026-12-06), when a
        // move's own critical-hit ratio began to count (Slash and Karate Chop
        // 30%, Wicked Blow always), and at f69027f0, when Normal and
        // Fighting moves into a Ghost became EoS's half damage and fixed
        // damage stopped reading type (#5647), and at 8355b65e (2026-12-07),
        // when stat stages took EoS's offensive table and Huge Power its
        // 33% roll (#5821), and at 52ff64a9 (2026-12-07), when damage began
        // reading each body's actual stats and a kit piece began raising
        // them, and at 22a6528e (2026-12-09: strike accuracy and weather
        // rules split out, Meloetta's Relic Song, wild move draws), and at
        // 1d763771 (2026-12-10: no type immunities, Levitate a real one,
        // Erratic Player neutral on a near-neutral composite), and at
        // 0dc84b44 (2026-12-20: a line and a 2-tile move stop at the first
        // body in the way, as in Explorers of Sky), and at 9cee13ff
        // (2026-12-20: Glaive Rush, Rage Fist, Smack Down, Core Enforcer,
        // Alluring Voice, Burning Jealousy and the stat riders, #7114), and
        // at 3c417a39 (2026-12-21: a reinforcement copies the highest base
        // stats among fighters of the top level, not the first, #7349), and
        // at c6614ebc (2026-12-21: Static, Poison Point and Flame Body
        // answer a physical hit only, #7240, and the rampage moves strike
        // several weaker times, #7188), and at ff55c1c2 (2026-12-24: a
        // 2-tile move passes its user's own side): all combat changes, not
        // token ones.
        let h = 2166136261;
        for (const { matchup, kits } of fingerprintProbe()) {
            for (let seed = 11; seed <= 13; seed++) {
                const sim = new ColosseumSim(matchup, { seed, kits, record: true });
                while (!sim.result) for (const e of sim.step()) h = fnv(h, JSON.stringify(e));
                h = fnv(h, JSON.stringify(sim.result));
            }
        }
        expect(h.toString(16).padStart(8, '0')).toBe('026a5bbc');
    });

    it('a token that changes nothing leaves every battle draw where it was', () => {
        // A Heal Seed on a healthy ally at full HP: the token is logged, and
        // nothing else in the bout moves.
        for (const seed of [5, 6]) {
            const used = play(BIG, seed, [{ turn: 0, item: 'heal_seed', target: 'r2' }]);
            expect(items(used)[0]).toMatchObject({ targets: ['r2'], effects: [] });
            expect(used.filter(e => e.k !== 'item')).toEqual(play(BIG, seed));
        }
    });

    it('leaves the gameplay stream exactly where it was', () => {
        seedGameplayRng(4321);
        const expected = [gameplayRng(), gameplayRng(), gameplayRng(), gameplayRng()];
        seedGameplayRng(4321);
        const got = [gameplayRng(), gameplayRng()];
        play(BIG, 8, USES);
        got.push(gameplayRng(), gameplayRng());
        expect(got).toEqual(expected);
    });

    it('plays the same bout whatever the gameplay stream holds', () => {
        seedGameplayRng(1);
        const a = play(BIG, 9, USES);
        seedGameplayRng(55555);
        gameplayRng();
        expect(play(BIG, 9, USES)).toEqual(a);
    });
});
