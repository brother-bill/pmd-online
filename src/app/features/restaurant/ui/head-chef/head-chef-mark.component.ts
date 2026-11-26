import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ACCESSORIES } from '../../../../shared/config/accessories.config';
import { accessoryPreview } from '../../../../shared/lib/wardrobe/accessory-preview';
import type { AccessoryPreview } from '../../../../shared/lib/wardrobe/accessory-preview';
import { CHEF_TOQUE } from '../../scenes/cosmetics/chef-looks';

/** The chef's toque, from the wardrobe's own pixels (`accessories.config.ts`). */
export const HEAD_CHEF_MARK: AccessoryPreview | null = (() => {
    const def = ACCESSORIES.find(entry => entry.id === CHEF_TOQUE);
    return def ? accessoryPreview(def) : null;
})();

/**
 * The head chef's mark (owner 2026-11-26: "show who it is"): the toque every
 * chef wears in the kitchen, drawn small beside a name. Decoration only —
 * wherever it stands, the words "Head chef" stand beside it, so the mark is
 * never the only signal (1.1.1). Sized in `em` off its host's font, so it
 * scales with the text it sits by, and drawn pixel-crisp.
 */
@Component({
    selector: 'app-head-chef-mark',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (mark; as art) {
            <svg aria-hidden="true" focusable="false" [attr.viewBox]="'0 0 ' + art.w + ' ' + art.h">
                @for (run of art.runs; track $index) {
                    <rect [attr.x]="run.x" [attr.y]="run.y" [attr.width]="run.w" height="1" [attr.fill]="run.fill" />
                }
            </svg>
        }
    `,
    styles: [
        `
            :host {
                display: inline-flex;
                flex: none;
                width: 1.25em;
                height: 1.05em;
                vertical-align: middle;
            }
            svg {
                display: block;
                width: 100%;
                height: 100%;
                image-rendering: pixelated;
                shape-rendering: crispEdges;
            }
        `,
    ],
})
export class HeadChefMarkComponent {
    protected readonly mark = HEAD_CHEF_MARK;
}
