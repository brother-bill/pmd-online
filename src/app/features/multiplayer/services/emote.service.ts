import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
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
import type { EmoteSlots } from '../lib/emote/emote-slots';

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

    constructor() {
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
     * Called on construction, after a Wares purchase, and after anything
     * that could have moved a belt / prize / ledger row. Cheap enough to
     * call speculatively: four record reads and a set union, and running it
     * twice is indistinguishable from running it once.
     */
    async refresh(): Promise<void> {
        try {
            const [profile, dojo, fishing, garden, storyBeats] = await Promise.all([
                this.save.getProfile(),
                this.records.dojo(),
                this.records.getFishing(),
                this.records.garden(),
                this.playedStoryBeats(),
            ]);
            const owned = deriveOwnedEmotes({
                purchased: String(profile.settings?.[SETTING_OWNED] ?? '')
                    .split(',')
                    .filter(Boolean),
                belts: dojo.belts ?? [],
                fishingPrizes: fishing.prizesOwned ?? [],
                ledgerSpecies: garden.wild ?? [],
                storyBeats,
            });
            this._owned.set(owned);
            this._slots.set(parseSlots(profile.settings?.[SETTING_SLOTS], owned));
        } catch {
            // Offline-safe: the starter six are free and need no record at
            // all, so a save that will not load still leaves a usable wheel.
            const owned = deriveOwnedEmotes({
                purchased: [],
                belts: [],
                fishingPrizes: [],
                ledgerSpecies: [],
            });
            this._owned.set(owned);
            this._slots.set(parseSlots(undefined, owned));
        }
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
     */
    async grantPurchase(emoteId: string): Promise<void> {
        if (!getEmoteDef(emoteId) || this.isOwned(emoteId)) return;
        const next = new Set(this.owned());
        next.add(emoteId);
        this._owned.set(next);
        await this.patchSettings({ [SETTING_OWNED]: [...next].sort().join(',') });
        // A newly bought emote lands on the first free spoke, so buying it
        // is the whole act — a purchase that then needs a second trip to an
        // arranging panel before it does anything reads as broken.
        const free = this.slots().indexOf(null);
        if (free >= 0) await this.setSlot(free, emoteId);
    }

    /** Put an emote (or nothing) in a slot; persists the whole wheel. */
    async setSlot(index: number, emoteId: string | null): Promise<void> {
        const next = assignSlot(this.slots(), index, emoteId, this.owned());
        if (next === this.slots()) return;
        this._slots.set(next);
        await this.patchSettings({ [SETTING_SLOTS]: serialiseSlots(next) });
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
