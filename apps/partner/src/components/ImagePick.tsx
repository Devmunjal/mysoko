import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { api, APP } from '../lib/api';
import { useConfig } from '../lib/config';
import { Ionicons, Pressy, T, useToast } from './ui';

/** Uploads a local image to /{app}/uploads and returns its public URL. The server re-checks type and size. */
export async function uploadImage(uri: string, mime = 'image/jpeg'): Promise<string> {
  const form = new FormData();
  const ext = mime.split('/')[1] || 'jpg';
  form.append('file', { uri, name: `photo.${ext}`, type: mime } as any);
  const d = await api<{ url: string }>(`/${APP}/uploads`, { method: 'POST', form });
  return d.url;
}

export function ImagePick({ value, onChange, label = 'Add photo', size = 96, aspect = [1, 1] }: { value: string; onChange: (url: string) => void; label?: string; size?: number; aspect?: [number, number] }) {
  const { theme } = useConfig();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return toast('Allow photo access to add a picture', 'err');
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect, quality: 0.7 });
    if (r.canceled || !r.assets?.[0]) return;
    setBusy(true);
    try { onChange(await uploadImage(r.assets[0].uri, r.assets[0].mimeType || 'image/jpeg')); toast('Photo uploaded'); }
    catch (e: any) { toast(e.message, 'err'); } finally { setBusy(false); }
  };
  const w = size * (aspect[0] / aspect[1]);
  return (
    <Pressy onPress={pick} style={{ width: w, height: size, borderRadius: 18, backgroundColor: theme.soft, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: theme.primary }}>
      {value ? <Image source={{ uri: value }} style={{ width: w, height: size }} contentFit="cover" /> : (
        <View style={{ alignItems: 'center', gap: 4 }}><Ionicons name="camera" size={24} color={theme.primary} /><T v="tiny" color={theme.primary}>{label}</T></View>
      )}
      {busy && <View style={{ position: 'absolute', inset: 0, backgroundColor: '#0006', alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color="#fff" /></View>}
    </Pressy>
  );
}
