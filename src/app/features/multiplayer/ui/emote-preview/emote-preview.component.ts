import {
    ChangeDetectionStrategy,
    Component,
    computed,
    effect,
    inject,
    input,
    resource,
    viewChild,
} from '@angular/core';
import type { ElementRef } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { getEmoteDef, PORTRAIT_FALLBACK_EMOTION } from '../../../../shared/config/emotes/emote-registry';
import { UiSettingsService } from '../../../../core/services/ui-settings/ui-settings.service';
import { EmotePreviewArtService } from './emote-preview-art.service';
import type { EmoteParticleStrip, EmotePreviewSpeaker, EmoteSpriteStrip } from './emote-preview-art.service';

/**
 * How big a preview is drawn: the 32px art box of a shelf tile or the Buy
 * panel's thumb (`icon`), or the panel's stage, with the speaker's body
 * under what pops over its head (`stage`).
 */
export type EmotePreviewMode = 'icon' | 'stage';

/** What the preview is drawing right now, for a spec or a probe to read. */
export type EmotePreviewArt = 'loading' | 'portrait' | 'sprite' | 'glyph';

/**
 * An emote, drawn the way it will look over the player's head (Wares
 * counter, owner playtest 2026-11-21):
 *
 * > "for the sudowoodo emotes, I wish we had better icons for those. some
 * > icons are used as emojis, but others use pokemon portraits, so it
 * > should be more detailed [...] as to what is being bought."
 *
 * The shelf drew every emote as its registry glyph, so a Happy Face (your
 * own portrait in a bubble) and a Bounce (your Pokémon hopping, no bubble at
 * all) looked like two more emoji. Now every emote is drawn by what
 * `EmoteStage` will really do with it, off the same assets:
 *
 * - `emoji`: the cream speech bubble with the glyph in it. A PMD reaction
 *   (`sheet`) also plays its `Emote_*` strip beside the bubble on the stage,
 *   as the scene draws it beside the bubble when above would not fit.
 * - `portrait`: the bubble with the speaker's OWN portrait at the row's
 *   emotion (`emotePortraitTrait`, the face `loadEmotePortrait` picks). Until
 *   the portrait lands, the glyph bubble, which is what the scene shows
 *   first too.
 * - `anim`: no bubble. The speaker's sprite plays the first animation of the
 *   row's chain its manifest has, so a species with no Dance previews the
 *   Twirl or Rotate it will really do.
 *
 * The stage puts the speaker's Idle under a bubble emote, and the
 * animation itself for an `anim` one. Reduced motion stills both: a strip
 * shows its middle frame and nothing loops.
 *
 * A failure (no speaker yet, a CDN miss) falls back where the scene falls
 * back: the glyph bubble. Decorative to a screen reader (`aria-hidden`):
 * the shop's description says in words what the picture shows.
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
        @if (mode() === 'stage') {
        <span class="ground" aria-hidden="true"></span>
        @if (body(); as strip) {
        <span
            #bodyEl
            class="sprite body"
            [style.width.px]="strip.frameW"
            [style.height.px]="strip.frameH"
            [style.background-image]="'url(' + strip.url + ')'"
            [style.background-position]="stillPosition(strip)"></span>
        }
        <span class="overhead">
            @if (bubble(); as content) {
            <ng-container *ngTemplateOutlet="bubbleTpl; context: { $implicit: content }" />
            }
            @if (particle(); as strip) {
            <span
                #particleEl
                class="particle"
                [style.width.px]="strip.frameW"
                [style.height.px]="strip.frameH"
                [style.background-image]="'url(' + strip.url + ')'"
                [style.background-position]="particleStill(strip)"></span>
            }
        </span>
        } @else {
        @if (bubble(); as content) {
        <ng-container *ngTemplateOutlet="bubbleTpl; context: { $implicit: content }" />
        } @else if (body(); as strip) {
        <span class="frame">
            <span
                class="sprite"
                [style.width.px]="strip.frameW"
                [style.height.px]="strip.frameH"
                [style.background-image]="'url(' + strip.url + ')'"
                [style.background-position]="stillPosition(strip)"></span>
        </span>
        }
        }

        <ng-template #bubbleTpl let-content>
            <span class="bubble" [class.face]="content.portrait">
                @if (content.portrait) {
                <img class="portrait" [src]="content.portrait" alt="" />
                } @else {
                <span class="glyph">{{ content.glyph }}</span>
                }
            </span>
        </ng-template>
    `,
    imports: [NgTemplateOutlet],
    styles: [
        `
            /* Icon: fills the box it is put in (a tile's 32px art box, the
               Buy panel's thumb), as every item icon does. */
            :host {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
            }

            /* The speech bubble the scene draws (speech-bubble.ts): an
               opaque cream fill, a dark ink edge and a tail down to the
               speaker. */
            .bubble {
                position: relative;
                display: flex;
                align-items: center;
                justify-content: center;
                box-sizing: border-box;
                width: 100%;
                height: calc(100% - 5px);
                margin-bottom: 5px;
                background: #fffbef;
                color: #1d1f3e;
                border: 1px solid #1d1f3e;
                border-radius: 3px;
            }

            .bubble::after {
                content: '';
                position: absolute;
                left: 50%;
                bottom: -4px;
                width: 6px;
                height: 6px;
                box-sizing: border-box;
                background: #fffbef;
                border-right: 1px solid #1d1f3e;
                border-bottom: 1px solid #1d1f3e;
                transform: translateX(-50%) rotate(45deg);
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

            /* An anim icon: the speaker's frame at one source px per px,
               centered (SpriteCollab frames are centered on the body). */
            .frame {
                position: relative;
                width: 100%;
                height: 100%;
                overflow: hidden;
            }

            .sprite {
                position: absolute;
                left: 50%;
                top: 50%;
                transform: translate(-50%, -50%);
                background-repeat: no-repeat;
                image-rendering: pixelated;
            }

            /* ─── the stage ─── */
            :host(.stage) {
                display: block;
                width: 100%;
                height: 112px;
                overflow: hidden;
                border: 1px solid rgba(255, 255, 255, 0.2);
                border-radius: var(--ui-radius-sm, 4px);
                background: rgba(255, 255, 255, 0.05);
            }

            /* The body stands with its frame's centre on the ground point. */
            :host(.stage) .ground {
                position: absolute;
                left: 50%;
                top: 86px;
                width: 22px;
                height: 6px;
                transform: translate(-50%, -50%);
                border-radius: 50%;
                background: rgba(0, 0, 0, 0.35);
            }

            :host(.stage) .body {
                top: 86px;
            }

            /* Over the head: the bubble, and a PMD mark beside it. */
            :host(.stage) .overhead {
                position: absolute;
                left: 50%;
                top: 4px;
                display: flex;
                align-items: flex-end;
                gap: 2px;
                transform: translateX(-50%);
            }

            :host(.stage) .bubble {
                width: auto;
                height: auto;
                min-width: 30px;
                min-height: 28px;
                padding: 2px 5px;
            }

            :host(.stage) .bubble.face {
                padding: 2px;
            }

            :host(.stage) .portrait {
                width: 40px;
                height: 40px;
            }

            :host(.stage) .glyph {
                font-size: calc(20px * var(--ui-font-scale, 1));
            }

            .particle {
                flex: 0 0 auto;
                background-repeat: no-repeat;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class EmotePreviewComponent {
    private readonly art = inject(EmotePreviewArtService);
    private readonly ui = inject(UiSettingsService);

    /** The registry id (`portrait.happy`). */
    readonly emoteId = input.required<string>();
    /** Who emotes: the player's walker (the team leader). Null: not known yet. */
    readonly speaker = input<EmotePreviewSpeaker | null>(null);
    readonly mode = input<EmotePreviewMode>('icon');

    protected readonly def = computed(() => getEmoteDef(this.emoteId()) ?? null);

    private readonly bodyEl = viewChild<ElementRef<HTMLElement>>('bodyEl');
    private readonly particleEl = viewChild<ElementRef<HTMLElement>>('particleEl');

    /** The portrait and the body strip, fetched for this emote and speaker. */
    private readonly loaded = resource({
        params: () => ({ def: this.def(), speaker: this.speaker(), stage: this.mode() === 'stage' }),
        loader: async ({ params }): Promise<{ portrait: string | null; body: EmoteSpriteStrip | null }> => {
            const { def, speaker, stage } = params;
            if (!def || !speaker) return { portrait: null, body: null };
            const chain =
                def.kind === 'anim' && def.anim
                    ? [def.anim.animation, ...def.anim.degradeTo]
                    : stage
                      ? ['Idle']
                      : null;
            const [portrait, body] = await Promise.all([
                def.kind === 'portrait'
                    ? this.art.portraitUrl(speaker, def.portrait?.emotion ?? PORTRAIT_FALLBACK_EMOTION)
                    : Promise.resolve(null),
                chain ? this.art.spriteStrip(speaker, chain) : Promise.resolve(null),
            ]);
            return { portrait, body };
        },
    });

    private readonly settled = computed(() => {
        const status = this.loaded.status();
        return status === 'resolved' || status === 'error' || status === 'local';
    });

    protected readonly body = computed<EmoteSpriteStrip | null>(() =>
        this.loaded.hasValue() ? this.loaded.value().body : null,
    );

    private readonly portrait = computed<string | null>(() =>
        this.loaded.hasValue() ? this.loaded.value().portrait : null,
    );

    /**
     * What pops over the head, if anything: the glyph or the portrait. An
     * `anim` emote has no bubble, unless its body could not be drawn, when
     * the glyph bubble is the scene's own fallback.
     */
    protected readonly bubble = computed<{ glyph: string; portrait: string | null } | null>(() => {
        const def = this.def();
        if (!def) return null;
        if (def.kind === 'anim') {
            return this.settled() && !this.body() ? { glyph: def.glyph, portrait: null } : null;
        }
        return { glyph: def.glyph, portrait: def.kind === 'portrait' ? this.portrait() : null };
    });

    /** A PMD reaction's strip, on the stage only. */
    protected readonly particle = computed<EmoteParticleStrip | null>(() => {
        const sheet = this.def()?.sheet;
        return this.mode() === 'stage' && sheet ? this.art.particle(sheet) : null;
    });

    protected readonly shows = computed<EmotePreviewArt>(() => {
        const def = this.def();
        if (!def) return 'glyph';
        if (def.kind === 'anim') return this.body() ? 'sprite' : this.settled() ? 'glyph' : 'loading';
        if (def.kind === 'portrait') return this.portrait() ? 'portrait' : this.settled() ? 'glyph' : 'loading';
        return 'glyph';
    });

    constructor() {
        // The loops: Web Animations over background-position, one keyframe
        // per frame so SpriteCollab's uneven durations hold. Reduced motion
        // (and a DOM with no `animate`, jsdom) keeps the still frame the
        // template already set.
        effect(onCleanup => {
            const el = this.bodyEl()?.nativeElement;
            const strip = this.body();
            if (!el || !strip || this.ui.reduceMotion() || typeof el.animate !== 'function') return;
            const total = strip.durations.reduce((sum, ticks) => sum + ticks, 0);
            let at = 0;
            const frames: Keyframe[] = strip.durations.map((ticks, i) => {
                const frame = { backgroundPosition: `${-i * strip.frameW}px 0px`, offset: at / total };
                at += ticks;
                return frame;
            });
            frames.push({ backgroundPosition: `${-(strip.durations.length - 1) * strip.frameW}px 0px`, offset: 1 });
            const run = el.animate(frames, {
                duration: (total / 60) * 1000,
                iterations: Infinity,
                easing: 'steps(1, end)',
            });
            onCleanup(() => run.cancel());
        });
        effect(onCleanup => {
            const el = this.particleEl()?.nativeElement;
            const strip = this.particle();
            if (!el || !strip || this.ui.reduceMotion() || typeof el.animate !== 'function') return;
            const run = el.animate(
                [{ backgroundPosition: '0px 0px' }, { backgroundPosition: `${-strip.frames * strip.frameW}px 0px` }],
                { duration: strip.cycleMs, iterations: Infinity, easing: `steps(${strip.frames}, end)` },
            );
            onCleanup(() => run.cancel());
        });
    }

    /**
     * The frame shown when nothing loops: the middle of an emote's own
     * animation (its most telling pose), the first of a standing Idle.
     */
    protected stillPosition(strip: EmoteSpriteStrip): string {
        const index = this.def()?.kind === 'anim' ? Math.floor(strip.durations.length / 2) : 0;
        return `${-index * strip.frameW}px 0px`;
    }

    protected particleStill(strip: EmoteParticleStrip): string {
        return `${-Math.floor(strip.frames / 2) * strip.frameW}px 0px`;
    }
}
