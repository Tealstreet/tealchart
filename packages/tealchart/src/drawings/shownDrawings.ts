import type { UserDrawing, UserDrawingState } from './types';

/** A state with other drawings, where nothing personal points at a drawing that left. */
export const replaceShownDrawings = (state: UserDrawingState, drawings: readonly UserDrawing[]): UserDrawingState => {
  const ids = new Set(drawings.map(({ id }) => id));
  const { selection, textEdit } = state;
  const selectedIds = selection ? [...new Set([selection.drawingId, ...(selection.drawingIds ?? [])])] : [];
  const kept = selectedIds.filter((id) => ids.has(id));
  return {
    ...state,
    drawings,
    selection:
      kept.length === selectedIds.length
        ? selection
        : kept.length > 0
          ? { drawingId: kept[0]!, ...(kept.length > 1 && { drawingIds: kept }) }
          : null,
    textEdit: textEdit && ids.has(textEdit.drawingId) ? textEdit : null,
  };
};
