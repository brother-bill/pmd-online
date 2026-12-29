import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { PlayerAliasService } from '../../../../../core/services/alias/player-alias.service';
import type { PlayerNameOutcome } from '../../../../../core/services/alias/player-alias.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { DisplayNameDialogComponent, checkDisplayName, isChosenName } from './display-name-dialog.component';
import type { DisplayNameDialogData } from '../../../../../core/dialogs/display-name.dialog';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';

/**
 * The display name form against the REAL en.json: a labelled form whose
 * refusals (the rule's and the server's) are tied to the field, one PUT per
 * accepted name, the 429's next-change date said beside the field, the way
 * back to the pseudonym, and the pad's way in through Team Talk's keys under
 * an input claim.
 */

const fill = (text: string, params?: Record<string, unknown>) =>
    text.replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`));

const transStub = {
    instant: (key: string, params?: Record<string, unknown>) => fill(enText(key), params),
    getCurrentLang: () => 'en',
};

interface Claim {
    element: HTMLElement;
    cancel: () => void;
}

const PSEUDONYM = 'Brave Charizard #4821';

function render(
    data: DisplayNameDialogData,
    opts: { device?: InputDevice; setName?: (name: string | null) => Promise<PlayerNameOutcome> } = {},
) {
    const claims: Claim[] = [];
    const close = vi.fn();
    const sent: (string | null)[] = [];
    const aliases = {
        setName: vi.fn(
            opts.setName ??
                (async (name: string | null): Promise<PlayerNameOutcome> => {
                    sent.push(name);
                    return { ok: true, alias: { name: name ?? PSEUDONYM, avatar: 'Charizard' }, chosen: name, nextChangeAt: null };
                }),
        ),
    };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
        imports: [DisplayNameDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: data },
            { provide: DialogRef, useValue: { close } },
            { provide: TranslationService, useValue: transStub },
            { provide: PlayerAliasService, useValue: aliases },
            { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>(opts.device ?? 'keyboard')) },
            {
                provide: DialogService,
                useValue: {
                    walkFocus: vi.fn(),
                    drivesInput: () => false,
                    claimInput: (claim: Claim) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: {
                    registerAction: vi.fn(),
                    unregisterAction: vi.fn(),
                    buttonEvents: () => new Subject(),
                    analog: () => new Subject(),
                },
            },
        ],
    });
    const fixture = TestBed.createComponent(DisplayNameDialogComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.appendChild(el);
    const field = () => el.querySelector<HTMLInputElement>('input.field')!;
    const error = () => el.querySelector<HTMLElement>('.error')!;
    const type = (value: string) => {
        field().value = value;
        field().dispatchEvent(new Event('input'));
        fixture.detectChanges();
    };
    const press = async (selector: string) => {
        el.querySelector<HTMLButtonElement>(selector)!.click();
        await fixture.whenStable();
        fixture.detectChanges();
    };
    return { fixture, el, field, error, type, press, close, sent, aliases, claims };
}

describe('a display name other players are not shown', () => {
    const data = { current: PSEUDONYM, unfit: 'Example' };

    it('says what they see instead, starts empty, and still offers the way back to the pseudonym', async () => {
        const { el, field, press, sent } = render(data);
        const body = el.querySelector('.body')!.textContent!;
        expect(body).toContain('"Example"');
        expect(body).toContain(`"${PSEUDONYM}"`);
        expect(field().value).toBe('');
        await press('button.use-pseudonym');
        expect(sent).toEqual([null]);
    });

    it('leaves the same name for the server to refuse, rather than closing as unchanged', async () => {
        const { type, press, sent } = render(data);
        type('Example');
        await press('button.save');
        expect(sent).toEqual(['Example']);
    });
});

describe('the display name rule', () => {
    it('is the app rule at 12, then the server rule', () => {
        expect(checkDisplayName('  Blaze   Fang ')).toEqual({ ok: true, name: 'Blaze Fang' });
        expect(checkDisplayName('')).toEqual({ ok: false, reason: 'empty' });
        expect(checkDisplayName('Thirteen chrs')).toEqual({ ok: false, reason: 'long' });
        expect(checkDisplayName('Fuck')).toEqual({ ok: false, reason: 'filtered' });
        // The marks checkNameText lets through and checkPlayerName refuses.
        expect(checkDisplayName('Blaze‏')).toEqual({ ok: false, reason: 'control' });
        expect(checkDisplayName('Blaze\uD83D')).toEqual({ ok: false, reason: 'control' });
    });

    it('tells a chosen name from a pseudonym by the card alone', () => {
        expect(isChosenName('Blaze')).toBe(true);
        expect(isChosenName(PSEUDONYM)).toBe(false);
        expect(isChosenName('Icy Muk #0000')).toBe(false);
    });
});

describe('DisplayNameDialogComponent', () => {
    afterEach(() => {
        document.body.querySelectorAll('app-display-name-dialog').forEach(node => node.remove());
        TestBed.resetTestingModule();
    });

    it('is a labelled form capped at 12, described, Save submits it', () => {
        const { el, field } = render({ current: PSEUDONYM });
        expect(el.querySelector('h2.title')!.textContent!.trim()).toBe(enText('story.settings.account.name.title'));
        const label = el.querySelector('label')!;
        expect(label.textContent!.trim()).toBe(enText('story.settings.account.name.label'));
        expect(label.getAttribute('for')).toBe(field().id);
        // A pseudonym is not a draft: the field starts empty.
        expect(field().value).toBe('');
        expect(field().getAttribute('maxlength')).toBe('12');
        const describedBy = field().getAttribute('aria-describedby')!.split(' ');
        expect(describedBy).toContain(el.querySelector('.note')!.id);
        expect(describedBy).toContain(el.querySelector('.error')!.id);
        // The limit as api-time holds it (owner 2026-12-19: twice a day), from the contract's numbers.
        const hint = fill(enText('story.settings.account.name.hint'), { max: 12, count: 2, hours: 24 });
        expect(hint).toContain('2 new names in any 24 hours');
        expect(el.querySelector('.note')!.textContent).toContain(hint);
        // Going back is free, and said so before anyone has a name to go back from.
        expect(el.querySelector('#pmd-display-name-free')!.textContent!.trim()).toBe(
            enText('story.settings.account.name.pseudonymFree'),
        );
        expect(el.querySelector('button.save')!.getAttribute('type')).toBe('submit');
        // Already the pseudonym: no way back to offer.
        expect(el.querySelector('button.use-pseudonym')).toBeNull();
    });

    it('sends the cleaned name and closes with the new byline', async () => {
        const { type, press, close, sent } = render({ current: PSEUDONYM });
        type('  Blaze ');
        await press('button.save');
        expect(sent).toEqual(['Blaze']);
        expect(close).toHaveBeenCalledWith({ alias: 'Blaze' });
    });

    it('says why a name is refused, keeps focus in the field and sends nothing', async () => {
        const { field, error, type, press, close, aliases } = render({ current: PSEUDONYM });
        expect(error().textContent!.trim()).toBe('');
        type('Thirteen chrs');
        expect(error().textContent).toContain(fill(enText('story.settings.account.name.refusal.long'), { max: 12 }));
        expect(field().getAttribute('aria-invalid')).toBe('true');
        type('');
        await press('button.save');
        expect(error().textContent).toContain(enText('story.settings.account.name.refusal.empty'));
        expect(document.activeElement).toBe(field());
        expect(aliases.setName).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
    });

    it("prints the 429's next-change date beside the field and stays open", async () => {
        const nextChangeAt = '2026-12-18T09:30:00.000Z';
        const { field, error, type, press, close } = render(
            { current: 'Blaze' },
            { setName: async () => ({ ok: false, reason: 'cooldown', nextChangeAt }) },
        );
        type('Ember');
        await press('button.save');
        const date = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeStyle: 'short' }).format(Date.parse(nextChangeAt));
        expect(error().textContent).toContain(fill(enText('story.settings.account.name.cooldown'), { count: 2, hours: 24, date }));
        expect(error().textContent).toContain(date);
        expect(field().getAttribute('aria-invalid')).toBe('true');
        expect(document.activeElement).toBe(field());
        expect(close).not.toHaveBeenCalled();
        // Typing again clears the server's word until the next try.
        type('Embers');
        expect(error().textContent!.trim()).toBe('');
    });

    it('says each server refusal in words', async () => {
        const cases: [PlayerNameOutcome, string][] = [
            [
                { ok: false, reason: 'cooldown', nextChangeAt: null },
                fill(enText('story.settings.account.name.cooldownNoDate'), { count: 2, hours: 24 }),
            ],
            [{ ok: false, reason: 'invalid', problem: 'filtered' }, enText('story.settings.account.name.refusal.filtered')],
            [{ ok: false, reason: 'invalid', problem: null }, enText('story.settings.account.name.refusal.invalid')],
            [{ ok: false, reason: 'rate-limited' }, enText('story.settings.account.name.rateLimited')],
            [{ ok: false, reason: 'signed-out' }, enText('story.settings.account.name.signedOut')],
            [{ ok: false, reason: 'failed' }, enText('story.settings.account.name.saveFailed')],
        ];
        for (const [outcome, words] of cases) {
            const { error, type, press } = render({ current: PSEUDONYM }, { setName: async () => outcome });
            type('Ember');
            await press('button.save');
            expect(error().textContent).toContain(words);
            TestBed.resetTestingModule();
        }
    });

    it('starts on a chosen name; Use my name and number sends null', async () => {
        const { el, field, press, sent, close } = render({ current: 'Blaze' });
        expect(field().value).toBe('Blaze');
        const back = el.querySelector('button.use-pseudonym')!;
        expect(back.textContent!.trim()).toBe(enText('story.settings.account.name.usePseudonym'));
        // Its note, that it spends no change, is tied to it.
        const free = el.querySelector(`#${back.getAttribute('aria-describedby')!}`)!;
        expect(free.textContent!.trim()).toBe(enText('story.settings.account.name.pseudonymFree'));
        await press('button.use-pseudonym');
        expect(sent).toEqual([null]);
        expect(close).toHaveBeenCalledWith({ alias: PSEUDONYM });
    });

    it('Save on the name it already has is a Cancel, not a request', async () => {
        const { press, close, aliases } = render({ current: 'Blaze' });
        await press('button.save');
        expect(aliases.setName).not.toHaveBeenCalled();
        expect(close).toHaveBeenCalledWith();
    });

    it('the pad’s A on the field brings up Team Talk’s keys under a claim; B puts them away', async () => {
        const { el, field, fixture, claims } = render({ current: PSEUDONYM }, { device: 'gamepad' });
        field().click();
        fixture.detectChanges();
        await fixture.whenStable();
        expect(el.querySelector('app-chat-keyboard')).not.toBeNull();
        expect(field().readOnly).toBe(true);
        expect(claims).toHaveLength(1);
        claims[0].cancel();
        fixture.detectChanges();
        expect(el.querySelector('app-chat-keyboard')).toBeNull();
        expect(claims).toHaveLength(0);
    });
});
