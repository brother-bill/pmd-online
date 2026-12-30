import { signal, type Provider } from '@angular/core';
import { ACCOUNT_RESTRICTION, type AccountRestriction } from '../app/core/services/online/account-restriction';

/** `ACCOUNT_RESTRICTION` under a spec's hand: open until `on` is set, and every `explain()` counted. */
export class FakeAccountRestriction implements AccountRestriction {
    readonly on = signal(false);
    explained = 0;

    readonly restricted = (): boolean => this.on();

    explain(): void {
        this.explained++;
    }

    provider(): Provider {
        return { provide: ACCOUNT_RESTRICTION, useValue: this };
    }
}
