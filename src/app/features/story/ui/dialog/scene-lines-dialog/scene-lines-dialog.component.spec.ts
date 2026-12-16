import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { pressActivationKey } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { STORY_SUGGESTION_LIMITS, type OwnStorySuggestion } from '@singularity/pmd-contracts';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { ONLINE_FEATURES } from '../../../../../shared/lib/http/online-features';
import { enInstant, enText } from '../../../../../../testing/en-pack';
import type { SuggestLine } from '../../../lib/scene-suggest-lines';
import { SceneLedgerService, type SceneLineReader } from '../../../services/scene-ledger.service';
import {
    StorySuggestionService,
    type OwnStorySuggestions,
    type StorySuggestionDraft,
    type StorySuggestionOutcome,
    type StorySuggestionTexts,
    type StorySuggestionWithdrawOutcome,
} from '../../../services/story-suggestion.service';
import {
    SUGGEST_OUTCOME_KEYS,
    SceneLinesDialogComponent,
    WITHDRAW_OUTCOME_KEYS,
    type SceneLinesDialogData,
} from './scene-lines-dialog.component';

/**
 * The Lines of a seen scene and Suggest on one (#6273, part 2), against the
 * REAL English pack over a stand-in `StorySuggestionService`: the list, the
 * form, what each outcome says, Send held after a send, Back and Escape
 * handing focus back, Enter and Space on every button, and no Suggest in a
 * build with no server. Then the player's own suggestions (part 4, PS-13's
 * author read): waiting and outdated marks in words, Suggest again prefilled,
 * Withdraw, and a send reading them again.
 */

const LINES: SuggestLine[] = [
    { key: 'story.t.narrated', kind: 'line', who: 'narrator', thought: false },
    { key: 'story.t.hero', kind: 'line', who: 'hero', thought: true },
    { key: 'story.t.prompt', kind: 'prompt', who: { species: 'Kecleon', dexNo: 352 }, thought: false },
    { key: 'story.t.option', kind: 'option', who: null, thought: false },
];

const WORDS: Record<string, string> = {
    'story.t.narrated': 'The sea was [item]loud[/item].',
    'story.t.hero': '(Where am I, Pip?)',
    'story.t.prompt': 'Buying anything?',
    'story.t.option': 'Not today.',
};

const TEXTS: StorySuggestionTexts = { en: 'The sea was [item]loud[/item].', es: null, ja: '海は[item]騒がしかった[/item]。' };

const reader: SceneLineReader = {
    text: key => WORDS[key] ?? key,
    speaker: who => {
        if (who === 'narrator') return null;
        if (who === 'hero') return 'Pip';
        if (who === 'partner') return 'Bub';
        if ('voice' in who) return who.voice;
        if ('chorus' in who) return 'Everyone';
        return who.name ?? who.species;
    },
};

const DATA: SceneLinesDialogData = { beatId: 'act1.awakening', titleKey: 'story.ledger.scene.act1-awakening' };

function suggestionsStub() {
    let answer: (outcome: StorySuggestionOutcome) => void = () => undefined;
    return {
        linesFor: vi.fn(async (_beat: string) => LINES),
        texts: vi.fn(async (_key: string) => TEXTS),
        submit: vi.fn((_draft: StorySuggestionDraft) => new Promise<StorySuggestionOutcome>(resolve => (answer = resolve))),
        answer: (outcome: StorySuggestionOutcome) => answer(outcome),
        mine: vi.fn(async (): Promise<OwnStorySuggestions> => ({ kind: 'mine', items: [] })),
        withdraw: vi.fn(async (_id: string): Promise<StorySuggestionWithdrawOutcome> => 'withdrawn'),
    };
}

/** One of the player's own suggestions, as `mine()` hands it over. */
function own(overrides: Partial<OwnStorySuggestion> = {}): OwnStorySuggestion {
    return {
        id: 'sug-1',
        key: 'story.t.narrated',
        locale: 'en',
        current: 'The sea was [item]loud[/item].',
        text: 'The sea was [item]roaring[/item].',
        note: null,
        status: 'pending',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        outdated: false,
        outdatedReason: null,
        ...overrides,
    };
}

function configure(online: boolean, suggestions = suggestionsStub(), lang = 'en') {
    TestBed.configureTestingModule({
        providers: [
            { provide: TranslationService, useValue: { instant: enInstant, getCurrentLang: () => lang } },
            { provide: SceneLedgerService, useValue: { lineReader: async () => reader } },
            { provide: StorySuggestionService, useValue: suggestions },
            { provide: ONLINE_FEATURES, useValue: online },
            { provide: DialogService, useValue: { drivesInput: () => true, hasOpenDialogs: () => true } },
        ],
    });
    return suggestions;
}

const settle = async () => {
    for (let i = 0; i < 4; i++) {
        await new Promise(resolve => setTimeout(resolve));
        TestBed.tick();
    }
};

async function render(online = true, lang = 'en', stub = suggestionsStub()) {
    const suggestions = configure(online, stub, lang);
    TestBed.overrideProvider(DIALOG_DATA, { useValue: DATA });
    TestBed.overrideProvider(DialogRef, { useValue: { close: vi.fn() } });
    const fixture = TestBed.createComponent(SceneLinesDialogComponent);
    document.body.appendChild(fixture.nativeElement as HTMLElement);
    fixture.autoDetectChanges();
    await settle();
    const el = fixture.nativeElement as HTMLElement;
    const status = () => el.querySelector('[data-testid="scene-lines-status"]')!.textContent!.trim();
    const suggest = (key: string) => el.querySelector<HTMLButtonElement>(`[data-suggest="${key}"]`)!;
    const field = <T extends HTMLElement>(name: string) => el.querySelector<T>(`[data-field="${name}"]`)!;
    const action = (name: 'send' | 'back') => el.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!;
    const type = (name: 'text' | 'note', value: string) => {
        const box = field<HTMLTextAreaElement>(name);
        box.value = value;
        box.dispatchEvent(new Event('input'));
    };
    const openForm = async (key = 'story.t.narrated') => {
        suggest(key).click();
        await settle();
    };
    return { fixture, el, suggestions, status, suggest, field, action, type, openForm };
}

describe('SceneLinesDialogComponent (#6273)', () => {
    afterEach(() => {
        document.body.querySelectorAll('app-scene-lines-dialog, body > button').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('lists the scene’s lines in order, each with who says it and its words in the game language, marks dropped', async () => {
        const { el, suggestions } = await render();
        expect(suggestions.linesFor).toHaveBeenCalledWith('act1.awakening');
        expect(el.querySelector('h2.title')?.textContent?.trim()).toBe(
            enInstant('story.ledger.lines.title', { title: enText('story.ledger.scene.act1-awakening') }),
        );
        const rows = [...el.querySelectorAll('.line-row')].map(row => [
            row.querySelector('.who')?.textContent?.trim(),
            row.querySelector('.words')?.textContent?.trim(),
        ]);
        expect(rows).toEqual([
            [enText('story.ledger.lines.narration'), 'The sea was loud.'],
            [enInstant('story.box.thinking', { name: 'Pip' }), '(Where am I, Pip?)'],
            ['Kecleon', 'Buying anything?'],
            [enText('story.ledger.lines.answer'), 'Not today.'],
        ]);
    });

    it('gives each line a lib Suggest button named for its line and speaker', async () => {
        const { suggest } = await render();
        const button = suggest('story.t.hero');
        expect(button.hasAttribute('libgamebtn')).toBe(true);
        expect(button.getAttribute('aria-label')).toBe(
            enInstant('story.ledger.suggest.open-named', { n: '2', who: enInstant('story.box.thinking', { name: 'Pip' }) }),
        );
    });

    it('shows no Suggest in a build with no server, and says why', async () => {
        const { el } = await render(false);
        expect(el.querySelectorAll('.line-row')).toHaveLength(LINES.length);
        expect(el.querySelector('[data-suggest]')).toBeNull();
        expect(el.querySelector('[data-testid="scene-lines-offline"]')?.textContent?.trim()).toBe(enText('story.ledger.lines.offline'));
    });

    it('opens the form in the game language, with the line as the language file holds it and the box on it', async () => {
        const { el, field, openForm, suggestions } = await render(true, 'ja');
        await openForm();
        expect(suggestions.texts).toHaveBeenCalledWith('story.t.narrated');
        expect(el.querySelector('[data-testid="scene-lines"]')?.getAttribute('data-view')).toBe('form');
        expect(el.querySelector('.line-rows')).toBeNull();
        const locale = field<HTMLSelectElement>('locale');
        expect(locale.value).toBe('ja');
        expect([...locale.options].map(option => [option.value, option.lang])).toEqual([['en', 'en'], ['es', 'es'], ['ja', 'ja']]);
        expect(field('current').textContent?.trim()).toBe(TEXTS.ja);
        expect(field('current').getAttribute('lang')).toBe('ja');
        const text = field<HTMLTextAreaElement>('text');
        expect(text.value).toBe(TEXTS.ja);
        expect(text.getAttribute('lang')).toBe('ja');
        expect(text.getAttribute('maxlength')).toBe(String(STORY_SUGGESTION_LIMITS.textMax));
        expect(field('note').getAttribute('maxlength')).toBe(String(STORY_SUGGESTION_LIMITS.noteMax));
        expect(document.activeElement).toBe(text);
    });

    it('ties every label to its field and the hint to the box', async () => {
        const { el, openForm } = await render();
        await openForm();
        for (const id of ['scene-suggest-locale', 'scene-suggest-text', 'scene-suggest-note']) {
            expect(el.querySelector(`label[for="${id}"]`), id).not.toBeNull();
            expect(el.querySelector(`#${id}`), id).not.toBeNull();
        }
        expect(el.querySelector('#scene-suggest-text')?.getAttribute('aria-describedby')).toBe('scene-suggest-hint');
        expect(el.querySelector('#scene-suggest-hint')?.textContent?.trim()).toBe(enText('story.ledger.suggest.hint'));
    });

    it('says a language has no translation yet, and follows the language only while the box is untouched', async () => {
        const { field, openForm, type, fixture } = await render();
        await openForm();
        const locale = field<HTMLSelectElement>('locale');
        locale.value = 'es';
        locale.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(field('current').textContent?.trim()).toBe(enText('story.ledger.suggest.missing'));
        expect(field('current').hasAttribute('lang')).toBe(false);
        expect(field<HTMLTextAreaElement>('text').value).toBe('');
        type('text', 'El mar rugía.');
        locale.value = 'ja';
        locale.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(field('current').textContent?.trim()).toBe(TEXTS.ja);
        expect(field<HTMLTextAreaElement>('text').value).toBe('El mar rugía.');
    });

    it('sends the line, the language, the file’s text, the wording and the note', async () => {
        const { action, openForm, suggestions, type, fixture, status } = await render();
        await openForm();
        type('text', 'The sea was [item]roaring[/item].');
        type('note', 'Stronger verb.');
        await fixture.whenStable();
        action('send').click();
        await fixture.whenStable();
        expect(suggestions.submit).toHaveBeenCalledWith({
            key: 'story.t.narrated',
            locale: 'en',
            current: TEXTS.en,
            text: 'The sea was [item]roaring[/item].',
            note: 'Stronger verb.',
        });
        expect(status()).toBe(enText('story.ledger.suggest.status.sending'));
        expect(action('send').disabled).toBe(true);
    });

    const OUTCOMES = Object.keys(SUGGEST_OUTCOME_KEYS) as StorySuggestionOutcome[];

    it.each(OUTCOMES)('says what %s means in the status line', async outcome => {
        const { action, openForm, suggestions, type, fixture, status, el } = await render();
        await openForm();
        type('text', 'A new line.');
        await fixture.whenStable();
        action('send').click();
        suggestions.answer(outcome);
        await settle();
        const params = {
            text: String(STORY_SUGGESTION_LIMITS.textMax),
            note: String(STORY_SUGGESTION_LIMITS.noteMax),
            n: String(STORY_SUGGESTION_LIMITS.openPerUser),
        };
        expect(status()).toBe(enInstant(SUGGEST_OUTCOME_KEYS[outcome], params));
        expect(status()).not.toContain('{{');
        expect(el.querySelector('[data-testid="scene-lines-status"]')?.getAttribute('role')).toBe('status');
        // Nothing a player wrote is dropped, whatever came back.
        expect((el.querySelector('[data-field="text"]') as HTMLTextAreaElement).value).toBe('A new line.');
    });

    it('holds Send after a send until the wording changes', async () => {
        const { action, openForm, suggestions, type, fixture } = await render();
        await openForm();
        type('text', 'A new line.');
        await fixture.whenStable();
        action('send').click();
        suggestions.answer('sent');
        await settle();
        expect(action('send').disabled).toBe(true);
        type('text', 'A newer line.');
        await fixture.whenStable();
        expect(action('send').disabled).toBe(false);
    });

    it('signed out, keeps Send open and the wording, to send again after signing in', async () => {
        const { action, openForm, suggestions, type, fixture, field } = await render();
        await openForm();
        type('text', 'A new line.');
        await fixture.whenStable();
        action('send').click();
        suggestions.answer('signed-out');
        await settle();
        expect(field<HTMLTextAreaElement>('text').value).toBe('A new line.');
        expect(action('send').disabled).toBe(false);
    });

    it('stays on the list and says so when the line’s texts cannot be loaded', async () => {
        const { suggest, suggestions, status, el } = await render();
        suggestions.texts.mockRejectedValueOnce(new Error('offline'));
        suggest('story.t.narrated').click();
        await settle();
        expect(el.querySelector('.line-rows')).not.toBeNull();
        expect(status()).toBe(enText('story.ledger.suggest.texts-failed'));
    });

    it('Back returns to the list with focus on the Suggest that opened the form', async () => {
        const { action, openForm, suggest, el } = await render();
        await openForm('story.t.prompt');
        action('back').click();
        await settle();
        expect(el.querySelector('.line-rows')).not.toBeNull();
        expect(document.activeElement).toBe(suggest('story.t.prompt'));
    });

    it('puts Send and Back after the form’s fields, in that order', async () => {
        const { el, openForm } = await render();
        await openForm();
        const order = [...el.querySelectorAll<HTMLElement>('select, textarea, button')].map(
            control => control.getAttribute('data-field') ?? control.getAttribute('data-action'),
        );
        expect(order.filter(Boolean)).toEqual(['locale', 'text', 'note', 'send', 'back']);
    });

    it.each(['Enter', ' '] as const)('presses Suggest, Send and Back with %j', async key => {
        const { suggest, action, suggestions, type, fixture, el } = await render();
        expect(pressActivationKey(suggest('story.t.narrated'), key)).toBe(true);
        await settle();
        expect(el.querySelector('[data-field="text"]')).not.toBeNull();
        type('text', 'A new line.');
        await fixture.whenStable();
        expect(pressActivationKey(action('send'), key)).toBe(true);
        expect(suggestions.submit).toHaveBeenCalledOnce();
        suggestions.answer('signed-out');
        await settle();
        expect(pressActivationKey(action('back'), key)).toBe(true);
        await settle();
        expect(el.querySelector('.line-rows')).not.toBeNull();
    });
});

describe('SceneLinesDialogComponent: the player’s own suggestions (#6273 part 4, PS-13)', () => {
    afterEach(() => {
        document.body.querySelectorAll('app-scene-lines-dialog').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    async function renderMine(items: OwnStorySuggestion[] | OwnStorySuggestions, online = true) {
        const stub = suggestionsStub();
        stub.mine.mockResolvedValue(Array.isArray(items) ? { kind: 'mine', items } : items);
        const view = await render(online, 'en', stub);
        const marks = (key = 'story.t.narrated') =>
            [...view.el.querySelectorAll<HTMLElement>(`[data-line="${key}"] .mark`)].map(mark => ({
                state: mark.dataset['mark'],
                head: mark.querySelector('.mark-head')?.textContent?.trim(),
                then: mark.querySelector('[data-field="then"] .quoted')?.textContent?.trim(),
                now: mark.querySelector('[data-field="now"] .quoted')?.textContent?.trim(),
                yours: mark.querySelector('[data-field="yours"] .quoted')?.textContent?.trim(),
                again: mark.querySelector('[data-again]') !== null,
            }));
        return { ...view, marks };
    }

    it('asks for the player’s own suggestions once when the dialog opens', async () => {
        const { suggestions } = await renderMine([]);
        expect(suggestions.mine).toHaveBeenCalledOnce();
    });

    it('asks nothing in a build with no server', async () => {
        const { suggestions, el } = await renderMine([own()], false);
        expect(suggestions.mine).not.toHaveBeenCalled();
        expect(el.querySelector('.mark')).toBeNull();
    });

    it('marks nothing for a guest, and says nothing failed', async () => {
        const { el } = await renderMine({ kind: 'guest' });
        expect(el.querySelector('.mark')).toBeNull();
        expect(el.querySelector('[data-testid="scene-lines-mine-failed"]')).toBeNull();
    });

    it('says in words that a suggestion waits, with the player’s wording, under its own line only', async () => {
        const { marks } = await renderMine([own({ locale: 'ja', current: TEXTS.ja, text: '海は[item]吠えた[/item]。' })]);
        expect(marks()).toEqual([
            {
                state: 'waiting',
                head: enInstant('story.ledger.mine.waiting', { language: '日本語' }),
                then: undefined,
                now: undefined,
                yours: '海は[item]吠えた[/item]。',
                again: false,
            },
        ]);
        expect(marks('story.t.hero')).toEqual([]);
    });

    it('shows an outdated suggestion with the line then and now side by side, and Suggest again', async () => {
        const { marks, el } = await renderMine([own({ current: 'The sea was quiet.', outdated: true, outdatedReason: 'line_changed' })]);
        expect(marks()).toEqual([
            {
                state: 'changed',
                head: enInstant('story.ledger.mine.outdated', { language: 'English' }),
                then: 'The sea was quiet.',
                now: TEXTS.en,
                yours: 'The sea was [item]roaring[/item].',
                again: true,
            },
        ]);
        expect(el.querySelector('[data-again]')?.textContent?.trim()).toBe(enText('story.ledger.mine.again'));
        expect(el.querySelector('[data-again]')?.getAttribute('aria-label')).toBe(
            enInstant('story.ledger.mine.again-named', { n: '1', language: 'English' }),
        );
    });

    it('says a line the game no longer has is why a suggestion is outdated', async () => {
        const { marks } = await renderMine([own({ outdated: true, outdatedReason: 'line_removed' })]);
        expect(marks()[0]).toMatchObject({
            state: 'removed',
            head: enInstant('story.ledger.mine.removed', { language: 'English' }),
            again: false,
        });
    });

    it('reads a pending suggestion api-time could not check as waiting', async () => {
        const { marks } = await renderMine([own({ outdated: null })]);
        expect(marks()[0]?.state).toBe('waiting');
    });

    it('marks only suggestions that still wait', async () => {
        const { el } = await renderMine([own({ id: 'a', status: 'approved' }), own({ id: 'b', status: 'rejected' })]);
        expect(el.querySelector('.mark')).toBeNull();
    });

    it('says the read failed rather than leave the lines looking unmarked', async () => {
        const { el } = await renderMine({ kind: 'failed' });
        expect(el.querySelector('[data-testid="scene-lines-mine-failed"]')?.textContent?.trim()).toBe(enText('story.ledger.mine.failed'));
    });

    it('Suggest again opens the form in the suggestion’s language, prefilled with the player’s wording', async () => {
        const { el, field } = await renderMine([
            own({ locale: 'ja', current: '海は静かだった。', text: '海は[item]吠えた[/item]。', outdated: true, outdatedReason: 'line_changed' }),
        ]);
        el.querySelector<HTMLButtonElement>('[data-again]')!.click();
        await settle();
        expect(field<HTMLSelectElement>('locale').value).toBe('ja');
        expect(field('current').textContent?.trim()).toBe(TEXTS.ja);
        expect(field<HTMLTextAreaElement>('text').value).toBe('海は[item]吠えた[/item]。');
    });

    it('a send reads the player’s suggestions again and marks the new one', async () => {
        const { suggestions, openForm, type, fixture, action, marks } = await renderMine([]);
        await openForm();
        type('text', 'The sea was [item]roaring[/item].');
        await fixture.whenStable();
        suggestions.mine.mockResolvedValue({ kind: 'mine', items: [own()] });
        action('send').click();
        suggestions.answer('sent');
        await settle();
        expect(suggestions.mine).toHaveBeenCalledTimes(2);
        action('back').click();
        await settle();
        expect(marks().map(mark => mark.state)).toEqual(['waiting']);
    });

    it('a send that did not land does not read them again', async () => {
        const { suggestions, openForm, type, fixture, action } = await renderMine([]);
        await openForm();
        type('text', 'A new line.');
        await fixture.whenStable();
        action('send').click();
        suggestions.answer('failed');
        await settle();
        expect(suggestions.mine).toHaveBeenCalledOnce();
    });

    it('Withdraw takes a suggestion back, says so, drops its mark and puts focus on the line’s Suggest', async () => {
        const { el, suggestions, status, suggest, marks } = await renderMine([own()]);
        const withdraw = el.querySelector<HTMLButtonElement>('[data-withdraw="sug-1"]')!;
        expect(withdraw.hasAttribute('libgamebtn')).toBe(true);
        expect(withdraw.getAttribute('aria-label')).toBe(enInstant('story.ledger.mine.withdraw-named', { n: '1', language: 'English' }));
        suggestions.mine.mockResolvedValue({ kind: 'mine', items: [] });
        withdraw.focus();
        withdraw.click();
        await settle();
        expect(suggestions.withdraw).toHaveBeenCalledWith('sug-1');
        expect(status()).toBe(enText(WITHDRAW_OUTCOME_KEYS.withdrawn));
        expect(marks()).toEqual([]);
        expect(document.activeElement).toBe(suggest('story.t.narrated'));
    });

    it('keeps the mark when a withdraw got no answer, and says why', async () => {
        const { el, suggestions, status, marks } = await renderMine([own()]);
        suggestions.withdraw.mockResolvedValue('failed');
        el.querySelector<HTMLButtonElement>('[data-withdraw="sug-1"]')!.click();
        await settle();
        expect(status()).toBe(enText(WITHDRAW_OUTCOME_KEYS.failed));
        expect(suggestions.mine).toHaveBeenCalledOnce();
        expect(marks()).toHaveLength(1);
    });

    it('has an English line for every way a withdraw can end', () => {
        for (const key of Object.values(WITHDRAW_OUTCOME_KEYS)) expect(enText(key), key).not.toBe(key);
    });
});

describe('SceneLinesDialogComponent in a dialog (#6273)', () => {
    afterEach(() => {
        TestBed.inject(Dialog).closeAll();
        document.querySelectorAll('body > button').forEach(button => button.remove());
        TestBed.resetTestingModule();
    });

    it('closes on Escape from the form, and focus goes back to what opened it', async () => {
        configure(true);
        const opener = document.createElement('button');
        document.body.appendChild(opener);
        opener.focus();
        TestBed.inject(Dialog).open(SceneLinesDialogComponent, { data: DATA, restoreFocus: true });
        await settle();
        document.querySelector<HTMLButtonElement>('[data-suggest="story.t.narrated"]')!.click();
        await settle();
        const box = document.querySelector<HTMLTextAreaElement>('[data-field="text"]')!;
        box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
        await vi.waitFor(() => expect(document.querySelector('app-scene-lines-dialog')).toBeNull());
        expect(document.activeElement).toBe(opener);
    });
});
