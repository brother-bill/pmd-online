import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { typeChipColours } from '../../config/type-colours.config';

/**
 * One Pokémon type as a small coloured chip ("Water", in its own colour).
 * Display only, never a control: it sizes itself in `em` off its parent's
 * font, so it fits whatever text it sits in, in design or screen space. The
 * type's name is the chip's text, so a screen reader reads it as written.
 */
@Component({
    selector: 'app-type-chip',
    standalone: true,
    changeDetection: ChangeDetectionStrategy.OnPush,
    host: {
        class: 'type-chip',
        '[style.background]': 'colours().fill',
        '[style.color]': 'colours().ink',
        '[attr.data-type]': 'type()',
    },
    template: `{{ type() }}`,
    styles: [
        `
            :host {
                display: inline-block;
                padding: 0.18em 0.45em 0.12em;
                border-radius: 0.3em;
                font-size: max(var(--ui-text-floor, 0px), 0.9em);
                line-height: 1;
                white-space: nowrap;
                text-shadow: none;
                box-shadow: inset 0 -0.12em 0 rgba(0, 0, 0, 0.22);
            }
        `,
    ],
})
export class TypeChipComponent {
    readonly type = input.required<string>();
    protected readonly colours = computed(() => typeChipColours(this.type()));
}
