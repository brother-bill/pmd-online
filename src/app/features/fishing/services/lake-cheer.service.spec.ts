import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BALANCE } from '../../../shared/config/balance.config';
import { getEmoteDef } from '../../../shared/config/emotes/emote-registry';
import { ChatService } from '../../multiplayer/services/chat.service';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import { FISHING_3D } from '../config/fishing-3d.config';
import { FISHING_POOLS } from '../config/fishing-pools.generated';
import type { PierPeer } from '../lib/pier/pier-anglers';
import { FishingService, type FishingUiPhase } from './fishing.service';
import { CHEER_EMOTE, LakeCheerService } from './lake-cheer.service';
import { LakeSpeechService } from './lake-speech.service';
import { PondOverlayService } from './pond-overlay.service';

/** The rare catch's line and its cheer (doc 108 §4), over the real `PierService`. */

const [COMMON, RARE, VERY_RARE] = [FISHING_POOLS.common, FISHING_POOLS.rare, FISHING_POOLS.veryRare].map(pool => pool[0].species);
const { cheerOfferMs, cheeredLineMs, rareLineGapMs } = FISHING_3D.pier;

const peer = (peerId: string, fl: number, extra: Partial<PierPeer> = {}): PierPeer => ({
    peerId, name: `Team ${peerId}`, species: 'Pikachu', badge: '', floor: 0, hp: 1, maxHp: 1, x: 0, y: 0, location: 'south', lastSeen: 0, fl, ...extra,
});

function setup() {
    const peers = signal<readonly PierPeer[]>([]);
    const mutes = signal<ReadonlySet<string>>(new Set());
    const phase = signal<FishingUiPhase>('idle');
    const chatEnabled = signal(true);
    const sendEmote = vi.fn((_id: string) => true);
    const unsaid = vi.fn((send: () => boolean) => send());
    TestBed.configureTestingModule({
        providers: [
            LakeCheerService,
            { provide: PondOverlayService, useValue: { isOpen: signal(true) } },
            { provide: FishingService, useValue: { phase } },
            { provide: LakeSpeechService, useValue: { unsaid } },
            { provide: ChatService, useValue: { mutesKey: mutes, isMuted: (name: string) => mutes().has(name), chatEnabled, sendEmote } },
            {
                provide: PartySessionService,
                useValue: {
                    selfId: 'me',
                    townPeersKey: () => peers(),
                    townPeersIn: () => peers(),
                    isPartyPeer: () => false,
                },
            },
        ],
    });
    const cheers = TestBed.inject(LakeCheerService);
    const see = (...now: PierPeer[]) => {
        peers.set(now);
        TestBed.tick();
    };
    /** Ann reels, then lands this. */
    const land = (species: string, fcs = 0) => {
        see(peer('ann', 4));
        see(peer('ann', 5, { fc: species, fcs }));
    };
    const pass = (ms: number) => {
        vi.advanceTimersByTime(ms);
        TestBed.tick();
    };
    const to = (next: FishingUiPhase) => {
        phase.set(next);
        TestBed.tick();
    };
    const words = () => cheers.line()?.key.split('.').at(-1) ?? null;
    TestBed.tick();
    return { cheers, mutes, chatEnabled, sendEmote, unsaid, see, land, pass, to, words };
}

describe('LakeCheerService', () => {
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

    it.each([
        ['a rare', RARE, 0, 'rareCatch'],
        ['a very rare', VERY_RARE, 0, 'rareCatch'],
        ['a shiny common', COMMON, 1, 'shinyCatch'],
        ['a shiny rare', RARE, 1, 'shinyCatch'],
    ])('says %s one, and offers a cheer', (_, species, shiny, key) => {
        const h = setup();
        h.land(species, shiny);
        expect(h.cheers.line()).toMatchObject({ key: `story.fishing.ui.pier.${key}`, params: { name: 'Team ann', species } });
        expect(h.cheers.offered()).toBe(true);
    });

    it('says nothing for a common one, or an item', () => {
        const h = setup();
        h.land(COMMON);
        expect([h.words(), h.cheers.offered()]).toEqual([null, false]);
        h.land('');
        expect([h.words(), h.cheers.offered(), h.cheers.cheer()]).toEqual([null, false, null]);
        expect(h.sendEmote).not.toHaveBeenCalled();
    });

    it('goes after eight seconds, and the next one is a line of its own', () => {
        const h = setup();
        h.land(RARE);
        const first = h.cheers.line()!.id;
        h.pass(cheerOfferMs - 1);
        expect(h.cheers.offered()).toBe(true);
        h.pass(1);
        expect([h.words(), h.cheers.offered()]).toEqual([null, false]);
        expect(vi.getTimerCount()).toBe(0);
        h.pass(rareLineGapMs);
        h.land(RARE);
        expect(h.words()).toBe('rareCatch');
        expect(h.cheers.line()!.id).not.toBe(first);
    });

    it.each<FishingUiPhase>(['bite', 'reel'])('waits out your own %s, however long, and has its eight seconds after it', phase => {
        const h = setup();
        h.to(phase);
        h.land(RARE);
        expect([h.words(), h.cheers.offered(), h.cheers.cheer()]).toEqual([null, false, null]);
        h.pass(cheerOfferMs * 3);
        h.to('landed');
        expect(h.words()).toBe('rareCatch');
        h.pass(cheerOfferMs - 1);
        expect(h.cheers.offered()).toBe(true);
        h.pass(1);
        expect(h.cheers.offered()).toBe(false);
    });

    it('steps aside for a bite that comes while it shows, and comes back whole', () => {
        const h = setup();
        h.land(RARE);
        h.pass(cheerOfferMs - 1);
        h.to('bite');
        expect(h.words()).toBeNull();
        h.pass(cheerOfferMs);
        h.to('missed');
        h.pass(cheerOfferMs - 1);
        expect(h.words()).toBe('rareCatch');
    });

    it('waits for the view\'s own reasons too', () => {
        const h = setup();
        const covered = signal(true);
        h.cheers.waitWhile(covered);
        h.land(RARE);
        expect(h.words()).toBeNull();
        covered.set(false);
        expect(h.words()).toBe('rareCatch');
    });

    it('cheers with the starter emote everybody has, once, unsaid, and says so for a moment', () => {
        const h = setup();
        expect(getEmoteDef(CHEER_EMOTE)?.source.kind).toBe('starter');
        h.land(RARE);
        expect(h.cheers.cheer()?.peer.peerId).toBe('ann');
        TestBed.tick();
        expect(h.sendEmote).toHaveBeenCalledExactlyOnceWith(CHEER_EMOTE);
        expect(h.unsaid).toHaveBeenCalledOnce();
        expect(h.cheers.line()).toMatchObject({ key: 'story.fishing.ui.pier.cheered', params: { name: 'Team ann' } });
        expect([h.cheers.offered(), h.cheers.cheer()]).toEqual([false, null]);
        h.pass(cheeredLineMs);
        expect(h.words()).toBeNull();
        expect(h.sendEmote).toHaveBeenCalledOnce();
    });

    it('keeps the button when the chat refuses the cheer, and takes the next press', () => {
        const h = setup();
        h.land(RARE);
        h.sendEmote.mockReturnValueOnce(false);
        expect(h.cheers.cheer()).toBeNull();
        expect([h.words(), h.cheers.offered()]).toEqual(['rareCatch', true]);
        expect(h.cheers.cheer()).not.toBeNull();
        expect(h.words()).toBe('cheered');
    });

    it.each<[string, (h: ReturnType<typeof setup>) => void]>([
        ['muted', h => h.mutes.set(new Set(['Team ann']))],
        ['gone', h => h.see(peer('bob', 1))],
    ])('drops the line and the button of an angler who is %s before the cheer, and your cheer\'s after it', (_, leave) => {
        const h = setup();
        h.land(RARE);
        leave(h);
        expect([h.words(), h.cheers.offered(), h.cheers.cheer()]).toEqual([null, false, null]);
        expect(h.sendEmote).not.toHaveBeenCalled();
        TestBed.resetTestingModule();
        const after = setup();
        after.land(RARE);
        after.cheers.cheer();
        leave(after);
        expect(after.words()).toBeNull();
    });

    it('says the catch and offers no cheer before the chat is open to you', () => {
        const h = setup();
        h.chatEnabled.set(false);
        h.land(RARE);
        expect([h.words(), h.cheers.offered()]).toEqual(['rareCatch', false]);
    });
});
