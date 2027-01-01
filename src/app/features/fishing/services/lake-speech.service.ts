import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { SheetImageService } from '../../../shared/lib/sprites/sheet-image.service';
import { SpriteManifestService } from '../../../shared/lib/sprites/sprite-manifest.service';
import { PRESENCE_GENDER, drawnVariantId, peerSpriteVariant, spriteVariantFor, type SpriteVariant, type SpriteVariantSource } from '../../../shared/lib/sprites/sprite-variant';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import { BALANCE } from '../../../shared/config/balance.config';
import { getEmoteDef, type EmoteDef } from '../../../shared/config/emotes/emote-registry';
import { spriteDirectoryOf } from '../../../shared/config/substitute-art';
import { getPMDSpriteInfo } from '../../../shared/lib/pokemon-data';
import { UiSettingsService } from '../../../core/services/ui-settings/ui-settings.service';
import { chatBubbleLifetimeMs } from '../../multiplayer/lib/chat/chat-bubbles';
import { CHAT_SELF } from '../../multiplayer/lib/chat/chat-protocol';
import { EMOTE_BUBBLE_MS, EmoteStage, type EmoteDriverLike } from '../../multiplayer/lib/chat/emote-stage';
import { EmotePreviewArtService } from '../../multiplayer/ui/emote-preview/emote-preview-art.service';
import { PierService } from './pier.service';

/** What a bubble holds: words or a glyph, or a face with the words it stands for. */
export interface LakeBubble {
    readonly text: string;
    /** A portrait's URL, shown in place of the text. */
    readonly face?: string;
}

/** Who a speaker is, as their pictures are looked up. */
interface SpeakerLook {
    readonly source: SpriteVariantSource;
    readonly coat: SpriteVariant;
}

/**
 * What is said on the shared pier (doc 108 §4): the town's `CHAT_BUBBLE`s,
 * as bubbles over the anglers and emotes on their bodies. A speaker is
 * `CHAT_SELF` or an angler's arrival, so a bubble stays with its angler when
 * their peer id changes, and goes with them. Anybody not on the pier is not
 * heard here: a line of theirs is in the chat.
 *
 * `ChatService` has already applied the mutes, the Team Talk switch and the
 * word filter. What an emote does is the town's `EmoteStage`; a mark with a
 * particle shows its glyph alone, as on every surface with no particles.
 *
 * **Screen readers**: a line is said by the chat, whose own live region says
 * each one once. An emote is no line, so `said` carries its words for the
 * view's live region, and the Landing under the lake says nothing meanwhile
 * (`LandingScene.chatShownElsewhere`).
 *
 * Provided by the lake's view, and gone with it.
 */
@Injectable()
export class LakeSpeechService {
    private readonly pier = inject(PierService);
    private readonly manifests = inject(SpriteManifestService);
    private readonly art = inject(EmotePreviewArtService);
    private readonly images = inject(SheetImageService);
    private readonly uiSettings = inject(UiSettingsService);

    private readonly shown = signal<ReadonlyMap<string, LakeBubble>>(new Map());
    private readonly emoting = signal<ReadonlyMap<string, object>>(new Map());
    /** The bubble over each speaker. */
    readonly bubbles = this.shown.asReadonly();
    /** The anglers who spoke or emoted just now, as arrivals. */
    readonly speaking = computed<ReadonlySet<number>>(() => new Set([...this.shown().keys(), ...this.emoting().keys()].map(Number)));

    private readonly line = signal<readonly { readonly id: number; readonly text: string }[]>([]);
    /** The last emote in words, a new entry for each, so the same one twice is said twice. */
    readonly said = this.line.asReadonly();
    private lineId = 0;
    private wordless = false;

    /** Your own Pokémon, once the view has read it. */
    private self: SpriteVariantSource | null = null;
    private driver: (id: string) => EmoteDriverLike | null = () => null;
    private readonly timers = new Set<ReturnType<typeof setTimeout>>();
    /** What each speaker's sprite can play, by its manifest. */
    private readonly plays = new Map<string, ReadonlySet<string>>();
    /** Each speaker's latest emote: an older one still reading its manifest gives way. */
    private readonly latest = new Map<string, object>();
    private readonly stage: EmoteStage;

    constructor() {
        const { uiSettings } = this;
        this.stage = new EmoteStage({
            driver: id => this.driver(id),
            hasAnimation: (id, name) => this.plays.get(id)?.has(name) ?? false,
            bubble: (id, text, face) => this.show(id, face ? { text, face } : { text }, EMOTE_BUBBLE_MS),
            loadPortrait: (id, emotion) => this.face(id, emotion),
            delay: (ms, then) => this.after(ms, then),
            get reducedMotion() {
                return uiSettings.reduceMotion();
            },
        });
        const hear = (line: EventMap[typeof AppEvents.CHAT_BUBBLE]): void => this.hear(line);
        if (BALANCE.sharedPier) EventBus.on(AppEvents.CHAT_BUBBLE, hear);
        inject(DestroyRef).onDestroy(() => {
            EventBus.off(AppEvents.CHAT_BUBBLE, hear);
            for (const timer of this.timers) clearTimeout(timer);
            this.timers.clear();
            this.latest.clear();
        });
    }

    /** The bodies emotes play on, by speaker. */
    playOn(driver: (id: string) => EmoteDriverLike | null): void {
        this.driver = driver;
    }

    /** Who you are here: whose face and animations your own emotes use. */
    setSelf(look: SpriteVariantSource): void {
        this.self = look;
    }

    /** Send an emote of your own whose words are not said: the caller says what it was for. */
    unsaid(send: () => boolean): boolean {
        this.wordless = true;
        try {
            return send();
        } finally {
            this.wordless = false;
        }
    }

    private hear({ speakerId, text, emoteId, announce }: EventMap[typeof AppEvents.CHAT_BUBBLE]): void {
        const id = this.speaker(speakerId);
        if (!text || id === null) return;
        const def = emoteId ? getEmoteDef(emoteId) : undefined;
        if (!def) {
            this.show(id, { text }, chatBubbleLifetimeMs(text));
            return;
        }
        if (announce && !this.wordless) this.line.set([{ id: ++this.lineId, text: announce }]);
        const now = {};
        this.emoting.update(map => new Map(map).set(id, now));
        this.after(EMOTE_BUBBLE_MS, () => {
            if (this.emoting().get(id) === now) this.emoting.update(map => without(map, id));
        });
        void this.perform(id, def, text);
    }

    /** `CHAT_SELF`, or the arrival of the angler with this peer id, here or in the world. */
    private speaker(speakerId: string): string | null {
        if (speakerId === CHAT_SELF) return CHAT_SELF;
        const angler = this.pier.anglers().find(({ peer, party }) => peer.peerId === speakerId || (party && peer.wid === speakerId));
        return angler ? String(angler.arrival) : null;
    }

    private look(id: string): SpeakerLook | null {
        if (id === CHAT_SELF) return this.self && { source: this.self, coat: spriteVariantFor(this.self, 'held-stone') };
        const peer = this.pier.anglers().find(angler => String(angler.arrival) === id)?.peer;
        return peer
            ? {
                  source: {
                      species: peer.species,
                      shiny: peer.shiny === 1,
                      look: peer.lk ?? null,
                      spotSeed: peer.sp ?? null,
                      gender: peer.gd === PRESENCE_GENDER.F ? 'F' : null,
                  },
                  coat: peerSpriteVariant(peer, 'town'),
              }
            : null;
    }

    private async perform(id: string, def: EmoteDef, name: string): Promise<void> {
        const turn = {};
        this.latest.set(id, turn);
        if (def.kind === 'anim') {
            const plays = await this.animationsOf(id);
            if (this.latest.get(id) !== turn) return;
            this.plays.set(id, plays);
        }
        this.stage.perform(id, def, name);
    }

    /** What the speaker's sprite can play in its coat; nothing when its manifest does not load. */
    private async animationsOf(id: string): Promise<ReadonlySet<string>> {
        const look = this.look(id);
        const manifest = look && (await this.manifests.get(spriteDirectoryOf(getPMDSpriteInfo(look.source.species).spriteId, look.coat.form)));
        if (!manifest) return new Set();
        // A look drawn with only some of the animations borrows the rest from its coat (`PmdSpriteSheets`).
        const drawn = [look.coat, { ...look.coat, look: undefined }].map(coat => drawnVariantId(manifest, coat));
        return new Set(drawn.flatMap(variant => Object.keys((variant && manifest.variants[variant]?.animations) || {})));
    }

    /** The speaker's own face, loaded, or null for one with no such picture. */
    private async face(id: string, emotion: string): Promise<string | null> {
        const look = this.look(id);
        const url = look && (await this.art.portraitUrl(look.source, emotion));
        return url && (await this.images.load(url)) ? url : null;
    }

    private show(id: string, bubble: LakeBubble, ms: number): void {
        this.shown.update(map => new Map(map).set(id, bubble));
        this.after(ms, () => {
            if (this.shown().get(id) === bubble) this.shown.update(map => without(map, id));
        });
    }

    private after(ms: number, then: () => void): void {
        const timer = setTimeout(() => {
            this.timers.delete(timer);
            then();
        }, ms);
        this.timers.add(timer);
    }
}

function without<T>(map: ReadonlyMap<string, T>, id: string): ReadonlyMap<string, T> {
    const next = new Map(map);
    next.delete(id);
    return next;
}
