// Chart geometry for the Headroom page.

/** SVG polyline points for percentages on a 100 x 100 box, oldest on the left. */
export function points(values: number[]): string {
  const last = values.length - 1
  return values
    .map((value, i) => {
      const x = last > 0 ? (i / last) * 100 : 100
      const y = 100 - Math.min(100, Math.max(0, value))
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')
}
