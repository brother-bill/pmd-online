import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';

@Injectable({
    providedIn: 'root',
})
export class SceneService implements OnDestroy {
    private readonly scene$$ = new BehaviorSubject<Phaser.Scene | undefined>(
        undefined,
    );

    setCurrentScene(scene: Phaser.Scene | undefined) {
        this.scene$$.next(scene);
    }

    getCurrentScene(): Phaser.Scene | undefined {
        return this.scene$$.value;
    }

    getSceneChanges(): Observable<Phaser.Scene | undefined> {
        return this.scene$$.asObservable();
    }

    ngOnDestroy(): void {
        this.scene$$.complete();
    }
}
