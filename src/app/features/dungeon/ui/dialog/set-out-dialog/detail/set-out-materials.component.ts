import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { ItemIconComponent } from '../../../../../../shared/components/item-icon/item-icon.component';
import type { GateMaterials } from './materials';

/**
 * The body of the gate's Materials section (owner 2026-12-23): one row per
 * band in Local wildlife's layout, each material a chip with its icon and
 * its name. The disclosure's header names the section and says the count.
 *
 * Not interactive: the chips are a list named by its band, and the name is
 * text on screen, so the icon is decoration and one that fails to load
 * leaves nothing unnamed.
 */
@Component({
    selector: 'app-set-out-materials',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent],
    template: `
        @for (band of materials().bands; track band.band) {
        <div class="band" [attr.data-band]="band.band">
            <span class="band-label" [id]="'set-out-materials-' + band.band">{{ band.label }}</span>
            <ul class="chips" [attr.aria-labelledby]="'set-out-materials-' + band.band">
                @for (material of band.materials; track material.itemId) {
                <li class="chip" [attr.data-material]="material.itemId">
                    <app-item-icon class="chip-icon" aria-hidden="true" [itemId]="material.itemId" />
                    <span class="chip-name" [attr.lang]="material.lang">{{ material.name }}</span>
                </li>
                }
            </ul>
        </div>
        }
    `,
    styles: [
        `
            :host {
                display: block;
                margin-bottom: calc(10px * var(--ui-chrome, 1));
                /* Clear of the header's focus ring. */
                padding-top: var(--ui-space-2);
                font-size: max(var(--ui-text-floor, 0px), 12px);
                line-height: 1.2;
            }

            /* Local wildlife's rows, the label narrower: a chip with its name is
               wider than a face, and two have to fit a phone on its side. */
            .band {
                display: grid;
                grid-template-columns: 64px minmax(0, 1fr);
                align-items: start;
                gap: var(--ui-space-4);
                margin-bottom: var(--ui-space-3);
            }

            .band-label {
                padding-top: var(--ui-space-5);
            }

            .band[data-band='rare'] .band-label {
                color: var(--pmd-gold-bright);
            }

            .chips {
                list-style: none;
                margin: 0;
                padding: 0;
                display: flex;
                flex-wrap: wrap;
                gap: var(--ui-space-2);
            }

            /* The wildlife tile's box, as wide as its name. */
            .chip {
                display: inline-flex;
                align-items: center;
                gap: var(--ui-space-2);
                max-width: 100%;
                min-height: calc(36px * var(--ui-chrome, 1));
                box-sizing: border-box;
                padding: var(--ui-space-1) var(--ui-space-4) var(--ui-space-1) var(--ui-space-2);
                border: 1px solid rgba(255, 255, 255, 0.28);
                border-radius: calc(6px * var(--ui-chrome, 1));
                background: rgba(0, 0, 0, 0.3);
            }

            .chip-icon {
                flex: none;
                width: var(--ui-icon-lg);
                height: var(--ui-icon-lg);
            }

            .chip-name {
                min-width: 0;
                overflow-wrap: anywhere;
            }
        `,
    ],
})
export class SetOutMaterialsComponent {
    readonly materials = input.required<GateMaterials>();
}
