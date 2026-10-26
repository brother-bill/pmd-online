import { Injectable, signal } from '@angular/core';
import { parseCoverage } from '../../../shared/lib/story-dev/story-dev-catalog';
import type { CoverageMark, CoverageState } from '../../../shared/lib/story-dev/story-dev-catalog';

/** Where the story browser keeps its reviewed ticks and notes (this browser only). */
export const STORY_DEV_COVERAGE_KEY = 'pmd.storyDev.coverage.v1';

/**
 * The story browser's review marks: one reviewed tick and a notes field per
 * cutscene, dialog or quest, kept in localStorage. Every read and write is
 * wrapped: a private window or blocked storage leaves the marks for this
 * page only, and the panel still works. They are a reviewer's notebook, not
 * game state, so they are deliberately NOT in the save, and they survive the
 * dev slot's restore.
 */
@Injectable({ providedIn: 'root' })
export class StoryDevCoverageService {
    private readonly _marks = signal<CoverageState>(this.load());
    readonly marks = this._marks.asReadonly();

    mark(id: string): CoverageMark | undefined {
        return this._marks()[id];
    }

    setReviewed(id: string, reviewed: boolean, now = new Date()): void {
        this.write(id, { reviewed, notes: this.mark(id)?.notes ?? '', at: now.toISOString() });
    }

    setNotes(id: string, notes: string, now = new Date()): void {
        this.write(id, { reviewed: this.mark(id)?.reviewed ?? false, notes, at: now.toISOString() });
    }

    private write(id: string, mark: CoverageMark): void {
        const next: Record<string, CoverageMark> = { ...this._marks() };
        if (mark.reviewed || mark.notes) next[id] = mark;
        else delete next[id];
        this._marks.set(next);
        try {
            localStorage.setItem(STORY_DEV_COVERAGE_KEY, JSON.stringify(next));
        } catch {
            /* kept for this page; storage refused it */
        }
    }

    private load(): CoverageState {
        try {
            const raw = localStorage.getItem(STORY_DEV_COVERAGE_KEY);
            return raw ? parseCoverage(JSON.parse(raw)) : {};
        } catch {
            return {};
        }
    }
}
