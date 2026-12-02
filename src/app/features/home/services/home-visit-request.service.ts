import { Injectable, inject } from '@angular/core';
import { FRIENDS } from '../../../shared/config/balance.config';
import { SceneService } from '../../../core/services/scene/scene.service';
import { sceneHasHubMenu } from '../../../shared/config/scene-registry';
import { Scenes } from '../../../shared/enums/scenes';
import type { VisitTarget } from './home-visit.store';

/** The slice of a live scene a walk home needs (`BaseScene.transitionTo`). */
interface LeavingScene {
    scene?: { key?: string };
    transitionTo?: (key: Scenes, data?: object) => Promise<void>;
}

/**
 * A home visit asked for from wherever the player stands (the Escape menu's
 * Friends list, owner 2026-12-02), not from the road sign.
 *
 * A visit is the camp's to begin (`PlotScene.beginVisit`: a knock, a fade, a
 * scene restart onto the host's ground), so:
 *
 * - standing on the camp, the camp has registered its door here
 *   (`setDoor`) and the visit begins in place, as the road sign's does;
 * - anywhere else in town (the square, a district, the house's room), the
 *   visit is OWED: the player walks home (`transitionTo(Scenes.Plot)`), and
 *   the camp takes it (`takeOwed`) once its walker and sign are standing.
 *   An owed visit lives `FRIENDS.menuVisitTtlMs`, so a walk home that never
 *   arrived cannot spring it on a later, unrelated arrival.
 */
@Injectable({ providedIn: 'root' })
export class HomeVisitRequestService {
    private readonly scenes = inject(SceneService);
    private door: ((target: VisitTarget) => Promise<void>) | null = null;
    private owed: { target: VisitTarget; at: number } | null = null;

    /**
     * The camp's way to begin a visit where it stands. Identity-checked on
     * release: a Phaser handoff creates the next scene before it shuts the
     * last one down (`HubMenuService.setSceneGate` says why).
     */
    setDoor(door: (target: VisitTarget) => Promise<void>): () => void {
        this.door = door;
        return () => {
            if (this.door === door) this.door = null;
        };
    }

    /** Visit `target`: in place on the camp, else by walking home first. */
    async request(target: VisitTarget): Promise<void> {
        if (this.door) {
            this.owed = null;
            await this.door(target);
            return;
        }
        const scene = this.scenes.getCurrentScene() as LeavingScene | undefined;
        // Only from a town scene: the menu exists nowhere else, and a
        // dungeon floor or the title is not a place to walk home from.
        if (!scene?.transitionTo || !sceneHasHubMenu(scene.scene?.key)) return;
        this.owed = { target, at: Date.now() };
        await scene.transitionTo(Scenes.Plot);
    }

    /** The visit a walk home owes the camp, once; null when none, or too old. */
    takeOwed(): VisitTarget | null {
        const owed = this.owed;
        this.owed = null;
        if (!owed || Date.now() - owed.at > FRIENDS.menuVisitTtlMs) return null;
        return owed.target;
    }
}
