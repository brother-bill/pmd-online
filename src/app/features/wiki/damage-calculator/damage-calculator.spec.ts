import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { BALANCE, isMeleeRange } from '../../../shared/config/balance.config';
import { dungeonLevel, enemyLevelForFloor, floorsForDungeon, DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { calculatePMDDamage, getPMDMove } from '../../../shared/lib/pokemon-data';
import { DUNGEON_SPAWN_TABLES } from '../../dungeon/config/dungeon-spawn-tables.generated';
import { getDefaultMoveset } from '../../dungeon/lib/turn-system/entity-stats-factory';
import { WIKI_SECTIONS } from '../wiki.content';
import { CALCULATOR_SECTION_ID, fragmentSectionId } from './calculator-link';
import {
    DEFAULT_ATTACKER,
    DEFAULT_DEFENDER,
    DEFAULT_MOVE,
    calculableMoves,
    calculateMatchup,
    defaultAbility,
    defaultInputs,
    heldStatItems,
    inputsFromFragment,
    isCalculableMove,
    matchupFragment,
    speciesNames,
    type CalcInputs,
} from './damage-calculator';
import { STAT_KEYS, TYPE_KEYS, WEATHER_KEYS, damageSteps } from './damage-steps';

const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const ROOT = nodeProcess?.cwd() ?? '';

interface Tree {
    [key: string]: Tree | string;
}
const pack = (lang: string) => JSON.parse(readFileSync(join(ROOT, `public/i18n/${lang}.json`), 'utf8')) as Tree;
const resolve = (tree: Tree, key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node && typeof node === 'object' ? (node as Tree)[part] : undefined), tree);

function variant(change: (inputs: CalcInputs) => void): CalcInputs {
    const inputs = defaultInputs();
    change(inputs);
    return inputs;
}

describe('the damage calculator’s defaults: a new player’s first floor', () => {
    it('is the starter at the starting level against a Tiny Woods enemy at floor 1’s level', () => {
        const inputs = defaultInputs();
        const first = DUNGEON_REGISTRY[0];
        expect(first.id).toBe('tiny-woods');
        expect(inputs.attacker).toMatchObject({ species: DEFAULT_ATTACKER, level: BALANCE.starterLevel, stage: 0, item: '' });
        expect(DUNGEON_SPAWN_TABLES['tiny-woods'].map(entry => entry.species)).toContain(DEFAULT_DEFENDER);
        expect(inputs.defender.level).toBe(enemyLevelForFloor(dungeonLevel(first.index), 1, floorsForDungeon(first.index)));
        expect(inputs).toMatchObject({ side: 'team', foe: 'wild', teamSize: 1, weather: '', critical: false });
    });

    it('opens on a move the starter knows at that level, one the calculator shows', async () => {
        const moves = await getDefaultMoveset(DEFAULT_ATTACKER, BALANCE.starterLevel);
        expect(moves).toContain(DEFAULT_MOVE);
        expect(isCalculableMove(DEFAULT_MOVE)).toBe(true);
    });

    it('lists the dex’s species and the moves it can show, never a status move or a rolled one', () => {
        expect(speciesNames()).toEqual(expect.arrayContaining([DEFAULT_ATTACKER, DEFAULT_DEFENDER]));
        const moves = calculableMoves();
        expect(moves.length).toBeGreaterThan(300);
        expect(moves).toEqual(expect.arrayContaining(['Tackle', 'Thunder Shock', 'Seismic Toss', 'Super Fang']));
        for (const absent of ['Growl', 'Magnitude', 'Present', 'Psywave', 'Hidden Power', 'Spit Up']) {
            expect(moves).not.toContain(absent);
        }
        expect(heldStatItems().map(item => item.id)).toEqual(
            expect.arrayContaining(['power_band', 'special_band', 'defense_scarf', 'zinc_band']),
        );
    });
});

describe('the share link', () => {
    it('carries every input through a plain #hash and back', () => {
        const inputs = variant(c => {
            c.attacker = { species: 'Charmander', level: 12, ability: 'Solar Power', item: 'special_band', stage: 3 };
            c.defender = { species: 'Wingull', level: 9, ability: 'Hydration', item: 'zinc_band', stage: -2 };
            c.move = 'Ember';
            c.side = 'foe';
            c.foe = 'raid';
            c.teamSize = 4;
            c.weather = 'sunny';
            c.critical = true;
            c.burned = true;
            c.screen = true;
            c.wideOpen = true;
            c.grounded = true;
        });
        const fragment = matchupFragment(inputs);
        expect(fragment.startsWith(`${CALCULATOR_SECTION_ID}?`)).toBe(true);
        expect(fragmentSectionId(fragment)).toBe(CALCULATOR_SECTION_ID);
        expect(inputsFromFragment(`#${fragment}`)).toEqual(inputs);
    });

    it('keeps the default link short, and the default is what an empty link opens', () => {
        expect(matchupFragment(defaultInputs())).toBe('damage-calculator?a=pikachu&al=5&d=wingull&dl=3&m=thundershock&s=team');
        expect(inputsFromFragment(CALCULATOR_SECTION_ID)).toEqual(defaultInputs());
    });

    it('falls back field by field on anything unknown or out of range', () => {
        const opened = inputsFromFragment('damage-calculator?a=missingno&al=500&aa=hugepower&ai=gold&as=99&m=growl&s=x&w=lava&t=0');
        expect(opened).toEqual(variant(c => {
            c.attacker.level = 100;
            c.attacker.stage = 10;
        }));
    });

    it('is not the calculator’s for any other fragment', () => {
        expect(inputsFromFragment('#battle')).toBeNull();
        expect(fragmentSectionId('battle')).toBe('battle');
    });

    it('names a section the reader really has', () => {
        expect(WIKI_SECTIONS.map(section => section.id)).toContain(CALCULATOR_SECTION_ID);
    });
});

describe('the explanation', () => {
    it('is the engine’s own result for the default matchup', () => {
        const { inputs, engine } = calculateMatchup(defaultInputs());
        expect(engine).toEqual(calculatePMDDamage(inputs.attacker.species, inputs.defender.species, inputs.move, {
            attackerLevel: inputs.attacker.level, defenderLevel: inputs.defender.level,
            attackerAbility: inputs.attacker.ability, defenderAbility: inputs.defender.ability,
            isCritical: false, isTeamMember: true,
        }));
    });

    it('adds up: the level term and base damage, the middle, the type swap and the spread', () => {
        for (const inputs of [defaultInputs(), variant(c => { c.critical = true; c.attacker.stage = 4; c.weather = 'fog'; })]) {
            const { trace, rolls } = calculateMatchup(inputs);
            const { level, levelTerm = 0, power = 0, attack = 0, defense = 0 } = trace;
            expect(levelTerm).toBe(Math.floor((2 * level) / 5) + 2);
            expect(trace.baseDamage).toBe(Math.floor(Math.floor((levelTerm * power * attack) / defense) / 50) + 2);
            const [low, high] = trace.mainlineRange!;
            expect(trace.middle).toBe((low + high) / 2);
            expect(trace.afterType).toBeCloseTo((trace.middle! * trace.pmdTypeFactor) / trace.mainlineTypeFactor, 10);
            const last = trace.modifiers.at(-1)?.value ?? trace.afterType!;
            expect(trace.beforeSpread).toBe(last);
            expect(rolls[0].roll).toBe(Math.max(1, Math.floor(last * 0.875)));
            expect(rolls[15].roll).toBe(Math.max(1, Math.floor(last * 1.125)));
        }
    });

    it('shows the default matchup in the order the game works it out', () => {
        const keys = damageSteps(calculateMatchup(defaultInputs())).map(step => step.key.replace('story.wiki.calculator.step.', ''));
        expect(keys).toEqual(['power', 'stats', 'level', 'base', 'stab', 'mainline', 'middle', 'type', 'spread']);
    });

    it('shows the enemy’s side: not on your team, then the tuning, with its ranged penalty for a ranged move', () => {
        const ranged = calculableMoves().find(move => !isMeleeRange(getPMDMove(move).range) && getPMDMove(move).type === 'Water');
        for (const move of ['Water Gun', ranged!]) {
            const result = calculateMatchup(variant(c => {
                c.attacker = { species: 'Wingull', level: 3, ability: 'Keen Eye', item: '', stage: 0 };
                c.defender = { species: 'Pikachu', level: 5, ability: 'Static', item: '', stage: 0 };
                c.move = move;
                c.side = 'foe';
            }));
            const keys = damageSteps(result).map(step => step.key);
            expect(keys).toContain('story.wiki.calculator.step.mod.not-team');
            expect(keys.at(-1)).toBe(isMeleeRange(getPMDMove(move).range)
                ? 'story.wiki.calculator.step.tuning.wild'
                : 'story.wiki.calculator.step.tuning.ranged');
            expect(result.hitsToDefeat![0]).toBeLessThanOrEqual(result.hitsToDefeat![1]);
        }
    });

    it('works a wild hit out with the BALANCE row for the attacker’s level, at each row’s edge', () => {
        const rows = BALANCE.enemyDamageScalarByLevel;
        rows.forEach((row, i) => {
            const level = Number.isFinite(row.maxLevel) ? row.maxLevel : rows[i - 1]!.maxLevel + 1;
            const result = calculateMatchup(variant(c => {
                c.attacker = { species: 'Wingull', level, ability: 'Keen Eye', item: '', stage: 0 };
                c.defender = { species: 'Pikachu', level: 50, ability: 'Static', item: '', stage: 0 };
                c.move = 'Tackle';
                c.side = 'foe';
            }));
            const tuning = damageSteps(result).at(-1)!;
            expect(tuning.key).toBe('story.wiki.calculator.step.tuning.wild');
            expect(tuning.params['factor']).toBe(row.scalar);
        });
    });

    it('shows a screen breaker unscreened: Brick Break takes the screen off before its hit (doc 83 §3.14)', () => {
        const matchup = (move: string, screen: boolean) => calculateMatchup(variant(c => {
            c.attacker = { species: 'Machop', level: 20, ability: 'Guts', item: '', stage: 0 };
            c.defender = { species: 'Rattata', level: 20, ability: 'Run Away', item: '', stage: 0 };
            c.move = move;
            c.screen = screen;
        }));
        const screenStep = (move: string) => damageSteps(matchup(move, true)).map(step => step.key).includes('story.wiki.calculator.step.reflect');
        expect(matchup('Karate Chop', true).layers.screenScalar).toBeLessThan(1);
        expect(screenStep('Karate Chop')).toBe(true);
        expect(matchup('Brick Break', true).layers.screenScalar).toBe(1);
        expect(matchup('Brick Break', true).rolls).toEqual(matchup('Brick Break', false).rolls);
        expect(screenStep('Brick Break')).toBe(false);
    });

    it('shows a stat stage on the EoS tables the status panel shows: +10 is ×1.85, not the main series\' ×4', () => {
        const top = 473 / 256;
        const neutral = calculateMatchup(defaultInputs());
        const boosted = calculateMatchup(variant(c => { c.attacker.stage = 10; }));
        const line = damageSteps(boosted).find(step => step.key === 'story.wiki.calculator.step.mod.attack-stage');
        expect(line?.params['factor']).toBe(top);
        expect(boosted.trace.attack).toBe(neutral.trace.attack);
        expect(boosted.trace.beforeSpread! / neutral.trace.beforeSpread!).toBeCloseTo(top, 12);
        expect(boosted.rolls[15].roll).toBe(Math.floor(neutral.trace.beforeSpread! * top * 1.125));

        // +10 on the defending stat halves the hit (the offensive table's
        // −10 end, read from the other side).
        const guarded = calculateMatchup(variant(c => { c.defender.stage = 10; }));
        const guard = damageSteps(guarded).find(step => step.key === 'story.wiki.calculator.step.mod.defense-stage');
        expect(guard?.params['factor']).toBeCloseTo(0.5, 12);
    });

    it('shows a converted move type, a weight an ability changed, and a second strike (#6486, part 14)', () => {
        const refrigerated = calculateMatchup(variant(c => {
            c.attacker = { species: 'Aurorus', level: 30, ability: 'Refrigerate', item: '', stage: 0 };
            c.defender = { species: 'Dratini', level: 30, ability: 'Shed Skin', item: '', stage: 0 };
            c.move = 'Tackle';
        }));
        expect(refrigerated.moveType).toBe('Ice');
        const conversion = damageSteps(refrigerated).find(step => step.key === 'story.wiki.calculator.step.type-conversion');
        expect(conversion?.params).toMatchObject({ ability: 'Refrigerate', from: { term: TYPE_KEYS.Normal }, to: { term: TYPE_KEYS.Ice } });

        const kicked = calculateMatchup(variant(c => {
            c.attacker = { species: 'Machop', level: 30, ability: 'Guts', item: '', stage: 0 };
            c.defender = { species: 'Duraludon', level: 30, ability: 'Light Metal', item: '', stage: 0 };
            c.move = 'Low Kick';
        }));
        // Duraludon has both, so they cancel out.
        expect(damageSteps(kicked).find(step => step.key === 'story.wiki.calculator.step.weight')?.params)
            .toMatchObject({ ability: 'Light Metal + Heavy Metal', factor: 1, kg: 40 });

        const bonded = calculateMatchup(variant(c => {
            c.attacker = { species: 'Kangaskhan-Mega', level: 30, ability: 'Parental Bond', item: '', stage: 0 };
            c.move = 'Body Slam';
        }));
        const scale = BALANCE.abilities.parentalBondSecondStrikeScale;
        expect(bonded.secondStrike).toEqual({
            ability: 'Parental Bond', scale,
            range: [Math.max(1, Math.floor(bonded.range[0] * scale)), Math.max(1, Math.floor(bonded.range[1] * scale))],
        });
        expect(damageSteps(bonded).at(-1)?.key).toBe('story.wiki.calculator.step.second-strike');
        // A foe's never repeats: only a leader's does.
        expect(calculateMatchup(variant(c => {
            c.attacker = { species: 'Kangaskhan-Mega', level: 30, ability: 'Parental Bond', item: '', stage: 0 };
            c.move = 'Body Slam';
            c.side = 'foe';
        })).secondStrike).toBeNull();
    });

    it('shows Protosynthesis raising the highest stat in sun, on either side of the hit (#6486, part 15)', () => {
        const sunny = calculateMatchup(variant(c => {
            c.attacker = { species: 'Great Tusk', level: 30, ability: 'Protosynthesis', item: '', stage: 0 };
            c.move = 'Tackle';
            c.weather = 'sunny';
        }));
        const step = damageSteps(sunny).find(line => line.key === 'story.wiki.calculator.step.mod.highest-stat');
        expect(step?.params).toMatchObject({
            ability: 'Protosynthesis', pokemon: 'Great Tusk', factor: BALANCE.abilities.highestStatScalar,
            stat: { term: STAT_KEYS.atk }, condition: { term: WEATHER_KEYS.sunny },
        });
        const clear = calculateMatchup(variant(c => {
            c.attacker = { species: 'Great Tusk', level: 30, ability: 'Protosynthesis', item: '', stage: 0 };
            c.move = 'Tackle';
        }));
        expect(damageSteps(clear).some(line => line.key === 'story.wiki.calculator.step.mod.highest-stat')).toBe(false);
        expect(sunny.range[1]).toBeGreaterThan(clear.range[1]);

        // Scream Tail's Special Defense is its highest: a special hit on it in sun.
        const guarded = calculateMatchup(variant(c => {
            c.defender = { species: 'Scream Tail', level: 30, ability: 'Protosynthesis', item: '', stage: 0 };
            c.weather = 'sunny';
        }));
        const guard = damageSteps(guarded).find(line => line.key === 'story.wiki.calculator.step.mod.highest-stat');
        expect(guard?.params).toMatchObject({ pokemon: 'Scream Tail', stat: { term: STAT_KEYS.spd } });
        expect(guard?.params['factor']).toBeCloseTo(1 / BALANCE.abilities.highestStatScalar, 12);
    });

    it('shows the auras and the Ruins of the two Pokémon in it (#6486, part 20)', () => {
        const stepsOf = (change: (c: CalcInputs) => void) => damageSteps(calculateMatchup(variant(change)));
        const yveltal = { species: 'Yveltal', level: 30, ability: 'Dark Aura', item: '', stage: 0 };
        const aura = stepsOf(c => { c.attacker = yveltal; c.move = 'Bite'; })
            .find(line => line.key === 'story.wiki.calculator.step.mod.type-aura');
        expect(aura?.params).toMatchObject({ ability: 'Dark Aura', factor: BALANCE.abilities.typeAuraScalar });
        const broken = stepsOf(c => {
            c.attacker = yveltal; c.move = 'Bite';
            c.defender = { species: 'Zygarde', level: 30, ability: 'Aura Break', item: '', stage: 0 };
        }).find(line => line.key === 'story.wiki.calculator.step.mod.aura-break');
        expect(broken?.params).toMatchObject({ ability: 'Dark Aura', factor: BALANCE.abilities.auraBreakScalar });
        // Sword of Ruin lowers the Defense of the Pokémon its Tackle strikes.
        const ruin = stepsOf(c => { c.attacker = { species: 'Chien-Pao', level: 30, ability: 'Sword of Ruin', item: '', stage: 0 }; c.move = 'Tackle'; })
            .find(line => line.key === 'story.wiki.calculator.step.mod.ruin');
        expect(ruin?.params).toMatchObject({ ability: 'Sword of Ruin', stat: { term: STAT_KEYS.def } });
        expect(ruin?.params['factor']).toBeCloseTo(1 / BALANCE.abilities.ruinStatScalar, 12);
    });

    it('shows Orichalcum Pulse raising Attack in sun, and Delta Stream sheltering a Flying type (#6486, part 16)', () => {
        const koraidon = (weather: CalcInputs['weather']) => calculateMatchup(variant(c => {
            c.attacker = { species: 'Koraidon', level: 30, ability: 'Orichalcum Pulse', item: '', stage: 0 };
            c.move = 'Tackle';
            c.weather = weather;
        }));
        const sunny = koraidon('sunny');
        const step = damageSteps(sunny).find(line => line.key === 'story.wiki.calculator.step.mod.field-stat');
        expect(step?.params).toMatchObject({
            ability: 'Orichalcum Pulse', pokemon: 'Koraidon', factor: BALANCE.abilities.fieldStatScalar,
            stat: { term: STAT_KEYS.atk }, condition: { term: WEATHER_KEYS.sunny },
        });
        expect(damageSteps(koraidon('')).some(line => line.key === 'story.wiki.calculator.step.mod.field-stat')).toBe(false);

        const thunderbolt = (ability: string) => calculateMatchup(variant(c => {
            c.attacker = { species: 'Rayquaza-Mega', level: 30, ability, item: '', stage: 0 };
            c.defender = { species: 'Pidgeot', level: 30, ability: 'Keen Eye', item: '', stage: 0 };
            c.move = 'Thunderbolt';
        }));
        expect(thunderbolt('Delta Stream').range[1]).toBeLessThan(thunderbolt('Air Lock').range[1]);
    });

    it('says why a hit does nothing', () => {
        const result = calculateMatchup(variant(c => {
            c.defender = { species: 'Lanturn', level: 5, ability: 'Volt Absorb', item: '', stage: 0 };
        }));
        expect(result.noDamage).toBe('absorbed');
        expect(result.range).toEqual([0, 0]);
        expect(result.hitsToDefeat).toBeNull();
        expect(damageSteps(result).at(-1)?.key).toBe('story.wiki.calculator.step.none.absorbed');
    });
});

it('shows one strike of a multi-hit move, not all of them: Gear Grind is Metal Claw, twice', () => {
    const klinklang = (move: string) => calculateMatchup(variant(c => {
        c.attacker = { species: 'Klinklang', level: 20, ability: 'Plus', item: '', stage: 0 };
        c.move = move;
    }));
    const grind = klinklang('Gear Grind');
    expect(grind.strikes).toEqual([2, 2]);
    expect(grind.range).toEqual(klinklang('Metal Claw').range);
});

describe('its words', () => {
    const steps = [
        defaultInputs(),
        variant(c => { c.side = 'foe'; c.foe = 'boss'; c.burned = true; c.screen = true; c.move = 'Quick Attack'; }),
        variant(c => { c.screen = true; c.wideOpen = true; }),
        variant(c => { c.side = 'foe'; c.foe = 'raid'; c.weather = 'fog'; c.critical = true; c.attacker.item = 'special_band'; c.defender.item = 'zinc_band'; }),
        variant(c => { c.side = 'foe'; c.move = 'Thunder'; }),
        variant(c => { c.attacker.stage = 10; c.defender.stage = -4; }),
        variant(c => { c.move = 'Seismic Toss'; }),
        variant(c => { c.move = 'Double Kick'; }),
        variant(c => { c.attacker.species = 'Rattata'; c.attacker.ability = 'Run Away'; c.move = 'Tackle'; c.defender.species = 'Gastly'; }),
        variant(c => { c.defender = { species: 'Shedinja', level: 5, ability: 'Wonder Guard', item: '', stage: 0 }; c.move = 'Tackle'; }),
        variant(c => { c.attacker.species = 'Machop'; c.attacker.ability = 'Guts'; c.move = 'Karate Chop'; c.burned = true; c.screen = true; }),
        variant(c => { c.attacker = { species: 'Aurorus', level: 30, ability: 'Refrigerate', item: '', stage: 0 }; c.move = 'Tackle'; }),
        variant(c => { c.attacker = { species: 'Kangaskhan-Mega', level: 30, ability: 'Parental Bond', item: '', stage: 0 }; c.move = 'Body Slam'; }),
        variant(c => { c.attacker.species = 'Machop'; c.attacker.ability = 'Guts'; c.move = 'Low Kick'; c.defender = { species: 'Duraludon', level: 5, ability: 'Light Metal', item: '', stage: 0 }; }),
        variant(c => { c.attacker = { species: 'Great Tusk', level: 30, ability: 'Protosynthesis', item: '', stage: 0 }; c.move = 'Tackle'; c.weather = 'sunny'; }),
        variant(c => { c.attacker = { species: 'Yveltal', level: 30, ability: 'Dark Aura', item: '', stage: 0 }; c.move = 'Bite'; }),
        variant(c => {
            c.attacker = { species: 'Yveltal', level: 30, ability: 'Dark Aura', item: '', stage: 0 }; c.move = 'Bite';
            c.defender = { species: 'Zygarde', level: 30, ability: 'Aura Break', item: '', stage: 0 };
        }),
        variant(c => { c.attacker = { species: 'Chien-Pao', level: 30, ability: 'Sword of Ruin', item: '', stage: 0 }; c.move = 'Tackle'; }),
        variant(c => { c.attacker = { species: 'Koraidon', level: 30, ability: 'Orichalcum Pulse', item: '', stage: 0 }; c.move = 'Tackle'; c.weather = 'sunny'; }),
    ].flatMap(inputs => damageSteps(calculateMatchup(inputs)));

    it('reach every kind of line, and every line has a row in en, es and ja', () => {
        const keys = new Set(steps.map(step => step.key));
        expect(keys.size).toBeGreaterThan(20);
        const terms = steps.flatMap(step => Object.values(step.params))
            .flatMap(value => (Array.isArray(value) ? value : [value]))
            .flatMap(value => (typeof value === 'object' && value && 'term' in value ? [value.term] : []));
        const all = [
            ...keys, ...terms, ...Object.values(TYPE_KEYS), ...Object.values(STAT_KEYS), ...Object.values(WEATHER_KEYS),
        ];
        for (const lang of ['en', 'es', 'ja']) {
            const tree = pack(lang);
            expect(all.filter(key => typeof resolve(tree, key) !== 'string'), lang).toEqual([]);
        }
    });

    it('fill every {{hole}} a line has', () => {
        const en = pack('en');
        for (const step of steps) {
            const holes = [...String(resolve(en, step.key)).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]);
            for (const hole of holes) expect(Object.keys(step.params), `${step.key} {{${hole}}}`).toContain(hole);
        }
    });

    it('have the same holes in every language', () => {
        const en = pack('en');
        const calculator = resolve(en, 'story.wiki.calculator') as Tree;
        const leaves = (tree: Tree, prefix: string): string[] => Object.entries(tree).flatMap(([key, value]) =>
            typeof value === 'string' ? [`${prefix}.${key}`] : leaves(value, `${prefix}.${key}`));
        const holes = (tree: Tree, key: string) =>
            [...String(resolve(tree, key)).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]).sort();
        for (const lang of ['es', 'ja']) {
            const other = pack(lang);
            for (const key of leaves(calculator, 'story.wiki.calculator')) {
                expect(holes(other, key), `${lang} ${key}`).toEqual(holes(en, key));
            }
        }
    });
});

describe('Giant Toppler (IQ, doc 112)', () => {
    const feature = BALANCE.lastIqSkills as { enabled: boolean };
    const shipped = feature.enabled;
    beforeEach(() => void (feature.enabled = true));
    afterEach(() => void (feature.enabled = shipped));
    const KEY = 'story.wiki.calculator.step.giant-toppler';
    const against = (species: string, giantToppler = true, side: 'team' | 'foe' = 'team') => calculateMatchup(variant(c => {
        c.attacker = { species: 'Machop', level: 50, ability: 'Guts', item: '', stage: 0 };
        c.defender = { species, level: 50, ability: defaultAbility(species), item: '', stage: 0 };
        c.move = 'Tackle';
        c.side = side;
        c.giantToppler = giantToppler;
    }));

    it('adds its share against a stronger species only, on a line of its own, and rides the link', () => {
        const plain = against('Snorlax', false);
        const giant = against('Snorlax');
        expect(giant.range).toEqual(plain.range.map(damage => Math.floor(damage * BALANCE.lastIqSkills.giantTopplerScalar)));
        const line = damageSteps(giant).find(step => step.key === KEY)!;
        for (const lang of ['en', 'es', 'ja']) {
            const holes = [...String(resolve(pack(lang), KEY)).matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match => match[1]);
            expect(Object.keys(line.params), lang).toEqual(expect.arrayContaining(holes));
        }
        for (const other of [plain, against('Sunkern'), against('Snorlax', true, 'foe')]) {
            expect(damageSteps(other).map(step => step.key)).not.toContain(KEY);
        }
        expect(inputsFromFragment(matchupFragment(giant.inputs))).toEqual(giant.inputs);
    });

    it('is nothing while its switch is off, in an old link too', () => {
        const link = matchupFragment(against('Snorlax').inputs);
        feature.enabled = false;
        expect(against('Snorlax').range).toEqual(against('Snorlax', false).range);
        expect(inputsFromFragment(link)!.giantToppler).toBe(false);
    });
});

describe('Wide Open (Glaive Rush, doc 83 §3.11)', () => {
    it('doubles what lands on the defender, says so on a line of its own, and rides the link', () => {
        const plain = calculateMatchup(defaultInputs());
        const open = calculateMatchup(variant(c => { c.wideOpen = true; }));
        expect(open.layers.wideOpenScalar).toBe(BALANCE.wideOpenDamageScalar);
        expect(open.range).toEqual([plain.range[0] * 2, plain.range[1] * 2]);
        expect(damageSteps(open).map(step => step.key)).toContain('story.wiki.calculator.step.wide-open');
        expect(damageSteps(plain).map(step => step.key)).not.toContain('story.wiki.calculator.step.wide-open');
        expect(matchupFragment(variant(c => { c.wideOpen = true; }))).toContain('&o=1');
    });

    it('leaves a fixed number as it is', () => {
        const plain = calculateMatchup(variant(c => { c.move = 'Seismic Toss'; }));
        const open = calculateMatchup(variant(c => { c.move = 'Seismic Toss'; c.wideOpen = true; }));
        expect(open.range).toEqual(plain.range);
        expect(damageSteps(open).map(step => step.key)).not.toContain('story.wiki.calculator.step.wide-open');
    });
});

describe('a move that fails on its target (doc 83 §3.18)', () => {
    const use = (move: string, defender: string, item = '') => calculateMatchup(variant(c => {
        c.attacker = { species: 'Mew', level: 30, ability: 'Synchronize', item: '', stage: 0 };
        c.defender = { species: defender, level: 30, ability: '', item, stage: 0 };
        c.move = move;
    }));

    it.each([
        ['Synchronoise', 'Snorlax', 'Slowbro', ''],
        ['Sky Drop', 'Pidgeot', 'Golduck', ''],
        ['Sky Drop', 'Snorlax', 'Golduck', ''],
        ['Poltergeist', 'Golduck', 'Golduck', heldStatItems()[0].id],
    ])('%s does nothing to %s, and hits %s%s', (move, spared, struck, item) => {
        expect(use(move, spared)).toMatchObject({ noDamage: 'no-effect', range: [0, 0] });
        expect(use(move, struck, item).noDamage).toBeNull();
        expect(use(move, struck, item).range[0]).toBeGreaterThan(5);
    });

    it('shows Steel Roller on a floor with a terrain', () => {
        expect(use('Steel Roller', 'Golduck').range[0]).toBeGreaterThan(5);
    });
});

describe('Grounded (Smack Down, doc 83 §3.11)', () => {
    const quake = (species: string, ability: string, grounded: boolean) => calculateMatchup(variant(c => {
        c.attacker = { species: 'Golem', level: 30, ability: 'Rock Head', item: '', stage: 0 };
        c.defender = { species, level: 30, ability, item: '', stage: 0 };
        c.move = 'Earthquake';
        c.grounded = grounded;
    }));

    it('lets Earthquake reach a Levitate holder and hit a Flying type at neutral, and rides the link', () => {
        expect(quake('Bronzong', 'Levitate', false).noDamage).toBe('no-effect');
        expect(quake('Bronzong', 'Levitate', true).noDamage).toBeNull();
        expect(quake('Bronzong', 'Levitate', true).range[0]).toBeGreaterThan(0);
        expect(quake('Pidgeot', 'Keen Eye', true).range[0]).toBeGreaterThan(quake('Pidgeot', 'Keen Eye', false).range[0]);
        expect(matchupFragment(variant(c => { c.grounded = true; }))).toContain('&g=1');
    });
});
