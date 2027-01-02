import type { Point } from './boardInk';

// Inverse of Android BoardOutline.kt. Stream vertices into the painter rather
// than keeping a second expanded point array for every stroke on a dense page.
export function visitOutline(encoded: string, origin: Point, vertex: (x: number, y: number, first: boolean, last: boolean) => void) {
  const raw = atob(encoded);
  let index = 0, x = origin.x, y = origin.y;
  function read() {
    let n = 0;
    for (let shift = 0; shift <= 28 && index < raw.length; shift += 7) {
      const byte = raw.charCodeAt(index++);
      n += (byte & 127) * 2 ** shift;
      if (byte < 128 && n <= 0x7fffffff) return n;
    }
    throw Error('笔迹轮廓数据不完整');
  }
  function delta() {
    const n = read();
    return ((n >>> 1) ^ -(n & 1)) / 64;
  }
  while (index < raw.length) {
    const count = read();
    if (count < 3 || count > (raw.length - index) / 2) throw Error('笔迹轮廓顶点数异常');
    for (let i = 0; i < count; i++) {
      x += delta();
      y += delta();
      vertex(x, y, i === 0, i === count - 1);
    }
  }
}

export function encodeOutline(contours: { x: number; y: number }[][], origin: { x: number; y: number }): string {
  const bytes: string[] = [];
  function write(value: number) {
    let n = value >>> 0;
    while (n >= 128) {
      bytes.push(String.fromCharCode(128 | (n & 127)));
      n >>>= 7;
    }
    bytes.push(String.fromCharCode(n));
  }
  function delta(value: number) {
    write(((value << 1) ^ (value >> 31)) >>> 0);
  }
  let lastX = 0, lastY = 0;
  for (const contour of contours) {
    if (contour.length < 3) continue;
    write(contour.length);
    for (const pt of contour) {
      const x = Math.round((pt.x - origin.x) * 64);
      const y = Math.round((pt.y - origin.y) * 64);
      delta(x - lastX);
      delta(y - lastY);
      lastX = x;
      lastY = y;
    }
  }
  return btoa(bytes.join(''));
}

export function scaleOutline(
  encoded: string,
  oldOrigin: Point,
  newOrigin: Point,
  anchorX: number,
  anchorY: number,
  sx: number,
  sy: number,
): string {
  const contours: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  visitOutline(encoded, oldOrigin, (x, y, first, last) => {
    if (first) current = [];
    current.push({
      x: anchorX + (x - anchorX) * sx,
      y: anchorY + (y - anchorY) * sy,
    });
    if (last) contours.push(current);
  });
  return encodeOutline(contours, newOrigin);
}
