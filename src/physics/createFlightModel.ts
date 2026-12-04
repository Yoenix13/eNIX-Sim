import { JSBSimFlightModel } from './jsbsim/JSBSimFlightModel';
import type { JSBSimLocation } from './jsbsim/module';
import { SimpleFlightModel } from './SimpleFlightModel';
import type { FlightModel } from './types';

export type FlightModelKind = 'jsbsim' | 'simple';

export interface LoadedFlightModel {
  model: FlightModel;
  kind: FlightModelKind;
  /** Set when JSBSim was asked for but could not start, so the simple model is used instead. */
  fallbackReason: string | null;
}

/** Which model to use: JSBSim, unless the page URL says `?fm=simple`. */
export function requestedFlightModel(search: string): FlightModelKind {
  return new URLSearchParams(search).get('fm') === 'simple' ? 'simple' : 'jsbsim';
}

/**
 * Creates the flight model. JSBSim needs a download (≈ 0.5 MB compressed) and can fail,
 * for example on a very old browser; the sim then still flies with the simple model.
 */
export async function createFlightModel(kind: FlightModelKind, jsbsim: JSBSimLocation): Promise<LoadedFlightModel> {
  if (kind === 'simple') return { model: new SimpleFlightModel(), kind, fallbackReason: null };
  try {
    return { model: await JSBSimFlightModel.create(jsbsim), kind: 'jsbsim', fallbackReason: null };
  } catch (err) {
    console.error('JSBSim failed to start, using the simple flight model', err);
    const reason = err instanceof Error ? err.message : String(err);
    return { model: new SimpleFlightModel(), kind: 'simple', fallbackReason: reason };
  }
}
