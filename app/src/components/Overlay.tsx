import { createContext, useContext, type ComponentRef, type ReactNode, type RefObject } from 'react';
import { View } from 'react-native';

/**
 * Ekran içi katman: menüler ve paneller ayrı bir pencere (Modal) yerine burada açılır.
 * Böylece yazı kutusunun odağı kaybolmaz, klavye açık kalır ve katman klavyenin hemen üstünde durur.
 */
export type OverlayApi = {
  show: (node: ReactNode | null) => void;
  hostRef: RefObject<ComponentRef<typeof View> | null>;
};

export const OverlayContext = createContext<OverlayApi>({ show: () => {}, hostRef: { current: null } });
export const useOverlay = () => useContext(OverlayContext);
