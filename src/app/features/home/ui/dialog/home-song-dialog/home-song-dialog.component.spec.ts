import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { describe, expect, it } from 'vitest';

import { enTranslation } from '../../../../../../testing/fakes/translation';
import { MusicService } from '../../../../../core/services/music/music.service';
import { CAMP_BGM, PLOT_BGM } from '../../../../../shared/config/music-registry';
import { HomeSongService } from '../../../services/home-song.service';
import { HomeSongDialogComponent } from './home-song-dialog.component';

describe('the song at home, chosen', () => {
    it('shows what plays now and what is chosen, and a press chooses and stays open', () => {
        const track = signal<string | null>(CAMP_BGM);
        TestBed.configureTestingModule({
            imports: [HomeSongDialogComponent],
            providers: [
                { provide: MusicService, useValue: { track } },
                { provide: TranslationService, useValue: enTranslation() },
            ],
        });
        const fixture = TestBed.createComponent(HomeSongDialogComponent);
        fixture.detectChanges();
        const root = fixture.nativeElement as HTMLElement;
        const now = () => root.querySelector('[role="status"]')?.textContent?.trim();
        const pressed = () => [...root.querySelectorAll<HTMLElement>('[data-song]')].map(each => [each.dataset['song'], each.getAttribute('aria-pressed')]);
        expect(now()).toBe('Playing now: Wayfarer\'s Rest');
        expect(pressed()).toEqual([['auto', 'true'], ['camp', 'false'], ['base', 'false']]);
        root.querySelector<HTMLElement>('[data-song="base"]')!.click();
        track.set(PLOT_BGM);
        fixture.detectChanges();
        expect(TestBed.inject(HomeSongService).choice()).toBe('base');
        expect(pressed()).toEqual([['auto', 'false'], ['camp', 'false'], ['base', 'true']]);
        expect(now()).toBe('Playing now: Rescue Team Base');
        root.querySelector<HTMLElement>('[data-song="auto"]')!.click();
        expect(TestBed.inject(HomeSongService).choice()).toBeNull();
    });
});
