import { ChangeDetectionStrategy, Component, computed, inject, input, resource } from '@angular/core';
import { getEmoteDef, PORTRAIT_FALLBACK_EMOTION } from '../../../../shared/config/emotes/emote-registry';
import { PmdSpeechBubbleComponent } from '../../../../shared/components/speech-bubble/pmd-speech-bubble.component';
import { EmoteStripComponent } from '../emote-strip/emote-strip.component';
import { EmotePreviewArtService } from './emote-preview-art.service';
import type { EmotePreviewSpeaker, EmoteStrip } from './emote-preview-art.service';

/**
 * How big a preview is drawn: the 32px art box of a shelf tile (`icon`), or
 * the panel's stage, with the speaker's body under what pops over its head
 * (`stage`).
 */
export type EmotePreviewMode = 'icon' | 'stage';

/** What the preview is drawing right now, for a spec or a probe to read. */
export type EmotePreviewArt = 'loading' | 'portrait' | 'sprite' | 'particle' | 'glyph';

/**
 * An emote, drawn the way it will look over the player's head, by what
 * `EmoteStage` will really do with it and off the same assets:
 *
 * - `portrait`: the speech bubble with the speaker's OWN portrait at the
 *   row's emotion (`emotePortraitTrait`, the face `loadEmotePortrait` picks).
 * - `anim`: no bubble. The speaker's sprite plays the first animation of the
 *   row's chain its manifest has, so a species with no Dance previews the
 *   Twirl or Rotate it will really do.
 * - `emoji`: a PMD reaction (`sheet`: Angry, Surprise, Notice…) is its
 *   playing `Emote_*` strip on a tile; the stage has the glyph bubble beside
 *   it, as the scene does. The rest (Star, Gift, Sleepy…) have no other art
 *   in the game: the bubble with the glyph in it IS the emote.
 *
 * Every strip loops, on a tile too, and is fit to its box by the pixels it
 * paints (`app-emote-strip`), so no emote is cut off. While art loads the
 * preview shows none of it; the glyph stands in only once the art has really
 * failed, which is the scene's fallback too (owner, 2026-12-21: "we
 * shouldn't need to show the fallback image if we have the proper animation
 * for it").
 *
 * Decorative to a screen reader (`aria-hidden`): the shop says in words what
 * the picture shows.
 */
@Component({
    selector: 'app-emote-preview',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'pmd-emote-preview',
        'aria-hidden': 'true',
        '[class.stage]': "mode() === 'stage'",
        '[attr.data-emote-kind]': 'def()?.kind ?? null',
        '[attr.data-emote-art]': 'shows()',
    },
    template: `
        @if (bubble() || particle()) {
        <span class="overhead">
            @if (bubble(); as content) {
            <app-pmd-speech-bubble class="bubble" tone="light" [unit]="1" [class.face]="def()?.kind === 'portrait'">
                @if (content.portrait) {
                <img class="portrait" [src]="content.portrait" alt="" />
                } @else {
                <span class="glyph">{{ content.glyph }}</span>
                }
            </app-pmd-speech-bubble>
            }
            @if (particle(); as strip) {
            <app-emote-strip class="particle" [strip]="strip" [room]="16" />
            }
        </span>
        }
        @if (body(); as strip) {
        <app-emote-strip
            class="body"
            [strip]="strip"
            [room]="mode() === 'stage' && def()?.kind === 'anim' ? 40 : 28"
            [ground]="mode() === 'stage'"
            [still]="def()?.anim ? null : 0" />
        }
    `,
    imports: [EmoteStripComponent, PmdSpeechBubbleComponent],
    styles: [
        `
            /* Icon: fills the box it is put in (a tile's 32px art box), as
               every item icon does. */
            :host {
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            .overhead {
                display: flex;
                align-items: center;
                justify-content: center;
                width: 100%;
                height: 100%;
                min-height: 0;
            }

            .body,
            .particle {
                flex: 1 1 0;
                width: 100%;
                height: 100%;
            }

            /* The speech bubble the scene draws: the game's one bubble
               outline (app-pmd-speech-bubble, light), box and tail one
               silhouette, at one CSS px a frame px as the scene draws it at
               1x. It reserves the tail under itself (a 4px margin, set here
               too for its first frame); the 1px padding keeps a portrait
               inside the ink ring. */
            .bubble {
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: calc(100% - 4px);
                margin-bottom: 4px;
                padding: 1px;
                color: #1d1f3e;
            }

            /* Emoji and the PMD marks are fallback-face glyphs: their own
               line box, never the game font's 0.625. */
            .glyph {
                font-size: calc(15px * var(--ui-font-scale, 1));
                line-height: 1;
            }

            .portrait {
                position: relative;
                z-index: 1;
                width: 100%;
                height: 100%;
                object-fit: contain;
                image-rendering: pixelated;
            }

            /* ─── the stage: what pops up over the body, which has the rest ─── */
            :host(.stage) {
                box-sizing: border-box;
                gap: var(--ui-space-1, 2px);
                width: 100%;
                height: var(--stage-height, 148px);
                padding: var(--ui-space-2, 4px);
                overflow: hidden;
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm, 4px);
                background: rgba(255, 255, 255, 0.05);
            }

            :host(.stage) .overhead {
                flex: 0 0 auto;
                align-items: flex-end;
                gap: 2px;
                height: auto;
            }

            :host(.stage) .bubble {
                width: auto;
                height: auto;
                min-width: 30px;
                min-height: 28px;
                padding: 2px 5px;
            }

            :host(.stage) .bubble.face {
                min-width: 44px;
                min-height: 44px;
                padding: 2px;
            }

            :host(.stage) .portrait {
                width: 40px;
                height: 40px;
            }

            :host(.stage) .glyph {
                font-size: calc(20px * var(--ui-font-scale, 1));
            }

            :host(.stage) .particle {
                flex: 0 0 auto;
                width: 40px;
                height: 40px;
            }
        `,
    ],
})
export class EmotePreviewComponent {
    private readonly art = inject(EmotePreviewArtService);

    /** The registry id (`portrait.happy`). */
    readonly emoteId = input.required<string>();
    /** Who emotes: the player's walker (the team leader). Null: not known yet. */
    readonly speaker = input<EmotePreviewSpeaker | null>(null);
    readonly mode = input<EmotePreviewMode>('icon');

    protected readonly def = computed(() => getEmoteDef(this.emoteId()) ?? null);

    /** The art of this emote on this speaker. A mark needs no speaker, the rest waits for one. */
    private readonly loaded = resource({
        params: () => {
            const def = this.def();
            const speaker = this.speaker();
            return def && (speaker || def.kind === 'emoji') ? { def, speaker, stage: this.mode() === 'stage' } : undefined;
        },
        loader: async ({ params: { def, speaker, stage } }): Promise<{
            portrait: string | null;
            body: EmoteStrip | null;
            particle: EmoteStrip | null;
        }> => {
            const chain = def.anim && (stage || def.kind === 'anim') ? [def.anim.animation, ...def.anim.degradeTo] : stage ? ['Idle'] : null;
            const [portrait, body, particle] = await Promise.all([
                def.kind === 'portrait' && speaker
                    ? this.art.portraitUrl(speaker, def.portrait?.emotion ?? PORTRAIT_FALLBACK_EMOTION)
                    : null,
                chain && speaker ? this.art.spriteStrip(speaker, chain) : null,
                def.sheet ? this.art.particle(def.sheet) : null,
            ]);
            return { portrait, body, particle };
        },
    });

    private readonly pieces = computed(() => (this.loaded.hasValue() ? this.loaded.value() : null));
    /** The art answered, or cannot: only now is a missing piece a failure. */
    private readonly settled = computed(() => {
        const status = this.loaded.status();
        return status === 'resolved' || status === 'error' || status === 'local';
    });

    protected readonly body = computed(() => this.pieces()?.body ?? null);
    protected readonly particle = computed(() => this.pieces()?.particle ?? null);

    protected readonly shows = computed<EmotePreviewArt>(() => {
        const def = this.def();
        const pieces = this.pieces();
        if (!def || (def.kind === 'emoji' && !def.sheet)) return 'glyph';
        if (def.kind === 'portrait' && pieces?.portrait) return 'portrait';
        if (def.kind === 'anim' && pieces?.body) return 'sprite';
        if (def.sheet && pieces?.particle) return 'particle';
        return this.settled() ? 'glyph' : 'loading';
    });

    /**
     * What pops over the head, if anything: the portrait, or the glyph where
     * that is the emote (or all that is left of it).
     */
    protected readonly bubble = computed<{ glyph: string; portrait: string | null } | null>(() => {
        const def = this.def();
        const shows = this.shows();
        if (!def) return null;
        if (shows === 'portrait') return { glyph: def.glyph, portrait: this.pieces()?.portrait ?? null };
        // The scene shows the glyph bubble beside its mark; a tile, the mark alone.
        return shows === 'glyph' || (shows === 'particle' && this.mode() === 'stage')
            ? { glyph: def.glyph, portrait: null }
            : null;
    });
}
