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
interface Pokemon { species: string; shiny?: boolean }
interface FakeSave {
    settings: Record<string, string | number | boolean>;
    roster: Pokemon[];
    leader?: Pokemon;
    look?: Pokemon;
}

function setup(beats?: PlayedBeats, state: FakeSave = { settings: {}, roster: [] }) {
    const save = {
        getProfile: async () => ({ id: 'main', settings: state.settings }),
        getRoster: async () => state.roster,
        getTownLook: async () => ({ leader: state.leader, look: state.look ?? state.leader }),
        mutateProfile: async (mutate: (current: object) => { patch: { settings?: FakeSave['settings'] }; result: unknown }) => {
            const { patch, result } = mutate({ settings: state.settings });
            if (patch.settings) state.settings = patch.settings;
            return result;
        },
    };
    const records = {
        dojo: async () => ({ belts: [] }),
        getFishing: async () => ({ prizesOwned: [] }),
        garden: async () => ({ wild: [] }),
    };
    const chat = { chatEnabled: signal(true), emoteWheelOpen: signal(false), sendEmote: () => true };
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

describe('EmoteService — faces are bought per Pokémon (owner, 2026-12-21)', () => {
    const PIKACHU = { species: 'Pikachu' };
    const EEVEE = { species: 'Eevee' };

    it('keeps every face an old save bought, for everyone on its roster, and asks a newcomer to buy its own', async () => {
        const state: FakeSave = {
            settings: { emotesOwned: 'anim.nod,portrait.happy', emoteSlots: 'portrait.happy,anim.nod' },
            roster: [PIKACHU, EEVEE],
            leader: PIKACHU,
        };
        const emotes = setup(undefined, state);
        await emotes.refresh();
        await emotes.syncSpeaker();
        expect(emotes.isOwned('portrait.happy', PIKACHU)).toBe(true);
        expect(emotes.isOwned('portrait.happy', { ...EEVEE, shiny: true })).toBe(true);
        expect(emotes.play('portrait.happy')).toBe(true);

        // Snorlax joins after the change, and leads.
        state.roster.push({ species: 'Snorlax' });
        state.leader = { species: 'Snorlax' };
        await emotes.refresh();
        await emotes.syncSpeaker();
        expect(emotes.isOwned('portrait.happy', state.leader)).toBe(false);
        expect(emotes.ownedBy(state.leader).has('anim.nod')).toBe(true);
        expect(emotes.play('portrait.happy')).toBe(false);
        expect(emotes.speakerName()).toBe('Snorlax');
        // The wheel still holds it, for when Pikachu leads again.
        expect(emotes.slots()[0]).toBe('portrait.happy');
        state.leader = PIKACHU;
        await emotes.syncSpeaker();
        expect(emotes.play('portrait.happy')).toBe(true);
    });

    it('buys a face for one Pokémon, and puts it on the wheel once', async () => {
        const state: FakeSave = { settings: {}, roster: [PIKACHU, EEVEE], leader: PIKACHU };
        const emotes = setup(undefined, state);
        await emotes.refresh();
        await emotes.grantPurchase('portrait.sad', PIKACHU);
        expect(emotes.isOwned('portrait.sad', PIKACHU)).toBe(true);
        expect(emotes.isOwned('portrait.sad', EEVEE)).toBe(false);
        await emotes.grantPurchase('portrait.sad', EEVEE);
        expect(emotes.slots().filter(id => id === 'portrait.sad')).toHaveLength(1);

        // Off the save alone, as the next boot reads it.
        await emotes.refresh();
        expect(emotes.isOwned('portrait.sad', EEVEE)).toBe(true);
        expect(emotes.isOwned('portrait.happy', EEVEE)).toBe(false);
        expect(state.settings['emotesOwned']).toBeUndefined();
    });

    it('buying another emote leaves the faces alone', async () => {
        const state: FakeSave = { settings: { emotesOwned: 'portrait.happy' }, roster: [PIKACHU], leader: PIKACHU };
        const emotes = setup(undefined, state);
        await emotes.refresh();
        await emotes.grantPurchase('anim.nod');
        await emotes.refresh();
        expect(String(state.settings['emotesOwned']).split(',')).toEqual(expect.arrayContaining(['anim.nod', 'portrait.happy']));
        expect(emotes.isOwned('portrait.happy', PIKACHU)).toBe(true);
        expect(emotes.isOwned('anim.nod', EEVEE)).toBe(true);
    });

    it('asks for the face of the Pokémon the town draws, not the leader behind it', async () => {
        const state: FakeSave = { settings: {}, roster: [PIKACHU, EEVEE], leader: PIKACHU, look: EEVEE };
        const emotes = setup(undefined, state);
        await emotes.refresh();
        await emotes.grantPurchase('portrait.happy', PIKACHU);
        await emotes.syncSpeaker();
        expect(emotes.play('portrait.happy')).toBe(false);
    });

    it('an earned face stays everyone’s', async () => {
        const emotes = setup(undefined, { settings: { emotesOwned: 'portrait.joyous' }, roster: [PIKACHU], leader: EEVEE });
        await emotes.refresh();
        await emotes.syncSpeaker();
        expect(emotes.play('portrait.joyous')).toBe(true);
    });
});
