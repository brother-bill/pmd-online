import { vi } from 'vitest';

vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getPMDMove } from '../../../../shared/lib/pokemon-data';
import { CARRIED_WALLET, type CarriedWallet } from '../carried-wallet';
import { DungeonTurnStore } from '../turn-system/dungeon-turn.store';
import { EntityGrid } from '../turn-system/entity-grid';
import { createEntityStats } from '../turn-system/entity-stats-factory';
import type { DungeonEntity } from '../turn-system/entity-types';
import { RemotePeerEntity } from '../turn-system/remote-peer-entity';
import { TurnEngine } from '../turn-system/turn-engine';
import type { PPTracker } from '../turn-system/pp-tracker';
import { relearnableMoves } from './move-learn';
import { buyTutorMove, pitTutorSheet, tutorMovePower, tutorStock, tutorTeaches, type TutorRefusal } from './pit-tutor';

/**
 * A move bought during a run (doc 97 §3), over the real store and engine.
 * Every move here is on the modern level-up list of its species by level 20:
 * Charmander's Ember, and its Slash, which is over the counter's
 * power limit; Bulbasaur's Growth and Razor Leaf.
 */

const PRICE = BALANCE.relearnCost;
const LEADER_FULL = ['Scratch', 'Growl', 'Dragon Breath', 'Smokescreen'];
const ALLY_FULL = ['Tackle', 'Growl', 'Vine Whip', 'Leech Seed'];

function body(id: string, speciesName: string, moves: string[], x: number): DungeonEntity {
    return {
        id, speciesName, pokemonId: '0001',
        position: { x, y: 1 }, direction: 'down',
        stats: createEntityStats(speciesName, 20),
        moves: [...moves], isPlayer: id === 'player', isAlly: id !== 'player', statuses: [],
        setConfusionRedirect: vi.fn(),
        waitForAction: async () => ({ type: 'wait' }),
        executeAction: async () => undefined,
        destroy: vi.fn(),
    } as unknown as DungeonEntity;
}

async function counter(opts: { leader?: string[]; ally?: string[]; run?: number; wallet?: number; left?: number } = {}) {
    const debits: number[] = [];
    const wallet: CarriedWallet = { read: async () => opts.wallet ?? 0, debit: amount => void debits.push(amount) };
    TestBed.configureTestingModule({ providers: [{ provide: CARRIED_WALLET, useValue: wallet }] });
    const store = TestBed.inject(DungeonTurnStore);
    store.startDungeon('Pit of 104 Trials');
    await store.refreshWallet();
    store.earnRunMoney(opts.run ?? PRICE);

    const leader = body('player', 'Charmander', opts.leader ?? LEADER_FULL, 1);
    const ally = body('roster-bulba', 'Bulbasaur', opts.ally ?? ALLY_FULL, 2);
    const mirror = new RemotePeerEntity('bbb-peer', 'Bulbasaur', 20, { x: 3, y: 1 });
    mirror.moves = ['Tackle'];
    const grid = new EntityGrid();
    const engine = new TurnEngine(store, grid, { getTileAt: () => ({ type: 1 }) } as never, leader as never, {} as never);
    const { ppTracker } = engine as unknown as { ppTracker: PPTracker };
    for (const member of [leader, ally, mirror]) {
        if (member !== leader) grid.add(member);
        ppTracker.initEntity(member.id, member.moves);
    }
    const ledger = { left: opts.left ?? 9, standing: true };
    const buy = (member: DungeonEntity, move: string, forget: string | null = null) =>
        buyTutorMove({ member, move, forget, price: PRICE }, store, engine, {
            movesLeft: () => ledger.left,
            open: () => ledger.standing,
            note: () => void ledger.left--,
        });
    const purse = () => ({ run: store.runMoney(), wallet: store.walletMoney(), debits });
    return { store, engine, leader, ally, mirror, ppTracker, buy, purse, ledger };
}

describe('tutorStock', () => {
    it('is the town relearner\'s first page at the current level, known moves marked', async () => {
        const { leader } = await counter({ leader: ['Scratch', 'Dragon Breath'] });
        const stock = await tutorStock(leader);
        expect(stock.map(row => row.move)).toEqual(await relearnableMoves('Charmander', 20));
        expect(stock.filter(row => row.known).map(row => row.move).sort()).toEqual(['Dragon Breath', 'Scratch']);
        expect(stock).toContainEqual({ move: 'Ember', known: false, tooStrong: false });
        expect(stock).toContainEqual({ move: 'Slash', known: false, tooStrong: true });
    });

    it('follows the level the copy has now', async () => {
        const { leader } = await counter();
        leader.stats.level = 5;
        expect((await tutorStock(leader)).map(row => row.move)).not.toContain('Slash');
    });
});

describe('what he sells (BALANCE.pitRest.maxMovePower)', () => {
    it.each([
        ['Growth', 0, true], // status
        ['Ember', 40, true],
        ['Confusion', 50, true],
        ['Dragon Breath', 60, false],
        ['Slash', 70, false],
        ['Double Kick', 60, false], // 30, twice
        ['Fury Attack', 75, false], // 15, up to five times
        ['Seismic Toss', Infinity, false], // no power of its own
        ['Fissure', Infinity, false],
    ])('%s adds up to %d: taught %s', (move, power, taught) => {
        expect(tutorMovePower(move)).toBe(power);
        expect(tutorTeaches(move)).toBe(taught);
    });

    it('the sheet carries the live team, the purse and both limits', async () => {
        const { leader, ally } = await counter();
        leader.nickname = 'Cinder';
        const sheet = await pitTutorSheet([leader, ally], 740, 1);
        expect(sheet).toMatchObject({ money: 740, price: BALANCE.pitRest.relearnCost, movesLeft: 1, maxPower: BALANCE.pitRest.maxMovePower });
        expect(sheet.members.map(({ id, name, level, moves }) => ({ id, name, level, moves }))).toEqual([
            { id: 'player', name: 'Cinder', level: 20, moves: LEADER_FULL },
            { id: 'roster-bulba', name: 'Bulbasaur', level: 20, moves: ALLY_FULL },
        ]);
        expect(sheet.members[1].stock).toEqual(await tutorStock(ally));
    });

    it('the sheet says what form each member is in, for the types its moves have', async () => {
        const { leader, ally } = await counter();
        leader.formeSpecies = 'Ogerpon-Wellspring';
        const sheet = await pitTutorSheet([leader, ally], 740, 1);
        expect(sheet.members.map(({ user }) => user)).toEqual([
            { species: leader.speciesName, formeSpecies: 'Ogerpon-Wellspring' },
            { species: ally.speciesName },
        ]);
    });
});

describe('buyTutorMove', () => {
    it.each([
        ['leader', { leader: LEADER_FULL.slice(0, 2) }, 'Ember', null, ['Scratch', 'Growl', 'Ember']],
        ['leader', {}, 'Ember', 'Growl', ['Scratch', 'Ember', 'Dragon Breath', 'Smokescreen']],
        ['ally', { ally: ALLY_FULL.slice(0, 2) }, 'Growth', null, ['Tackle', 'Growl', 'Growth']],
        ['ally', {}, 'Growth', 'Growl', ['Tackle', 'Growth', 'Vine Whip', 'Leech Seed']],
    ] as const)('teaches the %s (%o) %s over %s, at full PP, for the price', async (who, opts, move, forget, after) => {
        const h = await counter({ ...opts } as Parameters<typeof counter>[0]);
        const member = h[who];
        h.engine.setMoveLinks(member.id, [true, false, true]);
        h.ppTracker.deductPP(member.id, member.moves[0]);
        const before = h.ppTracker.getMoveSlotsForEntity(member.id)!;
        const linksBefore = h.engine.getMoveLinks(member.id);

        expect(await h.buy(member, move, forget)).toEqual({ ok: true, forgot: forget });

        expect(member.moves).toEqual(after);
        const slots = h.ppTracker.getMoveSlotsForEntity(member.id)!;
        const { pp, maxPp } = getPMDMove(move);
        expect(slots.find(slot => slot.name === move)).toEqual({ name: move, currentPp: pp, maxPp });
        expect(slots.filter(slot => slot.name !== move)).toEqual(before.filter(slot => slot.name !== forget));
        // Replaced: every link on its gap. Appended: one more gap, unlinked.
        expect(h.engine.getMoveLinks(member.id)).toEqual(forget ? linksBefore : [...linksBefore, false]);
        expect(h.purse()).toEqual({ run: 0, wallet: 0, debits: [] });
    });

    it('reports nothing forgotten when a free slot took the move', async () => {
        const h = await counter({ leader: ['Scratch', 'Growl'] });
        expect(await h.buy(h.leader, 'Ember', 'Growl')).toEqual({ ok: true, forgot: null });
    });

    it('takes run money first and the rest from the wallet', async () => {
        const h = await counter({ run: 120, wallet: 3000 });
        await h.buy(h.leader, 'Ember', 'Growl');
        expect(h.purse()).toEqual({ run: 0, wallet: 3000 - (PRICE - 120), debits: [PRICE - 120] });
    });

    it('charges once for the same move asked for twice at once', async () => {
        const h = await counter({ leader: ['Scratch'], run: PRICE * 3 });
        const answers = await Promise.all([h.buy(h.leader, 'Ember'), h.buy(h.leader, 'Ember')]);
        expect(answers).toEqual([{ ok: true, forgot: null }, { ok: false, reason: 'already-known' }]);
        expect(h.leader.moves).toEqual(['Scratch', 'Ember']);
        expect(h.purse().run).toBe(PRICE * 2);
    });

    it('checks the moveset as it stands after the wait, not as it was ordered', async () => {
        const h = await counter();
        const order = h.buy(h.leader, 'Ember', 'Growl');
        h.leader.moves[1] = 'Slash';
        expect(await order).toEqual({ ok: false, reason: 'nothing-to-forget' });
        expect(h.purse().run).toBe(PRICE);
    });

    it('stops at the run\'s last move, whoever learns it and however fast it is asked', async () => {
        const h = await counter({ leader: ['Scratch'], ally: ['Tackle'], run: PRICE * 3, left: 1 });
        const answers = await Promise.all([h.buy(h.leader, 'Ember'), h.buy(h.ally, 'Growth')]);
        expect(answers).toEqual([{ ok: true, forgot: null }, { ok: false, reason: 'none-left' }]);
        expect(h.ally.moves).toEqual(['Tackle']);
        expect(h.purse().run).toBe(PRICE * 2);
    });

    it('drops an order whose floor is left while the stock is read', async () => {
        const h = await counter();
        const order = h.buy(h.leader, 'Ember', 'Growl');
        h.ledger.standing = false;
        expect(await order).toEqual({ ok: false, reason: 'counter-closed' });
        expect(h.leader.moves).toEqual(LEADER_FULL);
        expect(h.purse().run).toBe(PRICE);
    });

    it.each<[TutorRefusal, 'leader' | 'mirror', string, string | null, number]>([
        ['not-in-stock', 'leader', 'Flamethrower', 'Growl', PRICE],
        ['too-strong', 'leader', 'Slash', 'Growl', PRICE],
        ['already-known', 'leader', 'Dragon Breath', 'Growl', PRICE],
        ['nothing-to-forget', 'leader', 'Ember', null, PRICE],
        ['nothing-to-forget', 'leader', 'Ember', 'Tackle', PRICE],
        ['short-of-money', 'leader', 'Ember', 'Growl', PRICE - 101],
        ['not-your-member', 'mirror', 'Growth', null, PRICE],
    ])('refuses %s (%s, %s over %s) and changes nothing', async (reason, who, move, forget, run) => {
        // 100 in the wallet, so "short" is short across both purses.
        const h = await counter({ run, wallet: 100 });
        const member = h[who];
        h.engine.setMoveLinks(member.id, [true, false, true]);
        const state = () => structuredClone({
            moves: member.moves,
            pp: h.ppTracker.getMoveSlotsForEntity(member.id),
            links: h.engine.getMoveLinks(member.id),
            purse: h.purse(),
            log: h.store.messages(),
        });
        const before = state();
        expect(await h.buy(member, move, forget)).toEqual({ ok: false, reason });
        expect(state()).toEqual(before);
    });
});
