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
import {
    faceKeyOf,
    facesForAnyone,
    hasFace,
    isSoldFace,
    readFaces,
    settledFaces,
    withFaces,
} from '../lib/emote/emote-faces';
import type { BoughtFaces } from '../lib/emote/emote-faces';
import { SceneService } from '../../../core/services/scene/scene.service';
import { Scenes } from '../../../shared/enums/scenes';
import { getPMDSpecies } from '../../../shared/lib/pokemon-data';
import type { SpriteVariantSource } from '../../../shared/lib/sprites/sprite-variant';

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
 * A face the Wares sell is owned per Pokémon (`emote-faces.ts`, owner
 * 2026-12-21). `owned` is what the PLAYER has for anyone, which is what may
 * sit on the wheel: a face stays in its slot while a Pokémon without it
 * leads. `isOwned`, `canPlay` and `ownedBy` answer for one Pokémon.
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

    private readonly scenes = inject(SceneService);

    /** Faces bought, by whose they are. */
    private readonly _faces = signal<BoughtFaces>(new Map());
    /** Who emotes right now (`syncSpeaker`); null until the save answers. */
    private readonly speaker = signal<SpriteVariantSource | null>(null);
    private readonly speakerFace = computed(() => faceKeyOf(this.speaker()));
    /** That Pokémon's species name, for "not Pikachu's yet". */
    readonly speakerName = computed(() => {
        const species = this.speaker()?.species;
        return species ? (getPMDSpecies(species)?.name ?? species) : '';
    });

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
        // Who emotes changes with the place: the town look in town, the
        // leader in a dungeon. The wheel asks again as it opens.
        effect(() => {
            this.scenes.currentScene();
            untracked(() => void this.syncSpeaker());
        });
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
            const bought = String(profile.settings?.[SETTING_OWNED] ?? '').split(',').filter(Boolean);
            const faces = await this.boughtFaces(profile.settings, bought);
            this._faces.set(faces);
            const owned = deriveOwnedEmotes({
                purchased: [...bought.filter(id => !isSoldFace(id)), ...facesForAnyone(faces)],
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
     * The faces on the save, settling a save from before they were per
     * Pokémon on the way: each face it bought goes to everyone on its
     * roster, once (`settledFaces`). Decided again inside the lock, so two
     * reads at boot settle it once.
     */
    private async boughtFaces(
        settings: Record<string, string | number | boolean> | undefined,
        bought: readonly string[],
    ): Promise<BoughtFaces> {
        if (!bought.some(isSoldFace)) return readFaces(settings);
        const roster = await this.save.getRoster();
        if (!settledFaces(settings, bought, roster)) return readFaces(settings);
        return this.save.mutateProfile(current => {
            const patch = settledFaces(current.settings, bought, roster);
            const next = { ...(current.settings ?? {}), ...(patch ?? {}) };
            return { patch: patch ? { settings: next } : {}, result: readFaces(next) };
        });
    }

    /**
     * Learn who emotes now: the Pokémon the town draws the player as, or in
     * a dungeon the leader. A save that cannot say leaves the last answer.
     */
    async syncSpeaker(): Promise<void> {
        try {
            const { leader, look } = await this.save.getTownLook();
            const inDungeon = this.scenes.getCurrentScene()?.scene?.key === Scenes.Dungeon;
            this.speaker.set((inDungeon ? leader : look) ?? null);
        } catch {
            /* no save to ask yet: the next scene or wheel asks again */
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

    /** Owned for anyone, or, for a face the Wares sell, for `pokemon` when one is named. */
    isOwned(emoteId: string, pokemon?: SpriteVariantSource | null): boolean {
        if (!this.owned().has(emoteId)) return false;
        return !pokemon || !isSoldFace(emoteId) || hasFace(this._faces(), faceKeyOf(pokemon), emoteId);
    }

    /** What `pokemon` can do: the player's emotes, less the faces that are not its own. */
    ownedBy(pokemon: SpriteVariantSource | null): ReadonlySet<string> {
        return new Set([...this.owned()].filter(id => this.isOwned(id, pokemon)));
    }

    /** Whether whoever emotes now can do it. A face needs to be theirs. */
    canPlay(emoteId: string): boolean {
        if (!this.owned().has(emoteId)) return false;
        return !isSoldFace(emoteId) || hasFace(this._faces(), this.speakerFace(), emoteId);
    }

    /**
     * Buy one at the Wares counter: a face for `pokemon`, anything else for
     * good. Ownership only — the money has already moved by the time this is
     * called (the counter owns the wallet), and an emote is not a bag item,
     * so nothing here touches inventory.
     */
    async grantPurchase(emoteId: string, pokemon: SpriteVariantSource | null = null): Promise<void> {
        if (!getEmoteDef(emoteId)) return;
        const onWheel = this.owned().has(emoteId);
        if (isSoldFace(emoteId)) {
            const key = faceKeyOf(pokemon ?? this.speaker());
            if (!key || hasFace(this._faces(), key, emoteId)) return;
            const own = (settings?: Record<string, string | number | boolean>) => withFaces(settings, [key], [emoteId]);
            await this.patchSettings(own);
            // Held in memory too, so a settings write that failed still shows.
            const faces = new Map(this._faces());
            for (const [who, mask] of readFaces(own())) faces.set(who, (faces.get(who) ?? 0) | mask);
            this._faces.set(faces);
            this._owned.update(owned => new Set(owned).add(emoteId));
        } else {
            if (onWheel) return;
            const next = new Set(this.owned()).add(emoteId);
            this._owned.set(next);
            // Added to what the save holds: a face bought before faces were
            // per Pokémon stays listed, so an older build still sees it.
            await this.patchSettings(settings => ({
                [SETTING_OWNED]: [
                    ...new Set([
                        ...String(settings?.[SETTING_OWNED] ?? '').split(',').filter(Boolean),
                        ...[...next].filter(id => !isSoldFace(id)),
                    ]),
                ].sort().join(','),
            }));
        }
        // A newly bought emote lands on the first free spoke, so buying it
        // is the whole act — a purchase that then needs a second trip to an
        // arranging panel before it does anything reads as broken. A face
        // someone else already had keeps the place the player gave it.
        const free = this.slots().indexOf(null);
        if (!onWheel && free >= 0) await this.setSlot(free, emoteId);
    }

    /** Put an emote (or nothing) in a slot; persists the whole wheel. */
    async setSlot(index: number, emoteId: string | null): Promise<void> {
        const next = assignSlot(this.slots(), index, emoteId, this.owned());
        if (next === this.slots()) return;
        this._slots.set(next);
        await this.patchSettings(() => ({ [SETTING_SLOTS]: serialiseSlots(next) }));
    }

    /**
     * Play the slot at `index`. False when the slot is empty, the emote is
     * not owned (or not this Pokémon's face), or chat's throttle refused it.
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
        if (!getEmoteDef(emoteId) || !this.canPlay(emoteId)) return false;
        return this.chat.sendEmote(emoteId);
    }

    /** Slot count, so the component never spells the number itself. */
    readonly slotCount = EMOTE_SLOT_COUNT;

    private async patchSettings(
        patch: (settings: Record<string, string | number | boolean> | undefined) => Record<string, string>,
    ): Promise<void> {
        try {
            // Read inside the lock and spread: chat, fishing and this all
            // write their own keys into one settings map, and a
            // read-then-write outside the lock is how two of them erase
            // each other (the comment `ChatService.patchSettings` carries).
            await this.save.mutateProfile(current => ({
                patch: { settings: { ...(current.settings ?? {}), ...patch(current.settings) } },
                result: null,
            }));
        } catch {
            /* settings write failed — the in-memory state still applies */
        }
    }
}
