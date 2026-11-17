/** Counseling-session domain + Unity bridge contract (spec §15, §25, §40, §41). */

/* ---- Who the consultation is about (spec §15) ---- */
export interface CounselingSubject {
  id: string;
  displayName: string;
  /** `YYYY-MM-DD`. Without it there is no chart, and without a chart there is no reading. */
  birthDate?: string;
  /** `HH:MM`. Absent means "time unknown", which the calendar treats as its own case rather than
   *  as midnight — the hour pillar is dropped instead of guessed. */
  birthTime?: string;
  /** Narrowed from `string`: the server defaults a missing gender to `male`, and that default
   *  changes the reading instead of failing, so it must be asked for and sent. */
  gender?: 'male' | 'female';
  /** A `KOREA_PLACES` name (saju/data/koreaPlaces.ts): the hour is corrected to that place's sun.
   *  Absent = Seoul, as before (10-17). */
  birthPlace?: string;
  /** One of the 16 types, e.g. `INFP` (10-22). Optional — absent means not given. */
  mbti?: string;
  relationship?: string;
  isUser: boolean;
}

/* ---- Topic (spec §16) ---- */
/**
 * `health` and `other` are the two halves of the same seam. The server's cards — the vocabulary
 * Prayers::TopicClassifier actually decides with — are love/wealth/career/relationships/health/life;
 * `other` is the app's own catch-all and means nothing to the classifier, so it is never sent.
 * `health` is here because the fetched cards offer it and a selection has to be able to hold it.
 */
export type CounselingTopic =
  | 'love'
  | 'career'
  | 'wealth'
  | 'relationships'
  | 'health'
  | 'life'
  | 'other';

/* ---- Structured AI response contract (spec §25) ---- */
export type CounselorEmotion =
  | 'neutral'
  | 'happy'
  | 'thinking'
  | 'concerned'
  | 'surprised';

/** What a 3D face can show: the five above plus three the drawn stage has no art for. The Unity
 *  room's FaceExpressions table names all eight (`sad`, `gentle`, `serious` were already there for
 *  its own [Beat] cues). Picked per tone by `faceForTone`. */
export type FaceEmotion = CounselorEmotion | 'sad' | 'gentle' | 'serious';

export type CounselorAnimation = 'talk' | 'thinking' | 'nod' | 'smile' | 'concern';

export type CounselorCamera = 'default' | 'closeUp';

/**
 * One scene of a reading, as the SERVER broke it up (the 26-08 `scenes[]` contract).
 *
 * The split is the server's, not ours. `splitReading` packs ~110 characters when nobody says
 * otherwise, but when the model tagged its own answer the breaks it chose are the real ones — and
 * each break carries a tone the room can perform.
 *
 * `tone` is kept verbatim next to the app's own `emotion`. The server speaks 20 tones
 * (`Prayers::Catalog::TONES`) and this app's vocabulary is 5 emotions: mapping is lossy both ways
 * (`reveal` and `good_news` both land on `happy`), so the original is carried along rather than
 * thrown away at the first consumer that cannot hold it.
 */
export interface CounselorScene {
  text: string;
  /** The server's tone, unmapped. One of `Prayers::Catalog::TONES`. */
  tone: string;
  emotion: CounselorEmotion;
  animation: CounselorAnimation;
  /** How long the server wants this scene held, in ms — its whole time on screen, reading time
   *  floored by the tone's clip length (`Prayers::SceneBuilder#hold_ms`). */
  holdMs?: number;
  /** How long to wait BEFORE speaking this scene, in ms. A different thing from `holdMs`, and it
   *  comes from a different place: the embedded room's `[Beat] … pause=` cue, which the model
   *  writes as a breath before the line rather than a hold after it. Either may be absent. */
  leadMs?: number;
  /** The five-element tag the VFX names are built from (`kim`, `moc`, …), when the server sent one. */
  element?: string | null;
}

export interface CounselorResponse {
  id: string;
  text: string;
  emotion: CounselorEmotion;
  animation: CounselorAnimation;
  camera: CounselorCamera;
  audioUrl?: string;
  followUp?: boolean;
  /** Present only when the server broke this answer up and the caller asked for it. */
  scenes?: CounselorScene[];
  /** 아카이브 "기억 후보" the server sent with this answer. */
  discoveries?: { category: string; content: string }[];
}

/* ---- Unity session payload (spec §40) ---- */
/** A person as the room is told about them: inline birth data, no lookup. */
export interface UnitySubject {
  id: string;
  displayName: string;
  birthDate?: string;
  birthTime?: string;
  gender?: string;
  /** How the account holder knows them; empty = 지인. */
  relationship?: string;
}

export interface UnitySessionPayload {
  sessionId: string;
  counselor: {
    id: string;
    characterId: string;
    roomId: string;
    name: string;
  };
  subject: UnitySubject;
  /** The account holder, when `subject` is someone they are asking about (10-13): the reading goes
   *  out as "holder asks about subject", not as the subject's own consultation. */
  holder?: UnitySubject;
  /** The consultation mode the user picked (main_topic) — focus, not a limit. */
  topic?: CounselingTopic;
  /** Rails host override for the embedded player (dev/staging). */
  apiBase?: string;
  locale: string;
  /** The signed-in Prayers account uid (`pr_…`; `dev-…` in a dev build). Unity sends it as
   *  User-Auth and exchanges it for its own `pgt_` token at `/api/v1/prayers/game/token`. */
  auth?: string;
  /** The account's 24h `pgt_` Game-Token, when the app holds a live one (29-10). Unity signs its Rails
   *  calls with it first — the player ships no static server secret. '' = Unity mints its own from
   *  `auth`. Mirrored by name in Unity's RNSessionPayload. */
  gameToken?: string;
  /** The account holder's gender: which body the player walks (Unity PlayerBody). Absent = Theo. */
  playerGender?: 'male' | 'female';
  /** The picked character id (Unity PlayerBodyCatalog.characters). Absent = the gender's default. */
  playerCharacter?: string;
  /** The creator's hair colour, "#RRGGBB" or "" for the model's own (27-10). */
  playerHair?: string;
  /** The creator's outfit colour, "#RRGGBB" or "" for the artist's own clothes (29-10). */
  playerOutfit?: string;
}

/* ---- Stage commands (bridge v2) ----------------------------------------
 *
 * RN owns the consultation now: the 20-phase order, every dwell, every pixel
 * of UI. Unity is the STAGE — camera, character, VFX, voice — plus the two
 * services whose logic must not be duplicated in TypeScript (the saju chart
 * behind a reading, and the `uniq_id` thread key derived from it).
 *
 * These types are mirrored field for field by
 * `Saju/Assets/Scripts/Integration/RNMessages.cs`. JsonUtility matches by NAME
 * and reports nothing when it does not match, so a rename here is a silently
 * empty payload over there. Change both.
 */

/** One phase's staging, sent when RN enters it. Everything is a NAME — Unity
 *  plays whatever exists and reports the rest, exactly as before. */
export interface StagePhasePayload {
  phaseId: string;
  camera: string;
  animationTriggers: string[];
  vfx: string[];
  sound: string[];
  /** Which viz stage the spotlight features, or '' for none. */
  spotlight: string;
  /** A backward jump starts a new round — clear last round's table first. */
  resetVfx: boolean;
}

/** How a line is voiced. `clip` looks up a recording by loc key; `tts` sends the
 *  AI's own words to be synthesised. Both drive the same lipsync. */
export interface StageSpeakPayload {
  mode: 'clip' | 'tts';
  /** clip mode: the loc keys of the fixed lines. */
  locKeys?: string[];
  /** clip mode: those same lines already resolved here, one per key, for a key
   *  with no recording. Unity's own string table covers three of the app's six
   *  languages, so it cannot resolve ja or either Chinese on its own. */
  texts?: string[];
  /** tts mode: the text to synthesise, and the cache key it is filed under. */
  text?: string;
  cacheKey?: string;
  topic?: string;
  /** Synthesise and cache only — no playback, no SPEAK_DONE. */
  prefetch?: boolean;
}

/** RN asks for the reading. The answer comes back as one ORACLE_RESULT. */
/**
 * The two answer styles SAVIS has, by the names it sends them under (`setting.chat_mode`).
 * `tiki` is the short rally; `detail` the full reading with its 명리 근거. See `chatModeStore`.
 */
/** `auto` has no switch in the room: the server sizes each answer to its question (a thank-you gets
 *  a line, "explain it properly" gets paragraphs). The pixel cat talks this way. */
/** `short` (26-09): the "완전 짧은" half of 티키타카 — one or two lines, like texting. */
export type ChatMode = 'short' | 'tiki' | 'detail' | 'auto';

export interface OracleAskPayload {
  question: string;
  topic: string;
  scope: string;
  /** A free-chat turn after the staged reading, not the reading itself. */
  loop?: boolean;
  /** Which of SAVIS's two answer styles this turn wants. Only loop turns carry it — the staged
   *  reading keeps the room's numbered shape. Absent means "whatever the server did before",
   *  which is what an older embedded player keeps getting. */
  chatMode?: ChatMode;
  /** What the counselor had already SAID OUT LOUD when the player cut in.
   *
   *  Only the spoken part — never the chunks still queued behind the voice. The whole point is the
   *  boundary between what they heard and what they did not; sending the full answer would have
   *  her reply "as I was saying" about a sentence that never left the room. */
  interrupted?: string;
  /** Spec 006: the diary entry this session was opened from, on the session's first ask only. The
   *  embedded player must forward it as `focus_memory_id` on its v2 `send_message`; a player that
   *  predates it ignores the field (the turn then relies on ordinary retrieval). */
  focusMemoryId?: string;
}

/**
 * opening = asked for, device not open yet; listening = the device IS open; transcribing = they
 * finished and it is being read.
 *
 * `opening` is RN's own — Unity never sends it. It exists because the permission dialog sits
 * between the press and the device, and measured on the simulator that is EIGHT SECONDS of a room
 * claiming to listen to a microphone that is not on. Unity announces the real thing (`OnListening`);
 * this is the honest state until it does.
 */
export type MicState = 'idle' | 'opening' | 'listening' | 'transcribing';

/** Why a take produced no text. Unity sends the key, RN owns the sentence. */
export type MicError =
  | 'permission'
  | 'no_device'
  | 'too_short'
  | 'no_speech'
  | 'upstream'
  /** The server cannot transcribe at all — the route is not deployed, or this build points at a
   *  server that never had it. Different from `upstream` on purpose: a take that failed is worth
   *  retrying, a route that does not exist is not, so the room stops offering the microphone. */
  | 'unavailable'
  | 'connection'
  | 'no_token'
  | 'cancelled';

export type OracleErrorKind =
  | 'connection'
  | 'upstream'
  | 'no_chart'
  | 'ticket'
  | 'rate_limited';

/** The reading, already split into the beats the phases speak. */
export interface OracleResultPayload {
  ok: boolean;
  /** phaseId → the lines that phase speaks (P11/P13/P14/P15/P17/P19). */
  beats: {
    phaseId: string;
    lines: string[];
    /** The server's own scene break-up of these lines, when there is one.
     *
     *  NOT part of the Unity mirror: only the RN-side mock stage fills this in, from the
     *  `/api/v1/prayers` reading. The embedded room answers over v2, which speaks `[Beat]` cues and
     *  has no scenes — so `RNMessages.cs` needs no matching field and JsonUtility never sees this. */
    scenes?: CounselorScene[];
  }[];
  followup: string;
  report?: { rows: { label: string; score: number }[]; keywords: string; period: string };
  threadId?: string;
  /** '' is what the room sends when it has no reason to give — the flow reads that as a lost
   *  connection rather than as "no error" (11-11). */
  error?: OracleErrorKind | '';
  /** A loop answer rather than the staged reading. */
  loop?: boolean;
  /** What the counsellor noticed about the player this turn — 아카이브 "기억 후보". Mirrored by
   *  Unity's `RNOracleResult.discoveries`; the app asks the player whether to keep each one. */
  discoveries?: { category: string; content: string }[];
}

/* ---- Bridge events (spec §41). Serialized as JSON across the boundary. ---- */
export type RNToUnityEvent =
  | { type: 'SESSION_INIT'; payload: UnitySessionPayload }
  /** Read for another person without leaving the room (10-13). The avatar and the room stay. */
  | { type: 'SUBJECT_SWITCH'; payload: { subject: UnitySubject; holder?: UnitySubject } }
  | { type: 'COUNSELOR_RESPONSE'; payload: CounselorResponse }
  /** Enter a phase: camera, animation, VFX, sound. No text — RN draws that. */
  | { type: 'STAGE_PHASE'; payload: StagePhasePayload }
  /** Hold the counselor in his thinking pose while the reading is in flight. */
  | { type: 'STAGE_THINKING'; payload: { on: boolean } }
  | { type: 'STAGE_SPEAK'; payload: StageSpeakPayload }
  | { type: 'STAGE_STOP_SPEAK' }
  /** Ask the counselor for a reading (or a follow-up turn). */
  | { type: 'ORACLE_ASK'; payload: OracleAskPayload }
  /** Open the microphone and record a spoken question.
   *
   *  The capture is Unity's, not RN's: the app has no audio-recording dependency, and the embedded
   *  player already has the device and the permission flow. RN owns the button and every word of
   *  copy around it; it gets the text back as MIC_RESULT and decides what to do with it. */
  | { type: 'MIC_START'; payload: { lang: string } }
  /** Finished speaking — cut the take here and transcribe it. */
  | { type: 'MIC_STOP' }
  /** Throw the take away (left the room, or changed their mind). */
  | { type: 'MIC_CANCEL' }
  /** The session is over (back, error, any navigation away) — Unity must
   *  silence all audio immediately, ahead of the engine unload. */
  | { type: 'SESSION_END' }
  /** Open the meditation room.
   *
   *  Its own message, not a SESSION_INIT with the counselor left out. SESSION_INIT carries a
   *  counselor, a subject and a session id, spends a ticket and marks the stage host-driven; a
   *  meditation has none of those and must not claim them — one that registered as a consultation
   *  would show up in the player's history as a reading they never had. */
  | { type: 'MEDITATION_INIT' }
  /** Leaving the meditation room. Unity treats it exactly as SESSION_END. */
  | { type: 'MEDITATION_END' }
  /** The meditation session as this app is running it, sent on every change of state. The girl in
   *  the room closes her eyes while `breathing`, her chest follows the breath, and on `done` she
   *  opens them and smiles. `intoMs` is how far into the breath cycle the session is at the moment
   *  of sending; Unity clocks the breath on from there rather than being told every phase. */
  | { type: 'MEDITATION_STATE'; payload: MeditationStatePayload }
  /** Open the lecture room (the Schopenhauer series). Like MEDITATION_INIT: no ticket, no thread —
   *  the voice and subtitles are this app's; Unity is the study and the old man in it. Repeated
   *  until LECTURE_READY. */
  | { type: 'LECTURE_INIT'; payload: LectureInitPayload }
  /** What the lecture is doing: he gestures while `speaking`, rests between lines, and turns to the
   *  listener on the closing question. Sent on every change and replayed on LECTURE_READY. */
  | { type: 'LECTURE_STATE'; payload: LectureStatePayload }
  /** Leaving the lecture room. */
  | { type: 'LECTURE_END' }
  /** Open the cat's room (17-11): the live talk with Cheese, in 3D. Like LECTURE_INIT — the
   *  microphone, the words and the voice are this app's; Unity is the cat on the sofa. Repeated
   *  until CHEESE_READY. */
  | { type: 'CHEESE_INIT'; payload: CheeseInitPayload }
  /** What the talk is doing, in useLiveTalk's own words: he looks at you while `listening`, away
   *  while `thinking`, and only `speaking` opens his mouth. Sent on every change, replayed on
   *  CHEESE_READY. */
  | { type: 'CHEESE_STATE'; payload: CheeseStatePayload }
  /** The envelope of the sentence just started (tts/url's `envelope`), because THIS APP plays the
   *  audio and Unity never hears it. `key` changes per sentence — a live turn streams them one at a
   *  time — and the mouth's clock restarts with it; `startAt` is seconds already played. */
  | { type: 'CHEESE_VOICE'; payload: CheeseVoicePayload }
  /** The player's drag: zoom 0..1 (0.5 = the plate's shot), yaw/pitch −1..1. Streamed. */
  | { type: 'CHEESE_LOOK'; payload: { zoom: number; yaw: number; pitch: number } }
  /** Leaving the cat's room. */
  | { type: 'CHEESE_END' }
  /** Open the character preview behind the character screen (26-10). Repeated until CHARACTER_READY. */
  | { type: 'CHARACTER_INIT'; payload: CharacterInitPayload }
  /** Swap the previewed body as the player taps a card. */
  | { type: 'CHARACTER_SET'; payload: CharacterInitPayload }
  /** Turn the camera-driven face on or off (ARKit on device). */
  | { type: 'CHARACTER_TRACKING'; payload: { on: boolean } }
  /** The creator's view (27-10): `yaw` degrees the body is turned on its turntable (the running
   *  angle, not a delta), `zoom` 0 whole body … 1 face. Unity eases toward it. Streamed. */
  | { type: 'CHARACTER_VIEW'; payload: CharacterViewPayload }
  /** The creator's "start" (27-10): Unity turns the body once round (~1.2 s); RN commits after. */
  | { type: 'CHARACTER_CONFIRM' }
  /** The face follows the AI reply (26-10, #timeline-truongthinh): the emotion of the line being
   *  spoken, mapped from the server's tone by TONE_PERFORMANCE. `target` is a role ("counselor",
   *  "player", "" = every face); `hold` 0 = keep it until the next one. Faces without ARKit
   *  blendshapes ignore it. */
  | { type: 'FACE_EXPRESSION'; payload: FaceExpressionPayload }
  /** The player's face (iPhone camera, ARKit) onto the counselor in the room (26-10). States come
   *  back as CHARACTER_TRACKING {state}, as on the character screen. */
  | { type: 'ROOM_FACE_TRACKING'; payload: { on: boolean } }
  /** Leaving the character screen: camera off, preview gone. */
  | { type: 'CHARACTER_END' }
  /** The listener turning the camera round him (drag) and in/out (pinch), as WORLD_CAMERA: zoom 0..1
   *  (0 = close), yaw −1..1 (±180° round him), pitch −1..1 (+ = higher). Unity eases toward it;
   *  a double-tap sends the home framing. */
  | { type: 'LECTURE_CAMERA'; payload: { zoom: number; yaw: number; pitch: number } }
  /** Open the train journey cabin (spec 003). Like MEDITATION_INIT: no ticket, no thread — the
   *  reading is this app's; Unity is the cabin and the counsellor across the table. Repeated
   *  until JOURNEY_READY. */
  | { type: 'JOURNEY_INIT'; payload: JourneyInitPayload }
  /** The WHOLE desired state of the cabin, on every change. Unity reconciles to the latest one,
   *  so a lost or repeated message never leaves the wrong landscape in the window. */
  | { type: 'JOURNEY_STATE'; payload: JourneyStatePayload }
  /** Leaving the journey. Unity treats it exactly as SESSION_END. */
  | { type: 'JOURNEY_END' }
  /** "Board the train" on the station platform: Unity walks the player to the door and into the
   *  seat, then answers JOURNEY_SEATED. */
  | { type: 'JOURNEY_BOARD' }
  /** The player's pinch on the cabin: 0 = the wide view with the whole window (where every
   *  journey starts), 0.5 = counsellor + window, 1 = the close-up.
   *  Sent many times a second while fingers move; Unity eases the camera toward the latest. */
  | { type: 'JOURNEY_ZOOM'; payload: { zoom: number } }
  /** The player turning the cabin camera with one finger, -1..1 each (+ = right / up); Unity maps
   *  it to degrees (TrainJourneyDirector._lookYawMax / _lookPitchMax) and eases like the zoom. */
  | { type: 'JOURNEY_LOOK'; payload: { yaw: number; pitch: number } }
  /** The player turning the consultation room's camera with one finger, -1..1 each (+ = right /
   *  up); Unity turns in place up to ±60° / ±15° (ConsultationLook) and eases. */
  | { type: 'ROOM_LOOK'; payload: { yaw: number; pitch: number } }
  /** The room's pinch (30-10): -1 (wider) .. 1 (closer) — Unity narrows the lens, the camera stays put. */
  | { type: 'ROOM_ZOOM'; payload: { zoom: number } }
  /** The chapter narration's loudness (server `tts/url` envelope), sent as the chapter starts. The
   *  voice plays here in RN; this is how the counsellor's mouth in the cabin follows it. */
  | { type: 'JOURNEY_VOICE'; payload: JourneyVoicePayload }
  /** Open the 3D world hub (spec 004). Repeated until WORLD_READY, like JOURNEY_INIT. */
  | { type: 'WORLD_INIT'; payload: WorldInitPayload }
  /** The run toggle in the world. Unity keeps it until told otherwise. */
  | { type: 'WORLD_RUN'; payload: { on: boolean } }
  /** The player's sound switches, for the world's own audio (music = BGM/ambience, sfx = footsteps,
   *  doors, chimes). Sent on every change and replayed on WORLD_READY. */
  | { type: 'WORLD_AUDIO'; payload: { music: boolean; sfx: boolean } }
  /** The consultation's speaker button (10-15): the counselor's voice on/off (Unity's Voice bus). */
  | { type: 'VOICE_AUDIO'; payload: { on: boolean } }
  /** Auto-walk along the NavMesh to that zone's door; Unity answers WORLD_ARRIVED on arrival. */
  | { type: 'WORLD_GOTO'; payload: { zone: WorldZone } }
  /** Enter (spec 004, 06-10): Unity walks the player to that door, opens it, walks him through and
   *  fades out, then answers WORLD_ENTERED. Ignored while a door is already being entered. */
  | { type: 'WORLD_ENTER'; payload: { zone: WorldZone } }
  /** Pinch (zoom 0..1) and two-finger turn (yaw -1..1). Many a second; the last one wins. */
  | { type: 'WORLD_CAMERA'; payload: { zoom: number; yaw: number; pitch?: number } }
  /** A one-finger tap on the world, 0..1 of the view from its top-left. RN's look-around layer covers
   *  the Unity view (a touch on the UnityView itself never reaches RN's responders), so Unity's own
   *  sign tap cannot see it; this hands the tap on. */
  | { type: 'WORLD_TAP'; payload: { x: number; y: number } }
  /** Leaving the world. Unity treats it as JOURNEY_END (and sends a last WORLD_POSITION). */
  | { type: 'WORLD_END' }
  /** Open My Room (the world's 개인실 door). Repeated until MYROOM_READY, like WORLD_INIT. */
  | { type: 'MYROOM_INIT'; payload: MyRoomInitPayload }
  /** The follow camera, as WORLD_CAMERA (02-10, the room is walked): zoom 0..1 (0 = close behind
   *  the player), yaw -1..1 (= ±180° round them, wrapped), pitch -1..1 (+ = higher). Absolute, many a
   *  second; the last one wins. The stick is WALK_INPUT, which Unity routes to the room while it is up. */
  | { type: 'MYROOM_CAMERA'; payload: MyRoomCamera }
  /** The meditation room's look (30-10): drag to turn, pinch to zoom — MYROOM_CAMERA's numbers. */
  | { type: 'MEDITATION_CAMERA'; payload: MyRoomCamera }
  /** Use the piece MYROOM_NEAR_ITEM named (spec 005 US1): sit / rest / lamp / look. A lamp toggles. */
  | { type: 'MYROOM_ACT'; payload: { uid: string; action: MyRoomAction } }
  /** Stop using it: stand up, get up, look away. Unity ignores it when nothing is going. */
  | { type: 'MYROOM_ACT_END' }
  /** The room's run toggle (07-10 HUD). The room's own message, never WORLD_RUN — that one is the
   *  world's and would still be set on the way back out. Unity keeps it until told otherwise; RN
   *  replays `on: true` on MYROOM_READY and every visit starts walking. A build that predates it
   *  ignores it (the walker only walks). */
  | { type: 'MYROOM_RUN'; payload: { on: boolean } }
  /** The desk book's page changed (spec 006): after a save, an edit, a delete, or a pull that changed
   *  the newest entry. null = no entry left. */
  | { type: 'MYROOM_BOOK'; payload: { book: MyRoomBook | null } }
  /** Replace the furnished room in place (spec 005 T022): the account's layout arrived after INIT
   *  and differs from the one INIT carried, or a save/conflict changed it. Unity answers
   *  MYROOM_LAYOUT_APPLIED. */
  | { type: 'MYROOM_LAYOUT'; payload: { layout: MyRoomLayout } }
  /** Decorate mode on/off (spec 005 T023/T025). `cancel` puts the room back as it was when edit mode
   *  was entered; off without it keeps the edit (RN follows with MYROOM_LAYOUT = the saved copy). */
  | { type: 'MYROOM_EDIT'; payload: { on: boolean; cancel?: boolean } }
  /** Edit mode: a tap on the room, 0..1 of the window from its top-left (WORLD_TAP's convention). */
  | { type: 'MYROOM_TAP'; payload: { x: number; y: number } }
  /** Edit mode: one finger dragging the selected piece. Streamed: `move` is coalesced like the
   *  camera, `begin` and `end` always go out. Same coordinates as MYROOM_TAP. */
  | { type: 'MYROOM_DRAG'; payload: { phase: MyRoomDragPhase; x: number; y: number } }
  /** Edit mode: turn the selected piece one 15° step (+1 = clockwise from above). */
  | { type: 'MYROOM_ROTATE'; payload: { step: 1 | -1 } }
  /** Edit mode: replace the selected piece with another owned piece id, in the same place. */
  | { type: 'MYROOM_SWAP'; payload: { item: string } }
  /** Edit mode: put an owned piece (one more copy) into the room; Unity finds it a place. */
  | { type: 'MYROOM_ADD'; payload: { item: string } }
  /** Edit mode: store the selected piece (and whatever stands on it). */
  | { type: 'MYROOM_REMOVE'; payload: Record<string, never> }
  /** Edit mode: re-skin the room with `theme` (US3: a preview — owned or not; RN gates the save).
   *  Unity answers MYROOM_LAYOUT_CHANGED with `layout.theme = theme`, or keeps the old theme and says
   *  `unknown_theme` when this build has no material set for it. Cancel restores the entry theme. */
  | { type: 'MYROOM_THEME'; payload: { theme: string } }
  /** Leaving My Room. */
  | { type: 'MYROOM_END' }
  /** Open the coffee shop (the world's sixth door, zone `cafe`). Repeated until CAFE_READY, like
   *  MYROOM_INIT. Carries the host and the account as SESSION_INIT does: the cafe's guest talks to
   *  the server, and the cafe can be the first scene of a run. */
  | { type: 'CAFE_INIT'; payload: CafeInitPayload }
  /** The cafe's follow camera, MYROOM_CAMERA's numbers: zoom 0..1 (0 = close; 0.5 = where the scene
   *  starts), yaw -1..1 (= ±180°), pitch -1..1 (+ = higher). Absolute, many a second. */
  | { type: 'CAFE_CAMERA'; payload: MyRoomCamera }
  /** Sit at a spot id from CAFE_READY — the seat CAFE_NEAR offered (the Sit button), or the tarot
   *  table for a move. Unity answers CAFE_PHASE seating → talking (or back to exploring with a reason);
   *  the player walks there alone. `guided` (the barista leading the way) is still understood by Unity
   *  but this app never sends it since sit-anywhere (21-10). Sent while seated at another table it
   *  MOVES the player there (picking Tarot away from the tarot table): refused as CAFE_PHASE
   *  talking/busy with the player still seated, or seating/busy when the table was taken on the way and
   *  they are walking back to their seat. A CAFE_SIT that lands while already walking is refused
   *  seating/busy too, naming the seat still being walked to. */
  | { type: 'CAFE_SIT'; payload: { spot: string; guided?: boolean } }
  /** One message to the guest. Always answered by exactly one CAFE_REPLY. */
  | { type: 'CAFE_SAY'; payload: { text: string } }
  /** The next camera angle while seated. */
  | { type: 'CAFE_SHOT' }
  /** A tap over the view, 0..1 from its top-left (WORLD_TAP's convention). On foot Unity tests it
   *  against the furniture: a chair, stool or sofa is that seat, a table its nearest free chair, and
   *  the player walks there alone (as a CAFE_SIT would). Seated it picks a card while the deck is out,
   *  or opens the fortune cookie. The embedded view gets no touch of its own. */
  | { type: 'CAFE_TAP'; payload: { x: number; y: number } }
  /** Pinch / drag over the 78 while choosing (23-10): one touch gesture, cumulative since it began — the
   *  fingers' spread `scale` (1 = a drag) and travel (x, y) in half-views, +y up (cafe/table/cardsZoom.ts).
   *  Unity owns the zoom (about the cards' centre) and its limits; a new `gesture` starts from where the
   *  last left off. Dropped outside the deal and the pick; every other shot starts unzoomed. */
  | { type: 'CAFE_ZOOM'; payload: CardsGesture }
  /** Stand up from the table, or cancel the walk to it. */
  | { type: 'CAFE_STAND' }
  /** Leaving the cafe. */
  | { type: 'CAFE_END' }
  /* Spec 007 (table service): tarot with an AI reader, coffee with a fortune cookie. RN owns every
     word and every charge; these only stage the room. specs/007-cafe-tarot-coffee/contract.md. */
  /** The reader walks to the player's table and sits. Answered by CAFE_CONSULTANT_SEATED. */
  | { type: 'CAFE_TAROT_START'; payload: CafeTarotStart }
  /** Paid: spread the 78 cards face down and let the player pick. Answered by CAFE_DECK_READY. */
  | { type: 'CAFE_TAROT_SPREAD' }
  /** The server's reading is in: flip the seven, with the names for the faces. */
  | { type: 'CAFE_TAROT_REVEAL'; payload: { cards: CafeRevealCard[]; stepwise?: boolean } }
  /** The reader says a line (TTS + lip sync); `slot` highlights the card being explained. */
  | { type: 'CAFE_TAROT_SPEAK'; payload: CafeTarotSpeak }
  /** The reader stands and walks away; the table is cleared. */
  | { type: 'CAFE_TAROT_END' }
  /** Paid: the barista brings coffee and a fortune cookie. Answered by CAFE_COFFEE_SERVED. */
  | { type: 'CAFE_COFFEE_ORDER' }
  /** The paper strip inside the cookie (optional for Unity). */
  | { type: 'CAFE_COOKIE_FORTUNE'; payload: { text: string } }
  /* Tree of Mind (spec 008, specs/008-tree-of-mind/contract.md): the garden. RN owns every word, the
     clock and the rewards (the server's); Unity is the garden, the tree, the seated figure and the orb. */
  /** Open the garden. Repeated until GARDEN_READY, like CAFE_INIT. Carries how the tree looks now. */
  | { type: 'GARDEN_INIT'; payload: GardenInitPayload }
  /** What the sitting is doing, on every change; replayed on GARDEN_READY. `sitting` = the figure sits
   *  down and the camera moves in (answered by GARDEN_SEATED); `breathing` = the orb follows the
   *  guide from `intoMs`; `done` = the orb settles and the figure opens its eyes; `garden` = back to
   *  the tree with nobody breathing. */
  | { type: 'GARDEN_STATE'; payload: GardenStatePayload }
  /** The player's finger: down = breathing in (the orb swells), up = breathing out (the orb sends its
   *  light up the tree). `inRhythm` on the up = that breath followed the guide (a brighter wave). */
  | { type: 'GARDEN_TOUCH'; payload: { down: boolean; inRhythm?: boolean } }
  /** The server's answer to a finished sitting: the tree takes its new size and glow. `levelUp` plays
   *  the five-beat growth (answered by GARDEN_GROWN). */
  | { type: 'GARDEN_GROW'; payload: GardenGrowPayload }
  /** Leaving the garden. */
  | { type: 'GARDEN_END' }
  /* Phase 2, the island (TreeOfMind-Growth.html §3.3–3.6). The server's garden, forwarded; the decor layout
     in My Room's wire shape; decor edit mode with My Room's payloads. */
  /** The island as the server has it: plots, seeds in the ground, free unlocks, the chosen sky and orb.
   *  Remembered and replayed on GARDEN_READY. */
  | { type: 'GARDEN_ISLAND'; payload: GardenIslandPayload }
  /** The saved decor layout (`items: null` = none). Remembered and replayed on GARDEN_READY. */
  | { type: 'GARDEN_LAYOUT'; payload: { layout: { items: MyRoomItem[] | null } } }
  | { type: 'GARDEN_EDIT'; payload: { on: boolean; cancel?: boolean } }
  /** A tap, 0..1 from the view's top-left: editing = select a piece; otherwise a plot → GARDEN_PLOT_TAP. */
  | { type: 'GARDEN_TAP'; payload: { x: number; y: number } }
  | { type: 'GARDEN_DRAG'; payload: { phase: MyRoomDragPhase; x: number; y: number } }
  /** The player's orbit about the island (10-11). `yaw` is ABSOLUTE degrees and is NOT clamped — this
   *  side accumulates the drag so the camera can go the whole way round, which is the only way to see
   *  (and decorate) the island's far half. `pitch` and `zoom` are -1..1 as in ROOM_LOOK / ROOM_ZOOM. */
  | { type: 'GARDEN_LOOK'; payload: { yaw: number; pitch: number; zoom: number } }
  | { type: 'GARDEN_ROTATE'; payload: { step: 1 | -1 } }
  | { type: 'GARDEN_ADD'; payload: { item: string } }
  | { type: 'GARDEN_REMOVE'; payload: Record<string, never> }
  /* Meditation experiences (spec 010, specs/010-meditation-experiences/contract.md §2): ONE family
     for every experience, present and phase-2 — `MEDI_INIT.experience` is the discriminator that
     picks the scene. RN owns every word, the clock, the tap count, the sounds and the haptics;
     Unity is the stage. The existing MEDITATION_* (breathing room) and GARDEN_* families are
     untouched on purpose (FR-005). */
  /** Load that experience's scene (MoktakTemple / SnowMountain) and hold on the establishing shot.
   *  Remembered and repeated until MEDI_READY — the GARDEN_INIT discipline exactly. */
  | { type: 'MEDI_INIT'; payload: MediInitPayload }
  /** The session's phase; replayed on MEDI_READY. `running` starts Unity's self-paced
   *  breath/ambience loop — snow animates the breath LOCALLY from the INIT config, never from a
   *  per-frame stream. */
  | { type: 'MEDI_STATE'; payload: MediStatePayload }
  /** Moktak only: a tap landed. `counted` false = under RN's tap floor (Unity still flinches the
   *  mallet, smaller). Count 108 triggers the closing strike framing. Not remembered: a tap that
   *  missed a loading scene is long over, like GARDEN_TOUCH. */
  | { type: 'MEDI_TAP'; payload: { count: number; counted: boolean } }
  /** Leaving the experience (Unity: EndSession). */
  | { type: 'MEDI_END' }
  /** A held direction key. x = right, y = forward, each in [-1, 1].
   *
   *  ONE MESSAGE PER PRESS: Unity keeps the last direction until told otherwise, so the press
   *  sends the vector and the release sends {0,0}. That makes the RELEASE load-bearing — a missed
   *  one leaves the player walking forever. (The magnitude is still honoured, from when this
   *  carried an analogue stick; a key simply always sends 1.) */
  | { type: 'WALK_INPUT'; payload: { x: number; y: number } }
  /** The Talk button. Opens whoever the room currently has in reach — the room decides who, so
   *  there is only ever one answer to "who is nearest". */
  | { type: 'WALK_TALK' }
  /** Leave by the consultation room's door (walk-in, within its reach): Unity opens it and answers
   *  ROOM_LEFT. */
  | { type: 'WALK_LEAVE' }
  /** 일어서기 (10-17): out of the chair and on foot again, mid-conversation. Unity answers
   *  UNITY_STOOD; 대화하기 seats the player again (UNITY_SEATED). */
  | { type: 'WALK_STAND' }
  /** How much of the UnityView the app's own UI covers, so the room can frame its camera into the
   *  part the player can actually see. Sent by every screen that hosts Unity on each layout change
   *  (rotation, a panel growing), deduplicated, and replayed on the room's READY message. */
  | { type: 'VIEW_INSETS'; payload: ViewInsetsPayload }
  /** DEV ONLY. Play one cue on whoever is in the chair and report what the rig made of it.
   *
   *  It goes through the room's ordinary PlayAnimation, not a shortcut into the Animator, so what
   *  the tester sees is what a phase would produce — vote, held-pose preference, bool clearing and
   *  all. The answer comes back as CUE_RESULT. */
  | { type: 'CUE_TEST'; payload: { cue: string } };

/**
 * The share of the UnityView, 0..1 of ITS OWN size on each side, that RN UI covers.
 *
 * Portrait journey: `bottom` ≈ 0.40 (the dialogue/controls panel) and `top` ≈ the header. Landscape:
 * the panel moves to the right, so `right` ≈ 0.39 and `bottom` is 0. A side nothing covers is 0 —
 * never absent, because JsonUtility reads a missing field as 0 anyway and an explicit 0 says it was
 * meant. Mirrored by name on the Unity side (RNViewInsets); a rename here is a silently empty
 * payload over there.
 */
export interface ViewInsetsPayload {
  top: number;
  right: number;
  bottom: number;
  left: number;
  /** The window is wider than it is tall. Lets the room pick its landscape framings outright
   *  instead of inferring them from the insets. */
  landscape: boolean;
}

export interface JourneyInitPayload {
  journeyId: string;
  /** Roster card id: yuna / jiho / yunjung / theo. */
  counselorId: string;
  /** A NEW journey opens on the station platform; a resumed one goes straight to the seat. */
  platform?: boolean;
  lang: string;
}

export interface JourneyStatePayload {
  /** SceneKey of the current chapter's backdrop (journey data `background.scene`). */
  scene: string;
  status: 'idle' | 'boarding' | 'playing' | 'paused' | 'transition' | 'done' | 'error';
  /** SceneKey the train is travelling to during `transition`, else ''. */
  transitionTo: string;
  transitionMs: number;
  /** The LAST month card shown in the current chapter (1-12, sticky between cards), else 0.
   *  Turns the window through the seasons in the outro. */
  month: number;
  /** The narration voice is playing — the counsellor gestures while it does. */
  speaking: boolean;
  /** 0-1: a hard month's card is up (1★ = 1; 2★ or a caution month = 0.5; else 0) — the cabin
   *  jolts while it is. */
  rough: number;
  /** A paid moment (spec 003 "Paid moments — Unity side"): '' none, `locked` the unlock button is
   *  up, `premium` the unlocked segment is playing. locked → premium is the cabin's unlock burst. */
  moment?: '' | 'locked' | 'premium';
  /** One-shot effect over the table: reveal · sparkle · stars · coins · hearts · leaves. Fired once
   *  per NEW cueSeq; the first state after JOURNEY_READY is a replay and is not fired. */
  cue?: string;
  cueSeq?: number;
  /** Camera stop, applied when it changes: wide · built · close; '' leaves the camera alone. */
  shot?: '' | 'wide' | 'built' | 'close';
  /** The station's soft continuous effect while its reading plays (intro · career · wealth · love ·
   *  health · overall · monthly — monthly follows `month`'s season); '' none. Unity turns it off in
   *  transitions and at the end. */
  ambient?: string;
  /** What the player is doing (journeyPlayer `stage`): '' reading · title · pick · branch · quarters ·
   *  reveal · stationEnd · ending. The counsellor's own beat per stage (character-setup sheet 06-10:
   *  title = thinking, a choice = inquiring, reveal = card flip, an end = smiling). */
  stage?: string;
  /** The month card's feeling: '' · happy (a best month, 4-5★) · serious (a caution month, 2★) ·
   *  sad (1★). The counsellor's expression when it changes. */
  mood?: '' | 'happy' | 'serious' | 'sad';
}

export interface JourneyVoicePayload {
  /** New per chapter start; Unity restarts the mouth's clock when it changes. */
  key: string;
  /** Values per second in `levels`. */
  fps: number;
  /** 0–100 loudness, one per 1/fps s of the clip. Mirrors Unity's RNJourneyVoice by NAME. */
  levels: number[];
  /** Seconds into the clip the audio is at now (0 at a chapter start; the new place after a seek
   *  or a resume). */
  startAt: number;
}

/** The world's doors (spec 004; `cafe` since 16-10, `garden` since 09-11). Mirrored by name on the
 *  Unity side (WorldPlan's Destination ids); a rename is a dead door. */
export type WorldZone = 'counseling' | 'meditation' | 'journey' | 'shop' | 'myroom' | 'cafe' | 'garden';

/** A spot in the world: ground-plane position and facing, in Unity's world units and degrees. */
export interface WorldSpot {
  x: number;
  z: number;
  yaw: number;
}

export interface WorldInitPayload {
  lang: string;
  /** The saved spot (from WORLD_POSITION); null = the arrival plaza. */
  spawn: WorldSpot | null;
  /** Coming back out of a room: stand the player at that door. Wins over `spawn`. */
  zone?: WorldZone;
  /** The account holder's gender: which body the player walks (Unity PlayerBody). Absent = Theo. */
  playerGender?: 'male' | 'female';
  /** The picked character id (Unity PlayerBodyCatalog.characters). Absent = the gender's default. */
  playerCharacter?: string;
  /** The creator's hair colour, "#RRGGBB" or "" for the model's own (27-10). */
  playerHair?: string;
  /** The creator's outfit colour, "#RRGGBB" or "" for the artist's own clothes (29-10). */
  playerOutfit?: string;
}

export interface MyRoomInitPayload {
  lang: string;
  /** The desk book's page (spec 006), so the room opens on it — no flash of an old page. null = no
   *  entry yet (Unity draws the blank page). Absent from a build that predates the diary. */
  book?: MyRoomBook | null;
  /** The account's saved layout (spec 005 T022), from the device cache at first and the server's
   *  copy after. null/absent = Unity's built-in default room. */
  layout?: MyRoomLayout | null;
  /** What the account owns. null/absent = not known yet (Unity treats it as the starter set). */
  owned?: MyRoomOwned | null;
  /** The account holder's gender: which body the player walks (Unity PlayerBody). Absent = Theo. */
  playerGender?: 'male' | 'female';
  /** The picked character id (Unity PlayerBodyCatalog.characters). Absent = the gender's default. */
  playerCharacter?: string;
  /** The creator's hair colour, "#RRGGBB" or "" for the model's own (27-10). */
  playerHair?: string;
  /** The creator's outfit colour, "#RRGGBB" or "" for the artist's own clothes (29-10). */
  playerOutfit?: string;
}

/** CAFE_INIT. Mirrored by name in Unity's RNCafeInit. */
export interface CafeInitPayload {
  lang: string;
  /** The Rails host the cafe's guest talks to (SESSION_INIT's apiBase). */
  apiBase?: string;
  /** The account → User-Auth (SESSION_INIT's auth). */
  auth?: string;
  /** Shared rooms (multiplayer): the Go presence socket ('' = play alone), the account's pgt_
   *  Game-Token it verifies against Rails, and the name shown above this player for the others. */
  presenceUrl?: string;
  gameToken?: string;
  name?: string;
  /** The account holder's gender: which body the player walks (Unity PlayerBody). Absent = Theo. */
  playerGender?: 'male' | 'female';
  /** The picked character id (Unity PlayerBodyCatalog.characters). Absent = the gender's default. */
  playerCharacter?: string;
  /** The creator's hair colour, "#RRGGBB" or "" for the model's own (27-10). */
  playerHair?: string;
  /** The creator's outfit colour, "#RRGGBB" or "" for the artist's own clothes (29-10). */
  playerOutfit?: string;
}

/** CAFE_TABLES' row: a seat id and whether somebody else (the shared room) sits there. */
export interface CafeTableInfo {
  spot: string;
  taken: boolean;
}

/** Where the cafe visit is: on foot, walking to a table, or seated in conversation. */
export type CafePhase = 'exploring' | 'seating' | 'talking';

/** Why a CAFE_SAY got no answer from the guest — a key RN words ('' = it did). `busy` = not seated,
 *  or the last message is still being answered. */
export type CafeReplyError = '' | 'no_session' | 'no_chart' | 'ticket' | 'rate_limited' | 'upstream' | 'connection' | 'busy';

/** A tarot card as Unity dealt it: the `Tarot::*` id the server knows, and which way up it landed. */
export interface CafeCard {
  id: string;
  orientation: 'upright' | 'reversed';
}

/** CAFE_TAROT_REVEAL's card: the dealt card plus the name the server gave it, for the card face. */
export interface CafeRevealCard extends CafeCard {
  name: string;
}

/** CAFE_TAROT_START. `portraitKey` = Unity's Resources/CounselorPortraits/<key>. */
export interface CafeTarotStart {
  consultantId: string;
  portraitKey: string;
  voice: string;
}

/** CAFE_TAROT_SPEAK. `slot` 0–6 = the card being explained; absent for anything else. */
export interface CafeTarotSpeak {
  slot?: number;
  text: string;
  mood?: string;
}

export type MyRoomDragPhase = 'begin' | 'move' | 'end';

/** Where a piece goes: on the floor (moves, turns), or in a slot on a wall, the cornice or a table
 *  top (swap only — FR-004). */
export type MyRoomItemKind = 'floor' | 'wall' | 'hanging' | 'surface';

/** MYROOM_SELECT: what edit mode has selected. `uid: ''` = nothing. */
export interface MyRoomSelect {
  uid: string;
  item: string;
  kind: MyRoomItemKind;
  canMove: boolean;
}

/** Why a layout cannot be saved as it stands ('' = it can). `no_space` / `unknown_item` answer an ADD
 *  that found no place, or an id this player build has no prefab for. */
export type MyRoomLayoutReason = '' | 'overlap' | 'bounds' | 'blocked_path' | 'no_space' | 'unknown_item' | 'unknown_theme';

/** MYROOM_LAYOUT_CHANGED: the edit's working copy, once on entering edit mode and after every edit.
 *  `uid` is the piece the reason is about ('' when none). */
export interface MyRoomLayoutChanged {
  layout: MyRoomLayout;
  valid: boolean;
  reason: MyRoomLayoutReason;
  uid: string;
  /** Pieces stored along with the edit (what sat on a stored or swapped-away host); usually []. */
  stored?: string[];
}

/** One placed piece, exactly as saju_server stores and returns it (GET/PUT prayers/myroom). The
 *  server normalises it; nobody between it and Unity reshapes it. `pos` is metres on the floor;
 *  `slot` names a wall/hanging anchor or `Host:top`. Each piece has one of the two. */
export interface MyRoomItem {
  uid: string;
  item: string;
  pos: { x: number; z: number } | null;
  rot: number;
  slot: string | null;
}

/** A room: its theme and its pieces. `items: null` = never saved → Unity's default room. */
export interface MyRoomLayout {
  theme: string;
  items: MyRoomItem[] | null;
}

/** Copies per piece id (starter + bought), and the themes the account has. */
export interface MyRoomOwned {
  items: Record<string, number>;
  themes: string[];
}

/**
 * What the diary book on the desk shows (spec 006): the newest entry, already formatted by RN —
 * Unity has no worded UI, so it never formats a date or picks a language. `kind` only picks the
 * ribbon's colour; `text` is at most 400 code points and Unity fits it to the page.
 */
export interface MyRoomBook {
  id: string;
  kind: 'diary' | 'goal' | 'wish' | 'plan';
  date: string;
  text: string;
}

/** What a usable piece of My Room's furniture offers (spec 005 US1). `write` is the diary book's
 *  (spec 006): the camera eases onto the book and RN opens Write on MYROOM_ACT_STATE active. */
export type MyRoomAction = 'sit' | 'rest' | 'lamp' | 'look' | 'write';

/** MYROOM_NEAR_ITEM: the nearest usable piece in reach, or `near:false` for none (the door wins). `active`
 *  is the piece's own state as the player walks up — a lamp that is on. `action` is '' when not near. */
export interface MyRoomNearItem {
  uid: string;
  item: string;
  action: MyRoomAction | '';
  near: boolean;
  active: boolean;
}

/** MYROOM_ITEM_ANCHOR's payload. */
export interface MyRoomItemAnchor {
  uid: string;
  x: number;
  y: number;
  onScreen: boolean;
}

/** GARDEN_INIT. Mirrored by name in Unity's RNGardenInit. */
export interface GardenInitPayload {
  lang: string;
  /** The tree's level, 1..10 (phase 1 draws 1-3; higher levels reuse the level-3 tree, larger). */
  level: number;
  /** 0..1 through the current level — how far the tree has grown toward the next. */
  progress: number;
  /** 0..1 — today's tree energy, as the canopy's glow. */
  energy: number;
  /** Day-master personalisation — a seam, always '' in phase 1. */
  variant: string;
}

export type GardenStageState = 'garden' | 'sitting' | 'breathing' | 'done';

/** GARDEN_STATE. The breath pattern rides along so Unity never hard-codes it. */
export interface GardenStatePayload {
  state: GardenStageState;
  inMs: number;
  outMs: number;
  intoMs: number;
}

/** GARDEN_ISLAND. Mirrored by name in Unity's GardenIslandState.Receive (read with JsonTree). */
export interface GardenIslandPayload {
  plots: { index: number; level: number; owned: boolean; unlocked: boolean; element: string | null }[];
  /** Seeds in the ground (packets are not sent). `progress` = grown / need. */
  seeds: { id: number; species: string; element: string; status: 'growing' | 'mature'; plot: number; progress: number }[];
  unlocks: { time_of_day: boolean; rain: boolean; fireflies: boolean; companion: boolean; seasons: boolean };
  env: { sky: 'night' | 'dusk' | 'day'; rain: boolean };
  orb: string | null;
}

/** MEDI_INIT's discriminator — phase 2 experiences add members here, not message types. */
export type MediExperience = 'moktak' | 'snow_mountain';

/** The server's breath pattern (contract §1 `breath`), as Unity paces itself from it. */
export interface MediBreathConfig {
  inMs: number;
  holdMs: number;
  outMs: number;
}

/** MEDI_INIT. Mirrored by name in Unity's RNMediInit. */
export interface MediInitPayload {
  experience: MediExperience;
  lang: string;
  /** Snow: the server's 4-4-6; absent for the moktak (no guided breath there). */
  breath?: MediBreathConfig;
  /** The player's haptics toggle, for parity — Unity may echo a strike with a camera nudge only
   *  when the phone also ticks. */
  haptics?: boolean;
}

export type MediStageState = 'intro' | 'running' | 'finishing' | 'done';

/** MEDI_STATE. */
export interface MediStatePayload {
  state: MediStageState;
}

/** GARDEN_GROW. */
export interface GardenGrowPayload {
  level: number;
  progress: number;
  energy: number;
  levelUp: boolean;
}

/** My Room's follow camera, as MYROOM_CAMERA carries it (MYROOM_HOME is where a visit starts). */
export interface MyRoomCamera {
  zoom: number;
  yaw: number;
  pitch: number;
}

/** The body the character preview shows — the same two fields every *_INIT carries. */
export interface CharacterInitPayload {
  lang: string;
  playerGender?: 'male' | 'female';
  playerCharacter?: string;
  /** The creator's hair colour, "#RRGGBB" or "" for the model's own (27-10). */
  playerHair?: string;
  /** The creator's outfit colour, "#RRGGBB" or "" for the artist's own clothes (29-10). */
  playerOutfit?: string;
}

/** Where face tracking is (Unity CameraFaceSource): `unsupported` on the simulator and on phones
 *  without a TrueDepth camera, `no_face` while the player is out of frame. */
export type FaceTrackingState = 'off' | 'starting' | 'tracking' | 'no_face' | 'unsupported';

export interface LectureInitPayload {
  lang: string;
  chapter: number;
}

export interface LectureStatePayload {
  speaking: boolean;
  chapter: number;
  atQuestion: boolean;
}

export interface CheeseInitPayload {
  lang: string;
  /** What the player named him; the room shows no text, so it is only logged. */
  catName: string;
}

export interface CheeseStatePayload {
  /** useLiveTalk's TalkState, spelled the same on both sides. */
  state: 'off' | 'listening' | 'thinking' | 'speaking';
  /** His last mood from the server's `meta` ('' = unchanged). */
  mood: string;
}

export interface CheeseVoicePayload {
  key: string;
  fps: number;
  /** 0–100 per frame, as the server measured the clip. */
  levels: number[];
  startAt: number;
}

export interface MeditationStatePayload {
  state: 'idle' | 'breathing' | 'paused' | 'done';
  inMs: number;
  holdMs: number;
  outMs: number;
  intoMs: number;
}

export type UnityToRNEvent =
  /** The transport is up, before any room exists — Unity's very first message.
   *
   *  NativeUnityBridge answers it with SESSION_INIT, which is what loads the room;
   *  waiting for UNITY_READY instead would wait for a room only that reply creates.
   *  It was missing from this union while the handler for it was already shipping,
   *  so `event.type === 'BRIDGE_READY'` compared against a union it was not in and
   *  tsc called the comparison unintentional (TS2367). Unity has always sent it —
   *  see ConsultationHostChannel.BridgeReady. */
  | { type: 'BRIDGE_READY' }
  /** The room exists and is on screen — lift the loading veil.
   *
   *  `walkIn` splits what this message used to say in one breath. In the seated rooms it stays
   *  false and READY still means BOTH "there is a room" and "there is someone in the chair, start
   *  reading". A walk-in room sends true: the player is on their feet crossing the floor, so the
   *  veil must lift but the reading must NOT begin — it waits for UNITY_SEATED. Older Unity
   *  builds omit the field entirely, which reads as false and keeps the old behaviour. */
  | { type: 'UNITY_READY'; payload?: { walkIn?: boolean } }
  /** The player walked up to the counselor and sat down. Only a walk-in room sends this, and it
   *  is the go-ahead the engine held its first phase for. */
  | { type: 'UNITY_SEATED' }
  /** The player got up (WALK_STAND) — walking again, the conversation kept. */
  | { type: 'UNITY_STOOD' }
  | { type: 'USER_MESSAGE'; payload: { text: string } }
  /** A counselor line — mirrored so the app's history holds both halves. */
  | { type: 'COUNSELOR_MESSAGE'; payload: { text: string } }
  /** Whether the consultation currently accepts a typed question. */
  | { type: 'INPUT_STATE'; payload: { enabled: boolean } }
  | { type: 'ORACLE_RESULT'; payload: OracleResultPayload }
  /** A spoken take finished — RN paces the next beat off this, not a guess. */
  /** That take's voice is audible now (30-10) — before it, a tap says the voice is being made. */
  | { type: 'SPEAK_STARTED'; payload: { cacheKey: string } }
  | { type: 'SPEAK_DONE'; payload: { cacheKey: string } }
  /** Where the microphone is, and how loud the room is while it listens. The level exists so the
   *  button can move: a listening dot that never changes looks exactly like a dead microphone. */
  | { type: 'MIC_STATE'; payload: { state: MicState; level: number } }
  /** The spoken question as text, or why there is none. `error` is a key — the copy is RN's. */
  | { type: 'MIC_RESULT'; payload: { ok: boolean; text: string; error: MicError | '' } }
  /** The meditation room has finished loading and is on screen.
   *
   *  Separate from UNITY_READY because the host does different things with them: READY lifts a
   *  veil over a counselor who is about to speak, and there is nobody here to speak. This one only
   *  says "there is a room behind you now" — the screen fades its overlay in over it. */
  | { type: 'MEDITATION_READY' }
  /** The lecture room is on screen — the lecture screen fades its portrait out over it. */
  | { type: 'LECTURE_READY' }
  /** The cat's room is on screen — the talk screen fades its drawn plate of him out over it. */
  | { type: 'CHEESE_READY' }
  /** The character preview is on screen — the character screen fades its card art out over it. */
  | { type: 'CHARACTER_READY' }
  /** The creator's body for `id` is mounted AND drawn (27-10): a card switch's indicator waits for it. */
  | { type: 'CHARACTER_BODY'; payload: { id: string } }
  /** The face-tracking state changed (see FaceTrackingState). */
  | { type: 'CHARACTER_TRACKING'; payload: { state: FaceTrackingState } }
  /** The train cabin is on screen (spec 003) — the journey screen fades its SVG window out. */
  | { type: 'JOURNEY_READY' }
  /** The platform walk is over and the player is in the cabin seat: start the reading. */
  | { type: 'JOURNEY_SEATED' }
  /** A step of the boarding storyboard (1-10, Jeongmin 29-09): the screen shows that step's line
   *  (`journey.beat.<n>`; step 4, the walk, has none and keeps the previous one). */
  | { type: 'JOURNEY_BEAT'; payload: { beat: number } }
  /** The world hub is on screen (spec 004): drop the loading art, replay camera and insets. */
  | { type: 'WORLD_READY' }
  /** The player entered (near) or left a door's EntranceTrigger. RN shows or hides Enter. */
  | { type: 'WORLD_NEAR'; payload: { zone: WorldZone; near: boolean } }
  /** Auto-walk reached the door, or the player walked into it. Since 06-10 Unity then opens the
   *  door and walks him in by itself and says WORLD_ENTERED; this screen waits for that (a client
   *  older than the doors opened the overlay here, and still may). */
  | { type: 'WORLD_ARRIVED'; payload: { zone: WorldZone } }
  /** The door opened, the player walked through it and the view is black: open what the door leads
   *  to (the zone's overlay; My Room directly). Answers WORLD_ENTER and follows WORLD_ARRIVED. */
  | { type: 'WORLD_ENTERED'; payload: { zone: WorldZone } }
  /** Where the player is: every ~2 s while moving, and on WORLD_END. RN persists it. */
  | { type: 'WORLD_POSITION'; payload: WorldSpot }
  /** My Room is on screen, its camera on the overview: drop the picture, replay insets and camera. */
  | { type: 'MYROOM_READY' }
  /** The player walked into (near) or out of the volume just inside My Room's door. RN shows or
   *  hides Leave. Sent on a change only, like WORLD_NEAR. */
  | { type: 'MYROOM_NEAR'; payload: { near: boolean } }
  /** The nearest usable piece changed (sent on a change only). RN shows one action button for it. */
  | { type: 'MYROOM_NEAR_ITEM'; payload: MyRoomNearItem }
  /** Where the offered piece is on screen (0..1, origin top-left), while it is offered and only when it
   *  moved; the button hangs from it. `onScreen` false: behind the camera or past an edge. */
  | { type: 'MYROOM_ITEM_ANCHOR'; payload: MyRoomItemAnchor }
  /** An act started or ended — seated / resting / looking — or a lamp is now on (`active`) or off. */
  | { type: 'MYROOM_ACT_STATE'; payload: { uid: string; action: MyRoomAction; active: boolean } }
  /** The book's glyph self-check (spec 006 R13), after each page it set: `missing` lists the code
   *  points its fonts could not draw — on a device a missing glyph draws nothing and logs nothing. */
  | { type: 'MYROOM_BOOK_STATE'; payload: { id: string; shown: boolean; missing: number[] } }
  /** The furnisher applied a layout (INIT's or MYROOM_LAYOUT's): how many pieces stand, and the
   *  ones it could not place (unknown id, no prefab, no such slot). Logged only; no UI. */
  /** Edit mode's selection changed (a tap, a swap, a store). */
  | { type: 'MYROOM_SELECT'; payload: MyRoomSelect }
  /** Edit mode's working layout changed, and whether it may be saved. */
  | { type: 'MYROOM_LAYOUT_CHANGED'; payload: MyRoomLayoutChanged }
  | { type: 'MYROOM_LAYOUT_APPLIED'; payload: { theme: string; placed: number; skipped: { uid: string; item: string; reason: string }[] } }
  /** The cafe is on screen. `guest` is the persona at the counter (named from this app's roster),
   *  `spots` the seat ids CAFE_SIT takes, in the order to offer them. */
  | { type: 'CAFE_READY'; payload: { guest: string; spots: string[] } }
  /** On foot, the player walked up to a free seat (`near`, `spot` its id) or away from every one
   *  (near false, spot ''). RN offers that seat as a Sit button. Sent on a change only. */
  | { type: 'CAFE_NEAR'; payload: { near: boolean; spot?: string } }
  /** The visit's phase changed. `reason` says why a seating fell back to exploring: '' · unreachable ·
   *  blocked · busy. `busy` with talking / seating = a CAFE_SIT refused while seated or walking — the
   *  move to the tarot table (taken at once, or on the way: walking back) or a seat asked for mid-walk. */
  | { type: 'CAFE_PHASE'; payload: { phase: CafePhase; spot: string; reason: string } }
  /** Which seats are taken by somebody else, in the scene's order: right after CAFE_READY and on a
   *  change. Nothing reads it since the table chooser went (21-10, sit anywhere): a taken seat is
   *  refused `busy` when the player asks for it. */
  | { type: 'CAFE_TABLES'; payload: { tables: CafeTableInfo[] } }
  /** The answer to one CAFE_SAY. With an `error`, `text` is Unity's English fallback — not shown. */
  | { type: 'CAFE_REPLY'; payload: { ok: boolean; text: string; error: CafeReplyError } }
  /** Spec 007: the player sat at a table → RN shows the table menu (coffee / tarot). */
  | { type: 'CAFE_SEATED'; payload: { spot: string } }
  /** The tarot reader arrived at the table and sat → RN shows the greeting and the question box. */
  | { type: 'CAFE_CONSULTANT_SEATED'; payload: { consultantId: string } }
  /** The 78 are spread face down; picking is live (RN lets touches through until CAFE_CARDS_CHOSEN). */
  | { type: 'CAFE_DECK_READY'; payload?: Record<string, never> }
  /** One card moved to its slot (0–6); `count` = picked so far. */
  | { type: 'CAFE_CARD_PICKED'; payload: { slot: number; count: number } }
  /** All seven picked — Unity owns the shuffle and the orientations → RN asks the server to read. */
  | { type: 'CAFE_CARDS_CHOSEN'; payload: { cards: CafeCard[] } }
  /** A card finished flipping (narration sync). */
  | { type: 'CAFE_CARD_REVEALED'; payload: { slot: number } }
  /** The barista set down coffee and cookie → RN asks for a tap on the cookie. */
  | { type: 'CAFE_COFFEE_SERVED'; payload?: Record<string, never> }
  /** The cookie was tapped and cracked → RN shows the fortune. */
  | { type: 'CAFE_COOKIE_OPENED'; payload?: Record<string, never> }
  /** The reader has walked away. */
  | { type: 'CAFE_CONSULTANT_LEFT'; payload?: Record<string, never> }
  /** Tree of Mind: the garden is on screen (the tree, the figure under it). */
  | { type: 'GARDEN_READY' }
  /** The figure has sat down and the camera has arrived: RN starts the session's clock. */
  | { type: 'GARDEN_SEATED' }
  /** The level-up growth has played out: RN shows the new level. */
  | { type: 'GARDEN_GROWN'; payload: { level: number } }
  /** A plot of the island was tapped (not editing): RN opens its sheet. */
  | { type: 'GARDEN_PLOT_TAP'; payload: { index: number } }
  /** Decor edit mode's selection ('' = none). */
  | { type: 'GARDEN_SELECT'; payload: { uid: string; item: string } }
  /** Decor edit mode's working layout, and whether it may be saved (MYROOM_LAYOUT_CHANGED's shape). */
  | { type: 'GARDEN_LAYOUT_CHANGED'; payload: { layout: { items: MyRoomItem[] | null }; valid: boolean; reason: string; uid: string } }
  /** Spec 010: the experience's scene is on screen — RN fades its drawn fallback. */
  | { type: 'MEDI_READY' }
  /** Spec 010's per-experience beats, without new types: `strike` (the strike animation landed,
   *  with its count) · `final_bell` (the 108th-strike ceremony is done — RN may call finish) ·
   *  `settled` (snow's establishing move is done — RN starts the clock; 4.5 s fallback as
   *  GARDEN_SEATED). */
  | { type: 'MEDI_EVENT'; payload: { name: string; count?: number } }
  /** Walk-in only: whether a counselor is within reach right now, and which one. The app shows or
   *  hides its Talk button on this and nothing else — the reach test lives in the room, and a
   *  second copy of it here would drift from the first. Sent on CHANGE, not per frame. */
  | { type: 'WALK_STATE'; payload: { canTalk: boolean; personaId: string } }
  /** The walking player is within reach of the room's door (or no longer): show/hide Leave. */
  | { type: 'ROOM_DOOR_NEAR'; payload: { near: boolean } }
  /** The door is open: take the player out to the 3D World, at the hall's counselling door. */
  | { type: 'ROOM_LEFT'; payload?: unknown }
  /** DEV ONLY: the answer to CUE_TEST — `"<cue> -> trigger Smile"`, `"… -> alias -> bool
   *  Explaining"`, `"… -> gaze: look at player"` or `"… -> missing"`. The rig, its alias table and
   *  its parameter set are runtime facts, so this is the only place the answer exists. */
  | { type: 'CUE_RESULT'; payload: { reason: string } }
  | { type: 'SESSION_ERROR'; payload: { reason: string } }
  | { type: 'EXIT_SESSION' };

/**
 * The world's half of the bridge (spec 004). Its own interface rather than more methods on
 * UnityBridge: the consultation's mock has no reason to know about a world, and the world screen
 * needs both bridges — the native one with the player in the build, the mock without — to accept
 * exactly the same calls.
 */
export interface WorldBridge {
  openWorld(init: WorldInitPayload): void;
  closeWorld(): void;
  sendWorldRun(on: boolean): void;
  sendWorldAudio(music: boolean, sfx: boolean): void;
  sendWorldGoto(zone: WorldZone): void;
  /** WORLD_ENTER: open that door and walk in; answered by WORLD_ENTERED. */
  sendWorldEnter(zone: WorldZone): void;
  /** A tap on the world at (x, y), 0..1 of the view from its top-left — Unity tests it against the signs. */
  sendWorldTap(x: number, y: number): void;
  /** zoom 0..1, yaw −1..1 (±180°, wrapped by the caller), pitch −1..1 (+ = camera higher). */
  sendWorldCamera(zoom: number, yaw: number, pitch?: number): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
}

/**
 * My Room's half of the bridge — its own interface for the reason WorldBridge gives: the screen talks
 * to the native bridge with the player in the build and to the mock without, through the same calls.
 */
export interface MyRoomBridge {
  openMyRoom(init: MyRoomInitPayload): void;
  closeMyRoom(): void;
  sendMyRoomCamera(camera: MyRoomCamera): void;
  /** MYROOM_ACT: use the piece `uid` (from MYROOM_NEAR_ITEM). */
  sendMyRoomAct(uid: string, action: MyRoomAction): void;
  /** MYROOM_ACT_END: stand up / get up / look away. */
  endMyRoomAct(): void;
  /** MYROOM_RUN: the run toggle, remembered for MYROOM_READY. */
  sendMyRoomRun(on: boolean): void;
  /** MYROOM_BOOK: the desk book's page (spec 006). Remembered for the next MYROOM_INIT too. */
  sendMyRoomBook(book: MyRoomBook | null): void;
  /** MYROOM_LAYOUT: the room's layout changed. Folded into the remembered INIT (with `owned`) and
   *  posted once the room is up — replayed on MYROOM_READY when it arrives while loading. */
  sendMyRoomLayout(layout: MyRoomLayout, owned?: MyRoomOwned | null): void;
  /** Decorate mode (spec 005 T025). */
  sendMyRoomEdit(on: boolean, cancel?: boolean): void;
  sendMyRoomTap(x: number, y: number): void;
  sendMyRoomDrag(phase: MyRoomDragPhase, x: number, y: number): void;
  sendMyRoomRotate(step: 1 | -1): void;
  sendMyRoomSwap(item: string): void;
  sendMyRoomAdd(item: string): void;
  sendMyRoomRemove(): void;
  sendMyRoomTheme(theme: string): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
}

/** CHARACTER_VIEW's payload: degrees turned, 0 whole body … 1 face, and — measured — the share of
 *  the screen height RN's top bar and bottom panel cover (absent = Unity's own .12 / .30). */
/** Where the creator's camera looks (04-11): the whole body, or the top / bottom of the clothes while the
 *  outfit panel is on them. Unity reframes from it; `zoom` stays the step's (0 on the outfit step). */
export type CharacterViewFocus = 'body' | 'top' | 'bottom';
export interface CharacterViewPayload { yaw: number; zoom: number; top?: number; bottom?: number; focus?: CharacterViewFocus }

/** CAFE_ZOOM's payload (cafe/table/cardsZoom.ts). */
export interface CardsGesture {
  /** Which touch gesture: changes whenever a finger lands or lifts. */
  gesture: number;
  /** How far the fingers spread since the gesture began: 1 = unchanged (a drag), 2 = twice apart. */
  scale: number;
  /** How far they moved since it began, in half-views of the view, +x right, +y up. */
  x: number;
  y: number;
}

/** The coffee shop's half of the bridge — its own interface for the reason WorldBridge gives. */
export interface CafeBridge {
  openCafe(init: CafeInitPayload): void;
  closeCafe(): void;
  sendCafeCamera(camera: MyRoomCamera): void;
  sendCafeSit(spot: string, guided?: boolean): void;
  sendCafeSay(text: string): void;
  sendCafeShot(): void;
  sendCafeTap(x: number, y: number): void;
  sendCafeZoom(gesture: CardsGesture): void;
  sendCafeStand(): void;
  sendCafeTarotStart(start: CafeTarotStart): void;
  sendCafeTarotSpread(): void;
  /** `stepwise`: the cards stay face down and each turns over when the reader speaks about it. */
  sendCafeTarotReveal(cards: CafeRevealCard[], stepwise?: boolean): void;
  sendCafeTarotSpeak(speak: CafeTarotSpeak): void;
  sendCafeTarotEnd(): void;
  sendCafeCoffeeOrder(): void;
  sendCafeCookieFortune(text: string): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
}

/** Tree of Mind's half of the bridge (spec 008) — its own interface for the reason WorldBridge gives. */
export interface GardenBridge {
  openGarden(init: GardenInitPayload): void;
  closeGarden(): void;
  sendGardenState(payload: GardenStatePayload): void;
  sendGardenTouch(down: boolean, inRhythm?: boolean): void;
  sendGardenGrow(grow: GardenGrowPayload): void;
  /** Phase 2: the island state and the decor layout (both remembered for GARDEN_READY). */
  sendGardenIsland(island: GardenIslandPayload): void;
  sendGardenLayout(items: MyRoomItem[] | null): void;
  /** Decor edit mode. */
  sendGardenEdit(on: boolean, cancel?: boolean): void;
  sendGardenTap(x: number, y: number): void;
  sendGardenDrag(phase: MyRoomDragPhase, x: number, y: number): void;
  /** The camera's orbit about the island: absolute yaw in degrees (unbounded), pitch and zoom -1..1. */
  sendGardenLook(yaw: number, pitch: number, zoom: number): void;
  sendGardenRotate(step: 1 | -1): void;
  sendGardenAdd(item: string): void;
  sendGardenRemove(): void;
  /** VIEW_INSETS: how much of the view the garden's UI covers. */
  sendViewInsets(insets: ViewInsetsPayload): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
}

/** The meditation experiences' half of the bridge (spec 010) — its own interface for the reason
 *  WorldBridge gives: the screens talk to the native bridge with the player in the build and to
 *  the mock without, through the same calls. */
export interface MeditationsBridge {
  openMeditation(init: MediInitPayload): void;
  closeMeditation(): void;
  /** MEDI_STATE: the session's phase, remembered for MEDI_READY. */
  sendMediState(payload: MediStatePayload): void;
  /** MEDI_TAP: a tap on the moktak. Not remembered — a tap that missed the scene is over. */
  sendMediTap(count: number, counted: boolean): void;
  /** VIEW_INSETS: how much of the view the screen's UI covers. */
  sendViewInsets(insets: ViewInsetsPayload): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
}

/* ---- Bridge abstraction (spec §39). Keep Unity behind this interface. ---- */
export interface FaceExpressionPayload {
  target: 'counselor' | 'player' | '';
  emotion: FaceEmotion;
  intensity: number;
  hold: number;
}

export interface UnityBridge {
  openCounselingRoom(payload: UnitySessionPayload): Promise<void>;
  sendEvent(event: RNToUnityEvent): void;
  onEvent(handler: (event: UnityToRNEvent) => void): () => void;
  closeCounselingRoom(): Promise<void>;
  /** The UNITY_READY payload of the room opened last, when it has already arrived — null while
   *  it has not (or another scene was opened since). A room screen that mounts after the handshake
   *  (re-entry: UnityEntry heard the READY and only then navigated) asks this instead of waiting
   *  for a READY that has come and gone (29-10). Optional: test doubles may omit it. */
  readyRoom?(): { walkIn?: boolean } | null;
  /** Report how much of the UnityView the app's UI covers (VIEW_INSETS). Deduplicated, and
   *  remembered for the room's READY message. */
  sendViewInsets(insets: ViewInsetsPayload): void;
}
