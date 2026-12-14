import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import type { ScenePack } from '@singularity/pmd-contracts';
import { CrashReportService } from '../../../core/services/crash-report/crash-report.service';
import { BALANCE } from '../../../shared/config/balance.config';
import { EditHistory } from '../lib/edit-history';
import { checkDraft, type EditorCheck } from '../lib/editor-check';
import { mintPackId, newScenePack } from '../lib/pack-editing';
import { gameScenePackRegistries } from '../lib/pack-registries';
import type { ScenePackRegistries } from '../lib/validate-pack';
import { loadedEnglishPack } from './english-pack';
import { PlayerStoryStore } from './player-story.store';

/**
 * Where the draft stands against the store (doc 90 §4.4, 4.1.3: said in a
 * polite live region):
 *
 * - `new`: a new story nobody has changed yet, not kept until it is (an
 *   editor opened and closed again leaves nothing on the shelf);
 * - `saved`: what is stored is what is shown;
 * - `pending`: an edit is waiting out the autosave;
 * - `saving`: a write is in flight;
 * - `blocked`: the draft breaks the contract (an empty line), so it is not
 *   written until Check's findings are fixed;
 * - `conflict`: another tab saved this story since it was opened;
 * - `full`: the store's own limit, or the device, has no room;
 * - `unavailable`: this device keeps no stories (no IndexedDB).
 */
export type SceneEditorSaveState = 'new' | 'saved' | 'pending' | 'saving' | 'blocked' | 'conflict' | 'full' | 'unavailable';

/** How opening went. */
export type SceneEditorOpen = 'opened' | 'missing' | 'unreadable' | 'unavailable';

/** A draft parked while the editor is closed to play it, and picked up when it opens again. */
export interface ParkedDraft {
    readonly pack: ScenePack;
    readonly storedHash: string | null;
    readonly saved: boolean;
    /** The outline row the cursor was on, to put it back. */
    readonly rowId: string | null;
}

/**
 * Drafts parked across the editor closing and opening (doc 90 §4.1, "Play
 * from here"): the painted stage draws on the canvas under every dialog, so
 * the editor closes to play and opens again after, on the same draft even
 * when it could not be saved yet. One per pack id, taken once.
 */
@Injectable({ providedIn: 'root' })
export class SceneEditorDrafts {
    private readonly parked = new Map<string, ParkedDraft>();

    park(draft: ParkedDraft): void {
        this.parked.set(draft.pack.id, draft);
    }

    take(packId: string): ParkedDraft | null {
        const draft = this.parked.get(packId) ?? null;
        this.parked.delete(packId);
        return draft;
    }
}

/**
 * One open scene editor's draft (doc 90 §4): the pack being edited, its
 * undo, its Check and its autosave. Provided by the editor component, so it
 * lives and dies with the dialog.
 *
 * **Autosave** (2.2.1: no timer the player has to beat) writes the draft
 * `BALANCE.playerStories.editorAutosaveMs` after the last edit, when the
 * contract accepts it. The write names the hash the editor last read or
 * wrote (`expect`), so a second tab's save is a `conflict` the player
 * settles, never silently undone.
 *
 * Nothing here touches the save: a story lives in its own store (doc 90 §8).
 */
@Injectable()
export class SceneEditorSession {
    private readonly store = inject(PlayerStoryStore);
    private readonly translate = inject(TranslateService);
    private readonly drafts = inject(SceneEditorDrafts);
    private readonly crashReports = inject(CrashReportService);

    private readonly history = new EditHistory<ScenePack>(BALANCE.playerStories.editorUndoSteps);
    private readonly registries = signal<ScenePackRegistries | null>(null);
    private readonly revision = signal(0);
    private storedHash: string | null = null;
    private savedPack: ScenePack | null = null;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private writing: Promise<void> | null = null;

    /** The draft; null until `open` has read it. */
    readonly pack = signal<ScenePack | null>(null);
    readonly saveState = signal<SceneEditorSaveState>('saved');
    /** The outline row a parked draft was left on, for the editor to put its cursor back. */
    readonly resumeRow = signal<string | null>(null);

    /** Check over the draft: the contract, then the game's validator once the English pack is in. */
    readonly check = computed<EditorCheck | null>(() => {
        const pack = this.pack();
        const registries = this.registries();
        return pack && registries ? checkDraft(pack, registries) : null;
    });

    readonly canUndo = computed(() => (this.revision(), this.history.canUndo));
    readonly canRedo = computed(() => (this.revision(), this.history.canRedo));

    constructor() {
        inject(DestroyRef, { optional: true })?.onDestroy(() => this.clearTimer());
    }

    /** Whether there are edits the store does not hold. */
    unsaved(): boolean {
        return this.pack() !== this.savedPack;
    }

    /**
     * Open the stored pack `packId`, or a new one (no id): blank, or
     * `startFrom` (a template's copy, under its own fresh id). A draft parked
     * by this editor before a play is taken back first.
     */
    async open(packId: string | null, lang: string, startFrom: ScenePack | null = null): Promise<SceneEditorOpen> {
        void loadedEnglishPack(this.translate).then(english => {
            if (english) this.registries.set(gameScenePackRegistries({ english }));
        });
        if (packId !== null) {
            const parked = this.drafts.take(packId);
            if (parked) {
                this.storedHash = parked.storedHash;
                this.pack.set(parked.pack);
                this.savedPack = parked.saved ? parked.pack : null;
                this.resumeRow.set(parked.rowId);
                if (!this.store.available) this.saveState.set('unavailable');
                else if (parked.saved) this.saveState.set(parked.storedHash === null ? 'new' : 'saved');
                else this.saveState.set('pending');
                if (!parked.saved) this.schedule();
                return 'opened';
            }
        }
        if (packId === null) {
            const pack = startFrom ?? newScenePack(mintPackId(), lang);
            this.storedHash = null;
            this.savedPack = pack;
            this.pack.set(pack);
            this.saveState.set(this.store.available ? 'new' : 'unavailable');
            return 'opened';
        }
        if (!this.store.available) return 'unavailable';
        const read = await this.store.get(packId);
        if (!read.ok) return read.reason;
        this.start(read.stored.pack, read.stored.hash);
        return 'opened';
    }

    private start(pack: ScenePack, hash: string): void {
        this.storedHash = hash;
        this.savedPack = pack;
        this.pack.set(pack);
        this.saveState.set('saved');
    }

    /**
     * Replace the draft with `edit(draft)`: one undo step, or part of the
     * last one when `group` names the same field as the edit before it.
     */
    apply(edit: (pack: ScenePack) => ScenePack | null, group: string | null = null): boolean {
        const current = this.pack();
        if (!current) return false;
        const next = edit(current);
        if (!next || next === current) return false;
        this.history.record(current, group);
        this.set(next);
        return true;
    }

    /** End a typing group, so the next edit is its own undo step. */
    seal(): void {
        this.history.seal();
    }

    undo(): boolean {
        const current = this.pack();
        const previous = current && this.history.undo(current);
        if (!previous) return false;
        this.set(previous);
        return true;
    }

    redo(): boolean {
        const current = this.pack();
        const next = current && this.history.redo(current);
        if (!next) return false;
        this.set(next);
        return true;
    }

    private set(pack: ScenePack): void {
        this.pack.set(pack);
        this.revision.update(n => n + 1);
        this.schedule();
    }

    private schedule(): void {
        if (!this.store.available) {
            this.saveState.set('unavailable');
            return;
        }
        this.clearTimer();
        if (!this.unsaved()) {
            this.saveState.set(this.storedHash === null ? 'new' : 'saved');
            return;
        }
        this.saveState.set('pending');
        this.timer = setTimeout(() => {
            this.timer = null;
            void this.saveNow().catch(this.crashReports.reportRejection('player-stories/autosave'));
        }, BALANCE.playerStories.editorAutosaveMs);
    }

    private clearTimer(): void {
        if (this.timer !== null) clearTimeout(this.timer);
        this.timer = null;
    }

    /**
     * Write the draft now, if it has changes the contract accepts (the
     * editor's close and its Play call this rather than wait for the timer).
     * `overwrite` settles a conflict in favor of this draft.
     */
    async saveNow(overwrite = false): Promise<SceneEditorSaveState> {
        this.clearTimer();
        while (this.writing) await this.writing;
        const pack = this.pack();
        if (!pack) return this.saveState();
        if (!this.store.available) {
            this.saveState.set('unavailable');
            return 'unavailable';
        }
        if (!this.unsaved()) {
            const state = this.storedHash === null ? 'new' : 'saved';
            this.saveState.set(state);
            return state;
        }
        if (this.saveState() === 'conflict' && !overwrite) return 'conflict';
        this.saveState.set('saving');
        let state = 'saving' as SceneEditorSaveState;
        this.writing = this.store
            .save(pack, overwrite ? {} : { expect: this.storedHash })
            .then(result => {
                if (result.ok) {
                    this.storedHash = result.hash;
                    this.savedPack = pack;
                    state = 'saved';
                    return;
                }
                switch (result.reason) {
                    case 'invalid':
                    case 'tooLarge':
                        state = 'blocked';
                        return;
                    case 'conflict':
                        state = 'conflict';
                        return;
                    case 'quota':
                    case 'deviceFull':
                        state = 'full';
                        return;
                    case 'unavailable':
                        state = 'unavailable';
                }
            })
            .finally(() => {
                this.writing = null;
            });
        await this.writing;
        // An edit that landed during the write is still waiting.
        if (state === 'saved' && this.unsaved()) {
            this.schedule();
            return this.saveState();
        }
        this.saveState.set(state);
        return state;
    }

    /** Settle a conflict by reading what the other tab saved, dropping this draft's edits. */
    async reloadStored(): Promise<boolean> {
        const pack = this.pack();
        if (!pack) return false;
        const read = await this.store.get(pack.id);
        if (!read.ok) return false;
        this.history.record(pack);
        this.storedHash = read.stored.hash;
        this.savedPack = read.stored.pack;
        this.pack.set(read.stored.pack);
        this.revision.update(n => n + 1);
        this.saveState.set('saved');
        return true;
    }

    /** Park the draft for the editor that opens after a play (`SceneEditorDrafts`). */
    park(rowId: string | null): void {
        const pack = this.pack();
        if (!pack) return;
        this.clearTimer();
        this.drafts.park({ pack, storedHash: this.storedHash, saved: !this.unsaved(), rowId });
    }
}
