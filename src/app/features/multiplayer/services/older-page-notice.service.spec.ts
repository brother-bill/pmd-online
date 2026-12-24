import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TranslationService } from '@singularity/ngx-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppUpdateService } from '../../../core/services/app-update/app-update.service';
import { ScreenNoticeService } from '../../../core/services/screen-notice/screen-notice.service';
import type { JoinUnanswered } from './mp-event-log.service';
import { OlderPageNoticeService } from './older-page-notice.service';
import { PartySessionService } from './party-session.service';

/** Two builds in one party: what the player on each side is given. */
describe('OlderPageNoticeService', () => {
    const olderPageHere = signal(false);
    const shareCode = signal<string | null>(null);
    const joinUnanswered = signal<JoinUnanswered | null>(null);
    let staleBuildSuspected: ReturnType<typeof vi.fn>;
    let notices: ScreenNoticeService;

    beforeEach(() => {
        olderPageHere.set(false);
        shareCode.set('QK7PW3');
        joinUnanswered.set(null);
        staleBuildSuspected = vi.fn(async () => undefined);
        TestBed.configureTestingModule({
            providers: [
                { provide: PartySessionService, useValue: { olderPageHere, shareCode, joinUnanswered } },
                { provide: AppUpdateService, useValue: { staleBuildSuspected, reportWorkerFailuresTo: vi.fn() } },
                { provide: TranslationService, useValue: { instant: (key: string, params?: { code?: string }) => `${key} ${params?.code ?? ''}`.trim() } },
            ],
        });
        notices = TestBed.inject(ScreenNoticeService);
        TestBed.inject(OlderPageNoticeService).start();
        TestBed.tick();
    });

    afterEach(() => TestBed.resetTestingModule());

    it('tells the player on the new page once per party, and takes it down when the old page is gone', () => {
        expect(notices.current()).toBeNull();
        olderPageHere.set(true);
        TestBed.tick();
        expect(notices.current()?.text).toBe('story.party.join.older-page QK7PW3');
        olderPageHere.set(false);
        TestBed.tick();
        expect(notices.current()).toBeNull();
        olderPageHere.set(true);
        TestBed.tick();
        expect(notices.current()).toBeNull();
        shareCode.set('ABCDEF');
        TestBed.tick();
        expect(notices.current()?.text).toBe('story.party.join.older-page ABCDEF');
    });

    it('asks whether this page is the old one when nobody answers a join, and only then', () => {
        for (const why of ['no-signaling', 'no-route'] as const) {
            joinUnanswered.set(why);
            TestBed.tick();
        }
        expect(staleBuildSuspected).not.toHaveBeenCalled();
        joinUnanswered.set('no-peer');
        TestBed.tick();
        expect(staleBuildSuspected).toHaveBeenCalledTimes(1);
    });
});
