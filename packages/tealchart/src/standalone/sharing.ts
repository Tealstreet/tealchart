/** Import it once, before `widget.startSharedSession()`. */
import { replaceShownDrawings, SharedDrawingSession } from '../collab/SharedDrawingSession';
import { provideSharedSessions } from './optionalParts';

provideSharedSessions({ SharedDrawingSession, replaceShownDrawings });

export type { SharedDrawingSession, SharedSessionOptions } from '../collab/SharedDrawingSession';
