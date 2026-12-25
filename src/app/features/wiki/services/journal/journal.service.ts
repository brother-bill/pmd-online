import { DestroyRef, Injectable, InjectionToken, Injector, effect, inject } from '@angular/core';
import type { Provider } from '@angular/core';
import { TranslationService } from '@singularity/ngx-utils';
import { firstValueFrom } from 'rxjs';
import { HANDBOOK, type Handbook } from '../../../../core/services/handbook/handbook';
import { DialogService } from '../../../../core/services/dialog/dialog.service';
import { SceneService } from '../../../../core/services/scene/scene.service';
import { moveFragment } from '../../move-list/move-link';

import type * as JournalDialogModule from '../../ui/dialog/journal-dialog/journal-dialog.component';

type JournalModule = typeof JournalDialogModule;
/** Lazy boundary, injectable so a pending chunk can be exercised without a browser. */
export const JOURNAL_DIALOG_LOADER = new InjectionToken<() => Promise<JournalModule>>('Journal dialog loader', {
    providedIn: 'root',
    factory: () => () => import('../../ui/dialog/journal-dialog/journal-dialog.component'),
});
interface JournalOpening { retired: boolean; promise?: Promise<void>; }

/** The scene-callable handbook door; reading never navigates away from play. */
@Injectable({ providedIn: 'root' })
export class JournalService implements Handbook {
    private readonly translation = inject(TranslationService);
    private readonly dialogs = inject(DialogService);
    private readonly scenes = inject(SceneService);
    private readonly destroyRef = inject(DestroyRef);
    private readonly injector = inject(Injector);
    private readonly load = inject(JOURNAL_DIALOG_LOADER);
    private opening?: JournalOpening;

    /** Canonical wiki section ID, e.g. multiplayer, battle, floors or recruitment, or a move's address, `moves?move=flamethrower`. */
    openJournal(section = 'wiki-title'): Promise<void> {
        if (this.opening?.promise && !this.opening.retired) return this.opening.promise;
        const opening: JournalOpening = { retired: false };
        this.opening = opening;
        const promise = this.openOwned(section, opening);
        opening.promise = promise;
        void promise.finally(() => {
            if (this.opening === opening) this.opening = undefined;
        }).catch(() => undefined);
        return promise;
    }

    /** The move list drops everything but letters and digits from the name it is handed, as it does from a typed address. */
    openMove(move: string): Promise<void> {
        return this.openJournal(moveFragment(encodeURIComponent(move)));
    }

    private async openOwned(section: string, opening: JournalOpening): Promise<void> {
        const owner = this.scenes.getCurrentScene();
        if (!owner) return;
        const events = owner.events;
        let close: (() => void) | undefined;
        let release = (): void => undefined;
        const retire = (): void => {
            if (opening.retired) return;
            opening.retired = true;
            if (this.opening === opening) this.opening = undefined;
            release();
            close?.();
        };
        const releaseDestroy = this.destroyRef.onDestroy(retire);
        events.on('shutdown', retire);
        events.on('destroy', retire);
        const sceneChanges = effect(() => {
            if (this.scenes.currentScene() !== owner) retire();
        }, { injector: this.injector, manualCleanup: true });
        release = () => {
            sceneChanges.destroy();
            events.off('shutdown', retire);
            events.off('destroy', retire);
            releaseDestroy();
        };
        try {
            // Keep the handbook's tables out of the game/menu startup chunk.
            const { JournalDialogComponent } = await this.load();
            if (opening.retired || this.scenes.getCurrentScene() !== owner) return;
            const ref = this.dialogs.open(JournalDialogComponent, {
                data: { section },
                autoFocus: '[data-pmd-frame-close]',
                ariaLabel: this.translation.instant('story.journal.title'),
            }, { scaled: false });
            close = () => {
                // A retired visit must not focus its removed controls over a new scene.
                ref.config.restoreFocus = false;
                ref.close();
            };
            await firstValueFrom(ref.closed);
        } finally { release(); }
    }
}

/** The handbook is this service. Provided once, in `app.config.ts`. */
export function provideHandbook(): Provider {
    return { provide: HANDBOOK, useExisting: JournalService };
}
