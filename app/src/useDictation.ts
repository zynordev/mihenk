import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { Platform } from 'react-native';
import { transcribe } from './voice';

/**
 * Sesle yazdırma: konuşulanı yazı kutusuna yazar, mesajı göndermez.
 * Önce cihazın kendi tanıyıcısını kullanır (anında, ara sonuçlarla). Türkçe tanıma yoksa
 * sesi kaydedip sunucuda yazıya çevirir.
 */
export type DictationState = 'idle' | 'listening' | 'transcribing';

const recordOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, sampleRate: 16000, bitRate: 48000 };

export function useDictation(opts: {
  getText: () => string;
  setText: (s: string) => void;
  onError: (msg: string) => void;
}) {
  const [state, setState] = useState<DictationState>('idle');
  const stateRef = useRef<DictationState>('idle');
  // Tarayıcının kendi tanıyıcısı sesi başka şirkete gönderir: web'de doğrudan kendi sunucumuz kullanılır
  const native = useRef(Platform.OS !== 'web');
  const base = useRef(''); // dikte başlamadan önceki yazı + kesinleşen parçalar
  const recorder = useAudioRecorder(recordOptions);
  const o = useRef(opts);
  o.current = opts;

  const set = (s: DictationState) => {
    stateRef.current = s;
    setState(s);
  };

  const join = (a: string, b: string) => (a && b && !/\s$/.test(a) ? `${a} ${b}` : a + b);

  const startRecorder = async () => {
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      set('listening');
    } catch {
      set('idle');
      o.current.onError('Mikrofon başlatılamadı.');
    }
  };

  const start = useCallback(async () => {
    if (stateRef.current !== 'idle') return;
    const perm = await (native.current ? ExpoSpeechRecognitionModule.requestPermissionsAsync() : AudioModule.requestRecordingPermissionsAsync()).catch(() =>
      AudioModule.requestRecordingPermissionsAsync(),
    );
    if (!perm.granted) {
      o.current.onError(Platform.OS === 'web' ? 'Mikrofon izni verilmedi. Adres çubuğundaki kilit simgesinden açabilirsiniz.' : 'Mikrofon izni verilmedi. Ayarlar > Uygulamalar > Mihenk > İzinler bölümünden açabilirsiniz.');
      return;
    }
    base.current = o.current.getText();
    if (native.current) {
      try {
        ExpoSpeechRecognitionModule.start({
          lang: 'tr-TR',
          interimResults: true,
          continuous: true,
          addsPunctuation: true,
          maxAlternatives: 1,
        });
        set('listening');
        return;
      } catch {
        native.current = false;
      }
    }
    await startRecorder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stop = useCallback(async () => {
    if (stateRef.current !== 'listening') return;
    if (native.current) {
      ExpoSpeechRecognitionModule.stop(); // kalan son sonucu da teslim eder
      set('idle');
      return;
    }
    set('transcribing');
    try {
      await recorder.stop();
      const uri = recorder.uri;
      const text = uri ? await transcribe(uri) : '';
      if (text) o.current.setText(join(base.current, text));
    } catch {
      o.current.onError('Ses yazıya çevrilemedi.');
    } finally {
      set('idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Gönderirken: dinlemeyi sonucu beklemeden keser. */
  const cancel = useCallback(() => {
    if (stateRef.current === 'idle') return;
    if (native.current) ExpoSpeechRecognitionModule.abort();
    else recorder.stop().catch(() => {});
    set('idle');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => cancel(), [cancel]);

  // Olaylar sesli sohbet ekranıyla ortaktır; yalnızca biz dinlerken işleriz.
  const mine = useRef(false);
  useEffect(() => {
    if (state === 'listening' && native.current) mine.current = true;
  }, [state]);

  useSpeechRecognitionEvent('result', (e) => {
    if (!mine.current) return;
    const said = e.results[0]?.transcript ?? '';
    if (!said) return;
    const full = join(base.current, said);
    o.current.setText(full);
    if (e.isFinal) base.current = full; // sürekli kipte her kesin parça yeni bir parça başlatır
  });

  useSpeechRecognitionEvent('error', (e) => {
    if (!mine.current || e.error === 'aborted' || e.error === 'no-speech' || e.error === 'speech-timeout') return;
    if (e.error === 'language-not-supported' || e.error === 'service-not-allowed') {
      // Bu cihazda Türkçe tanıma yok: kayıt + sunucu
      mine.current = false;
      native.current = false;
      startRecorder();
      return;
    }
    mine.current = false;
    set('idle');
    o.current.onError(e.message || 'Konuşma tanınamadı.');
  });

  useSpeechRecognitionEvent('end', () => {
    if (!mine.current) return;
    mine.current = false;
    if (stateRef.current === 'listening') set('idle');
  });

  return { state, start, stop, cancel };
}
