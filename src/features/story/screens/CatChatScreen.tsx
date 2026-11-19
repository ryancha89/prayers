import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated, Easing, Keyboard, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet,
  TextInput, View,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { absoluteFill, colors, radius, spacing, typography } from '../../../shared/theme';
import { Text } from '../../../shared/components/Text';
import { Icon } from '../../../shared/components/Icon';
import { GradientScrim } from '../../../shared/components/GradientScrim';
import { sfx } from '../../../shared/audio/sfx';
import { useLang, useT } from '../../../shared/i18n';
import { StoryScene } from '../components/StoryScene';
import { UnityHost } from '../../counseling/components/UnityHost';
import { useCheeseRoom } from '../unity/cheeseRoom';
import { useLiveTalkSupported } from '../liveTalkSupport';
import type { Expression } from '../data/plates';
import { useStoryStore } from '../store/storyStore';
import { talkSummary, type TalkSummary } from '../api/catLiveApi';
import * as liveVoice from '../voice/liveVoice';
import * as speech from '../voice/storySpeech';
import { useLiveTalk } from '../voice/useLiveTalk';
import type { LogEntry, Mood } from '../types';

const CAT_ORANGE = '#F0954A';
/** The server keeps the last 16 turns; sending more is bytes the model never reads. */
const HISTORY_MAX = 16;

/**
 * 「치즈와 이야기하기」 — talking to the cat OUT LOUD, outside the story.
 *
 * The story (StoryScreen) is a chapter with a script: beats to tap through, scenes that move on,
 * choices that branch. This screen has none of that. It is the cat on the sofa and a microphone:
 * the player speaks, he answers in his own voice, and the moment he stops the mic opens again — no
 * send button between turns, nothing to tap to continue. Tapping him cuts him off mid-sentence,
 * because that is what talking over someone is.
 *
 * Under it: `useLiveTalk` (the listen → think → speak loop) over `cat_chat/live`, which streams his
 * answer sentence by sentence with each sentence's voice already made. The keyboard is still there
 * for a phone that cannot use its microphone, or a player who would rather type.
 *
 * Leaving ends the talk with his own look back at it (`cat_chat/summary`) — what was talked about,
 * in his voice. Not a score: see Prayers::CatChatSummary for why.
 */
export const CatChatScreen: React.FC = () => {
  const navigation = useNavigation();
  const t = useT();
  const lang = useLang();
  const insets = useSafeAreaInsets();

  const storedName = useStoryStore(s => s.catName ?? s.saves['cheese-1']?.state.catName ?? null);
  const setCatName = useStoryStore(s => s.setCatName);
  const duplex = useStoryStore(s => s.bargeIn);
  const setDuplex = useStoryStore(s => s.setBargeIn);

  const [log, setLog] = useState<LogEntry[]>([]);
  const [catLine, setCatLine] = useState<string | null>(null);
  const [action, setAction] = useState<string | null>(null);
  const [mine, setMine] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [mood, setMood] = useState<Mood>('idle');
  const [expression, setExpression] = useState<Expression>('idle');
  const [input, setInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [summary, setSummary] = useState<TalkSummary | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  const logRef = useRef<LogEntry[]>([]);
  logRef.current = log;
  const startedAt = useRef(Date.now());
  const catLabel = storedName || t('story.cat');

  const append = useCallback((entry: LogEntry) => setLog(l => [...l, entry]), []);
  /** Sentences already on screen from `onEarlyLine`, in order, waiting for their voice to start.
   *  `onCatLine` fires again for the same words when it does, and must not log them twice. */
  const shownEarly = useRef<string[]>([]);
  /** Held in a ref because `talk`'s callbacks are built once and the room is not. */
  const roomRef = useRef<ReturnType<typeof useCheeseRoom> | null>(null);

  const talk = useLiveTalk({
    lang,
    stage: null,
    catName: storedName,
    duplex,
    getHistory: () => logRef.current
      .filter(e => e.role === 'me' || e.role === 'cat')
      .slice(-HISTORY_MAX)
      .map(e => ({ role: e.role === 'me' ? 'user' : 'cat', text: e.text })),
    onSaid: text => {
      setError(null);
      setMine(text);
      setCatLine(null);
      setAction(null);
      shownEarly.current = [];
      append({ role: 'me', text });
    },
    onAction: text => {
      setAction(text);
      append({ role: 'action', text });
    },
    // His words, the moment the model has written them — about a second before he can say them.
    onEarlyLine: (_index, text) => {
      shownEarly.current.push(text);
      setCatLine(text);
      append({ role: 'cat', text });
    },
    onCatLine: (text, clip) => {
      setCatLine(text);
      if (shownEarly.current[0] === text) shownEarly.current.shift();
      else append({ role: 'cat', text });
      // The 3D cat's mouth runs on the clip's envelope: the audio plays here, not in Unity. It is
      // sent when the voice STARTS, never from onEarlyLine: there is nothing to lip-sync to yet.
      roomRef.current?.sentence(text, clip);
    },
    onMeta: meta => {
      setMood(meta.mood);
      setSuggestions(meta.suggestions);
      if (meta.name && meta.name !== storedName) setCatName(meta.name);
    },
    onError: kind => setError(t(kind === 'limit' ? 'story.limit'
      : kind === 'offline' ? 'story.offline'
      : kind === 'unsupported' ? 'story.noLiveTalk'
      : 'story.error')),
  });

  // THE 3D CAT (17-11). Unity is the cat on the sofa; this screen keeps the microphone, the words
  // and the voice. The drawn plate below stays until CHEESE_READY — and for good if Unity never
  // answers, which is the lecture room's rule and the reason a missing room is not a blank screen.
  const room = useCheeseRoom({ lang, catName: storedName ?? '', state: talk.state });
  roomRef.current = room;

  // His face: the mouth follows the loudness of what he is saying, eyes blink in the gaps.
  useEffect(() => {
    let blinkUntil = 0;
    let nextBlink = Date.now() + 2500;
    let flap = false;
    const id = setInterval(() => {
      const now = Date.now();
      const speakingNow = liveVoice.level() > 0.12;
      if (now >= nextBlink && !speakingNow) {
        blinkUntil = now + 140;
        nextBlink = now + 2600 + Math.random() * 3200;
      }
      flap = speakingNow ? !flap : false;
      if (now < blinkUntil) setExpression('blink');
      else if (mood === 'smug' && !flap && !speakingNow) setExpression('smug');
      else setExpression(flap ? 'talk' : 'idle');
    }, 120);
    return () => clearInterval(id);
  }, [mood]);

  // A server with no `cat_chat/live` (production, today) cannot hold this talk at all. The entry
  // on the home card is already hidden for it; this is for the way in that is left — a deep link,
  // or a server that stopped answering between the card and here. Say so and keep the mic shut,
  // rather than open it and let him fail to reply. See liveTalkSupport.
  const supported = useLiveTalkSupported();
  useEffect(() => {
    if (!supported) {
      talk.stop();
      setError(t('story.noLiveTalk'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supported]);

  const begin = () => {
    if (!supported) {
      setError(t('story.noLiveTalk'));
      return;
    }
    sfx.select();
    startedAt.current = Date.now();
    talk.start();
  };

  const sendTyped = (text: string) => {
    const line = text.trim();
    if (!line) return;
    sfx.send();
    Keyboard.dismiss();
    setInput('');
    talk.say(line);
  };

  /** Leaving: his look back at the talk first, then out. */
  const leave = useCallback(async () => {
    sfx.back();
    talk.stop();
    const said = logRef.current.filter(e => e.role === 'me').length;
    if (said < 2) {
      navigation.goBack();
      return;
    }
    setEnding(true);
    const card = await talkSummary({
      history: logRef.current
        .filter(e => e.role === 'me' || e.role === 'cat')
        .map(e => ({ role: e.role === 'me' ? 'user' : 'cat', text: e.text })),
      catName: storedName,
      lang,
      seconds: (Date.now() - startedAt.current) / 1000,
    });
    setEnding(false);
    if (!card) {
      navigation.goBack();
      return;
    }
    setSummary(card);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, navigation, storedName]);

  useEffect(() => () => liveVoice.stop(), []);

  const hint = useMemo(() => {
    switch (talk.state) {
      case 'listening': return t('cat.listening');
      case 'thinking': return t('cat.thinking', { name: catLabel });
      case 'speaking': return t('cat.tapToCutIn');
      default: return t('cat.micIdle');
    }
  }, [talk.state, t, catLabel]);

  return (
    <View style={styles.root}>
      {room.attempted && <UnityHost style={StyleSheet.absoluteFill} />}
      {!room.ready && <StoryScene plate="sofa" expression={expression} />}
      <GradientScrim height={440} opacity={0.94} />

      {/* Tapping him cuts him off — the only way to interrupt that works on every phone. */}
      <Pressable style={StyleSheet.absoluteFill} onPress={() => { if (talk.state !== 'off') talk.interrupt(); }}
        accessibilityRole="button" accessibilityLabel={t('cat.tapToCutIn')} />

      <SafeAreaView edges={['top']} style={styles.topBar} pointerEvents="box-none">
        <Pressable hitSlop={12} style={styles.roundBtn} onPress={leave}
          accessibilityRole="button" accessibilityLabel={t('story.exit')}>
          <Icon name="close" size={18} color="#fff" />
        </Pressable>
        <View style={styles.titlePill}>
          <Text style={styles.titleText} numberOfLines={1}>{t('cat.title', { name: catLabel })}</Text>
        </View>
        <Pressable hitSlop={10} style={styles.roundBtn} onPress={() => setLogOpen(true)}
          accessibilityRole="button" accessibilityLabel={t('story.log')}>
          <Icon name="book" size={18} color="#fff" />
        </Pressable>
        <Pressable hitSlop={10} style={styles.roundBtn} onPress={() => { sfx.tap(); setDuplex(!duplex); }}
          accessibilityRole="switch" accessibilityState={{ checked: duplex }}
          accessibilityLabel={t('cat.bargeIn')}>
          <Icon name="mic" size={18} color={duplex ? CAT_ORANGE : 'rgba(255,255,255,0.4)'} />
        </Pressable>
      </SafeAreaView>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.bottom} pointerEvents="box-none">
        <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, spacing.lg) }]} pointerEvents="box-none">
          {!!mine && <Text style={styles.mine} numberOfLines={2}>{mine}</Text>}
          {(action || catLine) && (
            <View style={styles.bubble}>
              <Text style={styles.who}>{catLabel}</Text>
              {!!action && <Text style={styles.action}>({action})</Text>}
              {!!catLine && <Text style={styles.said}>{catLine}</Text>}
            </View>
          )}

          <View style={styles.statusRow}>
            {talk.state === 'listening' && <PulseDot />}
            <Text style={styles.status} numberOfLines={2}>
              {talk.heard.trim() ? talk.heard : hint}
            </Text>
          </View>

          {!!error && <Text style={styles.error}>{error}</Text>}

          {suggestions.length > 0 && talk.state !== 'speaking' && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.chips}>
              {suggestions.map(s => (
                <Pressable key={s} style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
                  onPress={() => sendTyped(s)} accessibilityRole="button">
                  <Text style={styles.chipText}>{s}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}

          <View style={styles.inputRow}>
            <TextInput
              value={input}
              onChangeText={setInput}
              placeholder={t('story.inputPlaceholder', { name: catLabel })}
              placeholderTextColor="rgba(255,255,255,0.45)"
              style={styles.input}
              maxLength={300}
              returnKeyType="send"
              onSubmitEditing={() => sendTyped(input)}
              blurOnSubmit={false}
            />
            {input.trim() ? (
              <Pressable onPress={() => sendTyped(input)}
                style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
                accessibilityRole="button" accessibilityLabel={t('story.send')}>
                <Icon name="send" size={18} color="#fff" />
              </Pressable>
            ) : (
              <Pressable onPress={() => (talk.state === 'off' ? begin() : talk.stop())}
                disabled={!speech.available()}
                style={({ pressed }) => [styles.btn, talk.state !== 'off' && styles.btnOn,
                  !speech.available() && styles.btnOff, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={t(talk.state === 'off' ? 'cat.startTalking' : 'story.micStop')}>
                <Icon name={talk.state === 'off' ? 'mic' : 'stop'} size={18} color="#fff" />
              </Pressable>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>

      {talk.state === 'off' && !summary && !ending && log.length === 0 && (
        <View style={styles.introCard}>
          <Text style={styles.introTitle}>{t('cat.title', { name: catLabel })}</Text>
          <Text style={styles.introBody}>{t('cat.intro', { name: catLabel })}</Text>
          <Pressable style={({ pressed }) => [styles.cta, pressed && styles.pressed]} onPress={begin}
            accessibilityRole="button">
            <Icon name="mic" size={14} color="#1A1330" />
            <Text style={styles.ctaText}>{t('cat.startTalking')}</Text>
          </Pressable>
          <Pressable onPress={() => { sfx.tap(); talk.stop(); }} accessibilityRole="button">
            <Text style={styles.introType}>{t('cat.orType')}</Text>
          </Pressable>
        </View>
      )}

      {ending && (
        <View style={styles.introCard} pointerEvents="none">
          <Text style={styles.introBody}>{t('cat.wrapping')}</Text>
        </View>
      )}

      {summary && (
        <View style={styles.summaryBackdrop}>
          <View style={styles.summaryCard}>
            <Text style={styles.summaryTitle}>{t('cat.summaryTitle', { name: catLabel })}</Text>
            {summary.note.map((line, i) => <Text key={i} style={styles.summaryNote}>{line}</Text>)}
            {summary.topics.length > 0 && (
              <View style={styles.topics}>
                {summary.topics.map(topic => (
                  <View key={topic} style={styles.topic}><Text style={styles.topicText}>{topic}</Text></View>
                ))}
              </View>
            )}
            <Text style={styles.summaryStat}>
              {t('cat.summaryStat', { minutes: Math.max(1, Math.round(summary.seconds / 60)), turns: summary.turns })}
            </Text>
            <Pressable style={({ pressed }) => [styles.cta, pressed && styles.pressed]}
              onPress={() => { sfx.select(); navigation.goBack(); }} accessibilityRole="button">
              <Text style={styles.ctaText}>{t('story.close')}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {logOpen && (
        <Pressable style={styles.logBackdrop} onPress={() => setLogOpen(false)}>
          <View style={[styles.logSheet, { paddingBottom: insets.bottom + spacing.lg }]}>
            <View style={styles.logHead}>
              <Text style={styles.logTitle}>{t('story.log')}</Text>
              <Pressable hitSlop={12} onPress={() => setLogOpen(false)} accessibilityLabel={t('story.close')}>
                <Icon name="close" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <ScrollView contentContainerStyle={styles.logBody}>
              {log.map((e, i) => (
                <View key={i} style={[styles.logLine, e.role === 'me' && styles.logMine]}>
                  {e.role === 'cat' && <Text style={styles.logWho}>{catLabel}</Text>}
                  <Text style={e.role === 'action' ? styles.logAction : e.role === 'me' ? styles.logMeText : styles.logCatText}>
                    {e.role === 'action' ? `(${e.text})` : e.text}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </Pressable>
      )}
    </View>
  );
};

/** The mic is open: something has to move, or a quiet room looks like a dead screen. */
const PulseDot: React.FC = () => {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 700, easing: Easing.out(Easing.quad), useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 700, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[styles.dot, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.35, 1] }) }]} />;
};

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#120C08' },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
  roundBtn: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  titlePill: { flex: 1, paddingHorizontal: spacing.md },
  titleText: { ...typography.caption, color: 'rgba(255,255,255,0.85)' },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  dock: { paddingHorizontal: spacing.lg, gap: spacing.sm },
  mine: { ...typography.caption, color: 'rgba(255,255,255,0.6)', textAlign: 'right' },
  bubble: {
    backgroundColor: 'rgba(18,12,8,0.86)', borderRadius: radius.lg, padding: spacing.lg, gap: 4,
    borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(240,149,74,0.35)',
  },
  who: { ...typography.tiny, color: CAT_ORANGE, fontWeight: '800' },
  action: { ...typography.caption, color: 'rgba(255,255,255,0.6)', fontStyle: 'italic' },
  said: { ...typography.body, color: '#fff' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 20 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: CAT_ORANGE },
  status: { ...typography.caption, color: 'rgba(255,255,255,0.7)', flex: 1 },
  error: { ...typography.caption, color: '#F2A2A2' },
  chips: { gap: spacing.sm, paddingVertical: 2 },
  chip: {
    paddingHorizontal: spacing.lg, height: 34, borderRadius: 17, justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  chipText: { ...typography.caption, color: '#fff' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  input: {
    flex: 1, height: 46, borderRadius: 23, paddingHorizontal: spacing.lg, color: '#fff',
    backgroundColor: 'rgba(255,255,255,0.12)', ...typography.body,
  },
  btn: {
    width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: CAT_ORANGE,
  },
  btnOn: { backgroundColor: '#C0392B' },
  btnOff: { backgroundColor: 'rgba(255,255,255,0.12)' },
  pressed: { opacity: 0.85 },
  introCard: {
    position: 'absolute', left: spacing.lg, right: spacing.lg, top: '28%', padding: spacing.xl,
    borderRadius: radius.lg, backgroundColor: 'rgba(18,12,8,0.92)', gap: spacing.md, alignItems: 'center',
  },
  introTitle: { ...typography.h2, color: '#fff', textAlign: 'center' },
  introBody: { ...typography.caption, color: 'rgba(255,255,255,0.78)', textAlign: 'center' },
  introType: { ...typography.caption, color: 'rgba(255,255,255,0.5)', textDecorationLine: 'underline' },
  cta: {
    flexDirection: 'row', gap: spacing.sm, height: 46, borderRadius: 23, alignSelf: 'stretch',
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.gold,
  },
  ctaText: { ...typography.bodyStrong, color: '#1A1330' },
  summaryBackdrop: { ...absoluteFill, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: spacing.lg },
  summaryCard: { borderRadius: radius.lg, backgroundColor: '#1B140F', padding: spacing.xl, gap: spacing.md },
  summaryTitle: { ...typography.h2, color: '#fff' },
  summaryNote: { ...typography.body, color: 'rgba(255,255,255,0.9)' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  topic: { paddingHorizontal: spacing.md, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: 'rgba(240,149,74,0.22)' },
  topicText: { ...typography.tiny, color: CAT_ORANGE, fontWeight: '700' },
  summaryStat: { ...typography.caption, color: colors.textSecondary },
  logBackdrop: { ...absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' },
  logSheet: { backgroundColor: '#1B140F', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, maxHeight: '70%' },
  logHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg },
  logTitle: { ...typography.bodyStrong, color: '#fff' },
  logBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  logLine: { gap: 2, alignItems: 'flex-start' },
  logMine: { alignItems: 'flex-end' },
  logWho: { ...typography.tiny, color: CAT_ORANGE, fontWeight: '800' },
  logCatText: { ...typography.caption, color: 'rgba(255,255,255,0.88)' },
  logMeText: { ...typography.caption, color: CAT_ORANGE },
  logAction: { ...typography.caption, color: 'rgba(255,255,255,0.55)', fontStyle: 'italic' },
});
