import { getDebugNode } from '@angular/core';
import { LibToolTipDirective } from '@singularity/ngx-ui';

/** What an element's `libTooltip` says, or null when it carries none. */
export function tooltipText(element: Element | null | undefined): string | null {
    const node = element ? getDebugNode(element) : null;
    return node?.injector.get(LibToolTipDirective, null, { self: true })?.libTooltip() ?? null;
}
