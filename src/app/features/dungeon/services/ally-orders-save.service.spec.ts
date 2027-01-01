import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AllyOrdersSaveService } from './ally-orders-save.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ALLY_MOVES_OFF_SETTING, parseSavedMoveSwitches } from '../lib/ally-move-switch-save';
import { ALLY_TACTICS_SETTING, parseSavedTactics } from '../lib/ally-tactics-save';
import { fakeCrashReports } from '../../../../testing/fake-crash-reports';
import type { PmdProfile, PmdRosterEntry } from '../../../core/services/database/database.service';
import type { ProfileMutation } from '../../../core/services/save/save.service';

/**
 * Switched-off partner moves are SAVED between runs (owner 2026-12-03,
 * 5429): the player does not switch the same moves off again every time they
 * enter a dungeon. Over the real turn store (what the engine's gate reads)
 * and an in-memory save holding the party and `profile.settings`.
 *
 * Resets are exactly the owner's: a different Pokemon in a partner's slot,
 * a different leader, and a move the partner no longer knows. Nothing else.
 */

const LEADER = 'roster-leader';
const PARTNER = 'roster-partner';

function member(id: string, partySlot: number, moves: string[]): PmdRosterEntry {
    return { id, species: id, dexNo: 4, level: 10, xp: 0, moves, partySlot } as PmdRosterEntry;
}

function fakeSave(roster: PmdRosterEntry[]) {
    const state = {
        roster,
        profile: { id: 'profile', teamName: 'T', money: 0, rankPoints: 0, storyFlags: {}, updatedAt: '' } as PmdProfile,
        writes: 0,
    };
    const save = {
        getRoster: vi.fn(async () => state.roster.map(entry => ({ ...entry, moves: [...entry.moves] }))),
        getProfile: vi.fn(async () => ({ ...state.profile })),
        mutateProfile: vi.fn(async <T,>(mutate: (current: PmdProfile) => ProfileMutation<T>) => {
            const { patch, result } = mutate({ ...state.profile });
            if (Object.keys(patch).length > 0) {
                state.profile = { ...state.profile, ...patch };
                state.writes++;
            }
            return result;
        }),
    };
    return { state, save };
}

function setup(roster: PmdRosterEntry[]) {
    const { state, save } = fakeSave(roster);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: CrashReportService, useValue: fakeCrashReports() },
        ],
    });
    const store = TestBed.inject(DungeonTurnStore);
    const service = TestBed.inject(AllyOrdersSaveService);
    service.start();

    /** Begin a run and wait for the save read to seed the store. */
    const startRun = async () => {
        store.startDungeon();
        TestBed.tick();
        await service.whenSeeded();
        await settle();
    };
    /** Let the effect see the store and the queued write land. */
    const settle = async () => {
        TestBed.tick();
        await Promise.resolve();
        await new Promise(resolve => setTimeout(resolve, 0));
    };
    const saved = () => parseSavedMoveSwitches(state.profile.settings?.[ALLY_MOVES_OFF_SETTING]);
    const savedTactics = () => parseSavedTactics(state.profile.settings?.[ALLY_TACTICS_SETTING]);
    return { state, store, startRun, settle, saved, savedTactics };
}

describe('AllyOrdersSaveService — switched-off moves are kept between runs', () => {
    it('a switch made in one run is in force at the next run start', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch', 'Growl'])]);
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual([]);

        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyMoveOff(PARTNER, 'Growl', true);
        await w.settle();
        expect(w.saved()).toEqual({ leader: LEADER, allies: { [PARTNER]: ['Ember', 'Growl'] } });

        // A brand-new run: the store starts empty, and the save seeds it.
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Ember', 'Growl']);

        // Switching one back on is saved too.
        w.store.setAllyMoveOff(PARTNER, 'Ember', false);
        await w.settle();
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Growl']);
    });

    it('a fused partner keeps its switches through fusing and separating: the save names the plain move (doc 113 §2)', async () => {
        const kyurem = { ...member(PARTNER, 1, ['Scary Face', 'Slash']), species: 'Kyurem' };
        const w = setup([member(LEADER, 0, ['Tackle']), { ...kyurem, fusedWith: { id: 'z', species: 'Zekrom' } }]);
        await w.startRun();
        w.store.setAllyMoveOff(PARTNER, 'Fusion Bolt', true);
        await w.settle();
        expect(w.saved()?.allies).toEqual({ [PARTNER]: ['Scary Face'] });
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Fusion Bolt']);
        expect(w.saved()?.allies).toEqual({ [PARTNER]: ['Scary Face'] });

        w.state.roster = [member(LEADER, 0, ['Tackle']), kyurem];
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Scary Face']);
    });

    it('a different Pokemon in the partner slot starts with every move on, and the old one is dropped', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])]);
        await w.startRun();
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        await w.settle();

        // The partner is sent to storage; another Pokemon takes slot 1.
        w.state.roster = [member(LEADER, 0, ['Tackle']), member(PARTNER, -1, ['Ember', 'Scratch']), member('roster-new', 1, ['Ember'])];
        await w.startRun();
        expect(w.store.allyMovesOffFor('roster-new')).toEqual([]);
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual([]);
        // The record is cleaned at once: bringing the old partner back later
        // does not revive its switches.
        expect(w.saved()).toBeNull();
        w.state.roster = [member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])];
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual([]);
    });

    it('a different leader resets every partner', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])]);
        await w.startRun();
        w.store.setAllyMoveOff(PARTNER, 'Scratch', true);
        await w.settle();

        w.state.roster = [member('roster-other', 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])];
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual([]);
        expect(w.saved()).toBeNull();
    });

    it('a move the partner no longer knows is ignored and dropped from the save', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])]);
        await w.startRun();
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyMoveOff(PARTNER, 'Scratch', true);
        await w.settle();

        // Ember was forgotten for Flamethrower in town.
        w.state.roster = [member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Flamethrower', 'Scratch'])];
        await w.startRun();
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Scratch']);
        expect(w.saved()).toEqual({ leader: LEADER, allies: { [PARTNER]: ['Scratch'] } });
    });

    it('a run start with nothing to change writes nothing; other settings are left alone', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        w.state.profile = { ...w.state.profile, settings: { emoteSlots: 'wave,cheer' } };
        await w.startRun();
        expect(w.state.writes).toBe(0);

        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        await w.settle();
        expect(w.state.writes).toBe(1);
        expect(w.state.profile.settings?.['emoteSlots']).toBe('wave,cheer');

        await w.startRun();
        expect(w.state.writes).toBe(1);
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Ember']);
    });

    it('a body that is not a party member (a dojo copy, a guest) is never written', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        w.store.setAllyMoveOff('dojo-copy-1', 'Ember', true);
        await w.settle();
        expect(w.saved()).toBeNull();
    });
});

/**
 * Partner tactics are SAVED between runs too (owner 2026-12-04): an order
 * given in one dungeon is still in force at the next. Per roster member, so
 * a new leader changes nothing; a Pokemon that leaves the party loses its
 * order, and "Let's go together" (the default) is never written.
 */
describe('AllyOrdersSaveService — partner tactics are kept between runs', () => {
    it('an order given in one run is in force at the next run start', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('together');

        w.store.setAllyTactic(PARTNER, 'go-after-foes');
        await w.settle();
        expect(w.savedTactics()).toEqual({ [PARTNER]: 'go-after-foes' });

        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('go-after-foes');

        w.store.setAllyTactic(PARTNER, 'wait-there');
        await w.settle();
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('wait-there');
    });

    it('going back to "Let\'s go together" removes the key', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        w.store.setAllyTactic(PARTNER, 'avoid-trouble');
        await w.settle();
        w.store.setAllyTactic(PARTNER, 'together');
        await w.settle();
        expect(w.state.profile.settings && ALLY_TACTICS_SETTING in w.state.profile.settings).toBe(false);
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('together');
    });

    it('a different leader keeps every partner\'s order', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        w.store.setAllyTactic(PARTNER, 'avoid-front');
        await w.settle();

        w.state.roster = [member('roster-other', 0, ['Tackle']), member(PARTNER, 1, ['Ember'])];
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('avoid-front');
        expect(w.savedTactics()).toEqual({ [PARTNER]: 'avoid-front' });
    });

    it("a mid-run leader switch's old leader keeps its order into the next run", async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        // The leader switched to the partner, and the old leader, now an ally, was told to wait.
        w.store.setAllyTactic(LEADER, 'wait-there');
        await w.settle();
        await w.startRun();
        expect(w.store.allyTacticFor(LEADER)).toBe('wait-there');
    });

    it('a Pokemon that leaves the party loses its order, and the record is cleaned at once', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        await w.startRun();
        w.store.setAllyTactic(PARTNER, 'get-away');
        await w.settle();

        w.state.roster = [member(LEADER, 0, ['Tackle']), member(PARTNER, -1, ['Ember']), member('roster-new', 1, ['Ember'])];
        await w.startRun();
        expect(w.store.allyTacticFor('roster-new')).toBe('together');
        expect(w.savedTactics()).toBeNull();
        w.state.roster = [member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])];
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('together');
    });

    it('a body that is not a party member is never written; the move switches beside it are untouched', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember', 'Scratch'])]);
        await w.startRun();
        w.store.setAllyMoveOff(PARTNER, 'Ember', true);
        w.store.setAllyTactic('dojo-copy-1', 'go-after-foes');
        await w.settle();
        expect(w.savedTactics()).toBeNull();

        w.store.setAllyTactic(PARTNER, 'group-safety');
        await w.settle();
        await w.startRun();
        expect(w.store.allyTacticFor(PARTNER)).toBe('group-safety');
        expect(w.store.allyMovesOffFor(PARTNER)).toEqual(['Ember']);
        expect(w.saved()).toEqual({ leader: LEADER, allies: { [PARTNER]: ['Ember'] } });
    });

    it('an order given before the save read lands wins over the saved one', async () => {
        const w = setup([member(LEADER, 0, ['Tackle']), member(PARTNER, 1, ['Ember'])]);
        w.state.profile = { ...w.state.profile, settings: { [ALLY_TACTICS_SETTING]: JSON.stringify({ [PARTNER]: 'get-away' }) } };
        w.store.startDungeon();
        w.store.setAllyTactic(PARTNER, 'go-after-foes');
        TestBed.tick();
        await w.settle();
        await w.settle();
        expect(w.store.allyTacticFor(PARTNER)).toBe('go-after-foes');
        expect(w.savedTactics()).toEqual({ [PARTNER]: 'go-after-foes' });
    });

    it('junk in the stored value reads as no orders', () => {
        expect(parseSavedTactics('{not json')).toBeNull();
        expect(parseSavedTactics(JSON.stringify(['x']))).toBeNull();
        expect(parseSavedTactics(JSON.stringify({ a: 'charge', b: 'together', c: 'wait-there' }))).toEqual({ c: 'wait-there' });
    });
});
