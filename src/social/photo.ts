/**
 * Pick or take a photo for a post, then shrink it to 1280 px wide JPEG. Re-saving
 * drops the photo's hidden data (EXIF), including where it was taken, so a post
 * never leaks someone's exact location beyond the place they chose.
 */
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import type { PhotoData } from './types';

export interface PickedPhoto extends PhotoData {
  /** Preview URI (a data URI, so it also survives a reload on web). */
  uri: string;
}

const MAX_WIDTH = 1280;

async function shrink(uri: string, width: number): Promise<PickedPhoto> {
  const ctx = ImageManipulator.manipulate(uri);
  if (width > MAX_WIDTH) ctx.resize({ width: MAX_WIDTH });
  const img = await ctx.renderAsync();
  const out = await img.saveAsync({ compress: 0.72, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error('Could not read the photo.');
  return { uri: `data:image/jpeg;base64,${out.base64}`, base64: out.base64, mimeType: 'image/jpeg' };
}

/** Resolves undefined when the person cancels. Throws with a plain message when access is refused. */
export async function pickPhoto(source: 'camera' | 'library'): Promise<PickedPhoto | undefined> {
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: false, allowsEditing: false };
  if (source === 'camera' && Platform.OS !== 'web') {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) throw new Error('Camera access is off. Turn it on in Settings to take a photo.');
  }
  const res = source === 'camera' && Platform.OS !== 'web' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.length) return undefined;
  const a = res.assets[0];
  return shrink(a.uri, a.width || MAX_WIDTH + 1);
}
