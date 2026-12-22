import { describe, expect, it, vi } from 'vitest';
vi.mock('phaser', async () => (await import('../../../../testing/phaser.mock')).phaserModuleMock());

import { TestBed } from '@angular/core/testing';
import { hashString } from '@singularity/pmd-contracts';

import {
    DUNGEON_FISHING,
    type DungeonCastOutcome,
    type DungeonFishing,
    type DungeonFishingSpot,
} from '../../../core/services/fishing/dungeon-fishing';
import { BALANCE } from '../../../shared/config/balance.config';
import type { LogParams } from '../../../shared/lib/log-line/log-line';
import { mixSeed } from '../../../shared/lib/util/rng';
import { castOutcomeLines, castSeed, FloorFishing, runAllowsFishing, type FloorFishingHost } from './dungeon-fishing';
import { DungeonScene } from './dungeon.scene';

/**
 * Fishing in a dungeon, the scene's half (doc 27 §2.3): where Fish is
 * offered, what a cast logs, the floor's cap, and the seed. The turn a cast
 * costs is the engine's, pinned in `fish-action.spec.ts`.
 */

type Caught = Extract<DungeonCastOutcome, { kind: 'caught' }>;
const caught = (over: Partial<Caught> = {}): Caught => ({
    kind: 'caught',
    species: 'Poliwag',
    shiny: false,
    sizeCm: 61,
    level: 5,
    ticketsAwarded: 0,
    ticketCapReached: false,
    rodUnlocked: null,
    ...over,
});

type Held = Extract<DungeonCastOutcome, { kind: 'held' }>;
const held = (over: Partial<Held> = {}): Held => ({
    kind: 'held',
    species: 'Poliwag',
    sizeCm: 61,
    ticketsAwarded: 0,
    ticketCapReached: false,
    rodUnlocked: null,
    ...over,
});

interface Opts {
    hasRod?: () => Promise<boolean>;
    kind?: 'isPit' | 'isDojo' | 'isTutorial' | 'isSeeded';
    outcomes?: (DungeonCastOutcome | Error)[];
}

function setup({ hasRod = () => Promise.resolve(true), kind, outcomes = [] }: Opts = {}) {
    const spots: DungeonFishingSpot[] = [];
    const stub = {
        hasRod: vi.fn(hasRod),
        cast: vi.fn((spot: DungeonFishingSpot): Promise<DungeonCastOutcome> => {
            spots.push(spot);
            const next = outcomes.shift() ?? { kind: 'nothing' };
            return next instanceof Error ? Promise.reject(next) : Promise.resolve(next);
        }),
    } satisfies DungeonFishing;
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DUNGEON_FISHING, useValue: stub }] });
    const at = { floor: 3, turn: 12, water: true };
    const said: { key: string; params?: LogParams }[] = [];
    const reported: string[] = [];
    const host: FloorFishingHost = {
        fishing: TestBed.inject(DUNGEON_FISHING),
        run: {
            isPit: () => kind === 'isPit',
            isDojo: () => kind === 'isDojo',
            isTutorial: () => kind === 'isTutorial',
            isSeeded: () => kind === 'isSeeded',
            dungeonId: () => 'craggy-coast',
            floorSeed: floor => 1000 + floor,
        },
        selfId: 'me',
        floorNumber: () => at.floor,
        turnNumber: () => at.turn,
        waterBeside: () => at.water,
        say: (key, params) => void said.push({ key, params }),
        report: where => void reported.push(where),
    };
    const fishing = new FloorFishing(host);
    const keys = () => said.map(line => line.key.replace('dungeon.log.fish.', ''));
    return { fishing, stub, spots, at, said, keys, reported };
}

describe('where Fish is offered', () => {
    it('beside water, with a rod, once the rod has been read', async () => {
        const { fishing, at, stub } = setup();
        expect(fishing.hereNow()).toBe(false);
        const reading = fishing.beginFloor(false);
        expect(fishing.hereNow()).toBe(false);
        await reading;
        expect(fishing.hereNow()).toBe(true);

        at.water = false;
        expect(fishing.hereNow()).toBe(false);
        at.water = true;
        expect(fishing.hereNow()).toBe(true);
        // Once a floor, never once a frame.
        expect(stub.hasRod).toHaveBeenCalledTimes(1);
    });

    it.each(['isPit', 'isDojo', 'isTutorial', 'isSeeded'] as const)('never on a run where %s', async kind => {
        const { fishing, stub } = setup({ kind });
        await fishing.beginFloor(false);
        expect(fishing.hereNow()).toBe(false);
        expect(await fishing.cast()).toBe('refused');
        expect(stub.cast).not.toHaveBeenCalled();
    });

    it('never without a rod', async () => {
        const { fishing } = setup({ hasRod: () => Promise.resolve(false) });
        await fishing.beginFloor(false);
        expect(fishing.hereNow()).toBe(false);
    });

    it('a rod read that fails is reported, and the floor offers nothing', async () => {
        const { fishing, reported } = setup({ hasRod: () => Promise.reject(new Error('db')) });
        await fishing.beginFloor(false);
        expect(fishing.hereNow()).toBe(false);
        expect(reported).toEqual(['dungeon/fishing-rod']);
    });

    it('a rod read that lands after the next floor began does not open that floor', async () => {
        const reads: ((has: boolean) => void)[] = [];
        const { fishing, at } = setup({ hasRod: () => new Promise(resolve => reads.push(resolve)) });
        const first = fishing.beginFloor(false);
        at.floor = 4;
        const second = fishing.beginFloor(false);
        reads[0](true);
        await first;
        expect(fishing.hereNow()).toBe(false);
        reads[1](true);
        await second;
        expect(fishing.hereNow()).toBe(true);
    });

    it('asks a run that says nothing of tutorials or seeds only what it knows', () => {
        expect(runAllowsFishing({ isPit: () => false, isDojo: () => false })).toBe(true);
    });
});

describe("the floor's cap", () => {
    it('is two catches', () => {
        expect(BALANCE.dungeonFishCatchesPerFloor).toBe(2);
    });

    it('refuses the third catch for free, says the water is quiet, and starts again on a new floor', async () => {
        const { fishing, stub, keys, at, said } = setup({ outcomes: [caught(), { kind: 'nothing' }, caught(), caught()] });
        await fishing.beginFloor(false);
        for (let i = 0; i < 3; i++) {
            expect(await fishing.cast()).toBe('spent');
            at.turn++;
        }
        said.length = 0;
        expect(await fishing.cast()).toBe('refused');
        expect(keys()).toEqual(['quiet']);
        expect(stub.cast).toHaveBeenCalledTimes(3);
        // The row stays: the refusal is how a player learns why.
        expect(fishing.hereNow()).toBe(true);

        at.floor = 4;
        await fishing.beginFloor(false);
        expect(await fishing.cast()).toBe('spent');
        expect(stub.cast).toHaveBeenCalledTimes(4);
    });

    it('is kept by a rebuild of the same floor (a leader switch), without a second rod read', async () => {
        const { fishing, stub } = setup({ outcomes: [caught(), caught()] });
        await fishing.beginFloor(false);
        await fishing.cast();
        await fishing.cast();
        await fishing.beginFloor(true);
        expect(await fishing.cast()).toBe('refused');
        expect(stub.hasRod).toHaveBeenCalledTimes(1);
    });

    it('does not count a Pokémon storage had no room for', async () => {
        const full: DungeonCastOutcome = { kind: 'storage-full', species: 'Poliwag' };
        const { fishing } = setup({ outcomes: [full, full, full, caught(), caught()] });
        await fishing.beginFloor(false);
        for (let i = 0; i < 5; i++) expect(await fishing.cast()).toBe('spent');
        expect(await fishing.cast()).toBe('refused');
    });

    it('counts a shiny held at the Guild Register', async () => {
        const { fishing } = setup({ outcomes: [held(), held()] });
        await fishing.beginFloor(false);
        for (let i = 0; i < 2; i++) expect(await fishing.cast()).toBe('spent');
        expect(await fishing.cast()).toBe('refused');
    });
});

describe('what a cast logs', () => {
    const cap = BALANCE.fishTicketCapPerDay;
    const lines = (outcome: DungeonCastOutcome) =>
        castOutcomeLines(outcome).map(line => line.key.replace('dungeon.log.fish.', ''));

    it('the cast first, then what came of it', async () => {
        const { fishing, keys, said } = setup({ outcomes: [caught({ ticketsAwarded: 1 })] });
        await fishing.beginFloor(false);
        await fishing.cast();
        expect(keys()).toEqual(['cast', 'caught', 'tickets']);
        expect(said[1].params).toEqual({ species: { ref: 'neutral', name: 'Poliwag' }, size: 61 });
        expect(said[2].params).toEqual({ n: 1 });
    });

    it.each<[string, DungeonCastOutcome, string[]]>([
        ['no bite', { kind: 'nothing' }, ['nothing']],
        ['no rod', { kind: 'no-rod' }, ['nothing']],
        ['storage full', { kind: 'storage-full', species: 'Poliwag' }, ['storage-full']],
        ['a shiny', caught({ shiny: true, ticketsAwarded: 1 }), ['caught', 'shiny', 'tickets']],
        ['a shiny held at the register', held({ ticketsAwarded: 1 }), ['held', 'shiny', 'tickets']],
        ['a held shiny that opens a rod', held({ rodUnlocked: 'good' }), ['held', 'shiny', 'rod-unlocked.good']],
        [
            "the day's last ticket",
            caught({ ticketsAwarded: 1, ticketCapReached: true }),
            ['caught', 'tickets', 'ticket-cap-hit'],
        ],
        ['a catch past the cap', caught({ ticketCapReached: true }), ['caught', 'ticket-cap-reached']],
        ['the Good Rod', caught({ ticketsAwarded: 1, rodUnlocked: 'good' }), ['caught', 'tickets', 'rod-unlocked.good']],
        ['the Super Rod', caught({ ticketsAwarded: 1, rodUnlocked: 'super' }), ['caught', 'tickets', 'rod-unlocked.super']],
    ])('%s', (_what, outcome, expected) => {
        expect(lines(outcome)).toEqual(expected);
    });

    it('names the Pokémon storage turned away, and the cap in numbers', () => {
        expect(castOutcomeLines({ kind: 'storage-full', species: 'Poliwag' })[0].params).toEqual({
            species: { ref: 'neutral', name: 'Poliwag' },
        });
        expect(castOutcomeLines(caught({ ticketCapReached: true })).at(-1)?.params).toEqual({ cap });
    });

    it('names the held shiny and its size', () => {
        expect(castOutcomeLines(held())[0].params).toEqual({
            species: { ref: 'neutral', name: 'Poliwag' },
            size: 61,
        });
    });

    it('a cast whose save failed is reported, spends the turn and catches nothing', async () => {
        const { fishing, keys, reported } = setup({ outcomes: [new Error('db')] });
        await fishing.beginFloor(false);
        expect(await fishing.cast()).toBe('spent');
        expect(keys()).toEqual(['cast', 'nothing']);
        expect(reported).toEqual(['dungeon/fishing-cast']);
    });
});

describe("the cast's seed", () => {
    const parts = { floorSeed: 77, turnNumber: 12, selfId: 'me', earlierThisTurn: 0 };

    it('is the floor, the turn and the player', () => {
        expect(castSeed(parts)).toBe(mixSeed(mixSeed(77, 12), hashString('me')));
    });

    it('differs by player, by turn, by floor and by cast within one turn', () => {
        const seeds = [
            parts,
            { ...parts, selfId: 'you' },
            { ...parts, turnNumber: 13 },
            { ...parts, floorSeed: 78 },
            { ...parts, earlierThisTurn: 1 },
            { ...parts, earlierThisTurn: 2 },
        ].map(castSeed);
        expect(new Set(seeds).size).toBe(seeds.length);
    });

    it('reaches the cast with the dungeon and the floor, and a sped-up leader never rolls one twice', async () => {
        const { fishing, spots, at } = setup();
        await fishing.beginFloor(false);
        await fishing.cast();
        await fishing.cast();
        at.turn = 13;
        await fishing.cast();
        const seedAt = (turnNumber: number, earlierThisTurn: number) =>
            castSeed({ floorSeed: 1003, turnNumber, selfId: 'me', earlierThisTurn });
        expect(spots).toEqual([
            { dungeonId: 'craggy-coast', floor: 3, seed: seedAt(12, 0) },
            { dungeonId: 'craggy-coast', floor: 3, seed: seedAt(12, 1) },
            { dungeonId: 'craggy-coast', floor: 3, seed: seedAt(13, 0) },
        ]);
    });
});

describe('a cast in a party', () => {
    it('spends the round as a plain wait', () => {
        const submitIntent = vi.fn();
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            session: { isActive: () => true, selfId: 'me' },
            playerAdapter: { stats: { travelSpeed: 2 } },
            floorSync: { submitIntent, isAtStairsShared: () => false },
        }) as unknown as { mirrorActionToParty(action: { type: string }): void };
        scene.mirrorActionToParty({ type: 'fish' });
        expect(submitIntent).toHaveBeenCalledExactlyOnceWith({ kind: 'wait', spd: 2 });
    });
});
