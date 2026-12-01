// @ts-nocheck -- adapted upstream rule implementation; native boundaries are type checked.
import type { EditorView } from '@codemirror/view';
import type { ConcealSpec } from './conceal';
import { cumulativeSum } from '../utils/editor_utils';
import { EquationText } from '../utils/tokenizer';
import { getMathBoundsPlugin } from '../editor_context/mathbounds';
import { traverseTree, type MappingInfo } from './concealMacros';

export function conceal(
	view: EditorView,
	{
		maps,
		macroMap
	}: MappingInfo
): ConcealSpec[] {
	const boundsPlugin = getMathBoundsPlugin(view);
	const overlays = boundsPlugin.getEquationOverlays(view.state, true);
	// Concealment operates one line at a time within the current formula tree.
	const overlays_by_line = overlays.map((eqn) => {
		const lines = eqn.text.split("\n");
		const lines_lengths = cumulativeSum(lines.map(l => l.length + 1))
		lines_lengths.unshift(0)
		let lines_start = 0;
		return eqn.bound.overlay.map((overlay) => {
			const arr = [];
			for (;lines_start < lines_lengths.length - 1; lines_start++) {
				if (lines_lengths[lines_start]! + eqn.overlay.from >= overlay.to) break;
				// substract newline character from the end of the line, as it is not part of the overlay
				const line_end = Math.min(lines_lengths[lines_start + 1]! + eqn.overlay.from - 1, overlay.to);
				const start = Math.max(lines_lengths[lines_start]! + eqn.overlay.from, overlay.from)
				arr.push({
					text: eqn.text.slice(start - eqn.overlay.from, line_end - eqn.overlay.from),
					bound: eqn.bound,
					overlay: {
						from: start,
						to: line_end,
					},
				})
			}
			return arr
		})
	}).flat(2);
	const specs: ConcealSpec[] = [];
	for (const eqn of overlays_by_line) {
		if (!eqn.text.trim()) continue;
		const lineSpecs = traverseTree(
			eqn.bound.tree,
			new EquationText(eqn.text, eqn.overlay.from, eqn.overlay.to),
			{ maps, macroMap }
		);
		// CodeMirror view plugins can replace text only within a single line.
		specs.push(...lineSpecs.filter(spec => spec.every(({ start, end }) =>
			start >= eqn.overlay.from && end <= eqn.overlay.to
		)));
	}
	return specs;
}
