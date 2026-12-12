import { describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { MoveRestoreRequestService } from './move-restore-request.service';

/** The move wheel's ask for a restore page, held until the wheel lets go (#6373 part 2). */
describe('MoveRestoreRequestService', () => {
    it('holds nothing until asked', () => {
        const requests = TestBed.inject(MoveRestoreRequestService);
        expect(requests.requested()).toBeNull();
        expect(requests.take()).toBeNull();
    });

    it('holds the last move asked for, and taking it clears it', () => {
        const requests = TestBed.inject(MoveRestoreRequestService);
        requests.request('Ember');
        requests.request('Tackle');
        expect(requests.requested()).toBe('Tackle');
        expect(requests.take()).toBe('Tackle');
        expect(requests.requested()).toBeNull();
        expect(requests.take()).toBeNull();
    });

    it('is one service for the whole app (the wheel and the overlay share it)', () => {
        expect(TestBed.inject(MoveRestoreRequestService)).toBe(TestBed.inject(MoveRestoreRequestService));
    });
});
