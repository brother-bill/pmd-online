import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { RescueCodeDialogComponent } from './rescue-code-dialog.component';
import type { RescueCodeDialogData } from './rescue-code-dialog.component';
import { RescueCodeService } from '../../../../core/services/rescue/rescue-code.service';
import { DatabaseService } from '../../../../core/services/database/database.service';
import { SaveService } from '../../../../core/services/save/save.service';
import { getDungeonById } from '../../../config/dungeon-registry';
import {
    RESCUE_CODE_ALPHABET,
    RESCUE_CODE_LENGTH,
    encodeRescueCode,
    formatRescueCode,
} from '../../../lib/rescue-code/rescue-code';
import type { Mission } from '@singularity/pmd-contracts';

/**
 * The code window, from the three input worlds' point of view (doc 05 §7):
 * a field for keyboard and touch, a glyph pad for the controller, and every
 * control a real focusable button so the dialog bridge's roving cursor and
 * the pad's A button reach all of them.
 */

const MT_THUNDER = getDungeonById('mt-thunder')!;
const SOS = encodeRescueCode({
    kind: 'sos',
    dungeonIndex: MT_THUNDER.index,
    floor: 4,
    seed: 0x13572468,
    species: 448,
});

afterEach(() => TestBed.resetTestingModule());

async function mount(data: RescueCodeDialogData = {}) {
    const missions: Mission[] = [];
    const close = vi.fn();
    await TestBed.configureTestingModule({
        imports: [RescueCodeDialogComponent],
        providers: [
            RescueCodeService,
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: DIALOG_DATA, useValue: data },
            {
                provide: DatabaseService,
                useValue: {
                    listRunStates: async () => [],
                    getProgress: async () => ({ highestUnlockedIndex: 104 }),
                    saveRunState: async () => undefined,
                },
            },
            {
                provide: SaveService,
                useValue: {
                    acceptMission: async (mission: Mission) => {
                        missions.push(mission);
                        return 'accepted' as const;
                    },
                },
            },
        ],
    }).compileComponents();
    const fixture = TestBed.createComponent(RescueCodeDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    return { fixture, host, close, missions };
}

const keys = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLButtonElement>('.keypad button')];

const glyphKey = (host: HTMLElement, glyph: string) =>
    keys(host).find(button => button.getAttribute('aria-label') === `Add ${glyph}`)!;

const field = (host: HTMLElement) =>
    host.querySelector<HTMLInputElement>('#pmd-rescue-in')!;

const status = (host: HTMLElement) => host.querySelector('#pmd-rescue-status')!.textContent ?? '';

describe('typing a code', () => {
    it('offers every glyph of the alphabet on the pad, and nothing else', async () => {
        const { host } = await mount();
        const glyphs = keys(host)
            .map(b => b.getAttribute('aria-label'))
            .filter((label): label is string => !!label?.startsWith('Add '))
            .map(label => label.slice(4));
        expect(glyphs.join('')).toBe(RESCUE_CODE_ALPHABET);
        // Every key is a real button, so keyboard Tab/Enter, touch and the
        // dialog bridge's pad handling all reach it with nothing extra.
        for (const key of keys(host)) expect(key.tagName).toBe('BUTTON');
    });

    it('is a grid, so the d-pad walks it in two dimensions', async () => {
        const { host } = await mount();
        const keypad = host.querySelector('.keypad')!;
        // DialogService treats role="grid" as owning the arrows; without the
        // role the pad would walk 32 keys in a single line.
        expect(keypad.getAttribute('role')).toBe('grid');
        expect(keypad.getAttribute('aria-label')).toBeTruthy();
        expect(keypad.querySelectorAll('[role="row"]').length).toBe(5);
        // …and the row of actions lives INSIDE it, or a pad that entered the
        // grid could never act or leave.
        const actions = keys(host).map(b => b.textContent?.trim());
        expect(actions).toContain('Back');
        expect(actions).toContain('Clear');
        expect(actions).toContain('Use');
        expect(actions).toContain('Done');
    });

    it('builds a code one glyph at a time, grouped as it goes', async () => {
        const { fixture, host } = await mount();
        for (const glyph of SOS.slice(0, 7)) {
            glyphKey(host, glyph).click();
            fixture.detectChanges();
        }
        expect(field(host).value).toBe(formatRescueCode(SOS.slice(0, 7)));
        expect(status(host)).toContain(`7 of ${RESCUE_CODE_LENGTH}`);

        const back = keys(host).find(b => b.textContent?.trim() === 'Back')!;
        back.click();
        fixture.detectChanges();
        expect(field(host).value).toBe(formatRescueCode(SOS.slice(0, 6)));

        const clear = keys(host).find(b => b.textContent?.trim() === 'Clear')!;
        clear.click();
        fixture.detectChanges();
        expect(field(host).value).toBe('');
    });

    it('takes a pasted code, dashes, spaces, lowercase and all', async () => {
        const { fixture, host } = await mount();
        type(fixture, host, `  ${formatRescueCode(SOS).toLowerCase()} `);
        expect(field(host).value).toBe(formatRescueCode(SOS));
        expect(status(host)).toContain(MT_THUNDER.displayName);
        expect(status(host)).toContain('Lucario');
        expect(status(host)).toContain('floor 4');
    });

    it('says what is wrong with a code that is not one', async () => {
        const { fixture, host } = await mount();
        type(fixture, host, 'Z'.repeat(RESCUE_CODE_LENGTH));
        expect(status(host)).toMatch(/didn't check out|newer|not in this game/i);

        type(fixture, host, '');
        expect(status(host)).toContain(`${RESCUE_CODE_LENGTH} letters`);
    });

    it('keeps Use out of reach until the code is complete', async () => {
        const { fixture, host } = await mount();
        const use = () => host.querySelector<HTMLButtonElement>('.entry .field-row button')!;
        expect(use().disabled).toBe(true);
        type(fixture, host, SOS);
        expect(use().disabled).toBe(false);
    });
});

describe('acting on a code', () => {
    it('takes on an SOS and closes with where to go', async () => {
        const { fixture, host, close, missions } = await mount();
        type(fixture, host, SOS);
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        expect(missions).toHaveLength(1);
        expect(missions[0].dungeonId).toBe(MT_THUNDER.id);
        expect(close).toHaveBeenCalledWith({
            action: 'accepted',
            dungeonId: MT_THUNDER.id,
            dungeonName: MT_THUNDER.displayName,
        });
    });

    it('explains a refusal in place instead of closing', async () => {
        const { fixture, host, close } = await mount();
        // An all-clear code with no frozen run behind it
        type(
            fixture,
            host,
            encodeRescueCode({
                kind: 'a-ok',
                dungeonIndex: MT_THUNDER.index,
                floor: 4,
                seed: 7,
            }),
        );
        host.querySelector<HTMLButtonElement>('.entry .field-row button')!.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(close).not.toHaveBeenCalled();
        expect(status(host)).toContain('No frozen run');
    });
});

describe('handing a code out', () => {
    it('shows it read-only, labelled, with a copy button', async () => {
        const { host } = await mount({
            show: { code: SOS, title: 'Your team’s SOS code', body: 'Give this to anyone.' },
        });
        const out = host.querySelector<HTMLInputElement>('#pmd-rescue-out')!;
        expect(out.value).toBe(formatRescueCode(SOS));
        expect(out.readOnly).toBe(true);
        // A label element, not a placeholder — the field has to have a name
        expect(host.querySelector('label[for="pmd-rescue-out"]')?.textContent).toBeTruthy();
        expect(host.querySelector('.handout button')?.textContent).toContain('Copy');
    });

    it('shows nothing to hand out when there is nothing', async () => {
        const { host } = await mount();
        expect(host.querySelector('#pmd-rescue-out')).toBeNull();
    });
});

/** Type into the entry field the way a keyboard or a paste does. */
function type(
    fixture: { detectChanges: () => void },
    host: HTMLElement,
    text: string,
): void {
    const input = field(host);
    input.value = text;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
}
