import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useReducedMotion, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { ease } from '../theme';

/**
 * Android'de "Animasyonlari kaldir" ayari uygulama acikken degisebilir.
 * Reanimated baslangic degerini bir kez okudugu icin AccessibilityInfo ile birlestirilir.
 */
export function useSystemReducedMotion() {
  const staticReduced = useReducedMotion();
  const [reduced, setReduced] = useState(staticReduced);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((v) => {
        if (active) setReduced(staticReduced || v);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => {
      if (active) setReduced(staticReduced || v);
    });
    return () => {
      active = false;
      sub.remove();
    };
  }, [staticReduced]);

  return reduced;
}

type PresenceOptions = {
  enterDuration?: number;
  exitDuration?: number;
  enterDelay?: number;
  onExited?: () => void;
};

/**
 * Acilis ve kapanis animasyonlarini guvenli sekilde yonetir:
 * - Kapanirken bileseni cikis animasyonu bitene kadar ekranda tutar.
 * - Android'de animasyonlar kapaliyken veya completion callback tetiklenmezse
 *   fallback zamanlayici ile gorunurluk ve unmount islemini tamamlar.
 */
export function usePresence(visible: boolean, opts?: PresenceOptions) {
  const enterDuration = opts?.enterDuration ?? 200;
  const exitDuration = opts?.exitDuration ?? 190;
  const enterDelay = opts?.enterDelay ?? 0;
  const reduced = useSystemReducedMotion();

  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(visible ? 1 : 0);

  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const mountedRef = useRef(mounted);
  mountedRef.current = mounted;
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onExitedRef = useRef(opts?.onExited);
  onExitedRef.current = opts?.onExited;

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    clearTimer();
    const finishExit = () => {
      clearTimer();
      if (visibleRef.current || !mountedRef.current) return;
      mountedRef.current = false;
      setMounted(false);
      onExitedRef.current?.();
    };

    if (visible) {
      if (!mountedRef.current) {
        mountedRef.current = true;
        setMounted(true);
      }
      if (reduced) {
        progress.value = 1;
      } else {
        const anim = withTiming(1, { duration: enterDuration, easing: ease });
        progress.value = enterDelay > 0 ? withDelay(enterDelay, anim) : anim;
        timerRef.current = setTimeout(() => {
          if (visibleRef.current) progress.value = 1;
        }, enterDelay + enterDuration + 80);
      }
    } else if (mountedRef.current) {
      if (reduced) {
        progress.value = 0;
        finishExit();
      } else {
        progress.value = withTiming(0, { duration: exitDuration, easing: ease }, (done) => {
          if (done) scheduleOnRN(finishExit);
        });
        timerRef.current = setTimeout(finishExit, exitDuration + 80);
      }
    }

    return clearTimer;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, reduced, enterDuration, exitDuration, enterDelay]);

  return { mounted, progress, reduced };
}
