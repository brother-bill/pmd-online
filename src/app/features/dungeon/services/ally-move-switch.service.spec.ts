import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AllyMoveSwitchService } from './ally-move-switch.service';
import { DungeonTurnStore } from '../lib/turn-system/dungeon-turn.store';
import { SaveService } from '../../../core/services/save/save.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { ALLY_MOVES_OFF_SETTING, parseSavedMoveSwitches } from '../lib/ally-move-switch-save';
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
    const service = TestBed.inject(AllyMoveSwitchService);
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
    return { state, store, startRun, settle, saved };
}

describe('AllyMoveSwitchService — switched-off moves are kept between runs', () => {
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
