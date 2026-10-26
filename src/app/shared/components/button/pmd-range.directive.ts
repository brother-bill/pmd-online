import { Directive } from '@angular/core';

/**
 * The lib's slider: `<input type="range" appPmdRange>` (a stake, a volume).
 * A native range input — arrows and the pad's left/right already adjust it
 * through DialogService — wearing the shared `.pmd-range` look. Focus is the
 * global ring; never style its focus or thumb per component.
 */
@Directive({
    selector: 'input[type=range][appPmdRange]',
    standalone: true,
    host: { class: 'pmd-range' },
})
export class PmdRangeDirective {}
