/**
 * Every airport of eNIX Island: eNIX International (ENXI, `enxi.ts`), the grass strip eNIX Hills
 * (ENXH) in a hollow of the hills 9 km north-east, and eNIX Altiport (ENXM) on the mountain's
 * west flank, whose 600 m runway climbs at 10 %. Their layouts are data in `airports/`; their
 * ground is graded by the island generator (`ISLAND.airfields`).
 */
import type { Airport } from '../airports';
import enxhData from './airports/enxh.json';
import enxmData from './airports/enxm.json';
import { toAirport, type AirportFile } from './airportLayout';
import { ENXI, ENXI_FILE } from './enxi';

// JSON imports widen tuples to arrays; the files' shape is checked in `islandAirports.test.ts`.
export const ENXH_FILE = enxhData as unknown as AirportFile;
export const ENXM_FILE = enxmData as unknown as AirportFile;

/** Every airport drawn on eNIX Island, the home airport first. */
export const ISLAND_AIRPORTS: readonly AirportFile[] = [ENXI_FILE, ENXH_FILE, ENXM_FILE];

/** The same airports for the simulator (latitude, longitude, runways by end, stands, tower). */
export const ISLAND_AIRPORT_LIST: readonly Airport[] = [ENXI, toAirport(ENXH_FILE), toAirport(ENXM_FILE)];
