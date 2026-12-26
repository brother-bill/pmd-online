import { NgComponentOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, signal, viewChildren } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';

import { PmdSpeechBubbleComponent } from '../../../shared/components/speech-bubble/pmd-speech-bubble.component';
import { SCREEN_NOTICE_AVOID_ATTR } from '../../../shared/lib/screen-notice/screen-notice-placement';
import { CHAT_SELF } from '../../multiplayer/lib/chat/chat-protocol';
import { townGhostLabel, type GhostLabelView } from '../../multiplayer/lib/town-peers';
import { PartySessionService } from '../../multiplayer/services/party-session.service';
import type { PierCatch } from '../lib/pier/pier-anglers';
import { layoutPierLabels, type LabelAsk, type LabelBox } from '../lib/pier/pier-label-layout';
import { namedAnglers } from '../lib/pier/pier-names';
import { LakeSpeechService, type LakeBubble } from '../services/lake-speech.service';
import { PIER_GUILD_MARKS } from '../services/pier-guild-marks';
import { PierService } from '../services/pier.service';

interface PierLabel {
    /** `CHAT_SELF`, or an angler's arrival. */
    readonly id: string;
    readonly name: (GhostLabelView & { readonly shiny: boolean }) | null;
    readonly held: PierCatch | null;
    readonly bubble: LakeBubble | null;
}

/**
 * The names, bubbles and emotes over the anglers (doc 108 §4): HTML over the
 * lake's canvas, hung from the heads the scene draws. Who is named is
 * `namedAnglers`, the words are the town's (`townGhostLabel`), what is said
 * is `LakeSpeechService`'s, and where each stands is `layoutPierLabels`.
 *
 * - **Placed per drawn frame** (`place`, from the scene's own frame), so a
 *   label never trails its angler. One whose angler is not in the picture,
 *   or that has no clear place, is hidden.
 * - **Kept clear of** everything over the lake that wears
 *   `data-screen-notice-avoid`, and of the chat's lane.
 * - **Motion**: a label moves with its angler and does nothing else, so
 *   there is nothing for reduced motion to stop.
 * - **Assistive tech**: hidden, and takes no pointer. The "Fishing now" list
 *   names everyone; the view's live region says an emote.
 *
 * Sizes are the lake's own (`lakeside-view.component.ts`): px in the pond's
 * zoomed pane, never under the phone's text floor.
 */
@Component({
    selector: 'app-lakeside-labels',
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgComponentOutlet, PmdSpeechBubbleComponent],
    host: { 'aria-hidden': 'true' },
    template: `
        @for (label of labels(); track label.id) {
            @if (label.name; as name) {
                <div #part class="label name" [attr.data-id]="label.id">
                    <p class="line" [style.color]="name.colour">
                        @if (name.emblem && marks.emblem) {
                            <ng-container *ngComponentOutlet="marks.emblem; inputs: { emblem: name.emblem }" />
                        }
                        {{ name.text }}@if (name.shiny) { ✨}
                    </p>
                    @if (label.held; as held) {
                        <p class="line held">{{ held.species }}@if (held.shiny) { ✨}</p>
                    }
                </div>
            }
            @if (label.bubble; as bubble) {
                <div #part class="label said" [attr.data-id]="label.id">
                    <app-pmd-speech-bubble class="bubble" tone="light" [class.face]="bubble.face" [shift]="shifts().get(label.id) ?? 0">
                        @if (bubble.face; as face) {
                            <img class="portrait" [src]="face" alt="" />
                        } @else {
                            {{ bubble.text }}
                        }
                    </app-pmd-speech-bubble>
                </div>
            }
        }
    `,
    styles: [
        `
            :host {
                position: absolute;
                inset: 0;
                overflow: hidden;
                pointer-events: none;
            }
            /* Hidden until its first frame has placed it. */
            .label {
                position: absolute;
                top: 0;
                left: 0;
                width: max-content;
                visibility: hidden;
                text-align: center;
            }
            .name {
                max-width: 60%;
                box-sizing: border-box;
                padding: 1px 5px;
                border-radius: 3px;
                background: var(--pmd-panel-bg);
            }
            .line {
                margin: 0;
                overflow-wrap: anywhere;
                font-size: max(var(--ui-text-floor, 0px), calc(9px * var(--ui-font-scale, 1)));
                line-height: 1.35;
                text-shadow: var(--hud-text-shadow);
            }
            .held {
                color: #fff;
            }
            .said {
                max-width: 40%;
            }
            .bubble {
                display: block;
                padding: 3px 7px;
                color: #1d1f3e;
                overflow-wrap: anywhere;
                font-size: max(var(--ui-text-floor, 0px), calc(10px * var(--ui-font-scale, 1)));
                line-height: 1.35;
            }
            .bubble.face {
                padding: 2px;
            }
            .portrait {
                display: block;
                width: 28px;
                height: 28px;
                image-rendering: pixelated;
            }
        `,
    ],
})
export class LakesideLabelsComponent {
    private readonly pier = inject(PierService);
    private readonly session = inject(PartySessionService);
    private readonly speech = inject(LakeSpeechService);
    private readonly trans = inject(TranslationService);
    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    protected readonly marks = inject(PIER_GUILD_MARKS);
    private readonly parts = viewChildren<ElementRef<HTMLElement>>('part');

    protected readonly labels = computed<readonly PierLabel[]>(() => {
        const anglers = this.pier.anglers();
        const bubbles = this.speech.bubbles();
        const speaking = this.speech.speaking();
        const named = namedAnglers(anglers, speaking);
        const yours = String(this.trans.instant('story.party.tag.yours'));
        // The news first, then your party, then the nearest: who is placed first when there is no room for all.
        const rank = (angler: (typeof anglers)[number]): number => (angler.held || speaking.has(angler.arrival) ? 0 : angler.party ? 1 : 2);
        const own = bubbles.get(CHAT_SELF);
        return [
            ...(own ? [{ id: CHAT_SELF, name: null, held: null, bubble: own }] : []),
            ...anglers
                .filter(angler => named.has(angler.arrival))
                .sort((a, b) => rank(a) - rank(b) || (a.place?.index ?? Infinity) - (b.place?.index ?? Infinity) || a.arrival - b.arrival)
                .map(({ arrival, peer, held }): PierLabel => ({
                    id: String(arrival),
                    name: { ...townGhostLabel(this.session, peer, yours, this.marks.of(peer)), shiny: peer.shiny === 1 },
                    held,
                    bubble: bubbles.get(String(arrival)) ?? null,
                })),
        ];
    });

    /** How far each bubble was slid off its speaker, which its tail makes up for. */
    protected readonly shifts = signal<ReadonlyMap<string, number>>(new Map());

    /** Hang every label from its angler's head: `heads` visits those in the picture, in shares of the lake from its top left. */
    place(heads: (visit: (id: string, x: number, y: number) => void) => void): void {
        const parts = this.parts().map(part => part.nativeElement);
        const width = this.host.offsetWidth;
        const height = this.host.offsetHeight;
        if (parts.length === 0 || !width || !height) return;

        const at = new Map<string, { x: number; y: number }>();
        heads((id, x, y) => at.set(id, { x: x * width, y: y * height }));
        // Every read before the first write: one layout a frame at most.
        const hung = parts.flatMap(element => {
            const head = at.get(element.dataset['id']!);
            if (!head) return [];
            const ask: LabelAsk = { kind: element.classList.contains('said') ? 'bubble' : 'name', head, width: element.offsetWidth, height: element.offsetHeight };
            return [{ element, ask }];
        });
        const layer = this.host.getBoundingClientRect();
        const scale = layer.width / width || 1;
        const spots = layoutPierLabels(hung.map(({ ask }) => ask), { width, height }, this.blocked(layer, scale));

        const placed = new Set<HTMLElement>();
        const shifts = new Map<string, number>();
        hung.forEach(({ element, ask }, i) => {
            const spot = spots[i];
            if (!spot) return;
            placed.add(element);
            // Whole pixels of the screen, not of the zoomed pane.
            element.style.transform = `translate(${Math.round(spot.left * scale) / scale}px, ${Math.round(spot.top * scale) / scale}px)`;
            const shift = Math.round(spot.shift);
            if (ask.kind === 'bubble' && shift !== 0) shifts.set(element.dataset['id']!, shift);
        });
        for (const element of parts) element.style.visibility = placed.has(element) ? 'visible' : '';
        const now = this.shifts();
        if (now.size !== shifts.size || [...shifts].some(([id, shift]) => now.get(id) !== shift)) this.shifts.set(shifts);
    }

    /** What stands over the lake already, in the layer's px. */
    private blocked(layer: DOMRect, scale: number): LabelBox[] {
        const root = this.host.closest('.full-view') ?? this.host.parentElement;
        return Array.from(root?.querySelectorAll(`[${SCREEN_NOTICE_AVOID_ATTR}], .chat-lane`) ?? [], element => element.getBoundingClientRect())
            .filter(rect => rect.width > 0 && rect.height > 0)
            .map(rect => ({
                left: (rect.left - layer.left) / scale,
                top: (rect.top - layer.top) / scale,
                right: (rect.right - layer.left) / scale,
                bottom: (rect.bottom - layer.top) / scale,
            }));
    }
}
