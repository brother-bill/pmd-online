import { describe, expect, it, vi } from 'vitest';
import '../../story/lib/campaigns';
import { floorEncounterDef, floorEncounterEnemyId } from '../../story/config/story-floor-encounters.config';
import type { FloorEncounterDef } from '../../story/config/story-floor-encounters.config';
import { parseRunStart } from '../../multiplayer/lib/parse';
import type { GridPosition } from '../lib/turn-system';
import { floorEncounterBeat } from '../../story/lib/party-story';
import type { PartyStoryWord } from '../../story/lib/party-story';
import { FloorEncounter, floorEncounterBeats } from './floor-encounter';
import { storyFloorTrack } from '../../../shared/config/music-registry';
import type { FloorActor, FloorEncounterHost } from './floor-encounter';
import { isKeeperDirection } from './keeper-scene';
import type { KeeperBlock, KeeperLine, KeeperSceneSpec } from './keeper-scene';
import type { CutsceneBody } from './boss-cutscene';
import type { FloorStage } from './floor-staging';
import { JIRACHI_PARTNER_WAVE_KEY } from './keeper-scenes.act3';

const CORSOLA = 'act3.corsola-bound';
const STAR = 'act3.star-dreaming';
const RIFT = { dungeonId: 'spacial-rift', floor: 12 };

/**
 * The mid-run story encounter mechanism (doc 70 §8.1, A3-5c): which floor
 * stages what, solo and in a party, and the controller's life on a floor.
 * The lines themselves are checked with every Keeper spec's keys.
 */

/** Corsola's lines in the order a save hears them (`CORSOLA_BOUND`, `keeper-scenes.act3.ts`). */
const CORSOLA_INTRO_KEYS = ['story.act3.mochi.corsola.bound.0', 'story.act3.mochi.corsola.bound.1', 'story.act3.mochi.corsola.bound.2', 'story.act3.mochi.corsola.bound.3', 'story.act3.mochi.corsola.bound.4', 'story.act3.mochi.corsola.bound.5', 'story.act3.mochi.corsola.bound.6'];
const CORSOLA_OUTRO_KEYS = ['story.act3.mochi.corsola.freed.0', 'story.act3.mochi.corsola.freed.giggle', 'story.act3.mochi.corsola.freed.shiver', 'story.act3.mochi.corsola.freed.3', 'story.act3.mochi.corsola.freed.4', 'story.act3.mochi.corsola.freed.5', 'story.act3.mochi.corsola.freed.6', 'story.act3.mochi.corsola.freed.1', 'story.act3.mochi.corsola.freed.7', 'story.act3.mochi.corsola.freed.2'];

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

describe('floorEncounterBeats', () => {
    it("keeps every word and the runner's staging directions and sfx, in order, and drops what a floor cannot stage", () => {
        const beats = floorEncounterBeats(
            [
                { who: 'keeper', key: 'a' },
                { walk: 'keeper', to: { x: 0, y: 1 } },
                { face: 'hero', to: 'keeper' },
                { emote: 'partner', glyph: '!' },
                { pan: 'keeper' },
                { shake: 'light' },
                { flash: 1 },
                { anim: 'keeper', name: 'Nod' },
                { sfx: 'EVT_Bell' },
                { enter: 'cub' },
                { leave: 'keeper' },
                { black: true, backdrop: 'giratina-inverted' as never },
                { prop: 'table' as never },
                { cameo: { species: 'Lugia', at: { x: 0, y: 0 } } },
                { music: null },
                { white: true },
                { prompt: 'p' },
                { pause: 400 },
                { when: { flag: 'f' }, lines: [{ anim: 'hero', name: 'Pose' }, { who: 'hero', key: 'b' }], otherwise: [{ who: 'hero', key: 'x' }] },
            ],
            () => true,
        );
        expect(beats.map(beat => ('key' in beat ? beat.key : Object.keys(beat)[0]))).toEqual([
            'a', 'walk', 'face', 'emote', 'pan', 'shake', 'flash', 'anim', 'sfx', 'anim', 'b',
        ]);
    });

    it('is only the words for the floor scene not staged yet (the mochi-bound, the mouth and the Lost and Found are)', () => {
        for (const beat of ['act3.star-dreaming']) {
            const def = floorEncounterDef(beat);
            expect(def, beat).toBeDefined();
            for (const block of [def?.scene.intro ?? [], def?.scene.outro ?? []]) {
                expect(floorEncounterBeats(block).every(entry => 'key' in entry), beat).toBe(true);
            }
        }
    });

    it('keeps every direction the mochi-bound stage: a floor drops none of them', () => {
        for (const beat of ['act3.corsola-bound', 'act3.wingull-bound', 'act3.pachirisu-bound']) {
            const def = floorEncounterDef(beat);
            expect(def, beat).toBeDefined();
            for (const block of [def?.scene.intro ?? [], def?.scene.outro ?? []]) {
                expect(floorEncounterBeats(block), beat).toEqual(block);
            }
        }
    });
});

/** A floor as the controller sees it, with every call it makes recorded. */
function fakeFloor(
    opts: {
        floor?: number;
        dungeonId?: string | null;
        word?: PartyStoryWord | null;
        party?: boolean;
        dueOnOwn?: boolean;
        share?: number;
        stage?: FloorStage;
        sleeper?: (tile: GridPosition) => Promise<FloorActor | null>;
        timeline?: string[];
    } = {},
) {
    const calls = { spawned: [] as string[], said: [] as string[], played: [] as string[], settled: [] as string[], waves: 0, music: [] as boolean[], tracks: [] as (string | null)[], sleepers: 0, held: [] as boolean[] };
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
        spawnSleeper: async (_def: FloorEncounterDef, tile: GridPosition) => {
            if (opts.sleeper) return opts.sleeper(tile);
            calls.sleepers++;
            return { destroy: () => void calls.sleepers-- };
        },
        say: async (_def: FloorEncounterDef, lines: readonly KeeperLine[]) => {
            calls.said.push(...lines.map(line => line.key));
            opts.timeline?.push(`say:${lines.map(line => line.key).join(',')}`);
        },
        ...(opts.stage ? { floorStage: () => opts.stage ?? null } : {}),
        holdInput: held => {
            calls.held.push(held);
            opts.timeline?.push(`hold:${held}`);
        },
        partnerWave: async () => void calls.waves++,
        holdMusic: (held, track) => {
            calls.music.push(held);
            if (held) calls.tracks.push(track ?? null);
        },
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
        // Corsola's intro (owner 2026-11-29: the Partner knows it, the hero asks, the hero thinks).
        expect(calls.said).toEqual(CORSOLA_INTRO_KEYS);
        encounter.poll();
        await settle();
        expect(calls.said).toHaveLength(CORSOLA_INTRO_KEYS.length);
        expect(calls.played).toEqual([]);

        // It falls: the beat plays, once.
        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([CORSOLA]);
        expect(calls.settled).toEqual([CORSOLA]);
        expect(calls.said.slice(CORSOLA_INTRO_KEYS.length)).toEqual(CORSOLA_OUTRO_KEYS);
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

    it('a floor scene with a track of its own plays it from the first line and gives the floor back after (ticket #5223)', async () => {
        for (const [beat, floor] of [['act4.mouth', 1], ['act4.lost-and-found', 20]] as const) {
            const timeline: string[] = [];
            const chasm = fakeFloor({ dungeonId: 'silent-chasm', floor, timeline });
            const host = { ...chasm.host, holdMusic: (held: boolean, track?: string) => {
                chasm.host.holdMusic(held, track);
                timeline.push(`music:${held}`);
            } };
            const scene = new FloorEncounter(host);
            await scene.arm(beat);
            chasm.state.leader = { x: 9, y: 9 };
            scene.poll();
            await settle();
            expect(chasm.calls.played, beat).toEqual([beat]);
            expect(chasm.calls.tracks, beat).toEqual([storyFloorTrack(beat)]);
            expect(chasm.calls.music, beat).toEqual([true, false]);
            // Held before the first box, given back after the last.
            expect(timeline[0], beat).toBe('music:true');
            expect(timeline.at(-1), beat).toBe('music:false');
        }
    });

    it('a mochi-bound rescue keeps the floor\'s own track: nothing is held', async () => {
        const { host, calls, state } = fakeFloor();
        const encounter = new FloorEncounter(host);
        await encounter.arm(CORSOLA);
        state.leader = { x: 20, y: 3 };
        encounter.poll();
        await settle();
        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(calls.played).toEqual([CORSOLA]);
        expect(calls.music).toEqual([]);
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

/** A body that writes what is done to it into the shared timeline. */
function timelineBody(name: string, timeline: string[], at = { x: 0, y: 0 }): CutsceneBody {
    return {
        target: () => ({ x: at.x, y: at.y, displayHeight: 24 }),
        facing: () => 'down',
        face: direction => void timeline.push(`${name}:face:${direction}`),
        walkTo: async tile => void timeline.push(`${name}:walk:${tile.x},${tile.y}`),
        playOnce: async anim => void timeline.push(`${name}:anim:${anim}`),
        preloadAnimations: async () => undefined,
    };
}

/** A floor's stage on fakes: the leader, the Partner, the live mini-boss, and a director that logs. */
function timelineStage(timeline: string[]): FloorStage {
    return {
        hero: () => timelineBody('hero', timeline),
        partner: () => timelineBody('partner', timeline),
        enemy: () => timelineBody('enemy', timeline),
        director: {
            wait: async () => undefined,
            flashWhite: async (times: number) => void timeline.push(`flash:${times}`),
            emote: async (_at: unknown, glyph: string) => void timeline.push(`emote:${glyph}`),
            panTo: async () => void timeline.push('pan'),
            rumble: () => (timeline.push('shake'), 0),
        } as unknown as FloorStage['director'],
        camera: () => ({ stopFollow: () => undefined, centerOn: () => undefined }) as unknown as ReturnType<FloorStage['camera']>,
        reducedMotion: () => false,
        reframe: () => void timeline.push('reframe'),
        sfx: key => void timeline.push(`sfx:${key}`),
    };
}

/** Run `body` with an encounter's scene swapped for `scene`, and put the shipped one back. */
async function withScene(beat: string, scene: Partial<KeeperSceneSpec>, body: () => Promise<void>): Promise<void> {
    const def = floorEncounterDef(beat);
    if (!def) throw new Error(`no encounter ${beat}`);
    const shipped = def.scene;
    def.scene = { ...shipped, ...scene };
    try {
        await body();
    } finally {
        def.scene = shipped;
    }
}

const say = (key: string): KeeperLine => ({ who: 'keeper', key });

describe('FloorEncounter staging (the runner\'s directions on a floor)', () => {
    it('plays lines and directions in order: consecutive lines in one box, a direction between, input held throughout', async () => {
        const intro: KeeperBlock = [
            say('a'),
            say('b'),
            { emote: 'keeper', glyph: '!' },
            { walk: 'keeper', to: { x: 0, y: 1 } },
            { sfx: 'EVT_Bell' },
            { black: true },
            say('c'),
            { pause: 300 },
            say('d'),
            { anim: 'hero', name: 'Nod' },
            { face: 'partner', to: 'left' },
            say('e'),
            { pan: 'keeper' },
        ];
        await withScene(CORSOLA, { intro }, async () => {
            const timeline: string[] = [];
            const { host, state } = fakeFloor({ stage: timelineStage(timeline), timeline });
            const encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            state.leader = { x: 20, y: 3 };
            encounter.poll();
            await settle();
            expect(timeline).toEqual([
                'hold:true',
                'say:a,b',
                'emote:!',
                // The bound mini-boss is live: its walk is skipped.
                'sfx:EVT_Bell',
                // `black` and `pause` are dropped on a floor, so c and d share a box.
                'say:c,d',
                'hero:anim:Nod',
                'partner:face:left',
                'say:e',
                'pan',
                'reframe',
                'hold:false',
            ]);
        });
    });

    it('a block with no directions is one box and holds nothing, as it always was', async () => {
        const words = (block: KeeperBlock) => block.filter(entry => !isKeeperDirection(entry));
        const shipped = floorEncounterDef(CORSOLA)!.scene;
        await withScene(CORSOLA, { intro: words(shipped.intro), outro: words(shipped.outro) }, async () => {
            const timeline: string[] = [];
            const { host, state, calls } = fakeFloor({ stage: timelineStage(timeline), timeline });
            const encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            state.leader = { x: 20, y: 3 };
            encounter.poll();
            await settle();
            expect(timeline).toEqual([`say:${CORSOLA_INTRO_KEYS.join(',')}`]);
            expect(calls.held).toEqual([]);
            // Freed with no direction on the Keeper: no stand-in.
            state.enemyAt = null;
            encounter.poll();
            await settle();
            expect(calls.sleepers).toBe(0);
            expect(timeline.at(-1)).toBe(`say:${CORSOLA_OUTRO_KEYS.join(',')}`);
        });
    });

    it("plays Corsola's shipped scene: the intro moves nobody, the freed stand-in wakes, turns to the hero and walks home", async () => {
        const timeline: string[] = [];
        const { host, state } = fakeFloor({
            stage: timelineStage(timeline),
            timeline,
            sleeper: async () => {
                timeline.push('stand-in up');
                // Two tiles east of the hero, so a turn toward the hero has a way to face.
                return { destroy: () => void timeline.push('stand-in down'), body: () => timelineBody('stand-in', timeline, { x: 48, y: 0 }) };
            },
        });
        const encounter = new FloorEncounter(host);
        await encounter.arm(CORSOLA);
        state.leader = { x: 20, y: 3 };
        encounter.poll();
        await settle();
        expect(timeline.filter(entry => entry.includes('walk'))).toEqual([]);
        expect(timeline).toContain('shake');
        timeline.length = 0;
        state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(timeline[0]).toBe('stand-in up');
        const at = (match: (entry: string) => boolean) => timeline.findIndex(match);
        const anim = at(entry => entry.startsWith('stand-in:anim:'));
        const turn = at(entry => entry === 'stand-in:face:left');
        const walk = at(entry => entry.startsWith('stand-in:walk:'));
        const home = at(entry => entry.includes('story.act3.mochi.corsola.freed.2'));
        expect(anim).toBeGreaterThan(0);
        expect(anim).toBeLessThan(turn);
        expect(home).toBeLessThan(walk);
        expect(timeline.at(-1)).not.toBe('stand-in up');
        expect(timeline).toContain('stand-in down');
        expect(walk).toBeLessThan(at(entry => entry === 'stand-in down'));
    });

    it('stands a display stand-in at the fallen mini-boss\'s last tile for an outro that stages it, walks it, and takes it down after', async () => {
        const outro: KeeperBlock = [say('free.0'), { walk: 'keeper', to: { x: 1, y: 0 } }, { emote: 'keeper', glyph: '♪' }, say('free.1')];
        await withScene(CORSOLA, { outro }, async () => {
            const timeline: string[] = [];
            const destroyed = vi.fn();
            const spawnedAt: GridPosition[] = [];
            const { host, state } = fakeFloor({
                stage: timelineStage(timeline),
                timeline,
                sleeper: async tile => {
                    spawnedAt.push(tile);
                    timeline.push('stand-in up');
                    return { destroy: () => { destroyed(); timeline.push('stand-in down'); }, body: () => timelineBody('stand-in', timeline) };
                },
            });
            const encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            // It wandered a tile before it fell: the stand-in goes where poll last saw it.
            state.enemyAt = { x: 11, y: 10 };
            encounter.poll();
            state.enemyAt = null;
            encounter.poll();
            await settle();
            expect(spawnedAt).toEqual([{ x: 11, y: 10 }]);
            expect(timeline).toEqual([
                'stand-in up',
                'hold:true',
                'say:free.0',
                'stand-in:walk:12,10',
                'emote:♪',
                'say:free.1',
                'hold:false',
                'stand-in down',
            ]);
            expect(destroyed).toHaveBeenCalledTimes(1);
            encounter.clear();
            expect(destroyed).toHaveBeenCalledTimes(1);
        });
    });

    it('the generation guard: a floor left while the stand-in loads takes it down and says nothing', async () => {
        const outro: KeeperBlock = [{ anim: 'keeper', name: 'Nod' }, say('free.0')];
        await withScene(CORSOLA, { outro }, async () => {
            const timeline: string[] = [];
            let deliver: (actor: FloorActor) => void = () => undefined;
            const destroyed = vi.fn();
            const { host, state, calls } = fakeFloor({
                stage: timelineStage(timeline),
                timeline,
                sleeper: () => new Promise(resolve => { deliver = resolve; }),
            });
            const encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            state.enemyAt = null;
            encounter.poll();
            await settle();
            expect(calls.played).toEqual([CORSOLA]);
            encounter.clear();
            deliver({ destroy: destroyed, body: () => timelineBody('stand-in', timeline) });
            await settle();
            expect(destroyed).toHaveBeenCalledTimes(1);
            expect(calls.said).toEqual([]);
            expect(timeline).toEqual([]);
        });
    });

    it('the generation guard: a floor left mid-block plays nothing more, hands the input back, and leaves the camera to the new floor', async () => {
        const intro: KeeperBlock = [say('a'), { pan: 'keeper' }, say('b'), { emote: 'keeper', glyph: '!' }, say('c')];
        await withScene(CORSOLA, { intro }, async () => {
            const timeline: string[] = [];
            const { host, state } = fakeFloor({ stage: timelineStage(timeline), timeline });
            let encounter: FloorEncounter | null = null;
            const realSay = host.say;
            host.say = async (def, lines) => {
                await realSay(def, lines);
                if (lines[0]?.key === 'b') encounter?.clear();
            };
            encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            state.leader = { x: 20, y: 3 };
            encounter.poll();
            await settle();
            expect(timeline).toEqual(['hold:true', 'say:a', 'pan', 'say:b', 'hold:false']);
        });
    });

    it('the sleeper is the dreaming star\'s Keeper, and a display actor walks', async () => {
        const intro: KeeperBlock = [say('asleep'), { walk: 'keeper', to: { x: -1, y: 0 } }, { anim: 'keeper', name: 'Sleep' }];
        await withScene(STAR, { intro }, async () => {
            const timeline: string[] = [];
            const { host, state, calls } = fakeFloor({
                dungeonId: 'the-nightmare',
                floor: 6,
                stage: timelineStage(timeline),
                timeline,
                sleeper: async () => ({ destroy: () => undefined, body: () => timelineBody('star', timeline) }),
            });
            const star = new FloorEncounter(host);
            await star.arm(STAR);
            state.leader = { x: 9, y: 9 };
            star.poll();
            await settle();
            expect(timeline).toEqual(['hold:true', 'say:asleep', 'star:walk:9,10', 'star:anim:Sleep', 'hold:false']);
            // The wave still settles it.
            star.noteLocalEmote();
            await settle();
            expect(calls.played).toEqual([STAR]);
        });
    });

    it('with no stage to play on, every direction is skipped and every line still said', async () => {
        const intro: KeeperBlock = [say('a'), { emote: 'keeper', glyph: '!' }, say('b')];
        await withScene(CORSOLA, { intro }, async () => {
            const { host, state, calls } = fakeFloor();
            const encounter = new FloorEncounter(host);
            await encounter.arm(CORSOLA);
            state.leader = { x: 20, y: 3 };
            encounter.poll();
            await settle();
            expect(calls.said).toEqual(['a', 'b']);
            expect(calls.held).toEqual([true, false]);
        });
    });
});

/**
 * The skip for a key scene this save witnessed early (doc 68 §3.8): asked
 * once, before the scene's first word, solo only. Skipping drops every block
 * the floor would say or stage; the fight and the beat still happen.
 */
describe('FloorEncounter: the skip for a witnessed scene (doc 68 §3.8)', () => {
    const MOUTH = 'act4.mouth';
    const CHASM = { dungeonId: 'silent-chasm', floor: 1 };

    function withSkip(
        floor: ReturnType<typeof fakeFloor>,
        opts: { witnessed: readonly string[]; answer?: boolean },
    ) {
        const asked: string[] = [];
        const host: FloorEncounterHost = {
            ...floor.host,
            hasWitnessed: async beat => opts.witnessed.includes(beat),
            askSkip: async def => {
                asked.push(def.beat);
                return opts.answer ?? false;
            },
        };
        return { host, asked };
    }

    async function reachMouth(host: FloorEncounterHost, state: ReturnType<typeof fakeFloor>['state']) {
        const scene = new FloorEncounter(host);
        await scene.arm(MOUTH);
        state.leader = { x: 9, y: 9 };
        scene.poll();
        await settle();
        return scene;
    }

    it('offers it only when the scene was witnessed, and watching plays it unchanged', async () => {
        const plain = fakeFloor(CHASM);
        await reachMouth(plain.host, plain.state);
        expect(plain.calls.said.length).toBeGreaterThan(0);

        const unseen = fakeFloor(CHASM);
        const notWitnessed = withSkip(unseen, { witnessed: [] });
        await reachMouth(notWitnessed.host, unseen.state);
        expect(notWitnessed.asked).toEqual([]);
        expect(unseen.calls.said).toEqual(plain.calls.said);

        const watched = fakeFloor(CHASM);
        const watch = withSkip(watched, { witnessed: [MOUTH], answer: false });
        await reachMouth(watch.host, watched.state);
        expect(watch.asked).toEqual([MOUTH]);
        expect(watched.calls.said).toEqual(plain.calls.said);
        expect(watched.calls.played).toEqual([MOUTH]);
    });

    it('skipping says nothing and still plays the beat', async () => {
        const floor = fakeFloor(CHASM);
        const skip = withSkip(floor, { witnessed: [MOUTH], answer: true });
        const scene = await reachMouth(skip.host, floor.state);
        expect(skip.asked).toEqual([MOUTH]);
        expect(floor.calls.said).toEqual([]);
        expect(floor.calls.played).toEqual([MOUTH]);
        expect(floor.calls.settled).toEqual([MOUTH]);
        // The floor's music is handed back as after a watched scene.
        expect(floor.calls.music).toEqual([true, false]);
        expect(scene.current()).toEqual({ beat: MOUTH, phase: 'done' });
    });

    it('is never offered in a party, so the party sees one scene', async () => {
        const word: PartyStoryWord = { beat: null, starter: true, floors: [MOUTH] };
        const floor = fakeFloor({ ...CHASM, word, party: true });
        const party = withSkip(floor, { witnessed: [MOUTH], answer: true });
        await reachMouth(party.host, floor.state);
        expect(party.asked).toEqual([]);
        expect(floor.calls.said.length).toBeGreaterThan(0);
        expect(floor.calls.played).toEqual([MOUTH]);
    });

    it('a mini-boss: asked once as the team reaches it, and the fight and the beat still happen', async () => {
        const floor = fakeFloor();
        const skip = withSkip(floor, { witnessed: [CORSOLA], answer: true });
        const encounter = new FloorEncounter(skip.host);
        await encounter.arm(CORSOLA);
        expect(floor.calls.spawned).toEqual([floorEncounterEnemyId(CORSOLA)]);
        floor.state.leader = { x: 20, y: 3 };
        encounter.poll();
        await settle();
        expect(skip.asked).toEqual([CORSOLA]);
        expect(floor.calls.said).toEqual([]);
        expect(floor.calls.played).toEqual([]);

        floor.state.enemyAt = null;
        encounter.poll();
        await settle();
        expect(skip.asked).toEqual([CORSOLA]);
        expect(floor.calls.said).toEqual([]);
        expect(floor.calls.played).toEqual([CORSOLA]);
    });

    it('a save that cannot be read offers nothing, and the scene plays in full', async () => {
        const errors: unknown[] = [];
        const floor = fakeFloor(CHASM);
        const host: FloorEncounterHost = {
            ...floor.host,
            hasWitnessed: async () => {
                throw new Error('closed');
            },
            askSkip: async () => true,
            reportError: error => void errors.push(error),
        };
        await reachMouth(host, floor.state);
        expect(errors).toHaveLength(1);
        expect(floor.calls.said.length).toBeGreaterThan(0);
        expect(floor.calls.played).toEqual([MOUTH]);
    });
});
