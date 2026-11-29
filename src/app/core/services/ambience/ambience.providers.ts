import { inject, makeEnvironmentProviders, provideAppInitializer } from '@angular/core';
import type { EnvironmentProviders } from '@angular/core';
import { AmbienceService } from './ambience.service';

/** Arms `AmbienceService` at boot: the beds follow the master and music sliders live, and every scene visit start lets the last visit's beds go. */
export function provideAmbience(): EnvironmentProviders {
    return makeEnvironmentProviders([provideAppInitializer(() => inject(AmbienceService).start())]);
}
