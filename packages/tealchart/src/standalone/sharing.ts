/** Import it once, before `widget.startSharedSession()`. */
import { SharedDrawingSession } from '../collab/SharedDrawingSession';
import { provideSharedSessions } from './optionalParts';

provideSharedSessions({ SharedDrawingSession });

export type { SharedDrawingSession, SharedSessionOptions } from '../collab/SharedDrawingSession';
