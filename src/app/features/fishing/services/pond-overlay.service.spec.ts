import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { stubMediaElementPlayback } from '../../../../testing/fake-audio-context';
import { AmbienceService } from '../../../core/services/ambience/ambience.service';
import { MusicService } from '../../../core/services/music/music.service';
import { AMBIENCE_BGM, SOUTH_BGM } from '../../../shared/config/music-registry';
import { PondOverlayService } from './pond-overlay.service';

describe('PondOverlayService', () => {
    // The lake's loop and its track really play: jsdom cannot.
    let restoreMedia: () => void;
    beforeEach(() => (restoreMedia = stubMediaElementPlayback()));
    afterEach(() => {
        TestBed.resetTestingModule();
        restoreMedia();
    });

    function service(): PondOverlayService {
        TestBed.configureTestingModule({});
        return TestBed.inject(PondOverlayService);
    }

    it('open() resolves only once the pond has been closed', async () => {
        const pond = service();
        let closed = false;
        const opened = pond.open().then(() => (closed = true));
        expect(pond.isOpen()).toBe(true);
        await Promise.resolve();
        expect(closed).toBe(false);
        await pond.close();
        await opened;
        expect(closed).toBe(true);
        expect(pond.isOpen()).toBe(false);
    });

    it('close() waits for a mounted overlay to go — its lake wakes Phaser on the way out', async () => {
        const pond = service();
        const opened = pond.open();
        const detach = pond.attach();
        let closeSettled = false;
        let openSettled = false;
        void opened.then(() => (openSettled = true));
        const closing = pond.close().then(() => (closeSettled = true));
        await Promise.resolve();
        await Promise.resolve();
        expect(pond.isOpen()).toBe(false);
        expect(closeSettled).toBe(false);
        expect(openSettled).toBe(false);
        detach();
        await closing;
        await opened;
        expect(openSettled).toBe(true);
    });

    it('closing a pond that is not up resolves at once', async () => {
        const pond = service();
        await expect(pond.close()).resolves.toBeUndefined();
    });

    it('the lake bed is claimed while the pond is up, and let go when it closes (R21 point 33)', async () => {
        const pond = service();
        const ambience = TestBed.inject(AmbienceService);
        const opened = pond.open();
        expect(ambience.isClaimed('pond-lake')).toBe(true);
        await pond.close();
        await opened;
        expect(ambience.isClaimed('pond-lake')).toBe(false);
    });

    it('the lake\'s ambience track is the pond\'s music while it is up, and the Landing\'s comes back after (owner 2026-11-28)', async () => {
        const pond = service();
        const music = TestBed.inject(MusicService);
        void music.play(SOUTH_BGM);
        const opened = pond.open();
        expect(music.current()).toBe(AMBIENCE_BGM.pondLake);
        await pond.close();
        await opened;
        expect(music.current()).toBe(SOUTH_BGM);
    });
});
