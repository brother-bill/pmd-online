import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../public/i18n/en.json';
import { BALANCE } from '../../../shared/config/balance.config';
import type { CutsceneBody } from './floor-staging';
import { playStoryGuestBeats, storyGuestStagingHost, type StoryGuestStage } from './story-guest-staging';
import {
    CHIME_GUEST,
    CHIME_SKY_TOWER_GUEST,
    isStoryGuestLine,
    JIRACHI_GUEST,
    STORY_GUESTS,
    storyGuestAnimations,
    storyGuestBeats,
    storyGuestLoadAnimations,
    storyGuestOnFloor,
    TYRANITAR_CHASM_GUEST,
    TYRANITAR_FOREST_PATH_GUEST,
    TYRANITAR_ROCK_PATH_GUEST,
    TYRANITAR_SIDE_PATH_GUEST,
    type StoryGuestBeat,
    type StoryGuestDef,
    type StoryGuestLine,
} from './story-guests';

/**
 * The story guests' scenes, staged (`story-guests.ts`, played by
 * `story-guest-staging.ts`): every direction names a body a guest floor has,
 * every animation is declared in the guest's load set, the lines and
 * directions come in the order the scene is written, and the runner batches
 * lines between directions, never walks, and cuts instead of panning under
 * Reduce motion. `storyGuestFor`'s cases are `keeper-scenes.act2.spec.ts`.
 */

const lookup = (key: string): unknown =>
    key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], en);

const DIRECTIONS = new Set(['up', 'down', 'left', 'right', 'up-left', 'up-right', 'down-left', 'down-right']);
/** The bodies a guest floor puts on stage. */
const BODIES = new Set(['guest', 'hero', 'partner']);

/** A scene as one string a step: `guest:<key tail>` for a line, the direction's own words otherwise. */
function shape(beats: readonly StoryGuestBeat[]): string[] {
    return beats.map(entry => {
        if (isStoryGuestLine(entry)) return `${entry.who}:${entry.key.split('.').slice(-2).join('.')}`;
        if ('sparkle' in entry) return `sparkle ${entry.sparkle}`;
        if ('pan' in entry) return `pan ${entry.pan}`;
        if ('emote' in entry) return `emote ${entry.emote} ${entry.glyph}`;
        if ('face' in entry) return `face ${entry.face} to ${entry.to}`;
        if ('anim' in entry) return `anim ${entry.anim} ${entry.name}/${entry.fallback ?? '-'}`;
        return JSON.stringify(entry);
    });
}

/** Every body a direction names: the one it moves, and the one a face turns to. */
function namedBodies(entry: StoryGuestBeat): string[] {
    if (isStoryGuestLine(entry)) return [];
    if ('sparkle' in entry) return [entry.sparkle];
    if ('pan' in entry) return [entry.pan];
    if ('emote' in entry) return [entry.emote];
    if ('anim' in entry) return [entry.anim];
    if ('face' in entry) return DIRECTIONS.has(entry.to) ? [entry.face] : [entry.face, entry.to];
    return [];
}

describe('story guests: the scenes as written', () => {
    it('names only bodies a guest floor has, and walks none of them', () => {
        for (const guest of STORY_GUESTS) {
            for (const entry of storyGuestBeats(guest)) {
                expect('walk' in entry, `${guest.dungeonId}: ${JSON.stringify(entry)}`).toBe(false);
                for (const body of namedBodies(entry)) expect(BODIES.has(body), `${guest.dungeonId}: ${body}`).toBe(true);
            }
        }
    });

    it('declares every animation it plays in the set the guest loads with, on the guest', () => {
        for (const guest of STORY_GUESTS) {
            const loads = storyGuestLoadAnimations(guest, ['Tackle']);
            for (const entry of storyGuestBeats(guest)) {
                if (isStoryGuestLine(entry) || !('anim' in entry)) continue;
                expect(entry.anim, `${guest.dungeonId}: ${entry.name}`).toBe('guest');
                for (const name of [entry.name, entry.fallback].filter((n): n is string => !!n)) {
                    expect(storyGuestAnimations(guest)).toContain(name);
                    expect(loads, `${guest.dungeonId}: ${name}`).toContain(name);
                }
            }
            // A combatant's set still: the move's own and the floor's.
            expect(loads).toContain('Tackle');
            expect(loads).toContain('Walk');
            expect([...loads]).toEqual([...loads].sort());
        }
        expect(storyGuestAnimations(JIRACHI_GUEST)).toEqual(['Idle', 'Sleep', 'Wake']);
        expect(storyGuestAnimations(CHIME_GUEST)).toEqual([]);
    });

    it('says every line it had, in the same order, each one in en.json', () => {
        const keys = (guest: StoryGuestDef) => guest.joinLines.filter(isStoryGuestLine).map(line => line.key);
        expect(keys(CHIME_GUEST)).toEqual([1, 2, 3, 4, 5].map(n => `story.act2.chime.northern.join.${n}`));
        expect(keys(CHIME_SKY_TOWER_GUEST)).toEqual([1, 2, 3, 4].map(n => `story.act2.chime.sky.join.${n}`));
        expect(keys(JIRACHI_GUEST)).toEqual([1, 2, 3, 4].map(n => `story.act2.jirachi.day7.join.${n}`));
        for (const guest of [TYRANITAR_ROCK_PATH_GUEST, TYRANITAR_SIDE_PATH_GUEST, TYRANITAR_FOREST_PATH_GUEST]) {
            expect(keys(guest), guest.dungeonId).toEqual([1, 2, 3, 4, 5].map(n => `story.act4.tyranitar.paths.join.${n}`));
        }
        expect(keys(TYRANITAR_CHASM_GUEST)).toEqual([1, 2, 3, 4, 5].map(n => `story.act4.tyranitar.chasm.join.${n}`));
        for (const guest of STORY_GUESTS) {
            for (const entry of storyGuestBeats(guest)) {
                if (isStoryGuestLine(entry)) expect(typeof lookup(entry.key), entry.key).toBe('string');
            }
        }
    });

    it('Northern Range: the camera finds Chime, it chimes, the Partner turns to it, and Chime turns to the hero on its last line', () => {
        expect(shape(CHIME_GUEST.joinLines)).toEqual([
            'pan guest',
            'emote guest ♪',
            'guest:join.1',
            'face partner to guest',
            'emote partner !',
            'partner:join.2',
            'guest:join.3',
            'face guest to hero',
            'guest:join.4',
            'partner:join.5',
        ]);
    });

    it('Sky Tower: the same, and the hero turns to answer', () => {
        expect(shape(CHIME_SKY_TOWER_GUEST.joinLines)).toEqual([
            'pan guest',
            'emote guest ♪',
            'guest:join.1',
            'face partner to guest',
            'emote partner !',
            'partner:join.2',
            'face guest to hero',
            'guest:join.3',
            'face hero to guest',
            'hero:join.4',
        ]);
    });

    it('Wish Cave: Jirachi sleeps through its joining, and wakes with a sparkle before its first heal line', () => {
        expect(shape(JIRACHI_GUEST.joinLines)).toEqual([
            'pan guest',
            'anim guest Sleep/Idle',
            'guest:join.1',
            'face partner to guest',
            'partner:join.2',
            'guest:join.3',
            'guest:join.4',
            'anim guest Sleep/Idle',
        ]);
        expect(shape(JIRACHI_GUEST.support?.firstHeal ?? [])).toEqual(['anim guest Wake/-', 'sparkle guest', 'guest:day7.heal']);
    });

    it('the Paths: the camera finds Tyranitar, a "…", the Partner turns to him with a "♪", and he turns to the hero for what they came for', () => {
        for (const guest of [TYRANITAR_ROCK_PATH_GUEST, TYRANITAR_SIDE_PATH_GUEST, TYRANITAR_FOREST_PATH_GUEST]) {
            expect(shape(guest.joinLines), guest.dungeonId).toEqual([
                'pan guest',
                'emote guest …',
                'guest:join.1',
                'face partner to guest',
                'emote partner ♪',
                'partner:join.2',
                'guest:join.3',
                'face guest to hero',
                'guest:join.4',
                'partner:join.5',
            ]);
        }
    });

    it('the Chasm: the Partner turns to Tyranitar to ask, a "…" over the spoon, and the hero turns to answer him', () => {
        expect(shape(TYRANITAR_CHASM_GUEST.joinLines)).toEqual([
            'pan guest',
            'guest:join.1',
            'face partner to guest',
            'partner:join.2',
            'emote guest …',
            'guest:join.3',
            'face guest to hero',
            'guest:join.4',
            'face hero to guest',
            'hero:join.5',
        ]);
    });

    it('Tyranitar (doc 71 §3, §15 item 5): one id and one body on all four runs, each while its own beat is due', () => {
        const runs = {
            'rock-path': [TYRANITAR_ROCK_PATH_GUEST, 'act4.okidogi', 'walks-in'],
            'side-path': [TYRANITAR_SIDE_PATH_GUEST, 'act4.munkidori', 'walks-in'],
            'forest-path': [TYRANITAR_FOREST_PATH_GUEST, 'act4.fezandipiti', 'walks-in'],
            'silent-chasm': [TYRANITAR_CHASM_GUEST, 'act4.pecharunt', 'stays-above'],
        } as const;
        for (const [dungeonId, [guest, beat, keeperRoom]] of Object.entries(runs)) {
            expect(guest).toMatchObject({ id: 'story-guest-tyranitar', species: 'Tyranitar', dexNo: 248, name: 'Tyranitar', dungeonId, beat, keeperRoom });
            expect(STORY_GUESTS).toContain(guest);
        }
        expect(new Set(Object.values(runs).map(([guest]) => guest.flag)).size).toBe(4);
        // One guest per dungeon: `storyGuestFor` takes the first it finds there.
        const dungeons = STORY_GUESTS.map(guest => guest.dungeonId);
        expect(new Set(dungeons).size).toBe(dungeons.length);
    });
});

describe('storyGuestOnFloor (what `{ guest }` reads)', () => {
    const tyranitar = (hp: number) => ({ id: TYRANITAR_CHASM_GUEST.id, stats: { hp } });
    const partner = { id: 'ally-1', stats: { hp: 30 } };

    it("finds the guest that set the flag among the team, on its feet, in its own dungeon only", () => {
        const standing = tyranitar(40);
        expect(storyGuestOnFloor(TYRANITAR_CHASM_GUEST.flag, 'silent-chasm', [partner, standing])).toBe(standing);
        expect(storyGuestOnFloor(TYRANITAR_CHASM_GUEST.flag, 'silent-chasm', [partner, tyranitar(0)])).toBeNull();
        expect(storyGuestOnFloor(TYRANITAR_CHASM_GUEST.flag, 'silent-chasm', [partner])).toBeNull();
        // The same body on a Path answers that Path's flag, not the Chasm's.
        expect(storyGuestOnFloor(TYRANITAR_CHASM_GUEST.flag, 'rock-path', [standing])).toBeNull();
        expect(storyGuestOnFloor(TYRANITAR_ROCK_PATH_GUEST.flag, 'rock-path', [standing])).toBe(standing);
        expect(storyGuestOnFloor('no-such-flag', 'silent-chasm', [standing])).toBeNull();
    });
});

// ─── The runner (`story-guest-staging.ts`) ───

type FakeBody = CutsceneBody & { calls: string[] };

function fakeBody(at: { x: number; y: number }, name: string, log: string[]): FakeBody {
    const calls: string[] = [];
    const note = (call: string) => {
        calls.push(call);
        log.push(`${name}:${call}`);
    };
    return {
        calls,
        target: () => ({ x: at.x, y: at.y, displayHeight: 24 }),
        facing: () => 'down',
        face: direction => note(`face:${direction}`),
        walkTo: async tile => note(`walk:${tile.x},${tile.y}`),
        playOnce: async (anim, fallback) => note(`anim:${anim}/${fallback ?? '-'}`),
        preloadAnimations: async () => undefined,
    };
}

function fakeStage(opts: { reduced?: boolean; partner?: boolean; guest?: boolean } = {}) {
    const log: string[] = [];
    const hero = fakeBody({ x: 100, y: 200 }, 'hero', log);
    const partner = fakeBody({ x: 80, y: 200 }, 'partner', log);
    const guest = fakeBody({ x: 120, y: 180 }, 'guest', log);
    const camera = { shake: vi.fn(), stopFollow: vi.fn(), centerOn: vi.fn() };
    const director = {
        wait: vi.fn(async () => undefined),
        flashWhite: vi.fn(async () => undefined),
        emote: vi.fn(async (_at: unknown, glyph: string) => void log.push(`emote:${glyph}`)),
        panTo: vi.fn(async () => void log.push('pan')),
    };
    const reframe = vi.fn(() => void log.push('reframe'));
    const sparkle = vi.fn(async () => void log.push('sparkle'));
    const stage: StoryGuestStage = {
        hero: () => hero,
        partner: () => (opts.partner === false ? null : partner),
        guest: () => (opts.guest === false ? null : guest),
        director: director as unknown as StoryGuestStage['director'],
        camera: () => camera as unknown as ReturnType<StoryGuestStage['camera']>,
        reducedMotion: () => opts.reduced ?? false,
        reframe,
        sparkle,
    };
    return { stage, log, hero, partner, guest, camera, director, reframe, sparkle };
}

function player(stage: StoryGuestStage | null, log: string[], live: () => boolean = () => true) {
    const said: string[][] = [];
    const held: boolean[] = [];
    return {
        said,
        held,
        player: {
            stage,
            live,
            holdInput: (on: boolean) => held.push(on),
            say: async (lines: readonly StoryGuestLine[]) => {
                const keys = lines.map(line => line.key.split('.').pop() ?? '');
                said.push(keys);
                log.push(`say:${keys.join(',')}`);
            },
        },
    };
}

describe('playStoryGuestBeats', () => {
    it("plays Chime's join in order, lines batched between directions, and gives the camera back once", async () => {
        const parts = fakeStage();
        const run = player(parts.stage, parts.log);
        await playStoryGuestBeats(CHIME_GUEST.joinLines, run.player);
        expect(run.said).toEqual([['1'], ['2', '3'], ['4', '5']]);
        expect(parts.log).toEqual([
            'pan',
            'emote:♪',
            'say:1',
            'partner:face:up-right',
            'emote:!',
            'say:2,3',
            'guest:face:down-left',
            'say:4,5',
            'reframe',
        ]);
        expect(parts.director.panTo).toHaveBeenCalledWith({ x: 120, y: 180 }, BALANCE.keeperDirections.panMs);
        expect(run.held).toEqual([true, false]);
    });

    it('turns the hero to answer at Sky Tower', async () => {
        const parts = fakeStage();
        await playStoryGuestBeats(CHIME_SKY_TOWER_GUEST.joinLines, player(parts.stage, parts.log).player);
        expect(parts.hero.calls).toEqual(['face:up-right']);
    });

    it("plays Jirachi's sleep through its joining, and its wake and sparkle before the heal line", async () => {
        const parts = fakeStage();
        await playStoryGuestBeats(JIRACHI_GUEST.joinLines, player(parts.stage, parts.log).player);
        expect(parts.guest.calls).toEqual(['anim:Sleep/Idle', 'anim:Sleep/Idle']);
        expect(parts.log.at(-2)).toBe('guest:anim:Sleep/Idle');
        const heal = fakeStage();
        await playStoryGuestBeats(JIRACHI_GUEST.support?.firstHeal ?? [], player(heal.stage, heal.log).player);
        expect(heal.log).toEqual(['guest:anim:Wake/-', 'sparkle', 'say:heal']);
        expect(heal.sparkle).toHaveBeenCalledWith(heal.guest.target());
    });

    it('cuts to the guest instead of panning under Reduce motion', async () => {
        const parts = fakeStage({ reduced: true });
        await playStoryGuestBeats(CHIME_GUEST.joinLines, player(parts.stage, parts.log).player);
        expect(parts.director.panTo).not.toHaveBeenCalled();
        expect(parts.camera.stopFollow).toHaveBeenCalled();
        expect(parts.camera.centerOn).toHaveBeenCalledWith(120, 180);
        expect(parts.reframe).toHaveBeenCalledTimes(1);
    });

    it('never walks a body, even when a direction asks', async () => {
        const parts = fakeStage();
        const host = storyGuestStagingHost(parts.stage);
        expect(host.mayWalk?.('guest')).toBe(false);
        expect(host.mayWalk?.('hero')).toBe(false);
        expect(host.mayWalk?.('partner')).toBe(false);
        expect(host.bodies.actor('keeper')).toBeNull();
    });

    it('says every line when a body is off stage, or when there is no stage at all', async () => {
        const parts = fakeStage({ partner: false });
        const run = player(parts.stage, parts.log);
        await playStoryGuestBeats(CHIME_GUEST.joinLines, run.player);
        expect(run.said).toEqual([['1'], ['2', '3'], ['4', '5']]);
        expect(parts.partner.calls).toEqual([]);
        const bare = player(null, []);
        await playStoryGuestBeats(JIRACHI_GUEST.joinLines, bare.player);
        expect(bare.said).toEqual([['1'], ['2', '3', '4']]);
    });

    it('stops once the floor it began on is gone, and leaves the camera to the next', async () => {
        const parts = fakeStage();
        let live = true;
        const run = player(parts.stage, parts.log, () => live);
        run.player.say = async lines => {
            run.said.push(lines.map(line => line.key));
            live = false;
        };
        await playStoryGuestBeats(CHIME_GUEST.joinLines, run.player);
        expect(run.said).toHaveLength(1);
        expect(parts.reframe).not.toHaveBeenCalled();
        expect(run.held).toEqual([true, false]);
    });

    it('says a scene with no direction as one box, holding nothing', async () => {
        const run = player(null, []);
        const lines: StoryGuestLine[] = [
            { who: 'guest', key: 'a' },
            { who: 'partner', key: 'b' },
        ];
        await playStoryGuestBeats(lines, run.player);
        expect(run.said).toEqual([['a', 'b']]);
        expect(run.held).toEqual([]);
    });
});
