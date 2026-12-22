import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { hasItemIcon } from '../../lib/items/item-icon';
import { ItemIconComponent } from './item-icon.component';

/**
 * An item named inside a line of text: its icon, then the words the host
 * projects ("Oran Berry ×3,").
 *
 * ```html
 * <app-item-mention [itemId]="item.itemId">{{ name }} ×{{ item.qty }}</app-item-mention>
 * ```
 *
 * It is one inline box, so a list of them wraps between items; only a name
 * wider than the whole line breaks inside itself. The icon is sized in `em`,
 * so it follows the text it sits in, and its box stays when the art fails to
 * load: nothing moves. An id with no art to ask for gets no box.
 *
 * The icon is decorative (`alt=""`): the projected words are all a screen
 * reader gets. The white space between two of them is the host's to write
 * (`&ngsp;`), or it reads "×3,Apple".
 */
@Component({
    selector: 'app-item-mention',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [ItemIconComponent],
    template: `@if (hasIcon()) {<app-item-icon class="art" [itemId]="itemId()" />}<ng-content />`,
    styles: [
        `
            :host {
                display: inline-block;
                max-width: 100%;
                overflow-wrap: anywhere;
            }

            .art {
                display: inline-flex;
                width: 1.6em;
                height: 1.6em;
                margin-inline-end: 0.3em;
                vertical-align: middle;
            }
        `,
    ],
})
export class ItemMentionComponent {
    readonly itemId = input.required<string>();

    protected readonly hasIcon = computed(() => hasItemIcon(this.itemId()));
}
