import { useCallback, useEffect, useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioPlayer, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { SentenceSplitter, speakable, synthesize, transcribe, VoiceError } from '../voice';
import { easeInOut, easeOut, fonts, springs, useTheme } from '../theme';
import { PressableScale, usePresence, useSystemReducedMotion } from './Motion';

export type AskHooks = { onToken: (t: string) => void; onEnd: (error: string | null) => void };

type Phase = 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'paused' | 'error';

type Props = {
  visible: boolean;
  modelName: string;
  onClose: () => void;
  /** Metni sohbete gönderir; yanıt akarken onToken çağrılır. Bitince onEnd. */
  ask: (text: string, hooks: AskHooks) => void;
  /** Konuşmayı durdurur (sözünü kesince). */
  stopAnswer: () => void;
};

// Konuşma eşiği (dBFS) ortam gürültüsüne göre ayarlanır: gürültü tabanının 12 dB üstü, bu sınırlar içinde.
// Konuşma başladıktan sonra 1,1 sn sessizlik = bitti.
const SPEECH_DB_MIN = -42;
const SPEECH_DB_MAX = -22;
const SILENCE_MS = 1100;
const MAX_LISTEN_MS = 30000;
const NO_SPEECH_MS = 9000;

const LABELS: Record<Phase, string> = {
  starting: 'Hazırlanıyor',
  listening: 'Dinliyorum',
  transcribing: 'Anlamaya çalışıyorum',
  thinking: 'Düşünüyorum',
  speaking: 'Konuşuyor',
  paused: 'Duraklatıldı',
  error: 'Bir sorun oldu',
};

const recordOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  sampleRate: 16000,
  bitRate: 48000,
  isMeteringEnabled: true,
};

export function VoiceMode({ visible, modelName, onClose, ask, stopAnswer }: Props) {
  const t = useTheme();
  const insets = useSafeAreaInsets();
  const recorder = useAudioRecorder(recordOptions);
  const recState = useAudioRecorderState(recorder, 80);
  const player = useAudioPlayer(null);

  const [phase, setPhase] = useState<Phase>('starting');
  const [heard, setHeard] = useState('');
  const [reply, setReply] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [spoke, setSpoke] = useState(false);

  const level = useSharedValue(0);
  const phaseRef = useRef<Phase>('starting');
  const session = useRef(0); // her yeni tur/iptal bunu artırır; eski işlerin sonuçları yok sayılır
  const vad = useRef({ started: 0, spokeAt: 0, lastLoud: 0 });
  const noiseFloor = useRef<number | null>(null);
  // Konuşmayı kendi sunucumuzdaki Kulak yazıya çevirir. Sunucuya ulaşılamazsa telefonun tanıyıcısına geçeriz.
  const native = useRef(false);
  const kulakFailed = useRef(false);
  const [engine, setEngine] = useState<'kulak' | 'phone'>('kulak');
  const pickEngine = (e: 'kulak' | 'phone') => {
    native.current = e === 'phone';
    setEngine(e);
  };
  const finalSent = useRef(false);

  // Seslendirme sırası
  const textQ = useRef<string[]>([]);
  const audioQ = useRef<{ uri: string | null; text: string }[]>([]);
  // Ekrandaki yanıt: yalnızca seslendirilmeye başlanan kısım, kelime kelime konuşma hızında açılır
  const spoken = useRef('');
  const revealTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const synthBusy = useRef(false);
  const playing = useRef(false);
  const answerDone = useRef(false);
  const splitter = useRef(new SentenceSplitter());

  const go = useCallback((p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  }, []);

  const resetSpeech = () => {
    textQ.current = [];
    audioQ.current = [];
    spoken.current = '';
    if (revealTimer.current) clearInterval(revealTimer.current);
    revealTimer.current = null;
    synthBusy.current = false;
    playing.current = false;
    answerDone.current = false;
    splitter.current = new SentenceSplitter();
  };

  const startListening = useCallback(async () => {
    const my = ++session.current;
    setHeard('');
    setSpoke(false);
    finalSent.current = false;
    vad.current = { started: Date.now(), spokeAt: 0, lastLoud: 0 };
    if (native.current) {
      try {
        ExpoSpeechRecognitionModule.start({
          lang: 'tr-TR',
          interimResults: true,
          continuous: true, // Android'de bip sesini kapatır; ilk kesin sonuçta biz durdururuz
          addsPunctuation: true,
          maxAlternatives: 1,
          volumeChangeEventOptions: { enabled: true, intervalMillis: 80 },
          androidIntentOptions: { EXTRA_LANGUAGE_MODEL: 'web_search' },
        });
        go('listening');
        return;
      } catch {
        pickEngine('kulak');
      }
    }
    // Hemen durum değiştiririz: yanıt biterken ikinci bir "yeniden dinle" çağrısı gelirse yok sayılsın
    go('starting');
    try {
      noiseFloor.current = null;
      await recorder.stop().catch(() => {}); // yarım kalmış bir hazırlık varsa bırakır
      if (my !== session.current) return;
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: false });
      await recorder.prepareToRecordAsync();
      if (my !== session.current) return;
      recorder.record();
      vad.current.started = Date.now(); // yavaş açılan mikrofon bekleme süresinden yemesin
      go('listening');
    } catch {
      if (my !== session.current) return;
      setError('Mikrofon başlatılamadı.');
      go('error');
    }
  }, [recorder, go]);

  const finishTurn = useCallback(() => {
    if (!visible) return;
    startListening();
  }, [visible, startListening]);

  // --- Seslendirme hattı: metin → ses (bir adım önden) → çal ---
  /** Bir parçanın metnini, sesi sürerken kelime kelime ekrana döker. */
  const reveal = useCallback((text: string, seconds: number) => {
    if (revealTimer.current) clearInterval(revealTimer.current);
    const base = spoken.current ? spoken.current + ' ' : '';
    const words = text.split(/\s+/).filter(Boolean);
    spoken.current = base + words.join(' ');
    let i = 0;
    const step = Math.max(60, Math.min(400, (seconds * 1000) / Math.max(1, words.length)));
    const tick = () => {
      i++;
      setReply(base + words.slice(0, i).join(' '));
      if (i >= words.length && revealTimer.current) {
        clearInterval(revealTimer.current);
        revealTimer.current = null;
      }
    };
    tick();
    revealTimer.current = setInterval(tick, step);
  }, []);

  const playNext = useCallback(() => {
    if (playing.current) return;
    const item = audioQ.current.shift();
    if (!item) {
      if (answerDone.current && !synthBusy.current && textQ.current.length === 0 && (phaseRef.current === 'speaking' || phaseRef.current === 'thinking')) {
        finishTurn();
      }
      return;
    }
    if (!item.uri) {
      // Seslendirilemeyen parça: metni hemen gösterip sıradakine geçeriz
      if (phaseRef.current !== 'speaking') go('speaking');
      if (revealTimer.current) {
        clearInterval(revealTimer.current);
        revealTimer.current = null;
      }
      spoken.current = spoken.current ? `${spoken.current} ${item.text}` : item.text;
      setReply(spoken.current);
      playNext();
      return;
    }
    playing.current = true;
    if (phaseRef.current !== 'speaking') go('speaking');
    player.replace({ uri: item.uri });
    player.play();
    // Konuşma hızı ~14 karakter/sn; gerçek süre gelince düzeltmeye gerek kalmayacak kadar yakın
    reveal(item.text, Math.max(0.6, item.text.length / 14));
  }, [player, go, finishTurn, reveal]);

  const pump = useCallback(() => {
    if (synthBusy.current || audioQ.current.length >= 2) return;
    const next = textQ.current.shift();
    if (!next) {
      playNext();
      return;
    }
    const my = session.current;
    synthBusy.current = true;
    synthesize(next)
      .then((uri) => {
        if (my !== session.current) return;
        audioQ.current.push({ uri, text: next });
      })
      .catch(() => {
        if (my === session.current) audioQ.current.push({ uri: null, text: next });
      })
      .finally(() => {
        if (my !== session.current) return;
        synthBusy.current = false;
        playNext();
        pump();
      });
  }, [playNext]);

  useEffect(() => {
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.didJustFinish) {
        playing.current = false;
        playNext();
        pump();
      }
    });
    return () => sub.remove();
  }, [player, playNext, pump]);

  // --- Bir tur: söylenen metni sohbete gönder, yanıtı seslendir ---
  const handleText = useCallback(
    async (text: string) => {
      const my = session.current;
      setHeard(text);
      setReply('');
      resetSpeech();
      go('thinking');
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      ask(text, {
        onToken: (x) => {
          if (my !== session.current) return;
          for (const s of splitter.current.push(x)) if (speakable(s)) textQ.current.push(s);
          pump();
        },
        onEnd: (err) => {
          if (my !== session.current) return;
          for (const s of splitter.current.flush()) if (speakable(s)) textQ.current.push(s);
          answerDone.current = true;
          if (err) {
            setReply(spoken.current);
            setError(err);
            go('error');
            return;
          }
          pump();
          playNext();
        },
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ask, go, pump, playNext],
  );

  /** Kaydı sunucudaki Kulak ile yazıya çevirir. */
  const endRecording = useCallback(async () => {
    const my = session.current;
    go('transcribing');
    try {
      await recorder.stop();
      const uri = recorder.uri;
      if (!uri) throw new VoiceError('Kayıt bulunamadı.');
      const text = await transcribe(uri);
      if (my !== session.current) return;
      kulakFailed.current = false;
      if (!text) return startListening();
      handleText(text);
    } catch (e) {
      if (my !== session.current) return;
      if (!kulakFailed.current) {
        // Bu tur kayboldu; telefonun tanıyıcısıyla yeniden dinleriz
        kulakFailed.current = true;
        pickEngine('phone');
        startListening();
        return;
      }
      setError(e instanceof VoiceError ? e.message : 'Ses anlaşılamadı.');
      go('error');
    }
  }, [recorder, go, startListening, handleText]);

  // --- Telefonun konuşma tanıması ---
  const finishNative = (text: string) => {
    if (finalSent.current) return;
    finalSent.current = true;
    ExpoSpeechRecognitionModule.abort();
    level.set(withSpring(0, springs.settle));
    const clean = text.trim();
    if (clean) handleText(clean);
    else startListening();
  };

  useSpeechRecognitionEvent('result', (e) => {
    if (!native.current || phaseRef.current !== 'listening' || finalSent.current) return;
    const text = e.results[0]?.transcript ?? '';
    if (text) {
      if (!vad.current.spokeAt) {
        vad.current.spokeAt = Date.now();
        setSpoke(true);
      }
      setHeard(text);
    }
    if (e.isFinal) finishNative(text);
  });

  useSpeechRecognitionEvent('volumechange', (e) => {
    if (!native.current || phaseRef.current !== 'listening') return;
    level.set(withSpring(Math.max(0, Math.min(1, (e.value + 2) / 12)), springs.snap));
  });

  useSpeechRecognitionEvent('error', (e) => {
    if (!native.current || phaseRef.current !== 'listening') return;
    if (e.error === 'aborted') return;
    if (e.error === 'no-speech' || e.error === 'speech-timeout') {
      go('paused');
      return;
    }
    if (e.error === 'language-not-supported' || e.error === 'service-not-allowed') {
      // Bu cihazda Türkçe tanıma yok: geriye yalnız sunucu kalır
      pickEngine('kulak');
      if (kulakFailed.current) {
        setError('Ses sunucusuna ulaşılamıyor.');
        go('error');
      } else startListening();
      return;
    }
    setError(e.message || 'Konuşma tanınamadı.');
    go('error');
  });

  useSpeechRecognitionEvent('end', () => {
    // Tanıma kendiliğinden bittiyse ve hâlâ dinliyorsak yeniden başlatırız
    if (native.current && phaseRef.current === 'listening' && !finalSent.current) {
      setTimeout(() => phaseRef.current === 'listening' && !finalSent.current && startListening(), 150);
    }
  });

  // --- Ses düzeyi ve sessizlik algılama ---
  useEffect(() => {
    if (native.current) return;
    if (phaseRef.current !== 'listening' || !recState.isRecording) {
      level.set(withSpring(0, springs.settle));
      return;
    }
    const db = recState.metering ?? -160;
    const now = Date.now();
    const v = vad.current;
    level.set(withSpring(Math.max(0, Math.min(1, (db + 60) / 45)), springs.snap));
    if (db > -120) noiseFloor.current = noiseFloor.current == null ? db : Math.min(db, noiseFloor.current + 0.15);
    const threshold = Math.max(SPEECH_DB_MIN, Math.min(SPEECH_DB_MAX, (noiseFloor.current ?? -60) + 12));
    if (db > threshold) {
      if (!v.spokeAt) {
        v.spokeAt = now;
        setSpoke(true);
      }
      v.lastLoud = now;
    }
    const tooLong = now - v.started > MAX_LISTEN_MS;
    const doneTalking = v.spokeAt && now - v.lastLoud > SILENCE_MS;
    if (doneTalking || (tooLong && v.spokeAt)) {
      endRecording();
    } else if (!v.spokeAt && now - v.started > NO_SPEECH_MS) {
      // Kimse konuşmadı: bekletmeyelim
      ++session.current;
      recorder.stop().catch(() => {});
      go('paused');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Tam sessizlikte ses düzeyi hiç değişmez; süreye de bakarız ki sessizlik denetimi durmasın
  }, [recState.metering, recState.durationMillis, recState.isRecording]);

  // --- Açılış / kapanış ---
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      setError(null);
      setHeard('');
      setReply('');
      kulakFailed.current = false;
      pickEngine('kulak');
      go('starting');
      const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync().catch(() => AudioModule.requestRecordingPermissionsAsync());
      if (cancelled) return;
      if (!perm.granted) {
        setError('Sesli sohbet için mikrofon izni gerekiyor.');
        go('error');
        return;
      }
      startListening();
    })();
    return () => {
      cancelled = true;
      ++session.current;
      // Kapalıyken tanıma olaylarını (ör. yazı kutusundaki sesle yazma) işlememek için
      phaseRef.current = 'starting';
      resetSpeech();
      try {
        player.pause();
      } catch {}
      try {
        ExpoSpeechRecognitionModule.abort();
      } catch {}
      recorder.stop().catch(() => {});
      setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  /** Taşa dokunmak: konuşurken sözünü keser, dururken yeniden dinler, dinlerken turu bitirir. */
  const onOrbPress = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    const p = phaseRef.current;
    if (p === 'speaking' || p === 'thinking') {
      ++session.current;
      stopAnswer();
      resetSpeech();
      try {
        player.pause();
      } catch {}
      startListening();
    } else if (p === 'listening') {
      if (native.current) {
        if (heard) finishNative(heard);
      } else if (vad.current.spokeAt) endRecording();
    } else if (p === 'paused' || p === 'error') {
      setError(null);
      startListening();
    }
  };

  const togglePause = () => {
    Haptics.selectionAsync().catch(() => {});
    if (phaseRef.current === 'paused') {
      startListening();
      return;
    }
    ++session.current;
    stopAnswer();
    resetSpeech();
    try {
      player.pause();
    } catch {}
    try {
      ExpoSpeechRecognitionModule.abort();
    } catch {}
    recorder.stop().catch(() => {});
    go('paused');
  };

  const hint =
    phase === 'listening'
      ? spoke
        ? 'Bitirdiğinizde biraz susun ya da taşa dokunun'
        : 'Konuşmaya başlayın'
      : phase === 'speaking' || phase === 'thinking'
        ? 'Sözünü kesmek için taşa dokunun'
        : phase === 'paused'
          ? 'Devam etmek için taşa dokunun'
          : phase === 'error'
            ? (error ?? '')
            : '';

  const { mounted, progress } = usePresence(visible, { enterDuration: 240, exitDuration: 190 });
  const modalStyle = useAnimatedStyle(() => ({
    opacity: progress.get(),
    transform: [{ scale: 0.95 + progress.get() * 0.05 }],
  }));

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Animated.View style={[styles.root, { backgroundColor: t.bg, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 16 }, modalStyle]}>
        <View style={styles.top}>
          <Text style={[styles.model, { color: t.muted }]}>{modelName} · Sesli sohbet</Text>
          <View style={styles.engine}>
            <Ionicons name={engine === 'kulak' ? 'ear-outline' : 'phone-portrait-outline'} size={14} color={t.muted} />
            <Text style={[styles.engineText, { color: t.muted }]}>{engine === 'kulak' ? 'Dinleyen: Kulak' : 'Dinleyen: telefonun tanıyıcısı'}</Text>
          </View>
        </View>

        <View style={styles.center}>
          <Pressable onPress={onOrbPress} accessibilityLabel={LABELS[phase]} hitSlop={30}>
            <Orb phase={phase} level={level} />
          </Pressable>
          <Text key={phase} style={[styles.phase, { color: t.text }]}>
            {LABELS[phase]}
            {phase === 'listening' || phase === 'thinking' || phase === 'transcribing' ? '…' : ''}
          </Text>
          <Text style={[styles.hint, { color: phase === 'error' ? t.danger : t.muted }]}>{hint}</Text>
        </View>

        <View style={styles.transcript}>
          {heard ? (
            <Text numberOfLines={2} style={[styles.heard, { color: t.muted }]}>
              “{heard}”
            </Text>
          ) : null}
          {reply ? (
            <Text numberOfLines={4} style={[styles.reply, { color: t.text }]}>
              {reply.replace(/[*#`_>]/g, '').slice(-260)}
            </Text>
          ) : null}
        </View>

        <View style={styles.controls}>
          <PressableScale
            onPress={togglePause}
            activeScale={0.95}
            style={({ pressed }) => [styles.ctrl, { backgroundColor: pressed ? t.hover : t.surface2 }]}
            accessibilityLabel={phase === 'paused' ? 'Devam et' : 'Duraklat'}
          >
            <Ionicons name={phase === 'paused' ? 'mic' : 'mic-off'} size={26} color={t.text} />
          </PressableScale>
          <PressableScale
            onPress={onClose}
            activeScale={0.95}
            style={({ pressed }) => [styles.ctrl, { backgroundColor: pressed ? t.accentPressed : t.accent }]}
            accessibilityLabel="Sesli sohbeti kapat"
          >
            <Ionicons name="close" size={28} color={t.accentText} />
          </PressableScale>
        </View>
        <Text style={[styles.credit, { color: t.faint }]}>
          {engine === 'kulak' ? 'Konuşma tanıma: ufakzeka-kulak (ufak AI)\n' : ''}Ses yapay olarak üretilir · Ahenk (CC BY 4.0)
        </Text>
      </Animated.View>
    </Modal>
  );
}

/** Büyük mihenk taşı: dinlerken sese göre büyür, düşünürken nefes alır, konuşurken izleri sırayla parlar. */
function Orb({ phase, level }: { phase: Phase; level: SharedValue<number> }) {
  const t = useTheme();
  const reduced = useSystemReducedMotion();
  const breathe = useSharedValue(0);
  const tilt = useSharedValue(-10);
  const s1 = useSharedValue(1);
  const s2 = useSharedValue(1);
  const s3 = useSharedValue(1);

  useEffect(() => {
    [breathe, s1, s2, s3, tilt].forEach((v) => cancelAnimation(v));
    if (reduced) {
      breathe.set(0);
      tilt.set(-10);
      [s1, s2, s3].forEach((v) => v.set(1));
      return;
    }
    if (phase === 'thinking' || phase === 'transcribing' || phase === 'starting') {
      breathe.set(
        withRepeat(
          withSequence(withTiming(1, { duration: 700, easing: easeInOut }), withTiming(0, { duration: 700, easing: easeInOut })),
          -1,
        ),
      );
      tilt.set(withTiming(-10, { duration: 280, easing: easeOut }));
      [s1, s2, s3].forEach((v) => v.set(withTiming(1, { duration: 180, easing: easeOut })));
    } else if (phase === 'speaking') {
      breathe.set(withTiming(0.3, { duration: 280, easing: easeOut }));
      tilt.set(
        withRepeat(
          withSequence(withTiming(-6, { duration: 900, easing: easeInOut }), withTiming(-13, { duration: 900, easing: easeInOut })),
          -1,
        ),
      );
      [s1, s2, s3].forEach((v, i) => {
        v.set(
          withDelay(
            i * 140,
            withRepeat(
              withSequence(withTiming(0.35, { duration: 260, easing: easeInOut }), withTiming(1, { duration: 300, easing: easeInOut })),
              -1,
            ),
          ),
        );
      });
    } else {
      breathe.set(withTiming(0, { duration: 260, easing: easeOut }));
      tilt.set(withTiming(-10, { duration: 260, easing: easeOut }));
      [s1, s2, s3].forEach((v) => v.set(withTiming(1, { duration: 180, easing: easeOut })));
    }
    return () => {
      [breathe, s1, s2, s3, tilt].forEach((v) => cancelAnimation(v));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, reduced]);

  const SIZE = 170;
  const H = SIZE * 0.8;
  const stone = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + level.get() * 0.22 + breathe.get() * 0.07 }, { rotate: `${tilt.get()}deg` }],
  }));
  const halo = useAnimatedStyle(() => ({
    opacity: interpolate(level.get(), [0, 1], [0, 0.55]) + breathe.get() * 0.15,
    transform: [{ scale: 1.15 + level.get() * 0.45 + breathe.get() * 0.12 }],
  }));
  const bars = [
    { v: s1, len: 0.3, off: -0.02 },
    { v: s2, len: 0.44, off: 0.04 },
    { v: s3, len: 0.22, off: 0.1 },
  ];
  const bar = SIZE * 0.075;
  const gap = SIZE * 0.15;

  return (
    <View style={{ width: SIZE * 1.9, height: SIZE * 1.9, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={[{ position: 'absolute', width: SIZE, height: H, borderRadius: H * 0.46, backgroundColor: t.accentSoft }, halo]}
      />
      <Animated.View style={[{ width: SIZE, height: H, borderRadius: H * 0.46, backgroundColor: t.text }, stone]}>
        {bars.map((b, i) => (
          <Bar
            key={i}
            v={b.v}
            width={SIZE * b.len}
            height={bar}
            left={SIZE / 2 + SIZE * b.off - (SIZE * b.len) / 2}
            top={H / 2 + (i - 1) * gap - bar / 2 + H * 0.02}
            color={t.accent}
          />
        ))}
      </Animated.View>
    </View>
  );
}

function Bar({
  v,
  width,
  height,
  left,
  top,
  color,
}: {
  v: SharedValue<number>;
  width: number;
  height: number;
  left: number;
  top: number;
  color: string;
}) {
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: v.get() }], opacity: 0.5 + v.get() * 0.5 }));
  return (
    <Animated.View style={[{ position: 'absolute', width, height, left, top, borderRadius: height / 2, backgroundColor: color }, style]} />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 24 },
  top: { alignItems: 'center', paddingVertical: 10 },
  model: { fontSize: 14, fontFamily: fonts.sansMedium },
  engine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  engineText: { fontSize: 13, fontFamily: fonts.sans },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  phase: { fontSize: 30, fontFamily: fonts.serif, marginTop: 6 },
  hint: { fontSize: 15, fontFamily: fonts.sans, marginTop: 8, textAlign: 'center', minHeight: 20 },
  transcript: { minHeight: 130, justifyContent: 'flex-end', gap: 10, marginBottom: 18 },
  heard: { fontSize: 15, fontFamily: fonts.sans, textAlign: 'center' },
  reply: { fontSize: 18, lineHeight: 26, fontFamily: fonts.serif, textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'center', gap: 28 },
  ctrl: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center' },
  credit: { fontSize: 11, fontFamily: fonts.sans, textAlign: 'center', marginTop: 14 },
});
