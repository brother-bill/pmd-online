import { Injectable, OnDestroy } from '@angular/core';
import Phaser from 'phaser';
import { AppEvents, EventBus } from '../../../shared/events';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
    providedIn: 'root',
})
export class SceneService implements OnDestroy {
    private readonly scene$$ = new BehaviorSubject<Phaser.Scene | undefined>(
        undefined,
    );

    constructor() {}

    startListening() {
        EventBus.on(AppEvents.CURRENT_SCENE_READY, this.onSceneReady);
    }

    stopListening() {
        EventBus.off(AppEvents.CURRENT_SCENE_READY, this.onSceneReady);
    }

    getCurrentScene(): Phaser.Scene | undefined {
        return this.scene$$.value;
    }

    getSceneChanges(): Observable<Phaser.Scene | undefined> {
        return this.scene$$.asObservable();
    }

    ngOnDestroy(): void {
        EventBus.off(AppEvents.CURRENT_SCENE_READY, this.onSceneReady);
        this.scene$$.complete();
    }

    private onSceneReady = (scene: Phaser.Scene): void => {
        this.scene$$.next(scene);
    };
}
