import { expect, it } from 'vitest';
import { repairFailedTex } from './mathjax';

it('repairs missing opening braces on single-letter text font commands without altering valid subscripts', () => {
  expect(repairFailedTex('\\mathrm p}K_{\\mathrm a}')).toBe('\\mathrm{p}K_{\\mathrm a}');
  expect(repairFailedTex('a + \\mathbf x}')).toBe('a + \\mathbf{x}');
  expect(repairFailedTex('V_{\\mathrm p}')).toBe('V_{\\mathrm p}');
});

it('wraps bare photon subscripts inside mhchem reactions', () => {
  expect(repairFailedTex('\\ce{A -> B + h\\nu_{\\mathrm{UV}}}')).toBe('\\ce{A -> B + $h\\nu_{\\mathrm{UV}}$}');
  expect(repairFailedTex('\\ce{A -> B + h\\nu_{\\mathrm UV}} + \\mathrm p}')).toBe('\\ce{A -> B + $h\\nu_{\\mathrm UV}$} + \\mathrm{p}');
});
