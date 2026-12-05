/**
 * eNIX International (ENXI), the home airport of eNIX Island: runways 09/27 (3,000 m) and 14/32
 * (1,800 m), taxiways A and B, the main apron with eleven stands, on the island's airport plateau
 * (flat at 656 ft). The layout itself is data: `airports/enxi.json`.
 */
import data from './airports/enxi.json';
import { toAirport, type AirportFile } from './airportLayout';

// JSON imports widen tuples to arrays; the file's shape is checked in `airportLayout.test.ts`.
export const ENXI_FILE = data as unknown as AirportFile;
export const ENXI = toAirport(ENXI_FILE);

/** Every airport drawn on eNIX Island (more come with the next airfields). */
export const ISLAND_AIRPORTS: readonly AirportFile[] = [ENXI_FILE];
