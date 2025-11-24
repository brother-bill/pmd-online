import type { OnDestroy } from '@angular/core';
import { Injectable } from '@angular/core';
import type { Observable } from 'rxjs';
import { BehaviorSubject } from 'rxjs';
import type { Scene } from 'phaser';

@Injectable({
    providedIn: 'root',
})
export class SceneService implements OnDestroy {
    private readonly scene$$ = new BehaviorSubject<Scene | undefined>(undefined);

    constructor() {}

    setCurrentScene(scene: Scene | undefined) {
        this.scene$$.next(scene);
    }

    getCurrentScene(): Scene | undefined {
        return this.scene$$.value;
    }

    getSceneChanges(): Observable<Scene | undefined> {
        return this.scene$$.asObservable();
    }

    ngOnDestroy(): void {
        this.scene$$.complete();
    }
}
