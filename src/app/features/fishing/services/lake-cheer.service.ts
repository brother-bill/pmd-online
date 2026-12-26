import { Injectable, computed, effect, inject, signal, type EffectCleanupRegisterFn } from '@angular/core';

import { ChatService } from '../../multiplayer/services/chat.service';
import { FISHING_3D } from '../config/fishing-3d.config';
import type { PierAngler, RareCatch } from '../lib/pier/pier-anglers';
import { FishingService } from './fishing.service';
import { LakeSpeechService } from './lake-speech.service';
import { PierService } from './pier.service';

/** The emote a cheer is: one of the starters everybody has, so nobody is refused for not owning it. */
export const CHEER_EMOTE = 'emoji.happy';

/** The line on show, as an i18n key. `id` is new for each one, so the same words twice are said twice. */
export interface CheerLine {
    readonly id: string;
    readonly key: string;
    readonly params: Readonly<Record<string, string>>;
}

/**
 * The news of a rare catch on the shared pier, and the cheer for it (doc 108
 * §4): `PierService.rareCatch` as one line and a button, for `cheerOfferMs`.
 *
 * - **It waits** while your own bite is on or you reel, and while the view
 *   says so (`waitWhile`). Its time starts when it shows, and starts again
 *   when it comes back from a wait, so there is always time to press.
 * - **It goes** with its angler: one who leaves or is muted takes their line,
 *   and your cheer's, along.
 * - **A cheer is an emote** (`CHEER_EMOTE`) sent by `ChatService`, whose
 *   throttle, mutes and filters are the only ones there are. One it refuses
 *   leaves everything as it was.
 *
 * Provided by the lake's view, and gone with it. With `BALANCE.sharedPier`
 * off there is never a rare catch, so nothing here ever shows.
 */
@Injectable()
export class LakeCheerService {
    private readonly pier = inject(PierService);
    private readonly fishing = inject(FishingService);
    private readonly chat = inject(ChatService);
    private readonly speech = inject(LakeSpeechService);

    private readonly hidden = signal<() => boolean>(() => false);
    private readonly waiting = computed(() => {
        const phase = this.fishing.phase();
        return phase === 'bite' || phase === 'reel' || this.hidden()();
    });

    /** The catch whose time is up, or that you cheered for. */
    private readonly over = signal<RareCatch | null>(null);
    private readonly thanked = signal<RareCatch | null>(null);

    /** The catch the line is about now, or null. */
    private readonly news = computed(() => {
        const rare = this.pier.rareCatch();
        return rare === this.over() || this.waiting() ? null : rare;
    });
    /** Your cheer, while its own line is up. */
    private readonly cheered = computed(() => {
        const rare = this.thanked();
        return rare && !this.waiting() && this.pier.rareCatch() === rare ? rare : null;
    });

    /** What is said now: the catch, or that you cheered for it. */
    readonly line = computed<CheerLine | null>(
        (): CheerLine | null => {
            const news = this.news();
            if (news) {
                const { name, caught } = news;
                return {
                    id: `catch-${news.at}`,
                    key: caught.shiny ? 'story.fishing.ui.pier.shinyCatch' : 'story.fishing.ui.pier.rareCatch',
                    params: { name, species: caught.species },
                };
            }
            const cheered = this.cheered();
            return cheered && { id: `cheer-${cheered.at}`, key: 'story.fishing.ui.pier.cheered', params: { name: cheered.name } };
        },
        { equal: (a, b) => a?.id === b?.id },
    );

    /** Is there somebody to cheer for? Never without a chat to send it on. */
    readonly offered = computed(() => this.news() !== null && this.chat.chatEnabled());

    constructor() {
        const { cheerOfferMs, cheeredLineMs } = FISHING_3D.pier;
        effect(onCleanup => {
            const news = this.news();
            if (news) after(cheerOfferMs, () => this.over.set(news), onCleanup);
        });
        effect(onCleanup => {
            if (this.cheered()) after(cheeredLineMs, () => this.thanked.set(null), onCleanup);
        });
    }

    /** Nothing shows while `hidden()`: the view's own reasons, beside your bite and your reel. */
    waitWhile(hidden: () => boolean): void {
        this.hidden.set(hidden);
    }

    /** Cheer: the angler it was for, or null when there is nobody to cheer for or the chat refused it. */
    cheer(): PierAngler | null {
        const news = this.news();
        const angler = news && this.pier.anglers().find(({ arrival }) => arrival === news.angler);
        // The line says it; the emote's own words would say it again.
        if (!angler || !this.speech.unsaid(() => this.chat.sendEmote(CHEER_EMOTE))) return null;
        this.over.set(news);
        this.thanked.set(news);
        return angler;
    }
}

function after(ms: number, then: () => void, onCleanup: EffectCleanupRegisterFn): void {
    const timer = setTimeout(then, ms);
    onCleanup(() => clearTimeout(timer));
}
