import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HUD_ANNOUNCE_INTERVAL_MS, HUD_ANNOUNCE_QUEUE_MAX, HudAnnouncerService } from './hud-announcer.service';

/**
 * The HUD's one screen-reader voice (doc 69 §6.1, ticket H7): rate-limited,
 * a burst of ordinary messages coalesced to its newest, urgent ones queued
 * and never dropped below the cap (§12 risk 5: live-region noise).
 */
describe('HudAnnouncerService (doc 69 §6.1, H7)', () => {
    let announcer: HudAnnouncerService;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date('2026-11-03T12:00:00Z'));
        TestBed.configureTestingModule({});
        announcer = TestBed.inject(HudAnnouncerService);
    });

    afterEach(() => {
        TestBed.resetTestingModule();
        vi.useRealTimers();
    });

    it('speaks the first message at once', () => {
        announcer.announce('Bulbasaur is down');
        expect(announcer.message()).toBe('Bulbasaur is down');
    });

    it('coalesces a burst: only the newest ordinary message is spoken next', () => {
        announcer.announce('one');
        announcer.announce('two');
        announcer.announce('three');
        expect(announcer.message()).toBe('one');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        expect(announcer.message()).toBe('three');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS * 3);
        expect(announcer.message()).toBe('three');
    });

    it('queues urgent messages ahead of a coalesced one, one per gap', () => {
        announcer.announce('first');
        announcer.announce('ordinary');
        announcer.announce('A is down', { urgent: true });
        announcer.announce('B is down', { urgent: true });
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        expect(announcer.message()).toBe('A is down');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        expect(announcer.message()).toBe('B is down');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        expect(announcer.message()).toBe('ordinary');
    });

    it('caps the urgent queue, the oldest giving way', () => {
        announcer.announce('first');
        for (let i = 0; i < HUD_ANNOUNCE_QUEUE_MAX + 2; i++) announcer.announce(`u${i}`, { urgent: true });
        const spoken: string[] = [];
        for (let i = 0; i < HUD_ANNOUNCE_QUEUE_MAX + 2; i++) {
            vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
            spoken.push(announcer.message().trim());
        }
        expect(spoken.slice(0, HUD_ANNOUNCE_QUEUE_MAX)).toEqual(['u2', 'u3', 'u4', 'u5']);
    });

    it('makes a repeated message a change, so it is spoken again', () => {
        announcer.announce('Low HP');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS);
        announcer.announce('Low HP');
        expect(announcer.message()).not.toBe('Low HP');
        expect(announcer.message().trim()).toBe('Low HP');
    });

    it('ignores blank text and forgets everything on clear', () => {
        announcer.announce('   ');
        expect(announcer.message()).toBe('');
        announcer.announce('one');
        announcer.announce('two');
        announcer.clear();
        expect(announcer.message()).toBe('');
        vi.advanceTimersByTime(HUD_ANNOUNCE_INTERVAL_MS * 2);
        expect(announcer.message()).toBe('');
    });
});
