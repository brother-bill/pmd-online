import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { HudIconComponent } from '../../../../shared/components/hud-icon/hud-icon.component';
import { LOG_TONE_GLYPHS, type DungeonLogView } from './dungeon-log-view';

/**
 * One dungeon log line in the chat widget's transcript (doc 69 §5.2, ticket
 * H8): names bold and colored by side, numbers bold, a glyph per tone, or
 * the line's own icon (`DungeonLogView.icon`). The row's accessible name is the plain sentence, so nothing is announced twice
 * and the color carries no meaning the words do not.
 *
 * The host IS the transcript's row, a `<p>` and a direct child of the
 * widget's `.chat-log`, so the log's flex layout and its fold (the newest
 * two children) see the same element they always did. Its own component
 * because the battle log's colors are a block of their own, and the
 * widget's stylesheet is held to the 12 kB anyComponentStyle budget
 * (angular.json).
 */
@Component({
    // eslint-disable-next-line @angular-eslint/component-selector -- the line IS the transcript's <p> row, a direct child of the log (its fold counts children), not an element wrapping one
    selector: 'p[appDungeonLogLine]',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [HudIconComponent],
    host: {
        class: 'message',
        '[attr.data-tone]': 'view().tone',
        '[attr.aria-label]': 'view().text',
    },
    template: `
        @if (view().icon; as icon) {
        <app-hud-icon class="line-icon" [name]="icon" />
        } @else {
        <svg class="tone-glyph" viewBox="0 0 8 8" aria-hidden="true" focusable="false">
            <path fill-rule="evenodd" [attr.d]="toneGlyphs[view().tone]" />
        </svg>
        }
        @for (seg of view().segments; track $index) {
        @switch (seg.kind) {
        @case ('text') {<span>{{ seg.text }}</span>}
        @case ('entity') {<b class="who" [attr.data-side]="seg.side">{{ seg.text }}</b>}
        @default {<b>{{ seg.text }}</b>}
        } }
    `,
    styles: [
        `
            /*
             * ── The battle log's colors (doc 69 §5.2, ticket H8) ───────
             *
             * Names bold whatever their side, colored by it; numbers and
             * other terms bold in the line's color; the line colored by
             * its tone, with a glyph whose SHAPE says the tone too (1.4.1).
             * Every color here is held to 4.5:1 on the panel, both ends of
             * its gradient (ui-colours.config.spec.ts). Only a floor has
             * these lines.
             */
            :host {
                margin: 0;
                align-self: stretch;
                /* Same rhythm as the widget's .line — a combat line and a
                   chat line are consecutive rows of one transcript, so they
                   cannot carry different leading without the log looking
                   ragged. No min-height here: a <p> is not a target, so it
                   keeps flex's 'min-height: auto'; the flex-shrink is
                   restated anyway so both kinds of row survive an
                   overflowing log identically (see the note on .line in
                   chat-widget.component.ts). */
                padding: 0.03em 0.35em;
                flex-shrink: 0;
                overflow-wrap: anywhere;
            }

            b {
                font-weight: bold;
            }

            .who[data-side='self'] {
                color: var(--pmd-gold);
            }

            .who[data-side='ally'] {
                color: var(--pmd-ok);
            }

            .who[data-side='peer'] {
                color: var(--pmd-info);
            }

            .who[data-side='foe'] {
                color: var(--dhud-log-foe);
            }

            :host([data-tone='levelUp']),
            :host([data-tone='reward']) {
                color: var(--pmd-gold);
            }

            :host([data-tone='hurt']),
            :host([data-tone='danger']) {
                color: var(--dhud-log-danger);
            }

            :host([data-tone='heal']) {
                color: var(--pmd-ok);
            }

            :host([data-tone='status']) {
                color: var(--pmd-warn);
            }

            .tone-glyph {
                display: inline-block;
                width: 0.62em;
                height: 0.62em;
                margin-right: 0.3em;
                vertical-align: -0.04em;
                fill: currentColor;
                shape-rendering: crispEdges;
            }

            /* As tall as the words, and no taller than their row. */
            .line-icon {
                --hud-icon-size: 1em;
                margin-block: -0.1em;
                margin-right: 0.3em;
                vertical-align: -0.15em;
            }
        `,
    ],
})
export class DungeonLogLineComponent {
    readonly view = input.required<DungeonLogView>();

    protected readonly toneGlyphs = LOG_TONE_GLYPHS;
}
