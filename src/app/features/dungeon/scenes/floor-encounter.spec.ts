import { describe, expect, it } from 'vitest';
import '../../story/lib/campaigns';
import { floorEncounterEnemyId } from '../../story/config/story-floor-encounters.config';
import type { FloorEncounterDef } from '../../story/config/story-floor-encounters.config';
import { parseRunStart } from '../../multiplayer/lib/parse';
import type { GridPosition } from '../lib/turn-system';
import { floorEncounterBeat } from '../../story/lib/party-story';
import type { PartyStoryWord } from '../../story/lib/party-story';
import { FloorEncounter, floorEncounterLines, floorEncounterTile } from './floor-encounter';
import type { FloorEncounterHost } from './floor-encounter';
import type { KeeperLine } from './keeper-scene';
import { JIRACHI_PARTNER_WAVE_KEY } from './keeper-scenes.act3';

const CORSOLA = 'act3.corsola-bound';
const STAR = 'act3.star-dreaming';
const RIFT = { dungeonId: 'spacial-rift', floor: 12 };

/**
 * The mid-run story encounter mechanism (doc 70 §8.1, A3-5c): which floor
 * stages what, solo and in a party, and the controller's life on a floor.
 * The lines themselves are checked with every Keeper spec's keys.
 */
describe('floorEncounterBeat: which floor stages what', () => {
    const solo = (ownBeat: string | null, at = RIFT, settled?: Set<string>) =>
        floorEncounterBeat({ word: null, party: false, ownBeat, ...at, settled });

    it('solo: the beat the director handed this floor, only on its own floor', () => {
        expect(solo(CORSOLA)).toBe(CORSOLA);
        expect(solo(CORSOLA, { dungeonId: 'spacial-rift', floor: 11 })).toBeNull();
        expect(solo(CORSOLA, { dungeonId: 'temporal-tower', floor: 12 })).toBeNull();
        expect(solo(null)).toBeNull();
        // A floor beat that is not an encounter (Act 1's graypatch room) is not ours.
        expect(solo('act1.first-graypatch', { dungeonId: 'mt-thunder', floor: 3 })).toBeNull();
        expect(solo(STAR, { dungeonId: 'the-nightmare', floor: 6 })).toBe(STAR);
    });

    it('never stages one already settled this run', () => {
        expect(solo(CORSOLA, RIFT, new Set([CORSOLA]))).toBeNull();
    });

    it("in a party, the starter's word decides for everyone, starter included", () => {
        const word = (starter: boolean, floors?: string[]): PartyStoryWord => ({ beat: null, starter, ...(floors ? { floors } : {}) });
        const party = (w: PartyStoryWord | null, ownBeat: string | null) =>
            floorEncounterBeat({ word: w, party: true, ownBeat, ...RIFT });
        // A guest whose own save has nothing due still stages the starter's.
        expect(party(word(false, [CORSOLA]), null)).toBe(CORSOLA);
        expect(party(word(true, [CORSOLA]), CORSOLA)).toBe(CORSOLA);
        // A guest whose own save has it due, behind a starter who has not: nobody.
        expect(party(word(false, []), CORSOLA)).toBeNull();
        // Only on the encounter's own floor.
        expect(floorEncounterBeat({ word: word(false, [CORSOLA]), party: true, ownBeat: null, dungeonId: 'spacial-rift', floor: 13 })).toBeNull();
        // A starter too old to say: nobody stages one (a mini-boss on one screen splits the floor).
        expect(party(word(false), CORSOLA)).toBeNull();
        expect(party(null, CORSOLA)).toBeNull();
    });

    it('carries the starter\'s floor encounters on the run start, and refuses a malformed list', () => {
        expect(parseRunStart({ dungeonId: 'spacial-rift', runSeed: 7, storyBeat: '', storyFloors: [CORSOLA] })?.storyFloors).toEqual([CORSOLA]);
        expect(parseRunStart({ dungeonId: 'spacial-rift', runSeed: 7 })?.storyFloors).toBeUndefined();
        expect(parseRunStart({ dungeonId: 'spacial-rift', runSeed: 7, storyFloors: [3] })).toBeNull();
        expect(parseRunStart({ dungeonId: 'spacial-rift', runSeed: 7, storyFloors: CORSOLA })).toBeNull();
    });
});

describe('floorEncounterLines', () => {
    it("says only the words: every direction is dropped, the runner's staging ones included", () => {
        const lines = floorEncounterLines(
            [
                { who: 'keeper', key: 'a' },
                { walk: 'keeper', to: { x: 0, y: 1 } },
                { face: 'hero', to: 'keeper' },
                { emote: 'partner', glyph: '!' },
                { pan: 'keeper' },
                { shake: 'light' },
                { flash: 1 },
                { anim: 'keeper', name: 'Nod' },
                { enter: 'cub' },
                { when: { flag: 'f' }, lines: [{ anim: 'hero', name: 'Pose' }, { who: 'hero', key: 'b' }] },
            ],
            () => true,
        );
        expect(lines.map(line => line.key)).toEqual(['a', 'b']);
    });
});

describe('floorEncounterTile', () => {
    it('picks the free tile nearest the stairs, never the stairs, the same way every time', () => {
        const stairs = { x: 5, y: 5 };
        const tiles = [{ x: 7, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 6 }, { x: 4, y: 5 }, { x: 9, y: 9 }];
        expect(floorEncounterTile(tiles, stairs)).toEqual({ x: 4, y: 5 });
        expect(floorEncounterTile([...tiles].reverse(), stairs)).toEqual({ x: 4, y: 5 });
        expect(floorEncounterTile([], stairs)).toBeNull();
    });
});

/** A floor as the controller sees it, with every call it makes recorded. */
function fakeFloor(opts: { floor?: number; dungeonId?: string | null; word?: PartyStoryWord | null; party?: boolean; dueOnOwn?: boolean; share?: number } = {}) {
    const calls = { spawned: [] as string[], said: [] as string[], played: [] as string[], settled: [] as string[], waves: 0, music: [] as boolean[], sleepers: 0 };
    const state = {
        runId: 'run-1',
        floor: opts.floor ?? 12,
        leader: { x: 0, y: 0 } as GridPosition,
        enemyAt: null as GridPosition | null,
        canSpeak: true,
        board: {} as object | null,
        waitResolvers: [] as (() => void)[],
    };
    const host: FloorEncounterHost = {
        dungeonId: () => (opts.dungeonId === undefined ? 'spacial-rift' : opts.dungeonId),
        floor: () => state.floor,
        runInstanceId: () => state.runId,
        partyStory: () => opts.word ?? null,
        partyActive: () => opts.party ?? false,
        storyTally: () => ({ done: opts.share ?? 4, total: 4 }),
        settleFloorBeat: beat => void calls.settled.push(beat),
        playedBeat: async beat => void calls.played.push(beat),
        dueOnOwnSave: async () => opts.dueOnOwn ?? false,
        pickTile: () => ({ x: 10, y: 10 }),
        roomIndexAt: pos => (pos.x >= 8 ? 1 : 2),
        leaderAt: () => state.leader,
        canSpeak: () => state.canSpeak,
        board: () => state.board,
        enemyPosition: () => state.enemyAt,
        spawnBound: async (_def: FloorEncounterDef, id: string, tile: GridPosition) => {
            calls.spawned.push(id);
            state.enemyAt = { ...tile };
            return true;
        },
        spawnSleeper: async () => {
            calls.sleepers++;
            return { destroy: () => void calls.sleepers-- };
        },
        say: async (_def: FloorEncounterDef, lines: readonly KeeperLine[]) => void calls.said.push(...lines.map(line => line.key)),
        partnerWave: async () => void calls.waves++,
        holdMusic: held => void calls.music.push(held),
        wait: () => new Promise<void>(resolve => state.waitResolvers.push(resolve)),
        reportError: error => {
            throw error;
        },
    };
    return { host, calls, state };
}

/** Let the controller's fire-and-forget steps run. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('FloorEncounter on a floor', () => {
    it('stages the mini-boss on its floor when due, speaks once in reach, and plays the beat when it falls', async () => {
        const { host, calls, state } = fakeFloor();
        const encounter = new FloorEncounter(host);
        await encounter.arm(CORSOLA);
        expect(calls.spawned).toEqual([floorEncounterEnemyId(CORSOLA)]);
        expect(floorEncounterEnemyId(CORSOLA)).toBe('boss-story-corsola-bound');

        // Out of reach, then in its room.
        encounter.poll();
        await settle();
        expect(calls.said).toEqual([]);
        state.leader = { x: 20, y: 3 };
        encounter.poll();
        await settle();
        expect(calls.said).toEqual(['story.act3.mochi.corsola.bound.0', 'story.act3.mochi.corsola.bound.1']);
        encounter.poll();
        await settle();
        expect(calls.said).toHaveLength(2);
        expect(calls.played).toEqual([]);

        // It falls: the beat plays, once.
        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([CORSOLA]);
        expect(calls.settled).toEqual([CORSOLA]);
        expect(calls.said.slice(2)).toEqual([
            'story.act3.mochi.corsola.freed.0',
            'story.act3.mochi.corsola.freed.1',
            'story.act3.mochi.corsola.freed.2',
        ]);
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([CORSOLA]);
    });

    it('does nothing when the beat is not due, on a run that cannot hold one, or with no tile', async () => {
        const none = fakeFloor();
        await new FloorEncounter(none.host).arm(null);
        const pit = fakeFloor({ dungeonId: null });
        await new FloorEncounter(pit.host).arm(CORSOLA);
        const wrongFloor = fakeFloor({ floor: 11 });
        await new FloorEncounter(wrongFloor.host).arm(CORSOLA);
        for (const { calls } of [none, pit, wrongFloor]) expect(calls.spawned).toEqual([]);
    });

    it('survives a rebuild and a resume: staged again until freed, never after', async () => {
        const { host, calls, state } = fakeFloor();
        const encounter = new FloorEncounter(host);
        await encounter.arm(CORSOLA);
        // A same-floor rebuild mid-fight (or a resumed run, the beat still due): staged again.
        await encounter.arm(CORSOLA);
        expect(calls.spawned).toHaveLength(2);
        expect(encounter.current()).toEqual({ beat: CORSOLA, phase: 'waiting' });
        // Mid-rebuild the old board is gone and the body with it: not a win.
        const board = state.board;
        state.board = null;
        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([]);
        state.board = board;

        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([CORSOLA]);
        // Rebuilt after the fall in the same run (a party's word still lists it): not again.
        await encounter.arm(CORSOLA);
        expect(calls.spawned).toHaveLength(2);
        // A new run starts the ledger over (the director decides whether it is still due).
        state.runId = 'run-2';
        await encounter.arm(CORSOLA);
        expect(calls.spawned).toHaveLength(3);
    });

    it("a party guest stages the starter's encounter, and is credited only by the guest rules", async () => {
        const guestWord: PartyStoryWord = { beat: null, starter: false, floors: [CORSOLA] };
        const behind = fakeFloor({ word: guestWord, party: true, dueOnOwn: false });
        const encounter = new FloorEncounter(behind.host);
        await encounter.arm(null);
        expect(behind.calls.spawned).toEqual([floorEncounterEnemyId(CORSOLA)]);
        behind.state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(behind.calls.played).toEqual([]);
        expect(behind.calls.said).toContain('story.act3.mochi.corsola.freed.1');

        const due = fakeFloor({ word: guestWord, party: true, dueOnOwn: true });
        const shared = new FloorEncounter(due.host);
        await shared.arm(null);
        due.state.enemyAt = null;
        shared.poll();
        await settle();
        expect(due.calls.played).toEqual([CORSOLA]);

        const late = fakeFloor({ word: guestWord, party: true, dueOnOwn: true, share: 1 });
        const lateEncounter = new FloorEncounter(late.host);
        await lateEncounter.arm(null);
        late.state.enemyAt = null;
        lateEncounter.poll();
        await settle();
        expect(late.calls.played).toEqual([]);

        // The starter plays it on its own save.
        const starter = fakeFloor({ word: { ...guestWord, starter: true }, party: true });
        const starterEncounter = new FloorEncounter(starter.host);
        await starterEncounter.arm(CORSOLA);
        starter.state.enemyAt = null;
        starterEncounter.poll();
        await settle();
        expect(starter.calls.played).toEqual([CORSOLA]);
    });

    it('the dreaming star: the music holds, a wave (or the Partner) settles it, and the music comes back', async () => {
        const waved = fakeFloor({ dungeonId: 'the-nightmare', floor: 6 });
        const star = new FloorEncounter(waved.host);
        await star.arm(STAR);
        expect(waved.calls.sleepers).toBe(1);
        waved.state.leader = { x: 9, y: 9 };
        star.poll();
        await settle();
        expect(waved.calls.music).toEqual([true]);
        star.noteLocalEmote();
        await settle();
        expect(waved.calls.waves).toBe(0);
        expect(waved.calls.played).toEqual([STAR]);
        expect(waved.calls.said.at(-1)).toBe('story.act3.star-dreaming.smile.1');
        expect(waved.calls.music).toEqual([true, false]);

        const quiet = fakeFloor({ dungeonId: 'the-nightmare', floor: 6 });
        const asleep = new FloorEncounter(quiet.host);
        await asleep.arm(STAR);
        quiet.state.leader = { x: 9, y: 9 };
        asleep.poll();
        await settle();
        quiet.state.waitResolvers.forEach(resolve => resolve());
        await settle();
        expect(quiet.calls.waves).toBe(1);
        expect(quiet.calls.said).toContain(JIRACHI_PARTNER_WAVE_KEY);
        expect(quiet.calls.played).toEqual([STAR]);

        // Leaving the floor takes the sleeper down.
        asleep.clear();
        expect(quiet.calls.sleepers).toBe(0);
    });
});
