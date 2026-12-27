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
import {
    faceKeyOf,
    FACES_SETTLED_SETTING,
    facesForAnyone,
    faceSettings,
    hasFace,
    isSoldFace,
    readFaces,
    settledFaces,
    withFaces,
} from '../lib/emote/emote-faces';
import type { BoughtFaces } from '../lib/emote/emote-faces';
import { SceneService } from '../../../core/services/scene/scene.service';
import { Scenes } from '../../../shared/enums/scenes';
import { getPMDSpecies, loadPmdDex } from '../../../shared/lib/pokemon-data';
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

/** The emote settings as the profile stores them (`slots` undefined: never written). */
interface StoredEmoteSettings {
    readonly owned: string;
    readonly slots: string | undefined;
    /** Whose faces were bought (`emote-faces.ts`), as stored. */
    readonly faces: Readonly<Record<string, string | boolean>>;
}

function sameSettings(a: StoredEmoteSettings, b: StoredEmoteSettings): boolean {
    const [was, is] = [Object.entries(a.faces), Object.keys(b.faces)];
    return a.owned === b.owned && a.slots === b.slots && was.length === is.length && was.every(([key, value]) => b.faces[key] === value);
}

function storedEmoteSettings(profile: Pick<PmdProfile, 'settings'>): StoredEmoteSettings {
    const settings = profile.settings ?? {};
    const slots = settings[SETTING_SLOTS];
    return {
        owned: String(settings[SETTING_OWNED] ?? ''),
        slots: typeof slots === 'string' ? slots : undefined,
        faces: faceSettings(settings),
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
    private readonly crashReports = inject(CrashReportService);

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

    /** The chat is open to write in, so the keys and the pad are its own. */
    readonly composing = computed(() => this.chat.panelOpen());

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
    private stored: StoredEmoteSettings = { owned: '', slots: undefined, faces: {} };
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
        await this.settleFaces();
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
        if (seen && sameSettings(seen, next)) return;
        this.stored = next;
        this.storedRevision++;
        this.publish();
        void this.settleFaces();
    }

    /** The owned set and the wheel, from `stored` and `derived`. */
    private publish(): void {
        this._faces.set(readFaces(this.stored.faces));
        const owned = this.ownedFrom(this.stored);
        this._owned.set(owned);
        this._slots.set(parseSlots(this.stored.slots, owned));
    }

    private ownedFrom({ owned, faces }: StoredEmoteSettings): Set<string> {
        const settled = faces[FACES_SETTLED_SETTING] === true;
        const purchased = splitIds(owned).filter(id => !settled || !isSoldFace(id));
        return deriveOwnedEmotes({ ...this.derived, purchased: [...purchased, ...facesForAnyone(readFaces(faces))] });
    }

    /** The dex chunk; a spec holds it back. */
    loadDex: () => Promise<void> = loadPmdDex;

    /**
     * Settle a save from before faces were per Pokémon: each face it bought
     * goes to everyone on its roster, once (`settledFaces`). Decided again
     * inside the lock, so two reads settle it once. Until then such a face
     * counts for the player (`ownedFrom`), so nothing leaves the wheel.
     */
    private async settleFaces(): Promise<void> {
        const { owned, faces } = this.stored;
        if (faces[FACES_SETTLED_SETTING] === true || !splitIds(owned).some(isSoldFace)) return;
        try {
            // `refresh` runs at the front door, before the dex that `settledFaces` reads is there.
            await this.loadDex();
            const roster = await this.save.getRoster();
            const settled = await this.save.mutateProfile(current => {
                const patch = settledFaces(current.settings, splitIds(storedEmoteSettings(current).owned), roster);
                const settings = { ...(current.settings ?? {}), ...(patch ?? {}) };
                return { patch: patch ? { settings } : {}, result: patch ? storedEmoteSettings({ settings }) : null };
            });
            if (!settled) return;
            this.stored = { ...this.stored, faces: settled.faces };
            this.storedRevision++;
            this.publish();
        } catch (error) {
            this.crashReports.reportRejection('EmoteService.settleFaces')(error);
        }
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
     * Buy one at the Wares counter: a face for `pokemon` (whoever emotes now,
     * unless it is named), anything else for good. Ownership only: the money
     * has already moved by the time this is called (the counter owns the
     * wallet), and an emote is not a bag item, so nothing here touches
     * inventory.
     *
     * The purchase and the wheel are read and written inside the profile
     * lock, from what is STORED, never from this service's copy: a copy from
     * before a cloud restore would otherwise write the older list back over
     * the purchases the restore brought.
     */
    async grantPurchase(emoteId: string, pokemon: SpriteVariantSource | null = null): Promise<void> {
        if (!getEmoteDef(emoteId)) return;
        const face = isSoldFace(emoteId);
        const key = face ? faceKeyOf(pokemon ?? this.speaker()) : null;
        if (face && !key) return;
        const bought = (stored: StoredEmoteSettings): StoredEmoteSettings => {
            const had = this.ownedFrom(stored).has(emoteId);
            const ids = splitIds(stored.owned);
            const next: StoredEmoteSettings = key
                ? { ...stored, faces: { ...stored.faces, ...withFaces(stored.faces, [key], [emoteId]) } }
                : { ...stored, owned: ids.includes(emoteId) ? stored.owned : [...ids, emoteId].sort().join(',') };
            const owned = this.ownedFrom(next);
            // A newly bought emote lands on the first free spoke, so buying
            // it is the whole act — a purchase that then needs a second trip
            // to an arranging panel before it does anything reads as broken.
            // A face someone else already had keeps the place it was given.
            const wheel = parseSlots(next.slots, owned);
            const free = wheel.indexOf(null);
            const lands = !(face && had) && !wheel.includes(emoteId) && free >= 0;
            return { ...next, slots: serialiseSlots(lands ? assignSlot(wheel, free, emoteId, owned) : wheel) };
        };
        try {
            this.stored = await this.save.mutateProfile(current => {
                const stored = storedEmoteSettings(current);
                const next = bought(stored);
                if (sameSettings(stored, next)) return { patch: {}, result: next };
                return {
                    patch: {
                        settings: {
                            ...(current.settings ?? {}),
                            ...next.faces,
                            ...(next.owned !== stored.owned && { [SETTING_OWNED]: next.owned }),
                            [SETTING_SLOTS]: next.slots ?? '',
                        },
                    },
                    result: next,
                };
            });
        } catch (error) {
            // Paid for, so this session keeps it whatever the disk said.
            this.crashReports.reportRejection('EmoteService.grantPurchase')(error);
            this.stored = bought(this.stored);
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

    private async patchSettings(
        patch: Record<string, string>,
    ): Promise<void> {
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
