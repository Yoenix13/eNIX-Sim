/**
 * A block stroke font for the numbers and letters painted on the ground (runway designations,
 * stand numbers), in the square style of ICAO runway numerals. Each glyph is a few polylines on
 * a unit box: x 0 (left) to 1 (right), y 0 (bottom, nearest the reader) to 1 (top).
 */
export type Polyline = [number, number][];

const GLYPHS: Record<string, Polyline[]> = {
  '0': [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]],
  '1': [[[0.55, 0], [0.55, 1], [0.2, 0.8]]],
  '2': [[[0, 1], [1, 1], [1, 0.5], [0, 0.5], [0, 0], [1, 0]]],
  '3': [[[0, 1], [1, 1], [1, 0], [0, 0]], [[0.15, 0.5], [1, 0.5]]],
  '4': [[[0.05, 1], [0, 0.4], [1, 0.4]], [[0.75, 0.75], [0.75, 0]]],
  '5': [[[1, 1], [0, 1], [0, 0.5], [1, 0.5], [1, 0], [0, 0]]],
  '6': [[[1, 1], [0, 1], [0, 0], [1, 0], [1, 0.5], [0, 0.5]]],
  '7': [[[0, 1], [1, 1], [0.4, 0]]],
  '8': [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], [[0, 0.5], [1, 0.5]]],
  '9': [[[1, 0.5], [0, 0.5], [0, 1], [1, 1], [1, 0], [0, 0]]],
  L: [[[0, 1], [0, 0], [1, 0]]],
  C: [[[1, 1], [0, 1], [0, 0], [1, 0]]],
  R: [[[0, 0], [0, 1], [1, 1], [1, 0.5], [0, 0.5]], [[0.45, 0.5], [1, 0]]],
};

export function hasGlyph(char: string): boolean {
  return char in GLYPHS;
}

/**
 * The strokes of a text as segments in a text box of the given size, meters: x across (0 at the
 * text's left edge, centered overall on 0), y up the text (0 at the bottom). Each stroke's centre
 * line is inset by half the stroke width, so the painted ink fills exactly the glyph box.
 */
export function textStrokes(
  text: string,
  charWidth: number,
  height: number,
  stroke: number,
  gap: number,
): { from: [number, number]; to: [number, number] }[] {
  const chars = [...text].filter(hasGlyph);
  const total = chars.length * charWidth + Math.max(chars.length - 1, 0) * gap;
  const segments: { from: [number, number]; to: [number, number] }[] = [];
  chars.forEach((char, i) => {
    const left = -total / 2 + i * (charWidth + gap);
    const map = ([x, y]: [number, number]): [number, number] => [
      left + stroke / 2 + x * (charWidth - stroke),
      stroke / 2 + y * (height - stroke),
    ];
    for (const line of GLYPHS[char]) {
      for (let k = 1; k < line.length; k++) segments.push({ from: map(line[k - 1]), to: map(line[k]) });
    }
  });
  return segments;
}
