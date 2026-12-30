import type { UserDrawingCommand } from './commands';
import type { UserDrawingState } from './types';

/** Whether a member who may only look at the drawings may still run this command. */
export const isUserDrawingCommandAllowedInViewOnly = (command: UserDrawingCommand): boolean => {
  switch (command.type) {
    case 'setActiveTool':
      return command.tool === 'select';
    case 'setMeasureMode':
      return command.measureMode === 'off';
    case 'selectMany':
      return command.drawingIds.length === 0;
    case 'select':
      return command.drawingId === null;
    case 'cancelDraft':
    case 'cancelTextEdit':
    case 'endMeasure':
    case 'setStayInDrawingMode':
    case 'setMagnetMode':
    case 'setFavoriteTools':
    case 'toggleFavoriteTool':
    case 'setFavoriteToolbarPosition':
    case 'setDefaultStyleByKind':
      return true;
    default:
      return false;
  }
};

/** Puts away whatever was being drawn, edited, measured or selected. */
export const clearUserDrawingInput = (state: UserDrawingState): UserDrawingState => ({
  ...state,
  activeTool: 'select',
  measureMode: 'off',
  measure: null,
  selection: null,
  draft: null,
  textEdit: null,
});
