import { describe, expect, it } from 'vitest';
import { requestedFlightModel } from './createFlightModel';
import { browserLocation } from './jsbsim/module';

describe('requestedFlightModel', () => {
  it('defaults to JSBSim and honours ?fm=simple', () => {
    expect(requestedFlightModel('')).toBe('jsbsim');
    expect(requestedFlightModel('?fm=simple')).toBe('simple');
    expect(requestedFlightModel('?fm=other')).toBe('jsbsim');
  });
});

describe('browserLocation', () => {
  it('builds full URLs next to the page', () => {
    expect(browserLocation('https://enix.example/?fm=jsbsim')).toEqual({
      moduleUrl: 'https://enix.example/jsbsim/jsbsim.mjs',
      assetDir: 'https://enix.example/jsbsim/',
    });
  });
});
