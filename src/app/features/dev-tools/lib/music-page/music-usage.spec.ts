import { describe, expect, it } from 'vitest';
import * as REGISTRY from '../../../../shared/config/music-registry';
import { DUNGEON_REGISTRY } from '../../../../shared/config/dungeon-registry';
import { STORY_SCORE_OWNER_FLAGGED } from '../../../story/config/story-score.config';
import { ACT4_KEEPER_SCENES } from '../../../dungeon/scenes/keeper-scenes.act4';
import { RESTAURANT_FAVORITE_TRACKS } from '../../../restaurant/scenes/radio/radio-track';
import { HUB_DESCRIPTOR } from '../../../town/scenes/hub-world/square-stations';
import { MUSIC_PASS } from './music-pass';
import { beatLabel, musicFlags, musicUsage, scoreRowTracks } from './music-usage';

/** A table row's prose, never a track: a reason, or the boss's name. */
const PROSE_KEYS = new Set(['why', 'boss']);

/** Every track string a registry export holds: a constant, a table's values, a list's items. */
function registryTracks(): Map<string, string> {
    const out = new Map<string, string>();
    const visit = (value: unknown, path: string) => {
        if (typeof value === 'string') {
            if (value.includes('/')) out.set(path, value);
        } else if (Array.isArray(value)) {
            value.forEach((item, i) => visit(item, `${path}[${i}]`));
        } else if (value !== null && typeof value === 'object') {
            for (const [key, item] of Object.entries(value)) if (!PROSE_KEYS.has(key)) visit(item, `${path}.${key}`);
        }
    };
    for (const [name, value] of Object.entries(REGISTRY)) if (typeof value !== 'function') visit(value, name);
    return out;
}

describe('the Music page\'s usage index', () => {
    it('lists every track music-registry.ts names somewhere the game plays it', () => {
        const usage = musicUsage();
        const missing = [...registryTracks()].filter(([, track]) => !(usage.get(track)?.length));
        expect(missing).toEqual([]);
    });

    it('lists each boss\'s own arrival, fight and after-battle track with its reason (owner playtest 2026-11-29)', () => {
        const usage = musicUsage();
        const tables = [
            [REGISTRY.BOSS_INTRO_BGM, 'arrival'],
            [REGISTRY.BOSS_FIGHT_BGM, 'fight'],
            [REGISTRY.BOSS_OUTRO_BGM, 'after the battle'],
        ] as const;
        for (const [table, what] of tables) {
            for (const [id, row] of Object.entries(table)) {
                const use = (usage.get(row.track) ?? []).find(u => u.kind === 'keeper' && u.where === `Boss ${what}: ${row.boss}`);
                expect(use?.detail, `${what}:${id}`).toContain(row.why);
            }
        }
        expect((usage.get(REGISTRY.BOSS_OUTRO_BGM['mt-faraway'].track) ?? []).map(u => u.where)).toContain('Boss after the battle: Ho-Oh');
    });

    it('names a dungeon\'s regular floors by its name, through the game\'s own rule', () => {
        const usage = musicUsage();
        for (const def of DUNGEON_REGISTRY) {
            const where = (usage.get(REGISTRY.bgmForDungeon(def)) ?? []).filter(u => u.kind === 'dungeon').map(u => u.where);
            expect(where, def.id).toContain(def.displayName);
        }
    });

    it('gives each dungeon the reason its DUNGEON_BGM row names, and lists the dojo\'s row', () => {
        const usage = musicUsage();
        for (const def of DUNGEON_REGISTRY) {
            const row = REGISTRY.DUNGEON_BGM[def.id];
            const use = (usage.get(row.track) ?? []).find(u => u.kind === 'dungeon' && u.where === def.displayName);
            expect(use?.detail, def.id).toBe(`its regular floors: ${row.why}`);
        }
        const dojo = (usage.get(REGISTRY.DUNGEON_BGM['marowak-dojo'].track) ?? []).filter(u => u.kind === 'dungeon');
        expect(dojo.map(u => u.where)).toEqual(['Marowak Dojo']);
    });

    it('names the town\'s places from their descriptors, and the café lobby', () => {
        const where = (track: string) => (musicUsage().get(track) ?? []).map(u => `${u.kind}:${u.where}`);
        expect(where(REGISTRY.HUB_BGM)).toContain('place:Pokémon Square');
        expect(where(REGISTRY.NORTH_BGM)).toContain('place:Guild Grounds');
        expect(where(REGISTRY.SOUTH_BGM)).toContain('place:The Landing');
        expect(where(REGISTRY.RESTAURANT_LOBBY_BGM)).toContain("place:Spinda's Café");
        expect(where(REGISTRY.FOREST_BGM)).toContain('place:Base camp: forest');
    });

    it('lists the night\'s song and the owner\'s Sacred Shrine where they play: after dark, Sacred Shrine at its story points', () => {
        const where = (track: string) => (musicUsage().get(track) ?? []).map(u => `${u.kind}:${u.where}`);
        expect(HUB_DESCRIPTOR.nightBgm).toBe(REGISTRY.NIGHT_BGM);
        expect(where(REGISTRY.NIGHT_BGM)).toEqual([
            'place:Pokémon Square at night',
            'place:Region map: Evensong at night',
            'place:Base camp at night',
            "cafe:The radio's shelf",
        ]);
        // Evensong's tower sings "Goodnight" at every dusk (doc 71 A4-7c).
        expect(where(REGISTRY.BOSS_ENDING_BGM.goodnight)).toContain('place:Region map: Evensong at dusk');
        expect(where(REGISTRY.STORY_SCORE_BGM.sacredShrine)).toEqual([
            `story:${beatLabel('act2.jirachi-day-4')}`,
            'keeper:Act 2: Jirachi (wish cave)',
            'keeper:Act 3: Jirachi (dreaming)',
            "cafe:The radio's shelf",
        ]);
    });

    it('lists each story-score row under its story point, with how it plays and why', () => {
        const stash = (musicUsage().get(REGISTRY.STORY_SCORE_BGM.powerOfDarkness) ?? []).find(u => u.beat === 'act3.stash');
        expect(stash?.kind).toBe('story');
        expect(stash?.where).toBe(beatLabel('act3.stash'));
        expect(stash?.detail).toMatch(/^from the first line: .*betrayal/);
        // A cue mid-scene is a use too (A3-7e, the map: its opening, then the farewell).
        const map = [REGISTRY.STORY_SCORE_BGM.worldCalamity, REGISTRY.STORY_SCORE_BGM.seaOfTime].map(track =>
            (musicUsage().get(track) ?? []).find(u => u.beat === 'act3.map')?.detail ?? '',
        );
        expect(map[0]).toMatch(/^from the first line/);
        expect(map[1]).toMatch(/^a cue mid-scene/);
    });

    it('counts a silent row\'s ambient bed as a use of the bed\'s music (no beat holds one today, 2026-11-29)', () => {
        expect(scoreRowTracks({ kind: 'silence', ambience: 'summit-wind', why: 'spec' })).toEqual([
            { track: REGISTRY.AMBIENCE_BGM.summitWind, how: 'the ambient bed (summit-wind)' },
        ]);
    });

    it('says when an arrival row comes in, and lists the floor scenes\' own tracks (ticket #5223)', () => {
        const usage = musicUsage();
        const ogerpon = REGISTRY.BOSS_INTRO_BGM['uproar-forest'];
        const arrival = (usage.get(ogerpon.track) ?? []).find(u => u.where === 'Boss arrival: Ogerpon');
        expect(arrival?.detail).toMatch(/^from the first line to the fight: /);
        const calyrex = (usage.get(REGISTRY.BOSS_INTRO_BGM['apple-woods'].track) ?? []).find(u => u.where === 'Boss arrival: Calyrex');
        expect(calyrex?.detail).toMatch(/^from the walk-in to the fight: /);
        for (const [beat, row] of Object.entries(REGISTRY.STORY_FLOOR_BGM)) {
            const use = (usage.get(row.track) ?? []).find(u => u.kind === 'story' && u.beat === beat);
            expect(use?.detail, beat).toContain(row.why);
        }
        const crossing = (usage.get(REGISTRY.KEEPER_CUE_BGM.crossing) ?? []).map(u => u.where);
        expect(crossing).toContain('Act 4: Calyrex (first)');
    });

    it('reads the Keeper scenes\' { music } cues', () => {
        const pecharunt = Object.keys(ACT4_KEEPER_SCENES).find(name => name.startsWith('PECHARUNT_FIRST'));
        expect(pecharunt).toBeDefined();
        const where = (musicUsage().get(REGISTRY.BOSS_ENDING_BGM.endingTheme) ?? []).filter(u => u.kind === 'keeper');
        expect(where.map(u => u.where)).toContain('Act 4: Pecharunt (first)');
    });

    it('lists the café radio: each day\'s song, the shelf, the favorites and the records', () => {
        const cafe = (track: string) => (musicUsage().get(track) ?? []).filter(u => u.kind === 'cafe').map(u => u.where);
        expect(cafe(REGISTRY.RESTAURANT_DAY_TRACKS[0])).toContain("Day 1's song");
        expect(cafe(REGISTRY.RESTAURANT_RADIO_TRACKS[0])).toContain("The radio's shelf");
        expect(cafe(REGISTRY.RESTAURANT_RECORD_TRACKS[0])).toContain('An earned record');
        for (const track of RESTAURANT_FAVORITE_TRACKS) expect(cafe(track), track).toContain("The head chef's favorites");
    });

    it('a track the pass lists but nothing plays has no use', () => {
        const unused = MUSIC_PASS.filter(row => !musicUsage().has(row.id));
        expect(unused.length).toBeGreaterThan(0);
        expect(unused.length).toBeLessThan(MUSIC_PASS.length);
    });
});

describe('the owner\'s R20 flags', () => {
    it('mark the tracks each flagged story point plays now, with the owner\'s words', () => {
        const flags = musicFlags();
        const flaggedBeats = new Set([...flags.values()].flat().map(flag => flag.beat));
        expect([...flaggedBeats].sort()).toEqual(Object.keys(STORY_SCORE_OWNER_FLAGGED).sort());
        const clash = flags.get(REGISTRY.STORY_SCORE_BGM.palkiasOnslaught)?.find(flag => flag.beat === 'act2.clash');
        expect(clash?.note).toMatch(/much more dramatic/);
        expect(clash?.where).toBe(beatLabel('act2.clash'));
        expect(flags.get(REGISTRY.STORY_SCORE_BGM.worldCalamity)?.map(flag => flag.beat)).toContain('act3.map');
        expect(flags.get(REGISTRY.STORY_SCORE_BGM.seaOfTime)?.map(flag => flag.beat)).toContain('act3.map');
        expect(flags.get(REGISTRY.HUB_BGM)).toBeUndefined();
    });
});
