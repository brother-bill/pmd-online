import { DestroyRef, Injectable, Injector, computed, effect, inject, signal, untracked } from '@angular/core';
import { GUILD_CHAT_SETTING, type WorldGuildPlace } from '@singularity/pmd-contracts';
import { Subject, type Observable } from 'rxjs';
import { PmdAuthService } from '../../../core/services/auth/pmd-auth.service';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { BALANCE } from '../../../shared/config/balance.config';
import type { ChatPayload } from '../lib/chat/chat-protocol';
import { relayedAccountId, relayedLine, type RelayedLine } from '../lib/dm/relayed-line';
import { FriendMessagesService } from './friend-messages.service';
import { FriendsService, type FriendsParting } from './friends.service';
import { GUILD_ROSTER, type GuildRosterMember } from './guild-roster';
import { PartySessionService } from './party-session.service';

/** One line a guildmate said (`received`). */
export interface ReceivedGuildMessage {
    readonly from: GuildRosterMember;
    readonly line: RelayedLine;
    /** When it reached us (epoch ms). */
    readonly at: number;
}

/** A line whose sender is not on the roster as last read, held while it is read again. */
interface ParkedLine {
    readonly from: number;
    readonly line: RelayedLine;
    readonly at: number;
}

/**
 * The Guild channel's engine, with no UI (doc 102 §4, idea 3): a line to
 * every guildmate in Zosma, whichever map or world they are on, or out in a
 * dungeon, and the word for where each of them is. Live through the relay,
 * with nothing kept anywhere. `ChatService` draws the channel, and the Guild
 * Roll's roster reads `around`.
 *
 * - **The switch** (`enabled`, `setEnabled`): profile.settings' `guildChat`,
 *   off unless it is `true`. Off, nothing is sent or heard, and the player
 *   sees nobody around and is seen by nobody.
 * - **The token** is Friends chat's (`FriendMessagesService`), which also
 *   names the player's Guild: this hands it the switch, and asks for a new
 *   token when the Guild changes.
 * - **Who is around** (`around`): the relay's `guildAround`, by account id.
 *   Someone missing may be offline, have the channel off or be blocked either
 *   way, and nothing here says which.
 * - **Names** come from the Guild's roster (`GUILD_ROSTER`). A sender who is
 *   not on it is looked up once by reading it again, and their line waits for
 *   the answer; still unknown, they are not in the Guild and are not heard.
 * - **Sending** (`send`) needs the relay's first `guildAround`
 *   (`WorldRoom.sendGuild`), and `unheard` says the last line reached nobody.
 *
 * `start()` arms it (the game host, at boot). Inert for a guest.
 */
@Injectable({ providedIn: 'root' })
export class GuildMessagesService {
    private readonly session = inject(PartySessionService);
    private readonly friendMessages = inject(FriendMessagesService);
    private readonly friends = inject(FriendsService);
    private readonly roster = inject(GUILD_ROSTER);
    private readonly auth = inject(PmdAuthService);
    private readonly save = inject(SaveService);
    private readonly crashReports = inject(CrashReportService);
    private readonly injector = inject(Injector);
    private readonly destroyRef = inject(DestroyRef);

    private readonly _enabled = signal(false);
    /** The player's Guild channel switch (profile.settings `guildChat`), off by default. */
    readonly enabled = this._enabled.asReadonly();

    private readonly userId = computed(() => (this.auth.isSignedIn() ? this.auth.user()?.id ?? null : null));
    private readonly on = computed(() => this._enabled() && this.userId() !== null);

    /** The guildmates a line would reach right now, by account id, and the word for where each is. */
    readonly around = computed<ReadonlyMap<number, WorldGuildPlace>>(() => {
        const mates = this.on() ? this.session.worldGuildAround() : null;
        const places = new Map<number, WorldGuildPlace>();
        for (const mate of mates ?? []) {
            const id = relayedAccountId(mate.id);
            if (id !== null) places.set(id, mate.at);
        }
        return places;
    });

    /** The relay has said who is around since we took this world: it has the channel, through a dropped socket too. */
    private readonly offered = signal(false);

    /** Is there a Guild channel to talk on: signed in, the switch on, in a Guild, and a relay that has it? */
    readonly available = computed(() => this.on() && this.session.inWorld() && this.offered() && !!this.roster.guild());

    /** Does the player hear free text? `ChatService`'s to answer, as for Friends chat. */
    acceptsFreeText: () => boolean = () => true;

    private readonly _received = new Subject<ReceivedGuildMessage>();
    /** Each guildmate's line that survived the receive checks. */
    readonly received: Observable<ReceivedGuildMessage> = this._received.asObservable();
    private readonly _unheard = new Subject<void>();
    /** The last line we sent reached nobody; the relay never says why. */
    readonly unheard: Observable<void> = this._unheard.asObservable();
    private readonly _cleared = new Subject<number | 'all'>();
    /** Lines that no longer belong on screen: one player's (blocked), or `'all'` (another Guild, another account). */
    readonly cleared: Observable<number | 'all'> = this._cleared.asObservable();

    private started = false;
    /** The stored switch as last seen, so an unrelated profile write never flips a toggle back. */
    private seenSetting: boolean | null = null;
    private lastUserId: number | null = null;
    /** The Guild last known: null for none, undefined while not known. */
    private lastGuildId: number | null | undefined = undefined;
    private parked: ParkedLine[] = [];
    /** When each id the roster does not have was last looked up. */
    private readonly lookedUp = new Map<number, number>();
    /** Blocked this session: the relay hears of it with the next token, this at once. */
    private readonly blocked = new Set<number>();
    private reading = false;
    /** Asked for again while a read was out, which may predate what was asked. */
    private readAgain = false;
    private retry: ReturnType<typeof setTimeout> | null = null;

    /** Arm the listeners and the effects. Idempotent; the game host calls it at boot. */
    start(): void {
        if (this.started) return;
        this.started = true;
        this.session.onWorldGuild = (from, payload) => this.receive(from, payload);
        this.session.onWorldGuildUnheard = () => {
            if (this.on()) this._unheard.next();
        };
        const profiles = this.save.profileChanges().subscribe({
            next: profile => this.applyProfile(profile),
            error: () => {
                /* the default (off) holds */
            },
        });
        const partings = this.friends.parted.subscribe(parting => this.partedFrom(parting));
        this.destroyRef.onDestroy(() => {
            profiles.unsubscribe();
            partings.unsubscribe();
            this.clearRetry();
        });

        effect(() => {
            const userId = this.userId();
            untracked(() => {
                if (userId === this.lastUserId) return;
                this.lastUserId = userId;
                this.lastGuildId = undefined;
                this.blocked.clear();
                this.forgetSenders();
                this._cleared.next('all');
            });
        }, { injector: this.injector });

        effect(() => {
            if (!this.session.inWorld()) this.offered.set(false);
            else if (this.session.worldGuildAround() !== null) this.offered.set(true);
        }, { injector: this.injector });

        // Whose ids these are: the roster, read once the relay has answered,
        // and again for a guildmate it does not have yet.
        effect(() => {
            const guild = this.roster.guild();
            const wanted = this.on() && this.offered();
            const around = this.around();
            untracked(() => {
                if (!wanted) return this.clearRetry();
                if (guild === undefined) {
                    // A read that got no answer has its own timer.
                    if (this.retry === null) void this.readRoster();
                    return;
                }
                this.lookUp([...around.keys()]);
            });
        }, { injector: this.injector });

        // Another Guild, or none: another conversation, and another token.
        effect(() => {
            const guild = this.roster.guild();
            if (guild === undefined) return;
            const id = guild?.id ?? null;
            untracked(() => {
                const before = this.lastGuildId;
                this.lastGuildId = id;
                if (before === undefined || before === id) return;
                this.forgetSenders();
                this._cleared.next('all');
                if (this.on()) this.friendMessages.refreshToken();
            });
        }, { injector: this.injector });
    }

    /** Turn the Guild channel on or off, and save it. Inert for a guest: false. */
    async setEnabled(on: boolean): Promise<boolean> {
        if (this.userId() === null) return false;
        this.apply(on);
        try {
            // The settings map is spread, so it is read inside the lock (as
            // `ChatService.patchSettings`): another writer's keys survive.
            await this.save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), [GUILD_CHAT_SETTING]: on } },
                result: null,
            }));
        } catch {
            /* the write failed: the switch still applies this session */
        }
        return true;
    }

    /**
     * A line to the Guild: Quick Chat or free text, already through
     * `ChatService`'s throttle and send filter. False, with nothing sent, for
     * a guest, with the switch off, in no Guild, or when the frame did not
     * leave. One nobody heard comes back as `unheard`.
     */
    send(payload: ChatPayload): boolean {
        if (!this.on() || !this.roster.guild()) return false;
        if (payload.k !== 'q' && payload.k !== 't') return false;
        // One conversation, as a direct message: no channel marker rides it.
        const { k, p, t, ts, seq } = payload;
        return this.session.sendWorldGuild({ k, p, t, ts, seq });
    }

    // ── Incoming ─────────────────────────────────────────────────────────────

    private receive(fromWire: string, payload: unknown): void {
        const from = relayedAccountId(fromWire);
        if (!this.on() || from === null || this.blocked.has(from)) return;
        const line = relayedLine(payload, this.acceptsFreeText);
        if (!line) return;
        const at = Date.now();
        const member = this.member(from);
        // Behind any line of theirs still waiting, so the two stay in order.
        if (member && !this.parked.some(parked => parked.from === from)) return this._received.next({ from: member, line, at });
        this.parked = [...this.parked, { from, line, at }].slice(-BALANCE.guildChat.parkedLines);
        this.lookUp([from]);
        if (!this.reading) this.flushParked();
    }

    private member(userId: number): GuildRosterMember | undefined {
        return this.roster.guild()?.members.find(member => member.userId === userId);
    }

    /** Read the roster again for whoever it does not have, each of them at most once in a while. */
    private lookUp(ids: readonly number[]): void {
        const now = Date.now();
        const strangers = ids.filter(
            id => !this.member(id) && now - (this.lookedUp.get(id) ?? -Infinity) >= BALANCE.guildChat.lookUpAgainMs,
        );
        if (strangers.length === 0) return;
        for (const id of strangers) this.lookedUp.set(id, now);
        void this.readRoster();
    }

    private async readRoster(): Promise<void> {
        if (this.reading) {
            this.readAgain = true;
            return;
        }
        this.reading = true;
        this.clearRetry();
        let read = false;
        try {
            do {
                this.readAgain = false;
                read = await this.roster.read();
            } while (read && this.readAgain);
        } catch (error) {
            this.crashReports.reportRejection('GuildMessagesService.readRoster')(error);
        } finally {
            this.reading = false;
        }
        if (read) this.flushParked();
        // Not known at all yet: asked again in a while, for as long as it is wanted.
        else if (this.roster.guild() === undefined && this.on() && this.offered()) {
            this.retry = setTimeout(() => void this.readRoster(), BALANCE.guildChat.rosterRetryMs);
        }
    }

    /** The roster was read: whoever it names is heard, and whoever it does not is not in the Guild. */
    private flushParked(): void {
        const lines = this.parked;
        this.parked = [];
        if (!this.on()) return;
        for (const { from, line, at } of lines) {
            const member = this.member(from);
            if (member && !this.blocked.has(from)) this._received.next({ from: member, line, at });
        }
    }

    private partedFrom({ userId, kind }: FriendsParting): void {
        if (userId === null) return;
        if (kind === 'unblocked') this.blocked.delete(userId);
        if (kind !== 'blocked') return;
        this.blocked.add(userId);
        this._cleared.next(userId);
    }

    private forgetSenders(): void {
        this.parked = [];
        this.lookedUp.clear();
    }

    private clearRetry(): void {
        if (this.retry !== null) clearTimeout(this.retry);
        this.retry = null;
    }

    private applyProfile(profile: PmdProfile): void {
        const on = profile.settings?.[GUILD_CHAT_SETTING] === true;
        if (on === this.seenSetting) return;
        this.seenSetting = on;
        this.apply(on);
    }

    private apply(on: boolean): void {
        this._enabled.set(on);
        this.friendMessages.guildSwitch.set(on);
    }
}
