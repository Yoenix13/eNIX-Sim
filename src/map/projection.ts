/**
 * A flat map around an origin: east and north in meters from it, the same simple projection the
 * Virtual world is built on (`island/airportLayout.ts`: `mapToGeo`), so on eNIX Island map meters
 * are exactly the island's own. Good to a few meters over the 60 km of the island; around a
 * real airport it is a local chart, fine for the few hundred kilometers a 172 flies.
 */
const DEG = Math.PI / 180;
const EARTH_RADIUS = 6_371_000;

export interface MapPoint {
  e: number;
  n: number;
}

export class MapProjection {
  private readonly cosLat: number;

  constructor(
    /** Origin, degrees. */
    readonly originLatitude: number,
    readonly originLongitude: number,
  ) {
    this.cosLat = Math.cos(originLatitude * DEG);
  }

  /** Degrees → map meters. */
  toMap(latitudeDeg: number, longitudeDeg: number): MapPoint {
    return {
      e: (longitudeDeg - this.originLongitude) * DEG * EARTH_RADIUS * this.cosLat,
      n: (latitudeDeg - this.originLatitude) * DEG * EARTH_RADIUS,
    };
  }

  /** Map meters → degrees. */
  toGeo({ e, n }: MapPoint): { latitude: number; longitude: number } {
    return {
      latitude: this.originLatitude + n / EARTH_RADIUS / DEG,
      longitude: this.originLongitude + e / (EARTH_RADIUS * this.cosLat) / DEG,
    };
  }
}
