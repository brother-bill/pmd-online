/** Node id → the garden day key it was last taken on. One terrain's stamps. */
export type PickupStamps = Readonly<Record<string, string>>;

/** `home.pickups` as stored: terrain id → that terrain's stamps. */
export type PmdPickupsRecord = Readonly<Record<string, PickupStamps>>;
