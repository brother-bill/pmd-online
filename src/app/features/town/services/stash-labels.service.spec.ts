import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { speciesPortrait } from '../../../shared/lib/portraits/species-portrait';
import type { StashLabelRow } from '../lib/stash-labels/stash-labels';
import { StashLabelsService } from './stash-labels.service';

/** The stash panel's store: one panel at a time, one row singled out at most, and down on `hide`. */
describe('StashLabelsService', () => {
    const rows: StashLabelRow[] = [
        { key: 'story.act3.stash.label.1', portrait: speciesPortrait('Latias') },
        { key: 'story.act3.stash.label.3', portrait: null },
    ];
    const stash = () => TestBed.inject(StashLabelsService);

    it('holds nothing until a scene shows the panel, then its rows with none singled out', () => {
        const service = stash();
        expect(service.view()).toBeNull();
        service.show(rows);
        expect(service.view()).toEqual({ rows, highlight: null });
    });

    it('singles out one row of the panel up, and none for an index it does not have', () => {
        const service = stash();
        service.show(rows, 1);
        expect(service.view()?.highlight).toBe(1);
        service.highlight(0);
        expect(service.view()?.highlight).toBe(0);
        service.highlight(2);
        expect(service.view()?.highlight).toBeNull();
        service.highlight(-1);
        expect(service.view()?.highlight).toBeNull();
        service.highlight(null);
        expect(service.view()?.highlight).toBeNull();
    });

    it('does not put a panel up by singling out a row', () => {
        const service = stash();
        service.highlight(0);
        expect(service.view()).toBeNull();
    });

    it('replaces the panel in place on a second show, and takes it down on hide', () => {
        const service = stash();
        service.show(rows, 0);
        const next = rows.slice(1);
        service.show(next);
        expect(service.view()).toEqual({ rows: next, highlight: null });
        service.hide();
        expect(service.view()).toBeNull();
    });
});
