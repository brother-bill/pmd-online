import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TestBed } from '@angular/core/testing';
import { TurnEngine } from '../turn-system/turn-engine';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import { CombatResolver } from '../turn-system/combat-resolver';
import type { DungeonEntity, TurnEngineContext } from '../turn-system/entity-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { DungeonRunService } from '../../services/dungeon-run.service';
import { TownRecordsService } from '../../../../core/services/town-ledger/town-records.service';
import { emptyDojoRecord, sparTally } from '../../../../shared/lib/records/dojo-tickets';
import { SaveService } from '../../../../core/services/save/save.service';
import type { PmdTownRecords } from '../../../../core/services/database/database.service';
import { getDojoBout, getDojoRuleset } from '../../../../shared/config/dojo/dojo.config';
import { BALANCE } from '../../../../shared/config/balance.config';
import { FakeServerClock } from '../../../../../testing/fake-server-clock';

/**
 * "A bout writes nothing" — the acceptance guard for the Marowak Dojo.
 *
 * The claim has three halves and this spec covers all three:
 *
 * 1. **Nothing is earned.** The engine's XP paths — the kill award AND the
 *    Joy Ribbon held-item trickle, which does not go through the kill award
 *    at all — both yield zero with the mode flag set.
 * 2. **Nothing is persisted.** TownRecordsService runs against a database
 *    double that records every collection it is asked for, so a write to
 *    roster / bag / progress / storage / run state would show up as a call.
 * 3. **Nothing is missed.** A source audit over dungeon.scene.ts: the write
 *    paths a bout could otherwise reach (persistLeader, the quicksave, the
 *    recruit hook, the graypatch beat, Rest) each name `isDojo`, and the
 *    dojo's own exit path calls none of the expedition settlement APIs.
 *
 * Half 3 is a static check because the alternative is booting Phaser, and a
 * guard that silently disappears in a refactor is exactly the failure this
 * mode cannot survive quietly.
 */

// Specs are bundled for the browser but execute in Node (vitest/jsdom).
const nodeProcess = (globalThis as { process?: { cwd(): string } }).process;
const SCENE_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/features/dungeon/scenes/dungeon.scene.ts');
const CARRY_SRC = join(nodeProcess?.cwd() ?? '', 'src/app/features/dungeon/scenes/carry-bag.ts');

/** A plain combat entity, enough for one resolved hit. */
function makeCombatEntity(
    overrides: Partial<DungeonEntity> & { speciesName: string; level?: number },
): DungeonEntity {
    return {
        id: overrides.id ?? 'entity',
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, overrides.level ?? 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

/** One melee hit, with the dojo's XP gate on or off. */
function resolveOneHit(attacker: DungeonEntity, target: DungeonEntity, xpDisabled: boolean) {
    const entities = [attacker, target];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'enemy',
        addMessage: () => undefined,
        removeEntity: () => undefined,
        isXpDisabled: () => xpDisabled,
    };
    return CombatResolver.resolve(
        attacker,
        { type: 'attack', direction: 'right', moveName: 'Tackle' },
        context,
    );
}

function makeEngine() {
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTactic: () => 'normal',
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const grid = new EntityGrid();
    const playerAdapter = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
    };
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => null } as never,
        playerAdapter as never,
        {} as never,
    );
    return { engine, playerAdapter, grid };
}

describe('a dojo bout earns nothing', () => {
    it('awards no XP for a kill', async () => {
        const { engine, playerAdapter } = makeEngine();
        const defeated = {
            id: 'dojo-marowak-first-0',
            speciesName: 'Marowak',
            stats: createEntityStats('Marowak', 12),
            isPlayer: false,
            isAlly: false,
        };
        const award = (
            engine as never as {
                awardExperience(defeated: unknown): Promise<void>;
            }
        ).awardExperience.bind(engine);

        engine.setXpDisabled(true);
        const before = playerAdapter.stats.xp ?? 0;
        await award(defeated);
        expect(playerAdapter.stats.xp ?? 0).toBe(before);
        expect(playerAdapter.stats.level).toBe(10);

        // Control: the same call outside the dojo DOES award — otherwise
        // this test would pass just as well against a broken award path.
        engine.setXpDisabled(false);
        await award(defeated);
        expect(playerAdapter.stats.xp ?? 0).toBeGreaterThan(before);
    });

    it('blocks the Joy Ribbon XP trickle, which never touches the kill award', () => {
        // A Joy Ribbon turns damage TAKEN into XP, entirely inside the
        // resolver — so gating awardExperience alone would leave a dojo
        // fighter quietly levelling by getting hit.
        const attacker = makeCombatEntity({ id: 'dojo-0', speciesName: 'Marowak', level: 20 });
        const holder = makeCombatEntity({
            id: 'player',
            speciesName: 'Pikachu',
            level: 10,
            isPlayer: true,
            heldItem: 'joy_ribbon',
            position: { x: 2, y: 1 },
        });
        holder.stats.xp = 100;

        setGameplayRng(() => 0.5);
        try {
            const disabled = resolveOneHit(attacker, holder, true);
            expect(disabled.some(r => r.damage > 0)).toBe(true);
            expect(holder.stats.xp).toBe(100);

            // Control: the same hit outside the dojo DOES pay the ribbon
            holder.stats.hp = holder.stats.maxHp;
            resolveOneHit(attacker, holder, false);
            expect(holder.stats.xp).toBeGreaterThan(100);
        } finally {
            resetGameplayRng();
        }
    });

    it('runs no belly clock', () => {
        const { engine } = makeEngine();
        engine.setBellyDisabled(true);
        const counterBefore = (engine as never as { bellyDrainThousandths: number }).bellyDrainThousandths;
        void (
            engine as never as { processPersonalWorldPhase(): Promise<boolean> }
        ).processPersonalWorldPhase();
        expect((engine as never as { bellyDrainThousandths: number }).bellyDrainThousandths).toBe(
            counterBefore,
        );
    });
});

describe('a dojo bout is its own run mode', () => {
    let run: DungeonRunService;

    beforeEach(() => {
        TestBed.configureTestingModule({});
        run = TestBed.inject(DungeonRunService);
    });

    it('is neither a pit nor a raid, and has no stairs to route', () => {
        expect(run.startDojoBout('marowak-first')).toBe(true);
        expect(run.isDojo()).toBe(true);
        expect(run.isPit()).toBe(false);
        expect(run.isRaid()).toBe(false);
        expect(run.isActive()).toBe(true);
        expect(run.stairsLeadToBoss(1)).toBe(false);
        expect(run.stairsLeadToBoss(99)).toBe(false);
        expect(run.dl()).toBe(getDojoRuleset(getDojoBout('marowak-first')!.ruleset).levelCap);
    });

    it('refuses an unknown bout instead of starting an empty one', () => {
        expect(run.startDojoBout('no-such-bout')).toBe(false);
        expect(run.isDojo()).toBe(false);
        expect(run.isActive()).toBe(false);
    });

    it('clears on endRun, and starting another mode clears it', () => {
        run.startDojoBout('marowak-first');
        run.endRun();
        expect(run.isDojo()).toBe(false);

        run.startDojoBout('marowak-first');
        run.startPitRun();
        expect(run.isDojo()).toBe(false);
        expect(run.isPit()).toBe(true);
    });

    it('caps entrants by the ruleset, or not at all on the open mat', () => {
        const cap = getDojoRuleset(getDojoBout('marowak-first')!.ruleset).levelCap;

        run.startDojoBout('marowak-first');
        expect(run.dojoUnrestricted()).toBe(false);
        expect(run.dojoLevelCap()).toBe(cap);

        run.startDojoBout('marowak-first', undefined, true);
        expect(run.dojoUnrestricted()).toBe(true);
        expect(run.dojoLevelCap()).toBeNull();
        // …but the mat is still the mat: the AI's base-power cap (dl) is the
        // ruleset's, because the cast did not change — only the entrants.
        expect(run.dl()).toBe(cap);

        // The flag never leaks into the next run
        run.startPitRun();
        expect(run.dojoUnrestricted()).toBe(false);
        expect(run.dojoLevelCap()).toBeNull();
    });
});

describe('a dojo bout persists only its own records', () => {
    /**
     * A SaveService double — the town-records doc has exactly one owner now,
     * and the dojo reaches it through that owner's serialised mutator. It
     * records every save-side call, so a stray write is visible.
     */
    function makeSave(seed: Partial<PmdTownRecords> = {}) {
        let stored: PmdTownRecords = {
            ...seed,
            id: 'main',
            pendingRegistrations: [],
            pendingReleases: [],
            pendingRunReports: [],
            pendingPrizes: [],
            updatedAt: '2026-09-09T00:00:00.000Z',
        };
        const touched: string[] = [];
        const save = {
            async getTownRecords() {
                touched.push('townRecords:read');
                return stored;
            },
            async mutateTownRecords<T>(
                mutate: (current: PmdTownRecords) => {
                    patch: Partial<PmdTownRecords>;
                    result: T;
                },
            ) {
                touched.push('townRecords:read');
                const { patch, result } = mutate(stored);
                if (Object.keys(patch).length > 0) {
                    touched.push('townRecords:write');
                    stored = { ...stored, ...patch, id: 'main', updatedAt: 'now' };
                }
                return result;
            },
            async updateProfile() {
                touched.push('profile');
                return {} as never;
            },
            async getProfile() {
                touched.push('profile');
                return {} as never;
            },
            async addToRoster() {
                touched.push('roster');
            },
            async saveRunState() {
                touched.push('runState');
            },
        };
        return { save, touched, read: () => stored };
    }

    /** The game clock the service reads; 10:00Z is 06:00 EDT, game day 2026-09-09. */
    let clock: FakeServerClock;

    function makeService(save: unknown): TownRecordsService {
        clock = new FakeServerClock('2026-09-09T10:00:00Z');
        TestBed.configureTestingModule({
            providers: [{ provide: SaveService, useValue: save }, clock.provider()],
        });
        return TestBed.inject(TownRecordsService);
    }

    it('records the belt, the clear and the tickets — and nothing else', async () => {
        const { save, touched, read } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;

        const credit = await service.recordDojoWin(bout);
        expect(credit.firstClear).toBe(true);
        expect(credit.beltEarned).toBe('white');
        expect(credit.ticketsEarned).toBe(BALANCE.dojoTicketsPerWin);

        const dojo = read().dojo!;
        expect(dojo.belts).toEqual(['white']);
        expect(dojo.clears['marowak-first']).toBe(1);
        expect(dojo.tickets).toBe(BALANCE.dojoTicketsPerWin);
        expect(dojo.marowakResident).toBe(true);

        // The ONLY collection the dojo touched is its own
        expect(new Set(touched)).toEqual(new Set(['townRecords:read', 'townRecords:write']));
    });

    it('awards a belt once — a repeat clear pays tickets only', async () => {
        const { save, read } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;

        await service.recordDojoWin(bout);
        clock.set('2026-09-09T11:00:00Z');
        const second = await service.recordDojoWin(bout);

        expect(second.beltEarned).toBeNull();
        expect(second.firstClear).toBe(false);
        expect(second.firstClearItem).toBeUndefined();
        expect(read().dojo!.belts).toEqual(['white']);
        expect(read().dojo!.clears['marowak-first']).toBe(2);
    });

    it('keeps belts in ladder order however they were earned', async () => {
        const { save, read } = makeSave();
        const service = makeService(save);
        // Clear the third bout's belt first (a save imported mid-ladder)
        await service.recordDojoWin(getDojoBout('magnemite-patrol')!);
        await service.recordDojoWin(getDojoBout('marowak-first')!);
        expect(read().dojo!.belts).toEqual(['white', 'orange']);
    });

    it('caps the shared daily ticket earn, and reports what it withheld', async () => {
        const { save, read } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);

        for (let i = 0; i < wins; i++) await service.recordDojoWin(bout);
        expect(read().dojo!.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        expect(await service.dojoTicketsRemainingToday()).toBe(0);

        const capped = await service.recordDojoWin(bout);
        expect(capped.ticketsEarned).toBe(0);
        expect(capped.ticketsCapped).toBe(BALANCE.dojoTicketsPerWin);
        expect(read().dojo!.tickets).toBe(BALANCE.dojoTicketCapPerDay);
        // …but the clear itself still counts
        expect(read().dojo!.clears['marowak-first']).toBe(wins + 1);
    });

    it('rolls the cap over at the game day boundary, 02:00 New York', async () => {
        const { save } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        for (let i = 0; i < wins; i++) await service.recordDojoWin(bout);
        // 05:59Z is 01:59 EDT: still the 9th's game day, whatever the device's.
        clock.set('2026-09-10T05:59:00Z');
        expect(await service.dojoTicketsRemainingToday()).toBe(0);
        clock.set('2026-09-10T06:00:00Z');
        expect(await service.dojoTicketsRemainingToday()).toBe(BALANCE.dojoTicketCapPerDay);
    });

    describe('heal write-back (#1453)', () => {
        /**
         * A save from the device-local build, in Tokyo: eight tickets
         * earned on the 10th there, which is still the 9th's game day in New
         * York (2026-09-09T23:00Z is 19:00 EDT).
         */
        const tokyo = () =>
            makeSave({
                dojo: {
                    ...emptyDojoRecord(),
                    tickets: 8,
                    ticketDay: '2026-09-10',
                    ticketsToday: 8,
                },
            });

        it('a read persists the healed stamp, so tomorrow is not charged for today', async () => {
            const { save, touched, read } = tokyo();
            const service = makeService(save);
            clock.set('2026-09-09T23:00:00Z');

            // No second allowance, and none lost: the 8 still count today.
            expect(await service.dojoTicketsRemainingToday()).toBe(BALANCE.dojoTicketCapPerDay - 8);
            expect(touched).toContain('townRecords:write');
            expect(read().dojo).toMatchObject({ ticketDay: '2026-09-09', ticketsToday: 8, tickets: 8 });

            // The next game day is a fresh allowance. Unpersisted, the
            // stamp would have read "2026-09-10" = today, and the 8 again.
            clock.set('2026-09-10T06:00:00Z');
            expect(await service.dojoTicketsRemainingToday()).toBe(BALANCE.dojoTicketCapPerDay);
        });

        it('a read with nothing to heal writes nothing', async () => {
            const { save, touched } = makeSave({
                dojo: { ...emptyDojoRecord(), ticketDay: '2026-09-09', ticketsToday: 4 },
            });
            const service = makeService(save);

            expect(await service.dojoTicketsRemainingToday()).toBe(BALANCE.dojoTicketCapPerDay - 4);
            expect(touched).not.toContain('townRecords:write');
        });

        it('a refused spend still persists the heal', async () => {
            const { save, read } = makeSave({
                dojo: { ...emptyDojoRecord(), tickets: 0, ticketDay: '2026-09-10', ticketsToday: 8 },
            });
            const service = makeService(save);

            const { spent } = await service.spendDojoTickets();

            expect(spent).toBe(false);
            expect(read().dojo).toMatchObject({ tickets: 0, ticketDay: '2026-09-09', ticketsToday: 8 });
        });

        it('a past stamp just resets, and is not rewritten by a read', async () => {
            const { save, touched } = makeSave({
                dojo: { ...emptyDojoRecord(), ticketDay: '2026-09-08', ticketsToday: 12 },
            });
            const service = makeService(save);

            expect(await service.dojoTicketsRemainingToday()).toBe(BALANCE.dojoTicketCapPerDay);
            expect(touched).not.toContain('townRecords:write');
        });
    });

    it.each([
        ['loss', BALANCE.dojoTicketsPerLoss],
        ['draw', BALANCE.dojoTicketsPerLoss],
        ['win', BALANCE.dojoTicketsPerWin],
    ] as const)('a %s pays %i ticket(s) — tickets only, nothing else', async (outcome, pay) => {
        const { save, touched, read } = makeSave();
        const service = makeService(save);

        const credit = await service.recordDojoOutcome(outcome);
        expect(credit).toEqual({ ticketsEarned: pay, ticketsCapped: 0 });

        const dojo = read().dojo!;
        expect(dojo.tickets).toBe(pay);
        expect(dojo.ticketsToday).toBe(pay);
        // No belt, no clear, no Marowak — those are a won MAZE's
        expect(dojo.belts).toEqual([]);
        expect(dojo.clears).toEqual({});
        expect(dojo.marowakResident).toBe(false);
        expect(new Set(touched)).toEqual(new Set(['townRecords:read', 'townRecords:write']));
    });

    it('a lost maze is not a spar game: the spar record stays at 0', async () => {
        const { save, read } = makeSave();
        await makeService(save).recordDojoOutcome('loss');
        expect(sparTally(read().dojo!)).toEqual({ wins: 0, losses: 0, draws: 0 });
    });

    it('a spar game pays like any outcome and counts on the spar record, past the cap too', async () => {
        const { save, read } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;

        expect(await service.recordSparOutcome('win')).toEqual({
            ticketsEarned: BALANCE.dojoTicketsPerWin,
            ticketsCapped: 0,
        });
        expect(sparTally(read().dojo!)).toEqual({ wins: 1, losses: 0, draws: 0 });

        // Fill the day's cap; the record still counts every game played.
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);
        for (let i = 0; i < wins; i++) await service.recordDojoWin(bout);
        expect((await service.recordSparOutcome('loss')).ticketsEarned).toBe(0);
        await service.recordSparOutcome('draw');
        expect(sparTally(read().dojo!)).toEqual({ wins: 1, losses: 1, draws: 1 });
        expect(read().dojo!.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });

    it('a loss pays into the one daily cap a win fills', async () => {
        const { save, read } = makeSave();
        const service = makeService(save);
        const bout = getDojoBout('marowak-first')!;
        const wins = Math.ceil(BALANCE.dojoTicketCapPerDay / BALANCE.dojoTicketsPerWin);

        for (let i = 0; i < wins; i++) await service.recordDojoWin(bout);
        const loss = await service.recordDojoOutcome('loss');
        expect(loss).toEqual({ ticketsEarned: 0, ticketsCapped: BALANCE.dojoTicketsPerLoss });
        const draw = await service.recordDojoOutcome('draw');
        expect(draw.ticketsEarned).toBe(0);
        expect(read().dojo!.tickets).toBe(BALANCE.dojoTicketCapPerDay);
    });
});

describe('the scene keeps the dojo out of every write path', () => {
    const source = readFileSync(SCENE_SRC, 'utf-8');

    /** The body of a named private method, brace-matched from its signature. */
    function methodBody(name: string): string {
        const start = source.indexOf(`private async ${name}(`);
        expect(start).toBeGreaterThan(-1);
        let depth = 0;
        let i = source.indexOf('{', start);
        const open = i;
        for (; i < source.length; i++) {
            if (source[i] === '{') depth++;
            else if (source[i] === '}' && --depth === 0) break;
        }
        return source.slice(open, i + 1);
    }

    it.each([
        ['persistLeader', 'roster levels/XP/moves/PP'],
        ['quicksaveRun', 'parked run state'],
    ])('%s is gated on isDojo (would otherwise write %s)', name => {
        // persistLeader gates itself; quicksaveRun is gated at its call site
        const guarded =
            /isDojo\(\)/.test(methodBody(name)) ||
            /!this\.run\.isDojo\(\)[\s\S]{0,120}quicksaveRun/.test(source);
        expect(guarded).toBe(true);
    });

    it('turns recruitment off, so no bout can write the roster', () => {
        expect(source).toMatch(/onWildRecruit\s*=\s*this\.run\.isDojo\(\)/);
    });

    it('cannot glue a held item onto a roster Pokémon (doc 30 §1.4)', () => {
        // The arena lays its own traps (`BALANCE.dojoArenaTrapChance`), and a
        // Sticky Trap is the one trap whose effect OUTLIVES the floor. The
        // listener that persists it must refuse in a bout, or a mode that
        // costs nothing would hand out a permanent, Cleanse-Orb-only penalty
        // with no player action involved.
        const listener = source.slice(source.indexOf('AppEvents.HELD_ITEM_STICKY'));
        const gate = listener.indexOf('isDojo()');
        const write = listener.indexOf('updateRosterEntry');
        expect(gate).toBeGreaterThan(-1);
        expect(gate).toBeLessThan(write);
    });

    it.each([
        ['ITEM_STAT_BOOST', 'applyStatBoost'],
        ['ITEM_IQ_GAIN', 'applyGummiIq'],
    ])('what is eaten in a bout (%s) stays on the mat', (event, write) => {
        const listener = source.slice(source.indexOf(`AppEvents.${event}`));
        const gate = listener.indexOf('isDojo()');
        expect(gate).toBeGreaterThan(-1);
        expect(gate).toBeLessThan(listener.indexOf(write));
    });

    it('cannot be parked by Rest — leaving the mat forfeits', () => {
        const rest = source.slice(source.indexOf('AppEvents.SUSPEND_RUN'));
        const dojoGate = rest.indexOf('isDojo()');
        const forfeit = rest.indexOf("setEndReason('defeat')");
        const quicksave = rest.indexOf('quicksaveRun');
        expect(dojoGate).toBeGreaterThan(-1);
        // The forfeit happens under the gate, and BEFORE any quicksave
        expect(forfeit).toBeGreaterThan(dojoGate);
        expect(forfeit).toBeLessThan(quicksave);
    });

    it('arms no story beat and rolls no weather inside a bout', () => {
        expect(source).toMatch(/this\.run\.isDojo\(\)[\s\S]{0,40}\)\s*\{\s*\n\s*return;/);
        expect(source).toMatch(/!bossFloor && !this\.dojoArena/);
    });

    it('leaves by its own door, touching none of the expedition settlement', () => {
        const body = methodBody('finishDojoBout');
        for (const forbidden of [
            'earnMoney',
            'awardRp',
            'markCleared',
            'bankToStorage',
            'returnLootToBag',
            'saveRunState',
            'addToRoster',
            'updateRosterEntry',
            'applyCollapsePenalty',
            'maybePostRescue',
        ]) {
            expect(body).not.toContain(forbidden);
        }
        // The one exception it IS allowed: the first-clear prize. It rides
        // the grant ledger rather than `addToBag` (2026-09-12) — queued here,
        // placed at the next safe point — because the dojo results dialog
        // opens two statements later and this is not a place to interrupt.
        expect(body).not.toContain('addToBag');
        expect(body).toContain('grants.grant');
        expect(body).toContain('recordDojoWin');
    });

    it('pays nothing at all for an open-mat bout, won or lost', () => {
        // The open mat (doc 25 §5.1) runs with no level sync and your own
        // bag, so a win there says nothing about the fighter: belts,
        // tickets and the first-clear prize all sit behind the SAME gate as
        // `won`, a loss's ticket behind the same `!unrestricted`, and the
        // mode is read before endRun() clears it.
        const body = methodBody('finishDojoBout');
        expect(body).toMatch(/const unrestricted = this\.run\.dojoUnrestricted\(\)/);
        expect(body).toMatch(/if \(won && !unrestricted\)/);
        expect(body).toMatch(/else if \(!won && !unrestricted && !walkedOut\)/);
        expect(body.indexOf('dojoUnrestricted()')).toBeLessThan(body.indexOf('recordDojoWin'));
        expect(body.indexOf('dojoUnrestricted()')).toBeLessThan(body.indexOf('recordDojoOutcome'));
        expect(body.indexOf('dojoUnrestricted()')).toBeLessThan(body.indexOf('this.run.endRun()'));
    });

    it("pays a lost maze dojoTicketsPerLoss — but never a walk-out (Rest)", () => {
        // Owner's call 2026-09-28: a loss earns. A forfeit is not a loss —
        // one click would otherwise reach the daily cap faster than winning.
        const body = methodBody('finishDojoBout');
        expect(body).toContain("recordDojoOutcome('loss')");
        expect(body.indexOf('this.dojoWalkedOut')).toBeLessThan(body.indexOf('recordDojoOutcome'));
        const rest = source.slice(source.indexOf('AppEvents.SUSPEND_RUN'));
        expect(rest.indexOf('this.dojoWalkedOut = true')).toBeGreaterThan(rest.indexOf('isDojo()'));
        expect(rest.indexOf('this.dojoWalkedOut = true')).toBeLessThan(
            rest.indexOf("setEndReason('defeat')"),
        );
    });

    it('takes a COPY of the bag on the open mat, and never writes it back', () => {
        // An open-mat bout carries your bag, and a kit spar its kit, but the
        // home bag is only READ: `stockDojoBag` is handed nothing that can
        // write it, and the scene's dojo branch calls nothing else.
        const carry = readFileSync(CARRY_SRC, 'utf-8');
        const stock = carry.slice(carry.indexOf('export async function stockDojoBag('));
        expect(stock).toContain("save: Pick<CarrySave, 'getBag'>");
        expect(stock).toContain('dojoUsesBag()');
        expect(stock).not.toContain('removeFromBag');
        expect(stock).not.toContain('addToBag');
        const dojoBag = source.slice(
            source.indexOf('if (this.run.isDojo()) {'),
            source.indexOf('} else {', source.indexOf('if (this.run.isDojo()) {')),
        );
        expect(dojoBag).toContain('stockDojoBag(');
        expect(dojoBag).not.toContain('removeFromBag');
        expect(dojoBag).not.toContain('addToBag');
    });

    it.each(['leaveSparArena', 'abortSparArena'])(
        '%s leaves the mat without writing the run bag home',
        name => {
            // A kit (or a bag copy) lives in the run inventory only; the
            // spar's exits drop it with the mat — no settlement, no bag write.
            const start = source.search(new RegExp(`\\n\\s+(private )?${name}\\(\\): void \\{`));
            expect(start).toBeGreaterThan(-1);
            const body = source.slice(start, source.indexOf('\n    }\n', start));
            for (const forbidden of ['addToBag', 'returnLootToBag', 'bankToStorage', 'collapseStacks']) {
                expect(body).not.toContain(forbidden);
            }
            expect(body).toContain('this.run.endRun()');
        },
    );

    it('drops the mat when a real floor is built (Phaser reuses the scene)', () => {
        // Without this, the next expedition's turn system would read the
        // last bout's tiles — `dojoArena?.tiles` is checked before the
        // generated floor.
        const build = methodBody('buildDungeon');
        expect(build).toMatch(/this\.dojoArena = undefined;/);
        expect(source).toMatch(/this\.dojoArena\?\.tiles \?\?/);
    });

    it('returns before the expedition settlement even runs', () => {
        // The dojo branch must be the FIRST thing RETURN_TO_HUB does — a
        // later gate would already have called persistLeader by then.
        const handler = source.indexOf('AppEvents.RETURN_TO_HUB');
        const dojoExit = source.indexOf('finishDojoBout(dojoBout)', handler);
        const persist = source.indexOf('void this.persistLeader()', handler);
        expect(dojoExit).toBeGreaterThan(handler);
        expect(dojoExit).toBeLessThan(persist);
    });
});
