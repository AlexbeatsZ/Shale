import { contentTargets, equations, equationLabel, isGlobalContentTarget, parseLinkTarget } from '@shale/markdown-core';
import { api } from './api';
import { documents } from './documents';

export async function resolveContentLink(target: string, sourcePath: string) {
  const resolved = await api.resolve(target, sourcePath);
  if (!isGlobalContentTarget(target)) return resolved;
  const id = parseLinkTarget(target).fragment.slice(1);
  const opened = new Set(documents.snapshots().filter(snapshot => snapshot.dirty).map(snapshot => snapshot.id));
  const occurrences = (resolved.targetOccurrences ?? []).filter(item => !opened.has(item.path));
  for (const path of opened) {
    const session = documents.get(path);
    if (!session) continue;
    const result = contentTargets(session.analysis);
    for (const match of result.targets) if (match.id === id) occurrences.push({ path, valid: true });
    for (const issue of result.issues) if (issue.id === id) occurrences.push({ path, valid: false });
  }
  const candidates = [...new Set(occurrences.map(item => item.path))].sort();
  const unique = occurrences.length === 1 && occurrences[0].valid;
  return { ...resolved, path: unique ? occurrences[0].path : null,
    status: unique ? 'resolved' : occurrences.length ? 'ambiguous' : 'missing', candidates,
    targetOccurrences: occurrences };
}

export async function contentReferenceSuggestions(query: string, file?: string, sourcePath = '') {
  let selectedPath: string | undefined;
  if (file === '~') {
    if (!sourcePath) return [];
    selectedPath = sourcePath;
  } else if (file) {
    const resolved = await api.resolve(file, sourcePath);
    if (resolved.status !== 'resolved' || !resolved.path || !/\.(md|markdown)$/i.test(resolved.path)) return [];
    selectedPath = resolved.path;
  }
  const result = await api.contentTargets(query, selectedPath, selectedPath === undefined ? sourcePath : undefined);
  const opened = new Set(documents.snapshots().filter(snapshot => snapshot.dirty).map(snapshot => snapshot.id));
  type Suggestion = { id?: string; kind: string; label: string; detail?: string; path: string; equation?: { from: number; tex: string; number: string | null; tag?: string; heading: string } };
  const targets: Suggestion[] = result.targets.filter(target => !opened.has(target.path) && (selectedPath === undefined || target.path === selectedPath));
  for (const value of result.equations ?? []) if (!opened.has(value.path) && (selectedPath === undefined || value.path === selectedPath))
    targets.push({ kind: 'equation', label: `Eq. ${value.number === null ? '未编号' : `(${value.number})`}`, detail: value.tex, path: value.path, equation: value });
  for (const path of opened) {
    if (selectedPath !== undefined && path !== selectedPath) continue;
    const session = documents.get(path);
    if (!session) continue;
    for (const target of contentTargets(session.analysis).targets) targets.push({ ...target, path });
    for (const equation of equations(session.analysis)) if (!equation.id && equation.referenceable && !equation.ambiguous)
      targets.push({ kind: 'equation', label: `Eq. ${equationLabel(equation) ?? '未编号'}`, detail: equation.tex, path, equation });
  }
  return targets;
}
