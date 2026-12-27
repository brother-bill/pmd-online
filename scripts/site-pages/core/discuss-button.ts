/**
 * The Discuss button a wiki row carries: to the Discord post about that move
 * or ability. A form's button, so the page needs no script: api-time makes
 * the post on the first press and redirects to it. Never a link, which a
 * crawler follows: each one followed would make a post.
 *
 * A page has hundreds of rows, so the form is drawn once around the table
 * ({@link discussForm}) and each button names its own address.
 */
import { html, type Html } from './html.ts';
import { discussPath, type DiscussKind } from './site.ts';

/** The heading of the buttons' column, in a table with room for one. */
export const DISCUSS_HEADING = 'Discussion';

/**
 * "Discuss", named "Discuss <name> on Discord" for a screen reader, which
 * meets hundreds of them on a page. Put it in a cell of the row, never in its
 * heading cell: the search index reads a row's name from there. It looks like
 * a link (`button[formaction]` in `site.css`), and works only inside a
 * {@link discussForm}; `check.ts` fails a page that forgets one.
 */
export function discussButton(kind: DiscussKind, id: string, name: string): Html {
    return html`<button formaction="${discussPath(kind, id)}" aria-label="Discuss ${name} on Discord">Discuss</button>`;
}

/**
 * The one form around a table, or a paragraph, with {@link discussButton}s in
 * it, ending the line. Never inside a `<p>`: the browser ends the paragraph at a form.
 */
export function discussForm(content: Html): Html {
    return html`<form method="post">${content}</form>
`;
}
