import { computed, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BehaviorSubject } from 'rxjs';
import { TranslationService } from '@singularity/ngx-utils';
import { ChatService } from './chat.service';
import { FLOOR_CHAT, provideFloorChat } from './floor-chat';
import { FriendMessagesService } from './friend-messages.service';
import { GuildMessagesService } from './guild-messages.service';
import { FriendsService } from './friends.service';
import { PartySessionService } from './party-session.service';
import { FakeFriendMessages, friendCard } from '../../../../testing/fake-friend-messages';
import { FakeGuildMessages, guildmate } from '../../../../testing/fake-guild-messages';
import { WORLD_REPORT_WINDOW_MS, type Friend } from '@singularity/pmd-contracts';
import { SaveService } from '../../../core/services/save/save.service';
import type { TownRecordsMutation } from '../../../core/services/save/save.service';
import type { PmdTownRecords } from '../../../core/services/database/database.service';
import { FeatureGateService } from '../../town/services/feature-gate.service';
import { EmoteService } from './emote.service';
import { baseQuickChatIds, quickChatKey } from '../config/quick-chat.config';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import { hashTeamName } from '../lib/chat/chat-protocol';
import { fakeFeatureGates } from '../../../../testing/fake-feature-gates';
import { BALANCE } from '../../../shared/config/balance.config';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';

/** Switch the world-talk flag (doc 50 §10.4 B) for one test; returns the restore. */
function worldTalk(on: boolean): () => void {
    const flags = BALANCE as { worldTeamTalk: boolean };
    const before = flags.worldTeamTalk;
    flags.worldTeamTalk = on;
    return () => void (flags.worldTeamTalk = before);
}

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

interface FakePeer {
    peerId: string;
    name: string;
    badge: string;
    /** A party member's world id (doc 50 §7.2). */
    wid?: string;
}

class FakeSession {
    readonly shareCode = signal<string | null>(null);
    readonly isActive = signal(false);
    readonly peers = signal<FakePeer[]>([]);
    readonly inWorld = signal(false);
    readonly worldId = signal<string | null>(null);
    /** World presence standing here, keyed by world id (`townPeersIn`'s strangers). */
    readonly worldPeers = signal<FakePeer[]>([]);
    readonly worldRoster = signal<{ id: string; alias: string; room: string | null }[]>([]);
    readonly hasCompany = computed(() => this.isActive() || this.inWorld());
    readonly sent: Record<string, unknown>[] = [];
    onChat?: (payload: unknown, fromPeerId: string, via?: 'world' | 'party') => void;
    onWorldRecentChat?: (lines: readonly { payload: unknown; fromPeerId: string; alias: string }[]) => void;

    sendChat(payload: Record<string, unknown>): void {
        this.sent.push(payload);
    }

    /** Every report that left (`PartySessionService.reportWorldLine`), and what the relay link answers. */
    readonly reports: { peer: string; line: string }[] = [];
    reportLeaves = true;
    reportWorldLine(peer: string, line: string): boolean {
        if (!this.reportLeaves) return false;
        this.reports.push({ peer, line });
        return true;
    }

    readonly dmReports: { from: string; line: string }[] = [];
    reportWorldAccount(from: string, line: string): boolean {
        this.dmReports.push({ from, line });
        return true;
    }

    join(code: string): void {
        this.shareCode.set(code);
        this.isActive.set(true);
    }

    leave(): void {
        this.shareCode.set(null);
        this.isActive.set(false);
        this.peers.set([]);
    }

    /** `joinWorld` + `welcome`, in one step. */
    enterWorld(id = 'zosma'): void {
        this.inWorld.set(true);
        this.worldId.set(id);
    }

    leaveWorld(): void {
        this.inWorld.set(false);
        this.worldId.set(null);
        this.worldPeers.set([]);
        this.worldRoster.set([]);
    }

    partyPeerForWorldId(worldPeerId: string): string | null {
        return this.peers().find(peer => peer.wid === worldPeerId)?.peerId ?? null;
    }

    townPeersIn(): FakePeer[] {
        const members = new Set(this.peers().map(peer => peer.wid).filter(Boolean));
        return [...this.peers(), ...this.worldPeers().filter(peer => !members.has(peer.peerId))];
    }

    localWhereabouts() {
        return { location: 'hub', floor: 0 };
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
    const messages = new FakeFriendMessages();
    const guild = new FakeGuildMessages();
    const friendsList = signal<Friend[] | null>([friendCard(42, 'Team Ana'), friendCard(43, '', 'Calm Bea #0043')]);
    const gates = fakeFeatureGates(options.chatRemembered === false ? [] : ['chat']);
    const profile = {
        teamName: 'Team Test',
        rankPoints: options.rankPoints ?? 0,
        settings: { ...(options.settings ?? {}) } as Record<string, unknown>,
    };
    // `SaveService.profileChanges`: the doc now, then after every write.
    const profile$ = new BehaviorSubject({ ...profile });
    const store = {
        townRecords: { id: 'main', ...(options.townRecords ?? {}) } as PmdTownRecords,
        townRecordWrites: 0,
    };

    TestBed.configureTestingModule({
        providers: [
            { provide: PartySessionService, useValue: session },
            { provide: FeatureGateService, useValue: gates },
            { provide: FriendMessagesService, useValue: messages },
            { provide: GuildMessagesService, useValue: guild },
            { provide: FriendsService, useValue: { friends: friendsList } },
            {
                provide: SaveService,
                useValue: {
                    getProfile: async () => profile,
                    profileChanges: () => profile$,
                    mutateProfile: async (
                        fn: (current: typeof profile) => { patch: Partial<typeof profile> },
                    ) => {
                        Object.assign(profile, fn(profile).patch);
                        profile$.next({ ...profile });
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

    const bubbles: { speakerId: string; text: string; emoteId?: string; announce?: string }[] = [];
    const onBubble = (payload: (typeof bubbles)[number]) => void bubbles.push(payload);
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
        messages,
        guild,
        friendsList,
        bubbles,
        gates,
        profile,
        store,
        /** A cloud restore: the whole doc replaced by a write that is not ours. */
        importProfile: (next: Partial<typeof profile>) => {
            Object.assign(profile, next);
            profile$.next({ ...profile });
        },
        release: () => EventBus.off(AppEvents.CHAT_BUBBLE, onBubble),
    };
}

afterEach(() => TestBed.resetTestingModule());

/**
 * An emote is not a chat line (owner 2026-12-03: "emotes from the emote
 * wheel don't need to show up in chat"). Every kind shows on the speaker's
 * body (an animation, a portrait, a glyph with its particle), so none of
 * them is logged: the service only asks the scene to perform it, with the
 * words the old log line said for the scene to announce.
 */
describe('ChatService — emotes are performed, not logged', () => {
    it('our own emote: no log line, no unread, one bubble to perform and announce', async () => {
        const ui = await setup();
        try {
            // Our name, as a line of ours carries it.
            expect(ui.chat.sendTeamTalk('hi')).toBe(true);
            const selfName = ui.chat.entries()[0].name;
            ui.chat.resetSession(); // the throttle, not the rule under test
            ui.bubbles.length = 0;

            expect(ui.chat.sendEmote('anim.pose')).toBe(true);
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.chat.unread()).toBe(0);
            expect(ui.bubbles).toHaveLength(1);
            const [bubble] = ui.bubbles;
            expect(bubble).toMatchObject({ speakerId: 'self', emoteId: 'anim.pose' });
            expect(bubble.text, "the emote's name").not.toBe('');
            expect(bubble.announce, 'the old log line, word for word').toBe(`${selfName}: ${bubble.text}`);
        } finally {
            ui.release();
        }
    });

    it("a party-mate's emote: performed once through both rooms, never logged", async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Rascal', badge: '⚪', wid: 'w-mate' }]);
            TestBed.tick();

            const nap = { k: 'e', p: 'anim.nap', t: '', ts: 1000, seq: 4 };
            ui.session.onChat?.(nap, 'p-mate');
            ui.session.onChat?.(nap, 'w-mate', 'world');

            expect(ui.chat.entries()).toEqual([]);
            expect(ui.chat.unread()).toBe(0);
            expect(ui.bubbles).toHaveLength(1);
            expect(ui.bubbles[0]).toMatchObject({ speakerId: 'p-mate', emoteId: 'anim.nap' });
            expect(ui.bubbles[0].announce).toBe(`Team Rascal: ${ui.bubbles[0].text}`);
        } finally {
            ui.release();
        }
    });

    it('a muted sender\'s emote is not performed or announced at all', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Rascal', badge: '⚪' }]);
            TestBed.tick();
            ui.chat.toggleMute('Team Rascal');

            ui.session.onChat?.({ k: 'e', p: 'portrait.happy', t: '', ts: 1000, seq: 0 }, 'p-mate');
            expect(ui.bubbles).toEqual([]);
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('Quick Chat is not an emote: still a line, still unread', async () => {
        const ui = await setup();
        try {
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(true);
            expect(ui.chat.entries().map(e => e.kind)).toEqual(['q']);
            expect(ui.chat.unread()).toBe(1);
            expect(ui.bubbles[0].emoteId).toBeUndefined();
            expect(ui.bubbles[0].announce).toBeUndefined();
        } finally {
            ui.release();
        }
    });
});

/**
 * Settings → Chat on Hide (owner 2026-12-06): no chat UI anywhere, so a
 * line floats over nobody's head. The log still holds it (Show brings the
 * widget back with what was said), and an emote is not a chat line.
 */
describe('ChatService — Settings → Chat on Hide', () => {
    it("a party-mate's line floats over no one while hidden, and does again on Show", async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Rascal', badge: '⚪' }]);
            TestBed.tick();
            const settings = TestBed.inject(UiSettingsService);

            settings.setChatUi('hide');
            ui.session.onChat?.({ k: 't', p: '', t: 'over here', ts: 1000, seq: 0 }, 'p-mate');
            expect(ui.bubbles).toEqual([]);
            expect(ui.chat.entries().map(e => e.text)).toEqual(['over here']);

            settings.setChatUi('show');
            ui.session.onChat?.({ k: 't', p: '', t: 'still here', ts: 2000, seq: 1 }, 'p-mate');
            expect(ui.bubbles).toEqual([{ speakerId: 'p-mate', text: 'still here' }]);
        } finally {
            ui.release();
        }
    });

    it('an emote still plays while hidden', async () => {
        const ui = await setup();
        try {
            TestBed.inject(UiSettingsService).setChatUi('hide');
            expect(ui.chat.sendEmote('anim.pose')).toBe(true);
            expect(ui.bubbles).toHaveLength(1);
            expect(ui.bubbles[0]).toMatchObject({ speakerId: 'self', emoteId: 'anim.pose' });
        } finally {
            ui.release();
        }
    });
});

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
 * Our own name follows the SAVE, not the boot (owner, 2026-10-20: chat said
 * "Rescue Team" for a renamed team). The boot read lands before a cloud save
 * imported after boot — a fresh device, cleared storage, a sign-in — and
 * `getProfile` creates a default profile when there is none, so a name read
 * once at construction was the default for the whole session.
 */
describe('ChatService — our own lines carry the name the save has now', () => {
    it('a profile imported after construction names the next own line', async () => {
        const ui = await setup();
        try {
            ui.importProfile({ teamName: 'Team Charm' });
            const phraseId = baseQuickChatIds()[0];
            expect(ui.chat.sendQuickChat(phraseId)).toBe(true);
            expect(ui.chat.entries().map(e => e.name)).toEqual(['Team Charm']);
        } finally {
            ui.release();
        }
    });

    it('a rename, a rank and the chat settings all follow — and a stale write does not undo a toggle', async () => {
        const ui = await setup();
        try {
            ui.importProfile({
                teamName: 'Team Gale',
                rankPoints: RANK_TIERS[2].rpNeeded,
                settings: { teamTalk: false, chatMutedNameHashes: hashTeamName('Brave Lotad') },
            });
            expect(ui.chat.teamTalkOn()).toBe(false);
            expect(ui.chat.isMuted('Brave Lotad')).toBe(true);

            await ui.chat.setTeamTalkOn(true);
            // Another write of the profile carrying the settings already seen
            // (money, a story flag) leaves the switch where the player put it.
            ui.importProfile({ teamName: 'Team Gale' });
            expect(ui.chat.teamTalkOn()).toBe(true);

            expect(ui.chat.sendTeamTalk('hello')).toBe(true);
            const [line] = ui.chat.entries();
            expect(line.name).toBe('Team Gale');
            expect(line.rankTier).toBe(RANK_TIERS[2].tier);
            expect(line.badge).toBe(RANK_TIERS[2].badge.glyph);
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
 * Chat across two rooms (doc 50 §7a.4, §10.4 A; #1114 ticket 1b-7).
 *
 * In Zosma a player holds a world room (strangers standing here, by
 * pseudonym) and may hold a party room beside it (party-mates, by team
 * name). Quick Chat and emotes ride both; Team Talk rides the party only.
 * A party-mate standing here is heard twice and logged once, and the log
 * outlives a party change but not a world change.
 */
describe('ChatService — two rooms', () => {
    const phrase = () => baseQuickChatIds()[0];
    const quick = (seq: number, ts = 1000 + seq) => ({ k: 'q', p: phrase(), t: '', ts, seq });
    const talk = (text: string, seq: number) => ({ k: 't', p: '', t: text, ts: 1000 + seq, seq });

    it('world talk off (§10.4 A): drops Team Talk that arrives through the world, whoever sent it', async () => {
        const restore = worldTalk(false);
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-stranger', name: 'Brave Lotad', badge: '⚪' }]);

            ui.session.onChat?.(talk('hello strangers', 0), 'w-stranger', 'world');
            TestBed.tick();
            expect(ui.chat.entries(), 'free text never comes from strangers').toEqual([]);

            // A party-mate's `t` through the world is dropped too: Team Talk
            // lives in the party room, and a copy in the world is a relay bug.
            ui.session.join('QK7PW3');
            ui.session.peers.set([
                { peerId: 'p-mate', name: 'Team Rascal', badge: '⚪', wid: 'w-mate' },
            ]);
            TestBed.tick();
            ui.session.onChat?.(talk('psst', 1), 'w-mate', 'world');
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);

            // …and it is not parked for later either.
            ui.session.worldRoster.set([{ id: 'w-late', alias: 'Calm Wooper', room: 'hub' }]);
            ui.session.onChat?.(talk('late', 0), 'w-late', 'world');
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
            restore();
        }
    });

    it('names a stranger by pseudonym — from presence, or from the roster before it', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '🥈' }]);
            ui.session.worldRoster.set([{ id: 'w-b', alias: 'Calm Wooper', room: 'hub' }]);

            ui.session.onChat?.(quick(0), 'w-a', 'world');
            ui.session.onChat?.({ k: 'e', p: 'emoji.happy', t: '', ts: 1001, seq: 0 }, 'w-b', 'world');

            // The emote is no log line (owner 2026-12-03); its announcement
            // carries the pseudonym instead.
            expect(ui.chat.entries().map(e => [e.peerId, e.name, e.kind])).toEqual([
                ['w-a', 'Brave Lotad', 'q'],
            ]);
            // The bubble is keyed on the world id — which is what the
            // stranger's ghost is drawn under.
            expect(ui.bubbles.map(b => b.speakerId)).toEqual(['w-a', 'w-b']);
            expect(ui.bubbles[1].announce).toBe(`Calm Wooper: ${ui.bubbles[1].text}`);
        } finally {
            ui.release();
        }
    });

    it('a stranger unknown to presence AND roster waits, then renders when they land', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.onChat?.(quick(0), 'w-a', 'world');
            expect(ui.chat.entries()).toEqual([]);

            ui.session.worldRoster.set([{ id: 'w-a', alias: 'Brave Lotad', room: 'hub' }]);
            TestBed.tick();
            expect(ui.chat.entries().map(e => e.name)).toEqual(['Brave Lotad']);
        } finally {
            ui.release();
        }
    });

    it('logs a party-mate once when both rooms carry the same line — either order', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.join('QK7PW3');
            ui.session.peers.set([
                { peerId: 'p-mate', name: 'Team Rascal', badge: '⚪', wid: 'w-mate' },
            ]);
            // In the world they are on the roster too, under their alias —
            // which is what an unmapped world copy would render as.
            ui.session.worldRoster.set([{ id: 'w-mate', alias: 'Shy Pichu', room: 'hub' }]);
            TestBed.tick();

            // Party first (P2P is usually sooner), then the world's copy.
            ui.session.onChat?.(quick(0), 'p-mate');
            ui.session.onChat?.(quick(0), 'w-mate', 'world');
            // World first this time.
            ui.session.onChat?.(quick(1), 'w-mate', 'world');
            ui.session.onChat?.(quick(1), 'p-mate');
            TestBed.tick();

            expect(ui.chat.entries().map(e => [e.peerId, e.name, e.seq])).toEqual([
                ['p-mate', 'Team Rascal', 0],
                ['p-mate', 'Team Rascal', 1],
            ]);
            expect(ui.bubbles, 'one bubble per line, not per room').toHaveLength(2);
            expect(ui.chat.unread()).toBe(2);
        } finally {
            ui.release();
        }
    });

    it('accepting a party keeps the world lines and drops only the party-only ones', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.join('QK7PW3');
            ui.session.peers.set([
                { peerId: 'p-mate', name: 'Team Rascal', badge: '⚪', wid: 'w-mate' },
                { peerId: 'p-far', name: 'Team Far', badge: '⚪', wid: 'w-far' },
            ]);
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            TestBed.tick();

            ui.session.onChat?.(quick(0), 'w-a', 'world'); // a stranger, here
            ui.session.onChat?.(quick(0), 'p-mate'); // a mate, here: both rooms…
            ui.session.onChat?.(quick(0), 'w-mate', 'world'); // …so the world heard it
            ui.session.onChat?.(quick(0), 'p-far'); // a mate elsewhere in town: party only
            ui.session.onChat?.(talk('party secret', 1), 'p-mate'); // Team Talk: party only
            expect(ui.chat.sendQuickChat(phrase())).toBe(true); // ours, said in the world
            TestBed.tick();
            expect(ui.chat.entries()).toHaveLength(5);

            // Accept an invite into another party.
            ui.session.leave();
            ui.session.join('ZYXWVU');
            TestBed.tick();

            expect(ui.chat.entries().map(e => e.peerId).sort()).toEqual(
                ['p-mate', 'self', 'w-a'].sort(),
            );
            expect(
                ui.chat.entries().some(e => e.kind === 't'),
                'nothing said to one party reaches the next (doc 23)',
            ).toBe(false);
        } finally {
            ui.release();
        }
    });

    it('world talk off: our own Team Talk is a party line, and it goes with the party', async () => {
        const restore = worldTalk(false);
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.join('QK7PW3');
            expect(ui.chat.sendTeamTalk('just us')).toBe(true);

            ui.session.leave();
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
            restore();
        }
    });

    it('outside a world, a party change still wipes everything (doc 23)', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Rascal', badge: '⚪' }]);
            TestBed.tick();
            ui.session.onChat?.(quick(0), 'p-mate');
            expect(ui.chat.sendQuickChat(phrase())).toBe(true);
            expect(ui.chat.entries()).toHaveLength(2);

            ui.session.leave();
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.chat.unread()).toBe(0);
        } finally {
            ui.release();
        }
    });

    it('leaving the world wipes the log — and so does moving to another world', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.(quick(0), 'w-a', 'world');
            expect(ui.chat.entries()).toHaveLength(1);

            ui.session.leaveWorld();
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.chat.unread()).toBe(0);

            ui.session.enterWorld('zosma');
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.(quick(1), 'w-a', 'world');
            expect(ui.chat.entries()).toHaveLength(1);
            ui.session.worldId.set('zosma-2');
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('the welcome of the world we are joining is not a world change', async () => {
        const ui = await setup();
        try {
            // `joinWorld`: held and connecting, no id yet.
            ui.session.inWorld.set(true);
            TestBed.tick();
            expect(ui.chat.sendQuickChat(phrase())).toBe(true);

            ui.session.worldId.set('zosma');
            TestBed.tick();
            expect(ui.chat.entries()).toHaveLength(1);
        } finally {
            ui.release();
        }
    });

    it('a line parked under one (world, party) is not delivered under another', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.onChat?.(quick(0), 'w-a', 'world');
            // A party change before the stranger's presence lands…
            ui.session.join('QK7PW3');
            TestBed.tick();
            ui.session.worldRoster.set([{ id: 'w-a', alias: 'Brave Lotad', room: 'hub' }]);
            TestBed.tick();
            expect(ui.chat.entries(), 'said before the party changed').toEqual([]);

            // …whereas one parked and resolved in the same pair renders.
            ui.session.onChat?.(quick(1), 'w-b', 'world');
            ui.session.worldRoster.set([
                { id: 'w-a', alias: 'Brave Lotad', room: 'hub' },
                { id: 'w-b', alias: 'Calm Wooper', room: 'hub' },
            ]);
            TestBed.tick();
            expect(ui.chat.entries().map(e => e.name)).toEqual(['Calm Wooper']);
        } finally {
            ui.release();
        }
    });

    it('world talk off: sends Quick Chat and emotes with any company, Team Talk only in a party', async () => {
        const restore = worldTalk(false);
        const ui = await setup();
        try {
            ui.session.enterWorld();
            expect(ui.chat.sendQuickChat(phrase())).toBe(true);
            ui.chat.resetSession(); // the throttle, not the rule under test
            expect(ui.chat.sendEmote('emoji.happy')).toBe(true);
            ui.chat.resetSession();
            // Local only in the world with no party — still a line and a
            // bubble, never the wire.
            expect(ui.chat.sendTeamTalk('hello?')).toBe(true);
            expect(ui.session.sent.map(p => p['k'])).toEqual(['q', 'e']);

            ui.session.join('QK7PW3');
            ui.chat.resetSession();
            expect(ui.chat.sendTeamTalk('now the party hears')).toBe(true);
            expect(ui.session.sent.map(p => p['k'])).toEqual(['q', 'e', 't']);
        } finally {
            ui.release();
            restore();
        }
    });

    // ─── world talk on (doc 50 §10.4 B — owner 2026-10-21, "feel like club penguin") ───

    it('world talk: a stranger\'s typed line is logged under their pseudonym and bubbles over their ghost', async () => {
        const restore = worldTalk(true);
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-stranger', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.(talk('hello everyone', 0), 'w-stranger', 'world');
            expect(ui.chat.entries().map(e => [e.peerId, e.name, e.kind, e.text])).toEqual([
                ['w-stranger', 'Brave Lotad', 't', 'hello everyone'],
            ]);
            expect(ui.bubbles.map(b => [b.speakerId, b.text])).toEqual([['w-stranger', 'hello everyone']]);
        } finally {
            ui.release();
            restore();
        }
    });

    it('world talk: the Team Talk switch still stops a stranger\'s free text rendering', async () => {
        const restore = worldTalk(true);
        const ui = await setup();
        try {
            await ui.chat.setTeamTalkOn(false);
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-stranger', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.(talk('hello everyone', 0), 'w-stranger', 'world');
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
        } finally {
            ui.release();
            restore();
        }
    });

    it('world talk: typing in a world with no party goes on the wire, and survives a party change', async () => {
        const restore = worldTalk(true);
        const ui = await setup();
        try {
            ui.session.enterWorld();
            expect(ui.chat.sendTeamTalk('hi all')).toBe(true);
            expect(ui.session.sent.map(p => [p['k'], p['t']])).toEqual([['t', 'hi all']]);
            expect(ui.bubbles.map(b => b.speakerId)).toEqual(['self']);

            // Said where the world heard it, so a party change keeps it (§7a.4).
            ui.session.join('QK7PW3');
            TestBed.tick();
            expect(ui.chat.entries().map(e => e.text)).toEqual(['hi all']);
        } finally {
            ui.release();
            restore();
        }
    });

    it('mutes a stranger by the hash of the name they are shown under', async () => {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            ui.chat.toggleMute('Brave Lotad');
            expect(ui.profile.settings['chatMutedNameHashes']).toBe(hashTeamName('Brave Lotad'));

            ui.session.onChat?.({ k: 'e', p: 'emoji.happy', t: '', ts: 1000, seq: 0 }, 'w-a', 'world');
            ui.session.onChat?.(quick(1), 'w-a', 'world');
            // A muted emote is gone; muted Quick Chat keeps only its glyph.
            expect(ui.chat.entries().map(e => [e.kind, e.text])).toEqual([['q', '']]);
        } finally {
            ui.release();
        }
    });
});

/**
 * Report (audit WORLD-03, doc 50 §10.4): a typed line the WORLD carried can
 * be reported to the relay, once, naming the world peer id it came from and
 * the text as shown. The relay never answers, so "Reported" is local.
 */
/**
 * Team / Town (doc 84 §3). With a party and a world both held, the player
 * picks where a line goes: Town (the world room and the party, as before)
 * or Team (the party only, marked `c: 'p'`, which the session keeps off the
 * world room). Every line is tagged with the channel it was said on.
 */
describe('ChatService — Team and Town channels (doc 84)', () => {
    const phrase = () => baseQuickChatIds()[0];
    const quick = (seq: number, extra: Record<string, unknown> = {}) => ({ k: 'q', p: phrase(), t: '', ts: 1000 + seq, seq, ...extra });
    const talk = (text: string, seq: number, extra: Record<string, unknown> = {}) => ({ k: 't', p: '', t: text, ts: 1000 + seq, seq, ...extra });

    /** Each send a throttle interval after the last: the throttle is not the rule under test. */
    function spacedClock(): void {
        let now = Date.now();
        vi.spyOn(Date, 'now').mockImplementation(() => (now += BALANCE.chatRateLimitMs + 1));
    }

    async function bothRooms() {
        const ui = await setup();
        ui.session.enterWorld();
        ui.session.join('QK7PW3');
        ui.session.peers.set([
            { peerId: 'p-mate', name: 'Team Rascal', badge: '⚪', wid: 'w-mate' },
            { peerId: 'p-guest', name: 'Team Guest', badge: '⚪' },
        ]);
        ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
        TestBed.tick();
        return ui;
    }

    afterEach(() => vi.restoreAllMocks());

    it('offers a choice only with a party AND a world, and starts on Town', async () => {
        const ui = await setup();
        try {
            expect(ui.chat.channelChoice()).toBe(false);
            ui.session.join('QK7PW3');
            expect(ui.chat.channelChoice(), 'a party alone: one room').toBe(false);
            ui.session.leave();
            ui.session.enterWorld();
            expect(ui.chat.channelChoice(), 'a world alone: one room').toBe(false);
            ui.session.join('QK7PW3');
            expect(ui.chat.channelChoice()).toBe(true);
            expect(ui.chat.channel()).toBe('town');
        } finally {
            ui.release();
        }
    });

    it('Team marks Quick Chat and Team Talk party-only; Town sends them as before', async () => {
        const ui = await bothRooms();
        spacedClock();
        try {
            ui.chat.setChannel('team');
            expect(ui.chat.sendTeamTalk('just us')).toBe(true);
            expect(ui.chat.sendQuickChat(phrase())).toBe(true);
            ui.chat.setChannel('town');
            expect(ui.chat.sendTeamTalk('hello all')).toBe(true);

            expect(ui.session.sent.map(p => [p['k'], p['c']])).toEqual([
                ['t', 'p'],
                ['q', 'p'],
                ['t', undefined],
            ]);
            expect(ui.session.sent[2]).not.toHaveProperty('c');
            expect(ui.chat.entries().map(e => ui.chat.channelOf(e))).toEqual(['team', 'team', 'town']);
        } finally {
            ui.release();
        }
    });

    it('an emote is a body, not a line: never marked, whatever the channel', async () => {
        const ui = await bothRooms();
        try {
            ui.chat.setChannel('team');
            expect(ui.chat.sendEmote('emoji.happy')).toBe(true);
            expect(ui.session.sent).toHaveLength(1);
            expect(ui.session.sent[0]).not.toHaveProperty('c');
        } finally {
            ui.release();
        }
    });

    it('the channel only applies with two rooms: a party alone sends no marker and reads Team', async () => {
        const ui = await setup();
        try {
            ui.chat.setChannel('team');
            ui.session.join('QK7PW3');
            expect(ui.chat.sendTeamTalk('hi team')).toBe(true);
            expect(ui.session.sent[0]).not.toHaveProperty('c');
            expect(ui.chat.channelOf(ui.chat.entries()[0])).toBe('team');
        } finally {
            ui.release();
        }
    });

    it('solo lines have no channel, and a world-only line reads Town', async () => {
        const ui = await setup();
        spacedClock();
        try {
            expect(ui.chat.sendTeamTalk('to myself')).toBe(true);
            expect(ui.chat.channelOf(ui.chat.entries()[0])).toBeNull();
            ui.session.enterWorld();
            expect(ui.chat.sendQuickChat(phrase())).toBe(true);
            expect(ui.chat.channelOf(ui.chat.entries().at(-1)!)).toBe('town');
        } finally {
            ui.release();
        }
    });

    it("tags a peer's line by where it went", async () => {
        const ui = await bothRooms();
        try {
            ui.session.onChat?.(quick(0), 'w-a', 'world'); // a stranger here
            ui.session.onChat?.(talk('just us', 0, { c: 'p' }), 'p-mate'); // Team
            ui.session.onChat?.(quick(1), 'p-mate'); // Town, said in another room
            ui.session.onChat?.(talk('hi', 0), 'p-guest'); // no world held: Team
            TestBed.tick();

            // The log orders by (ts, peerId, seq); read each line by its seq.
            const tagged = ui.chat.entries().map(e => [e.name, e.kind, ui.chat.channelOf(e)]);
            expect(tagged).toHaveLength(4);
            expect(tagged).toEqual(expect.arrayContaining([
                ['Brave Lotad', 'q', 'town'],
                ['Team Rascal', 't', 'team'],
                ['Team Rascal', 'q', 'town'],
                ['Team Guest', 't', 'team'],
            ]));
        } finally {
            ui.release();
        }
    });

    it("a party copy read as Team (the mate's wid not landed) turns Town when the world's copy follows", async () => {
        const ui = await bothRooms();
        try {
            ui.session.peers.set([{ peerId: 'p-new', name: 'Team New', badge: '⚪' }]);
            TestBed.tick();
            ui.session.onChat?.(quick(0), 'p-new');
            expect(ui.chat.channelOf(ui.chat.entries()[0])).toBe('team');

            ui.session.peers.set([{ peerId: 'p-new', name: 'Team New', badge: '⚪', wid: 'w-new' }]);
            TestBed.tick();
            ui.session.onChat?.(quick(0), 'w-new', 'world');
            expect(ui.chat.entries()).toHaveLength(1);
            expect(ui.chat.channelOf(ui.chat.entries()[0])).toBe('town');
        } finally {
            ui.release();
        }
    });

    it('a party-only line that arrives through the world is not heard', async () => {
        const ui = await bothRooms();
        try {
            ui.session.onChat?.(talk('leaked?', 0, { c: 'p' }), 'w-a', 'world');
            ui.session.onChat?.(talk('leaked?', 0, { c: 'p' }), 'w-mate', 'world');
            TestBed.tick();
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('a Team line is a party line: a party change takes it, and keeps the Town ones', async () => {
        const ui = await bothRooms();
        spacedClock();
        try {
            ui.chat.setChannel('team');
            expect(ui.chat.sendTeamTalk('just us')).toBe(true);
            ui.session.onChat?.(talk('me too', 1, { c: 'p' }), 'p-mate');
            ui.chat.setChannel('town');
            expect(ui.chat.sendTeamTalk('hello all')).toBe(true);
            TestBed.tick();
            expect(ui.chat.entries()).toHaveLength(3);

            ui.session.leave();
            ui.session.join('ZYXWVU');
            TestBed.tick();
            expect(ui.chat.entries().map(e => e.text)).toEqual(['hello all']);
        } finally {
            ui.release();
        }
    });

    it('a session reset puts the channel back on Town', async () => {
        const ui = await bothRooms();
        try {
            ui.chat.setChannel('team');
            ui.chat.resetSession();
            expect(ui.chat.channel()).toBe('town');
        } finally {
            ui.release();
        }
    });
});

describe('ChatService — reporting a world line', () => {
    const talk = (text: string, seq: number) => ({ k: 't', p: '', t: text, ts: 1000 + seq, seq });
    const quick = (seq: number) => ({ k: 'q', p: baseQuickChatIds()[0], t: '', ts: 1000 + seq, seq });

    function reportFlag(on: boolean): () => void {
        const flags = BALANCE as { worldChatReport: boolean };
        const before = flags.worldChatReport;
        flags.worldChatReport = on;
        return () => void (flags.worldChatReport = before);
    }

    async function inWorld() {
        const restore = worldTalk(true);
        const ui = await setup();
        ui.session.enterWorld();
        ui.session.worldPeers.set([{ peerId: 'w-stranger', name: 'Brave Lotad', badge: '⚪' }]);
        return {
            ...ui,
            done: () => {
                ui.release();
                restore();
            },
        };
    }

    it('reports a stranger’s typed line with their world id and the text as shown, once', async () => {
        const ui = await inWorld();
        try {
            ui.session.onChat?.(talk('  what a shit move  ', 0), 'w-stranger', 'world');
            const [line] = ui.chat.entries();
            expect(ui.chat.canReport(line)).toBe(true);
            expect(ui.chat.isReported(line)).toBe(false);

            expect(ui.chat.reportLine(line)).toBe(true);
            // Filtered and trimmed: the relay hashes it after the same two steps.
            expect(ui.session.reports).toEqual([{ peer: 'w-stranger', line: 'what a ♪♪♪ move' }]);
            expect(ui.chat.isReported(line)).toBe(true);

            expect(ui.chat.reportLine(line)).toBe(false);
            expect(ui.session.reports).toHaveLength(1);
        } finally {
            ui.done();
        }
    });

    it('names a party-mate heard through the world by their WORLD id, not the party id the log keys', async () => {
        const ui = await inWorld();
        try {
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Mate', badge: '⚪', wid: 'w-mate' }]);
            TestBed.tick();
            // The party room's copy first, then the world's duplicate.
            ui.session.onChat?.(talk('rude words', 0), 'p-mate', 'party');
            ui.session.onChat?.(talk('rude words', 0), 'w-mate', 'world');
            const [line] = ui.chat.entries();
            expect(line.peerId).toBe('p-mate');
            expect(ui.chat.reportLine(line)).toBe(true);
            expect(ui.session.reports).toEqual([{ peer: 'w-mate', line: 'rude words' }]);
        } finally {
            ui.done();
        }
    });

    it('offers nothing to report on our own lines, Quick Chat, emotes or a line only the party carried', async () => {
        const ui = await inWorld();
        try {
            ui.session.join('QK7PW3');
            ui.session.peers.set([{ peerId: 'p-mate', name: 'Team Mate', badge: '⚪' }]);
            TestBed.tick();
            ui.chat.sendTeamTalk('my own line');
            ui.session.onChat?.(quick(1), 'w-stranger', 'world');
            ui.session.onChat?.({ k: 'e', p: 'emoji.happy', t: '', ts: 1002, seq: 2 }, 'w-stranger', 'world');
            ui.session.onChat?.(talk('party only', 3), 'p-mate', 'party');
            // Three lines: the emote is performed, not logged.
            expect(ui.chat.entries()).toHaveLength(3);
            for (const entry of ui.chat.entries()) {
                expect(ui.chat.canReport(entry), entry.text).toBe(false);
                expect(ui.chat.reportLine(entry), entry.text).toBe(false);
            }
            expect(ui.session.reports).toEqual([]);
        } finally {
            ui.done();
        }
    });

    it('offers nothing with BALANCE.worldChatReport off, or once the world is gone', async () => {
        const ui = await inWorld();
        const restoreFlag = reportFlag(false);
        try {
            ui.session.onChat?.(talk('mean', 0), 'w-stranger', 'world');
            const [line] = ui.chat.entries();
            expect(ui.chat.canReport(line)).toBe(false);
            restoreFlag();
            expect(ui.chat.canReport(line)).toBe(true);
            ui.session.leaveWorld();
            expect(ui.chat.canReport(line)).toBe(false);
            expect(ui.chat.reportLine(line)).toBe(false);
            expect(ui.session.reports).toEqual([]);
        } finally {
            restoreFlag();
            ui.done();
        }
    });

    it('keeps under the relay’s report budget, and a report that cannot leave is not marked', async () => {
        const ui = await inWorld();
        try {
            const burst = BALANCE.worldChatReportBurst;
            for (let seq = 0; seq <= burst; seq++) {
                ui.session.onChat?.(talk(`line ${seq}`, seq), 'w-stranger', 'world');
            }
            const lines = ui.chat.entries();
            expect(lines).toHaveLength(burst + 1);
            for (const line of lines.slice(0, burst)) expect(ui.chat.reportLine(line)).toBe(true);
            const last = lines[burst];
            expect(ui.chat.reportLine(last)).toBe(false);
            expect(ui.chat.isReported(last)).toBe(false);

            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + BALANCE.worldChatReportWindowMs + 1);
            ui.session.reportLeaves = false;
            expect(ui.chat.reportLine(last)).toBe(false);
            expect(ui.chat.isReported(last)).toBe(false);
            ui.session.reportLeaves = true;
            expect(ui.chat.reportLine(last)).toBe(true);
            expect(ui.session.reports).toHaveLength(burst + 1);
        } finally {
            vi.restoreAllMocks();
            ui.done();
        }
    });
});

/**
 * The chat gate is the Charter's `chat` row (doc 19 §3.1 row 1: the guild
 * induction, or Bronze rank) — the interim `BALANCE.chatEnabled` switch is
 * gone — OR an active party (doc 51 §4). Forgotten and solo, or forgotten in
 * a world with no party, means every surface is down and nothing is sent,
 * received or emoted. Forgotten in a party is everything an inducted player
 * has: Play Together is ungated, so a friend on a newer save joins a host's
 * party and must be able to talk to them (owner report 2026-09-29: "The chat
 * when pressing T doesn't open up for the non host player.").
 */
/**
 * The room's recent chat, which the relay replays as we come into a room
 * (owner 2026-12-10): earlier lines in the log, with no bubble and no unread
 * count, under every receive rule a live line meets, and never twice.
 */
describe('ChatService — the room’s recent chat on entering it', () => {
    const quick = (seq: number) => ({ k: 'q', p: baseQuickChatIds()[0], t: '', ts: 1000 + seq, seq });
    const talk = (text: string, seq: number) => ({ k: 't', p: '', t: text, ts: 1000 + seq, seq });
    const said = (payload: unknown, fromPeerId: string, alias = `Alias ${fromPeerId}`) => ({ payload, fromPeerId, alias });

    async function inWorld() {
        const restore = worldTalk(true);
        const ui = await setup();
        ui.session.enterWorld();
        TestBed.tick();
        return {
            ...ui,
            done: () => {
                ui.release();
                restore();
            },
        };
    }

    it('logs the earlier lines in order, by the pseudonym the relay knew, without bubbles or unread', async () => {
        const ui = await inWorld();
        try {
            ui.session.worldPeers.set([{ peerId: 'w-here', name: 'Brave Lotad', badge: '🥈' }]);
            ui.session.onWorldRecentChat?.([
                said(talk('anyone for Tiny Woods?', 0), 'w-gone', 'Calm Wooper'),
                said(quick(1), 'w-here', 'Brave Lotad'),
            ]);
            const entries = ui.chat.entries();
            expect(entries.map(entry => [entry.name, entry.peerId])).toEqual([
                ['Calm Wooper', 'w-gone'],
                ['Brave Lotad', 'w-here'],
            ]);
            expect(entries.every(entry => ui.chat.isEarlier(entry))).toBe(true);
            expect(entries.map(entry => ui.chat.channelOf(entry))).toEqual(['town', 'town']);
            expect(ui.chat.worldSenderOf(entries[0]!)).toBe('w-gone');
            expect(ui.chat.unread()).toBe(0);
            expect(ui.bubbles).toEqual([]);
            // A replayed stranger's typed line can still be reported.
            expect(ui.chat.canReport(entries[0]!)).toBe(BALANCE.worldChatReport);
        } finally {
            ui.done();
        }
    });

    it('does not show a line twice after a reconnect: the same sender and seq is the same line', async () => {
        const ui = await inWorld();
        try {
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.(quick(0), 'w-a', 'world');
            TestBed.tick();
            ui.session.onWorldRecentChat?.([said(quick(0), 'w-a'), said(quick(1), 'w-a')]);
            const entries = ui.chat.entries();
            expect(entries.map(entry => entry.seq)).toEqual([0, 1]);
            expect(ui.chat.isEarlier(entries[0]!)).toBe(false);
            expect(ui.chat.isEarlier(entries[1]!)).toBe(true);
        } finally {
            ui.done();
        }
    });

    it('keeps the receive rules: mutes, the Team Talk switch, the world’s kinds and party-only lines', async () => {
        const ui = await inWorld();
        try {
            ui.chat.toggleMute('Rude Zubat');
            await ui.chat.setTeamTalkOn(false);
            ui.session.onWorldRecentChat?.([
                said(quick(0), 'w-rude', 'Rude Zubat'),
                said(talk('typed', 1), 'w-b'),
                said({ ...quick(2), c: 'p' }, 'w-c'),
                said({ k: 'e', p: 'emoji.happy', t: '', ts: 1003, seq: 3 }, 'w-d'),
                said({ k: 'x' }, 'w-e'),
            ]);
            const entries = ui.chat.entries();
            // The muted sender's Quick Chat keeps its glyph only, as live.
            expect(entries.map(entry => [entry.peerId, entry.text])).toEqual([['w-rude', '']]);
            expect(ui.bubbles).toEqual([]);
        } finally {
            ui.done();
        }
    });

    it('logs nothing with chat shut by the Charter', async () => {
        const restore = worldTalk(true);
        const ui = await setup({ chatRemembered: false });
        try {
            ui.session.enterWorld();
            ui.session.onWorldRecentChat?.([said(quick(0), 'w-a')]);
            expect(ui.chat.entries()).toEqual([]);
        } finally {
            ui.release();
            restore();
        }
    });
});

describe('ChatService — the Charter gate', () => {
    it('forgotten + solo: chat is off and every send is refused', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            expect(ui.chat.chatEnabled()).toBe(false);
            expect(ui.chat.quickChatReady(), 'no Quick Chat wheel').toBe(false);
            expect(ui.chat.canSend()).toBe(false);

            expect(ui.chat.sendTeamTalk('hello?')).toBe(false);
            // Not even the test hook's bypass — that one is for the per-profile
            // switch, not the feature gate.
            expect(ui.chat.sendTeamTalk('hello?', true)).toBe(false);
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(false);
            expect(ui.chat.sendEmote('emoji.happy')).toBe(false);

            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
            expect(ui.session.sent).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('forgotten + world only: still shut — a world is not a party', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            ui.session.enterWorld();
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);

            expect(ui.chat.chatEnabled()).toBe(false);
            expect(ui.chat.quickChatReady()).toBe(false);
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(false);
            expect(ui.chat.sendEmote('emoji.happy')).toBe(false);
            expect(ui.chat.sendTeamTalk('hello?', true)).toBe(false);

            // A stranger's Quick Chat is not rendered either.
            ui.session.onChat?.(
                { k: 'q', p: baseQuickChatIds()[0], t: '', ts: 1000, seq: 0 },
                'w-a',
                'world',
            );

            expect(ui.chat.entries()).toEqual([]);
            expect(ui.bubbles).toEqual([]);
            expect(ui.session.sent).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('forgotten + party: Team Talk, Quick Chat and emotes send, and a peer is heard', async () => {
        const ui = await setup({ chatRemembered: false });
        try {
            ui.session.join('QK7PW3');

            expect(ui.chat.chatEnabled()).toBe(true);
            expect(ui.chat.quickChatReady(), 'the Quick Chat wheel').toBe(true);
            expect(TestBed.inject(EmoteService).enabled()).toBe(true);

            expect(ui.chat.sendTeamTalk('hello?')).toBe(true);
            ui.chat.resetSession(); // the throttle, not the rule under test
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(true);
            ui.chat.resetSession();
            expect(ui.chat.sendEmote('emoji.happy')).toBe(true);
            expect(ui.session.sent.map(p => p['k'])).toEqual(['t', 'q', 'e']);

            ui.session.peers.set([{ peerId: 'peer-a', name: 'Team Rascal', badge: '⚪' }]);
            ui.session.onChat?.({ k: 't', p: '', t: 'hi!', ts: 1000, seq: 0 }, 'peer-a');
            expect(ui.chat.entries().find(e => e.peerId === 'peer-a')?.text).toBe('hi!');
            expect(ui.bubbles.map(b => b.text)).toContain('hi!');

            // One-way only while the party lasts: gone with it, because the
            // row is still forgotten.
            ui.session.leave();
            expect(ui.chat.chatEnabled()).toBe(false);
            expect(ui.chat.sendTeamTalk('anyone?', true)).toBe(false);
        } finally {
            ui.release();
        }
    });

    it('remembered: leaving the party does not shut it', async () => {
        const ui = await setup();
        try {
            ui.session.join('QK7PW3');
            ui.session.leave();
            expect(ui.chat.chatEnabled()).toBe(true);
            expect(ui.chat.sendTeamTalk('still here')).toBe(true);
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
            expect(ui.bubbles.map(b => b.emoteId)).toEqual(['emoji.happy']);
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

/**
 * The Friends channel (doc 84 §4.3, #7270) over a stand-in for the engine
 * (`FakeFriendMessages`): what is offered, where a line goes, and which lines
 * a conversation holds. The engine's own rules are
 * `friend-messages.service.spec.ts`'s.
 */
describe('ChatService — the Friends channel', () => {
    afterEach(() => vi.useRealTimers());

    type Harness = Awaited<ReturnType<typeof setup>>;

    /** In Zosma, Friends chat on, Ana and Bea online, talking to Ana. */
    async function withAna(options: Parameters<typeof setup>[0] = {}) {
        const ui = await setup(options);
        ui.session.enterWorld();
        ui.messages.enabled.set(true);
        ui.messages.onlineFriendIds.set([42, 43]);
        ui.chat.setChannel('friends');
        ui.chat.setFriend(42);
        TestBed.tick();
        return ui;
    }

    /** Past the shared one-line-a-second throttle. */
    const nextSecond = () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.now() + BALANCE.chatRateLimitMs);
    };
    const spoken = (ui: Harness) => ui.chat.entries().map(entry => [entry.name, entry.text, ui.chat.channelOf(entry)]);

    it('is offered only while a world is held and friends can message us, beside the rooms there are', async () => {
        const ui = await setup();
        try {
            ui.messages.enabled.set(true);
            expect(ui.chat.channels(), 'no world').toEqual([]);
            ui.session.join('QK7PW3');
            expect(ui.chat.channels(), 'a party alone').toEqual([]);
            ui.session.enterWorld();
            expect(ui.chat.channels()).toEqual(['team', 'town', 'friends']);
            ui.session.leave();
            expect(ui.chat.channels()).toEqual(['town', 'friends']);
            expect(ui.chat.channelChoice()).toBe(true);
            ui.messages.enabled.set(false);
            expect(ui.chat.channels()).toEqual(['town']);
            expect(ui.chat.channelChoice()).toBe(false);
        } finally {
            ui.release();
        }
    });

    it('lists the online friends by the friends list’s names, and nobody who is offline', async () => {
        const ui = await withAna();
        try {
            expect(ui.chat.onlineFriends()).toEqual([
                { userId: 43, name: 'Calm Bea #0043' },
                { userId: 42, name: 'Team Ana' },
            ]);
            ui.messages.onlineFriendIds.set([42, 99]);
            expect(ui.chat.onlineFriends()).toEqual([{ userId: 42, name: 'Team Ana' }]);
            expect(ui.chat.friend(), 'the picked friend stays picked offline').toEqual({ userId: 42, name: 'Team Ana' });
            ui.friendsList.set([]);
            expect(ui.chat.friend(), 'and not off the list').toBeNull();
        } finally {
            ui.release();
        }
    });

    it('the dungeon Menu\'s Chat row reads this service, and opens the channel as it was left', async () => {
        const ui = await setup();
        try {
            let asked = 0;
            ui.chat.openRequested.subscribe(() => asked++);
            expect(provideFloorChat()).toEqual({ provide: FLOOR_CHAT, useExisting: ChatService });
            const channel = ui.chat.channel();
            ui.chat.openComposer();
            expect([asked, ui.chat.channel()]).toEqual([1, channel]);
        } finally {
            ui.release();
        }
    });

    it('Message picks the channel and the friend, and asks for the composer, only while they can be reached', async () => {
        const ui = await setup();
        try {
            let asked = 0;
            ui.chat.openRequested.subscribe(() => asked++);
            ui.session.enterWorld();
            ui.messages.onlineFriendIds.set([42]);
            expect(ui.chat.openFriendChat(42), 'Friends chat off').toBe(false);
            ui.messages.enabled.set(true);
            expect(ui.chat.openFriendChat(43), 'offline').toBe(false);
            expect([asked, ui.chat.channel(), ui.chat.friend()]).toEqual([0, 'town', null]);
            expect(ui.chat.openFriendChat(42)).toBe(true);
            expect([asked, ui.chat.channel(), ui.chat.friend()?.userId]).toEqual([1, 'friends', 42]);
            const settings = TestBed.inject(UiSettingsService);
            settings.setChatUi('hide');
            expect(ui.chat.canMessage(42), 'the chat is hidden').toBe(false);
            settings.setChatUi('show');
        } finally {
            ui.release();
        }
    });

    it('mute() mutes a name once, and never undoes it', async () => {
        const ui = await setup();
        try {
            ui.chat.mute('Calm Bea #0043');
            ui.chat.mute('Calm Bea #0043');
            expect(ui.chat.isMuted('Calm Bea #0043')).toBe(true);
        } finally {
            ui.release();
        }
    });

    it('sends Team Talk and Quick Chat to the friend alone, filtered, with no bubble over anybody', async () => {
        const ui = await withAna();
        try {
            ui.session.join('QK7PW3');
            expect(ui.chat.sendTeamTalk('  what a shit move ')).toBe(true);
            nextSecond();
            const phraseId = baseQuickChatIds()[0];
            expect(ui.chat.sendQuickChat(phraseId)).toBe(true);
            expect(ui.messages.sent.map(({ to, payload }) => [to, payload.k, payload.p, payload.t])).toEqual([
                [42, 't', '', 'what a ♪♪♪ move'],
                [42, 'q', phraseId, ''],
            ]);
            expect(ui.session.sent, 'neither room hears it').toEqual([]);
            expect(ui.bubbles).toEqual([]);
            expect(ui.chat.entries().map(entry => [ui.chat.channelOf(entry), entry.direct?.name])).toEqual([
                ['friends', 'Team Ana'],
                ['friends', 'Team Ana'],
            ]);
        } finally {
            ui.release();
        }
    });

    it('shares the one send throttle, and an emote still goes to the room', async () => {
        const ui = await withAna();
        try {
            expect(ui.chat.sendTeamTalk('one')).toBe(true);
            expect(ui.chat.sendTeamTalk('two'), 'inside the same second').toBe(false);
            nextSecond();
            expect(ui.chat.sendEmote('anim.nap')).toBe(true);
            expect(ui.messages.sent).toHaveLength(1);
            expect(ui.session.sent).toEqual([expect.objectContaining({ k: 'e', p: 'anim.nap' })]);
        } finally {
            ui.release();
        }
    });

    it('sends and logs nothing with nobody picked, or when the frame did not leave', async () => {
        const ui = await withAna();
        try {
            ui.chat.setFriend(null);
            expect(ui.chat.sendTeamTalk('anyone?')).toBe(false);
            ui.chat.setFriend(42);
            ui.messages.leaves = false;
            expect(ui.chat.sendTeamTalk('hello?')).toBe(false);
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.session.sent).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('never says a friend’s line to a room when Friends goes away: nothing leaves until a channel is picked', async () => {
        const ui = await withAna();
        try {
            ui.session.join('QK7PW3');
            ui.messages.reachable.set(false);
            expect(ui.chat.lostChannel()).toBe('friends');
            expect(ui.chat.sendTeamTalk('for Ana only')).toBe(false);
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(false);
            expect(ui.session.sent).toEqual([]);
            ui.messages.reachable.set(true);
            expect(ui.chat.channel(), 'back, it is where the player left it').toBe('friends');
            ui.messages.reachable.set(false);
            ui.chat.setChannel('town');
            expect(ui.chat.sendTeamTalk('hello all')).toBe(true);
            expect(ui.session.sent).toHaveLength(1);
        } finally {
            ui.release();
        }
    });

    it('with Team Talk off, no free text goes to a friend, and the engine is told to drop theirs', async () => {
        const ui = await withAna();
        try {
            expect(ui.messages.acceptsFreeText()).toBe(true);
            await ui.chat.setTeamTalkOn(false);
            expect(ui.messages.acceptsFreeText()).toBe(false);
            expect(ui.chat.sendTeamTalk('hello')).toBe(false);
            expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(true);
            expect(ui.messages.sent.map(({ payload }) => payload.k)).toEqual(['q']);
        } finally {
            ui.release();
        }
    });

    it('logs a friend’s line on whatever channel is up, tagged, unread and announced, with no bubble', async () => {
        const ui = await withAna();
        try {
            ui.chat.setChannel('town');
            const heard: string[] = [];
            ui.chat.directReceived.subscribe(entry => heard.push(entry.text));
            ui.messages.arrive(43, 'at the pond');
            expect(spoken(ui)).toEqual([['Calm Bea #0043', 'at the pond', 'friends']]);
            expect(heard).toEqual(['at the pond']);
            expect(ui.chat.unread()).toBe(1);
            expect(ui.bubbles).toEqual([]);
            expect(ui.chat.waiting().get(43)).toBe(1);

            // Opening Bea's conversation reads it.
            ui.chat.panelOpen.set(true);
            ui.chat.setChannel('friends');
            ui.chat.setFriend(43);
            TestBed.tick();
            expect(ui.chat.waiting().size).toBe(0);
        } finally {
            ui.release();
        }
    });

    it('a conversation is what this device kept, then this session’s lines, each once and nobody else’s', async () => {
        const ui = await withAna();
        try {
            ui.messages.keep(42, { at: 10, t: 'yesterday' });
            ui.messages.keep(42, { at: 11, dir: 'out', k: 'q', p: baseQuickChatIds()[0], delivered: false });
            ui.messages.keep(42, { at: 12, k: 'q', p: 'a.phrase.of.a.later.build' });
            ui.messages.keep(43, { at: 13, t: 'not Ana' });
            ui.messages.arrive(42, 'today');
            ui.chat.sendTeamTalk('hello');
            ui.messages.arrive(43, 'not Ana either');

            const { kept, live } = ui.chat.conversation();
            expect(kept.map(entry => [entry.peerId, entry.text, entry.direct?.undelivered])).toEqual([
                ['dm:42', 'yesterday', false],
                ['self', quickChatKey(baseQuickChatIds()[0]), true],
            ]);
            expect(live.map(entry => entry.text)).toEqual(['today', 'hello']);
        } finally {
            ui.release();
        }
    });

    it('a muted friend’s words show neither live nor read back', async () => {
        const ui = await withAna();
        try {
            ui.messages.keep(42, { at: 10, t: 'rude' });
            ui.messages.keep(42, { at: 11, k: 'q', p: baseQuickChatIds()[0] });
            ui.chat.toggleMute('Team Ana');
            ui.messages.arrive(42, 'rude again');
            const { kept, live } = ui.chat.conversation();
            expect(kept.map(entry => [entry.kind, entry.text])).toEqual([['q', '']]);
            expect(live).toEqual([]);
        } finally {
            ui.release();
        }
    });

    it('marks the line the relay could not deliver, and says to whom without saying why', async () => {
        const ui = await withAna();
        try {
            const failed: unknown[] = [];
            ui.chat.directFailed.subscribe(friend => failed.push(friend));
            ui.chat.sendTeamTalk('are you there');
            ui.messages.refuse(42);
            expect(ui.chat.entries()[0].direct?.undelivered).toBe(true);
            expect(failed).toEqual([{ userId: 42, name: 'Team Ana' }]);
        } finally {
            ui.release();
        }
    });

    it('keeps direct messages through a party and a world change, and drops them with their history', async () => {
        const ui = await withAna();
        try {
            ui.session.worldPeers.set([{ peerId: 'w-a', name: 'Brave Lotad', badge: '⚪' }]);
            ui.session.onChat?.({ k: 'q', p: baseQuickChatIds()[0], t: '', ts: 1, seq: 0 }, 'w-a', 'world');
            ui.messages.arrive(42, 'from Ana');
            ui.messages.arrive(43, 'from Bea');
            ui.session.join('QK7PW3');
            TestBed.tick();
            expect(ui.chat.entries()).toHaveLength(3);
            ui.session.enterWorld('other');
            TestBed.tick();
            expect(ui.chat.entries().map(entry => entry.text)).toEqual(['from Ana', 'from Bea']);
            ui.messages.cleared.next([43]);
            expect(ui.chat.entries().map(entry => entry.text)).toEqual(['from Ana']);
            ui.messages.clearAll();
            expect(ui.chat.entries()).toEqual([]);
            expect(ui.chat.unread()).toBe(0);
        } finally {
            ui.release();
        }
    });

    it('reports a friend’s typed line by account, once, while the relay still remembers it', async () => {
        const ui = await withAna();
        try {
            ui.messages.keep(42, { at: 10, t: 'kept from before' });
            ui.messages.arrive(42, 'rude');
            ui.chat.sendTeamTalk('mine');
            const { kept, live: [theirs, ours] } = ui.chat.conversation();
            expect(ui.chat.canReport(kept[0]), 'read back').toBe(false);
            expect(ui.chat.canReport(ours), 'our own').toBe(false);
            expect(ui.chat.canReport(theirs)).toBe(true);
            expect(ui.chat.reportLine(theirs)).toBe(true);
            expect(ui.session.dmReports).toEqual([{ from: '42', line: 'rude' }]);
            expect(ui.session.reports).toEqual([]);
            expect(ui.chat.reportLine(theirs)).toBe(false);
            vi.useFakeTimers({ toFake: ['Date'] });
            vi.setSystemTime(theirs.ts + WORLD_REPORT_WINDOW_MS);
            expect(ui.chat.canReport(theirs), 'past the relay’s window').toBe(false);
        } finally {
            ui.release();
        }
    });

    it('the reset puts nobody on the channel', async () => {
        const ui = await withAna();
        try {
            ui.chat.resetSession();
            expect(ui.chat.channel()).toBe('town');
            expect(ui.chat.friend()).toBeNull();
        } finally {
            ui.release();
        }
    });
});

/**
 * The Guild channel (doc 102 §4, idea 3) over a stand-in for the engine
 * (`FakeGuildMessages`), whose own rules are
 * `guild-messages.service.spec.ts`'s.
 */
describe('ChatService — the Guild channel', () => {
    afterEach(() => vi.useRealTimers());

    const noor = guildmate(42, 'Brave Totodile #0042', 'Team Tidepool');
    const kit = guildmate(43, 'Calm Umbreon #0043');

    async function onGuild(run: (ui: Awaited<ReturnType<typeof setup>>) => void | Promise<void>) {
        const ui = await setup();
        try {
            ui.session.enterWorld();
            ui.guild.enabled.set(true);
            ui.chat.setChannel('guild');
            await run(ui);
        } finally {
            ui.release();
        }
    }

    const nextSecond = () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(Date.now() + BALANCE.chatRateLimitMs);
    };

    it('is the fourth channel, offered only while the engine has it', () => onGuild(ui => {
        ui.session.join('QK7PW3');
        ui.messages.enabled.set(true);
        expect(ui.chat.channels()).toEqual(['team', 'town', 'friends', 'guild']);
        ui.guild.enabled.set(false);
        expect(ui.chat.channels()).toEqual(['team', 'town', 'friends']);
        ui.session.leaveWorld();
        ui.guild.enabled.set(true);
        expect(ui.chat.channels(), 'no world').toEqual([]);
    }));

    it('sends Team Talk and Quick Chat to the Guild alone, filtered, with no bubble over anybody', () => onGuild(ui => {
        ui.session.join('QK7PW3');
        expect(ui.chat.sendTeamTalk('  what a shit move ')).toBe(true);
        expect(ui.chat.sendTeamTalk('two'), 'the one send throttle').toBe(false);
        nextSecond();
        expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(true);
        expect(ui.guild.sent.map(({ k, t }) => [k, t])).toEqual([['t', 'what a ♪♪♪ move'], ['q', '']]);
        expect([ui.session.sent, ui.messages.sent, ui.bubbles]).toEqual([[], [], []]);
        expect(ui.chat.entries().map(entry => ui.chat.channelOf(entry))).toEqual(['guild', 'guild']);
    }));

    it('never says a Guild line to a room when the channel goes away', () => onGuild(ui => {
        ui.session.join('QK7PW3');
        ui.guild.reachable.set(false);
        expect(ui.chat.lostChannel()).toBe('guild');
        expect(ui.chat.sendTeamTalk('for the Guild only')).toBe(false);
        expect(ui.session.sent).toEqual([]);
        ui.guild.reachable.set(true);
        expect([ui.chat.lostChannel(), ui.chat.channel()]).toEqual([null, 'guild']);
        ui.guild.leaves = false;
        expect(ui.chat.sendTeamTalk('hello?'), 'the frame did not leave').toBe(false);
        expect(ui.chat.entries()).toEqual([]);
    }));

    it('logs a guildmate’s line by the roster’s name, tagged, unread and announced, with no bubble', () => onGuild(ui => {
        ui.chat.setChannel('town');
        const heard: string[] = [];
        ui.chat.directReceived.subscribe(entry => heard.push(entry.text));
        ui.guild.arrive(noor, 'raid tonight?');
        const [line] = ui.chat.entries();
        expect([line.name, line.text, ui.chat.channelOf(line)]).toEqual([noor.name, 'raid tonight?', 'guild']);
        expect([heard, ui.chat.unread(), ui.bubbles]).toEqual([['raid tonight?'], 1, []]);
    }));

    it('does not hear somebody muted, by either of their names', () => onGuild(ui => {
        ui.chat.toggleMute(kit.name);
        ui.chat.toggleMute(noor.teamName);
        ui.guild.arrive(kit, 'one');
        ui.guild.arrive(noor, 'two');
        expect(ui.chat.entries()).toEqual([]);
    }));

    it('marks our latest Guild line as heard by nobody, and says so', () => onGuild(ui => {
        let said = 0;
        ui.chat.guildUnheard.subscribe(() => said++);
        ui.chat.sendTeamTalk('first');
        nextSecond();
        ui.chat.sendTeamTalk('second');
        ui.guild.arrive(noor, 'hello', Date.now() + 1);
        ui.guild.unheard.next();
        expect(ui.chat.entries().map(entry => [entry.text, entry.guild?.unheard])).toEqual([
            ['first', false], ['second', true], ['hello', false],
        ]);
        expect(said).toBe(1);
    }));

    it('keeps Guild lines through a party and a world change, and drops them by player or all', () => onGuild(ui => {
        ui.guild.arrive(noor, 'from Noor');
        ui.guild.arrive(kit, 'from Kit');
        ui.chat.sendTeamTalk('mine');
        ui.session.join('QK7PW3');
        TestBed.tick();
        ui.session.enterWorld('other');
        TestBed.tick();
        expect(ui.chat.entries()).toHaveLength(3);
        ui.guild.cleared.next(noor.userId);
        expect(ui.chat.entries().map(entry => entry.text)).toEqual(['from Kit', 'mine']);
        ui.guild.cleared.next('all');
        expect([ui.chat.entries(), ui.chat.unread()]).toEqual([[], 0]);
    }));

    it('reports a guildmate’s typed line by account, once, and never our own', () => onGuild(ui => {
        ui.guild.arrive(noor, 'rude');
        ui.chat.sendTeamTalk('mine');
        const [theirs, ours] = ui.chat.entries();
        expect(ui.chat.canReport(ours)).toBe(false);
        expect(ui.chat.reportLine(theirs)).toBe(true);
        expect(ui.chat.reportLine(theirs)).toBe(false);
        expect(ui.session.dmReports).toEqual([{ from: '42', line: 'rude' }]);
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(theirs.ts + WORLD_REPORT_WINDOW_MS);
        expect(ui.chat.canReport(theirs), 'past the relay’s window').toBe(false);
    }));

    it('with Team Talk off, no free text goes out, and the engine is told to drop theirs', () => onGuild(async ui => {
        await ui.chat.setTeamTalkOn(false);
        expect(ui.guild.acceptsFreeText()).toBe(false);
        expect(ui.chat.sendTeamTalk('hello')).toBe(false);
        expect(ui.chat.sendQuickChat(baseQuickChatIds()[0])).toBe(true);
    }));
});
