import { Injectable, Injector, runInInjectionContext } from '@angular/core';

@Injectable({
    providedIn: 'root',
})
export class InjectableService {
    constructor(private injector: Injector) {}

    createInjectableClass<T>(
        ServiceClass: new (...args: any[]) => T,
        args: any[] = [],
    ): T {
        return runInInjectionContext(this.injector, () => {
            return new ServiceClass(...args);
        });
    }
}
