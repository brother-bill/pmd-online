import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import type { Observable } from 'rxjs';
import type { EntityAction } from '../../../shared/lib/dungeon/turn-system';

@Injectable({ providedIn: 'root' })
export class DungeonActionService {
    private readonly pendingAction$ = new Subject<EntityAction>();

    submitAction(action: EntityAction): void {
        this.pendingAction$.next(action);
    }

    get actions$(): Observable<EntityAction> {
        return this.pendingAction$.asObservable();
    }
}
