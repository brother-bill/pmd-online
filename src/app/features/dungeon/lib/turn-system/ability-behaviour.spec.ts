import { vi } from 'vitest';

// Same reason as combat-resolver.spec.ts: EventBus wraps a Phaser emitter and
// the real bundle cannot boot under jsdom. One shared factory, never an
// inline stub — see `src/testing/phaser.mock.ts`.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { StatusEngine, hasStatus } from './status-engine';
import { TrapEffectHandler } from './trap-effect-handler';
import { TrapType } from '../../../../shared/config/trap-table';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import { BALANCE } from '../../../../shared/config/balance.config';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * End-to-end cover for the abilities that used to be described and inert
 * (doc 16). `ability-engine.spec.ts` pins each predicate; this file pins that
 * the predicate is actually ASKED — a decision layer nobody calls is exactly
 * the failure mode these abilities were in before.
 *
 * Every test drives the real `CombatResolver` / `StatusEngine` /
 * `TrapEffectHandler`, and the gameplay RNG is pinned so the assertions are
 * about the ability rather than about a lucky roll.
 */

/** Math.random pinned to 0.5: hits at acc 100, no crit at the 0.12 base rate. */
const PINNED_RANDOM = 0.5;

function makeEntity(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

/**
 * The two SIDES. Range resolution only ever finds a hostile, so an attacker
 * and a defender that are both plain entities find nothing and every
 * assertion below would pass vacuously on "no damage, no status, no
 * message". The leader attacks rightward into the foe standing next to it,
 * which also keeps every roll out of the enemy-damage tuning layer.
 */
function hero(speciesName: string, ability?: string): DungeonEntity {
    const e = makeEntity({ id: 'hero', speciesName, position: { x: 1, y: 1 }, isPlayer: true });
    // The ability under test, alone: the species' second one (a body has
    // both, Explorers of Sky) would answer for it otherwise.
    if (ability) setOnlyAbility(e, ability);
    return e;
}
function setOnlyAbility(e: DungeonEntity, ability: string): void {
    e.stats.ability = ability;
    delete e.stats.secondAbility;
}
function foe(speciesName: string, ability?: string, hp = 400): DungeonEntity {
    const e = makeEntity({ id: 'enemy-1', speciesName, position: { x: 2, y: 1 } });
    if (ability) setOnlyAbility(e, ability);
    e.stats.hp = e.stats.maxHp = hp;
    return e;
}

function makeContext(entities: DungeonEntity[], weather: string | null = null) {
    const messages: string[] = [];
    const statuses: { targetId: string; status: string }[] = [];
    const extraPp: { id: string; moveName: string; amount: number }[] = [];
    const statusEngine = new StatusEngine(() => PINNED_RANDOM);
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        getWeather: () => weather,
        // The engine logs `{ key, params }` now; render through en.json so the
        // assertions below still read as the sentence a player sees.
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        getAllAllies: () => entities.filter(e => e.isAlly),
        getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
        getTeamLeader: () => entities.find(e => e.isPlayer),
        spendExtraPp: (entity, moveName, amount) =>
            void extraPp.push({ id: entity.id, moveName, amount }),
        applyStatusToEntity: (target, status, source) => {
            statuses.push({ targetId: target.id, status });
            return statusEngine.apply(target, status, pushLog(messages), source);
        },
    };
    return { context, messages, statuses, extraPp };
}

/** One attacker→defender exchange with `move`, both at the same level. */
function strike(attacker: DungeonEntity, defender: DungeonEntity, moveName: string, ctx: ReturnType<typeof makeContext>) {
    return CombatResolver.resolve(attacker, { type: 'attack', moveName }, ctx.context);
}

describe('ability behaviour: the damage path', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    it('Rock Head walks away from a recoil move that would otherwise hurt', () => {
        const build = (ability: string) => {
            const attacker = hero('Aron', ability);
            // Survives the hit, so recoil is the only thing that moves HP.
            const defender = foe('Rattata');
            const ctx = makeContext([attacker, defender]);
            const before = attacker.stats.hp;
            strike(attacker, defender, 'Double-Edge', ctx);
            return { lost: before - attacker.stats.hp, messages: ctx.messages };
        };

        const plain = build('Sturdy');
        expect(plain.lost).toBeGreaterThan(0);
        expect(plain.messages.join(' ')).toMatch(/recoil/i);

        const rockHead = build('Rock Head');
        expect(rockHead.lost).toBe(0);
        expect(rockHead.messages.join(' ')).not.toMatch(/recoil/i);
    });

    it('Liquid Ooze turns a drain around onto the drainer', () => {
        const build = (ability: string) => {
            const attacker = hero('Oddish');
            const defender = foe('Tentacool', ability);
            attacker.stats.hp = Math.floor(attacker.stats.maxHp / 2);
            const ctx = makeContext([attacker, defender]);
            const before = attacker.stats.hp;
            strike(attacker, defender, 'Absorb', ctx);
            return { delta: attacker.stats.hp - before, messages: ctx.messages };
        };

        // A plain defender: Absorb heals the user.
        expect(build('Sturdy').delta).toBeGreaterThan(0);
        // Liquid Ooze: the same number, the other way round.
        const oozed = build('Liquid Ooze');
        expect(oozed.delta).toBeLessThan(0);
        expect(oozed.messages.join(' ')).toMatch(/Liquid Ooze/);
    });

    it('Wonder Guard shrugs off a neutral hit and takes a super-effective one', () => {
        const hitWith = (moveName: string) => {
            const attacker = hero('Rattata');
            const shedinja = foe('Shedinja', 'Wonder Guard');
            const ctx = makeContext([attacker, shedinja]);
            const [result] = strike(attacker, shedinja, moveName, ctx);
            return { damage: result.damage, messages: ctx.messages };
        };

        // Ember is Fire on a Bug/Ghost — super-effective, and it lands.
        expect(hitWith('Ember').damage).toBeGreaterThan(0);
        // Water Gun is neutral on Bug/Ghost and is refused outright.
        const shrugged = hitWith('Water Gun');
        expect(shrugged.damage).toBe(0);
        expect(shrugged.messages.join(' ')).toMatch(/Wonder Guard/);
    });

    it('the regular attack goes through Wonder Guard, exactly as its text says', () => {
        const attacker = hero('Rattata');
        const shedinja = foe('Shedinja', 'Wonder Guard');
        const ctx = makeContext([attacker, shedinja]);
        // No moveName = the typeless regular attack.
        const [result] = CombatResolver.resolve(attacker, { type: 'attack' }, ctx.context);
        expect(result.damage).toBeGreaterThan(0);
    });

    it('Soundproof refuses a sound move before it can miss or land', () => {
        const attacker = hero('Jigglypuff');
        const voltorb = foe('Voltorb', 'Soundproof');
        const ctx = makeContext([attacker, voltorb]);
        // Growl is a sound-flagged STATUS move: the point of checking beside
        // Protect rather than at the damage step.
        const [result] = strike(attacker, voltorb, 'Growl', ctx);
        expect(result.hit).toBe(false);
        expect(result.damage).toBe(0);
        expect(ctx.messages.join(' ')).toMatch(/Soundproof/);
        expect(voltorb.stats.statStages.atk).toBe(10); // untouched
    });

    it('Super Luck crits where the same pinned roll would not have', () => {
        const swing = (ability: string) => {
            const attacker = hero('Murkrow', ability);
            const defender = foe('Rattata');
            const ctx = makeContext([attacker, defender]);
            // Between the base rate and base+bonus: the ONLY thing that
            // changes the outcome is the ability's threshold shift.
            const roll = (BALANCE.critRate + BALANCE.abilities.superLuckCritBonus) / 2;
            setGameplayRng(() => roll);
            const [result] = strike(attacker, defender, 'Tackle', ctx);
            return result.isCritical;
        };
        expect(swing('Sturdy')).toBe(false);
        expect(swing('Super Luck')).toBe(true);
    });

    it('Anger Point maxes the survivor’s offenses when a crit lands', () => {
        const attacker = hero('Rattata');
        const primeape = foe('Primeape', 'Anger Point');
        const ctx = makeContext([attacker, primeape]);
        setGameplayRng(() => 0); // crit
        strike(attacker, primeape, 'Tackle', ctx);
        expect(primeape.stats.statStages.atk).toBe(20);
        expect(primeape.stats.statStages.spAtk).toBe(20);
        expect(ctx.messages.join(' ')).toMatch(/Anger Point/);
    });

    it('a non-crit leaves Anger Point alone', () => {
        const attacker = hero('Rattata');
        const primeape = foe('Primeape', 'Anger Point');
        const ctx = makeContext([attacker, primeape]);
        strike(attacker, primeape, 'Tackle', ctx); // pinned 0.5 → no crit
        expect(primeape.stats.statStages.atk).toBe(10);
    });

    it('Simple doubles a stat change and the default leaves it alone', () => {
        const growl = (ability: string) => {
            const attacker = hero('Rattata');
            const target = foe('Bidoof', ability);
            const ctx = makeContext([attacker, target]);
            strike(attacker, target, 'Growl', ctx);
            return target.stats.statStages.atk;
        };
        // Growl is EoS's one step down from the neutral 10 (stat-stages.ts).
        expect(growl('Sturdy')).toBe(9);
        expect(growl('Simple')).toBe(8);
    });

    it('Shield Dust refuses a move’s after-effect but still draws its roll', () => {
        const poisoned = (ability: string) => {
            const attacker = hero('Ekans');
            const target = foe('Bidoof', ability);
            const ctx = makeContext([attacker, target]);
            let draws = 0;
            setGameplayRng(() => (draws++, 0.01)); // every secondary lands
            strike(attacker, target, 'Poison Sting', ctx);
            return { poisoned: hasStatus(target, 'poison'), draws, messages: ctx.messages };
        };

        const plain = poisoned('Sturdy');
        expect(plain.poisoned).toBe(true);

        const dusted = poisoned('Shield Dust');
        expect(dusted.poisoned).toBe(false);
        expect(dusted.messages.join(' ')).toMatch(/Shield Dust/);
        // The seeded stream must not fork on the ability's presence — that is
        // what keeps the combat-replay golden comparable.
        expect(dusted.draws).toBe(plain.draws);
    });

    it('Serene Grace lands a secondary the same roll would otherwise miss', () => {
        const burned = (ability: string) => {
            const attacker = hero('Charmander', ability);
            const target = foe('Bidoof');
            const ctx = makeContext([attacker, target]);
            // Ember burns 10% of the time; 0.15 misses that and lands the
            // doubled 20%. Accuracy and crit are pinned by the same value,
            // which at 0.15 still hits and still does not crit.
            setGameplayRng(() => 0.15);
            strike(attacker, target, 'Ember', ctx);
            return hasStatus(target, 'burn');
        };
        expect(burned('Blaze')).toBe(false);
        expect(burned('Serene Grace')).toBe(true);
    });

    it('Pressure charges the attacker a second PP, and only for a real move', () => {
        const attacker = hero('Rattata');
        const absol = foe('Absol', 'Pressure');

        const moved = makeContext([attacker, absol]);
        strike(attacker, absol, 'Tackle', moved);
        expect(moved.extraPp).toEqual([
            { id: 'hero', moveName: 'Tackle', amount: BALANCE.abilities.pressureExtraPp },
        ]);

        // The regular attack costs no PP, so there is no second point to take.
        const swung = makeContext([attacker, absol]);
        CombatResolver.resolve(attacker, { type: 'attack' }, swung.context);
        expect(swung.extraPp).toEqual([]);
    });

    it('Truant leaves its holder recharging after a move, never after a swing', () => {
        const slaking = hero('Slaking', 'Truant');
        const target = foe('Bidoof');

        const cast = makeContext([slaking, target]);
        strike(slaking, target, 'Tackle', cast);
        expect(hasStatus(slaking, 'recharging')).toBe(true);

        slaking.statuses = [];
        const swing = makeContext([slaking, target]);
        CombatResolver.resolve(slaking, { type: 'attack' }, swing.context);
        expect(hasStatus(slaking, 'recharging')).toBe(false);
    });

    it('Damp stops a Self-Destruct dead, saving the user as well as the room', () => {
        const build = (bystanderAbility: string) => {
            const electrode = hero('Electrode');
            const bystander = foe('Psyduck', bystanderAbility);
            const ctx = makeContext([electrode, bystander]);
            strike(electrode, bystander, 'Self-Destruct', ctx);
            return {
                userHp: electrode.stats.hp,
                maxHp: electrode.stats.maxHp,
                bystanderHp: bystander.stats.hp,
                bystanderMaxHp: bystander.stats.maxHp,
                messages: ctx.messages,
            };
        };
        // Without Damp the blast goes off and catches its user too (EoS: half its HP).
        const undamped = build('Sturdy');
        expect(undamped.userHp).toBeLessThan(undamped.maxHp);
        const damped = build('Damp');
        expect(damped.userHp).toBe(damped.maxHp);
        expect(damped.bystanderHp).toBe(damped.bystanderMaxHp);
        expect(damped.messages.join(' ')).toMatch(/Damp/);
    });

    it('Sand Veil only dodges in its own weather', () => {
        const dodges = (weather: string | null) => {
            const attacker = hero('Rattata');
            const cacnea = foe('Cacnea', 'Sand Veil');
            const ctx = makeContext([attacker, cacnea], weather);
            // Sand Attack is 100% accurate; the evasion stages are the only
            // thing that can pull the hit chance under this roll.
            setGameplayRng(() => 0.9);
            const [result] = strike(attacker, cacnea, 'Sand Attack', ctx);
            return result.hit;
        };
        expect(dodges(null)).toBe(true);
        expect(dodges('sandstorm')).toBe(false);
    });
});

describe('IQ behaviour: No-Charger (doc 30 §1.5)', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    /** Solar Beam charges; No-Charger unlocks at IQ 570 for groups C and F. */
    function solarBeamer(withSkill: boolean) {
        const e = hero('Bulbasaur');
        if (withSkill) {
            e.stats.iq = 570;
            e.stats.iqGroup = 'C';
        }
        return e;
    }

    it('fires on the turn it is picked instead of spending one charging', () => {
        const plain = solarBeamer(false);
        const target = foe('Rattata');
        const charging = makeContext([plain, target]);
        const [chargeTurn] = strike(plain, target, 'Solar Beam', charging);
        expect(chargeTurn.damage).toBe(0);
        expect(plain.stats.charging?.moveName).toBe('Solar Beam');
        expect(charging.messages.join(' ')).toMatch(/charging power/);

        const quick = solarBeamer(true);
        const target2 = foe('Rattata');
        const ctx = makeContext([quick, target2]);
        const [result] = strike(quick, target2, 'Solar Beam', ctx);
        expect(quick.stats.charging).toBeUndefined();
        expect(result.damage).toBeGreaterThan(0);
    });

    it('pays for the saved turn in PP, which the charging holder does not', () => {
        const quick = solarBeamer(true);
        const ctx = makeContext([quick, foe('Rattata')]);
        strike(quick, ctx.context.getAllEnemies!()[0], 'Solar Beam', ctx);
        expect(ctx.extraPp).toEqual([
            { id: 'hero', moveName: 'Solar Beam', amount: 1 },
        ]);

        const plain = solarBeamer(false);
        const plainCtx = makeContext([plain, foe('Rattata')]);
        strike(plain, plainCtx.context.getAllEnemies!()[0], 'Solar Beam', plainCtx);
        expect(plainCtx.extraPp).toEqual([]);
    });

    it('leaves the sunny Solar Beam shortcut alone — it never double-charges', () => {
        // Sun already skips the charge for everyone. A No-Charger holder in
        // the sun must not be billed twice for one saved turn.
        const quick = solarBeamer(true);
        const ctx = makeContext([quick, foe('Rattata')], 'sunny');
        strike(quick, ctx.context.getAllEnemies!()[0], 'Solar Beam', ctx);
        expect(ctx.extraPp).toHaveLength(1);
    });
});

describe('ability behaviour: the status engine', () => {
    it('Early Bird halves the sleep it is handed, leaving other states alone', () => {
        // The duration roll is `min + floor(rng * span)`; pinning it means the
        // two runs differ only by the ability.
        const engine = new StatusEngine(() => 0.99);
        const sleeper = (ability: string) => {
            const e = makeEntity({ id: ability, speciesName: 'Noctowl' });
            e.stats.ability = ability;
            engine.apply(e, 'sleep');
            return e.statuses?.[0].turnsLeft;
        };
        const plain = sleeper('Sturdy');
        const early = sleeper('Early Bird');
        expect(plain).toBeGreaterThan(0);
        expect(early).toBe(Math.round(plain! * BALANCE.abilities.earlyBirdSleepScalar));
    });

    it('Natural Cure puts a five-turn clock on a status that had none', () => {
        const engine = new StatusEngine(() => 0.5);
        const chansey = makeEntity({ id: 'c', speciesName: 'Chansey' });
        chansey.stats.ability = 'Natural Cure';
        engine.apply(chansey, 'poison');
        // Poison is `duration: null` — untimed until an item clears it — so a
        // real number here IS the ability.
        expect(chansey.statuses?.[0].turnsLeft).toBe(BALANCE.abilities.naturalCureMaxTurns);

        const plain = makeEntity({ id: 'p', speciesName: 'Bidoof' });
        engine.apply(plain, 'poison');
        expect(plain.statuses?.[0].turnsLeft).toBe(-1);
    });

    it('Hydration washes afflictions off in the rain, and only in the rain', () => {
        const engine = new StatusEngine(() => 0.99); // never rolls a Shed Skin cure
        const tick = (weather: string) => {
            const seismitoad = makeEntity({ id: 's', speciesName: 'Poliwag' });
            seismitoad.stats.ability = 'Hydration';
            engine.apply(seismitoad, 'paralysis');
            engine.tick(seismitoad, undefined, {
                getEntitiesById: () => undefined,
                getWeather: () => weather,
            });
            return hasStatus(seismitoad, 'paralysis');
        };
        expect(tick('sunny')).toBe(true);
        expect(tick('rain')).toBe(false);
    });

    it('Steadfast turns a flinch into movement speed', () => {
        const engine = new StatusEngine(() => 0.5);
        const lucario = makeEntity({ id: 'l', speciesName: 'Riolu' });
        // Steadfast alone: Riolu's other ability, Inner Focus, never cringes.
        setOnlyAbility(lucario, 'Steadfast');
        lucario.stats.travelSpeed = 1;
        engine.apply(lucario, 'cringe');
        expect(lucario.stats.travelSpeed).toBe(1 + BALANCE.abilities.speedLevelsPerBoost);

        const plain = makeEntity({ id: 'p', speciesName: 'Bidoof' });
        plain.stats.travelSpeed = 1;
        engine.apply(plain, 'cringe');
        expect(plain.stats.travelSpeed).toBe(1);
    });

    it('Cute Charm’s infatuation still answers to gender', () => {
        const engine = new StatusEngine(() => 0.5);
        const charmer = makeEntity({ id: 'charmer', speciesName: 'Clefairy' });
        // Magnemite is genderless: an Attract from anyone has nobody to charm,
        // and Cute Charm inherits that rule by going through StatusEngine.
        const magnemite = makeEntity({ id: 'magnemite', speciesName: 'Magnemite' });
        expect(engine.apply(magnemite, 'infatuation', undefined, charmer)).toBe(false);
    });
});

describe('ability behaviour: traps and held items', () => {
    function trapHarness() {
        const messages: string[] = [];
        const context = {
            addMessage: pushLog(messages),
        } as unknown as TurnEngineContext;
        const store = { dropRandomItem: () => null } as never;
        const statusEngine = { apply: () => undefined } as never;
        return { handler: new TrapEffectHandler(store, statusEngine), context, messages };
    }

    it('Suction Cups cancels the displacement but not the trap', () => {
        const { handler, context, messages } = trapHarness();
        const rooted = makeEntity({ id: 'r', speciesName: 'Octillery' });
        rooted.stats.ability = 'Suction Cups';
        const result = handler.applyTrapEffect(TrapType.Warp, rooted, context);
        expect(result.warp).toBe(false);
        // The tile still fired and still said so — only the warp was refused.
        expect(messages.join(' ')).toMatch(/warped to another location/);
        expect(messages.join(' ')).toMatch(/Suction Cups/);

        const plain = makeEntity({ id: 'p', speciesName: 'Bidoof' });
        expect(handler.applyTrapEffect(TrapType.Warp, plain, trapHarness().context).warp).toBe(true);
    });

    it('Sticky Hold keeps the held item a Trip Trap would shake loose', () => {
        const { handler, context, messages } = trapHarness();
        const gastrodon = makeEntity({ id: 'g', speciesName: 'Shellos', isAlly: true });
        gastrodon.stats.ability = 'Sticky Hold';
        gastrodon.heldItem = 'oran_berry';
        const result = handler.applyTrapEffect(TrapType.Trip, gastrodon, context);
        expect(result.droppedItemKey).toBeUndefined();
        expect(gastrodon.heldItem).toBe('oran_berry');
        expect(messages.join(' ')).toMatch(/Sticky Hold/);
    });

    it('Unburden cannot profit from an item the Sticky Trap glued on', () => {
        // Where two 2026-09-21 branches meet: held items can now be STUCK,
        // and `dropHeldItem` refuses to shake a stuck one loose. Unburden is
        // paid for LOSING the item, so a trip that drops nothing must not
        // hand out the speed — otherwise a stuck item becomes a free buff
        // every time its holder trips.
        const { handler, context, messages } = trapHarness();
        const drifloon = makeEntity({ id: 'd', speciesName: 'Drifloon', isAlly: true });
        drifloon.stats.ability = 'Unburden';
        drifloon.stats.travelSpeed = 1;
        drifloon.heldItem = 'oran_berry';
        drifloon.heldItemSticky = true;

        const result = handler.applyTrapEffect(TrapType.Trip, drifloon, context);
        expect(result.droppedItemKey).toBeUndefined();
        expect(drifloon.heldItem).toBe('oran_berry');
        expect(drifloon.stats.travelSpeed).toBe(1);
        expect(messages.join(' ')).not.toMatch(/Unburden/);
    });

    it('Unburden speeds an ally up when the same trap does shake its item loose', () => {
        const { handler, context, messages } = trapHarness();
        const drifloon = makeEntity({ id: 'd', speciesName: 'Drifloon', isAlly: true });
        drifloon.stats.ability = 'Unburden';
        drifloon.stats.travelSpeed = 1;
        drifloon.heldItem = 'oran_berry';
        const result = handler.applyTrapEffect(TrapType.Trip, drifloon, context);
        expect(result.droppedItemKey).toBe('oran_berry');
        expect(drifloon.heldItem).toBeNull();
        expect(drifloon.stats.travelSpeed).toBe(1 + BALANCE.abilities.speedLevelsPerBoost);
        expect(messages.join(' ')).toMatch(/Unburden/);
    });
});

/**
 * The ability coverage audit's first pass (docs/audit/ability-coverage.md,
 * 2026-12-07): each ability it built, through the real resolver. The damage
 * halves are `pmd-ability-coverage.spec.ts`'s.
 */
describe('ability behaviour: the coverage audit’s first pass', () => {
    beforeEach(() => setGameplayRng(() => PINNED_RANDOM));
    afterEach(() => resetGameplayRng());

    it('Sheer Force lands no extra effect, and draws the same rolls', () => {
        const poisoned = (ability: string) => {
            const attacker = hero('Nidoran-M', ability);
            const target = foe('Bidoof');
            const ctx = makeContext([attacker, target]);
            let draws = 0;
            setGameplayRng(() => (draws++, 0.01)); // every secondary would land
            strike(attacker, target, 'Poison Sting', ctx);
            return { poisoned: hasStatus(target, 'poison'), draws };
        };
        const plain = poisoned('Rivalry');
        expect(plain.poisoned).toBe(true);
        const sheer = poisoned('Sheer Force');
        expect(sheer.poisoned).toBe(false);
        expect(sheer.draws).toBe(plain.draws);
    });

    it('Water Bubble cannot be burned, and Purifying Salt cannot be poisoned', () => {
        const after = (moveName: string, ability: string, status: 'burn' | 'poison') => {
            const attacker = hero('Charmander');
            const target = foe('Dewpider', ability);
            const ctx = makeContext([attacker, target]);
            setGameplayRng(() => 0.01);
            strike(attacker, target, moveName, ctx);
            return hasStatus(target, status);
        };
        expect(after('Ember', 'Sturdy', 'burn')).toBe(true);
        expect(after('Ember', 'Water Bubble', 'burn')).toBe(false);
        expect(after('Poison Sting', 'Sturdy', 'poison')).toBe(true);
        expect(after('Poison Sting', 'Purifying Salt', 'poison')).toBe(false);
    });

    it('Sap Sipper drinks a Grass move for an Attack stage, Well-Baked Body a Fire one for two of Defense', () => {
        const absorbed = (moveName: string, ability: string) => {
            const attacker = hero('Bulbasaur');
            const target = foe('Deerling', ability);
            const ctx = makeContext([attacker, target]);
            const [result] = strike(attacker, target, moveName, ctx);
            return { damage: result.damage, stages: target.stats.statStages, messages: ctx.messages.join(' ') };
        };
        const sipped = absorbed('Vine Whip', 'Sap Sipper');
        expect(sipped.damage).toBe(0);
        expect(sipped.stages.atk).toBe(10 + BALANCE.pmdStagesPerMainlineStage);
        expect(sipped.messages).toMatch(/Sap Sipper/);
        const baked = absorbed('Ember', 'Well-Baked Body');
        expect(baked.damage).toBe(0);
        expect(baked.stages.def).toBe(10 + 2 * BALANCE.pmdStagesPerMainlineStage);
        expect(absorbed('Vine Whip', 'Sturdy').damage).toBeGreaterThan(0);
    });

    it('Earth Eater heals off a Ground move', () => {
        const attacker = hero('Diglett');
        const target = foe('Orthworm', 'Earth Eater');
        target.stats.hp = Math.floor(target.stats.maxHp / 2);
        const before = target.stats.hp;
        const ctx = makeContext([attacker, target]);
        const [result] = strike(attacker, target, 'Mud-Slap', ctx);
        expect(result.damage).toBe(0);
        expect(target.stats.hp).toBeGreaterThan(before);
    });

    it('Bulletproof refuses a bullet move and takes any other', () => {
        const hitWith = (moveName: string) => {
            const attacker = hero('Gastly');
            const target = foe('Chespin', 'Bulletproof');
            const ctx = makeContext([attacker, target]);
            const [result] = strike(attacker, target, moveName, ctx);
            return { damage: result.damage, messages: ctx.messages.join(' ') };
        };
        const refused = hitWith('Sludge Bomb');
        expect(refused.damage).toBe(0);
        expect(refused.messages).toMatch(/Bulletproof/);
        expect(hitWith('Lick').damage).toBeGreaterThan(0);
    });

    it('Iron Barbs and Rough Skin hurt a physical attacker, contact or ranged, and never a special one', () => {
        const recoil = (ability: string, moveName = 'Tackle') => {
            const attacker = hero('Rattata');
            const target = foe('Ferroseed', ability);
            const ctx = makeContext([attacker, target]);
            const before = attacker.stats.hp;
            const [result] = strike(attacker, target, moveName, ctx);
            expect(result.damage, moveName).toBeGreaterThan(0);
            return before - attacker.stats.hp;
        };
        expect(recoil('Sturdy')).toBe(0);
        for (const ability of ['Iron Barbs', 'Rough Skin']) {
            expect(recoil(ability), ability).toBeGreaterThan(0);
            expect(recoil(ability, 'Rock Throw'), ability).toBeGreaterThan(0);
            expect(recoil(ability, 'Ember'), ability).toBe(0);
        }
    });

    it('Big Pecks keeps its Defense, and only its Defense', () => {
        const attacker = hero('Rattata');
        const target = foe('Pidove', 'Big Pecks');
        const ctx = makeContext([attacker, target]);
        strike(attacker, target, 'Leer', ctx);
        expect(target.stats.statStages.def).toBe(10);
        expect(ctx.messages.join(' ')).toMatch(/Big Pecks/);
        strike(attacker, target, 'Growl', ctx);
        expect(target.stats.statStages.atk).toBe(9);
    });

    it('Contrary turns a drop into a raise, and the log says it rose', () => {
        const attacker = hero('Rattata');
        const target = foe('Snivy', 'Contrary');
        const ctx = makeContext([attacker, target]);
        strike(attacker, target, 'Growl', ctx);
        expect(target.stats.statStages.atk).toBe(11);
        expect(ctx.messages.join(' ')).toMatch(/rose/);
        expect(ctx.messages.join(' ')).not.toMatch(/fell/);
    });
});
