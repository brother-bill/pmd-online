import { Injectable, effect, inject, untracked, Injector } from '@angular/core';
import { BaseScene } from '../../../core/scenes/base/base.scene';
import { Scenes } from '../../../shared/enums/scenes';
import { WORLD_SCENES } from '../../../shared/config/scene-registry';
import { SceneService } from '../../../core/services/scene/scene.service';
import { DialogService } from '../../../core/services/dialog/dialog.service';
import { DungeonRunService } from '../../dungeon/services/dungeon-run.service';
import { DojoSessionService } from './dojo-session.service';
import { PartySessionService } from './party-session.service';

/** What this service calls on a live dungeon floor (`DungeonScene.abortSparArena`). */
interface SparArenaFloor {
    abortSparArena(): void;
}

/**
 * The live scene, when it is the dungeon and can tear a mat down. By key and
 * shape rather than `instanceof DungeonScene`: the dungeon is a lazy chunk
 * (`shell/game-scenes.ts`), and importing its class here would pull it back
 * onto the boot path.
 */
function sparArenaFloor(scene: unknown): SparArenaFloor | null {
    if (!(scene instanceof BaseScene) || scene.scene?.key !== Scenes.Dungeon) return null;
    const floor = scene as unknown as Partial<SparArenaFloor>;
    return typeof floor.abortSparArena === 'function' ? floor as SparArenaFloor : null;
}

/** Game-lifetime consumer: peers can receive a start with the lobby closed. */
@Injectable({ providedIn: 'root' })
export class SparArenaEntryService {
    private readonly dojo = inject(DojoSessionService);
    private readonly session = inject(PartySessionService);
    private readonly run = inject(DungeonRunService);
    private readonly dialogs = inject(DialogService);
    private readonly scene = inject(SceneService).currentScene;

    private started = false;
    private readonly injector = inject(Injector);

    /**
     * Start listening. Idempotent. The game host calls it once at boot
     * (`PhaserGameComponent`): building this service arms nothing.
     */
    start(): void {
        if (this.started) return;
        this.started = true;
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
                // Under the curtain before the dungeon's chunk is fetched.
                void scene.transitionToLazy(Scenes.Dungeon);
            });
        }, { injector: this.injector });
        // A start that some seat never acknowledged is called off (doc 39
        // §2.11): whoever already stands on that mat leaves it, result-free.
        effect(() => {
            const aborted = this.dojo.abortedStart();
            const floor = sparArenaFloor(this.scene());
            if (!aborted || !floor) return;
            untracked(() => {
                if (this.run.sparring()?.seed === aborted.seed) floor.abortSparArena();
            });
        }, { injector: this.injector });
    }
}
