import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, NEVER } from 'rxjs';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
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

function setup(beats?: PlayedBeats, sendEmote: (emoteId: string) => boolean = () => true, state: FakeSave = { settings: {}, roster: [] }) {
    const save = {
        getProfile: async () => ({ id: 'main', settings: state.settings }),
        profileChanges: () => NEVER,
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
    const chat = { chatEnabled: signal(true), emoteWheelOpen: signal(false), sendEmote };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TownRecordsService, useValue: records },
            { provide: ChatService, useValue: chat },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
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

    it('waits for the dex before it settles an old save, and forgets no face meanwhile', async () => {
        const state: FakeSave = { settings: { emotesOwned: 'portrait.happy' }, roster: [PIKACHU], leader: PIKACHU };
        const emotes = setup(undefined, undefined, state);
        let arrive = (): void => undefined;
        emotes.loadDex = () => new Promise<void>(resolve => { arrive = resolve; });
        const refreshed = emotes.refresh();
        await settle();
        await settle();
        expect(state.settings).toEqual({ emotesOwned: 'portrait.happy' });
        expect(emotes.isOwned('portrait.happy')).toBe(true);
        arrive();
        await refreshed;
        expect(state.settings['emoteFacesSettled']).toBe(true);
        expect(emotes.isOwned('portrait.happy', PIKACHU)).toBe(true);
    });

    it('keeps every face an old save bought, for everyone on its roster, and asks a newcomer to buy its own', async () => {
        const state: FakeSave = {
            settings: { emotesOwned: 'anim.nod,portrait.happy', emoteSlots: 'portrait.happy,anim.nod' },
            roster: [PIKACHU, EEVEE],
            leader: PIKACHU,
        };
        const emotes = setup(undefined, undefined, state);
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
        const emotes = setup(undefined, undefined, state);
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
        const emotes = setup(undefined, undefined, state);
        await emotes.refresh();
        await emotes.grantPurchase('anim.nod');
        await emotes.refresh();
        expect(String(state.settings['emotesOwned']).split(',')).toEqual(expect.arrayContaining(['anim.nod', 'portrait.happy']));
        expect(emotes.isOwned('portrait.happy', PIKACHU)).toBe(true);
        expect(emotes.isOwned('anim.nod', EEVEE)).toBe(true);
    });

    it('asks for the face of the Pokémon the town draws, not the leader behind it', async () => {
        const state: FakeSave = { settings: {}, roster: [PIKACHU, EEVEE], leader: PIKACHU, look: EEVEE };
        const emotes = setup(undefined, undefined, state);
        await emotes.refresh();
        await emotes.grantPurchase('portrait.happy', PIKACHU);
        await emotes.syncSpeaker();
        expect(emotes.play('portrait.happy')).toBe(false);
    });

    it('an earned face stays everyone’s', async () => {
        const emotes = setup(undefined, undefined, { settings: { emotesOwned: 'portrait.joyous' }, roster: [PIKACHU], leader: EEVEE });
        await emotes.refresh();
        await emotes.syncSpeaker();
        expect(emotes.play('portrait.joyous')).toBe(true);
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


/**
 * A save whose profile really holds settings, with the stream
 * `SaveService.profileChanges` gives: the profile now, then after every
 * write. `restore` swaps the profile the way a cloud import does, behind the
 * service's back; `silently` changes it with no stream emission at all.
 */
function storedSave(settings: Record<string, string> = {}) {
    let profile = { id: 'main', settings: { ...settings } } as unknown as PmdProfile;
    const profile$ = new BehaviorSubject<PmdProfile>(profile);
    const records = {
        dojo: vi.fn(async () => ({ belts: [] as string[] })),
        getFishing: vi.fn(async () => ({ prizesOwned: [] as string[] })),
        garden: vi.fn(async () => ({ wild: [] as string[] })),
    };
    let getProfileGate: Promise<void> | null = null;
    const save = {
        getProfile: async () => {
            const read = profile;
            if (getProfileGate) await getProfileGate;
            return read;
        },
        profileChanges: () => profile$,
        mutateProfile: async <T>(mutate: (current: PmdProfile) => { patch: Partial<PmdProfile>; result: T }) => {
            const { patch, result } = mutate(profile);
            if (Object.keys(patch).length > 0) {
                profile = { ...profile, ...patch };
                profile$.next(profile);
            }
            return result;
        },
    };
    const chat = { chatEnabled: signal(true), emoteWheelOpen: signal(false), sendEmote: () => true };
    TestBed.configureTestingModule({
        providers: [
            { provide: SaveService, useValue: save },
            { provide: TownRecordsService, useValue: records },
            { provide: ChatService, useValue: chat },
            { provide: CrashReportService, useValue: { reportRejection: () => () => undefined } },
        ],
    });
    return {
        emotes: TestBed.inject(EmoteService),
        records,
        settings: () => profile.settings as Record<string, string>,
        restore(next: Record<string, string>) {
            profile = { ...profile, settings: { ...next } };
            profile$.next(profile);
        },
        silently(next: Record<string, string>) {
            profile = { ...profile, settings: { ...next } };
        },
        /** Hold every `getProfile` read (taken now) until the returned call. */
        holdProfileReads(): () => void {
            let release!: () => void;
            getProfileGate = new Promise<void>(resolve => (release = resolve));
            return () => {
                getProfileGate = null;
                release();
            };
        },
    };
}

/**
 * In-game report (2026-12-18): the nap emote, bought at Sudowoodo's, left the
 * shelf but was on neither the wheel nor the Arrange list. The shelf and the
 * wheel read one `owned` signal, so the purchase was in it and then fell out
 * of it: a re-derive that dropped it, from a copy of the settings the service
 * never brought up to date.
 */
describe('EmoteService — a purchase stays owned (in-game report 2026-12-18)', () => {
    it('lands on the first free spoke and in the Arrange list, and on disk', async () => {
        const { emotes, settings } = storedSave();
        await emotes.refresh();
        await emotes.grantPurchase('anim.nap');
        expect(emotes.isOwned('anim.nap')).toBe(true);
        expect(emotes.slots()).toContain('anim.nap');
        expect(emotes.ownedDefs().map(def => def.id)).toContain('anim.nap');
        expect(settings()['emotesOwned'].split(',')).toContain('anim.nap');
        expect(settings()['emoteSlots'].split(',')).toContain('anim.nap');
    });

    it('a record read that fails costs that record, never what was bought', async () => {
        const { emotes, records } = storedSave({ emotesOwned: 'anim.nap' });
        await emotes.refresh();
        expect(emotes.isOwned('anim.nap')).toBe(true);

        records.dojo.mockRejectedValueOnce(new Error('town records closed'));
        await emotes.refresh();
        expect(emotes.isOwned('anim.nap')).toBe(true);
        expect(emotes.ownedDefs().map(def => def.id)).toContain('anim.nap');
    });

    it('a failed read keeps what that record last said (a belt stays earned)', async () => {
        const { emotes, records } = storedSave();
        records.dojo.mockResolvedValue({ belts: ['yellow'] });
        await emotes.refresh();
        expect(emotes.isOwned('emoji.shock')).toBe(true);

        records.dojo.mockRejectedValue(new Error('closed'));
        await emotes.refresh();
        expect(emotes.isOwned('emoji.shock')).toBe(true);
    });

    it('a refresh whose profile read started before the purchase cannot take it back', async () => {
        const save = storedSave();
        await save.emotes.refresh();
        const release = save.holdProfileReads();
        const stale = save.emotes.refresh();
        await save.emotes.grantPurchase('anim.nap');
        release();
        await stale;
        expect(save.emotes.isOwned('anim.nap')).toBe(true);
        expect(save.emotes.slots()).toContain('anim.nap');
    });

    it('follows a cloud restore: what the restored save bought is owned without a reload', async () => {
        const save = storedSave();
        await save.emotes.refresh();
        expect(save.emotes.isOwned('anim.nap')).toBe(false);

        save.restore({ emotesOwned: 'anim.nap,emoji.star', emoteSlots: 'anim.nap,,,,,,,' });
        expect(save.emotes.isOwned('anim.nap')).toBe(true);
        expect(save.emotes.isOwned('emoji.star')).toBe(true);
        expect(save.emotes.slots()[0]).toBe('anim.nap');
    });

    it('buys against what is STORED, so an older copy never writes over a restored purchase', async () => {
        const save = storedSave();
        await save.emotes.refresh();
        // A purchase the service has not heard of (another device's, brought
        // by an import the stream has not delivered yet).
        save.silently({ emotesOwned: 'emoji.star' });

        await save.emotes.grantPurchase('anim.nap');
        const bought = save.settings()['emotesOwned'].split(',');
        expect(bought).toContain('emoji.star');
        expect(bought).toContain('anim.nap');
        expect(save.emotes.isOwned('emoji.star')).toBe(true);
        expect(save.emotes.isOwned('anim.nap')).toBe(true);
    });

    it('a full wheel keeps its spokes, and the purchase is still in the Arrange list', async () => {
        const full = 'emoji.heart,emoji.sparkle,emoji.note,emoji.happy,emoji.question,anim.pose,emoji.star,emoji.gift';
        const save = storedSave({ emotesOwned: 'emoji.star,emoji.gift', emoteSlots: full });
        await save.emotes.refresh();
        await save.emotes.grantPurchase('anim.nap');
        expect(save.emotes.slots().join(',')).toBe(full);
        expect(save.emotes.ownedDefs().map(def => def.id)).toContain('anim.nap');
    });

    it('an arranged slot holds in memory and on disk', async () => {
        const save = storedSave();
        await save.emotes.refresh();
        await save.emotes.setSlot(7, 'emoji.heart');
        expect(save.emotes.slots()[7]).toBe('emoji.heart');
        expect(save.settings()['emoteSlots'].split(',')[7]).toBe('emoji.heart');
    });

    it('a purchase whose write fails still holds for the session', async () => {
        const save = storedSave();
        await save.emotes.refresh();
        const saveService = TestBed.inject(SaveService) as unknown as { mutateProfile: () => Promise<never> };
        saveService.mutateProfile = () => Promise.reject(new Error('disk full'));
        await save.emotes.grantPurchase('anim.nap');
        expect(save.emotes.isOwned('anim.nap')).toBe(true);
        expect(save.emotes.slots()).toContain('anim.nap');
    });
});
