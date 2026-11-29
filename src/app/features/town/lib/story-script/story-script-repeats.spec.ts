import { describe, expect, it } from 'vitest';
import { enNode } from '../../../../../testing/en-pack';
import { STORY_SCRIPT } from './story-script-catalog';
import type { ScriptSection } from './story-script-catalog';
import { ALLOWED_REPEATS, allowedBy, allowsKey, findScriptRepeats, REPEAT_TEXT_MIN_CHARS } from './story-script-repeats';

/**
 * Each scene's lines play once, in their own scene (owner playtest
 * 2026-11-29: the camp welcome's lines were heard after the tutorial
 * family's thanks and again at the story browser's point 10). A repeat
 * the allow-list does not name is fixed in the scene, or listed with its
 * reason in `story-script-repeats.ts`.
 */

const english = (key: string): string | undefined => {
    const node = enNode(key);
    return typeof node === 'string' ? node : undefined;
};

const describeRepeat = (repeat: ReturnType<typeof findScriptRepeats>[number]) =>
    `${repeat.kind} ${repeat.keys.join(' + ')} in ${repeat.scenes.join(', ')}${repeat.text ? ` ("${repeat.text}")` : ''}`;

describe('story script repeats', () => {
    const repeats = findScriptRepeats(STORY_SCRIPT, english);

    it('says no line in two scenes unless the allow-list names it with a reason', () => {
        expect(repeats.filter(repeat => !allowedBy(repeat)).map(describeRepeat)).toEqual([]);
    });

    it('keeps no allow-list entry that matches nothing any more, and every entry gives its reason', () => {
        const keys = repeats.flatMap(repeat => repeat.keys);
        for (const entry of ALLOWED_REPEATS) {
            expect(entry.reason.trim().length, entry.keys.join(', ')).toBeGreaterThan(20);
            for (const pattern of entry.keys) {
                expect(keys.some(key => allowsKey({ keys: [pattern], reason: '' }, key)), pattern).toBe(true);
            }
        }
    });

    it("says the camp welcome in one scene, the plot's own, and no other scene says its English", () => {
        const welcome = ['story.home.arrival.1', 'story.home.arrival.2', 'story.home.arrival.3', 'story.home.arrival.4'];
        const scenes = STORY_SCRIPT.flatMap(section => section.scenes)
            .filter(scene => JSON.stringify(scene.entries).includes('story.home.arrival.'))
            .map(scene => scene.id);
        expect(scenes).toEqual(['home-arrival']);
        expect(repeats.filter(repeat => repeat.keys.some(key => welcome.includes(key)))).toEqual([]);
    });

    it('catches a line said by two scenes, by its key or by its English copied under a new key', () => {
        const luxury = english('story.home.arrival.1')!;
        expect(luxury.length).toBeGreaterThan(REPEAT_TEXT_MIN_CHARS);
        const sections: ScriptSection[] = [{
            id: 's',
            title: 'S',
            scenes: [
                { id: 'thanks', title: 'T', where: 'w', entries: [{ speaker: 'partner', key: 'story.home.arrival.1' }, { speaker: 'partner', key: 'story.copy.luxury' }] },
                { id: 'welcome', title: 'W', where: 'w', entries: [{ speaker: 'partner', key: 'story.home.arrival.1' }, { speaker: 'hero', key: 'story.short' }] },
                { id: 'later', title: 'L', where: 'w', entries: [{ speaker: 'hero', key: 'story.short.again' }] },
            ],
        }];
        const text = (key: string) =>
            key === 'story.copy.luxury' ? luxury : key.startsWith('story.short') ? 'Thank you!' : english(key);
        const found = findScriptRepeats(sections, text);
        expect(found).toEqual([
            { kind: 'key', keys: ['story.home.arrival.1'], scenes: ['thanks', 'welcome'] },
            { kind: 'text', keys: ['story.home.arrival.1', 'story.copy.luxury'], scenes: ['thanks', 'welcome'], text: luxury },
        ]);
        // Neither is on the shipped allow-list; a short line may recur.
        expect(found.filter(repeat => allowedBy(repeat))).toEqual([]);
        // The same key twice in ONE scene is that scene's business, not a repeat.
        const once = findScriptRepeats([{ ...sections[0], scenes: [sections[0].scenes[0]] }], text);
        expect(once).toEqual([]);
    });
});
