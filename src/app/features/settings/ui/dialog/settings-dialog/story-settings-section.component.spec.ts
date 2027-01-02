import { Subject } from 'rxjs';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LibGamepadService, LibSoundFxService } from '@singularity/ngx-ui';
import { TranslationService } from '@singularity/ngx-utils';
import { CrashReportService } from '../../../../../core/services/crash-report/crash-report.service';
import { DialogService } from '../../../../../core/services/dialog/dialog.service';
import { InputDeviceService } from '../../../../../core/services/input/input-device.service';
import type { InputDevice } from '../../../../../core/services/input/input-device.service';
import { SyncService } from '../../../../../core/services/sync/sync.service';
import { enText } from '../../../../../../testing/en-pack';
import { fakeInputDevice } from '../../../../../../testing/input-device-drive';
import { StoryStateService } from '../../../../story/services/story-state.service';
import { StorySettingsSectionComponent } from './story-settings-section.component';

/** Settings → Story against the real en.json: two labelled fields, one form, and the way back to the default. */

interface Names { player: string | null; partner: string | null }
const DEFAULTS = { player: 'Charmander', partner: 'Pikachu' };

async function render(opts: { own?: Partial<Names>; none?: boolean; device?: InputDevice; fails?: boolean } = {}) {
    let own: Names = { player: null, partner: null, ...opts.own };
    const reading = (role: keyof Names) => ({ name: own[role] ?? DEFAULTS[role], own: own[role], byDefault: DEFAULTS[role] });
    const story = {
        storyNames: async () => (opts.none ? null : { player: reading('player'), partner: reading('partner') }),
        setStoryNames: vi.fn(async (next: Names) => {
            if (opts.fails) throw new Error('disk');
            own = { player: next.player?.trim() || null, partner: next.partner?.trim() || null };
            return true;
        }),
    };
    const sync = { markDirty: vi.fn() };
    const reported: string[] = [];
    const claims: unknown[] = [];
    TestBed.configureTestingModule({
        providers: [
            { provide: StoryStateService, useValue: story },
            { provide: SyncService, useValue: sync },
            { provide: CrashReportService, useValue: { reportRejection: (where: string) => () => reported.push(where) } },
            {
                provide: TranslationService,
                useValue: {
                    instant: (key: string, params?: Record<string, unknown>) =>
                        enText(key).replace(/\{\{(\w+)\}\}/g, (_m, name: string) => String(params?.[name] ?? `{{${name}}}`)),
                },
            },
            { provide: InputDeviceService, useValue: fakeInputDevice(signal<InputDevice>(opts.device ?? 'keyboard')) },
            {
                provide: DialogService,
                useValue: {
                    walkFocus: vi.fn(),
                    drivesInput: () => false,
                    claimInput: (claim: unknown) => {
                        claims.push(claim);
                        return () => claims.splice(claims.indexOf(claim), 1);
                    },
                },
            },
            { provide: LibSoundFxService, useValue: { play: vi.fn() } },
            {
                provide: LibGamepadService,
                useValue: { registerAction: vi.fn(), unregisterAction: vi.fn(), buttonEvents: () => new Subject(), analog: () => new Subject() },
            },
        ],
    });
    const fixture = TestBed.createComponent(StorySettingsSectionComponent);
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const settle = async () => {
        await fixture.whenStable();
        fixture.detectChanges();
    };
    await settle();
    await settle();
    const field = (role: keyof Names) => el.querySelector<HTMLInputElement>(`#story-name-${role}`)!;
    return {
        el, field, story, sync, reported, claims, settle,
        type: async (role: keyof Names, value: string) => {
            field(role).value = value;
            field(role).dispatchEvent(new Event('input'));
            await settle();
        },
        submit: async () => {
            el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
            await settle();
            await settle();
        },
        error: (role: keyof Names) => el.querySelector(`#story-name-${role}-error`)!.textContent!.replace('✖', '').trim(),
        status: () => el.querySelector('[role="status"]')!.textContent!.trim(),
    };
}

describe('Settings → Story', () => {
    afterEach(() => {
        TestBed.resetTestingModule();
        document.body.replaceChildren();
    });

    it('says what the names are, in two labelled fields with the default as their placeholder', async () => {
        const { el, field } = await render({ own: { partner: 'Misty' } });
        expect(el.querySelector('h2')!.textContent!.trim()).toBe('Story');
        expect(el.textContent).toContain(enText('story.settings.storyNames.hint'));
        expect(field('player').labels![0].textContent!.trim()).toBe('Your name in the story');
        expect(field('partner').labels![0].textContent!.trim()).toBe("Your Partner's name in the story");
        expect([field('player').value, field('player').placeholder]).toEqual(['', 'Charmander']);
        expect([field('partner').value, field('partner').placeholder]).toEqual(['Misty', 'Pikachu']);
        expect(field('player').maxLength).toBe(10);
        expect(el.querySelector('#story-name-player-hint')!.textContent).toContain('Leave it empty to use Charmander.');
    });

    it('saves both on Enter, marks the save for the cloud and says what the story says now', async () => {
        const t = await render();
        await t.type('player', 'Ash');
        await t.submit();
        expect(t.story.setStoryNames).toHaveBeenCalledExactlyOnceWith({ player: 'Ash', partner: '' });
        expect(t.sync.markDirty).toHaveBeenCalledOnce();
        expect(t.status()).toBe('Saved. The story calls you Ash and your Partner Pikachu.');
    });

    it('refuses by the nickname rule, in words tied to the field, which takes focus; nothing is written', async () => {
        const t = await render();
        await t.type('partner', 'A\u202Esh');
        await t.submit();
        expect(t.error('partner')).toBe(enText('story.nickname.refusal.control'));
        expect(t.field('partner').getAttribute('aria-invalid')).toBe('true');
        expect(t.field('partner').getAttribute('aria-describedby')).toContain('story-name-partner-error');
        expect(document.activeElement).toBe(t.field('partner'));
        expect(t.error('player')).toBe('');
        expect(t.story.setStoryNames).not.toHaveBeenCalled();
    });

    it('goes back to the default in one press', async () => {
        const t = await render({ own: { player: 'Ash', partner: 'Misty' } });
        t.el.querySelector<HTMLButtonElement>('button.use-default')!.click();
        await t.settle();
        await t.settle();
        expect(t.story.setStoryNames).toHaveBeenCalledExactlyOnceWith({ player: '', partner: '' });
        expect([t.field('player').value, t.field('partner').value]).toEqual(['', '']);
        expect(t.status()).toBe('Saved. The story calls you Charmander and your Partner Pikachu.');
    });

    it('on a pad, A on a field brings up the on-screen keys under an input claim', async () => {
        const t = await render({ device: 'gamepad' });
        t.field('partner').click();
        await t.settle();
        expect(t.el.querySelectorAll('app-chat-keyboard')).toHaveLength(1);
        expect(t.claims).toHaveLength(1);
    });

    it('says a failed write failed, keeps what was typed, and reports it', async () => {
        const t = await render({ fails: true });
        await t.type('player', 'Ash');
        await t.submit();
        expect(t.status()).toBe(enText('story.settings.storyNames.saveFailed'));
        expect(t.field('player').value).toBe('Ash');
        expect(t.reported).toEqual(['StorySettings.setStoryNames']);
        expect(t.sync.markDirty).not.toHaveBeenCalled();
    });

    it('has no fields on a save with no Partner yet, and says when it will', async () => {
        const { el } = await render({ none: true });
        expect(el.querySelector('input')).toBeNull();
        expect(el.textContent).toContain(enText('story.settings.storyNames.none'));
    });
});
