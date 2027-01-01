/** Last row starting at or above y, clamped to the first row in the top margin.
 * Read the ordered children directly so scroll handlers never need to walk
 * rendered Markdown, diagrams or PDF text layers to collect their containers. */
export function rowAtY(rows: ArrayLike<Element>, y: number) {
  let low = 0, high = rows.length - 1;
  if (high < 0) return -1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (rows[mid].getBoundingClientRect().top <= y) low = mid;
    else high = mid - 1;
  }
  return low;
}
