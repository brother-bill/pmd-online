import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { strikeHitChance } from '../turn-system/strike-inputs';
import type { PPTracker } from '../turn-system/pp-tracker';
import type { DungeonEntity, EntityAction } from '../turn-system/entity-types';
import type { WeatherType } from '../turn-system/weather-type';
import { exclusiveItemId } from '../../../../shared/config/exclusive-items/exclusive-item-id';
import type { EggItemBinding } from '../../../../shared/lib/items/egg-item-binding';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';

/**
 * The weather and PP kinds in play (doc 88 §4, EX-1d). A REAL turn engine's
 * bag hook puts the item on the team leader (`syncExclusiveGrants`, the one
 * path the scene runs), over a real `DungeonTurnStore` whose weather is set
 * the way a floor sets it. Then:
 *
 * - `weatherEvasion` meets a real hit chance (`strikeHitChance`, the one
 *   accuracy formula), read under the engine's own `getWeather()`;
 * - `weatherDoubleStrike` and `ppSaver` meet the engine's own attack path
 *   (`executeLinkedChain`, then `executeExtraSwing`, as the attack branch
 *   calls them; `extra-swing.spec.ts`'s harness) on an empty floor, where a
 *   cast into thin air still spends what a cast spends.
 *
 * Each item is checked against the same body without it.
 * `EXCLUSIVE_ITEMS_VERIFIED` names this spec for Damp Bow (rain) and Intuit
 * Bow (Clear) (`weatherEvasion`), Snow Brooch (hail) and SkyHigh Veil
 * (Clear) (`weatherDoubleStrike`), and Luck Brooch and Thundershard
 * (`ppSaver`, the second an egg item: it saves PP only for the Pichu that
 * hatched with it, doc 91 §6).
 */

const OPEN_FLOOR = { getTileAt: () => ({ type: 1 }) };

interface Body {
    species: string;
    /** The body's only ability (a second could answer for the item). */
    ability: string;
    items?: readonly string[];
    weather?: WeatherType;
    iqSkills?: string[];
    moves?: string[];
    /** Hatched Eggs' item bindings (`CARRIED_EGG.itemBindings()`). */
    bindings?: readonly EggItemBinding[];
}

/** The team leader's roster id, as the scene names it (`DungeonScene.exclusiveMember`). */
const LEADER_ROSTER_ID = 'leader-roster-id';

/** A team leader given the bag's exclusive items by a real turn engine. */
function teamLeader(body: Body) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
    if (body.weather) store.setWeather(body.weather, 50);
    const moves = body.moves ?? ['Tackle'];
    const stats = createEntityStats(body.species, 20);
    stats.ability = body.ability;
    delete stats.secondAbility;
    stats.iqSkills = body.iqSkills ?? [];
    const leader = {
        id: 'hero',
        speciesName: body.species,
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats,
        moves,
        isPlayer: true,
        isAlly: false,
        heldItem: null,
        statuses: [],
        /** Every swing this turn: the move's name, or '' for the regular attack. */
        swings: [] as string[],
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        getAttackHitDelayMs: () => 0,
        beginChainedAttack: () => undefined,
        executeAction(action: EntityAction) {
            this.swings.push(action.moveName ?? '');
            return Promise.resolve();
        },
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        destroy: () => undefined,
    };
    const engine = new TurnEngine(store, new EntityGrid(), OPEN_FLOOR as never, leader as never, {} as never);
    // What the scene hands over for a dungeon run (`DungeonScene.exclusiveMember`).
    engine.setExclusiveBag({ bindings: body.bindings ?? [], member: () => ({ rosterId: LEADER_ROSTER_ID }) });
    for (const name of body.items ?? []) store.addToInventory(exclusiveItemId(name), 1);
    engine.syncExclusiveGrants();
    engine.setMoveLinks(leader.id, [false]);
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        addMessage(key: string, params?: Record<string, unknown>): void;
        executeLinkedChain(action: EntityAction): Promise<boolean>;
        executeExtraSwing(action: EntityAction, cast?: boolean): Promise<void>;
    };
    internals.ppTracker.initEntity(leader.id, moves);
    internals.running = true;
    const messages = vi.spyOn(internals, 'addMessage');
    return {
        leader,
        engine,
        ppOf: (move: string): number =>
            internals.ppTracker.getMoveSlotsForEntity(leader.id)!.find(slot => slot.name === move)!.currentPp,
        /** One attack turn, as the engine's attack branch runs it. */
        async attack(action: EntityAction): Promise<void> {
            const cast = await internals.executeLinkedChain(action);
            await internals.executeExtraSwing(action, cast);
        },
        /** The params of each `key` line logged. */
        logged: (key: string) => messages.mock.calls.filter(call => call[0] === key).map(call => call[1]),
    };
}

/** A foe with only Run Away, so no ability of its own moves the hit chance. */
function foe(): DungeonEntity {
    const stats = createEntityStats('Rattata', 20);
    stats.ability = 'Run Away';
    delete stats.secondAbility;
    stats.iqSkills = [];
    return {
        id: 'enemy-1',
        speciesName: 'Rattata',
        pokemonId: '0000',
        position: { x: 1, y: 2 },
        direction: 'up',
        stats,
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
    } as unknown as DungeonEntity;
}

/** The foe's chance to land an 80-accuracy Tackle on the leader under the floor's weather. */
function chanceToHit(body: Body): number {
    const { leader, engine } = teamLeader(body);
    return strikeHitChance(80, foe(), leader as unknown as DungeonEntity, engine.getWeather(), 'tackle');
}

const TACKLE: EntityAction = { type: 'attack', moveName: 'Tackle', direction: 'down' };

describe('the weather and PP exclusive kinds in the real engine (doc 88 §4, EX-1d)', () => {
    afterEach(() => resetGameplayRng());

    describe('weatherEvasion', () => {
        const poliwag = (items: string[], weather?: WeatherType): Body => ({ species: 'Poliwag', ability: 'Damp', items, weather });
        const meditite = (items: string[], weather?: WeatherType): Body => ({ species: 'Meditite', ability: 'Pure Power', items, weather });

        it('Damp Bow: a foe misses Poliwag more in the rain, and as often as ever under a clear sky', () => {
            expect(chanceToHit(poliwag(['Damp Bow'], 'rain'))).toBeLessThan(chanceToHit(poliwag([], 'rain')));
            expect(chanceToHit(poliwag(['Damp Bow']))).toBe(chanceToHit(poliwag([])));
            expect(chanceToHit(poliwag(['Damp Bow'], 'sunny'))).toBe(chanceToHit(poliwag([], 'sunny')));
        });

        it('Intuit Bow (Clear): on with no weather on the floor, off in the rain', () => {
            expect(chanceToHit(meditite(['Intuit Bow']))).toBeLessThan(chanceToHit(meditite([])));
            expect(chanceToHit(meditite(['Intuit Bow'], 'rain'))).toBe(chanceToHit(meditite([], 'rain')));
            expect(chanceToHit(meditite(['Intuit Bow'], 'fog'))).toBe(chanceToHit(meditite([], 'fog')));
        });

        it('gives the Clear bow and the rain bow the same two stages in their own skies', () => {
            const clear = chanceToHit(meditite([])) / chanceToHit(meditite(['Intuit Bow']));
            const rain = chanceToHit(poliwag([], 'rain')) / chanceToHit(poliwag(['Damp Bow'], 'rain'));
            expect(clear).toBeCloseTo(rain, 10);
        });
    });

    describe('weatherDoubleStrike', () => {
        it('Snow Brooch: Delibird strikes twice in hail, named by the item, and once in the rain or a clear sky', async () => {
            const plain = teamLeader({ species: 'Delibird', ability: 'Vital Spirit', weather: 'hail' });
            await plain.attack(TACKLE);
            expect(plain.leader.swings).toEqual(['Tackle']);

            const brooch = teamLeader({ species: 'Delibird', ability: 'Vital Spirit', items: ['Snow Brooch'], weather: 'hail' });
            const before = brooch.ppOf('Tackle');
            await brooch.attack(TACKLE);
            expect(brooch.leader.swings).toEqual(['Tackle', 'Tackle']);
            // The repeat is the same use: one PP for both (#5821).
            expect(brooch.ppOf('Tackle')).toBe(before - 1);
            expect(brooch.logged('dungeon.log.ability.strike-again')).toEqual([
                expect.objectContaining({ ability: 'Snow Brooch' }),
            ]);

            for (const weather of ['rain', undefined] as const) {
                const off = teamLeader({ species: 'Delibird', ability: 'Vital Spirit', items: ['Snow Brooch'], weather });
                await off.attack(TACKLE);
                expect(off.leader.swings, String(weather)).toEqual(['Tackle']);
            }
        });

        it('names the row that holds: Swift Swim and Snow Brooch in hail is the Brooch', async () => {
            const both = teamLeader({ species: 'Delibird', ability: 'Swift Swim', items: ['Snow Brooch'], weather: 'hail' });
            await both.attack(TACKLE);
            expect(both.logged('dungeon.log.ability.strike-again')).toEqual([
                expect.objectContaining({ ability: 'Snow Brooch' }),
            ]);
        });

        it('SkyHigh Veil (Clear): Rayquaza strikes twice with no weather on the floor, and once in the sun', async () => {
            const veil = teamLeader({ species: 'Rayquaza', ability: 'Pressure', items: ['SkyHigh Veil'] });
            await veil.attack(TACKLE);
            expect(veil.leader.swings).toEqual(['Tackle', 'Tackle']);
            expect(veil.logged('dungeon.log.ability.strike-again')).toEqual([
                expect.objectContaining({ ability: 'SkyHigh Veil' }),
            ]);

            const sunny = teamLeader({ species: 'Rayquaza', ability: 'Pressure', items: ['SkyHigh Veil'], weather: 'sunny' });
            await sunny.attack(TACKLE);
            expect(sunny.leader.swings).toEqual(['Tackle']);
        });
    });

    describe('Luck Brooch (ppSaver)', () => {
        /** One Tackle by Togetic with the stream pinned at `roll`; the PP it cost and the draws it made. */
        async function tackle(items: string[], iqSkills: string[], roll: number) {
            let draws = 0;
            setGameplayRng(() => {
                draws++;
                return roll;
            });
            const h = teamLeader({ species: 'Togetic', ability: 'Hustle', items, iqSkills });
            const before = h.ppOf('Tackle');
            draws = 0;
            await h.attack(TACKLE);
            return { spent: before - h.ppOf('Tackle'), draws };
        }

        it('saves the PP on a roll under PP Saver\'s chance, and spends it without the Brooch', async () => {
            expect((await tackle([], [], 0)).spent).toBe(1);
            expect((await tackle(['Luck Brooch'], [], 0)).spent).toBe(0);
            // A roll over the chance spends it with the Brooch too.
            expect((await tackle(['Luck Brooch'], [], 0.99)).spent).toBe(1);
        });

        it('draws as the IQ skill draws, and the skill and the Brooch together still draw once', async () => {
            const none = await tackle([], [], 0.99);
            const skill = await tackle([], ['PP Saver'], 0.99);
            const brooch = await tackle(['Luck Brooch'], [], 0.99);
            const both = await tackle(['Luck Brooch'], ['PP Saver'], 0.99);
            expect(skill.draws).toBe(none.draws + 1);
            expect(brooch.draws).toBe(skill.draws);
            expect(both.draws).toBe(skill.draws);
        });

        it('helps only its family: a Pikachu with the Brooch in the bag pays and draws as without it', async () => {
            setGameplayRng(() => 0);
            const h = teamLeader({ species: 'Pikachu', ability: 'Static', items: ['Luck Brooch'] });
            const before = h.ppOf('Tackle');
            await h.attack(TACKLE);
            expect(h.ppOf('Tackle')).toBe(before - 1);
        });
    });

    describe('Thundershard (ppSaver, an egg item)', () => {
        /** The PP one Tackle costs, with every roll under PP Saver's chance. */
        async function spent(species: string, bindings: readonly EggItemBinding[]): Promise<number> {
            setGameplayRng(() => 0);
            const h = teamLeader({ species, ability: 'Static', items: ['Thundershard'], bindings });
            const before = h.ppOf('Tackle');
            await h.attack(TACKLE);
            return before - h.ppOf('Tackle');
        }
        const bound = [{ itemId: 'thundershard', rosterId: LEADER_ROSTER_ID }];

        it('saves the PP of the Pichu that hatched with it', async () => {
            expect(await spent('Pichu', bound)).toBe(0);
        });

        it('does nothing for a Pichu it is not bound to, or bound to another Pokémon', async () => {
            expect(await spent('Pichu', [])).toBe(1);
            expect(await spent('Pichu', [{ itemId: 'thundershard', rosterId: 'another-pichu' }])).toBe(1);
        });

        it('stops once its Pichu has evolved', async () => {
            expect(await spent('Pikachu', bound)).toBe(1);
        });
    });
});
