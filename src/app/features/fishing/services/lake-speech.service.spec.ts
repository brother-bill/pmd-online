import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getEmoteDef } from '../../../shared/config/emotes/emote-registry';
import { AppEvents, EventBus } from '../../../shared/events';
import { SheetImageService } from '../../../shared/lib/sprites/sheet-image.service';
import { SpriteManifestService } from '../../../shared/lib/sprites/sprite-manifest.service';
import { chatBubbleLifetimeMs } from '../../multiplayer/lib/chat/chat-bubbles';
import { EmotePreviewArtService } from '../../multiplayer/ui/emote-preview/emote-preview-art.service';
import type { PierAngler, PierPeer } from '../lib/pier/pier-anglers';
import { LakeSpeechService } from './lake-speech.service';
import { PierService } from './pier.service';

/** What is said on the shared pier (doc 108 §4): the town's chat events, kept and timed for the lake. */

const angler = (arrival: number, peer: Partial<PierPeer> = {}, party = false): PierAngler => ({
    arrival, party, phase: 'rest', held: null, heldUntil: 0, place: null,
    peer: { peerId: `w${arrival}`, name: `Team ${arrival}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, ...peer },
});
const DANCE = getEmoteDef('anim.dance')!;
const FACE = getEmoteDef('portrait.happy')!;
const MARK = getEmoteDef('emoji.heart') ?? getEmoteDef('emoji.happy')!;

function setup(options: { animations?: readonly string[]; reduced?: boolean; portrait?: string | null; canLoad?: boolean } = {}) {
    const anglers = signal<readonly PierAngler[]>([angler(0), angler(1)]);
    const reduceMotion = signal(options.reduced ?? false);
    const portraitUrl = vi.fn(async (_who: unknown, _emotion: string) => (options.portrait === undefined ? 'face.png' : options.portrait));
    const animations = Object.fromEntries((options.animations ?? ['Idle', 'Dance']).map(name => [name, {}]));
    TestBed.configureTestingModule({
        providers: [
            LakeSpeechService,
            { provide: PierService, useValue: { anglers } },
            { provide: UiSettingsService, useValue: { reduceMotion } },
            { provide: SpriteManifestService, useValue: { get: async () => ({ default_variant: '0000', variants: { '0000': { metadata: { id: '0000', name: 'Normal', path: '0000' }, animations } } }) } },
            { provide: EmotePreviewArtService, useValue: { portraitUrl } },
            { provide: SheetImageService, useValue: { load: async () => ({}) } },
        ],
    });
    const speech = TestBed.inject(LakeSpeechService);
    const body = {
        playNamed: vi.fn(), setIdle: vi.fn(), playEmote: vi.fn(), endEmote: vi.fn(),
        hasAnimation: () => false,
        preloadAnimations: vi.fn(async () => undefined),
    };
    if (options.canLoad ?? true) body.preloadAnimations.mockImplementation(async () => void (body.hasAnimation = () => true));
    const driver = vi.fn((_id: string) => body);
    speech.playOn(driver);
    const line = (speakerId: string, text: string) => EventBus.emit(AppEvents.CHAT_BUBBLE, { speakerId, text });
    const emote = async (speakerId: string, emoteId: string, announce = `${speakerId} emotes`) => {
        EventBus.emit(AppEvents.CHAT_BUBBLE, { speakerId, text: 'Name', emoteId, announce });
        await vi.advanceTimersByTimeAsync(0);
    };
    return { speech, anglers, body, driver, line, emote, portraitUrl, said: () => speech.said().map(({ text }) => text) };
}

describe('LakeSpeechService', () => {
    const balance = BALANCE as { sharedPier: boolean };
    const shipped = balance.sharedPier;
    beforeEach(() => {
        vi.useFakeTimers();
        balance.sharedPier = true;
    });
    afterEach(() => {
        balance.sharedPier = shipped;
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('bubbles a line over its angler for as long as in town, the newest in place of the last', async () => {
        const h = setup();
        h.line('w1', 'Hello there');
        expect([...h.speech.bubbles()]).toEqual([['1', { text: 'Hello there' }]]);
        expect(h.speech.speaking().has(1)).toBe(true);
        await vi.advanceTimersByTimeAsync(chatBubbleLifetimeMs('Hello there') - 1);
        h.line('w1', 'Again');
        await vi.advanceTimersByTimeAsync(1);
        expect(h.speech.bubbles().get('1')).toEqual({ text: 'Again' });
        await vi.advanceTimersByTimeAsync(chatBubbleLifetimeMs('Again') - 1);
        expect(h.speech.bubbles().size).toBe(0);
        expect(h.speech.speaking().has(1)).toBe(false);
    });

    it('leaves a line to the chat to say out loud, and says an emote once', async () => {
        const h = setup();
        h.line('w1', 'Hello');
        expect(h.said()).toEqual([]);
        await h.emote('w1', MARK.id, 'Team 1 cheers');
        expect(h.said()).toEqual(['Team 1 cheers']);
        const [first] = h.speech.said();
        await h.emote('w1', MARK.id, 'Team 1 cheers');
        expect(h.said()).toEqual(['Team 1 cheers']);
        expect(h.speech.said()[0].id).not.toBe(first.id);
    });

    it('shows an emote sent unsaid, without its words', () => {
        const h = setup();
        const sent = h.speech.unsaid(() => {
            EventBus.emit(AppEvents.CHAT_BUBBLE, { speakerId: 'self', text: 'Happy', emoteId: MARK.id, announce: 'You: Happy' });
            return true;
        });
        expect([sent, h.speech.bubbles().get('self'), h.said()]).toEqual([true, { text: MARK.glyph }, []]);
    });

    it('shows and says nothing from somebody who is not on the pier, or no longer', async () => {
        const h = setup();
        h.line('walker', 'Hi');
        await h.emote('walker', MARK.id);
        h.anglers.set([angler(0)]);
        h.line('w1', 'Muted by now');
        await h.emote('w1', DANCE.id);
        expect([h.speech.bubbles().size, h.said(), h.driver.mock.calls.length]).toEqual([0, [], 0]);
    });

    it('knows a party-mate by their id in the world too, and you as yourself', () => {
        const h = setup();
        h.anglers.set([angler(4, { peerId: 'party-eve', wid: 'w-eve' }, true)]);
        h.line('w-eve', 'From the world');
        h.line('self', 'Mine');
        expect([...h.speech.bubbles().keys()]).toEqual(['4', 'self']);
    });

    it('plays an emote’s animation on the angler, on repeat for one that loops', async () => {
        const h = setup();
        await h.emote('w0', DANCE.id);
        expect(h.driver).toHaveBeenCalledWith('0');
        expect(h.body.preloadAnimations).toHaveBeenCalledWith(['Dance']);
        expect(h.body.playEmote).toHaveBeenCalledExactlyOnceWith('Dance', expect.anything(), 'until-moved');
        // No bubble for it, and the angler still counts as having spoken.
        expect(h.speech.bubbles().size).toBe(0);
        expect(h.speech.speaking().has(0)).toBe(true);
        await vi.advanceTimersByTimeAsync(BALANCE.emoteBubbleMs);
        expect(h.speech.speaking().has(0)).toBe(false);
        expect(h.body.endEmote).not.toHaveBeenCalled();
    });

    it('plays your own on you', async () => {
        const h = setup();
        h.speech.setSelf({ species: 'Eevee' });
        await h.emote('self', DANCE.id);
        expect(h.driver).toHaveBeenCalledWith('self');
        expect(h.body.playEmote).toHaveBeenCalledOnce();
    });

    it('under reduced motion ends every animation shortly, a looping one too', async () => {
        const h = setup({ reduced: true });
        await h.emote('w0', DANCE.id);
        expect(h.body.playEmote).toHaveBeenCalledExactlyOnceWith('Dance', expect.anything(), BALANCE.emoteAnimReducedMs);
        await vi.advanceTimersByTimeAsync(BALANCE.emoteAnimReducedMs);
        expect(h.body.endEmote).toHaveBeenCalledOnce();
    });

    it.each([
        ['a sprite with nothing of the chain but standing', { animations: ['Idle'] }],
        ['a sheet that does not load', { canLoad: false }],
    ])('shows the glyph for %s', async (_, options) => {
        const h = setup(options);
        await h.emote('w0', DANCE.id);
        expect(h.body.playEmote).not.toHaveBeenCalled();
        expect(h.speech.bubbles().get('0')).toEqual({ text: DANCE.glyph });
    });

    it('shows the speaker’s own face, in their coat, or the glyph without one', async () => {
        const h = setup();
        h.anglers.set([angler(0, { species: 'Bulbasaur', shiny: 1, lk: 1 })]);
        await h.emote('w0', FACE.id);
        expect(h.portraitUrl).toHaveBeenCalledWith(expect.objectContaining({ species: 'Bulbasaur', shiny: true, look: 1 }), FACE.portrait!.emotion);
        expect(h.speech.bubbles().get('0')).toEqual({ text: 'Name', face: 'face.png' });
        await vi.advanceTimersByTimeAsync(BALANCE.emoteBubbleMs);
        expect(h.speech.bubbles().size).toBe(0);
        TestBed.resetTestingModule();
        const none = setup({ portrait: null });
        await none.emote('w0', FACE.id);
        expect(none.speech.bubbles().get('0')).toEqual({ text: FACE.glyph });
    });

    it('hears nothing with the switch off, and nothing once the lake is gone', () => {
        balance.sharedPier = false;
        const off = setup();
        off.line('w0', 'Hi');
        expect(off.speech.bubbles().size).toBe(0);
        TestBed.resetTestingModule();
        balance.sharedPier = true;
        const before = EventBus.listenerCount(AppEvents.CHAT_BUBBLE);
        setup();
        expect(EventBus.listenerCount(AppEvents.CHAT_BUBBLE)).toBe(before + 1);
        TestBed.resetTestingModule();
        expect(EventBus.listenerCount(AppEvents.CHAT_BUBBLE)).toBe(before);
    });
});
