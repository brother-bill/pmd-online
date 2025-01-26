import { Injectable } from '@angular/core';
import { BehaviorSubject, finalize } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';

import { DEFAULT_LANG } from '@shared/config/translation.config';

@Injectable({ providedIn: 'root' })
export class TranslationInitService {
    private _loaded = new BehaviorSubject<boolean>(false);
    public readonly loaded$ = this._loaded.asObservable();

    constructor(private transloco: TranslocoService) {}

    // Force load the default translation
    loadDefaultTranslation(): void {
        this.transloco
            .load(DEFAULT_LANG)
            .pipe(
                finalize(() => {
                    // let app boot regardless of failure
                    this._loaded.next(true);
                }),
            )
            .subscribe();
    }
}
