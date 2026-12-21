import { BATTLE_SFX_KEYS } from '../../../shared/config/battle-sfx-keys';
import { STORY_SFX, TOWN_BELL_SFX, storySfxCue, storySfxKey, type StorySfxId, type StorySfxRow } from './story-sound.config';

/**
 * The story's one-shots for Acts 3 and 4 (ticket #6495): a row plays its
 * own file once shipped, its stand-in until then, or nothing, and never asks
 * the CDN for a key it does not carry. Every row shipped on 2026-12-20.
 */
describe('story sound (ticket #6495)', () => {
    const ids = Object.keys(STORY_SFX) as StorySfxId[];

    it('a row\'s sound is its own once shipped, else its stand-in, else silence', () => {
        const rows: Record<StorySfxId, StorySfxRow> = { ...STORY_SFX };
        rows.bell = { ...STORY_SFX.bell, shipped: false, standIn: TOWN_BELL_SFX };
        rows.maskClack = { ...STORY_SFX.maskClack, shipped: false };
        expect(storySfxKey('bell', rows)).toBe(TOWN_BELL_SFX);
        expect(storySfxKey('maskClack', rows)).toBeNull();
        expect(storySfxCue('maskClack', rows)).toEqual([]);
        expect(storySfxKey('bell')).toBe('EVT_Story_Bell');
        expect(storySfxCue('nameReturned')).toEqual([{ sfx: 'EVT_Name_Returned' }]);
    });

    it('everything that can play today is on the CDN: every shipped key and every stand-in is a known battle key', () => {
        for (const id of ids) {
            const key = storySfxKey(id);
            if (key !== null) expect(BATTLE_SFX_KEYS, id).toContain(key);
        }
    });

    it('every sound is shipped under its own key in the cue rip\'s shape, and plays exactly that key', () => {
        const keys = ids.map(id => STORY_SFX[id].key);
        expect(new Set(keys).size).toBe(keys.length);
        expect(keys.sort()).toEqual([
            'EVT_Crossing_Kitchen',
            'EVT_Lamp_Catch',
            'EVT_Mask_Clack',
            'EVT_Name_Returned',
            'EVT_Rising_Rush',
            'EVT_Story_Bell',
        ]);
        for (const id of ids) {
            const row: StorySfxRow = STORY_SFX[id];
            expect(row.shipped, id).toBe(true);
            expect(row.standIn, id).toBeUndefined();
            expect(row.key, id).toMatch(/^EVT_[A-Z][A-Za-z_]+$/);
            expect(storySfxKey(id), id).toBe(row.key);
        }
    });

    it('THE bell is not the town\'s bells: the town keeps the assembly bell, and only THE bell rings its own', () => {
        expect(STORY_SFX.bell.key).not.toBe(TOWN_BELL_SFX);
        expect(BATTLE_SFX_KEYS).toContain(TOWN_BELL_SFX);
        // The name stinger is its own sound, never the bell (doc 71 A4-7a).
        expect(storySfxKey('nameReturned')).not.toBe(storySfxKey('bell'));
        expect(STORY_SFX.nameReturned.key).not.toBe(STORY_SFX.bell.key);
    });
});
