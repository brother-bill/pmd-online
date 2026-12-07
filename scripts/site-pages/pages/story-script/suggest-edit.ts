/**
 * Suggest edit on the Story script pages (#5818): the one script the static
 * site runs. The build strips its types and writes it as
 * `/static/suggest-edit.<hash>.js`, loaded with `<script type="module" src>`
 * (`SitePage.script`), a same-origin file the site's CSP allows as 'self'.
 * So it may import nothing, and it reads everything it needs from the page.
 *
 * Without it the page is the whole script, readable, with the buttons
 * hidden and a line saying suggestions need JavaScript. With it:
 *
 * - every line's Suggest edit button shows, and opens the page's one
 *   `<dialog>` (native, so the rest of the page is inert while it is open,
 *   Escape closes it, and focus goes back to the button after);
 * - the dialog shows the line as the page has it in the chosen language,
 *   and a box to write the new wording in, with an optional note;
 * - Send posts `POST /api/pmd/story/suggestions` (api-time,
 *   `pmdSubmitStorySuggestion` in @singularity/pmd-contracts) with the
 *   player's own session cookie, and says what came back.
 *
 * It never renews a session: the game does that, one tab at a time behind
 * a Web Lock (api-time rotates the refresh token on use), and a second
 * refresher here could spend a token the game still holds. A 401 asks the
 * player to open the game, which signs them back in, and to send again.
 *
 * The page's contract, which `page.ts` writes and `suggest-edit.spec.ts`
 * holds: a line is `[data-line="<key>"]`, its texts are
 * `[data-text][data-locale="<locale>"]` (`data-missing` on a language with no
 * translation yet), its speaker `[data-speaker]` and its button
 * `[data-suggest]`. The dialog is `[data-suggest-dialog]`, with the fields
 * named below.
 */

/** Where a suggestion goes (api-time, same origin). */
export const SUGGEST_URL = '/api/pmd/story/suggestions';

/** What the script needs from `fetch`. */
export type SendSuggestion = (url: string, init: RequestInit) => Promise<Pick<Response, 'status' | 'json'>>;

/** The refusal codes api-time answers with (`STORY_SUGGESTION_ERRORS` in @singularity/pmd-contracts). */
const CODES = {
    unchanged: 'story_suggestion_unchanged',
    empty: 'story_suggestion_empty',
    markup: 'story_suggestion_markup',
} as const;

/** Every sentence the script can show, by what happened. */
export const MESSAGES = {
    sending: 'Sending…',
    sent: 'Sent. Thank you! It waits for the owner to review it. A new suggestion for this line replaces this one.',
    empty: 'Write the new wording first.',
    unchanged: 'That is how the line already reads. Change something, then send it.',
    markup: 'The game cannot show that markup. Keep only the marks the line already has.',
    invalid: 'That could not be sent. A line is up to 4,000 characters and a note up to 500.',
    signedOut: 'You are not signed in on this site. Open PMD Online, sign in from Settings, then come back and send it again.',
    capReached: 'You have 200 suggestions waiting for review already. You can send more once some are reviewed.',
    lineGone: 'This line is no longer in the game. Reload the page to see the script as it is now.',
    lineChanged: 'This line has changed since this page was made. Reload the page and suggest an edit to the new wording.',
    throttled: 'That is a lot of suggestions at once. Wait a minute, then send it again.',
    unavailable: "The game's text cannot be checked right now. Try again in a few minutes.",
    failed: 'It did not send: the server could not be reached. Check your connection and try again.',
} as const;

/** What the dialog shows for a language with no translation yet. */
const MISSING = 'No translation yet.';

interface Line {
    key: string;
    speaker: string;
    /** The line's text per locale; null where the locale has none yet. */
    texts: Map<string, string | null>;
}

/** A line's key, speaker and texts, read from its element. */
export function readLine(element: Element): Line | null {
    const key = element.getAttribute('data-line');
    if (!key) return null;
    const texts = new Map<string, string | null>();
    for (const text of element.querySelectorAll('[data-text][data-locale]')) {
        texts.set(text.getAttribute('data-locale')!, text.hasAttribute('data-missing') ? null : (text.textContent ?? ''));
    }
    return { key, speaker: element.querySelector('[data-speaker]')?.textContent?.trim() ?? '', texts };
}

/** The message for an answer from api-time. */
export async function messageFor(response: Pick<Response, 'status' | 'json'>): Promise<string> {
    switch (response.status) {
        case 201:
            return MESSAGES.sent;
        case 400: {
            const body: unknown = await response.json().catch(() => null);
            const said = JSON.stringify(body ?? '');
            if (said.includes(CODES.unchanged)) return MESSAGES.unchanged;
            if (said.includes(CODES.empty)) return MESSAGES.empty;
            if (said.includes(CODES.markup)) return MESSAGES.markup;
            return MESSAGES.invalid;
        }
        case 401:
            return MESSAGES.signedOut;
        case 403:
            return MESSAGES.capReached;
        case 404:
            return MESSAGES.lineGone;
        case 409:
            return MESSAGES.lineChanged;
        case 429:
            return MESSAGES.throttled;
        case 503:
            return MESSAGES.unavailable;
        default:
            return MESSAGES.failed;
    }
}

/** Wires every line's button to the page's dialog. Does nothing on a page without one. */
export function installSuggestEdit(doc: Document, send: SendSuggestion): void {
    const dialog = doc.querySelector<HTMLDialogElement>('[data-suggest-dialog]');
    const form = dialog?.querySelector<HTMLFormElement>('form');
    if (!dialog || !form) return;
    const field = <T extends Element>(selector: string) => dialog.querySelector<T>(selector)!;
    const locale = field<HTMLSelectElement>('[name="locale"]');
    const text = field<HTMLTextAreaElement>('[name="text"]');
    const note = field<HTMLTextAreaElement>('[name="note"]');
    const status = field<HTMLElement>('[data-suggest-status]');
    const current = field<HTMLElement>('[data-suggest-current]');
    const keyOut = field<HTMLElement>('[data-suggest-key]');
    const speakerOut = field<HTMLElement>('[data-suggest-speaker]');
    const submit = field<HTMLButtonElement>('button[type="submit"]');
    const cancel = field<HTMLButtonElement>('[data-suggest-cancel]');

    let line: Line | null = null;
    let opener: HTMLElement | null = null;
    let busy = false;

    const showLocale = () => {
        const value = line?.texts.get(locale.value) ?? null;
        current.textContent = value ?? MISSING;
        current.toggleAttribute('data-missing', value === null);
        current.setAttribute('lang', value === null ? 'en' : locale.value);
        text.setAttribute('lang', locale.value);
        text.value = value ?? '';
        status.textContent = '';
    };

    const open = (button: HTMLElement) => {
        const element = button.closest('[data-line]');
        line = element ? readLine(element) : null;
        if (!line) return;
        opener = button;
        keyOut.textContent = line.key;
        speakerOut.textContent = line.speaker;
        locale.value = 'en';
        note.value = '';
        submit.disabled = false;
        showLocale();
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
        text.focus();
    };

    const close = () => {
        if (typeof dialog.close === 'function' && dialog.open) dialog.close();
        else dialog.removeAttribute('open');
    };

    for (const button of doc.querySelectorAll<HTMLElement>('[data-suggest]')) {
        button.hidden = false;
        button.addEventListener('click', () => open(button));
    }
    for (const off of doc.querySelectorAll<HTMLElement>('[data-suggest-off]')) off.hidden = true;
    for (const on of doc.querySelectorAll<HTMLElement>('[data-suggest-on]')) on.hidden = false;

    locale.addEventListener('change', showLocale);
    cancel.addEventListener('click', close);
    dialog.addEventListener('close', () => {
        opener?.focus();
        opener = null;
    });

    form.addEventListener('submit', event => {
        event.preventDefault();
        if (!line || busy) return;
        const before = line.texts.get(locale.value) ?? null;
        if (text.value.trim() === '') {
            status.textContent = MESSAGES.empty;
            return;
        }
        if (text.value === before) {
            status.textContent = MESSAGES.unchanged;
            return;
        }
        const body = {
            key: line.key,
            locale: locale.value,
            current: before,
            text: text.value,
            ...(note.value.trim() ? { note: note.value.trim() } : {}),
        };
        busy = true;
        submit.disabled = true;
        status.textContent = MESSAGES.sending;
        send(SUGGEST_URL, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body),
        })
            .then(messageFor, () => MESSAGES.failed)
            .then(message => {
                status.textContent = message;
                busy = false;
                // A sent suggestion stays sent: Send waits for a new edit.
                submit.disabled = message === MESSAGES.sent;
            });
    });
    text.addEventListener('input', () => {
        if (!busy) submit.disabled = false;
    });
}

if (typeof document !== 'undefined' && typeof fetch === 'function') {
    installSuggestEdit(document, (url, init) => fetch(url, init));
}
