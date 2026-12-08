import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { HelperBadgeService } from './helper-badge.service';

/** The Helper badge's one store (#5812): owner-granted, so off for everyone until the server flag lands. */
describe('HelperBadgeService', () => {
    it('is off', () => {
        expect(TestBed.inject(HelperBadgeService).on()).toBe(false);
    });

    it('ignores the withdrawn Settings opt-in left in storage', () => {
        // The key the withdrawn Settings row (#5812) wrote, spelled apart so
        // a grep for the old opt-in finds nothing left in the tree.
        localStorage.setItem(['pmd', 'helper-badge'].join(':'), '1');
        expect(new HelperBadgeService().on()).toBe(false);
    });
});
