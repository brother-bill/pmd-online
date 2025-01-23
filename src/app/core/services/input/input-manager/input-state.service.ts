import { Injectable } from '@angular/core';
import {
    BehaviorSubject,
    distinctUntilChanged,
    Observable,
    Subject,
} from 'rxjs';
import { AnalogState, ButtonEvent } from './types';

@Injectable({ providedIn: 'root' })
export class InputStateService {
    private analogState$ = new BehaviorSubject<AnalogState>({
        leftStick: { x: 0, y: 0 },
        rightStick: { x: 0, y: 0 },
        triggers: { left: 0, right: 0 },
    });
    private buttonEvents$ = new Subject<ButtonEvent>();
    private inputLock = false;

    getAnalogState(): Observable<AnalogState> {
        return this.analogState$.pipe(
            distinctUntilChanged(
                (prev, curr) => JSON.stringify(prev) === JSON.stringify(curr),
            ),
        );
    }

    getButtonEvents(): Observable<ButtonEvent> {
        return this.buttonEvents$;
    }

    updateAnalogState(state: AnalogState) {
        this.analogState$.next(state);
    }

    emitButtonEvent(event: ButtonEvent) {
        if (event.type === 'down' && this.inputLock) return;
        this.buttonEvents$.next(event);
        this.inputLock = event.type === 'down';
    }

    releaseInputLock() {
        this.inputLock = false;
    }
}
