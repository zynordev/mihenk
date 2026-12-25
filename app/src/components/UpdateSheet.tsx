import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { downloadUpdate, installUpdate, UPDATE_URL, type Update } from '../update';
import { fonts, useTheme } from '../theme';
import { Sheet } from './Sheet';

type Phase = 'idle' | 'downloading' | 'ready' | 'error';

/** Yeni sürüm: içeride indirilir, ardından Android'in kurulum ekranı açılır. autoStart: açılır açılmaz indirmeye başla. */
export function UpdateSheet({ update, visible, autoStart, onLater }: { update: Update | null; visible: boolean; autoStart: boolean; onLater: () => void }) {
  const t = useTheme();
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const abort = useRef<AbortController | null>(null);

  const start = async () => {
    if (!update || abort.current) return;
    const ac = new AbortController();
    abort.current = ac;
    setProgress(0);
    setPhase('downloading');
    try {
      const file = await downloadUpdate(update, (p) => !ac.signal.aborted && setProgress(p), ac.signal);
      if (ac.signal.aborted) return;
      setPhase('ready');
      await installUpdate(file);
    } catch (e) {
      if (ac.signal.aborted) return;
      console.warn('update failed', String(e));
      setPhase('error');
    } finally {
      if (abort.current === ac) abort.current = null;
    }
  };

  useEffect(() => {
    if (visible && autoStart) start();
    if (!visible) {
      abort.current?.abort();
      abort.current = null;
      setPhase('idle');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, autoStart]);

  const pct = Math.round(progress * 100);
  return (
    <Sheet visible={visible} title="Yeni sürüm" onClose={onLater}>
      {update ? (
        <View style={{ paddingHorizontal: 6, paddingBottom: 4 }}>
          <Text style={[styles.head, { color: t.text }]}>Mihenk {update.version}</Text>
          {update.notes.map((n) => (
            <View key={n} style={styles.note}>
              <Ionicons name="checkmark" size={18} color={t.accent} style={{ marginTop: 2 }} />
              <Text style={[styles.text, { color: t.text }]}>{n}</Text>
            </View>
          ))}
          <Text style={[styles.hint, { color: phase === 'error' ? t.danger : t.muted }]}>
            {phase === 'error'
              ? 'İndirilemedi ya da kurulum açılamadı. İnternet bağlantınızı kontrol edip yeniden deneyin.'
              : phase === 'ready'
                ? 'Açılan pencerede “Güncelle”ye dokunun. Android izin isterse Mihenk için bir kez açın.'
                : `Sohbetleriniz silinmez${update.sizeMb ? ` · ${update.sizeMb} MB` : ''}.`}
          </Text>
          {phase === 'downloading' ? (
            <View style={[styles.track, { backgroundColor: t.surface2 }]} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
              <View style={[styles.fill, { backgroundColor: t.accent, width: `${pct}%` }]} />
              <Text style={[styles.btnText, { color: t.text }]}>İndiriliyor %{pct}</Text>
            </View>
          ) : (
            <Pressable onPress={start} style={({ pressed }) => [styles.btn, { backgroundColor: pressed ? t.accentPressed : t.accent }]}>
              <Ionicons name={phase === 'error' ? 'refresh' : 'download-outline'} size={20} color={t.accentText} />
              <Text style={[styles.btnText, { color: t.accentText }]}>{phase === 'ready' ? 'Kur' : phase === 'error' ? 'Yeniden dene' : 'Güncelle'}</Text>
            </Pressable>
          )}
          <Pressable
            onPress={() => (phase === 'error' ? Linking.openURL(UPDATE_URL).catch(() => {}) : onLater())}
            style={({ pressed }) => [styles.btn, { backgroundColor: pressed ? t.hover : 'transparent' }]}
          >
            <Text style={[styles.btnText, { color: t.muted }]}>{phase === 'error' ? 'Tarayıcıyla indir' : phase === 'downloading' ? 'Vazgeç' : 'Sonra'}</Text>
          </Pressable>
        </View>
      ) : null}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: { fontSize: 26, fontFamily: fonts.serif, marginBottom: 12 },
  note: { flexDirection: 'row', gap: 10, marginBottom: 9 },
  text: { flex: 1, fontSize: 15.5, lineHeight: 22, fontFamily: fonts.sans },
  hint: { fontSize: 13.5, lineHeight: 19, fontFamily: fonts.sans, marginTop: 6, marginBottom: 16 },
  btn: { flexDirection: 'row', gap: 8, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  btnText: { fontSize: 16, fontFamily: fonts.sansSemi },
  track: { height: 50, borderRadius: 25, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, opacity: 0.35 },
});
