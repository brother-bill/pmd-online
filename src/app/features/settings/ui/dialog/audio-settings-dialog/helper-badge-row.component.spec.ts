import { readFileSync } from 'node:fs';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';
import { HELPER_BADGE_STORAGE_KEY, HelperBadgeService } from '../../../../multiplayer/services/helper-badge.service';
import { HelperBadgeRowComponent } from './helper-badge-row.component';

/**
 * Settings → Account → Helper badge (#5812): one opt-in toggle, off by
 * default, which `HelperBadgeService` keeps and presence carries.
 */

type Pack = Record<string, unknown>;
const en = JSON.parse(readFileSync('public/i18n/en.json', 'utf8')) as Pack;

function instant(key: string): string {
    const row = key.split('.').reduce<unknown>((node, part) => (node as Pack | undefined)?.[part], en);
    return typeof row === 'string' ? row : key;
}

async function setup() {
    TestBed.configureTestingModule({
        imports: [HelperBadgeRowComponent],
        providers: [{ provide: TranslationService, useValue: { instant } }],
    });
    const fixture = TestBed.createComponent(HelperBadgeRowComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const box = () => root.querySelector<HTMLInputElement>('#helper-badge-toggle')!;
    return { fixture, root, box, badge: TestBed.inject(HelperBadgeService) };
}

describe('HelperBadgeRowComponent', () => {
    it('is off by default, a checkbox named by its row and described by its hint', async () => {
        const { root, box } = await setup();
        expect(box().type).toBe('checkbox');
        expect(box().checked).toBe(false);
        expect(root.querySelector('h2')!.textContent!.trim()).toBe('Helper badge');
        // The label wraps the box, so the row's words are its accessible name.
        expect(box().closest('label')!.textContent).toContain('Show the Helper badge');
        const hint = root.querySelector(`#${box().getAttribute('aria-describedby')}`);
        expect(hint?.textContent).toContain('Zosma roster');
        // The visible On/Off repeats the box's own state, so it is hidden from a screen reader.
        expect(root.querySelector('.state')!.getAttribute('aria-hidden')).toBe('true');
        expect(root.querySelector('.state')!.textContent!.trim()).toBe('Off');
    });

    it('turns the badge on and off, and remembers it on this device', async () => {
        const { fixture, root, box, badge } = await setup();
        box().click();
        fixture.detectChanges();
        expect(badge.on()).toBe(true);
        expect(localStorage.getItem(HELPER_BADGE_STORAGE_KEY)).toBe('1');
        expect(root.querySelector('.state')!.textContent!.trim()).toBe('On');

        box().click();
        fixture.detectChanges();
        expect(badge.on()).toBe(false);
        expect(localStorage.getItem(HELPER_BADGE_STORAGE_KEY)).toBeNull();
    });

    it('opens checked for a player who opted in earlier', async () => {
        localStorage.setItem(HELPER_BADGE_STORAGE_KEY, '1');
        const { box } = await setup();
        expect(box().checked).toBe(true);
    });
});
