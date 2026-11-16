import { ColosseumSim } from './colosseum-sim';
import type { ColosseumFighterSpec, ColosseumKits, ColosseumMatchup } from './colosseum-types';

/**
 * `simVersion` (doc 64 §9.3): a hash of a fixed probe's full event logs.
 * Anything that changes how a bout plays out — a damage formula, an AI
 * rule, a status tick, the sim's own turn order — moves it, and a bank
 * measured on other code is then refused. The golden spec pins the value;
 * moving it means regenerating the bank (`pnpm sim:colosseum bank`) in the
 * same PR, the way the combat goldens are regenerated.
 *
 * The probe is literal data (no learnset lookups) so the fingerprint is
 * synchronous and only measures the combat.
 */

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });

const times = (n: number, spec: ColosseumFighterSpec): ColosseumFighterSpec[] =>
    Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));

const PROBE: readonly { matchup: ColosseumMatchup; kits?: ColosseumKits }[] = [
    {
        matchup: {
            id: 'probe-1',
            bout: 0,
            archetype: 'swarm',
            red: times(2, f('Rattata', 10, ['Tackle', 'Quick Attack', 'Tail Whip'])),
            blue: [f('Onix', 16, ['Tackle', 'Rock Throw', 'Bind', 'Screech'])],
            pit: { w: 16, h: 10 },
        },
    },
    {
        matchup: {
            id: 'probe-2',
            bout: 1,
            archetype: 'typeClash',
            red: [f('Charmander', 18, ['Ember', 'Scratch', 'Growl', 'Smokescreen'])],
            blue: times(2, f('Squirtle', 14, ['Water Gun', 'Tackle', 'Withdraw', 'Bubble'])),
            pit: { w: 16, h: 10 },
        },
    },
    {
        matchup: {
            id: 'probe-3',
            bout: 2,
            archetype: 'warband',
            red: [
                f('Oddish', 16, ['Absorb', 'Poison Powder', 'Sleep Powder', 'Acid']),
                f('Pikachu', 16, ['Thunder Shock', 'Thunder Wave', 'Quick Attack', 'Double Team']),
                f('Machop', 16, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy']),
            ],
            blue: [
                f('Geodude', 17, ['Rock Throw', 'Tackle', 'Defense Curl', 'Magnitude']),
                f('Zubat', 17, ['Leech Life', 'Supersonic', 'Bite', 'Wing Attack']),
                f('Gastly', 17, ['Lick', 'Hypnosis', 'Night Shade', 'Spite']),
            ],
            pit: { w: 18, h: 12 },
        },
    },
    {
        matchup: {
            id: 'probe-4',
            bout: 3,
            archetype: 'spectacle',
            red: [
                ...times(4, f('Eevee', 22, ['Tackle', 'Bite', 'Sand Attack', 'Quick Attack'])),
                { species: 'Charizard', mega: 'Mega-X', shiny: true, level: 22, moves: ['Dragon Claw', 'Flamethrower', 'Slash', 'Scary Face'] },
            ],
            blue: times(5, f('Eevee', 22, ['Tackle', 'Bite', 'Sand Attack', 'Quick Attack'])),
            pit: { w: 22, h: 14 },
        },
        kits: { red: [{ id: 'k', rarity: 'rare', affixes: [{ kind: 'atkPct', value: 4 }, { kind: 'regenPct', value: 0.5 }] }] },
    },
    {
        matchup: {
            id: 'probe-5',
            bout: 5,
            archetype: 'legend',
            red: [f('Zapdos', 34, ['Thunder Shock', 'Drill Peck', 'Thunder Wave', 'Agility'])],
            blue: times(9, f('Geodude', 24, ['Rock Throw', 'Magnitude', 'Tackle', 'Defense Curl'])),
            pit: { w: 28, h: 16 },
        },
    },
    {
        // The kit's effects (2026-10-27), as literal data so a BALANCE
        // retune of a template does not move the fingerprint: a Choice
        // lock, a sash, a Lum Berry, first strike, a revive, a reinforcement
        // and an evolution on red; a tutor, a Tera Shard and the sun on blue.
        matchup: {
            id: 'probe-6',
            bout: 4,
            archetype: 'warband',
            red: [
                ...times(3, f('Charmander', 24, ['Ember', 'Scratch', 'Smokescreen', 'Metal Claw'])),
                ...times(3, f('Pikachu', 24, ['Thunder Shock', 'Thunder Wave', 'Quick Attack', 'Double Team'])),
            ],
            blue: [
                ...times(3, f('Oddish', 26, ['Absorb', 'Poison Powder', 'Sleep Powder', 'Acid'])),
                ...times(3, f('Machop', 26, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])),
            ],
            pit: { w: 24, h: 16 },
        },
        kits: {
            red: [
                { id: 'a', rarity: 'legendary', affixes: [], effects: [{ kind: 'sash' }, { kind: 'immune' }, { kind: 'firstStrike' }] },
                { id: 'b', rarity: 'rare', affixes: [], effects: [{ kind: 'revive', share: 0.5, hpPct: 50 }, { kind: 'reinforce', count: 1 }] },
                { id: 'c', rarity: 'uncommon', affixes: [], effects: [{ kind: 'choice', stat: 'atk', pct: 50 }, { kind: 'evolve' }] },
            ],
            blue: [
                { id: 'd', rarity: 'uncommon', affixes: [], effects: [{ kind: 'tutor', move: 'Flamethrower' }] },
                { id: 'e', rarity: 'rare', affixes: [], effects: [{ kind: 'tera' }, { kind: 'weather', weather: 'sunny' }] },
            ],
        },
    },
];

/** FNV-1a over a string. */
function fnv(h: number, s: string): number {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
}

/** The probe, for the spec that checks it plays out. */
export function fingerprintProbe(): readonly { matchup: ColosseumMatchup; kits?: ColosseumKits }[] {
    return PROBE;
}

let simVersion: string | null = null;

/**
 * The sim's fingerprint, as eight hex digits. Synchronous: the first call
 * plays the probe (about 50 ms, several times that on a loaded host), and
 * later calls return it, since the sim's code cannot change while the
 * module is loaded. The run service asks on every bank load.
 */
export function colosseumSimVersion(): string {
    simVersion ??= playProbe();
    return simVersion;
}

function playProbe(): string {
    let h = 2166136261;
    for (const { matchup, kits } of PROBE) {
        for (let seed = 1; seed <= 4; seed++) {
            const sim = new ColosseumSim(matchup, { seed, kits, record: true });
            while (!sim.result) for (const e of sim.step()) h = fnv(h, JSON.stringify(e));
        }
    }
    return h.toString(16).padStart(8, '0');
}
