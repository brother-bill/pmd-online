import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { PartySessionService } from '../party/party-session.service';
import { SaveService } from '../save/save.service';
import { FeatureGateService } from '../town/feature-gate.service';
import { TownRecordsService } from '../town-records/town-records.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { getEmoteDef } from '../../../shared/config/emote-registry';
import { RANK_TIERS } from '../../../shared/config/rank.config';
import {
    baseQuickChatIds,
    findQuickChatGroup,
    quickChatKey,
} from '../../../shared/config/quick-chat.config';
import { rankForRp } from '../../../shared/lib/dungeon/progression';
import { ChatLog } from '../../../shared/lib/chat/chat-log';
import {
    CHAT_SELF,
    ChatSendThrottle,
    hashTeamName,
} from '../../../shared/lib/chat/chat-protocol';
import type { ChatEntry, ChatPayload } from '../../../shared/lib/chat/chat-protocol';
import type { EventMap, TypedEventEmitter } from '../../../shared/events/event-types';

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
 * Party chat state (doc 23): one service owns the session log, the Team
 * Talk opt-in, mutes, the send throttle, and phrase unlocks. The widget
 * renders its signals; scenes float bubbles off the CHAT_BUBBLE bus event.
 *
 * Hard rules: session log only (never persisted, cleared with the party),
 * filter on send AND receive, P2P never writes saves (MP-1 — mutes/the Team
 * Talk switch are OUR profile, nothing a peer asserts), and the party code is
 * the consent boundary for everything that LEAVES this machine (doc 23 §7).
 * Sending with no party is local-only and always allowed — see
 * `sendTeamTalk`.
 */
@Injectable({ providedIn: 'root' })
export class ChatService {
    private readonly session = inject(PartySessionService);
    private readonly save = inject(SaveService);
    private readonly trans = inject(TranslationService);
    private readonly gates = inject(FeatureGateService);
    private readonly records = inject(TownRecordsService);

    /**
     * The chat feature gate: the Charter's 'chat' row (doc 19 §3.1 row 1 —
     * guild induction, or Bronze rank), so every chat surface, the Charter
     * page and the Guildmaster agree on whether the team has chat.
     *
     * A signal rather than `isRemembered()` itself because the surfaces read
     * it synchronously (templates, `computed`s, the send guards). It is
     * `FeatureGateService.remembered()`, which every `isRemembered()` /
     * `refresh()` keeps current — the constructor asks once, the square asks
     * on every entry and after the induction, the doors ask on every walk-up.
     * It reads false until the first evaluation lands, so a surface appears
     * a moment after boot rather than flashing away; and remembering is
     * one-way, so once open it cannot close under a player mid-sentence.
     */
    readonly chatEnabled = computed(() => this.gates.remembered().chat);

    private readonly log = new ChatLog(
        phraseId => this.trans.instant(quickChatKey(phraseId)) as string,
        BALANCE.chatLogCap,
        nameKey => this.trans.instant(nameKey) as string,
    );
    private readonly throttle = new ChatSendThrottle();
    private seq = 0;
    /**
     * Lines waiting for their sender's presence — see PENDING_PRESENCE_MS.
     *
     * Each carries the share code it was said under. That is not belt and
     * braces: the log-clear effect below cannot do this job, because an
     * effect runs a tick AFTER the signal it watches changes, and a line
     * parked inside that tick would be wiped by a party change it arrived
     * before. Stamping the code answers "does this still belong here?"
     * at the moment it is asked instead.
     */
    private readonly pending = new Map<
        string,
        { payload: ChatPayload; at: number; code: string | null }[]
    >();

    private readonly _entries = signal<readonly ChatEntry[]>([]);
    readonly entries = this._entries.asReadonly();

    /** Unread lines while the widget is collapsed (pill badge). */
    private readonly _unread = signal(0);
    readonly unread = this._unread.asReadonly();
    readonly panelOpen = signal(false);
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
     * Free-text Team Talk, on unless the player turned it off in the audio
     * settings' Chat section. Starts `true` (not "unknown") so free text that
     * lands in the gap before `loadSettings()` resolves still renders —
     * `ChatLog.teamTalkEnabled` gates RECEIVING as well as sending.
     */
    readonly teamTalkOn = signal(true);
    private readonly mutedHashes = signal<ReadonlySet<string>>(new Set());
    readonly unlockedPhraseIds = signal<ReadonlySet<string>>(new Set());

    /** Our own name/rank for local log lines (mirrors presence identity). */
    private selfName = 'Rescue Team';
    private selfRank = RANK_TIERS[0];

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
        this.session.onChat = (payload, fromPeerId) => this.receive(payload, fromPeerId);
        // Evaluates the Charter, which is what `chatEnabled` follows. Total:
        // an unreadable save leaves chat shut, never throws.
        void this.gates.isRemembered('chat');
        void this.loadSettings();

        // Session log only (doc 23): joining/leaving a party wipes the log —
        // there is deliberately no history across parties or reloads.
        effect(() => {
            this.session.shareCode();
            this.log.clear();
            this._entries.set([]);
            this._unread.set(0);
        });

        // Presence landing is what makes a parked line renderable (see
        // PENDING_PRESENCE_MS). Reading `peers()` here is the subscription:
        // every presence packet re-runs this, and it is a no-op — not even a
        // map iteration — while nothing is waiting.
        effect(() => {
            const peers = this.session.peers();
            if (this.pending.size === 0) return;
            for (const peer of peers) this.flushPending(peer.peerId);
            // A sender who never resolved (they left before their presence
            // landed, or they were never really there) would otherwise hold
            // their queue for the life of the party.
            const cutoff = Date.now() - PENDING_PRESENCE_MS;
            for (const [peerId, queue] of this.pending) {
                if ((queue[queue.length - 1]?.at ?? 0) < cutoff) this.pending.delete(peerId);
            }
        });
    }

    // ─── input capture (doc 23 §4) ───

    setInputFocused(focused: boolean): void {
        if (!focused && this._inputFocused()) this.inputReleasedAt = Date.now();
        this._inputFocused.set(focused);
    }

    /**
     * The widget calls this when a keypress closes any chat UI (input,
     * panel, wheel). Its document-level handler runs BEFORE Phaser's
     * window-level keydown, so without this grace the same Esc would see
     * "chat closed" and fall through to the hub's audio-settings handler.
     */
    noteUiClose(): void {
        this.inputReleasedAt = Date.now();
    }

    /**
     * True while the chat panel or another chat control owns input — scenes add this to their isUiCaptured
     * closures so keystrokes never walk the player. Includes a short grace
     * after release: the Esc that closes the input reaches the Phaser
     * keydown listeners on the SAME event, and without the grace it would
     * fall through to the hub's Esc → audio-settings handler.
     */
    inputCaptured(): boolean {
        return (
            this.panelOpen() ||
            this._inputFocused() ||
            this.wheelOpen() ||
            this.emoteWheelOpen() ||
            Date.now() - this.inputReleasedAt < 200
        );
    }

    // ─── sending ───

    /** Send a Quick Chat phrase ('context.wait'). False = not sent. */
    sendQuickChat(phraseId: string): boolean {
        if (!this.chatEnabled()) return false;
        if (!findQuickChatGroup(phraseId)) return false;
        if (!this.unlockedPhraseIds().has(phraseId)) return false;
        const now = Date.now();
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
        // Solo: nothing on the wire (§7). The bubble and the log line below
        // are the whole act — see sendTeamTalk for the owner's reasoning.
        if (this.session.isActive()) {
            this.session.sendChat({ k: 'q', p: phraseId, t: '', ts: now, seq });
        }
        const entry = this.log.addLocal(
            'q',
            { phraseId },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (entry) this.onEntryAdded(entry, CHAT_SELF);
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
        const now = Date.now();
        if (!this.throttle.tryAcquire(now)) return false;
        const seq = this.seq++;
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
        // No party → no peers → nothing goes on the wire.
        if (this.session.isActive()) {
            this.session.sendChat({ k: 't', p: '', t: entry.text, ts: now, seq });
        }
        this.onEntryAdded(entry, CHAT_SELF);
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
        // Solo works, on §7's terms: no party → no room → nothing sent.
        if (this.session.isActive()) {
            this.session.sendChat({ k: 'e', p: emoteId, t: '', ts: now, seq });
        }
        const entry = this.log.addLocal(
            'e',
            { phraseId: emoteId },
            { name: this.selfName, badge: this.selfRank.badge.glyph, rankTier: this.selfRank.tier },
            now,
            seq,
        );
        if (entry) this.onEntryAdded(entry, CHAT_SELF);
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
     * The same four things joining or leaving a party wipes (the effect in
     * the constructor), plus the send THROTTLE, which that effect does not
     * touch because a party change is not a reason to forgive a spammer.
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
        this.throttle.reset();
        this.panelOpen.set(false);
    }

    // ─── receiving ───

    private receive(payload: ChatPayload, fromPeerId: string): void {
        if (!this.chatEnabled()) return;
        const peer = this.session.peers().find(p => p.peerId === fromPeerId);
        // Presence hasn't landed yet — no name means no mute check is
        // possible, so this cannot render YET. Park it (see
        // PENDING_PRESENCE_MS): dropping it was a permanent loss for a race
        // that resolves itself in well under a second.
        if (!peer) {
            const queue = this.pending.get(fromPeerId) ?? [];
            queue.push({ payload, at: Date.now(), code: this.session.shareCode() });
            // Oldest out first: a flood is a peer we may never identify, and
            // the newest line is the one still worth showing if we do.
            this.pending.set(fromPeerId, queue.slice(-PENDING_PER_PEER));
            return;
        }
        const entry = this.log.addRemote(payload, fromPeerId, {
            name: peer.name,
            badge: peer.badge,
            rankTier: peer.rankTier ?? 0,
        });
        if (entry) this.onEntryAdded(entry, fromPeerId);
    }

    /**
     * Deliver whatever was parked for a peer whose presence has now landed.
     *
     * Order is preserved (the queue is arrival order, and `ChatLog.insert`
     * re-sorts by the wire's own (ts, peerId, seq) anyway), and the log's
     * (peerId, seq) de-duplication makes a double flush harmless — which is
     * what lets the effect above run on every presence packet without
     * tracking which peers it has already drained.
     */
    private flushPending(fromPeerId: string): void {
        const queue = this.pending.get(fromPeerId);
        if (!queue) return;
        const peer = this.session.peers().find(p => p.peerId === fromPeerId);
        if (!peer) return;
        this.pending.delete(fromPeerId);
        const cutoff = Date.now() - PENDING_PRESENCE_MS;
        const code = this.session.shareCode();
        for (const { payload, at, code: saidUnder } of queue) {
            // Too old to read as live, or said in a party this is no longer.
            if (at < cutoff || saidUnder !== code) continue;
            const entry = this.log.addRemote(payload, fromPeerId, {
                name: peer.name,
                badge: peer.badge,
                rankTier: peer.rankTier ?? 0,
            });
            if (entry) this.onEntryAdded(entry, fromPeerId);
        }
    }

    private onEntryAdded(entry: ChatEntry, speakerId: string): void {
        this._entries.set([...this.log.list()]);
        if (!this.panelOpen()) this._unread.update(n => n + 1);
        this.bus?.EventBus.emit(this.bus.AppEvents.CHAT_BUBBLE, {
            speakerId,
            // Muted Quick Chat is glyph-only ('' text) — bubble the glyph
            text: entry.text || entry.glyph,
            // A scene with a sprite for the speaker PERFORMS this (doc 23
            // §11.3); one without falls back to the text above, which for
            // an emote is its name. An emote degrades to a bubble, never
            // to nothing.
            ...(entry.kind === 'e' ? { emoteId: entry.phraseId } : {}),
        });
    }

    markRead(): void {
        this._unread.set(0);
    }

    // ─── mutes (stored by team-name hash — selfId is per page load) ───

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

    private async loadSettings(): Promise<void> {
        try {
            const profile = await this.save.getProfile();
            const settings = profile.settings ?? {};
            // Default ON: only an explicit `false` turns Team Talk off
            this.teamTalkOn.set(settings[SETTING_TEAM_TALK] !== false);
            this.log.teamTalkEnabled = this.teamTalkOn();
            const mutes = new Set(
                String(settings[SETTING_MUTES] ?? '')
                    .split(',')
                    .filter(Boolean),
            );
            this.mutedHashes.set(mutes);
            this.log.setMutes(mutes);
            this.selfName = profile.teamName;
            this.selfRank = rankForRp(profile.rankPoints);
        } catch {
            /* defaults hold — chat still works with Quick Chat basics */
        }
        await this.refreshUnlocks();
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
