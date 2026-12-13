import { BATTLE_SFX_KEYS } from '../../../shared/config/battle-sfx-keys';
import { STORY_SFX, TOWN_BELL_SFX, storySfxCue, storySfxKey, type StorySfxId, type StorySfxRow } from './story-sound.config';

/**
 * The story's one-shots for Acts 3 and 4 (ticket #6495): a row plays its
 * own file once shipped, its stand-in until then, or nothing, and never asks
 * the CDN for a key it does not carry.
 */
describe('story sound (ticket #6495)', () => {
    const ids = Object.keys(STORY_SFX) as StorySfxId[];

    it('a row\'s sound is its own once shipped, else its stand-in, else silence', () => {
        const rows: Record<StorySfxId, StorySfxRow> = { ...STORY_SFX };
        rows.bell = { ...STORY_SFX.bell, shipped: true };
        expect(storySfxKey('bell', rows)).toBe('EVT_Story_Bell');
        expect(storySfxKey('bell')).toBe(TOWN_BELL_SFX);
        expect(storySfxKey('maskClack')).toBeNull();
        expect(storySfxCue('maskClack')).toEqual([]);
        expect(storySfxCue('nameReturned')).toEqual([{ sfx: '_UNK_DUN_Twinkle' }]);
    });

    it('everything that can play today is on the CDN: every shipped key and every stand-in is a known battle key', () => {
        for (const id of ids) {
            const key = storySfxKey(id);
            if (key !== null) expect(BATTLE_SFX_KEYS, id).toContain(key);
        }
    });

    it('none of the new sounds is generated yet, and each has its own key in the cue rip\'s shape', () => {
        const keys = ids.map(id => STORY_SFX[id].key);
        expect(new Set(keys).size).toBe(keys.length);
        for (const id of ids) {
            expect(STORY_SFX[id].shipped, id).toBe(false);
            expect(STORY_SFX[id].key, id).toMatch(/^EVT_[A-Z][A-Za-z_]+$/);
            // Not a key the rip already has: an upload never replaces a stand-in in use elsewhere.
            expect(BATTLE_SFX_KEYS, id).not.toContain(STORY_SFX[id].key);
        }
    });

    it('THE bell is not the town\'s bells: the stand-in is shared until the sourced ring ships, and then only THE bell changes', () => {
        expect(STORY_SFX.bell.standIn).toBe(TOWN_BELL_SFX);
        expect(STORY_SFX.bell.key).not.toBe(TOWN_BELL_SFX);
        // The name stinger is its own sound, never the bell (doc 71 A4-7a).
        expect(storySfxKey('nameReturned')).not.toBe(storySfxKey('bell'));
        expect(STORY_SFX.nameReturned.key).not.toBe(STORY_SFX.bell.key);
    });
});
