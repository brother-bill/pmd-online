import { Injectable } from '@angular/core';
import { BehaviorSubject, finalize } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';

@Injectable({ providedIn: 'root' })
export class TranslationInitService {
    private _loaded = new BehaviorSubject<boolean>(false);
    public readonly loaded$ = this._loaded.asObservable();

    constructor(private transloco: TranslocoService) {}

    loadDefaultTranslation(): void {
        this.transloco
            .load('en')
            .pipe(
                finalize(() => {
                    // let app boot regardless of failure
                    this._loaded.next(true);
                }),
            )
            .subscribe();
    }
}
