import React from 'react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../shared/theme';
import { RootStackParamList } from './types';
import { BottomTabNavigator } from './BottomTabNavigator';
import { CounselorDetailScreen } from '../features/counselors/screens/CounselorDetailScreen';
import { CounselingSubjectScreen } from '../features/counseling/screens/CounselingSubjectScreen';
import { UnityEntryScreen } from '../features/counseling/screens/UnityEntryScreen';
import { LectureScreen } from '../features/philosophy/screens/LectureScreen';
import { StoryScreen } from '../features/story/screens/StoryScreen';
import { CatChatScreen } from '../features/story/screens/CatChatScreen';
import { CounselingRoomScreen } from '../features/counseling/screens/CounselingRoomScreen';
import { AddSubjectScreen } from '../features/subjects/screens/AddSubjectScreen';
import { CharacterSelectScreen } from '../features/character/screens/CharacterSelectScreen';
import { hasBirthData, useSubjectsStore } from '../features/subjects/store/subjectsStore';
import { LoginScreen } from '../features/auth/screens/LoginScreen';
import { AccountScreen } from '../features/profile/screens/AccountScreen';
import { DeleteAccountScreen } from '../features/profile/screens/DeleteAccountScreen';
import { LibraryScreen } from '../features/profile/screens/LibraryScreen';
import { MyInfoScreen } from '../features/profile/screens/MyInfoScreen';
import { MeditationRoomScreen } from '../features/meditation/screens/MeditationRoomScreen';
import { SleepGuideScreen } from '../features/meditation/screens/SleepGuideScreen';
import { TicketsScreen } from '../features/tickets/screens/TicketsScreen';
import { AttendanceScreen } from '../features/tickets/screens/AttendanceScreen';
import { JourneyCounselorScreen } from '../features/journey/screens/JourneyCounselorScreen';
import { JourneyProfileScreen } from '../features/journey/screens/JourneyProfileScreen';
import { JourneySajuScreen } from '../features/journey/screens/JourneySajuScreen';
import { JourneyPassScreen } from '../features/journey/screens/JourneyPassScreen';
import { JourneyScreen } from '../features/journey/screens/JourneyScreen';
import { JourneyResultScreen } from '../features/journey/screens/JourneyResultScreen';
import { JourneyEndingScreen } from '../features/journey/screens/JourneyEndingScreen';
import { JourneyCollectionScreen } from '../features/journey/screens/JourneyCollectionScreen';
import { ArchiveSectionScreen } from '../features/archive/screens/ArchiveSectionScreen';
import { LegalScreen } from '../features/profile/screens/LegalScreen';
import { NotificationsScreen } from '../features/notifications/screens/NotificationsScreen';
import { WorldScreen } from '../features/world/screens/WorldScreen';
import { MyRoomScreen } from '../features/myroom/screens/MyRoomScreen';
import { CafeScreen } from '../features/cafe/screens/CafeScreen';
import { GardenScreen } from '../features/garden/screens/GardenScreen';
import { MoktakScreen } from '../features/meditations/screens/MoktakScreen';
import { SnowMountainScreen } from '../features/meditations/screens/SnowMountainScreen';
import { useAuthStore } from '../features/auth/store/authStore';
import { AiConsentReviewScreen, AiConsentScreen } from '../features/consent/AiConsentScreen';
import { useAiConsentFor } from '../features/consent/aiConsentStore';

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * WHO THE APP IS FOR IS ASKED ONCE, AT THE START — not in the middle of choosing a counselor.
 *
 * The birth details used to be collected at the subject step, which put a data-entry form between
 * "I want to talk to Yuna" and talking to Yuna, and made the account holder's own entry the one
 * that could not simply be picked. An account is expected to already know who it belongs to by the
 * time anyone is choosing anything.
 *
 * The condition is `self` having usable birth data, not a "seen onboarding" flag: a flag can be
 * true while the data it stood for is gone, and this way clearing the details puts the question
 * back rather than leaving the app in a state it cannot read a chart from.
 */
export const RootNavigator: React.FC = () => {
  // SIGN-IN COMES BEFORE THE BIRTH DETAILS, and the order is not cosmetic: the chart is saved
  // against an account (`/api/v1/prayers/saju/save` keys on the account), so asking for a birth date first
  // would file the answer under whoever the app happened to be at the time — which used to be a
  // per-device `dev-` id the server only accepts in development.
  const userAuth = useAuthStore(s => s.userAuth);
  // PERMISSION BEFORE ANYTHING IS SENT (App Review 5.1.1(i)/5.1.2(i), 2026-11-04). Every signed-in
  // screen can reach a third-party AI (a question, a voice, a chart, a diary entry), so a signed-in
  // account that has not agreed sees ONLY the consent screen — and the privacy policy it links to.
  // `null` = the stored answer is still loading: treated as "not yet", never as yes.
  const consent = useAiConsentFor(userAuth);
  const needsConsent = userAuth != null && consent !== true;
  const self = useSubjectsStore(s => s.self);
  const deferred = useSubjectsStore(s => s.profileDeferred);
  // "Later" is honoured, but never silently: the counselor screen still refuses a consultation
  // with no chart and routes here, so deferring costs browsing nothing and hides nothing.
  const needsProfile = !hasBirthData(self) && !deferred;
  // Then the character, once (26-10). Keyed on having picked one, like the profile is keyed on data,
  // so an account from before this screen existed is asked on its next launch too.
  // 27-10: and once more for accounts that picked on the old card screen, so everyone meets the 3D
  // creator — `creatorSeen` is stored when the creator commits.
  const playerCharacter = useSubjectsStore(s => s.playerCharacter);
  const creatorSeen = useSubjectsStore(s => s.creatorSeen);
  const needsCharacter = !needsProfile && (!playerCharacter || !creatorSeen);

  return (
  <Stack.Navigator
    screenOptions={{
      headerShown: false,
      contentStyle: { backgroundColor: colors.bg },
      animation: 'slide_from_right',
      // EVERY SCREEN FOLLOWS THE PHONE (29-10): the 26-10 portrait-by-default lock is undone — the
      // tabs and menus turn with the phone again, as they did before (Info.plist's orientations).
    }}>
    {userAuth == null ? (
      <Stack.Screen name="Login" component={LoginScreen} options={{ animation: 'fade' }} />
    ) : null}
    {/* Keyed on being signed in: signing out (or deleting the account) from Account must drop every
        signed-in screen, not just slide Login in UNDER the one on top — without the key the stack
        kept Account showing, with no account behind it and no way back. */}
    {/* Withdrawing consent from My Page changes the key, which drops every signed-in screen and
        lands on the gate — the same mechanism as signing out. */}
    <Stack.Group navigationKey={userAuth == null ? 'signed-out' : needsConsent ? 'needs-consent' : 'signed-in'}>
    {needsConsent ? (
      <>
        <Stack.Screen name="AiConsent" component={AiConsentScreen} options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="Legal" component={LegalScreen} />
      </>
    ) : (
    <>
    {userAuth != null && needsProfile ? (
      <Stack.Screen name="ProfileSetup" component={AddSubjectScreen} options={{ animation: 'fade' }} />
    ) : null}
    {/* No swipe-back on any screen whose drag turns a 3D camera (30-10, "다른화면도 앵글돌릴때
        이전화면으로 안가게"): here the drag turns the character (CHARACTER_VIEW). */}
    {userAuth != null && needsCharacter ? (
      <Stack.Screen name="CharacterSetup" component={CharacterSelectScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    ) : null}
    <Stack.Screen name="Tabs" component={BottomTabNavigator} />
    <Stack.Screen name="Account" component={AccountScreen} />
    <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} />
    <Stack.Screen name="Notifications" component={NotificationsScreen} />
    <Stack.Screen name="Library" component={LibraryScreen} />
    <Stack.Screen name="MyInfo" component={MyInfoScreen} />
    {/* The creator turns its body with a one-finger drag over the whole screen: iOS 26's full-screen
        pop gesture took that drag as "back" and threw the edits away (review 27-10), as on the 3D rooms. */}
    <Stack.Screen name="CharacterSelect" component={CharacterSelectScreen} options={{ gestureEnabled: false }} />
    <Stack.Screen name="Tickets" component={TicketsScreen} />
    <Stack.Screen name="Attendance" component={AttendanceScreen} />
    <Stack.Screen name="JourneyProfile" component={JourneyProfileScreen} />
    <Stack.Screen name="JourneySaju" component={JourneySajuScreen} />
    <Stack.Screen name="JourneyPass" component={JourneyPassScreen} />
    <Stack.Screen name="JourneyCounselor" component={JourneyCounselorScreen} />
    {/* No swipe-back: a one-finger drag on the cabin turns the camera (useCabinCamera), and iOS 26's
        full-screen pop gesture took every rightward drag as "back". The header keeps its back button. */}
    <Stack.Screen name="Journey" component={JourneyScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="JourneyResult" component={JourneyResultScreen} options={{ animation: 'fade' }} />
    <Stack.Screen name="JourneyEnding" component={JourneyEndingScreen} options={{ animation: 'fade' }} />
    <Stack.Screen name="JourneyCollection" component={JourneyCollectionScreen} options={{ animation: 'fade' }} />
    <Stack.Screen name="ArchiveSection" component={ArchiveSectionScreen} />
    {/* Fade, like My Room: from the World the UnityView must mount into a settled screen. Pushed with
        the default slide (02-10) the room never answered MEDITATION_INIT while My Room, fading, did. */}
    {/* No swipe-back (30-10, "돌릴때 이전 화면으로 나가려는거 막아"): a sideways drag turns the camera
        round her; the way out is the back button. */}
    <Stack.Screen name="MeditationRoom" component={MeditationRoomScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="SleepGuide" component={SleepGuideScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* No swipe-back: the walk keys sit at the left edge, and a thumb on ◀ read as iOS's pop
        gesture (the cabin's lesson). The top bar's 2D button is the way out. */}
    <Stack.Screen name="World" component={WorldScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* No swipe-back: the stick sits at the left edge and a one-finger drag looks round the room
        (useMyRoomCamera) — the cabin's lesson. The top bar's back button returns to the world. */}
    <Stack.Screen name="MyRoom" component={MyRoomScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* My Room's rules: fade (the UnityView mounts into a settled screen), no swipe-back (the stick
        sits at the left edge and a one-finger drag looks round). The top bar's back is the way out. */}
    <Stack.Screen name="Cafe" component={CafeScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="Garden" component={GardenScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* Spec 010: the garden's rules — fade (the UnityView mounts into a settled screen), no
        swipe-back (the moktak's tap area reaches the screen's left edge). */}
    <Stack.Screen name="Moktak" component={MoktakScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="SnowMountain" component={SnowMountainScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* No swipe-back: a drag turns the lecture room's camera (LECTURE_CAMERA); the top bar's back is the way out. */}
    <Stack.Screen name="Lecture" component={LectureScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="Story" component={StoryScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    {/* Talking to the cat out loud. No swipe-back: a tap anywhere cuts him off mid-sentence, and
        leaving has to go through the top bar so the talk can end with his look back at it. */}
    <Stack.Screen name="CatChat" component={CatChatScreen} options={{ animation: 'fade', gestureEnabled: false }} />
    <Stack.Screen name="Legal" component={LegalScreen} />
    <Stack.Screen name="CounselorDetail" component={CounselorDetailScreen} />
    <Stack.Screen name="CounselingSubject" component={CounselingSubjectScreen} />
    {/* The same form as a modal, for every later edit — including from inside the consultation
        flow, which is why it is ALWAYS registered now. While it shared a name with the first-run
        screen it could not be, and navigating to it popped the stack back to first run. */}
    <Stack.Screen
      name="AddSubject"
      component={AddSubjectScreen}
      options={{ presentation: 'modal' }}
    />
    <Stack.Screen
      name="UnityEntry"
      component={UnityEntryScreen}
      options={{ animation: 'fade' }}
    />
    <Stack.Screen
      name="CounselingRoom"
      component={CounselingRoomScreen}
      options={{ animation: 'fade', gestureEnabled: false }}
    />
    <Stack.Screen name="AiConsentReview" component={AiConsentReviewScreen} />
    </>
    )}
    </Stack.Group>
  </Stack.Navigator>
  );
};
