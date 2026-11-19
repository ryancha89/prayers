import React, { useCallback, useMemo, useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius, spacing, typography } from '../../../shared/theme';
import { Text } from '../../../shared/components/Text';
import { Icon } from '../../../shared/components/Icon';
import { sfx } from '../../../shared/audio/sfx';
import { useLang, useT } from '../../../shared/i18n';
import { RootStackParamList } from '../../../navigation/types';
import { CATEGORIES, localizeCounselors } from '../../counselors/data/mockCounselors';
import { openCounselor } from '../../counselors/openCounselor';
import { CounselorGrid } from '../../counselors/components/CounselorGrid';
import { CategoryTabs } from '../../counselors/components/CategoryTabs';
import { HomeHeader } from '../../counselors/components/HomeHeader';
import { useConversationsStore } from '../../conversations/store/conversationsStore';
import { syncConversationsFromServer } from '../../conversations/syncConversations';
import { useCoins } from '../../coins/store/coinStore';
import { refreshCoins } from '../../coins/api/coinsApi';
import { refreshCounselorStats } from '../../counselors/api/counselorStats';
import { formatCoins } from '../../coins/format';
import { checkIn, fetchAttendance, type AttendanceStatus } from '../../tickets/api/attendance';
import { PRAYER_COIN_ART } from '../../tickets/assets/art';
import { JourneyHeroCard } from '../../journey/components/JourneyHeroCard';
import { useLiveTalkSupported } from '../../story/liveTalkSupport';
import { LectureSeriesCard } from '../../philosophy/components/LectureSeriesCard';
import { FeatureCard } from '../../../shared/components/FeatureCard';
import { NEWYEAR_2027, journeyEntryRoute } from '../../journey/data/journeys';
import { journeyActive, useJourneyPlayer } from '../../journey/player/journeyPlayer';
import { sleepAudio } from '../../meditation/sleepAudio';
import { StoryHeroCard } from '../../story/components/StoryHeroCard';

/** The sleep guide's card art: the breathing card's girl, asleep in the same room at night. */
const SLEEP_CARD_ART = require('../../meditation/assets/sleep_card.jpg');
// The room without anyone in it (30-10, "개인실에 캐릭터 안보이게"): the right of myroom_landscape.jpg —
// sofa, the waterfall windows — cropped clear of the old stand-in standing mid-room.
const MYROOM_CARD_ART = require('../../myroom/assets/myroom_card.jpg');

type Nav = NativeStackNavigationProp<RootStackParamList>;

export const HomeScreen: React.FC = () => {
  const navigation = useNavigation<Nav>();
  const t = useT();
  // The cat's story always opens; the "talk to him now" mic only when the server behind this
  // build actually serves a live talk (production does not yet). See story/liveTalkSupport.
  const liveTalk = useLiveTalkSupported();
  const lang = useLang();
  const [category, setCategory] = useState<string>('recommended');
  // Prayer Coins (10-15, the one currency) — the coin wallet. Null until the server has said.
  const coins = useCoins(s => s.balance);
  // The daily check-in: 20 PC a day. Null = not known yet, and then the card is not drawn at all
  // rather than guessing a state.
  const [attendance, setAttendance] = useState<AttendanceStatus | null>(null);
  const [attendMsg, setAttendMsg] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  // The season feature: a journey already under way resumes instead of asking for a guide again.
  const journeyRunning = useJourneyPlayer(s => journeyActive(s) && s.journeyId === NEWYEAR_2027.id);
  const order = useConversationsStore(s => s.order);
  const byId = useConversationsStore(s => s.byId);
  const roster = useMemo(() => localizeCounselors(lang), [lang]);
  const available = useMemo(
    // New counsellors lead the feed ("가장 위로 올려", 10-17); otherwise the roster's own order.
    () => roster
      .filter(c => c.category !== 'meditation' && !c.comingSoon)
      .sort((a, b) => Number(!!b.isNew) - Number(!!a.isNew)),
    [roster],
  );
  const meditationGuide = roster.find(c => c.category === 'meditation');
  // 전체 · 사주 · 강의 · 명상 (16-10, user: "메인화면에 전체 사주 강의 명상 챕터 추가"). The counsellor
  // categories come from who is on the roster; 강의 and 명상 are not counsellors and get a tab each
  // when there is something behind it. 전체 shows everything.
  // 스토리 (01-11, user: "메인 홈에 스토리 카테고리 추가") sits right after 전체: interactive stories
  // are not counsellors either, and the first one is new — it should be seen.
  const counselorTabs = CATEGORIES.filter(c =>
    c.key !== 'meditation' && (c.key === 'recommended' || available.some(person => person.category === c.key)),
  ).map(c => ({ key: c.key, label: c.key === 'recommended' ? t('home.all') : t(c.labelKey) }));
  const categories: { key: string; label: string }[] = [
    ...counselorTabs.slice(0, 1),
    { key: 'story', label: t('cat.story') },
    ...counselorTabs.slice(1),
    // The Schopenhauer series is recorded in every language the app offers.
    { key: 'lecture', label: t('cat.lecture') },
    ...(meditationGuide ? [{ key: 'meditation', label: t('cat.meditation') }] : []),
  ];
  const activeCategory = categories.some(c => c.key === category) ? category : 'recommended';
  const counselors = available.filter(c => activeCategory === 'recommended' || c.category === activeCategory);
  const showStory = activeCategory === 'recommended' || activeCategory === 'story';
  const showLecture = (activeCategory === 'recommended' || activeCategory === 'lecture');
  const showMeditation = !!meditationGuide && (activeCategory === 'recommended' || activeCategory === 'meditation');
  const recent = order.map(id => byId[id]).find(c =>
    c && Boolean(c.lastMessage || c.messages.length) && available.some(person => person.id === c.counselorId),
  );
  const recentCounselor = available.find(c => c.id === recent?.counselorId);

  useFocusEffect(useCallback(() => {
    const ac = new AbortController();
    // Refresh after a consultation or purchase; an unknown balance is never displayed as zero.
    void refreshCoins();
    fetchAttendance(ac.signal).then(status => {
      if (!ac.signal.aborted) setAttendance(status);
    });
    void syncConversationsFromServer(lang, ac.signal);
    // The cards' real "N회 상담" — a consultation just finished should show up when Home returns.
    void refreshCounselorStats(ac.signal);
    return () => ac.abort();
  }, [lang]));

  const onCheckIn = async () => {
    if (checking || !attendance) return;
    // Already done today: the card is the way to the calendar.
    if (attendance.checkedToday) {
      sfx.tap();
      navigation.navigate('Attendance');
      return;
    }
    sfx.select();
    setChecking(true);
    const r = await checkIn();
    setChecking(false);
    if (!r) return;
    setAttendance(a => (a ? { ...a, checkedToday: true, coinBalance: r.coinBalance ?? a.coinBalance } : a));
    if (r.coinBalance == null) void refreshCoins();
    setAttendMsg(r.granted > 0 ? t('home.attend.granted', { count: r.granted }) : t(r.ok ? 'home.attend.capped' : 'home.attend.done'));
    // "누르면 출석체크했습니다 하고 페이지 이동" — the page opens on the result and the calendar.
    navigation.navigate('Attendance', { justChecked: { granted: r.granted } });
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      <CounselorGrid
        counselors={counselors}
        onPressCounselor={c => openCounselor(navigation, c)}
        ListHeaderComponent={
          <View>
            <HomeHeader
              balanceLabel={coins == null ? t('tickets.title') : t('home.balance', { count: formatCoins(coins) })}
              onPressBalance={() => navigation.navigate('Tickets')}
              onPress3D={() => navigation.navigate('World')}
            />
            {attendance && (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: attendance.checkedToday }}
                disabled={checking}
                onPress={onCheckIn}
                style={({ pressed }) => [
                  styles.attend,
                  !attendance.checkedToday && styles.attendOpen,
                  pressed && styles.pressed,
                ]}>
                <Image
                  source={PRAYER_COIN_ART}
                  style={[styles.attendTicket, attendance.checkedToday && styles.attendTicketDone]}
                  resizeMode="contain"
                />
                <View style={styles.cardBody}>
                  <Text style={styles.eyebrow}>{t('home.attend.title')}</Text>
                  <Text style={attendance.checkedToday ? styles.attendDone : styles.name}>
                    {attendMsg ??
                      (attendance.checkedToday
                        ? t('home.attend.done')
                        : attendance.dailyCoins > 0
                          ? t('home.attend.cta', { count: attendance.dailyCoins })
                          : t('home.attend.ctaFull'))}
                  </Text>
                </View>
              </Pressable>
            )}
            {recent && recentCounselor && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t('home.resume')} · ${recentCounselor.name}`}
                style={({ pressed }) => [styles.resume, pressed && styles.pressed]}
                onPress={() => {
                  sfx.tap();
                  navigation.navigate('UnityEntry', {
                    counselorId: recent.counselorId,
                    subjectId: recent.subjectId ?? 'self',
                    resuming: true,
                  });
                }}>
                {recentCounselor.avatarImage ? (
                  <Image source={recentCounselor.avatarImage} style={styles.avatar} />
                ) : <Icon name="chat" size={28} color={colors.violetSoft} />}
                <View style={styles.cardBody}>
                  <Text style={styles.eyebrow}>{t('home.resume')}</Text>
                  <Text style={styles.name}>{recentCounselor.name}</Text>
                  <Text style={styles.preview} numberOfLines={1}>{recent.lastTopicSummary || recent.lastMessage}</Text>
                </View>
                <Icon name="play" size={20} color={colors.violetSoft} />
              </Pressable>
            )}
            <JourneyHeroCard
              journey={NEWYEAR_2027}
              inProgress={journeyRunning}
              onPress={() => {
                sfx.select();
                if (journeyRunning) navigation.navigate('Journey');
                // A journey sold whole goes through its boarding pass; 2027 is free to board (coins
                // by the moment, 01-10) and goes straight to choosing the guide.
                else navigation.navigate(journeyEntryRoute(NEWYEAR_2027), { journeyId: NEWYEAR_2027.id });
              }}
            />
            <Text style={styles.title}>{t('home.prompt')}</Text>
            <Text style={styles.intro}>{t('home.intro')}</Text>
            <View style={styles.filters}>
              <CategoryTabs
                categories={categories}
                active={activeCategory}
                onChange={setCategory}
              />
            </View>
          </View>
        }
        ListFooterComponent={showLecture || showMeditation || showStory ? (
          <View>
          {/* Under 스토리 the counsellor grid above is empty, so the story sits right under the tabs. */}
          {showStory && (
            <StoryHeroCard
              onOpen={() => { sfx.select(); navigation.navigate('Story', { storyId: 'cheese' }); }}
              onTalk={liveTalk ? () => { sfx.select(); navigation.navigate('CatChat'); } : undefined}
            />
          )}
          {/* Straight into My Room from Home (30-10, "메인화면에 개인실로 가는 것도 만들어줘"), not only
              through the World's door. Recommended only: it is the player's own room, not a category. */}
          {activeCategory === 'recommended' && (
            <FeatureCard
              testID="home-myroom"
              image={MYROOM_CARD_ART}
              badge={t('world.zone.myroom.sub')}
              title={t('world.zone.myroom')}
              tagline={t('world.myroom.line')}
              cta={t('world.myroom.cta')}
              onPress={() => { sfx.tap(); navigation.navigate('MyRoom'); }}
            />
          )}
          {showLecture && (
            <LectureSeriesCard
              onOpen={(chapter, line) => { sfx.select(); navigation.navigate('Lecture', { chapter, line }); }}
            />
          )}
          {showMeditation && meditationGuide?.cardImage && (
            <FeatureCard
              testID="meditation-card"
              image={meditationGuide.cardImage}
              badge={t('home.meditation')}
              title={t('home.breathe')}
              tagline={t('med.subtitle')}
              cta={t('med.start')}
              onPress={() => { sfx.tap(); navigation.navigate('MeditationRoom'); }}
            />
          )}
          {/* The sleep guide, directly under the breathing card and in its exact shape. Hidden on a
              build without the sound module: a card that opens onto silence is worse than none. */}
          {showMeditation && sleepAudio.available() && (
            <FeatureCard
              testID="home-sleep"
              image={SLEEP_CARD_ART}
              badge={t('home.sleepHint')}
              title={t('home.sleep')}
              tagline={t('sleep.line')}
              cta={t('med.start')}
              onPress={() => { sfx.tap(); navigation.navigate('SleepGuide'); }}
            />
          )}
          </View>
        ) : undefined}
      />
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  resume: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    padding: spacing.lg, marginBottom: spacing.xl,
    backgroundColor: colors.violetDim, borderRadius: radius.lg,
  },
  avatar: { width: 52, height: 52, borderRadius: 26 },
  attend: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    padding: spacing.lg, marginBottom: spacing.md,
    backgroundColor: colors.card, borderRadius: radius.lg,
  },
  // Not yet checked in: gold-edged, so it reads as something to press today.
  attendOpen: { borderWidth: 1, borderColor: colors.gold },
  attendTicket: { width: 34, height: 34 },
  attendTicketDone: { opacity: 0.45 },
  attendDone: { ...typography.body, color: colors.textSecondary },
  cardBody: { flex: 1, gap: spacing.xs },
  eyebrow: { ...typography.tiny, color: colors.violetSoft },
  name: { ...typography.h3, color: colors.textPrimary },
  preview: { ...typography.caption, color: colors.textSecondary },
  title: { ...typography.h2, color: colors.textPrimary },
  intro: { ...typography.body, color: colors.textSecondary, marginTop: spacing.sm },
  filters: { marginHorizontal: -spacing.lg, marginTop: spacing.md, marginBottom: spacing.sm },
  pressed: { opacity: 0.7 },
});
