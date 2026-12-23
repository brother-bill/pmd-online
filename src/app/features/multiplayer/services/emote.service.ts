import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import type { PmdProfile } from '../../../core/services/database/database.service';
import { SaveService } from '../../../core/services/save/save.service';
import { PLAYED_BEATS } from '../../../core/services/story/played-beats';
import { TownRecordsService } from '../../../core/services/town-ledger/town-records.service';
import { ChatService } from './chat.service';
import { getEmoteDef, storyEmoteBeats } from '../../../shared/config/emotes/emote-registry';
import type { EmoteDef } from '../../../shared/config/emotes/emote-registry';
import {
    EMOTE_SLOT_COUNT,
    assignSlot,
    deriveOwnedEmotes,
    emptySlots,
    parseSlots,
    serialiseSlots,
} from '../lib/emote/emote-slots';
import type { EmoteOwnershipSources, EmoteSlots } from '../lib/emote/emote-slots';

/**
 * `profile.settings` keys (flat scalars — the settings map is
 * `Record<string, string | number | boolean>`, `database.service.ts:60`).
 *
 * Both are comma-joined strings, which is why doc 23 §11.4 can say **no
 * RxDB version bump**: the map already carries the chat mute list under
 * exactly this rule.
 */
const SETTING_OWNED = 'emotesOwned';
const SETTING_SLOTS = 'emoteSlots';

/** The two emote settings as the profile stores them (`undefined`: never written). */
interface StoredEmoteSettings {
    readonly owned: string;
    readonly slots: string | undefined;
}

function storedEmoteSettings(profile: Pick<PmdProfile, 'settings'>): StoredEmoteSettings {
    const settings = profile.settings ?? {};
    const slots = settings[SETTING_SLOTS];
    return {
        owned: String(settings[SETTING_OWNED] ?? ''),
        slots: typeof slots === 'string' ? slots : undefined,
    };
}

function splitIds(stored: string): string[] {
    return stored.split(',').filter(Boolean);
}

/** The records ownership is derived from, other than what was bought. */
type DerivedSources = Omit<EmoteOwnershipSources, 'purchased'>;

/**
 * Emote ownership and the wheel's eight slots (doc 23 §11).
 *
 * The rule worth restating at the top: **ownership is derived, then unioned
 * with what was bought.** Belts, pond prizes and the Garden Ledger are all
 * already on disk, so this service READS them rather than asking their award
 * sites to call a grant. That makes the set idempotent, makes it survive a
 * reload, and — the point of the ask's "do not invent a fifth economy" —
 * records nothing new anywhere.
 *
 * Sending goes through `ChatService`: an emote IS a chat entry (doc 23
 * §11.3), so it inherits the throttle, the flood floor, the mute set, the
 * log ordering and the solo-play rule (no party → nothing on the wire)
 * without any of them being written twice.
 */
@Injectable({ providedIn: 'root' })
export class EmoteService {
    private readonly save = inject(SaveService);
    private readonly records = inject(TownRecordsService);
    private readonly chat = inject(ChatService);
    /** The story's played beats, for a `story` row (the little dance); the default has played none. */
    private readonly playedBeats = inject(PLAYED_BEATS);
    private readonly crashReports = inject(CrashReportService);

    /** Emotes ride the chat gate — an emote IS chat (doc 23 §11.3). */
    readonly enabled = this.chat.chatEnabled;

    private readonly _owned = signal<ReadonlySet<string>>(new Set());
    readonly owned = this._owned.asReadonly();

    private readonly _slots = signal<EmoteSlots>(emptySlots());
    readonly slots = this._slots.asReadonly();

    /**
     * The wheel is open (a hold — see the component), so scenes stand down.
     *
     * This IS `ChatService.emoteWheelOpen`, not a mirror of it: every
     * scene's `isUiCaptured` closure already calls `chat.inputCaptured()`,
     * and a second capture source they each had to learn about is the kind
     * of thing one of them forgets.
     */
    readonly wheelOpen = this.chat.emoteWheelOpen;

    /** Slot rows for the wheel: the def, or null for an empty spoke. */
    readonly spokes = computed<(EmoteDef | null)[]>(() =>
        this.slots().map(id => (id ? (getEmoteDef(id) ?? null) : null)),
    );

    /** Everything owned, as rows, for the arranging panel. */
    readonly ownedDefs = computed<EmoteDef[]>(() =>
        [...this.owned()]
            .map(id => getEmoteDef(id))
            .filter((def): def is EmoteDef => !!def)
            .sort((a, b) => a.id.localeCompare(b.id)),
    );

    /**
     * What was bought and how the wheel is arranged, as the profile last
     * said (or as this tab last wrote it). `slots` undefined: never arranged.
     */
    private stored: StoredEmoteSettings = { owned: '', slots: undefined };
    /** The emote settings the profile STREAM last carried (see `applyProfile`). */
    private streamSeen: StoredEmoteSettings | null = null;
    /**
     * Moves whenever newer emote settings arrive (the stream) or are written
     * here, so a `refresh` whose profile read started before cannot put the
     * older settings back over them.
     */
    private storedRevision = 0;
    /** Belts, pond prizes, Ledger rows and story beats, as last read. */
    private derived: DerivedSources = { belts: [], fishingPrizes: [], ledgerSpecies: [], storyBeats: [] };

    constructor() {
        // Follows the profile, never only a read at boot (`ChatService`'s
        // rule, owner 2026-10-20): the boot read can land before the cloud
        // save is imported, and a restore, another tab or a reset moves the
        // two settings without this service writing them. A wheel holding a
        // copy from before showed a purchase on neither the wheel nor the
        // Arrange list while the shop had already taken it off the shelf
        // (in-game report, 2026-12-18).
        this.save
            .profileChanges()
            .pipe(takeUntilDestroyed())
            .subscribe({
                next: profile => this.applyProfile(profile),
                error: () => {
                    /* the reads in `refresh` still hold the wheel */
                },
            });
        void this.refresh();
        // A story emote is earned the moment its beat is written (the little
        // dance, at the end of the second Lantern Festival), so the wheel
        // re-derives then rather than on the next boot. The first run is the
        // constructor's own refresh above.
        const revision = this.playedBeats.revision;
        if (revision) {
            let seen = untracked(revision);
            effect(() => {
                const now = revision();
                if (now === seen) return;
                seen = now;
                untracked(() => void this.refresh());
            });
        }
    }

    /**
     * Re-derive ownership and re-read the wheel.
     *
     * Called on construction, when a story beat is written, and by anything
     * that could have moved a belt / prize / ledger row. Cheap enough to call
     * speculatively: five record reads and a set union, and running it twice
     * is indistinguishable from running it once.
     *
     * Each source is read on its own, and one that fails keeps what it last
     * read. A single throw used to drop the whole set to the six starters,
     * purchases included, so one bad record read took a bought emote off the
     * wheel and the Arrange list until the next reload.
     */
    async refresh(): Promise<void> {
        const revision = this.storedRevision;
        /** One read; null when it fails (or throws before it is a promise). */
        const keep = <T>(read: () => Promise<T>): Promise<T | null> => {
            try {
                return read().catch(() => null);
            } catch {
                return Promise.resolve(null);
            }
        };
        const [profile, dojo, fishing, garden, storyBeats] = await Promise.all([
            keep(() => this.save.getProfile()),
            keep(() => this.records.dojo()),
            keep(() => this.records.getFishing()),
            keep(() => this.records.garden()),
            keep(() => this.playedStoryBeats()),
        ]);
        this.derived = {
            belts: dojo ? (dojo.belts ?? []) : this.derived.belts,
            fishingPrizes: fishing ? (fishing.prizesOwned ?? []) : this.derived.fishingPrizes,
            ledgerSpecies: garden ? (garden.wild ?? []) : this.derived.ledgerSpecies,
            storyBeats: storyBeats ?? this.derived.storyBeats,
        };
        // A read that started before newer settings arrived is older than
        // them: the stream (or a write here) has the last word.
        if (profile && revision === this.storedRevision) {
            this.stored = storedEmoteSettings(profile);
        }
        this.publish();
    }

    /**
     * One profile from `SaveService.profileChanges`: a write here, a cloud
     * restore, another tab, a reset.
     *
     * Taken only when the STORED emote settings moved since the last profile
     * the stream carried, not on every profile write (`ChatService.applyProfile`'s
     * rule): `setSlot` sets its signal before its own write lands, and an
     * unrelated write in between (money, a story flag) still carries the old
     * wheel, which would otherwise flick the slot back until it caught up.
     */
    private applyProfile(profile: PmdProfile): void {
        const next = storedEmoteSettings(profile);
        const seen = this.streamSeen;
        this.streamSeen = next;
        if (seen && seen.owned === next.owned && seen.slots === next.slots) return;
        this.stored = next;
        this.storedRevision++;
        this.publish();
    }

    /** The owned set and the wheel, from `stored` and `derived`. */
    private publish(): void {
        const owned = this.ownedFrom(splitIds(this.stored.owned));
        this._owned.set(owned);
        this._slots.set(parseSlots(this.stored.slots, owned));
    }

    private ownedFrom(purchased: readonly string[]): Set<string> {
        return deriveOwnedEmotes({ ...this.derived, purchased });
    }

    /**
     * The beats a `story` row names that this save has played. A beat that
     * cannot be read counts as unplayed, so one bad read costs that emote,
     * not the whole wheel.
     */
    private async playedStoryBeats(): Promise<string[]> {
        const beats = storyEmoteBeats();
        const played = await Promise.all(
            beats.map(beat => this.playedBeats.hasBeat(beat).catch(() => false)),
        );
        return beats.filter((_, i) => played[i]);
    }

    isOwned(emoteId: string): boolean {
        return this.owned().has(emoteId);
    }

    /**
     * Buy one at the Wares counter. Ownership only — the money has already
     * moved by the time this is called (the counter owns the wallet), and
     * an emote is not a bag item, so nothing here touches inventory.
     *
     * The purchase list and the wheel are read and written inside the
     * profile lock, from what is STORED, never from this service's copy: a
     * copy from before a cloud restore would otherwise write the older list
     * back over the purchases the restore brought.
     */
    async grantPurchase(emoteId: string): Promise<void> {
        if (!getEmoteDef(emoteId)) return;
        let written: { owned: string; slots: string } | null = null;
        try {
            written = await this.save.mutateProfile(current => {
                const stored = storedEmoteSettings(current);
                const bought = splitIds(stored.owned);
                const nextBought = bought.includes(emoteId) ? bought : [...bought, emoteId].sort();
                const owned = this.ownedFrom(nextBought);
                // A newly bought emote lands on the first free spoke, so buying
                // it is the whole act — a purchase that then needs a second trip
                // to an arranging panel before it does anything reads as broken.
                const wheel = parseSlots(stored.slots, owned);
                const free = wheel.indexOf(null);
                const nextWheel = wheel.includes(emoteId) || free < 0 ? wheel : assignSlot(wheel, free, emoteId, owned);
                const next = { owned: nextBought.join(','), slots: serialiseSlots(nextWheel) };
                if (next.owned === stored.owned && next.slots === stored.slots) return { patch: {}, result: next };
                return {
                    patch: {
                        settings: { ...(current.settings ?? {}), [SETTING_OWNED]: next.owned, [SETTING_SLOTS]: next.slots },
                    },
                    result: next,
                };
            });
        } catch (error) {
            // Paid for, so this session keeps it whatever the disk said.
            this.crashReports.reportRejection('EmoteService.grantPurchase')(error);
        }
        if (written) {
            this.stored = written;
        } else {
            const bought = splitIds(this.stored.owned);
            if (!bought.includes(emoteId)) {
                this.stored = { ...this.stored, owned: [...bought, emoteId].sort().join(',') };
            }
            const owned = this.ownedFrom(splitIds(this.stored.owned));
            const wheel = parseSlots(this.stored.slots, owned);
            const free = wheel.indexOf(null);
            if (!wheel.includes(emoteId) && free >= 0) {
                this.stored = { ...this.stored, slots: serialiseSlots(assignSlot(wheel, free, emoteId, owned)) };
            }
        }
        this.storedRevision++;
        this.publish();
    }

    /** Put an emote (or nothing) in a slot; persists the whole wheel. */
    async setSlot(index: number, emoteId: string | null): Promise<void> {
        const next = assignSlot(this.slots(), index, emoteId, this.owned());
        if (next === this.slots()) return;
        const slots = serialiseSlots(next);
        this.stored = { ...this.stored, slots };
        this.storedRevision++;
        this._slots.set(next);
        await this.patchSettings({ [SETTING_SLOTS]: slots });
    }

    /**
     * Play the slot at `index`. False when the slot is empty, the emote is
     * not owned, or chat's throttle refused it.
     */
    playSlot(index: number): boolean {
        const emoteId = this.slots()[index];
        return emoteId ? this.play(emoteId) : false;
    }

    /**
     * Ownership is checked HERE as well as on the wire, and neither check
     * is load-bearing alone: this one stops the UI offering something a
     * save-file edit put on the wheel, and the wire's stops a modified
     * peer's emote rendering on our screen.
     */
    play(emoteId: string): boolean {
        if (!this.enabled()) return false;
        if (!getEmoteDef(emoteId) || !this.isOwned(emoteId)) return false;
        return this.chat.sendEmote(emoteId);
    }

    /**
     * An emote the body does by itself (`idle-emotes.ts`: a run in circles
     * spins, a player gone quiet naps; owner 2026-12-19). The wheel's send,
     * so the party and the world see it, under the same chat gate and
     * throttle, but with no ownership check: it plays "naturally", bought or
     * not, and nothing is added to what is owned or to the wheel.
     */
    playNatural(emoteId: string): boolean {
        if (!this.enabled()) return false;
        if (!getEmoteDef(emoteId)) return false;
        return this.chat.sendEmote(emoteId);
    }

    /** Slot count, so the component never spells the number itself. */
    readonly slotCount = EMOTE_SLOT_COUNT;

    private async patchSettings(patch: Record<string, string>): Promise<void> {
        try {
            // Read inside the lock and spread: chat, fishing and this all
            // write their own keys into one settings map, and a
            // read-then-write outside the lock is how two of them erase
            // each other (the comment `ChatService.patchSettings` carries).
            await this.save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), ...patch } },
                result: null,
            }));
        } catch {
            /* settings write failed — the in-memory state still applies */
        }
    }
}
