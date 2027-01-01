import { ColosseumSim } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup, ColosseumReactions } from './colosseum-types';

/**
 * What each hit of an area move did back to its attacker (doc 64 §11.4),
 * recorded beside the log (`ColosseumSim.reactions`), never in it: the log
 * is what `simVersion` hashes, and `colosseum-bank.spec` pins that.
 */

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const times = (n: number, spec: ColosseumFighterSpec) => Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));
const matchup = (red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[]): ColosseumMatchup => ({
    id: 'spec',
    bout: 0,
    archetype: 'spec',
    red,
    blue,
    pit: { w: 16, h: 10 },
});

/** Powder Snow reaches every foe in the pit: one strike, three targets, in the resolver's order. */
const SNOW = { type: 'attack' as const, moveName: 'Powder Snow', direction: 'right' as const };
const SNORUNT = f('Snorunt', 20, ['Powder Snow']);
/**
 * Earthquake is a PHYSICAL move that reaches everyone in the pit but its user:
 * with one Snorunt on red, the same three targets Powder Snow reaches. Static
 * and Rough Skin answer a physical hit only (owner 2026-12-21, #7240), so their
 * tests strike with this rather than the special Powder Snow, which can no
 * longer set them off.
 */
const QUAKE = { type: 'attack' as const, moveName: 'Earthquake', direction: 'right' as const };
const QUAKER = f('Snorunt', 20, ['Earthquake']);

/** Turn 1 with r0's Powder Snow (or `order`) ordered: the strike, its reactions, and the attacker. */
function snowTurn(
    blue: ColosseumFighterSpec[],
    seed: number,
    arrange?: (sim: ColosseumSim) => void,
    attack: { red: ColosseumFighterSpec; order: typeof SNOW | typeof QUAKE } = { red: SNORUNT, order: SNOW },
) {
    const sim = new ColosseumSim(matchup([attack.red], blue), { seed, record: true });
    arrange?.(sim);
    sim.order('r0', attack.order);
    const events = sim.step();
    const at = events.findIndex(e => e.k === 'strike' && e.id === 'r0');
    const strike = events[at] as Extract<ColosseumEvent, { k: 'strike' }> | undefined;
    const reactions: ColosseumReactions = sim.reactions;
    return { sim, events, at, strike, reactions, attacker: sim.entities.find(e => e.id === 'r0')! };
}

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('the sim\'s attacker reactions, per hit', () => {
    it('records Static\'s paralysis at the hit that laid it, naming the ability', () => {
        let found = 0;
        for (let seed = 1; seed <= 12 && found === 0; seed++) {
            const { strike, at, reactions } = snowTurn(times(3, f('Pikachu', 20, ['Thunder Shock'])), seed, undefined, { red: QUAKER, order: QUAKE });
            if (!strike) continue;
            expect(strike.hits.length).toBe(3);
            const back = reactions.get(at);
            for (const [j, r] of back ?? []) {
                if (!r.status?.includes('paralysis')) continue;
                found++;
                expect(r.ability).toBe('Static');
                expect(strike.hits[j]!.miss).toBeUndefined();
                // Only the hit that laid it says so: a later Static finds it paralysed already.
                for (const [k, other] of back!) if (k !== j) expect(other.status ?? []).not.toContain('paralysis');
            }
        }
        expect(found).toBe(1);
    });

    it('records Rough Skin\'s knock-out at its hit, and the targets after it are never hit', () => {
        const { strike, at, reactions, attacker, events } = snowTurn(times(3, f('Carvanha', 20, ['Bite'])), 3, sim => {
            sim.entities.find(e => e.id === 'r0')!.stats.hp = 1;
        }, { red: QUAKER, order: QUAKE });
        expect(strike).toBeDefined();
        const landed = strike!.hits.filter(h => !h.miss);
        // The first hit that landed took the attacker to 0; no hit follows it.
        expect(landed.length).toBe(1);
        expect(strike!.hits[strike!.hits.length - 1]).toBe(landed[0]);
        const j = strike!.hits.indexOf(landed[0]!);
        expect(reactions.get(at)?.get(j)).toEqual({ hp: 0, ability: 'Rough Skin' });
        expect(attacker.stats.hp).toBe(0);
        expect(events.some(e => e.k === 'faint' && e.id === 'r0')).toBe(true);
    });

    it('records nothing from Rough Skin for a special move: Powder Snow on three Carvanha costs its user no HP', () => {
        const { strike, at, reactions } = snowTurn(times(3, f('Carvanha', 20, ['Bite'])), 3, sim => {
            sim.entities.find(e => e.id === 'r0')!.stats.hp = 1;
        });
        expect(strike!.hits.length).toBe(3);
        expect(strike!.hits.some(h => !h.miss)).toBe(true);
        expect(reactions.get(at)).toBeUndefined();
    });

    it('reads only: the log is the same with the side record as the bout\'s without it', () => {
        const m = matchup(times(2, QUAKER), [...times(2, f('Pikachu', 20, ['Thunder Shock'])), f('Carvanha', 20, ['Bite'])]);
        const recorded = new ColosseumSim(m, { seed: 5, record: true });
        const quiet = new ColosseumSim(m, { seed: 5 });
        const log: ColosseumEvent[] = [];
        let reactions = 0;
        while (!recorded.result) {
            log.push(...recorded.step());
            reactions += recorded.reactions.size;
            quiet.step();
        }
        expect(reactions).toBeGreaterThan(0);
        expect(quiet.result).toEqual(recorded.result);
        // The side record never leaks into the events the fingerprint hashes.
        for (const e of log) if (e.k === 'strike') for (const h of e.hits) expect(Object.keys(h).every(k => ['id', 'dmg', 'crit', 'eff', 'miss', 'status', 'healed'].includes(k))).toBe(true);
    });
});

/** What the presenter draws a strike's effect from (`userMoveEffect`): beside the log, as the reactions are. */
it.each([
    ['Oricorio-Sensu', 'Revelation Dance', 'Ghost'], ['Pikachu', 'Thunder Shock', 'Electric'], ['Castform', 'Weather Ball', 'Normal'],
])('%s\'s %s is recorded as a %s strike', (species, moveName, type) => {
    const sim = new ColosseumSim(matchup([f(species, 20, [moveName])], [f('Snorlax', 20, ['Tackle'])]), { seed: 3, record: true });
    for (let turn = 0; turn < 30 && !sim.result; turn++) {
        const events = sim.step();
        const at = events.findIndex(e => e.k === 'strike' && e.id === 'r0' && e.move === moveName);
        if (at < 0) continue;
        expect(sim.strikeTypes.get(at)).toBe(type);
        expect(events[at]).not.toHaveProperty('type');
        return;
    }
    throw new Error('r0 never struck');
});
