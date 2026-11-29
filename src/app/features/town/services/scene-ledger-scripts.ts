import type { Provider } from '@angular/core';
import { SCENE_LEDGER_SCRIPTS } from '../../story/services/scene-ledger.service';
import type { SceneLedgerScripts } from '../../story/lib/scene-ledger';

/**
 * The Team Log's scene ledger reads its scripts from the story's screenplay
 * (R86), which lives in `town` because it imports every scene file. A lazy
 * chunk, built once on the first ledger read: the title screen never pays
 * for it. Provided once, in `app.config.ts`.
 */
export function provideSceneLedgerScripts(): Provider {
    let scripts: Promise<SceneLedgerScripts> | null = null;
    const load = (): Promise<SceneLedgerScripts> => {
        scripts ??= import('../lib/story-script/scene-ledger-scripts')
            .then(module => module.sceneLedgerScripts())
            .catch((error: unknown) => {
                // A failed chunk load is retried on the next read, not cached.
                scripts = null;
                throw error;
            });
        return scripts;
    };
    return { provide: SCENE_LEDGER_SCRIPTS, useValue: load };
}
