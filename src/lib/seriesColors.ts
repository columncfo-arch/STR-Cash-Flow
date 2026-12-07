/**
 * Colours for telling properties apart on a chart.
 *
 * Assigned in a fixed order and never cycled, so a colour belongs to a property
 * rather than to its position: hiding one unit does not repaint the others, and
 * the same unit is the same colour on every chart.
 *
 * The order is validated for colour-vision deficiency on a white surface —
 * worst adjacent pair ΔE 11.8 against a target of 8 — which is what makes a
 * stack of them readable. Several sit below 3:1 contrast on white, so every
 * chart using them names each series in a legend and in the tooltip rather than
 * relying on the colour alone.
 */
export const SERIES_COLORS = [
  '#257de0', // blue
  '#f47230', // orange
  '#00b894', // aqua
  '#f2a600', // yellow
  '#ee7fac', // magenta
  '#008a17', // green
  '#6a4ce2', // violet
  '#ec4647', // red
] as const;

/** Past the eighth, properties are summed into one grey series rather than
 *  given a ninth hue nothing could tell from the first eight. */
export const OTHER_COLOR = '#94a3b8';

export const MAX_SERIES = SERIES_COLORS.length;

export function seriesColor(index: number): string {
  return index < MAX_SERIES ? SERIES_COLORS[index] : OTHER_COLOR;
}
