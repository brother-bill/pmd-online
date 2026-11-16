import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import { isKeeperDirection, keeperSceneKeys, readKeeperConditions, resolveKeeperBlock, type KeeperBeat, type KeeperCondition } from './keeper-scene';
import { CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG } from './keeper-scenes.act2';
import { ACT3_KEEPER_SCENES, CHIME_BELL, CHIME_VERDICT_CHOICE_ID, DIALGA_FIRST, PALKIA_FIRST } from './keeper-scenes.act3';
import { BOSS_ENCOUNTERS, bossStoryBeatOf } from '../../../shared/config/boss-encounters.config';
import { SKYREACH_BELL_ID, storyRun } from '../../../features/story/config/story-runs.config';

const keysOf = (beats: readonly KeeperBeat[]) => beats.filter(entry => !isKeeperDirection(entry)).map(entry => ('key' in entry ? entry.key : ''));

async function holdsFor(spec: typeof CHIME_BELL, flags: string[]): Promise<(condition: KeeperCondition) => boolean> {
    return readKeeperConditions(
        spec,
        { getChoice: async () => null, getStoryFlag: async flag => flags.includes(flag), hasBeat: async () => false },
        () => false,
    );
}

describe("Act 3's Keeper scenes (doc 70 §4, §6)", () => {
    it('has an English line for every key every spec can say', () => {
        for (const [name, spec] of Object.entries(ACT3_KEEPER_SCENES)) {
            for (const key of keeperSceneKeys(spec)) expect(typeof enNode(key), `${name}: ${key}`).toBe('string');
        }
    });

    it('plays Dialga, Palkia and Phione as story Keepers on their Act 3 beats', () => {
        expect(bossStoryBeatOf('temporal-tower')).toBe('act3.dialga');
        expect(bossStoryBeatOf('spacial-rift')).toBe('act3.palkia');
        expect(bossStoryBeatOf('miracle-sea')).toBe('act3.phione');
        expect(DIALGA_FIRST.mood).toBe('loud');
        // Palkia names Dialga's half; Dialga names Palkia's (doc 70 §4).
        expect(keeperSceneKeys(PALKIA_FIRST)).toContain('story.keeper.palkia.first.intro.6');
    });

    it("fights Chime under the bell at the end of the Skyreach run, which plays act3.chime", () => {
        const run = storyRun(SKYREACH_BELL_ID);
        expect(run?.beat).toBe('act3.chime');
        expect(run?.def.floors).toBe(1);
        expect(run?.crew).toEqual([{ species: 'Chimecho', dexNo: 358 }]);
        expect(Object.keys(BOSS_ENCOUNTERS)).toContain(SKYREACH_BELL_ID);
        expect(CHIME_BELL.keeperName).toBe('Chime');
    });

    it('Chime quotes what the team said on its Act 2 guest runs, or its own line when neither', async () => {
        const none = keysOf(resolveKeeperBlock(CHIME_BELL.intro, await holdsFor(CHIME_BELL, [])));
        expect(none).toContain('story.act3.chime.bell.intro.kind');
        expect(none).not.toContain('story.act3.chime.bell.intro.northern-range');
        expect(none).not.toContain('story.act3.chime.bell.intro.sky-tower');
        const both = keysOf(resolveKeeperBlock(CHIME_BELL.intro, await holdsFor(CHIME_BELL, [CHIME_NORTHERN_RANGE_FLAG, CHIME_SKY_TOWER_FLAG])));
        expect(both).toEqual(expect.arrayContaining(['story.act3.chime.bell.intro.northern-range', 'story.act3.chime.bell.intro.sky-tower']));
        expect(both).not.toContain('story.act3.chime.bell.intro.kind');
    });

    it("asks the hero's verdict after Chime is pulled away, and the Partner answers any of them the same", () => {
        expect(CHIME_BELL.outroChoice).toMatchObject({ id: CHIME_VERDICT_CHOICE_ID, asker: 'hero', options: ['forgive', 'blame', 'silent'] });
        expect(CHIME_BELL.outro.some(entry => 'leave' in entry && entry.leave === 'keeper')).toBe(true);
        expect(keysOf(CHIME_BELL.after as KeeperBeat[])).toEqual(['story.act3.chime.bell.after.1']);
        // "I thought it wanted to listen to them" kept exactly (doc 70 §17 Q3).
        expect(enNode('story.act3.chime.bell.intro.10')).toContain('I thought it wanted to listen to them.');
    });
});
