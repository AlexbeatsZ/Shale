const PATHS_TYPE = 'text/wo-paths';

export function writeDraggedPaths(transfer: DataTransfer, paths: readonly string[]) {
  transfer.setData(PATHS_TYPE, JSON.stringify(paths));
  transfer.effectAllowed = 'move';
}

/** Dragover may inspect the advertised types, while the payload is available at drop. */
export function hasDraggedPaths(transfer: DataTransfer): boolean {
  return transfer.types.includes(PATHS_TYPE);
}

export function readDraggedPaths(transfer: DataTransfer): string[] {
  if (!hasDraggedPaths(transfer)) return [];
  try {
    const paths: unknown = JSON.parse(transfer.getData(PATHS_TYPE));
    return Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string' && path.length > 0) : [];
  } catch { return []; }
}
