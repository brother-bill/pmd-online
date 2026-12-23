import { Injectable, signal } from '@angular/core';
import type { LogLine } from '../../../shared/lib/log-line/log-line';

/**
 * The party's latest word to a player who is choosing a move (doc 97 §5.2),
 * for the dialog they are choosing in. The chat has the same line, but it is
 * behind that dialog, and out of a screen reader's reach while it is open.
 */
@Injectable({ providedIn: 'root' })
export class MoveWaitNoticeService {
    private readonly _line = signal<LogLine | null>(null);
    /** Null while nobody is waiting for us. */
    readonly line = this._line.asReadonly();

    show(line: LogLine | null): void {
        this._line.set(line);
    }
}
