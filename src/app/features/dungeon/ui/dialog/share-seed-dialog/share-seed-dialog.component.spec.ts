import { afterEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { TranslationService } from '@singularity/ngx-utils';
import { enTranslation } from '../../../../../../testing/fakes/translation';
import { ShareSeedDialogComponent } from './share-seed-dialog.component';
import type { SharedSeed } from '../../../lib/share-seed';

/**
 * Share seed, against the real en.json: what a shared seed fixes, said in
 * words, and the one line Copy hands over (dungeon, seed, expedition code,
 * game and generator versions).
 */
const SEED: SharedSeed = {
    dungeon: 'Tiny Woods',
    seed: 4294967294,
    offline: false,
    code: 'ABCD-EFGH-JKLM-NPQR',
    version: 'v2026.12.13+abc1234',
    generator: 17,
};

function render(seed: SharedSeed = SEED) {
    const close = vi.fn();
    TestBed.configureTestingModule({
        imports: [ShareSeedDialogComponent],
        providers: [
            { provide: DIALOG_DATA, useValue: seed },
            { provide: DialogRef, useValue: { close, config: {} } },
            { provide: TranslationService, useValue: enTranslation() },
        ],
    });
    const fixture = TestBed.createComponent(ShareSeedDialogComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const byId = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`)!;
    return { close, host, byId };
}

afterEach(() => TestBed.resetTestingModule());

describe('ShareSeedDialogComponent', () => {
    it('says what a shared seed keeps and what it rolls again', () => {
        const text = render().host.textContent!.replace(/\s+/g, ' ');
        expect(text).toContain('Share this seed');
        expect(text).toContain('walks these floors and meets these Pokémon, with the same kinds of loot in the same places');
        expect(text).toContain('What each item turns out to be, and which Pokémon are shiny, are rolled fresh for every run.');
    });

    it('shows the line to share in a labeled read-only box', () => {
        const { byId, host } = render();
        const line = byId<HTMLTextAreaElement>('share-seed-line');
        expect(line.readOnly).toBe(true);
        expect(line.value).toBe(
            'Tiny Woods, seed 4294967294. Expedition code: ABCD-EFGH-JKLM-NPQR ' +
                '(game v2026.12.13+abc1234, dungeon generator v17)',
        );
        expect(host.querySelector(`label[for="${line.id}"]`)?.textContent?.trim()).toBe('Seed to share');
    });

    it('says an offline seed is one (doc 87 §9.2.3)', () => {
        const line = render({ ...SEED, offline: true }).byId<HTMLTextAreaElement>('share-seed-line');
        expect(line.value).toBe(
            'Tiny Woods, offline seed 4294967294. Expedition code: ABCD-EFGH-JKLM-NPQR ' +
                '(game v2026.12.13+abc1234, dungeon generator v17)',
        );
    });

    it('copies that line, and Close closes', async () => {
        const writeText = vi.fn(() => Promise.resolve());
        vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
        const { byId, close } = render();
        expect(byId('share-seed-copy').textContent?.trim()).toBe('Copy');
        byId('share-seed-copy').click();
        await vi.waitFor(() => expect(writeText).toHaveBeenCalledWith(byId<HTMLTextAreaElement>('share-seed-line').value));
        vi.unstubAllGlobals();
        byId('share-seed-close').click();
        expect(close).toHaveBeenCalledTimes(1);
    });
});
