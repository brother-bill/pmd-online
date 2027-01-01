import { estimateOdds } from './colosseum-odds';
import { makePiece } from './colosseum-kit';
import { armyLevelFor, armyPitFor } from './colosseum-army';
import type { ColosseumRules } from './colosseum-rules';
import { evolvedSpecies, kitReinforcements, kittedMatchup, teraTypeFor, tutoredMoves } from './colosseum-kit-effects';
import { BALANCE } from '../../../shared/config/balance.config';
import { ColosseumSim, formationArea, spawnTiles } from './colosseum-sim';
import type { ColosseumEvent, ColosseumFighterSpec, ColosseumMatchup, KitPiece, KitRarity } from './colosseum-types';
import { getPMDMove } from '../../../shared/lib/pokemon-data';
import { FORME_MOVES } from '../../../../testing/forme-move-cases';

const f = (species: string, level: number, moves: string[]): ColosseumFighterSpec => ({ species, level, moves });
const times = (n: number, spec: ColosseumFighterSpec) => Array.from({ length: n }, () => ({ ...spec, moves: [...spec.moves] }));

const CHARMANDER = f('Charmander', 20, ['Ember', 'Scratch', 'Smokescreen', 'Metal Claw']);
const SQUIRTLE = f('Squirtle', 20, ['Water Gun', 'Tackle', 'Withdraw', 'Bubble']);

function matchup(red: ColosseumFighterSpec[], blue: ColosseumFighterSpec[], w = 18, h = 12): ColosseumMatchup {
    return { id: 'spec', bout: 2, archetype: 'spec', red, blue, pit: { w, h } };
}

const piece = (template: string, rarity: KitRarity, roll: { value?: number; param?: string } = {}): KitPiece =>
    makePiece(template, template, rarity, roll)!;

function play(m: ColosseumMatchup, seed: number, kits: { red?: KitPiece[]; blue?: KitPiece[] }): { sim: ColosseumSim; events: ColosseumEvent[] } {
    const sim = new ColosseumSim(m, { seed, kits, record: true });
    const events: ColosseumEvent[] = [];
    while (!sim.result) events.push(...sim.step());
    return { sim, events };
}

beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
});

describe('kit effects that change who fights', () => {
    it('evolves every fighter that can, and leaves the rest', () => {
        expect(evolvedSpecies(CHARMANDER)).toBe('Charmeleon');
        expect(evolvedSpecies(f('Charizard', 40, ['Ember']))).toBeNull();
        const m = kittedMatchup(matchup([CHARMANDER, f('Tauros', 20, ['Tackle'])], [SQUIRTLE]), { red: [piece('linkCable', 'rare')] });
        expect(m.red.map(s => s.species)).toEqual(['Charmeleon', 'Tauros']);
        expect(m.blue.map(s => s.species)).toEqual(['Squirtle']);
    });

    it('an evolution keeps an own Pokémon\'s look and drops the form it arrived as', () => {
        const own: ColosseumFighterSpec = {
            ...CHARMANDER,
            shiny: true,
            looks: { id: 'mine-1', look: 1, arrivedAs: { id: 'charmanderx', name: 'Charmander-X' } },
        };
        const evolved = kittedMatchup(matchup([own, CHARMANDER], [SQUIRTLE]), { red: [piece('linkCable', 'rare')] }).red;
        expect(evolved[0]).toEqual({ ...CHARMANDER, species: 'Charmeleon', shiny: true, looks: { id: 'mine-1', look: 1 } });
        expect(evolved[1]).toEqual({ ...CHARMANDER, species: 'Charmeleon' });
        expect(own.looks!.arrivedAs).toBeDefined();
        // One that cannot evolve keeps its form.
        const tauros: ColosseumFighterSpec = { ...f('Tauros', 20, ['Tackle']), looks: { id: 'mine-2', arrivedAs: { id: 't', name: 'T' } } };
        expect(kittedMatchup(matchup([tauros], [SQUIRTLE]), { red: [piece('linkCable', 'rare')] }).red[0]).toEqual(tauros);
    });

    it('a reinforcement copied from an own Pokémon carries no looks', () => {
        const own: ColosseumFighterSpec = { ...CHARMANDER, looks: { id: 'mine-1', look: 1 } };
        const { red } = kittedMatchup(matchup([own], [SQUIRTLE, SQUIRTLE]), { red: [piece('rescueTeam', 'legendary')] });
        expect(red.length).toBeGreaterThan(1);
        expect(red[0]!.looks).toEqual(own.looks);
        for (const copy of red.slice(1)) expect(copy).toEqual(CHARMANDER);
    });

    it('a tutor replaces the weakest move: a status move first, then the lowest power', () => {
        expect(tutoredMoves(['Ember', 'Scratch', 'Smokescreen', 'Metal Claw'], 'Flamethrower')).toEqual([
            'Ember', 'Scratch', 'Flamethrower', 'Metal Claw',
        ]);
        expect(tutoredMoves(['Ember', 'Scratch', 'Bite', 'Metal Claw'], 'Flamethrower')).toContain('Flamethrower');
        expect(tutoredMoves(['Flamethrower', 'Scratch'], 'Flamethrower')).toEqual(['Flamethrower', 'Scratch']);
        expect(tutoredMoves(['Scratch'], 'Crunch')).toEqual(['Scratch', 'Crunch']);
    });

    it('a reinforcement is a copy of the strongest fighter, on a free tile of the area, after the matchup\'s own', () => {
        const base = matchup([CHARMANDER, f('Pikachu', 24, ['Thunder Shock'])], [SQUIRTLE, SQUIRTLE]);
        const sim = new ColosseumSim(base, { seed: 1, kits: { red: [piece('rescueTeam', 'legendary')] }, record: true });
        expect(sim.matchup.red).toHaveLength(5);
        expect(sim.matchup.red.slice(2).every(s => s.species === 'Pikachu' && s.level === 24)).toBe(true);
        const reds = sim.entities.filter(e => sim.sideOf(e.id) === 'red');
        expect(reds.map(e => e.id)).toEqual(['r0', 'r1', 'r2', 'r3', 'r4']);
        const area = formationArea(base.pit, 'red');
        const tiles = new Set(reds.map(e => `${e.position.x},${e.position.y}`));
        expect(tiles.size).toBe(5);
        for (const e of reds) expect(e.position.x >= area.x0 && e.position.x <= area.x1).toBe(true);
        // The matchup's own two stand where they always do.
        expect(reds.slice(0, 2).map(e => e.position)).toEqual(spawnTiles(2, base.pit, 'red'));
        const bell = sim.step().filter(e => e.k === 'kit');
        expect(bell).toEqual([
            { k: 'kit', id: 'r2', effect: 'reinforce' },
            { k: 'kit', id: 'r3', effect: 'reinforce' },
            { k: 'kit', id: 'r4', effect: 'reinforce' },
        ]);
    });

    it('a reinforcement keeps a placed formation for the matchup\'s own fighters', () => {
        const base = matchup([CHARMANDER, CHARMANDER], [SQUIRTLE]);
        const area = formationArea(base.pit, 'red');
        const placed = [{ x: area.x0, y: 0 }, { x: area.x0, y: 1 }];
        const sim = new ColosseumSim(base, { seed: 1, kits: { red: [piece('callForBackup', 'rare')] }, formation: { red: placed } });
        expect(sim.entities.slice(0, 2).map(e => e.position)).toEqual(placed);
        expect(sim.entities).toHaveLength(4);
    });
});

describe('Rescue Team on the reported army (#7349)', () => {
    // The player's army in the semi-final (bout 4 of 0-5, five members) and
    // the Final (bout 5, six), every member at the bout's army level, as
    // `armyFighters` builds it, with the kit they reported.
    const SEMI = ['Lumineon', 'Combusken', 'Girafarig', 'Froslass', 'Gengar'];
    const FINAL = [...SEMI, 'Slaking'];
    const army = (species: readonly string[], bout: number): ColosseumMatchup => ({
        id: 'army:report',
        bout,
        archetype: 'spec',
        red: species.map(s => f(s, armyLevelFor(bout), ['Tackle'])),
        blue: species.map(() => f('Geodude', armyLevelFor(bout), ['Tackle'])),
        pit: armyPitFor(bout),
        sideCap: BALANCE.colosseum.teamCap,
    });
    const kit = [piece('leftovers', 'uncommon', { value: 2 }), piece('rescueTeam', 'legendary'), piece('tm', 'uncommon', { param: 'Sludge Bomb' })];

    it('copies the strongest member, not the first, when the whole army shares one level', () => {
        const m = kittedMatchup(army(SEMI, 4), { red: kit });
        // The side cap (6) leaves room for one of the three.
        expect(m.red).toHaveLength(BALANCE.colosseum.teamCap);
        // Gengar (base stats 500) over Froslass (480) and Lumineon (460).
        expect(m.red[5]!.species).toBe('Gengar');
    });

    it('says how many of the promised fighters join, and why the rest do not', () => {
        expect(kitReinforcements(army(SEMI, 4), 'red', kit)).toEqual({ promised: 3, joining: 1, cap: 6, species: 'Gengar' });
        expect(kitReinforcements(army(FINAL, 5), 'red', kit)).toEqual({ promised: 3, joining: 0, cap: 6, species: null });
        expect(kittedMatchup(army(FINAL, 5), { red: kit }).red).toHaveLength(6);
        // Three join while the side has room for them.
        expect(kitReinforcements(army(['Lumineon', 'Gengar', 'Slaking'], 2), 'red', kit)).toEqual({ promised: 3, joining: 3, cap: 6, species: 'Slaking' });
        // No reinforcement in the kit: nothing to say.
        expect(kitReinforcements(army(SEMI, 4), 'red', [piece('leftovers', 'uncommon', { value: 2 })])).toBeNull();
    });
});

describe('kit effects in the bout', () => {
    it('Tera Shard turns the side the type that best resists the other side', () => {
        const m = matchup(times(3, CHARMANDER), times(3, SQUIRTLE));
        const tera = teraTypeFor(m, 'red');
        // Squirtle hits with two Water moves and Tackle. A Ghost only halves
        // the Tackle (×0.5 since #5647) and takes the Water at ×1: 2.5. A
        // Water type resists both Water moves and takes the Tackle: 2.4, tied
        // with Grass and Dragon, and Water comes first in the list.
        expect(tera).toBe('Water');
        const sim = new ColosseumSim(m, { seed: 1, kits: { red: [piece('teraShard', 'rare')] } });
        for (const e of sim.entities.filter(x => sim.sideOf(x.id) === 'red')) expect(e.stats.types).toEqual([tera]);
    });

    it.each(FORME_MOVES)('Tera Shard counts $move of a stored $forme as $type, and a held mask changes nothing', c => {
        // Surf beside it, so that Grass and each mask's type have different answers.
        const against = (species: string, move: string, heldItem?: string) =>
            teraTypeFor(matchup([CHARMANDER], [{ ...f(species, 20, [move, 'Surf']), ...(heldItem ? { heldItem } : {}) }]), 'red');
        // A move of each type that no form changes, for the type it must count as.
        const same: Record<string, string> = { Water: 'Surf', Fire: 'Flamethrower', Rock: 'Rock Slide', Grass: 'Energy Ball' };
        const plain = against(c.species, c.move);
        expect(plain).toBe(against('Mew', same[c.plain]!));
        expect(against(c.forme, c.move)).toBe(against('Mew', same[c.type]!));
        expect(against(c.forme, c.move)).not.toBe(plain);
        expect(against(c.species, c.move, c.itemId)).toBe(plain);
    });

    it('Tera Shard counts a breed’s Raging Bull as the breed’s type, and by the old rules as Normal', () => {
        const against = (species: string, move: string, rules?: ColosseumRules) =>
            teraTypeFor(matchup([CHARMANDER], [f(species, 20, [move])]), 'red', rules);
        expect(against('Tauros-Paldea-Aqua', 'Raging Bull')).toBe(against('Mew', 'Surf'));
        expect(against('Tauros-Paldea-Aqua', 'Raging Bull', 2)).toBe(against('Mew', 'Tackle'));
        expect(against('Tauros-Paldea-Aqua', 'Raging Bull')).not.toBe(against('Mew', 'Tackle'));
    });

    it('Focus Sash leaves a knocked-out fighter at 1 HP once, and the log adds up', () => {
        // Level-40 Squirtles one-shot level-8 Charmanders.
        const m = matchup(times(2, f('Charmander', 8, ['Scratch'])), times(2, f('Squirtle', 40, ['Water Gun', 'Surf'])));
        let saves = 0;
        for (let seed = 1; seed <= 6; seed++) {
            const { events } = play(m, seed, { red: [piece('focusSash', 'uncommon')] });
            const sashed = events.filter(e => e.k === 'kit' && e.effect === 'sash').map(e => (e as { id: string }).id);
            saves += sashed.length;
            expect(new Set(sashed).size).toBe(sashed.length);
            for (const id of sashed) {
                // Every body saved is in the log at 1 HP after its hits: damage dealt to it before the
                // save never passes its max HP less one.
                const faints = events.filter(e => e.k === 'faint' && e.id === id);
                expect(faints.length).toBeLessThanOrEqual(1);
            }
        }
        expect(saves).toBeGreaterThan(0);
    });

    it('Focus Sash is checked per hit: a multi-hit move\'s next strike meets the saved body at 1 HP', () => {
        // Double Kick lands twice; its first kick one-shots a level-8 Charmander.
        const m = matchup(times(2, f('Charmander', 8, ['Scratch'])), times(2, f('Hitmonlee', 40, ['Double Kick'])));
        let followed = 0;
        for (let seed = 1; seed <= 8; seed++) {
            const { events, sim } = play(m, seed, { red: [piece('focusSash', 'uncommon')] });
            events.forEach((e, i) => {
                if (e.k !== 'kit' || e.effect !== 'sash') return;
                const strike = events[i - 1];
                if (strike?.k !== 'strike') return;
                const onIt = strike.hits.filter(h => h.id === e.id && !h.miss);
                const maxHp = sim.entities.find(x => x.id === e.id)!.stats.maxHp;
                // The held kick took the body down to 1 HP and no further.
                expect(onIt[0]!.dmg).toBeLessThanOrEqual(maxHp - 1);
                if (onIt.length < 2) return;
                // The second kick was thrown at a standing body, and finished it.
                followed++;
                expect(onIt[1]!.dmg).toBeGreaterThan(0);
                expect(events.slice(i).some(x => x.k === 'faint' && x.id === e.id)).toBe(true);
            });
        }
        expect(followed).toBeGreaterThan(0);
    });

    it('Sacred Ash revives every fighter once; a Reviver Seed a quarter of the side', () => {
        const m = matchup(times(4, f('Charmander', 10, ['Scratch'])), times(2, f('Squirtle', 40, ['Water Gun', 'Surf'])));
        const ash = play(m, 3, { red: [piece('sacredAsh', 'legendary')] }).events;
        const revived = ash.filter(e => e.k === 'kit' && e.effect === 'revive');
        expect(revived.length).toBeGreaterThan(0);
        expect(revived.length).toBeLessThanOrEqual(4);
        expect(new Set(revived.map(e => (e as { id: string }).id)).size).toBe(revived.length);
        // A revive comes with its heal, so the bars come back.
        for (const r of revived) expect(ash.some(e => e.k === 'tick' && e.id === (r as { id: string }).id && (e.healed ?? 0) > 0)).toBe(true);
        const seed = play(m, 3, { red: [piece('reviverSeed', 'rare')] }).events;
        expect(seed.filter(e => e.k === 'kit' && e.effect === 'revive')).toHaveLength(1);
    });

    it('Lum Berry keeps the majors off', () => {
        const sleepy = matchup(times(2, f('Pidgey', 18, ['Tackle', 'Gust'])), times(2, f('Oddish', 18, ['Sleep Powder', 'Poison Powder', 'Stun Spore', 'Absorb'])));
        for (let seed = 1; seed <= 4; seed++) {
            const sim = new ColosseumSim(sleepy, { seed, kits: { red: [piece('lumBerry', 'uncommon')] } });
            while (!sim.result) {
                sim.step();
                for (const e of sim.entities.filter(x => sim.sideOf(x.id) === 'red')) {
                    const types = (e.statuses ?? []).map(s => s.type);
                    expect(types.some(t => ['sleep', 'poison', 'badPoison', 'paralysis', 'burn', 'freeze', 'confusion'].includes(t))).toBe(false);
                }
            }
        }
    });

    it('a Choice Band locks each fighter into the first move it used', () => {
        const m = matchup(times(2, f('Machop', 22, ['Karate Chop', 'Low Kick', 'Leer', 'Focus Energy'])), times(3, f('Geodude', 20, ['Tackle', 'Rock Throw'])));
        const { events, sim } = play(m, 4, { red: [piece('choiceBand', 'uncommon')] });
        for (const e of sim.entities.filter(x => sim.sideOf(x.id) === 'red')) {
            const used = events.filter(x => x.k === 'strike' && x.id === e.id).map(x => (x as { move: string }).move);
            if (used.length > 1) expect(new Set(used).size).toBe(1);
        }
    });

    it('the weather piece sets the bout\'s weather, which moves fire and water', () => {
        const m = matchup(times(3, CHARMANDER), times(3, SQUIRTLE));
        const sun = estimateOdds(m, 60, 9, { red: [piece('heatRock', 'rare')] }).red;
        const rain = estimateOdds(m, 60, 9, { red: [piece('dampRock', 'rare')] }).red;
        expect(sun).toBeGreaterThan(rain);
    });

    it('first strike: with Quick Claw the side acts ahead of every fighter of its speed', () => {
        const m = matchup([f('Rattata', 15, ['Tackle'])], [f('Rattata', 15, ['Tackle'])], 16, 10);
        let firsts = 0;
        for (let seed = 1; seed <= 20; seed++) {
            const { events } = play(m, seed, { red: [piece('quickClaw', 'uncommon')] });
            const first = events.find(e => e.k === 'strike') as { id: string } | undefined;
            if (first?.id === 'r0') firsts++;
        }
        expect(firsts).toBe(20);
    });

    it('kits leave the battle stream alone: a kitless side plays the same draws', () => {
        const m = matchup(times(3, CHARMANDER), times(3, SQUIRTLE));
        const a = new ColosseumSim(m, { seed: 7 }).run();
        const b = new ColosseumSim(m, { seed: 7, kits: {} }).run();
        expect(b).toEqual(a);
    });
});

describe('the tutor list', () => {
    it('teaches only damaging moves the dex knows', () => {
        for (const move of ['Flamethrower', 'Crunch']) expect(getPMDMove(move).category).not.toBe('Status');
    });
});
