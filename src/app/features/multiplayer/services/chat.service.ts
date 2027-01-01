import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslationService } from '@singularity/ngx-utils';
import { WORLD_REPORT_WINDOW_MS, type PlayerCard } from '@singularity/pmd-contracts';
import { Subject, type Observable } from 'rxjs';
import { FriendMessagesService, type ReceivedFriendMessage } from './friend-messages.service';
import { FriendsService } from './friends.service';
import { GuildMessagesService, type ReceivedGuildMessage } from './guild-messages.service';
import { PartySessionService } from './party-session.service';
import type { ArrivedVia, PeerPresence, WorldRecentChatLine } from './party-session.service';
import { SaveService } from '../../../core/services/save/save.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { FeatureGateService } from '../../town/services/feature-gate.service';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getEmoteDef } from '../../../shared/config/emotes/emote-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import {
    baseQuickChatIds,
    findQuickChatGroup,
    quickChatKey,
} from '../config/quick-chat.config';
import { rankForRp } from '../../../shared/lib/rank/rank-engine';
import { ChatLog } from '../lib/chat/chat-log';
import type { ChatSenderInfo } from '../lib/chat/chat-log';
import {
    CHAT_SELF,
    ChatSendThrottle,
    chatLineSpeech,
    directPeerId,
    guildPeerId,
    hashTeamName,
    worldCarriesChatKind,
} from '../lib/chat/chat-protocol';
import type { ChatChannel, ChatEntry, ChatPayload } from '../lib/chat/chat-protocol';
import type { DmLine } from '../lib/dm/dm-history';
import { filterChatText } from '../../../shared/lib/chat-filter/chat-filter';
import type { EventMap, TypedEventEmitter } from '../../../shared/events/event-types';
import { DEFAULT_TEAM_NAME } from '../../../shared/lib/team/team-name';

/**
 * profile.settings keys (flat scalars — the settings object is
 * Record<string, scalar>).
 *
 * `teamTalk` is doc 23 §7's name and its semantics are **default on**:
 * absent reads as ON, and only an explicit `false` turns it off. T1 shipped
 * a `teamTalkOptIn` key with the opposite default, which is what made chat
 * unfindable in the 2026-09-12 playtest — the owner had to discover a pill,
 * open a panel and confirm a dialog before an input existed, and until they
 * did, incoming Team Talk was dropped on receive too. The old key is left
 * unread rather than migrated: it only ever held `true` for someone who
 * opted in (which the new default already gives them) and `false`/absent for
 * everyone who never found the switch.
 */
const SETTING_TEAM_TALK = 'teamTalk';
const SETTING_MUTES = 'chatMutedNameHashes';
/**
 * How long an incoming line waits for its sender's PRESENCE before it is
 * given up on, and how many of them may wait at once (per sender).
 *
 * Chat and presence are two Trystero actions on one room, and nothing orders
 * them: the first thing a joiner says routinely overtakes the presence packet
 * that names them. `receive` below needs the name (mutes are by team name),
 * so it used to drop those lines — permanently, even though the presence that
 * would have made them renderable landed a fraction of a second later. That
 * is the "I say hi the moment I join and he never sees it, while everything
 * he sends reaches me" report (owner, 2026-09-21), and it is one-sided for a
 * structural reason: the peer already in the room answers `onPeerJoin` with
 * presence, so the JOINER knows them before their first line arrives, and the
 * joiner's own presence is still in flight the other way.
 *
 * The window is generous next to `BALANCE.partyPresenceIntervalMs` (3s) so a single lost
 * heartbeat still resolves, and the queue is small because the send throttle
 * caps a peer at one line per second — anything beyond this is not a greeting
 * race, it is a peer talking at a client that never learned who they are.
 */
const PENDING_PRESENCE_MS = 10_000;
const PENDING_PER_PEER = 8;
/**
 * Where Quick Chat unlocks lived before `pmdTownRecords.quickChatUnlocked`:
 * a comma-joined string in profile.settings. Read on every load and never
 * written again — a save from before the move keeps its unlocks without a
 * schema bump or a migration, and the next load copies them across.
 */
const LEGACY_SETTING_UNLOCKED = 'quickChatUnlocked';

/**
 * Which conversation a line belongs to (doc 50 §7a.4): the world we hold
 * (its id; `''` while the first `welcome` is still on its way; null when we
 * hold none) and the party code (null outside a party).
 */
interface ChatScope {
    world: string | null;
    party: string | null;
}

/**
 * Is `next` still the world `prev` was? Only the one transition that is not
 * a change: `''` → an id, which is the world we asked to join answering
 * `welcome`. Everything else — join, leave, a move to another world — is.
 */
function sameWorld(prev: string | null, next: string | null): boolean {
    return prev === next || (prev === '' && next !== null);
}

/** A friend as the Friends channel names them: the friends list's own name. */
export interface ChatFriend {
    userId: number;
    name: string;
}

/** The name the friends list shows a friend by: their team, else their pseudonym. */
function chatFriend(card: Pick<PlayerCard, 'userId' | 'teamName' | 'alias'>): ChatFriend {
    return { userId: card.userId, name: card.teamName || card.alias };
}

/** A line routed by account, not said in a room: a direct message or a Guild line. */
function byAccount(entry: ChatEntry): boolean {
    return entry.direct !== undefined || entry.guild !== undefined;
}

/** Which line of a conversation this is, for telling a kept row from its live entry. */
function directLineKey(ours: boolean, at: number): string {
    return `${ours ? 'out' : 'in'}:${at}`;
}

/** Who a line is from, as the log records them. */
interface ResolvedSender {
    /** The log's key for them: a party-mate's PARTY id whichever room carried it. */
    id: string;
    info: ChatSenderInfo;
}

function senderInfo(peer: PeerPresence): ChatSenderInfo {
    return { name: peer.name, badge: peer.badge, rankTier: peer.rankTier ?? 0 };
}

/**
 * Party chat state (doc 23): one service owns the session log, the Team
 * Talk opt-in, mutes, the send throttle, and phrase unlocks. The widget
 * renders its signals; scenes float bubbles off the CHAT_BUBBLE bus event.
 * An emote rides the same throttle and the same wire but is not a log line:
 * the scene performs it and announces it (`onEmote`).
 *
 * Hard rules: session log only (never persisted, cleared with the party),
 * filter on send AND receive, P2P never writes saves (MP-1 — mutes/the Team
 * Talk switch are OUR profile, nothing a peer asserts), and the party code is
 * the consent boundary for free text (doc 23 §7). Sending with no company is
 * local-only and always allowed — see `sendTeamTalk`.
 *
 * Two rooms (doc 50 §7a.4): Quick Chat and emotes reach the world room
 * (strangers standing here) AND the party room. Team Talk does too while
 * `BALANCE.worldTeamTalk` is on (doc 50 §10.4 B, owner 2026-10-21); with it
 * off, Team Talk is party-only and a `t` the world carries is dropped on
 * receive. A party-mate
 * standing here is heard through both, and the log keeps one line — see
 * `resolveSender`.
 *
 * And the Friends channel (doc 84 §4): a direct message to one mutual friend
 * through `FriendMessagesService`, which owns the wire and the history kept
 * on this device. Here it is one more channel: the same throttle, filter,
 * mutes and Team Talk switch, its lines in the same log (`ChatEntry.direct`),
 * and `conversation`, the picked friend's kept lines and then the live ones.
 * Neither a world nor a party change takes its lines, which belong to
 * neither; a cleared history or another account does (`cleared`).
 *
 * And the Guild channel (doc 102 §4, idea 3), through `GuildMessagesService`:
 * one more channel on the same terms, its lines (`ChatEntry.guild`) in the one
 * transcript and kept nowhere. Another Guild or another account takes them.
 */
@Injectable({ providedIn: 'root' })
export class ChatService {
    private readonly session = inject(PartySessionService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly gates = inject(FeatureGateService);
    private readonly records = inject(TownRecordsService);
    private readonly uiSettings = inject(UiSettingsService);
    private readonly friendMessages = inject(FriendMessagesService);
    private readonly friends = inject(FriendsService);
    private readonly guildMessages = inject(GuildMessagesService);

    /**
     * The chat feature gate: the Charter's 'chat' row (doc 19 §3.1 row 1 —
     * guild induction, or Bronze rank), so every chat surface, the Charter
     * page and the Guildmaster agree on whether the team has chat — OR an
     * active party (doc 51 §4). Play Together is ungated, so a friend on a
     * newer save can join a party whose host has chat; without the second
     * half they had no pill, no T and nothing received (owner report
     * 2026-09-29). Being in a party opens everything an inducted player
     * has, the world's two-room routing included; solo, and a world with no
     * party, stay behind the Charter. Leaving the party shuts it again only
     * if the row is still forgotten.
     *
     * A signal rather than `isRemembered()` itself because the surfaces read
     * it synchronously (templates, `computed`s, the send guards). It is
     * `FeatureGateService.remembered()`, which every `isRemembered()` /
     * `refresh()` keeps current — the constructor asks once, the square asks
     * on every entry and after the induction, the doors ask on every walk-up.
     * It reads false until the first evaluation lands, so a surface appears
     * a moment after boot rather than flashing away; and remembering is
     * one-way, so once open it cannot close under a player mid-sentence —
     * nor can the party half, while the party lasts.
     */
    readonly chatEnabled = computed(
        () => this.gates.remembered().chat || this.session.isActive(),
    );

    private readonly log = new ChatLog(
        phraseId => this.trans.instant(quickChatKey(phraseId)) as string,
        BALANCE.chatLogCap,
        nameKey => this.trans.instant(nameKey) as string,
    );
    private readonly throttle = new ChatSendThrottle();
    private seq = 0;
    /**
     * Lines waiting for their sender's presence — see PENDING_PRESENCE_MS.
     * Keyed `via:peerId`, because a world id and a party id are two
     * namespaces and the same person holds one of each.
     *
     * Each line carries the (world, party) scope it was said under. That is
     * not belt and braces: the log rule below cannot do this job, because a
     * line parked under one scope and flushed under the next would otherwise
     * land in a conversation it was never part of. Stamping the scope answers
     * "does this still belong here?" at the moment it is asked.
     */
    private readonly pending = new Map<
        string,
        {
            fromPeerId: string;
            via: ArrivedVia;
            lines: { payload: ChatPayload; at: number; scope: ChatScope }[];
        }
    >();
    /**
     * Lines the world could hear: every one the world room carried to us,
     * and our own lines of a kind the world carries (`worldChatKinds`) said
     * while we held a world. A party change keeps exactly these (doc 50
     * §7a.4) — never a party-mate's line heard only through the party room.
     */
    private readonly worldLines = new WeakSet<ChatEntry>();
    /**
     * The WORLD peer id each line the world room carried to us came from (its
     * `msg.from`, or a replayed line's `from`), which is what a report names
     * (audit WORLD-03) and what a friend request is asked through (#4541).
     * Not the log's key: a party-mate's line is logged under their party id.
     */
    private readonly worldSenders = new WeakMap<ChatEntry, string>();
    /**
     * Lines the relay replayed as the room's recent chat (owner 2026-12-10):
     * said before we came in, so they float no bubble, count as no unread
     * line and are not announced as new.
     */
    private readonly earlier = new WeakSet<ChatEntry>();
    /** Each line's channel (doc 84), fixed when it lands — see `channelOf`. */
    private readonly lineChannels = new WeakMap<ChatEntry, ChatChannel>();
    /** Lines reported this session — the local "Reported" (the relay never answers). */
    private readonly _reported = signal<ReadonlySet<ChatEntry>>(new Set());
    /** When the last few reports left, oldest first — `BALANCE.worldChatReportBurst`. */
    private reportTimes: number[] = [];
    /** The scope the log currently belongs to — see `applyScope`. */
    private logScope: ChatScope;

    private readonly _entries = signal<readonly ChatEntry[]>([]);
    readonly entries = this._entries.asReadonly();

    /** Unread lines while the widget is collapsed (pill badge). */
    private readonly _unread = signal(0);
    readonly unread = this._unread.asReadonly();
    readonly panelOpen = signal(false);
    /** The log is on Dungeon (widget-mirrored): an open one shows no chat, so what others say still counts as unread. */
    readonly linesHidden = signal(false);
    /** Quick Chat wheel open (widget-mirrored) — arrows navigate phrases,
     *  so movement must be captured exactly like the dungeon move wheel. */
    readonly wheelOpen = signal(false);
    /**
     * Emote wheel open (doc 23 §11.2). Lives HERE rather than on
     * `EmoteService` because `inputCaptured()` below is what every scene's
     * `isUiCaptured` closure calls, and a second capture source the scenes
     * each had to learn about is exactly the kind of thing one of them
     * forgets — which reads as "the arrow keys walk the player while the
     * wheel is open". `EmoteService.wheelOpen` IS this signal.
     */
    readonly emoteWheelOpen = signal(false);
    /**
     * True while the widget's SELECT toggle would act (widget-mirrored, from
     * its own `visible() && !pickerBlocked()`). The report shortcut shares
     * SELECT and reads this to leave the press to chat, so the two never
     * disagree about who owns it.
     */
    readonly selectToggleLive = signal(false);

    /**
     * The dungeon Menu lists a Chat row (widget-mirrored): alone on a floor,
     * by touch, the panel there is the log only. Read through `FLOOR_CHAT`.
     */
    readonly menuOffered = signal(false);

    /**
     * Free-text Team Talk, on unless the player turned it off in the audio
     * settings' Chat section. Starts `true` (not "unknown") so free text that
     * lands in the gap before the profile is first read still renders —
     * `ChatLog.teamTalkEnabled` gates RECEIVING as well as sending.
     */
    readonly teamTalkOn = signal(true);

    /**
     * The channels there are to pick from now (doc 84), in the switch's
     * order: Team and Town with a party AND a world (§3), Town alone in a
     * world, and beside it Friends while friends can message us (§4.3) and
     * Guild while the player has that channel on (doc 102 §4, idea 3).
     */
    readonly channels = computed<readonly ChatChannel[]>(() => {
        if (!this.session.inWorld()) return [];
        const channels: ChatChannel[] = this.session.isActive() ? ['team', 'town'] : ['town'];
        if (this.chatEnabled() && this.friendMessages.available()) channels.push('friends');
        if (this.chatEnabled() && this.guildMessages.available()) channels.push('guild');
        return channels;
    });

    /** Is there a choice of channel at all? */
    readonly channelChoice = computed(() => this.channels().length > 1);

    /**
     * What the player picked, which outlives the channel itself: a world
     * that comes back finds them where they were. It starts on `town`, so
     * nothing changes for a player who never touches the switch, and lasts
     * the session (never saved: a switch that silently survived a reload
     * would be a line said to the wrong room).
     */
    private readonly pickedChannel = signal<ChatChannel>('town');

    /** Where the next line goes: the pick while it is there to pick, else `town`, every line's way before doc 84. */
    readonly channel = computed<ChatChannel>(() => {
        const picked = this.pickedChannel();
        return this.channelChoice() && this.channels().includes(picked) ? picked : 'town';
    });

    /**
     * Friends or Guild was picked and is no longer there (the world dropped,
     * a sign out, the switch turned off, the Guild left): which one, else
     * null. Nothing is sent until the player picks a channel again
     * (`setChannel`): a line typed for a friend or the Guild must not go out
     * to a party or a town because the relay blinked.
     */
    readonly lostChannel = computed<'friends' | 'guild' | null>(() => {
        const picked = this.pickedChannel();
        return (picked === 'friends' || picked === 'guild') && this.channel() !== picked ? picked : null;
    });

    /** The friends a direct message would reach right now, by name: the picker's rows. */
    readonly onlineFriends = computed<readonly ChatFriend[]>(() => {
        const online = new Set(this.friendMessages.onlineFriendIds());
        return (this.friends.friends() ?? [])
            .filter(card => online.has(card.userId))
            .map(chatFriend)
            .sort((a, b) => a.name.localeCompare(b.name));
    });

    private readonly pickedFriend = signal<number | null>(null);
    /**
     * Who the Friends channel talks to, or null while nobody is picked. They
     * stay picked when they go offline (a line to them then says it did not
     * arrive), and not when they leave the friends list.
     */
    readonly friend = computed<ChatFriend | null>(() => {
        const id = this.pickedFriend();
        const card = id === null ? undefined : this.friends.friends()?.find(row => row.userId === id);
        return card ? chatFriend(card) : null;
    });

    private readonly _waiting = signal<ReadonlyMap<number, number>>(new Map());
    /** Lines from each friend since their conversation was last open, so one that came in elsewhere is found. */
    readonly waiting = this._waiting.asReadonly();

    /** The picked friend's rows on this device. Apart from the log, so a town line re-reads no storage. */
    private readonly keptLines = computed<readonly DmLine[]>(() => {
        const friend = this.friend();
        return friend ? this.friendMessages.conversation(friend.userId) : [];
    });

    /**
     * The picked friend's conversation: what this device kept from before
     * (`kept`), then this session's lines (`live`). A kept row whose live
     * entry is still in the log shows once, as the live one.
     */
    readonly conversation = computed<{ kept: readonly ChatEntry[]; live: readonly ChatEntry[] }>(() => {
        const friend = this.friend();
        if (!friend) return { kept: [], live: [] };
        const live = this._entries().filter(entry => entry.direct?.friend === friend.userId);
        const shown = new Set(live.map(entry => directLineKey(entry.peerId === CHAT_SELF, entry.ts)));
        const muted = this.mutedHashes().has(hashTeamName(friend.name));
        const kept = this.keptLines()
            .filter(line => !shown.has(directLineKey(line.dir === 'out', line.at)))
            .map((line, i) => this.keptEntry(line, friend, muted, -1 - i))
            .filter((entry): entry is ChatEntry => entry !== null);
        return { kept, live };
    });

    private readonly _directReceived = new Subject<ChatEntry>();
    /** Each direct message or Guild line as it lands in the log: the widget's announcement, whatever channel is up. */
    readonly directReceived: Observable<ChatEntry> = this._directReceived.asObservable();
    private readonly _openRequested = new Subject<void>();
    /** Open the composer on the channel picked now (`openFriendChat`, `openComposer`): the widget's to do, which owns the panel. */
    readonly openRequested: Observable<void> = this._openRequested.asObservable();
    private readonly _directFailed = new Subject<ChatFriend>();
    /** A line to this friend was not delivered; the relay never says why (doc 84 §4.2). */
    readonly directFailed: Observable<ChatFriend> = this._directFailed.asObservable();
    private readonly _guildUnheard = new Subject<void>();
    /** Our last Guild line reached nobody; the relay never says why (doc 102). */
    readonly guildUnheard: Observable<void> = this._guildUnheard.asObservable();

    private readonly mutedHashes = signal<ReadonlySet<string>>(new Set());
    readonly unlockedPhraseIds = signal<ReadonlySet<string>>(new Set());

    /**
     * Our own name/rank for local log lines (mirrors presence identity).
     * Follows `SaveService.profileChanges`, never a read at boot: the boot
     * read could land before the cloud save was imported, and then every
     * own line said "Rescue Team" for the session (owner, 2026-10-20).
     */
    private selfName = DEFAULT_TEAM_NAME;
    private selfRank = RANK_TIERS[0];
    /** The chat settings the profile stream last carried (see `applyProfile`). */
    private seenSettings: { teamTalk: boolean; mutes: string } | null = null;

    private readonly _inputFocused = signal(false);
    private inputReleasedAt = 0;

    /** EventBus pulls Phaser in — lazy-load so jsdom unit suites that
     *  (transitively) inject this service don't drag the engine along. */
    private bus?: {
        EventBus: TypedEventEmitter<EventMap>;
        AppEvents: { CHAT_BUBBLE: 'chat-bubble' };
    };

    /**
     * Settles when the lazy EventBus import above lands. Nothing in the app
     * waits on it (bubbles are best-effort, `this.bus?.` covers the gap) —
     * it exists so a jsdom spec can await the import instead of letting it
     * resolve after vitest has torn the environment down, which surfaces as
     * an `EnvironmentTeardownError` attributed to whichever spec was last.
     */
    readonly busReady: Promise<void>;

    constructor() {
        this.busReady = import('../../../shared/events')
            .then(m => void (this.bus = m))
            .catch(() => undefined);
        this.session.onChat = (payload, fromPeerId, via) =>
            this.receive(payload, fromPeerId, via ?? 'party');
        this.session.onWorldRecentChat = lines => this.receiveRecent(lines);
        // Evaluates the Charter, which is what `chatEnabled` follows. Total:
        // an unreadable save leaves chat shut, never throws.
        void this.gates.isRemembered('chat');
        void this.refreshUnlocks();
        this.save
            .profileChanges()
            .pipe(takeUntilDestroyed())
            .subscribe({
                next: profile => this.applyProfile(profile),
                error: () => {
                    /* defaults hold — chat still works with Quick Chat basics */
                },
            });

        // Session log only (doc 23, doc 50 §7a.4): a world change wipes the
        // log, a party change drops the party's own lines — there is
        // deliberately no history across parties, worlds or reloads. The
        // send and receive paths apply the same rule before they write, so a
        // line never lands in the tick before this effect catches up.
        this.logScope = this.currentScope();
        effect(() => this.applyScope());

        this.friendMessages.acceptsFreeText = () => this.teamTalkOn();
        this.friendMessages.received.pipe(takeUntilDestroyed()).subscribe(message => this.receiveDirect(message));
        this.friendMessages.unreachable.pipe(takeUntilDestroyed()).subscribe(friend => this.directUndelivered(friend));
        this.friendMessages.cleared.pipe(takeUntilDestroyed()).subscribe(gone => this.dropDirect(gone));
        this.guildMessages.acceptsFreeText = () => this.teamTalkOn();
        this.guildMessages.received.pipe(takeUntilDestroyed()).subscribe(message => this.receiveGuild(message));
        this.guildMessages.unheard.pipe(takeUntilDestroyed()).subscribe(() => {
            if (this.log.markUnheard()) this._entries.set([...this.log.list()]);
            this._guildUnheard.next();
        });
        this.guildMessages.cleared.pipe(takeUntilDestroyed()).subscribe(gone => this.dropGuild(gone));
        // An open conversation is read: nothing in it waits.
        effect(() => {
            const friend = this.friend();
            if (!friend || !this.panelOpen() || this.channel() !== 'friends') return;
            if (this._waiting().has(friend.userId)) this.dropWaiting([friend.userId]);
        });

        // Presence landing is what makes a parked line renderable (see
        // PENDING_PRESENCE_MS). The reads before the early return are the
        // subscription — party presence, the world roster, world presence
        // here — so every presence packet re-runs this, and it is a no-op,
        // not even a map iteration, while nothing is waiting.
        effect(() => {
            this.session.peers();
            this.session.worldRoster();
            this.session.townPeersIn(this.session.localWhereabouts().location);
            if (this.pending.size === 0) return;
            this.flushPending();
        });
    }

    // ─── input capture (doc 23 §4) ───

    /**
     * `grace: false` drops the gate at once: for a release no key is in
     * flight on (a pointer press away from the chat), where the grace below
     * would only cost the player's first step.
     *
     * `holds`: is focus still in what took it? Asked on every read of the
     * gate, because the end of a focus is not always announced: an element
     * removed with focus in it loses it in silence by the HTML standard
     * (Chromium alone sends a `focusout`). A floor's log read on a phone and
     * taken away as the run ended left the gate up with nothing on screen to
     * lower it, and the walker stood still in town (in-game report
     * 2027-01-01).
     */
    setInputFocused(
        focused: boolean,
        { grace = true, holds }: { grace?: boolean; holds?: () => boolean } = {},
    ): void {
        if (!focused && this.focusHeld() && grace) this.inputReleasedAt = Date.now();
        this.focusHolds = focused ? holds : undefined;
        this._inputFocused.set(focused);
    }
    private focusHolds?: () => boolean;

    private focusHeld(): boolean {
        return this._inputFocused() && this.focusHolds?.() !== false;
    }

    /**
     * The widget calls this when a keypress closes any chat UI (input,
     * panel, wheel). A later document listener, or Phaser's window-level
     * keydown, sees the same event after it, so without this grace the same
     * Esc would read "chat closed" and fall through to the Tab menu's
     * Escape-opens-the-menu path (`HubMenuComponent`).
     */
    noteUiClose(): void {
        this.inputReleasedAt = Date.now();
    }

    /**
     * True while the chat panel or another chat control owns input — scenes add this to their isUiCaptured
     * closures so keystrokes never walk the player. Includes a short grace
     * after release: the Esc that closes the input reaches the Phaser
     * keydown listeners on the SAME event, and without the grace it would
     * fall through to the town's Esc → Tab menu (`HubMenuComponent`).
     */
    inputCaptured(): boolean {
        return (
            this.panelOpen() ||
            this.focusHeld() ||
            this.wheelOpen() ||
            this.emoteWheelOpen() ||
            Date.now() - this.inputReleasedAt < 200
        );
    }

    // ─── channels (doc 84) ───

    /** Pick where the next line goes (the widget's channel switch). */
    setChannel(channel: ChatChannel): void {
        this.pickedChannel.set(channel);
    }

    /** Pick who the Friends channel talks to, or nobody. */
    setFriend(userId: number | null): void {
        this.pickedFriend.set(userId);
    }

    /**
     * Would Message reach this friend now (doc 84 §4.3)? They are online, the
     * Friends channel is offered, and there is a chat to open: a player who
     * hid it (Settings → Chat) has none.
     */
    canMessage(userId: number): boolean {
        return (
            this.uiSettings.chatUi() === 'show' &&
            this.channels().includes('friends') &&
            this.onlineFriends().some(friend => friend.userId === userId)
        );
    }

    /**
     * The Message button of the friends list and the player card: the Friends
     * channel, this friend picked, and the composer open on them. The caller
     * takes its own surface down first, since the composer never opens under
     * a dialog. False, and nothing moves, when they cannot be messaged.
     */
    openFriendChat(userId: number): boolean {
        if (!this.canMessage(userId)) return false;
        this.setChannel('friends');
        this.setFriend(userId);
        this._openRequested.next();
        return true;
    }

    /**
     * Open the whole chat on the channel as it stands (the dungeon Menu's
     * Chat row). The caller closes its own surface first, as above.
     */
    openComposer(): void {
        this._openRequested.next();
    }

    /**
     * The channel a log line was said on: `team` when only the party heard
     * it, `town` when it reached a world room too, `friends` for a direct
     * message, `guild` for a Guild line, null for a line said with nobody to
     * hear it (solo, doc 23 §7).
     */
    channelOf(entry: ChatEntry): ChatChannel | null {
        if (entry.direct) return 'friends';
        return entry.guild ? 'guild' : (this.lineChannels.get(entry) ?? null);
    }

    /**
     * Is the next line for the party only although we hold a world? Then it
     * carries `c: 'p'` and the session keeps it off the world room. Outside a
     * world every line is party-only already and carries no marker: the
     * receiver reads the sender's missing `wid` the same way (`remoteChannel`).
     */
    private teamOnly(): boolean {
        return this.channelChoice() && this.channel() === 'team';
    }

    /** The payload as it goes on the wire: marked party-only on the Team channel. */
    private outgoing(payload: ChatPayload, teamOnly: boolean): ChatPayload {
        return teamOnly ? { ...payload, c: 'p' } : payload;
    }

    /**
     * A peer's line: `town` when a world room carried it to us, or when the
     * sender held a world and did not mark it party-only (a party-mate in
     * another room of the town, heard here through the party); `team`
     * otherwise. A build before doc 84 sends no marker, and its lines read as
     * they always went: to the world whenever its sender held one.
     */
    private remoteChannel(payload: ChatPayload, senderId: string, via: ArrivedVia): ChatChannel {
        if (via === 'world') return 'town';
        if (payload.c === 'p') return 'team';
        const wid = this.session.peers().find(peer => peer.peerId === senderId)?.wid;
        return wid ? 'town' : 'team';
    }

    // ─── sending ───

    /** Send a Quick Chat phrase ('context.wait'). False = not sent. */
    sendQuickChat(phraseId: string): boolean {
        if (!this.chatEnabled()) return false;
        if (!findQuickChatGroup(phraseId)) return false;
        if (!this.unlockedPhraseIds().has(phraseId)) return false;
        if (this.lostChannel()) return false;
        if (this.channel() === 'friends') return this.sendDirect('q', phraseId, '');
        if (this.channel() === 'guild') return this.sendGuild('q', phraseId, '');
        const now = Date.now();
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
        // Solo: nothing on the wire (§7). The bubble and the log line below
        // are the whole act — see sendTeamTalk for the owner's reasoning.
        // With company it reaches both rooms: the session sends Quick Chat
        // to the world and the party alike (doc 50 §7a.4).
        this.applyScope();
        // Read once, so the wire and the log line cannot disagree.
        const teamOnly = this.teamOnly();
        if (this.session.hasCompany()) {
            this.session.sendChat(this.outgoing({ k: 'q', p: phraseId, t: '', ts: now, seq }, teamOnly));
        }
        const entry = this.log.addLocal(
            'q',
            { phraseId },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (entry) this.onLocalEntry(entry, teamOnly);
        return entry !== null;
    }

    /**
     * Send Team Talk free text. `force` is the __pmdTestApi hook's bypass
     * of the per-profile switch (never the UI's) — the receiver's own switch
     * still holds.
     *
     * **A party is no longer required** (owner, 2026-09-15: "you should be
     * able to create chat bubbles even if you are alone and not in a party.
     * Team Talk can just include talking to yourself. Makes the world feel
     * more lively when playing alone."). Doc 23 §7's party-room-only rule was
     * about the WIRE, and that half is untouched: with no party there is no
     * Trystero room, no peers, and `session.sendChat` is not called at all.
     * What a solo send does is entirely local — a log line and a bubble over
     * your own Pokemon.
     */
    sendTeamTalk(text: string, force = false): boolean {
        if (!this.chatEnabled()) return false;
        if (!this.teamTalkOn() && !force) return false;
        const trimmed = text.trim().slice(0, BALANCE.chatMaxChars);
        if (!trimmed) return false;
        if (this.lostChannel()) return false;
        if (this.channel() === 'friends') return this.sendDirect('t', '', filterChatText(trimmed));
        if (this.channel() === 'guild') return this.sendGuild('t', '', filterChatText(trimmed));
        const now = Date.now();
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
        this.applyScope();
        const teamOnly = this.teamOnly();
        // Filter on SEND too (doc 19 §6) — receive-side filtering protects
        // us from modified clients; this pass protects everyone else.
        const entry = this.log.addLocal(
            't',
            { text: trimmed },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (!entry) return false;
        // Nobody to hear it → nothing goes on the wire. In a world with the
        // world-talk flag on (doc 50 §10.4 B, owner 2026-10-21: "needs to
        // feel like club penguin") the session sends it to everyone standing
        // here as well as the party; with the flag off it is party-only and
        // the session keeps it off the world room. On the Team channel
        // (doc 84) it is party-only whatever the flag says.
        if (this.session.isActive() || (this.session.inWorld() && worldCarriesChatKind('t'))) {
            this.session.sendChat(this.outgoing({ k: 't', p: '', t: entry.text, ts: now, seq }, teamOnly));
        }
        this.onLocalEntry(entry, teamOnly);
        return true;
    }

    /**
     * A direct message to the picked friend (doc 84 §4.3): the shared
     * throttle, then the relay, then the log. No friend picked, or a frame
     * that did not leave, sends and logs nothing. No bubble: words over a
     * Pokémon in the square read as said to the square.
     */
    private sendDirect(kind: 'q' | 't', phraseId: string, text: string): boolean {
        const friend = this.friend();
        if (!friend) return false;
        return this.sendRelayed(
            { kind, phraseId, text },
            payload => this.friendMessages.send(friend.userId, payload),
            { direct: { friend: friend.userId, name: friend.name, undelivered: false, kept: false } },
        );
    }

    /** A line to the Guild (doc 102 §4, idea 3), on `sendDirect`'s terms. */
    private sendGuild(kind: 'q' | 't', phraseId: string, text: string): boolean {
        return this.sendRelayed({ kind, phraseId, text }, payload => this.guildMessages.send(payload), {
            guild: { from: null, unheard: false },
        });
    }

    /** A line routed by account rather than said in a room: sent, then logged with who it was for. */
    private sendRelayed(
        { kind, phraseId, text }: { kind: 'q' | 't'; phraseId: string; text: string },
        send: (payload: ChatPayload) => boolean,
        audience: Pick<ChatEntry, 'direct' | 'guild'>,
    ): boolean {
        const now = Date.now();
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
        if (!send({ k: kind, p: phraseId, t: text, ts: now, seq })) return false;
        this.applyScope();
        const entry = this.log.addLocal(
            kind,
            { phraseId, text },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (!entry) return false;
        Object.assign(entry, audience);
        this._entries.set([...this.log.list()]);
        return true;
    }

    /**
     * Send an emote (doc 23 §11.3). `emoteId` is a registry id, and nothing
     * else ever goes on the wire for one.
     *
     * Deliberately NOT gated on `teamTalkOn`: that switch is about free
     * text, and an emote is a closed vocabulary — the same reason Quick
     * Chat is not gated on it either. OWNERSHIP is `EmoteService`'s check,
     * not this one; this method is the transport, and `parseChatPayload`'s
     * registry check is what protects a receiver.
     */
    sendEmote(emoteId: string): boolean {
        if (!this.chatEnabled()) return false;
        if (!getEmoteDef(emoteId)) return false;
        const now = Date.now();
        // One throttle for all three kinds — an emote spammer is a chat
        // spammer, and two budgets would let someone be both at once.
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
        // Solo works, on §7's terms: no company → no room → nothing sent.
        // With company, both rooms, as Quick Chat.
        this.applyScope();
        if (this.session.hasCompany()) {
            this.session.sendChat({ k: 'e', p: emoteId, t: '', ts: now, seq });
        }
        // Not a log line (owner 2026-12-03): the emote on the body is the
        // message, so it is only performed (and announced) where it shows.
        const entry = this.log.addLocal(
            'e',
            { phraseId: emoteId },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (entry) this.onEmote(entry, CHAT_SELF);
        return entry !== null;
    }

    /**
     * Would the next line be accepted, or is the throttle still shut
     * (e2e — `__pmdTestApi.chatReady`)? Asking does not spend the budget.
     */
    canSend(): boolean {
        return this.chatEnabled() && this.throttle.ready(Date.now());
    }

    /**
     * Wipe the session's chat state (e2e only — `__pmdTestApi.resetGame`).
     *
     * The same four things a world change wipes (`applyScope`), plus the
     * send THROTTLE, which that rule does not touch because a party or world
     * change is not a reason to forgive a spammer.
     *
     * A page reload used to be how the suite got a clean chat: the log is
     * session-only by design (doc 23) and never persisted, so nothing here
     * is reachable through the save wipe. Once the suite started sharing a
     * page, that left two things crossing between tests — a scrollback the
     * next spec's `chatLog().at(-1)` would read, and a one-second budget
     * that silently refused the next spec's first emote.
     */
    resetSession(): void {
        this.log.clear();
        this._entries.set([]);
        this._unread.set(0);
        this.pending.clear();
        this._reported.set(new Set());
        this.throttle.reset();
        this.reportTimes = [];
        this.panelOpen.set(false);
        this.pickedChannel.set('town');
        this.pickedFriend.set(null);
        this._waiting.set(new Map());
    }

    // ─── receiving ───

    private receive(payload: ChatPayload, fromPeerId: string, via: ArrivedVia): void {
        if (!this.chatEnabled()) return;
        // Free text never comes from strangers (doc 50 §10.4 A). The session
        // already drops it and so does the server; this is the third wall,
        // and the one this service can promise on its own.
        if (via === 'world' && !this.worldCarries(payload)) return;
        // A party-only line (doc 84) never travels the world room; a copy
        // that did is a modified client's, and it is not heard.
        if (via === 'world' && payload.c === 'p') return;
        this.applyScope();
        const sender = this.resolveSender(fromPeerId, via);
        // Presence hasn't landed yet — no name means no mute check is
        // possible, so this cannot render YET. Park it (see
        // PENDING_PRESENCE_MS): dropping it was a permanent loss for a race
        // that resolves itself in well under a second.
        if (!sender) {
            const key = `${via}:${fromPeerId}`;
            const queue = this.pending.get(key) ?? { fromPeerId, via, lines: [] };
            queue.lines.push({ payload, at: Date.now(), scope: this.currentScope() });
            // Oldest out first: a flood is a peer we may never identify, and
            // the newest line is the one still worth showing if we do.
            queue.lines = queue.lines.slice(-PENDING_PER_PEER);
            this.pending.set(key, queue);
            return;
        }
        this.deliver(payload, sender, via, fromPeerId);
    }

    /** Only what the world room carries (`worldChatKinds`) is heard through it. */
    private worldCarries(payload: ChatPayload): boolean {
        return worldCarriesChatKind((payload as { k?: unknown }).k);
    }

    /**
     * Who said it, or null while their presence is still on its way.
     *
     * - Through the party room: a party member, by team name.
     * - Through the world: a party-mate standing here first (their presence
     *   `wid`), logged under their PARTY id and team name — which is what
     *   makes the copy the party room also carried the same (sender, `seq`)
     *   and a duplicate (doc 50 §7.2). Otherwise a stranger, by pseudonym:
     *   their world presence here, or failing that the world roster, which
     *   names everyone in the world and often lands before presence does.
     *
     * Until a party-mate's first presence carrying `wid` lands, their world
     * copy reads as a stranger's and may show once more — the same one
     * heartbeat §7.2 accepts for their ghost.
     */
    private resolveSender(fromPeerId: string, via: ArrivedVia): ResolvedSender | null {
        const partyPeer = (id: string): ResolvedSender | null => {
            const peer = this.session.peers().find(p => p.peerId === id);
            return peer ? { id: peer.peerId, info: senderInfo(peer) } : null;
        };
        if (via === 'party') return partyPeer(fromPeerId);

        const partyId = this.session.partyPeerForWorldId(fromPeerId);
        const mate = partyId ? partyPeer(partyId) : null;
        if (mate) return mate;
        const here = this.session
            .townPeersIn(this.session.localWhereabouts().location)
            .find(p => p.peerId === fromPeerId);
        if (here) return { id: fromPeerId, info: senderInfo(here) };
        const listed = this.session.worldRoster().find(entry => entry.id === fromPeerId);
        // The roster carries a pseudonym and nothing else (§9): no badge, no
        // tier, which the row renders as unranked.
        if (listed) return { id: fromPeerId, info: { name: listed.alias, badge: '', rankTier: 0 } };
        return null;
    }

    private deliver(payload: ChatPayload, sender: ResolvedSender, via: ArrivedVia, fromPeerId: string): void {
        const entry = this.log.addRemote(payload, sender.id, sender.info);
        // An emote is performed, never logged (`ChatLog`): nothing for the
        // world-line bookkeeping below to keep.
        if (entry?.kind === 'e') {
            this.onEmote(entry, sender.id);
            return;
        }
        if (entry) this.lineChannels.set(entry, this.remoteChannel(payload, sender.id, via));
        if (via === 'world') {
            // The world heard it — even when the party's copy got here first
            // and this one is the duplicate the log just refused.
            const line = entry ?? this.log.find(sender.id, payload.seq);
            if (line) this.worldLines.add(line);
            if (line) this.worldSenders.set(line, fromPeerId);
            // The party's copy was read as Team (its sender's `wid` had not
            // landed yet); the world's copy settles it as Town.
            if (!entry && line && this.lineChannels.get(line) !== 'town') {
                this.lineChannels.set(line, 'town');
                this._entries.set([...this.log.list()]);
            }
        }
        if (entry) this.onEntryAdded(entry, sender.id);
    }

    /**
     * The world room's recent chat, replayed by the relay as we came into the
     * room (owner 2026-12-10): earlier lines, put into the log in their place
     * by the wire's own order, with no bubble, no unread count and no
     * announcement. Every receive rule a live line meets applies (the world's
     * kinds, the Team Talk switch, mutes, the filter), and a line the log
     * already holds (the same sender and `seq`, after a reconnect) is not
     * shown twice. A sender who has left since goes by the pseudonym the
     * relay knew them by.
     */
    private receiveRecent(lines: readonly WorldRecentChatLine[]): void {
        if (!this.chatEnabled()) return;
        this.applyScope();
        let added = false;
        for (const { payload, fromPeerId, alias } of lines) {
            const chat = payload as ChatPayload;
            if (!this.worldCarries(chat) || chat.c === 'p') continue;
            const sender = this.resolveSender(fromPeerId, 'world') ?? {
                id: fromPeerId,
                info: { name: alias, badge: '', rankTier: 0 },
            };
            const entry = this.log.addRemote(payload, sender.id, sender.info);
            // An emote is a performance, never a line (`ChatLog`): nothing to replay.
            if (!entry || entry.kind === 'e') continue;
            this.earlier.add(entry);
            this.worldLines.add(entry);
            this.worldSenders.set(entry, fromPeerId);
            this.lineChannels.set(entry, 'town');
            added = true;
        }
        if (added) this._entries.set([...this.log.list()]);
    }

    // ─── direct messages (doc 84 §4) ───

    /**
     * A friend's line, already checked and kept by `FriendMessagesService`.
     * It goes through the log's own receive rules (a mute, Team Talk off),
     * shows on whatever channel is up, tagged, and counts as unread.
     */
    private receiveDirect({ friend, line }: ReceivedFriendMessage): void {
        if (!this.chatEnabled()) return;
        const card = this.friends.friends()?.find(row => row.userId === friend);
        if (!card) return;
        this.applyScope();
        const { name } = chatFriend(card);
        // Our own running `seq`: the friend's is counted per page load, and
        // theirs from before a reload would read as a duplicate.
        const entry = this.log.addRemote(
            { k: line.k, p: line.p, t: line.t, ts: line.at, seq: this.seq++ },
            directPeerId(friend),
            { name, badge: '', rankTier: card.rankTier },
        );
        if (!entry) return;
        entry.direct = { friend, name, undelivered: false, kept: false };
        const open = this.panelOpen() && this.channel() === 'friends' && this.friend()?.userId === friend;
        if (!open) this._waiting.update(map => new Map(map).set(friend, (map.get(friend) ?? 0) + 1));
        this._entries.set([...this.log.list()]);
        this.countUnread();
        this._directReceived.next(entry);
    }

    private directUndelivered(friend: number): void {
        if (this.log.markUndelivered(friend)) this._entries.set([...this.log.list()]);
        const card = this.friends.friends()?.find(row => row.userId === friend);
        if (card) this._directFailed.next(chatFriend(card));
    }

    /** The history let these conversations go: this session's lines go with them. */
    private dropDirect(gone: readonly number[] | 'all'): void {
        const dropped = (friend: number) => gone === 'all' || gone.includes(friend);
        // Nobody stays picked for the next account by the last one's choice.
        if (gone === 'all') this.pickedFriend.set(null);
        this.log.retain(entry => !entry.direct || !dropped(entry.direct.friend));
        const kept = this.log.list();
        if (kept.length !== this._entries().length) this._entries.set([...kept]);
        this._unread.update(n => Math.min(n, kept.length));
        this.dropWaiting([...this._waiting().keys()].filter(dropped));
    }

    // ─── the Guild channel (doc 102 §4, idea 3) ───

    /**
     * A guildmate's line, already checked by `GuildMessagesService`: through
     * the log's own receive rules under the name the Guild's card shows, on
     * whatever channel is up, with no bubble, as a friend's. A mute made on
     * their team name in a party holds here too.
     */
    private receiveGuild({ from, line, at }: ReceivedGuildMessage): void {
        if (!this.chatEnabled() || (from.teamName && this.isMuted(from.teamName))) return;
        this.applyScope();
        const entry = this.log.addRemote({ ...line, ts: at, seq: this.seq++ }, guildPeerId(from.userId), {
            name: from.name,
            badge: '',
            rankTier: from.rankTier,
        });
        if (!entry) return;
        entry.guild = { from: from.userId, unheard: false };
        this._entries.set([...this.log.list()]);
        this.countUnread();
        this._directReceived.next(entry);
    }

    /** One player's Guild lines go (they were blocked), or all of them (another Guild, another account). */
    private dropGuild(gone: number | 'all'): void {
        this.log.retain(entry => !entry.guild || (gone !== 'all' && entry.guild.from !== gone));
        const kept = this.log.list();
        if (kept.length === this._entries().length) return;
        this._entries.set([...kept]);
        this._unread.update(n => Math.min(n, kept.length));
    }

    private dropWaiting(friends: readonly number[]): void {
        if (friends.length === 0) return;
        this._waiting.update(map => new Map([...map].filter(([friend]) => !friends.includes(friend))));
    }

    /**
     * A row of the local history as the log draws it, or null for one it
     * would not: a phrase this build does not know, or a muted friend's words
     * (their Quick Chat keeps its glyph, as a live line's does).
     */
    private keptEntry(line: DmLine, friend: ChatFriend, muted: boolean, seq: number): ChatEntry | null {
        const ours = line.dir === 'out';
        const hidden = muted && !ours;
        const group = line.k === 'q' ? findQuickChatGroup(line.p) : null;
        if (line.k === 'q' ? !group : hidden) return null;
        return {
            peerId: ours ? CHAT_SELF : directPeerId(friend.userId),
            name: ours ? this.selfName : friend.name,
            badge: '',
            rankTier: 0,
            kind: line.k,
            phraseId: line.p,
            text: line.k === 't' ? line.t : hidden ? '' : (this.trans.instant(quickChatKey(line.p)) as string),
            glyph: group?.glyph ?? '',
            ts: line.at,
            seq,
            direct: { friend: friend.userId, name: friend.name, undelivered: !line.delivered, kept: true },
        };
    }

    /** Was this line replayed as the room's recent chat, said before we came in? */
    isEarlier(entry: ChatEntry): boolean {
        return this.earlier.has(entry);
    }

    /** The world peer id a line the world room carried came from, or null for any other line. */
    worldSenderOf(entry: ChatEntry): string | null {
        return this.worldSenders.get(entry) ?? null;
    }

    /**
     * Deliver whatever was parked for senders whose presence has now landed.
     *
     * Order is preserved (the queue is arrival order, and `ChatLog.insert`
     * re-sorts by the wire's own (ts, peerId, seq) anyway), and the log's
     * (peerId, seq) de-duplication makes a double flush harmless — which is
     * what lets the effect above run on every presence packet without
     * tracking which senders it has already drained.
     */
    private flushPending(): void {
        this.applyScope();
        const cutoff = Date.now() - PENDING_PRESENCE_MS;
        const scope = this.currentScope();
        for (const [key, queue] of this.pending) {
            const sender = this.resolveSender(queue.fromPeerId, queue.via);
            if (!sender) {
                // A sender who never resolved (they left before their
                // presence landed, or they were never really there) would
                // otherwise hold their queue for the life of the session.
                if ((queue.lines[queue.lines.length - 1]?.at ?? 0) < cutoff) this.pending.delete(key);
                continue;
            }
            this.pending.delete(key);
            for (const { payload, at, scope: saidUnder } of queue.lines) {
                // Too old to read as live, or said in a conversation this is no longer.
                if (at < cutoff || !this.sameScope(saidUnder, scope)) continue;
                this.deliver(payload, sender, queue.via, queue.fromPeerId);
            }
        }
    }

    // ─── the log rule (doc 50 §7a.4) ───

    private currentScope(): ChatScope {
        return {
            world: this.session.inWorld() ? (this.session.worldId() ?? '') : null,
            party: this.session.shareCode(),
        };
    }

    private sameScope(prev: ChatScope, next: ChatScope): boolean {
        return sameWorld(prev.world, next.world) && prev.party === next.party;
    }

    /**
     * Bring the log up to the current (world, party):
     * - a **world** change (join, leave, another world) wipes it, as a party
     *   change always did (doc 23);
     * - a **party** change drops the party's own lines and keeps what the
     *   world heard (`worldLines`). Wiping the whole town conversation
     *   because you accepted an invite would read as a bug, and doc 23's
     *   rule — nothing said to one party reaches the next — only needs the
     *   party's lines gone (decided, #1114).
     *
     * Outside a world nothing is a world line, so a party change there wipes
     * everything, exactly as before.
     *
     * A direct message is neither's (doc 84 §4), and nor is a Guild line
     * (doc 102): they stay through both.
     */
    private applyScope(): void {
        const next = this.currentScope();
        const prev = this.logScope;
        this.logScope = next;
        if (!sameWorld(prev.world, next.world)) {
            this.log.clear(byAccount);
            const kept = this.log.list();
            this._entries.set([...kept]);
            this._unread.update(n => Math.min(n, kept.length));
            this.pending.clear();
            this._reported.set(new Set());
            return;
        }
        if (prev.party === next.party) return;
        this.log.retain(entry => this.worldLines.has(entry) || byAccount(entry));
        const kept = this.log.list();
        this._entries.set([...kept]);
        this._unread.update(n => Math.min(n, kept.length));
    }

    /**
     * Our own line: a world line when the world could hear it
     * (`worldChatKinds`) and it was not said on the Team channel (doc 84).
     * Its channel follows: Town when the world heard it, Team when only the
     * party did, none when nobody did.
     */
    private onLocalEntry(entry: ChatEntry, teamOnly: boolean): void {
        const reachedWorld = !teamOnly && this.session.inWorld() && worldCarriesChatKind(entry.kind);
        if (reachedWorld) this.worldLines.add(entry);
        if (reachedWorld) this.lineChannels.set(entry, 'town');
        else if (this.session.isActive()) this.lineChannels.set(entry, 'team');
        this.onEntryAdded(entry, CHAT_SELF);
    }

    private onEntryAdded(entry: ChatEntry, speakerId: string): void {
        this._entries.set([...this.log.list()]);
        this.countUnread(speakerId === CHAT_SELF);
        // Settings → Chat on Hide: no chat UI anywhere, so no line floats
        // over its speaker either (emotes below are not chat lines and play).
        if (this.uiSettings.chatUi() === 'hide') return;
        this.bus?.EventBus.emit(this.bus.AppEvents.CHAT_BUBBLE, {
            speakerId,
            // Muted Quick Chat is glyph-only ('' text) — bubble the glyph
            text: entry.text || entry.glyph,
        });
    }

    /**
     * An emote, ours or a peer's (doc 23 §11.3): no log line, no unread
     * count, only the CHAT_BUBBLE a scene PERFORMS over the speaker's body
     * (an animation, a portrait, a glyph and its particle). The scene that
     * performs it also announces `announce`, the words the log line used
     * to say, so a screen reader hears the emotes of the player and of
     * whoever is standing in the same room, and nothing from a peer it
     * cannot see (owner 2026-12-03). A speaker with no body in the scene
     * gets the emote's name as a bubble where one can hang, never nothing.
     */
    private onEmote(entry: ChatEntry, speakerId: string): void {
        this.bus?.EventBus.emit(this.bus.AppEvents.CHAT_BUBBLE, {
            speakerId,
            text: entry.text || entry.glyph,
            emoteId: entry.phraseId,
            announce: chatLineSpeech(entry),
        });
    }

    private countUnread(own = false): void {
        if (!this.panelOpen() || (this.linesHidden() && !own)) this._unread.update(n => n + 1);
    }

    markRead(): void {
        this._unread.set(0);
    }

    // ─── reports (audit WORLD-03, doc 50 §10.4) ───

    /**
     * Can this line be reported? A free-text line the world room carried to
     * us, from someone else, while we still hold that world and the Report
     * action is on (`BALANCE.worldChatReport`). Quick Chat and emotes are a
     * closed vocabulary with nothing to report, and a line heard only through
     * the party room never reached the relay, which could not match it.
     *
     * A friend's typed line too (doc 84 §4.2), while the relay still holds
     * its hash (`WORLD_REPORT_WINDOW_MS`), never one read back from history,
     * and a guildmate's in the Guild channel likewise (doc 102).
     */
    canReport(entry: ChatEntry): boolean {
        if (byAccount(entry)) {
            return (
                BALANCE.worldChatReport &&
                entry.kind === 't' &&
                entry.peerId !== CHAT_SELF &&
                !entry.direct?.kept &&
                this.session.inWorld() &&
                Date.now() - entry.ts < WORLD_REPORT_WINDOW_MS
            );
        }
        return (
            BALANCE.worldChatReport &&
            entry.kind === 't' &&
            entry.peerId !== CHAT_SELF &&
            this.session.inWorld() &&
            this.worldSenders.has(entry)
        );
    }

    /** Has this line been reported this session? */
    isReported(entry: ChatEntry): boolean {
        return this._reported().has(entry);
    }

    /**
     * Report one line to the relay: `{ t: 'report', peer, line }` with the
     * sender's world peer id (a direct message or a Guild line says `from`,
     * the sender's account id, instead) and the text as shown (the relay hashes it
     * after the same trim and filter, so it matches what was sent). Once per
     * line, and no more than `BALANCE.worldChatReportBurst` in any
     * `worldChatReportWindowMs`, which keeps under the relay's own budget.
     *
     * The relay never replies, so "Reported" is ours: true means the frame
     * left, and the line is marked. False sends nothing and marks nothing.
     */
    reportLine(entry: ChatEntry): boolean {
        if (!this.canReport(entry) || this.isReported(entry)) return false;
        const now = Date.now();
        const since = now - BALANCE.worldChatReportWindowMs;
        this.reportTimes = this.reportTimes.filter(at => at > since);
        if (this.reportTimes.length >= BALANCE.worldChatReportBurst) return false;
        const peer = this.worldSenders.get(entry);
        const account = entry.direct?.friend ?? entry.guild?.from;
        const left = account
            ? this.session.reportWorldAccount(String(account), entry.text)
            : peer !== undefined && this.session.reportWorldLine(peer, entry.text);
        if (!left) return false;
        this.reportTimes.push(now);
        this._reported.update(set => new Set(set).add(entry));
        return true;
    }

    // ─── mutes (stored by team-name hash — selfId is per page load) ───

    /** The mute list's identity: a new object whenever a mute changes (`DistrictScene.visiblePeersIn`). */
    mutesKey(): unknown {
        return this.mutedHashes();
    }

    isMuted(name: string): boolean {
        return this.mutedHashes().has(hashTeamName(name));
    }

    toggleMute(name: string): void {
        if (!name || name === this.selfName) return;
        const hash = hashTeamName(name);
        const next = new Set(this.mutedHashes());
        if (next.has(hash)) next.delete(hash);
        else next.add(hash);
        this.mutedHashes.set(next);
        this.log.setMutes(next);
        void this.patchSettings({ [SETTING_MUTES]: [...next].join(',') });
    }

    /** Mute `name`, or leave them muted: Block's half of the mute list, which a toggle could undo. */
    mute(name: string): void {
        if (!this.isMuted(name)) this.toggleMute(name);
    }

    // ─── Team Talk switch (doc 23 §7) ───

    /** The audio-settings Chat row. Off also stops free text RENDERING. */
    async setTeamTalkOn(on: boolean): Promise<void> {
        this.teamTalkOn.set(on);
        this.log.teamTalkEnabled = on;
        await this.patchSettings({ [SETTING_TEAM_TALK]: on });
    }

    // ─── phrase unlocks ───

    readonly quickChatReady = computed(
        () => this.chatEnabled() && this.unlockedPhraseIds().size > 0,
    );

    /**
     * Base set + everything the rank ladder has granted so far, unioned
     * into the stored list in `pmdTownRecords.quickChatUnlocked` (unlocks
     * are one-way; a future unlock source that isn't rank-derivable lands
     * in the same stored set).
     *
     * The base set is not gated on `chatEnabled`: owning a phrase and having
     * chat are separate questions, and the gate is asked where a phrase is
     * USED (`quickChatReady`, `sendQuickChat`).
     */
    private async refreshUnlocks(): Promise<void> {
        try {
            const [profile, stored] = await Promise.all([
                this.save.getProfile(),
                // An unreadable records doc still leaves the profile's half.
                this.records.quickChatUnlocked().catch(() => [] as string[]),
            ]);
            const unlocked = new Set<string>(baseQuickChatIds());
            for (const id of stored) unlocked.add(id);
            // Read-through of the pre-town-records home (see
            // LEGACY_SETTING_UNLOCKED): an old save keeps what it had.
            for (const id of String(profile.settings?.[LEGACY_SETTING_UNLOCKED] ?? '')
                .split(',')
                .filter(Boolean)) {
                unlocked.add(id);
            }
            for (const tier of RANK_TIERS) {
                if (tier.rpNeeded <= profile.rankPoints) {
                    for (const id of tier.unlocksPhrases ?? []) unlocked.add(id);
                }
            }
            this.unlockedPhraseIds.set(unlocked);
            // Writes only when something is new to the stored list.
            await this.records.addQuickChatUnlocks(unlocked).catch(() => {
                /* write failed — in-memory unlocks still apply */
            });
        } catch {
            /* offline-safe default: base set only */
            this.unlockedPhraseIds.set(new Set(baseQuickChatIds()));
        }
    }

    // ─── settings/profile plumbing ───

    /**
     * One profile from `SaveService.profileChanges`: a rename, a cloud
     * restore, a rank-up, another tab. Name and rank are taken every time.
     *
     * The two chat settings are taken only when the STORED value moved since
     * the last profile seen, not whenever any profile field is written: a
     * toggle sets its signal before its own write lands, and an unrelated
     * write in between (money, a story flag) would otherwise flip the switch
     * back until that write caught up.
     *
     * Phrase unlocks follow the rank tier, so a restored save of a higher
     * rank has its phrases without a reload.
     */
    private applyProfile(profile: PmdProfile): void {
        this.selfName = profile.teamName;
        const rank = rankForRp(profile.rankPoints);
        const tierMoved = rank.tier !== this.selfRank.tier;
        this.selfRank = rank;

        const settings = profile.settings ?? {};
        // Default ON: only an explicit `false` turns Team Talk off
        const teamTalk = settings[SETTING_TEAM_TALK] !== false;
        const mutes = String(settings[SETTING_MUTES] ?? '');
        if (teamTalk !== this.seenSettings?.teamTalk) {
            this.teamTalkOn.set(teamTalk);
            this.log.teamTalkEnabled = teamTalk;
        }
        if (mutes !== this.seenSettings?.mutes) {
            const hashes = new Set(mutes.split(',').filter(Boolean));
            this.mutedHashes.set(hashes);
            this.log.setMutes(hashes);
        }
        this.seenSettings = { teamTalk, mutes };

        if (tierMoved) void this.refreshUnlocks();
    }

    private async patchSettings(
        patch: Record<string, string | number | boolean>,
    ): Promise<void> {
        try {
            // The settings map is spread, so it is read inside the lock:
            // fishing writes its own keys into the same map and the two
            // would otherwise erase each other.
            await this.save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), ...patch } },
                result: null,
            }));
        } catch {
            /* settings write failed — in-memory state still applies */
        }
    }
}
