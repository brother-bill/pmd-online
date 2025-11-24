import { Injector, inject } from '@angular/core';
import { Injectable, runInInjectionContext } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class InjectableService {
    private injector = inject(Injector);

    createInjectableClass<T>(ServiceClass: new (...args: any[]) => T, args: any[] = []): T {
        return runInInjectionContext(this.injector, () => {
            return new ServiceClass(...args);
        });
    }
}
