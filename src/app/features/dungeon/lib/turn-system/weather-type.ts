// A leaf: the weather union alone, so weather-rules and strike-inputs can
// name it without importing the turn store (a type-import cycle).

/**
 * The eight EoS skies, minus Clear (which is `weather: null`). Cloudy and
 * Snow joined the union with doc 17: Cloudy weakens every non-Normal move,
 * Snow chips like Hail. They are NOT aliases of anything already here —
 * see `weather-rules.ts` for why Snow is not folded into Hail.
 */
export type WeatherType =
    | 'sunny'
    | 'rain'
    | 'sandstorm'
    | 'hail'
    | 'snow'
    | 'cloudy'
    | 'fog';
