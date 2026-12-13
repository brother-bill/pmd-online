import { AMBIENCE_TRACKS } from '../../../core/services/ambience/ambience-registry';
import { catalogTrack, favoriteTracks } from '../../../shared/config/music-catalog';
import {
    AMBIENCE_BGM,
    BOSS_CUTSCENE_BGM,
    BOSS_ENDING_BGM,
    HUB_BGM,
    NORTH_BGM,
    SOUTH_BGM,
    STORY_BGM,
    STORY_SCORE_BGM,
} from '../../../shared/config/music-registry';
import { BUILT_IN_STORY_CAMPAIGNS } from '../lib/campaigns';
import type { StoryBeatDef } from '../lib/campaign';
import { STORY_SCORE, STORY_SCORE_OWNER_FLAGGED, STORY_SCORE_USES, storyScore, storyScoreCue, storyScoreTracks } from './story-score.config';

/** The town districts whose beats `DistrictScene.runStoryScene` plays. */
const TOWN_DISTRICTS: ReadonlySet<string> = new Set(['DistrictSouthScene', 'DistrictNorthScene']);

/** A built beat played in town: on the square, at a station, or in a town district. */
function isTownBeat(beat: StoryBeatDef): boolean {
    if (beat.status === 'planned') return false;
    const home = beat.home;
    return home.kind === 'hub' || home.kind === 'station' || (home.kind === 'district' && TOWN_DISTRICTS.has(home.id));
}

const TOWN_BEATS = BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats.filter(isTownBeat).map(beat => beat.id));
const ALL_BEATS: ReadonlySet<string> = new Set(BUILT_IN_STORY_CAMPAIGNS.flatMap(campaign => campaign.beats.map(beat => beat.id)));

/** Story points per track: every row that names it, as opening, cue or a scene's own. */
function choicesPerTrack(): Map<string, number> {
    const counts = new Map<string, number>();
    for (const score of Object.values(STORY_SCORE)) {
        for (const track of storyScoreTracks(score)) counts.set(track, (counts.get(track) ?? 0) + 1);
    }
    return counts;
}

describe('the story score (owner R20)', () => {
    it('every played town beat has a deliberate row, and no row names a beat that does not exist', () => {
        expect(TOWN_BEATS.length).toBeGreaterThan(50);
        const missing = TOWN_BEATS.filter(beat => storyScore(beat) === undefined);
        expect(missing).toEqual([]);
        const unknown = Object.keys(STORY_SCORE).filter(beat => !ALL_BEATS.has(beat));
        expect(unknown).toEqual([]);
        for (const [beat, score] of Object.entries(STORY_SCORE)) {
            expect(score.why.trim().length, beat).toBeGreaterThan(20);
        }
    });

    it('every track is a library track the catalog offers (never a retired one, never a place\'s own bed)', () => {
        const beds: ReadonlySet<string> = new Set([HUB_BGM, NORTH_BGM, SOUTH_BGM]);
        for (const [beat, score] of Object.entries(STORY_SCORE)) {
            for (const track of storyScoreTracks(score)) {
                const row = catalogTrack(track);
                expect(row, `${beat}: ${track}`).toBeDefined();
                expect(row?.retired, `${beat}: ${track}`).toBe(false);
                expect(beds.has(track), `${beat}: ${track} is a map's own track`).toBe(false);
            }
        }
        for (const track of Object.values(STORY_SCORE_BGM)) expect(catalogTrack(track), track).toBeDefined();
    });

    it('no track is the choice of more than three story points', () => {
        const over = [...choicesPerTrack()].filter(([, count]) => count > 3);
        expect(over).toEqual([]);
    });

    it('every one of the owner\'s favorites is used, and favorites more often than other tracks', () => {
        const counts = choicesPerTrack();
        // The guardians' shared fight theme is a story choice too: every boss scene plays it.
        const boss: ReadonlySet<string> = new Set(Object.values(BOSS_CUTSCENE_BGM));
        const favorites = favoriteTracks().map(track => track.id);
        expect(favorites.length).toBeGreaterThan(0);
        const unused = favorites.filter(id => !counts.has(id) && !boss.has(id));
        expect(unused).toEqual([]);

        const favoriteSet = new Set(favorites);
        const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / Math.max(1, values.length);
        const used = [...counts];
        const favoriteMean = mean(used.filter(([id]) => favoriteSet.has(id)).map(([, n]) => n));
        const otherMean = mean(used.filter(([id]) => !favoriteSet.has(id)).map(([, n]) => n));
        expect(favoriteMean).toBeGreaterThan(otherMean);
    });

    it('the scenes the owner named get the music they asked for', () => {
        const opening = (beat: string) => {
            const score = storyScore(beat);
            return score?.kind === 'track' ? score.track : null;
        };
        // "The cutscene where Groudon and Kyogre are animated on a backdrop … should be much more dramatic."
        expect(opening('act2.clash')).toBe(STORY_SCORE_BGM.palkiasOnslaught);
        expect(storyScoreCue('act2.clash')).toBe(STORY_SCORE_BGM.skyTower);
        // Point 67, the stash: never the square's theme again.
        expect(opening('act3.stash')).toBe(STORY_SCORE_BGM.powerOfDarkness);
        // Point 69, Nib: music that adds detail.
        expect(opening('act3.nib')).toBe(STORY_SCORE_BGM.theOtherSide);
        // "Lantern Festival #2, music needs to be more emotional."
        expect(opening('act4.festival')).toBe(STORY_BGM.fartherAway);
        // The lighthouse lit for good (A2-5e).
        expect(opening('act2.epilogue.saltlight')).toBe(STORY_SCORE_BGM.memoriesReturned);
        // Alakazam's loss (A3-7e): music from the first line (owner 2026-11-29:
        // "just before that part is not good"), then the farewell they liked.
        expect(storyScore('act3.map')).toMatchObject({ kind: 'track', track: STORY_SCORE_BGM.worldCalamity });
        expect(storyScoreCue('act3.map')).toBe(STORY_SCORE_BGM.seaOfTime);
        // None of them keeps the evening theme they had.
        for (const beat of ['act2.clash', 'act4.festival', 'act2.rascal-heist', 'act4.hold-it', 'act2.old-well', 'act2.jirachi-day-4']) {
            expect(storyScoreTracks(storyScore(beat)!), beat).not.toContain(STORY_BGM.endOfDay);
        }
    });

    it('an ambient bed a row holds is a row of the ambience registry, with the owner\'s ambience track of its kind', () => {
        for (const [beat, score] of Object.entries(STORY_SCORE)) {
            if (score.kind !== 'silence' || !score.ambience) continue;
            const bed = AMBIENCE_TRACKS.find(track => track.id === score.ambience);
            expect(bed, beat).toBeDefined();
            expect(bed?.music ? catalogTrack(bed.music)?.ambience : undefined, beat).toBe(bed?.kind);
        }
        expect(AMBIENCE_TRACKS.find(track => track.id === 'summit-wind')?.music).toBe(AMBIENCE_BGM.summitWind);
    });

    it('a bed under any music is a pure loop, so it ducks under the row\'s track and never replaces it (ticket #6495)', () => {
        for (const [beat, score] of Object.entries(STORY_SCORE)) {
            if (score.kind === 'silence' || !score.ambience) continue;
            const bed = AMBIENCE_TRACKS.find(track => track.id === score.ambience);
            expect(bed, beat).toBeDefined();
            expect(bed?.music, beat).toBeUndefined();
        }
        // Doc 70 §11 and doc 71 §12: the places the Acts 3 and 4 scenes are told in.
        expect(storyScore('act3.halfturn')?.ambience).toBe('halfturn-river');
        expect(storyScore('act3.the-road-north')?.ambience).toBe('observatory-snow');
        expect(storyScore('act4.return')?.ambience).toBe('well-voices');
        expect(storyScore('epilogue.evensong')?.ambience).toBe('evensong-evening');
    });

    it('a scene\'s cue resolves through its row: the cue, else the opening, else nothing; no row, the evening theme', () => {
        expect(storyScoreCue('act3.offer')).toBe(storyScore('act3.offer')?.cue);
        expect(storyScoreCue('act2.rascal-heist')).toBe(STORY_SCORE_BGM.teamSkull);
        expect(storyScoreCue('square.charter')).toBeNull();
        expect(storyScoreCue('act4.farewell')).toBeNull();
        // The Return (A4-6c): the well's voices from the first line, A Wish for Peace at the bell.
        expect(storyScore('act4.return')).toMatchObject({ kind: 'track', track: STORY_SCORE_BGM.timeGearRemix });
        expect(storyScoreCue('act4.return')).toBe(BOSS_ENDING_BGM.wishForPeace);
        // Evensong (A4-7c): the evening theme from the first line, Goodnight from the tower.
        expect(storyScore('epilogue.evensong')).toMatchObject({ kind: 'track', track: STORY_BGM.endOfDay });
        expect(storyScoreCue('epilogue.evensong')).toBe(BOSS_ENDING_BGM.goodnight);
        expect(storyScoreCue('act1.vignette-bell')).toBe(STORY_BGM.endOfDay);
        expect(storyScoreCue(null)).toBe(STORY_BGM.endOfDay);
        expect(storyScoreCue('act3.dialga')).toBe(STORY_BGM.endOfDay);
        expect(storyScore('constructor')).toBeUndefined();
    });

    it('every story point the owner flagged (R20) is a row, and none keeps the square\'s theme', () => {
        expect(Object.keys(STORY_SCORE_OWNER_FLAGGED).length).toBe(6);
        for (const [beat, note] of Object.entries(STORY_SCORE_OWNER_FLAGGED)) {
            const row = storyScore(beat);
            expect(row, beat).toBeDefined();
            expect(note.trim(), beat).not.toBe('');
            expect(row?.kind, beat).not.toBe('map');
            expect(storyScoreTracks(row!), beat).not.toContain(HUB_BGM);
        }
    });

    it('the Music page can read where each track is used, in story order', () => {
        expect(STORY_SCORE_USES.get(STORY_BGM.fartherAway)).toEqual(['act3.grief-talk', 'act4.festival']);
        expect(STORY_SCORE_USES.get(STORY_SCORE_BGM.timeGearRemix)).toEqual(['act2.jirachi-day-6', 'act4.two-seats', 'act4.return']);
        // The owner's original takes the first Lantern Festival (2026-11-29).
        expect(STORY_SCORE_USES.get(STORY_SCORE_BGM.sacredShrine)).toEqual(['act2.jirachi-day-4']);
        for (const [track, beats] of STORY_SCORE_USES) {
            expect(beats.length, track).toBeGreaterThan(0);
            expect(beats.length, track).toBeLessThanOrEqual(3);
        }
    });
});
