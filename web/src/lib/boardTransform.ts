/** Port of Mojian Android's TransformGestureArbiter. Pointer coordinates are
 * CSS pixels (Android's default touch slop is 8 dp). */
type XY = { x: number; y: number };
function sample(a: XY, b: XY) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
}

export function boardTransform(a: XY, b: XY, panSlop = 8) {
  const initial = sample(a, b), scaleSlop = 2 * panSlop;
  let previous = initial, mode: 'undecided' | 'pan' | 'scale' = 'undecided';
  return (a: XY, b: XY, allowScale: boolean) => {
    const focus = sample(a, b);
    const pinch = Math.abs(focus.span - initial.span) / scaleSlop;
    const scaleReady = allowScale && pinch >= 1;
    if (mode === 'undecided') {
      const pan = Math.hypot(focus.x - initial.x, focus.y - initial.y) / panSlop;
      if (pan < 1 && !scaleReady) return;
      mode = scaleReady && pinch > pan ? 'scale' : 'pan';
      previous = focus;
      return;
    }
    // When promoting pan to scale, discard the span change which triggered
    // promotion. Only subsequent changes zoom, without a jump.
    const factor = mode === 'scale' && allowScale ? focus.span / previous.span : 1;
    if (scaleReady) mode = 'scale';
    const delta = { from: previous, to: focus, factor };
    previous = focus;
    return delta;
  };
}
