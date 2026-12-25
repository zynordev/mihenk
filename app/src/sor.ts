import { Alert } from 'react-native';

/** Silme onayı */
export function onayla(baslik: string, metin: string, evet: () => void) {
  Alert.alert(baslik, metin, [
    { text: 'Vazgeç', style: 'cancel' },
    { text: 'Sil', style: 'destructive', onPress: evet },
  ]);
}
