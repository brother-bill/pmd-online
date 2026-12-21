import { emoteBellSfx } from './emote-bell';
import { STORY_KEY_ITEMS, heldKeyItems } from '../../../../shared/config/story-key-items.config';
import { STORY_SFX, TOWN_BELL_SFX, storySfxKey } from '../../../story/config/story-sound.config';

/**
 * Doc 71 §15 item 15: each bell rings when its holder emotes in town. The
 * rows are derived from beats (`heldKeyItems`), so the cases are beat sets.
 */
describe('emoteBellSfx', () => {
    const beatOf = (id: string) => STORY_KEY_ITEMS.find(def => def.id === id)!.grantedBy;
    const farewell = beatOf('partner-bell');
    const post = beatOf('chime-bell');

    it("rings the Partner's bell on the player's own walker once the hero holds it", () => {
        const items = heldKeyItems(new Set([farewell]));
        expect(emoteBellSfx('self', items)).toBe(storySfxKey('bell'));
    });

    it("rings THE bell's own sourced strike, not the town's assembly bell", () => {
        expect(STORY_SFX.bell.shipped).toBe(true);
        expect(emoteBellSfx('self', heldKeyItems(new Set([farewell])))).toBe('EVT_Story_Bell');
        expect(emoteBellSfx('self', heldKeyItems(new Set([farewell])))).not.toBe(TOWN_BELL_SFX);
    });

    it('rings nothing before the hero is given the bell', () => {
        expect(emoteBellSfx('self', heldKeyItems(new Set()))).toBeNull();
        expect(emoteBellSfx('self', heldKeyItems(new Set([beatOf('stellar-lamp')])))).toBeNull();
    });

    it("Chime's bell rings on nobody in town: the Partner has no emote path there", () => {
        const items = heldKeyItems(new Set([post]));
        expect(items.map(item => item.def.id)).toEqual(['chime-bell']);
        for (const speaker of ['self', 'partner', 'peer-1']) expect(emoteBellSfx(speaker, items), speaker).toBeNull();
    });

    it("a peer's ghost never rings, whatever this save holds", () => {
        const items = heldKeyItems(new Set([farewell, post]));
        expect(emoteBellSfx('peer-1', items)).toBeNull();
        expect(emoteBellSfx('self', items)).toBe(storySfxKey('bell'));
    });

    it('rings nothing while the bell sound is silent', () => {
        expect(emoteBellSfx('self', heldKeyItems(new Set([farewell])), null)).toBeNull();
    });
});
