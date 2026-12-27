/**
 * The Discuss link a wiki row carries: to the Discord post about that move or
 * ability. A plain link, so the page needs no script; api-time redirects to
 * the post and creates it on the first press.
 */
import { html, type Html } from './html.ts';
import { discussHref, type DiscussKind } from './site.ts';

/** The heading of the links' column, in a table with room for one. */
export const DISCUSS_HEADING = 'Discussion';

/**
 * "Discuss", named "Discuss <name> on Discord" for a screen reader, which
 * meets hundreds of them on a page. Put it in a cell of the row, never in its
 * heading cell: the search index reads a row's name from there.
 */
export function discussLink(kind: DiscussKind, id: string, name: string): Html {
    return html`<a href="${discussHref(kind, id)}" rel="nofollow" aria-label="Discuss ${name} on Discord">Discuss</a>`;
}
