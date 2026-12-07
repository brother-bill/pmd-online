/**
 * Suggest edit against the page it runs on: the real act1-opening page,
 * rendered as the build renders it, in a jsdom window, with `fetch` stood in
 * for. Also: the build's stripped copy of the script parses as a module and
 * runs nothing when there is no page.
 */
import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { compilePageScript } from '../../core/build.ts';
import { createSiteContext, renderPage } from '../../core/layout.ts';
import { spaLinkTargets } from '../../core/site.ts';
import { pages, readPacks, SCRIPT_PATH, SUGGEST_SCRIPT } from './page.ts';
import { installSuggestEdit, MESSAGES, messageFor, SUGGEST_URL, type SendSuggestion } from './suggest-edit.ts';

interface JsdomWindow {
    document: Document;
    Event: typeof Event;
}
const { JSDOM } = createRequire(import.meta.url)('jsdom') as { JSDOM: new (html: string) => { window: JsdomWindow } };

const all = await pages();
const page = all.find(p => p.path === `${SCRIPT_PATH}act1-opening/`)!;
const html = renderPage(page, createSiteContext(all, await spaLinkTargets()), { stylesheet: '/s.css', script: '/static/suggest-edit.0123456789ab.js' });
const packs = readPacks();
const KEY = 'story.act1.intro.find.1';

interface Sent {
    url: string;
    init: RequestInit;
}

/** A fresh page with the script installed, answering every send with `status` (or failing, for `null`). */
function setup(status: number | null = 201, body: unknown = {}) {
    const { window } = new JSDOM(html);
    const doc = window.document;
    const sent: Sent[] = [];
    let settle: () => void = () => undefined;
    const settled = new Promise<void>(resolve => (settle = resolve));
    const send: SendSuggestion = (url, init) => {
        sent.push({ url, init });
        setTimeout(settle, 0);
        return status === null ? Promise.reject(new Error('offline')) : Promise.resolve({ status, json: () => Promise.resolve(body) });
    };
    installSuggestEdit(doc, send);
    const q = <T extends Element>(selector: string) => doc.querySelector<T>(selector)!;
    const dialog = q<HTMLDialogElement>('[data-suggest-dialog]');
    const field = <T extends Element>(name: string) => dialog.querySelector<T>(`[name="${name}"]`)!;
    const button = q<HTMLButtonElement>(`[data-line="${KEY}"] button[data-suggest]`);
    const submit = () => dialog.querySelector('form')!.dispatchEvent(new window.Event('submit', { cancelable: true }));
    const setLocale = (lang: string) => {
        field<HTMLSelectElement>('locale').value = lang;
        field<HTMLSelectElement>('locale').dispatchEvent(new window.Event('change'));
    };
    const type = (text: string) => {
        field<HTMLTextAreaElement>('text').value = text;
        field<HTMLTextAreaElement>('text').dispatchEvent(new window.Event('input'));
    };
    const status_ = () => dialog.querySelector('[data-suggest-status]')!.textContent;
    return { doc, window, dialog, field, button, submit, setLocale, type, status: status_, sent, settled };
}

test('the buttons show, and the no-script sentence hides, once the script runs', () => {
    const { doc } = setup();
    const buttons = [...doc.querySelectorAll<HTMLButtonElement>('button[data-suggest]')];
    assert.ok(buttons.length > 10);
    assert.ok(buttons.every(button => !button.hidden));
    assert.ok([...doc.querySelectorAll<HTMLElement>('[data-suggest-off]')].every(element => element.hidden));
});

test("Suggest edit opens the dialog on that line, in English, ready to edit; another language shows that language's text", () => {
    const { dialog, field, button, setLocale } = setup();
    button.click();
    assert.ok(dialog.open || dialog.hasAttribute('open'));
    assert.equal(dialog.querySelector('[data-suggest-key]')!.textContent, KEY);
    assert.equal(dialog.querySelector('[data-suggest-speaker]')!.textContent, 'Partner');
    assert.equal(field<HTMLTextAreaElement>('text').value, packs.en[KEY]);
    assert.equal(dialog.querySelector('[data-suggest-current]')!.textContent, packs.en[KEY]);
    assert.equal(dialog.ownerDocument.activeElement, field('text'), 'focus goes to the wording');
    setLocale('ja');
    assert.equal(field<HTMLTextAreaElement>('text').value, packs.ja[KEY]);
    assert.equal(dialog.querySelector('[data-suggest-current]')!.getAttribute('lang'), 'ja');
});

test('an unchanged or empty suggestion is caught before anything is sent', () => {
    const { button, submit, type, status, sent } = setup();
    button.click();
    submit();
    assert.equal(status(), MESSAGES.unchanged);
    type('   ');
    submit();
    assert.equal(status(), MESSAGES.empty);
    assert.equal(sent.length, 0);
});

test('Send posts the line, the language, the text as the page showed it and the new wording, with the session cookie', async () => {
    const { button, submit, type, setLocale, field, status, sent, settled, dialog } = setup(201);
    button.click();
    setLocale('es');
    type('Anda. Hay alguien en mi playa: {{player}}.');
    field<HTMLTextAreaElement>('note').value = '  The partner sounds more surprised this way.  ';
    submit();
    assert.equal(status(), MESSAGES.sending);
    await settled;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(sent.length, 1);
    assert.equal(sent[0].url, SUGGEST_URL);
    assert.equal(sent[0].init.method, 'POST');
    assert.equal(sent[0].init.credentials, 'same-origin');
    assert.deepEqual(JSON.parse(String(sent[0].init.body)), {
        key: KEY,
        locale: 'es',
        current: packs.es[KEY],
        text: 'Anda. Hay alguien en mi playa: {{player}}.',
        note: 'The partner sounds more surprised this way.',
    });
    assert.equal(status(), MESSAGES.sent);
    assert.ok(dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled, 'sent once; a new edit enables Send again');
});

test("each answer from api-time says what happened", async () => {
    const answer = (status: number, body: unknown = {}) => messageFor({ status, json: () => Promise.resolve(body) } as Response);
    assert.equal(await answer(201), MESSAGES.sent);
    assert.equal(await answer(400, { message: ['text: story_suggestion_markup'] }), MESSAGES.markup);
    assert.equal(await answer(400, { message: 'story_suggestion_unchanged' }), MESSAGES.unchanged);
    assert.equal(await answer(400, { message: 'Bad Request' }), MESSAGES.invalid);
    assert.equal(await answer(401), MESSAGES.signedOut);
    assert.equal(await answer(403, { message: 'story_suggestion_cap_reached' }), MESSAGES.capReached);
    assert.equal(await answer(404), MESSAGES.lineGone);
    assert.equal(await answer(409), MESSAGES.lineChanged);
    assert.equal(await answer(429), MESSAGES.throttled);
    assert.equal(await answer(503), MESSAGES.unavailable);
    assert.equal(await answer(500), MESSAGES.failed);

    const offline = setup(null);
    offline.button.click();
    offline.type('Something else');
    offline.submit();
    await offline.settled;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(offline.status(), MESSAGES.failed);
});

test('a missing translation is sent as current: null', async () => {
    const { doc, window, dialog, field, submit, type, sent, settled } = setup();
    // The page has no missing translation in this act today, so make one.
    const ja = doc.querySelector(`[data-line="${KEY}"] [data-locale="ja"]`)!;
    ja.setAttribute('data-missing', '');
    doc.querySelector<HTMLButtonElement>(`[data-line="${KEY}"] button[data-suggest]`)!.click();
    field<HTMLSelectElement>('locale').value = 'ja';
    field<HTMLSelectElement>('locale').dispatchEvent(new window.Event('change'));
    assert.equal(field<HTMLTextAreaElement>('text').value, '');
    assert.ok(dialog.querySelector('[data-suggest-current]')!.hasAttribute('data-missing'));
    type('新しい訳');
    submit();
    await settled;
    assert.equal(JSON.parse(String(sent[0].init.body)).current, null);
});

test('closing the dialog puts focus back on the button that opened it', () => {
    const { dialog, button, window, doc } = setup();
    button.click();
    dialog.dispatchEvent(new window.Event('close'));
    assert.equal(doc.activeElement, button);
});

test("the build's copy is a module that parses, exports the same entry and runs nothing without a page", async () => {
    const js = compilePageScript(SUGGEST_SCRIPT);
    assert.ok(!/:\s*(?:string|boolean|HTMLElement)\b/.test(js), 'types are stripped');
    const module = (await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)) as { installSuggestEdit?: unknown; SUGGEST_URL?: string };
    assert.equal(typeof module.installSuggestEdit, 'function');
    assert.equal(module.SUGGEST_URL, '/api/pmd/story/suggestions');
});
