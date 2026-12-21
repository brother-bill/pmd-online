import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { FIGURE_SNAPSHOT } from './figure-snapshot';

describe('FIGURE_SNAPSHOT', () => {
    it('resolves null for every facing without the shell provider, so a caller shows the portrait', async () => {
        const snapshot = TestBed.inject(FIGURE_SNAPSHOT);
        await expect(snapshot({ species: 'Pikachu', facing: 'down' })).resolves.toBeNull();
        await expect(snapshot({ species: 'Pikachu', facing: 'left', accessories: ['straw-hat'] })).resolves.toBeNull();
    });
});
