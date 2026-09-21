import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from './chat.service';
import { PartySessionService } from '../party/party-session.service';
import { SaveService } from '../save/save.service';
import { baseQuickChatIds } from '../../../shared/config/quick-chat.config';

// ChatService lazy-imports the EventBus to float chat bubbles, and that
// reaches `phaser` — slow under jsdom and needing a canvas. The shared
// module mock is the repo's one answer (src/testing/phaser.mock).
vi.mock('phaser', async () =>
    (await import('../../../../testing/phaser.mock')).phaserModuleMock(),
);

/**
 * The solo send path (W7a). Owner, 2026-09-15: "you should be able to create
 * chat bubbles even if you are alone and not in a party. Team Talk can just
 * include talking to yourself. Makes the world feel more lively when playing
 * alone."
 *
 * doc 23 §7's "party room only" was about the WIRE, and that half is what
 * these tests hold: with no party the local effects all happen — a log line,
 * a CHAT_BUBBLE over your own Pokemon — and `session.sendChat` is never
 * reached, because there is no room to reach it with. The party case is
 * asserted beside each one so the two cannot drift apart.
 */

/** Echoes the key back, so assertions read the KEY and never English prose. */
const fakeTranslate = { instant: (key: string) => key };

class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly peers = signal<{ peerId: string; name: string; badge: string }[]>([]);
    readonly sent: Record<string, unknown>[] = [];
    onChat?: (payload: unknown, fromPeerId: string) => void;

    sendChat(payload: Record<string, unknown>): void {
        this.sent.push(payload);
    }

    join(code: string): void {
        this.shareCode.set(code);
        this.isActive.set(true);
    }
}

async function setup() {
    const session = new FakeSession();
    const profile = { teamName: 'Team Test', rankPoints: 0, settings: {} as Record<string, unknown> };

    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => profile,
                    mutateProfile: async (fn: (current: unknown) => { patch: unknown }) => {
                        fn(profile);
                        return null;
                    },
                },
            },
            { provide: TranslationService, useValue: fakeTranslate },
        ],
    });

    const chat = TestBed.inject(ChatService);
    // Let the service's lazy EventBus import land INSIDE the test, or vitest
    // tears the environment down under it (see ChatService.busReady).
    await chat.busReady;
    const { EventBus, AppEvents } = await import('../../../shared/events');

    const bubbles: { speakerId: string; text: string }[] = [];
    const onBubble = (payload: { speakerId: string; text: string }) => void bubbles.push(payload);
    EventBus.on(AppEvents.CHAT_BUBBLE, onBubble);

    // Unlocks are loaded asynchronously from the profile; Quick Chat needs
    // them, so settle the whole loadSettings chain before asserting.
    for (let i = 0; i < 50 && chat.unlockedPhraseIds().size === 0; i++) {
        await new Promise(resolve => setTimeout(resolve));
    }

    return {
        chat,
        session,
        bubbles,
        release: () => EventBus.off(AppEvents.CHAT_BUBBLE, onBubble),
    };
}

afterEach(() => TestBed.resetTestingModule());

describe('ChatService — Team Talk with nobody else there (doc 23 §7)', () => {
    it('sends: log line in, bubble over self, nothing on the wire', async () => {
        const ui = await setup();
        try {
            expect(ui.session.isActive()).toBe(false);

            expect(ui.chat.sendTeamTalk('anybody out there')).toBe(true);

            expect(ui.chat.entries()).toHaveLength(1);
            expect(ui.chat.entries()[0].text).toBe('anybody out there');
            expect(ui.chat.entries()[0].peerId).toBe('self');
            expect(ui.chat.entries()[0].kind).toBe('t');
            // The bubble is what the owner asked for — over your own Pokemon.
            expect(ui.bubbles).toEqual([
                { speakerId: 'self', text: 'anybody out there' },
            ]);
            // ...and the half doc 23 §7 keeps: no party, no peers, no send.
            expect(ui.session.sent, 'a solo line must not reach the wire').toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('still puts the same line on the wire once there IS a party', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            expect(ui.chat.sendTeamTalk('meet me by the gate')).toBe(true);

            expect(ui.session.sent).toHaveLength(1);
            expect(ui.session.sent[0]['k']).toBe('t');
            expect(ui.session.sent[0]['t']).toBe('meet me by the gate');
            expect(ui.bubbles).toHaveLength(1);
        } finally {
            ui.release();
        }
    });

    it('Quick Chat is solo too — glyph, log line and bubble, no send', async () => {
        const ui = await setup();
        try {
            const phraseId = baseQuickChatIds()[0];
            expect(ui.chat.sendQuickChat(phraseId)).toBe(true);

            expect(ui.chat.entries()).toHaveLength(1);
            expect(ui.chat.entries()[0].kind).toBe('q');
            expect(ui.chat.entries()[0].phraseId).toBe(phraseId);
            expect(ui.bubbles).toHaveLength(1);
            expect(ui.session.sent).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('the per-profile switch still wins — off is off, party or not', async () => {
        const ui = await setup();
        try {
            await ui.chat.setTeamTalkOn(false);
            expect(ui.chat.sendTeamTalk('hello?')).toBe(false);
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
            // ...and the __pmdTestApi hook's documented bypass still bypasses.
            expect(ui.chat.sendTeamTalk('hello?', true)).toBe(true);
        } finally {
            ui.release();
        }
    });

    it('the send throttle still applies with nobody to flood', async () => {
        const ui = await setup();
        try {
            expect(ui.chat.sendTeamTalk('one')).toBe(true);
            expect(ui.chat.sendTeamTalk('two')).toBe(false);
            expect(ui.chat.entries()).toHaveLength(1);
        } finally {
            ui.release();
        }
    });

    it('refuses empty and whitespace-only lines', async () => {
        const ui = await setup();
        try {
            expect(ui.chat.sendTeamTalk('   ')).toBe(false);
            expect(ui.chat.sendTeamTalk('')).toBe(false);
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
        }
    });
});

/**
 * The OTHER half of the greeting race (see `party-chat-roundtrip.spec.ts`
 * for the send side).
 *
 * Chat and presence are two Trystero actions on one room and nothing orders
 * them, so the first line a joiner says routinely overtakes the presence
 * packet that names them. `receive` needs the name — mutes are stored by team
 * name, not peer id — and it used to drop what it could not attribute. That
 * made a race lasting a fraction of a second into a permanent loss, and it
 * lost exactly the message people care about most: the first one.
 *
 * Parking it costs nothing when presence is already there (the common case
 * takes the same branch it always did) and the log's own (peerId, seq)
 * de-duplication means a double flush cannot double-render.
 */
describe('ChatService — a line that arrives before its sender is known', () => {
    it('parks it, then renders it with the sender identity presence brings', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            // Presence has not landed: we do not know who 'peer-a' is yet.
            ui.session.onChat?.({ k: 't', p: '', t: 'hi!', ts: 1000, seq: 0 }, 'peer-a');
            expect(ui.chat.entries(), 'nothing renders unattributed').toEqual([]);

            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '🥈' }]);
            TestBed.tick();

            expect(ui.chat.entries()).toHaveLength(1);
            expect(ui.chat.entries()[0].text).toBe('hi!');
            expect(ui.chat.entries()[0].peerId).toBe('peer-a');
            expect(ui.chat.entries()[0].name).toBe('Team Rascal');
            expect(ui.chat.unread()).toBe(1);
            expect(ui.bubbles).toEqual([{ speakerId: 'peer-a', text: 'hi!' }]);

            // A later presence beat must not say it twice.
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '🥇' }]);
            TestBed.tick();
            expect(ui.chat.entries()).toHaveLength(1);
        } finally {
            ui.release();
        }
    });

    it('keeps the order the lines were said in', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.onChat?.({ k: 't', p: '', t: 'first', ts: 1000, seq: 0 }, 'peer-a');
            ui.session.onChat?.({ k: 't', p: '', t: 'second', ts: 1001, seq: 1 }, 'peer-a');
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '⚪' }]);
            TestBed.tick();

            expect(ui.chat.entries().map(e => e.text)).toEqual(['first', 'second']);
        } finally {
            ui.release();
        }
    });

    it('does not resurrect a parked line in the next party', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.onChat?.({ k: 't', p: '', t: 'old party', ts: 1000, seq: 0 }, 'peer-a');
            ui.session.join('ZYXWVU');
            TestBed.tick();
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '⚪' }]);
            TestBed.tick();

            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
        }
    });
});
