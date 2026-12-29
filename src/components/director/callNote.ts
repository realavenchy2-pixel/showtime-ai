/**
 * What a call keeps, said before anyone is on camera: when the director rings and while the call connects.
 * callTape.web.ts holds this much in memory (TAPE_SEC), keepTheCall (call.web.ts) saves the seconds before a
 * roll with the video, and the privacy page says the same thing.
 */
export const CALL_NOTE = "They see and hear you live, and we don't record it. This device keeps the last minute in case you want a clip, and the few seconds before each take for your behind the scenes.";
/** The same in one breath, for a hook: the red button's already up. */
export const HOOK_NOTE = "They see and hear you live, and we don't record it. Only this device keeps a bit of it, for your behind the scenes.";
