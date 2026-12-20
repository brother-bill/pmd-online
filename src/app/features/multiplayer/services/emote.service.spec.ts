import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SaveService } from '../../../core/services/save/save.service';
import { PLAYED_BEATS, type PlayedBeats } from '../../../core/services/story/played-beats';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { starterEmoteIds } from '../../../shared/config/emotes/emote-registry';
import { ChatService } from './chat.service';
import { EmoteService } from './emote.service';

/**
 * `EmoteService`'s story ladder (doc 71 §15 item 9): the little dance is
 * owned once the save has played the second Lantern Festival, read through
 * `PLAYED_BEATS` (multiplayer may not import the story feature), and the
 * wheel learns it the moment the beat is written, not on the next boot.
 */
function setup(beats?: PlayedBeats, sendEmote: (emoteId: string) => boolean = () => true) {
    const save = {
        getProfile: async () => ({ id: 'main', settings: {} }),
        mutateProfile: async () => null,
    };
    const records = {
        dojo: async () => ({ belts: [] }),
        getFishing: async () => ({ prizesOwned: [] }),
        garden: async () => ({ wild: [] }),
    };
    const chat = { chatEnabled: signal(true), emoteWheelOpen: signal(false), sendEmote };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TownRecordsService, useValue: records },
            { provide: ChatService, useValue: chat },
            ...(beats ? [{ provide: PLAYED_BEATS, useValue: beats }] : []),
        ],
    });
    return TestBed.inject(EmoteService);
}

/** Let `refresh`'s reads settle. */
async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('EmoteService — the story ladder (doc 71 §15 item 9)', () => {
    it('owns the little dance once the second Lantern Festival has played', async () => {
        const emotes = setup({ hasBeat: async beat => beat === 'act4.festival' });
        await emotes.refresh();
        expect(emotes.isOwned('anim.little-dance')).toBe(true);
        expect(emotes.play('anim.little-dance')).toBe(true);
    });

    it('does not own it before then, and with no story behind it (the seam default)', async () => {
        const before = setup({ hasBeat: async () => false });
        await before.refresh();
        expect(before.isOwned('anim.little-dance')).toBe(false);
        expect(before.play('anim.little-dance')).toBe(false);

        TestBed.resetTestingModule();
        const bare = setup();
        await bare.refresh();
        expect(bare.isOwned('anim.little-dance')).toBe(false);
        expect(bare.isOwned('anim.pose')).toBe(true);
    });

    it('a beat that cannot be read costs that emote, never the whole wheel', async () => {
        const emotes = setup({ hasBeat: () => Promise.reject(new Error('closed')) });
        await emotes.refresh();
        expect([...emotes.owned()].sort()).toEqual([...starterEmoteIds()].sort());
    });

    it('re-derives the moment a beat is written: the festival ends, the dance is on the wheel', async () => {
        const played = new Set<string>();
        const revision = signal(0);
        const emotes = setup({ hasBeat: async beat => played.has(beat), revision });
        TestBed.tick();
        await settle();
        expect(emotes.isOwned('anim.little-dance')).toBe(false);

        played.add('act4.festival');
        revision.update(n => n + 1);
        TestBed.tick();
        await settle();
        expect(emotes.isOwned('anim.little-dance')).toBe(true);
        expect(emotes.ownedDefs().map(def => def.id)).toContain('anim.little-dance');
    });
});

/**
 * The emotes a body does by itself (`idle-emotes.ts`, owner 2026-12-19): the
 * wheel's own send, bought or not, and nothing owned or slotted because of it.
 */
describe('EmoteService — natural emotes (the spin and the nap)', () => {
    it('sends through ChatService.sendEmote, the wheel\'s path, without owning the row', async () => {
        const sent: string[] = [];
        const emotes = setup(undefined, id => (sent.push(id), true));
        await emotes.refresh();
        expect(emotes.isOwned('anim.spin')).toBe(false);
        expect(emotes.play('anim.spin')).toBe(false);
        expect(sent).toEqual([]);

        expect(emotes.playNatural('anim.spin')).toBe(true);
        expect(emotes.playNatural('anim.nap')).toBe(true);
        expect(sent).toEqual(['anim.spin', 'anim.nap']);
    });

    it('adds nothing to what is owned or to the wheel', async () => {
        const emotes = setup();
        await emotes.refresh();
        const owned = [...emotes.owned()];
        const slots = [...emotes.slots()];
        emotes.playNatural('anim.nap');
        expect([...emotes.owned()]).toEqual(owned);
        expect([...emotes.slots()]).toEqual(slots);
    });

    it('refuses an id the registry does not know, and reports the throttle\'s refusal', async () => {
        const emotes = setup(undefined, () => false);
        await emotes.refresh();
        expect(emotes.playNatural('anim.no-such-row')).toBe(false);
        expect(emotes.playNatural('anim.spin')).toBe(false);
    });
});
