export const samplePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGMQUFoFAAEiAN3UvgCaAAAAAElFTkSuQmCC', 'base64');

export function makeVisualPdf(makePdfFixture: typeof import('./pdf').makePdfFixture) {
  // Replace the entire second content stream with an inline red RGB bitmap.
  // Pad to the same byte count to keep the stream length and xref offsets intact.
  const placeholder = 'X'.repeat(130);
  const bytes = makePdfFixture({ pages: ['needle alpha', placeholder] });
  const stream = 'BT /F1 20 Tf 54 720 Td (' + placeholder + ') Tj ET';
  const start = bytes.indexOf(stream);
  if (start < 0) throw Error('Missing fixture page');
  const image = 'q 300 0 0 300 100 200 cm BI /W 1 /H 1 /BPC 8 /CS /RGB /F /AHx ID FF0000> EI Q';
  bytes.write(image.padEnd(stream.length), start, 'ascii');
  return bytes;
}
