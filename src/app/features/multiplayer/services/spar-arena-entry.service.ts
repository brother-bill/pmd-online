import { Injectable, effect, inject, untracked } from '@angular/core';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { DungeonScene } from '../../../core/scenes/dungeon/dungeon.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { WORLD_SCENES } from '../../../shared/config/scene-registry';
import { SceneService } from '../../../core/services/scene/scene.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../../core/services/dungeon-run/dungeon-run.service';
import { DojoSessionService } from './dojo-session.service';
import { PartySessionService } from './party-session.service';

/** Game-lifetime consumer: peers can receive a start with the lobby closed. */
@Injectable({ providedIn: 'root' })
export class SparArenaEntryService {
    private readonly dojo = inject(DojoSessionService);
    private readonly session = inject(PartySessionService);
    private readonly run = inject(DungeonRunService);
    private readonly dialogs = inject(DialogService);
    private readonly scene = inject(SceneService).currentScene;

    constructor() {
        this.dojo.listen();
        effect(() => {
            if (!this.dojo.pendingStart()) return;
            const scene = this.scene();
            if (!(scene instanceof BaseScene)) return;
            const active = this.session.isActive();
            untracked(() => {
                const payload = this.dojo.consumePendingStart();
                // A start must not replace an expedition or survive a party
                // exit, and is entered only with the fighters it froze: a
                // start our book refused or could not back has none (doc 62
                // §10.5), so it never reaches the mat.
                if (
                    !payload || !active || !WORLD_SCENES.includes(scene.scene.key) ||
                    scene.scene.key === Scenes.Dungeon || this.run.isActive() ||
                    this.dojo.frozenFighters(payload.seed) === null
                ) return;
                this.run.startSparring(payload);
                this.dialogs.closeAll();
                void scene.transitionTo(Scenes.Dungeon, DungeonScene);
            });
        });
        // A start that some seat never acknowledged is called off (doc 39
        // §2.11): whoever already stands on that mat leaves it, result-free.
        effect(() => {
            const aborted = this.dojo.abortedStart();
            const scene = this.scene();
            if (!aborted || !(scene instanceof DungeonScene)) return;
            untracked(() => {
                if (this.run.sparring()?.seed === aborted.seed) scene.abortSparArena();
            });
        });
    }
}
