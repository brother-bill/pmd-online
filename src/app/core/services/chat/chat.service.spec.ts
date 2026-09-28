import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from './chat.service';
import { PartySessionService } from '../party/party-session.service';
import { SaveService } from '../save/save.service';
import type { TownRecordsMutation } from '../save/save.service';
import type { PmdTownRecords } from '../database/database.service';
import { FeatureGateService } from '../town/feature-gate.service';
import { EmoteService } from '../emote/emote.service';
import { baseQuickChatIds } from '../../../shared/config/quick-chat.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { fakeFeatureGates } from '../../../../testing/fake-feature-gates';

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

async function setup(
    options: {
        /** Chat's Charter row. Open by default: most of this file is about chat working. */
        chatRemembered?: boolean;
        settings?: Record<string, unknown>;
        townRecords?: Partial<PmdTownRecords>;
        rankPoints?: number;
    } = {},
) {
    const session = new FakeSession();
    const gates = fakeFeatureGates(options.chatRemembered === false ? [] : ['chat']);
    const profile = {
        teamName: 'Team Test',
        rankPoints: options.rankPoints ?? 0,
        settings: { ...(options.settings ?? {}) } as Record<string, unknown>,
    };
    const store = {
        townRecords: { id: 'main', ...(options.townRecords ?? {}) } as PmdTownRecords,
        townRecordWrites: 0,
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FeatureGateService, useValue: gates },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => profile,
                    mutateProfile: async (
                        fn: (current: typeof profile) => { patch: Partial<typeof profile> },
                    ) => {
                        Object.assign(profile, fn(profile).patch);
                        return null;
                    },
                    getTownRecords: async () => store.townRecords,
                    mutateTownRecords: async <T>(
                        fn: (current: PmdTownRecords) => TownRecordsMutation<T>,
                    ) => {
                        const { patch, result } = fn(store.townRecords);
                        if (Object.keys(patch).length > 0) {
                            store.townRecords = { ...store.townRecords, ...patch };
                            store.townRecordWrites++;
                        }
                        return result;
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

    // …and the stored-list write that follows the unlock read.
    for (let i = 0; i < 50 && store.townRecords.quickChatUnlocked === undefined; i++) {
        await new Promise(resolve => setTimeout(resolve));
    }

    return {
        chat,
        session,
        bubbles,
        gates,
        profile,
        store,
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

/**
 * The chat gate is the Charter's `chat` row (doc 19 §3.1 row 1: the guild
 * induction, or Bronze rank) — the interim `BALANCE.chatEnabled` switch is
 * gone. Forgotten means every surface is down and nothing is sent, received
 * or emoted; remembered is everything above.
 */
describe('ChatService — the Charter gate', () => {
    it('forgotten: chat is off and every send is refused', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            expect(ui.chat.chatEnabled()).toBe(false);
            expect(ui.chat.quickChatReady(), 'no Quick Chat wheel').toBe(false);
            expect(ui.chat.canSend()).toBe(false);

            ui.session.join('QK7PW3');
            expect(ui.chat.sendTeamTalk('hello?')).toBe(false);
            // Not even the test hook's bypass — that one is for the per-profile
            // switch, not the feature gate.
            expect(ui.chat.sendTeamTalk('hello?', true)).toBe(false);
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(false);
            expect(ui.chat.sendEmote('emoji.happy')).toBe(false);

            // A peer's line is not rendered either: no chat means no log.
            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '⚪' }]);
            ui.session.onChat?.({ k: 't', p: '', t: 'hi!', ts: 1000, seq: 0 }, 'peer-a');

            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
            expect(ui.session.sent).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('opens the moment the row is remembered — no reload', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            expect(ui.chat.sendTeamTalk('too early')).toBe(false);

            ui.gates.set('chat', true);

            expect(ui.chat.chatEnabled()).toBe(true);
            expect(ui.chat.quickChatReady()).toBe(true);
            expect(ui.chat.sendTeamTalk('now then')).toBe(true);
            expect(ui.chat.entries().map(e => e.text)).toEqual(['now then']);
        } finally {
            ui.release();
        }
    });

    it('emotes ride the same gate: hidden and refused while it is shut', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            const emotes = TestBed.inject(EmoteService);
            await emotes.refresh();
            expect(emotes.isOwned('emoji.happy'), 'a free starter emote').toBe(true);

            expect(emotes.enabled()).toBe(false);
            expect(emotes.play('emoji.happy')).toBe(false);
            expect(ui.chat.entries()).toEqual([]);

            ui.gates.set('chat', true);
            expect(emotes.enabled()).toBe(true);
            expect(emotes.play('emoji.happy')).toBe(true);
            expect(ui.chat.entries()).toHaveLength(1);
        } finally {
            ui.release();
        }
    });
});

/**
 * Quick Chat unlocks live in `pmdTownRecords.quickChatUnlocked` (doc 23 §5).
 * They used to live in `profile.settings.quickChatUnlocked`, a comma-joined
 * string, and a save from then must keep them — which is a runtime
 * read-through, not a schema bump or a migration.
 */
describe('ChatService — Quick Chat unlocks in the town records', () => {
    /** A phrase that is neither base nor granted by any rank — only a save can hold it. */
    const saved = 'context.saved-only';

    it('an old save with unlocks in profile.settings still has them', async () => {
        const ui = await setup({ settings: { quickChatUnlocked: `${saved},zeta.phrase` } });
        try {
            expect(ui.chat.unlockedPhraseIds().has(saved)).toBe(true);
            expect(ui.chat.unlockedPhraseIds().has('zeta.phrase')).toBe(true);
            // …and they are copied across, so the town records hold the truth.
            expect(ui.store.townRecords.quickChatUnlocked).toContain(saved);
            expect(ui.store.townRecords.quickChatUnlocked).toContain('zeta.phrase');
            // The old key is read, never written: a failed records write
            // cannot cost the player the only copy.
            expect(ui.profile.settings['quickChatUnlocked']).toBe(`${saved},zeta.phrase`);
        } finally {
            ui.release();
        }
    });

    it('reads what the town records already hold', async () => {
        const ui = await setup({ townRecords: { quickChatUnlocked: [saved] } });
        try {
            expect(ui.chat.unlockedPhraseIds().has(saved)).toBe(true);
            for (const id of baseQuickChatIds()) {
                expect(ui.chat.unlockedPhraseIds().has(id)).toBe(true);
            }
        } finally {
            ui.release();
        }
    });

    it('new unlocks land in the town records, not in profile.settings', async () => {
        const rank = RANK_TIERS.find(t => (t.unlocksPhrases ?? []).length > 0)!;
        const ui = await setup({ rankPoints: rank.rpNeeded });
        try {
            const stored = ui.store.townRecords.quickChatUnlocked ?? [];
            for (const id of [...baseQuickChatIds(), ...(rank.unlocksPhrases ?? [])]) {
                expect(stored, id).toContain(id);
            }
            expect(ui.profile.settings['quickChatUnlocked']).toBeUndefined();
        } finally {
            ui.release();
        }
    });

    it('a load that finds nothing new writes nothing', async () => {
        const first = await setup();
        const stored = [...(first.store.townRecords.quickChatUnlocked ?? [])];
        first.release();
        TestBed.resetTestingModule();

        const ui = await setup({ townRecords: { quickChatUnlocked: stored } });
        try {
            expect(ui.store.townRecordWrites).toBe(0);
            expect(ui.store.townRecords.quickChatUnlocked).toEqual(stored);
        } finally {
            ui.release();
        }
    });

    it('owning a phrase is not having chat: unlocks load while the gate is shut', async () => {
        const ui = await setup({ chatRemembered: false, townRecords: { quickChatUnlocked: [saved] } });
        try {
            expect(ui.chat.unlockedPhraseIds().has(saved)).toBe(true);
            expect(ui.chat.quickChatReady()).toBe(false);
        } finally {
            ui.release();
        }
    });
});
