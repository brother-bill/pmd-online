import { describe, expect, it } from 'vitest';
import { getDungeonById } from '../../../shared/config/dungeon-registry';
import {
    BOSS_CUTSCENE_BGM,
    BOSS_INTRO_BGM,
    BOSS_OUTRO_BGM,
    KEEPER_CUE_BGM,
    STORY_FLOOR_BGM,
    bgmForDungeon,
    bossFightTrack,
    bossIntroRow,
    bossOutroTrack,
    storyFloorTrack,
} from '../../../shared/config/music-registry';
import { STORY_SCORE, storyScoreTracks } from '../../story/config/story-score.config';
import { FLOOR_ENCOUNTERS } from '../../story/config/story-floor-encounters.config';
import type { StoryBeatDef } from '../../story/lib/campaign';
import { BUILT_IN_STORY_CAMPAIGNS } from '../../story/lib/campaigns';
import { keeperSceneMusic, resolveKeeperBlock } from '../scenes/keeper-scene';
import type { KeeperBlock, KeeperSceneSpec } from '../scenes/keeper-scene';
import { DEOXYS_FIRST, REGICE_FIRST, REGIROCK_FIRST, REGISTEEL_FIRST, TEAM_RASCAL_CHASE } from '../scenes/keeper-scenes.act2';
import { CHIME_BELL } from '../scenes/keeper-scenes.act3';
import { BOSS_ENCOUNTERS } from './boss-encounters.config';

/**
 * Every story scene of Acts 2 to 4 has music from its first line (ticket
 * #5223, owner playtest 2026-11-29: "no appropriate music is being played in
 * this scene for a lot of the early dialogue"; "should play better
 * appropriate music for when the cutscene begins instead of waiting to play
 * something halfway through").
 *
 * What sounds at a scene's first line is read from the tables the game plays
 * from: a town beat's row of the story score (`story-score.config.ts`), a
 * Keeper's arrival row through `keeperSceneMusic` (`keeper-scene.ts`), and a
 * floor scene's row of `STORY_FLOOR_BGM`. A scene that opens on silence, on
 * the map's own track or on the floor's is a fault unless it is on
 * `FIRST_LINE_ALLOWLIST` below with the reason the silence (or the place's
 * track) is written on purpose.
 */

const ACTS_2_TO_4: ReadonlySet<string> = new Set(['act2', 'act2-epilogue', 'act3', 'act3-epilogue', 'act4', 'act4-epilogue']);

/** Beats whose first line has no track of its own on purpose, each with why. Only shrinks; a stale entry fails. */
const FIRST_LINE_ALLOWLIST: Readonly<Record<string, string>> = {
    'act3.star-dreaming':
        'The star sleeps on its stone and the narration says "The music has gone quiet" (doc 70 A3-5c); the room\'s music comes back when it smiles.',
    'act3.corsola-bound':
        'A mochi-bound townsperson\'s one line, said over the mini-boss on the live floor in the middle of a run: the floor\'s own track is the fight\'s bed.',
    'act3.wingull-bound':
        'A mochi-bound townsperson\'s one line, said over the mini-boss on the live floor in the middle of a run: the floor\'s own track is the fight\'s bed.',
    'act3.pachirisu-bound':
        'A mochi-bound townsperson\'s one line, said over the mini-boss on the live floor in the middle of a run: the floor\'s own track is the fight\'s bed.',
    'act4.farewell':
        'Played straight on from the unbinding in Pecharunt\'s sitting, and silent by doc 13 §12 rule 7: no music under the goodbye.',
};

/** A built beat of Acts 2 to 4, with the campaign it belongs to. */
const BEATS: readonly StoryBeatDef[] = BUILT_IN_STORY_CAMPAIGNS.filter(campaign => ACTS_2_TO_4.has(campaign.id)).flatMap(campaign =>
    campaign.beats.filter(beat => beat.status !== 'planned'),
);

/** The beat a story Keeper row's first scene belongs to, and that scene. */
function storyKeeper(beat: string): { dungeonId: string; spec: KeeperSceneSpec } | null {
    for (const [dungeonId, encounter] of Object.entries(BOSS_ENCOUNTERS)) {
        if (encounter.story?.beat === beat) return { dungeonId, spec: encounter.story.first };
    }
    return null;
}

/**
 * What sounds as `beat`'s scene says its first line: a track; `'map'` or
 * `'floor'` (the place's own track, never changed); null (silence).
 */
function firstLineMusic(beat: StoryBeatDef): string | 'map' | 'floor' | null {
    const home = beat.home;
    if (home.kind === 'boss') {
        const keeper = storyKeeper(beat.id);
        expect(keeper, `${beat.id}: no story Keeper row plays it`).not.toBeNull();
        return keeperSceneMusic(keeper!.spec.mood, bossIntroRow(keeper!.dungeonId)).firstLine;
    }
    if (home.kind === 'floor') {
        const def = FLOOR_ENCOUNTERS.find(encounter => encounter.beat === beat.id);
        expect(def, `${beat.id}: no floor encounter stages it`).toBeDefined();
        return storyFloorTrack(beat.id) ?? (def!.kind === 'sleeper' ? null : 'floor');
    }
    const row = STORY_SCORE[beat.id];
    expect(row, `${beat.id}: no story-score row`).toBeDefined();
    switch (row.kind) {
        case 'track':
            return row.track;
        case 'silence':
            return null;
        case 'map':
            return 'map';
        case 'scene':
            return row.plays[0] ?? null;
    }
}

/** The four Keeper rows of Acts 2-4 that are no beat's own: the Regi archive, Deoxys, the chase's end and the waystation bell. */
const OTHER_KEEPERS: Readonly<Record<string, KeeperSceneSpec>> = {
    'aegis-cave-rock': REGIROCK_FIRST,
    'aegis-cave-ice': REGICE_FIRST,
    'aegis-cave-steel': REGISTEEL_FIRST,
    'meteor-cave': DEOXYS_FIRST,
    'rascal-chase': TEAM_RASCAL_CHASE,
    'skyreach-bell': CHIME_BELL,
};

/** Every Keeper of Acts 2-4 (its dungeon and first scene): the story Keepers and the four above. */
function keepers(): [string, KeeperSceneSpec][] {
    const story = BEATS.flatMap(beat => {
        const keeper = beat.home.kind === 'boss' ? storyKeeper(beat.id) : null;
        return keeper ? [[keeper.dungeonId, keeper.spec] as [string, KeeperSceneSpec]] : [];
    });
    return [...story, ...Object.entries(OTHER_KEEPERS)];
}

/** Every `{ music }` cue a block plays, every variant included. */
function blockCues(block: KeeperBlock | undefined): string[] {
    const either = [...resolveKeeperBlock(block ?? [], () => true), ...resolveKeeperBlock(block ?? [], () => false)];
    return [...new Set(either.flatMap(entry => ('music' in entry && entry.music ? [entry.music] : [])))];
}

/** The voiced guardians of Acts 2-4 (the template in their own voice): the room's theme, the fight, their own outro. */
const VOICED = ['magma-cavern-pit', 'waterfall-pond', 'final-maze', 'mt-steel-depths', 'great-canyon', 'lush-prairie', 'sky-peak-pass', 'amp-plains', 'northern-desert'];

/**
 * Every library track a story scene of Acts 2-4 plays: the story score's
 * rows, each Keeper's arrival (walk-in and first line), fight or pass,
 * after-battle track and its own cues, the voiced guardians' template, and
 * each floor scene's track (or its floor's). The number the ticket reports
 * before and after.
 */
export function acts2to4Tracks(): Set<string> {
    const heard = new Set<string>();
    const add = (track: string | null | undefined) => {
        if (track && track !== 'floor' && track !== 'map') heard.add(track);
    };
    for (const beat of BEATS) if (STORY_SCORE[beat.id]) storyScoreTracks(STORY_SCORE[beat.id]).forEach(add);
    for (const [dungeonId, spec] of keepers()) {
        const music = keeperSceneMusic(spec.mood, bossIntroRow(dungeonId));
        add(music.walkIn);
        add(music.firstLine);
        if (spec.pass) add(BOSS_CUTSCENE_BGM.pass);
        else {
            add(bossFightTrack(dungeonId) ?? BOSS_CUTSCENE_BGM.fight);
            add(bossOutroTrack(dungeonId) ?? BOSS_CUTSCENE_BGM.heartwarming);
        }
        for (const block of [spec.intro, spec.challenge, spec.outro, spec.after]) blockCues(block).forEach(add);
    }
    for (const id of VOICED) {
        add(BOSS_CUTSCENE_BGM.depths);
        add(BOSS_CUTSCENE_BGM.fight);
        add(bossOutroTrack(id));
    }
    for (const beat of BEATS) {
        if (beat.home.kind !== 'floor') continue;
        const def = FLOOR_ENCOUNTERS.find(encounter => encounter.beat === beat.id);
        const dungeon = getDungeonById(beat.home.dungeonId);
        if (def?.kind !== 'sleeper') add(storyFloorTrack(beat.id) ?? (dungeon ? bgmForDungeon(dungeon) : null));
    }
    return heard;
}

describe('story scene music from the first line (Acts 2-4, ticket #5223)', () => {
    it('reads every built beat of the three acts', () => {
        expect(BEATS.length).toBeGreaterThan(80);
    });

    it('every story scene with dialogue has its own track from its first line, or a written reason it does not', () => {
        const faults = BEATS.filter(beat => {
            const music = firstLineMusic(beat);
            return (music === null || music === 'map' || music === 'floor') && !Object.hasOwn(FIRST_LINE_ALLOWLIST, beat.id);
        }).map(beat => `${beat.id}: ${String(firstLineMusic(beat))}`);
        expect(faults).toEqual([]);
    });

    it('the allow-list only names scenes that really open without a track of their own, each with a reason', () => {
        for (const [beat, why] of Object.entries(FIRST_LINE_ALLOWLIST)) {
            const def = BEATS.find(candidate => candidate.id === beat);
            expect(def, `${beat} is no built beat of Acts 2-4`).toBeDefined();
            const music = firstLineMusic(def!);
            expect(music === null || music === 'map' || music === 'floor', `${beat} has a track now: take it off the list`).toBe(true);
            expect(why.trim().length, beat).toBeGreaterThan(40);
        }
    });

    it('the scenes the owner named open on their own music', () => {
        const beat = (id: string) => BEATS.find(candidate => candidate.id === id)!;
        // "Point 64 The Hour Before: no appropriate music … for a lot of the early dialogue."
        expect(STORY_SCORE['act3.offer'].kind).toBe('track');
        // "Point 103: A4-1b Calyrex and the crossing, would be nice to have better music."
        expect(firstLineMusic(beat('act4.calyrex'))).toBe(BOSS_INTRO_BGM['apple-woods'].track);
        expect(firstLineMusic(beat('act4.calyrex'))).not.toBe(BOSS_CUTSCENE_BGM.depths);
        expect(blockCues(storyKeeper('act4.calyrex')!.spec.outro)).toEqual([KEEPER_CUE_BGM.crossing]);
        // "Point 122" (A4-7c Evensong): its track from the first line, the cue at its turn.
        expect(STORY_SCORE['epilogue.evensong']).toMatchObject({ kind: 'track' });
        expect(STORY_SCORE['epilogue.evensong'].cue).toBeDefined();
    });

    it('every Keeper of the three acts opens its talk on its own arrival track, never the shared room theme', () => {
        for (const [dungeonId, spec] of keepers()) {
            const row = bossIntroRow(dungeonId);
            expect(row, `${dungeonId} has no arrival row`).not.toBeNull();
            expect(keeperSceneMusic(spec.mood, row).firstLine, dungeonId).toBe(row!.track);
        }
    });
});

describe('the variety rules over Acts 2-4 (ticket #5223)', () => {
    const acts234Keepers = new Map(keepers());
    const intros = Object.entries(BOSS_INTRO_BGM).filter(([id]) => acts234Keepers.has(id));

    it('no two Keepers share an arrival track, and none is its own floor\'s or its own after-battle track', () => {
        const seen = new Map<string, string>();
        for (const [id, row] of intros) {
            expect(seen.get(row.track), `${id} shares ${row.track} with ${seen.get(row.track)}`).toBeUndefined();
            seen.set(row.track, id);
            const dungeon = getDungeonById(id);
            if (dungeon) expect(bgmForDungeon(dungeon), `${id}'s arrival is its floor track`).not.toBe(row.track);
            expect(BOSS_OUTRO_BGM[id]?.track, `${id}'s arrival is its after-battle track`).not.toBe(row.track);
            expect(row.why.trim().length, id).toBeGreaterThan(40);
        }
    });

    it('no track is fixed to more than three story moments of the three acts (fights and the shared template left out)', () => {
        const moments = new Map<string, string[]>();
        const add = (track: string, moment: string) => moments.set(track, [...(moments.get(track) ?? []), moment]);
        for (const beat of BEATS) if (STORY_SCORE[beat.id]) for (const track of storyScoreTracks(STORY_SCORE[beat.id])) add(track, beat.id);
        for (const [id, row] of intros) add(row.track, `${id} arrival`);
        for (const id of acts234Keepers.keys()) {
            const outro = bossOutroTrack(id);
            if (outro) add(outro, `${id} after the battle`);
        }
        for (const [beat, row] of Object.entries(STORY_FLOOR_BGM)) add(row.track, beat);
        for (const [cue, track] of Object.entries(KEEPER_CUE_BGM)) add(track, `cue ${cue}`);
        const over = [...moments].filter(([, where]) => where.length > 3);
        expect(over).toEqual([]);
    });

    it('the three acts reach well past the 98 tracks they used before the ticket', () => {
        expect(acts2to4Tracks().size).toBeGreaterThanOrEqual(134);
    });
});
