/**
 * HTML for the static site pages, escaped by default.
 *
 *     html`<p>${name} has ${count} moves</p>`
 *
 * Every interpolated string or number is escaped (`& < > " '`), so the game's
 * own data (a move called "Doom Desire", an item "X & Y") can never become
 * markup or break out of an attribute. What is ALREADY markup is an `Html`
 * value: the result of another `html` template, or `raw()` for a string you
 * built and vouch for. Arrays are joined with nothing between them, so
 * `${rows.map(row => html`<li>${row}</li>`)}` lists rows. `null`,
 * `undefined` and `false` render nothing, so `${cond && html`...`}` works.
 */

/** Markup that is already safe to emit as is. */
export class Html {
    constructor(readonly value: string) {}

    toString(): string {
        return this.value;
    }
}

/** What an `html` hole accepts. */
export type HtmlValue = Html | string | number | boolean | null | undefined | readonly HtmlValue[];

const ESCAPES: Readonly<Record<string, string>> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
};

/** Text made safe for an element's content and for a quoted attribute value. */
export function escapeHtml(text: string): string {
    return text.replace(/[&<>"']/g, ch => ESCAPES[ch]);
}

/** Markup you built yourself and vouch for. Prefer `html`; this is the escape hatch. */
export function raw(markup: string): Html {
    return new Html(markup);
}

function render(value: HtmlValue): string {
    if (value instanceof Html) return value.value;
    if (Array.isArray(value)) return value.map(render).join('');
    if (value === null || value === undefined || value === false) return '';
    if (value === true) return 'true';
    return escapeHtml(String(value));
}

/** The tagged template: literal parts as written, every hole escaped unless it is `Html`. */
export function html(strings: TemplateStringsArray, ...values: readonly HtmlValue[]): Html {
    let out = strings[0];
    for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
    return new Html(out);
}

/** Joins `Html` parts with a separator (itself escaped unless `Html`). */
export function join(parts: readonly HtmlValue[], separator: HtmlValue = ''): Html {
    return new Html(parts.map(render).join(render(separator)));
}
