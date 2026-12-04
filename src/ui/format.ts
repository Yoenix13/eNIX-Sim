/** Unit conversion and number formatting for the HUD. Physics is SI; pilots read knots and feet. */

export const MS_TO_KT = 1 / 0.514444;
export const M_TO_FT = 1 / 0.3048;
export const MS_TO_FPM = M_TO_FT * 60;

const thousands = new Intl.NumberFormat('en-US');

export const knots = (ms: number): string => String(Math.max(0, Math.round(ms * MS_TO_KT)));

/** Altitude to the nearest 10 ft, so the last digit does not flicker. */
export const feet = (m: number): string => thousands.format(Math.round((m * M_TO_FT) / 10) * 10);

/** Heading as three digits, 360 instead of 000 like on a real compass. */
export function headingDeg(rad: number): string {
  let deg = Math.round(((rad * 180) / Math.PI) % 360);
  if (deg <= 0) deg += 360;
  return String(deg).padStart(3, '0');
}

/** Vertical speed to the nearest 10 ft/min, with a sign. */
export function fpm(ms: number): string {
  const v = Math.round((ms * MS_TO_FPM) / 10) * 10;
  if (v === 0) return '0';
  return `${v > 0 ? '+' : '−'}${thousands.format(Math.abs(v))}`;
}

export const percent = (fraction: number): string => String(Math.round(fraction * 100));

/** Trim wheel position, like the pointer beside a 172's trim wheel: "T/O", "UP 25" (% of travel), "DN 10". */
export function trimSetting(trim: number): { value: string; sub: string } {
  const pct = Math.round(Math.abs(trim) * 100);
  if (pct < 3) return { value: 'T/O', sub: 'takeoff mark' };
  return trim > 0 ? { value: `UP ${pct}`, sub: 'nose up' } : { value: `DN ${pct}`, sub: 'nose down' };
}
