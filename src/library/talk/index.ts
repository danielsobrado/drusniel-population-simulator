/** Talking with people of the simulation through a language model in the browser. Loads no model and no library for one by itself. */
export { TALK_CONFIG, type TalkConfig, type TalkModel } from './config';
export { createTalkEngine, type TalkEngine } from './engine';
export { talkPerson } from './person';
export { personFacts, talkMessages, type TalkMessage, type TalkPerson } from './prompt';
export type { Reply, ReplyRequest } from './protocol';
export { TALK, TalkSession, type TalkSessionOptions, type TalkState, type TalkSupport } from './session';
export { TALK_EVENT, TalkStore, type TalkStoreOptions } from './store';
export { graphicsObstacle, OBSTACLE, spaceObstacle, type Obstacle } from './support';
export { tidyReply } from './tidyReply';
export { settingWords, talkNotice } from './words';
