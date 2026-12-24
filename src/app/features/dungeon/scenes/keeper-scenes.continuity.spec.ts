import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../testing/en-pack';
import {
    isKeeperDirection,
    keeperSceneBeats,
    readKeeperConditions,
    resolveKeeperBlock,
    type KeeperBeat,
    type KeeperCondition,
    type KeeperSceneSpec,
} from './keeper-scene';
import { MEWTWO_HEARD, MEWTWO_PAYOFF, MEWTWO_REVISIT, ZAPDOS_FIRST } from './keeper-scenes.act1';
import { GIRATINA_REVISIT } from './keeper-scenes.act3';
import { PECHARUNT_FIRST } from './keeper-scenes.act4';

/**
 * R34, the campaign's continuity audit: a Keeper line that set something up
 * is answered once the story has answered it, and only then.
 */

const keysOf = (beats: readonly KeeperBeat[]) => beats.filter(entry => !isKeeperDirection(entry)).map(entry => ('key' in entry ? entry.key : ''));

async function holdsFor(spec: KeeperSceneSpec, beats: string[], cleared: string[] = []): Promise<(condition: KeeperCondition) => boolean> {
    return readKeeperConditions(
        spec,
        { getChoice: async () => null, getStoryFlag: async () => false, hasBeat: async beat => beats.includes(beat) },
        id => cleared.includes(id),
    );
}

describe('Keeper lines that quote another Keeper', () => {
    // Player report 2026-12-23: a team sent to Mt. Thunder straight from Tiny
    // Woods heard the partner quote Articuno, whom it had not met.
    it('Zapdos and the partner speak of Articuno only once Frosty Forest is cleared', async () => {
        const intro = async (cleared: string[]) => keysOf(resolveKeeperBlock(ZAPDOS_FIRST.intro, await holdsFor(ZAPDOS_FIRST, [], cleared)));
        const line = (n: number) => `story.keeper.zapdos.first.intro.${n}`;
        const early = await intro(['tiny-woods']);
        expect(early).toEqual([1, 4, 5, 6, 7].map(line));
        for (const key of early) expect(enNode(key), key).not.toContain('Articuno');
        expect(await intro(['tiny-woods', 'frosty-forest'])).toEqual([1, 2, 3, 4, 5, 6, 7].map(line));
    });
});

describe('Keeper lines that pay off a setup (R34)', () => {
    it('Mewtwo hears who called the hero in its own pay-off, and the revisit still asks before the well', async () => {
        const before = keysOf(resolveKeeperBlock(MEWTWO_REVISIT.intro, await holdsFor(MEWTWO_REVISIT, ['act1.mewtwo'])));
        expect(before).toContain('story.keeper.mewtwo.revisit.intro.2');
        expect(before).not.toContain('story.keeper.mewtwo.revisit.called.1');
        // After the well the pay-off (A2-5e, #6489) says it, once; the plain
        // revisit only greets, and no longer says Mewtwo is still looking.
        const after = keysOf(resolveKeeperBlock(MEWTWO_REVISIT.intro, await holdsFor(MEWTWO_REVISIT, ['act2.old-well'])));
        expect(after).toEqual(['story.keeper.mewtwo.revisit.intro.1']);
        expect(keysOf(resolveKeeperBlock(MEWTWO_PAYOFF.intro, () => false))).toEqual([
            'story.keeper.mewtwo.revisit.intro.1',
            'story.keeper.mewtwo.revisit.called.1',
            'story.keeper.mewtwo.revisit.called.2',
            'story.keeper.mewtwo.revisit.called.3',
        ]);
    });

    it("Mewtwo's thread ends at A4-7e: after the epilogue, the visit after the pay-off says it did not predict the hero's return", async () => {
        const before = keysOf(resolveKeeperBlock(MEWTWO_HEARD.intro, await holdsFor(MEWTWO_HEARD, ['act2.epilogue.mewtwo', 'act4.pecharunt'])));
        expect(before).toEqual(['story.keeper.mewtwo.revisit.intro.1', 'story.keeper.mewtwo.heard.intro.1']);
        const after = keysOf(resolveKeeperBlock(MEWTWO_HEARD.intro, await holdsFor(MEWTWO_HEARD, ['act2.epilogue.mewtwo', 'act4.epilogue.complete'])));
        expect(after).toEqual(['story.keeper.mewtwo.revisit.intro.1', 'story.keeper.mewtwo.returned.intro.1']);
        // The challenge and the outro are the same either way.
        expect(keysOf(resolveKeeperBlock(MEWTWO_HEARD.challenge, () => false))).toEqual(['story.keeper.mewtwo.revisit.challenge.1']);
        expect(keysOf(resolveKeeperBlock(MEWTWO_HEARD.outro, () => false))).toEqual(['story.keeper.mewtwo.heard.outro.1']);
    });

    it("Giratina's door has gone home once Pecharunt has opened its hands", async () => {
        const before = keysOf(resolveKeeperBlock(GIRATINA_REVISIT.outro, await holdsFor(GIRATINA_REVISIT, ['act3.giratina'])));
        expect(before).toEqual(['story.keeper.giratina.revisit.outro.1']);
        const after = keysOf(resolveKeeperBlock(GIRATINA_REVISIT.outro, await holdsFor(GIRATINA_REVISIT, ['act4.pecharunt'])));
        expect(after).toEqual(['story.keeper.giratina.revisit.door-home.1']);
    });

    it("Pecharunt's unbinding carries the Loyal Three's messages and the other half of Uxie's poem", () => {
        const keys = keysOf(keeperSceneBeats(PECHARUNT_FIRST));
        const at = (key: string) => keys.indexOf(key);
        expect(at('story.act4.pecharunt.first.unbind.4b')).toBe(at('story.act4.pecharunt.first.unbind.4') + 1);
        expect(at('story.act4.pecharunt.first.unbind.4c')).toBe(at('story.act4.pecharunt.first.unbind.4') + 2);
        expect(at('story.act4.pecharunt.first.trio.2b')).toBe(at('story.act4.pecharunt.first.trio.2') + 1);
    });

    it('every line added here has English', () => {
        for (const key of [
            'story.keeper.mewtwo.revisit.called.1',
            'story.keeper.mewtwo.revisit.called.2',
            'story.keeper.mewtwo.revisit.called.3',
            'story.keeper.mewtwo.returned.intro.1',
            'story.keeper.giratina.revisit.door-home.1',
            'story.keeper.ho-oh.first.suicune.1',
            'story.act4.pecharunt.first.unbind.4b',
            'story.act4.pecharunt.first.unbind.4c',
            'story.act4.pecharunt.first.trio.2b',
        ]) {
            expect(typeof enNode(key), key).toBe('string');
        }
    });
});
