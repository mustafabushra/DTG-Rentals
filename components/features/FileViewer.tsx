import React, { useEffect, useRef, useState } from 'react';
import {
  Modal,
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  StatusBar,
  ScrollView,
  Image,
  ActivityIndicator,
  Animated,
  Dimensions,
  Platform,
  Linking,
} from 'react-native';

import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import Ionicons from '@expo/vector-icons/Ionicons';

import { Attachment } from '../../domain/models';
import { loadChunks } from '../../lib/fileChunks';
import { getActiveOrgId } from '../../lib/firestoreService';
import { PdfPages } from './PdfPages';

/** على الويب: نحوّل data: لرابط blob — المتصفحات تمنع فتح data: مباشرة وتتعثر بالملفات الكبيرة */
function toObjectUrl(uri: string): string {
  if (Platform.OS !== 'web' || !uri.startsWith('data:')) return uri;
  try {
    const [head, b64] = uri.split(',');
    const mime = head.match(/data:([^;]+)/)?.[1] ?? 'application/octet-stream';
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch { return uri; }
}

const { height: SCREEN_H } = Dimensions.get('window');

interface Props {
  attachment: Attachment | null;
  onClose: () => void;
}

export function FileViewer({ attachment: rawAttachment, onClose }: Props) {
  // الملف الكبير محفوظ على أجزاء ⇒ نحمّله أول ما ينفتح
  const [resolved, setResolved] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  useEffect(() => {
    setResolved(null);
    const a = rawAttachment;
    if (!a) return;
    let alive = true;
    const finish = (u: string) => { if (alive) setResolved(toObjectUrl(u)); };
    if (a.chunks && !a.uri) {
      setLoadingFile(true);
      loadChunks(getActiveOrgId(), a.id, a.chunks)
        .then(finish)
        .catch(() => alive && setError(true))
        .finally(() => alive && setLoadingFile(false));
    } else if (a.uri) {
      finish(a.uri);
    }
    return () => { alive = false; };
  }, [rawAttachment?.id]);
  const attachment = rawAttachment && { ...rawAttachment, uri: resolved ?? rawAttachment.uri };

  const [imageLoading, setImageLoading] = useState(false);
  const [error, setError] = useState(false);

  const slideY = useRef(new Animated.Value(SCREEN_H)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  const mime    = attachment?.mimeType ?? '';
  const isImage = attachment?.type === 'image' || mime.startsWith('image/');
  const isPdf   = attachment?.type === 'pdf'   || mime === 'application/pdf';
  const isText  = mime.startsWith('text/');
  const isWeb   = Platform.OS === 'web';
  // معاينة داخلية: الصور على كل المنصّات؛ PDF/النصوص داخلياً على الويب عبر iframe.
  // غير ذلك (Word/Excel/مجهول، أو PDF على الجوال) → خيار تنزيل واضح.
  const canInlineFrame = isWeb && (isPdf || isText);

  // OPEN animation
  const open = () => {
    setError(false);
    setImageLoading(false);
    Animated.parallel([
      Animated.spring(slideY, { toValue: 0, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
  };

  // CLOSE animation
  const close = () => {
    Animated.parallel([
      Animated.timing(slideY, { toValue: SCREEN_H, duration: 250, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]).start(() => onClose());
  };

  useEffect(() => {
    if (attachment) open();
  }, [attachment]);

  if (!attachment) return null;

  const handleShareExternal = async () => {
    try {
      // على الويب: المشاركة الأصلية غير متاحة — افتح/نزّل عبر تبويب جديد
      if (isWeb) {
        if (typeof window !== 'undefined') window.open(attachment.uri, '_blank');
        return;
      }
      // For data URIs, download first then share
      if (attachment.uri.startsWith('data:')) {
        const ext = attachment.mimeType?.includes('pdf') ? '.pdf' : '.jpg';
        const fileUri = `${FileSystem.cacheDirectory}${attachment.name}${ext}`;
        await FileSystem.writeAsStringAsync(fileUri, attachment.uri.split(',')[1], {
          encoding: FileSystem.EncodingType.Base64,
        });
        const ok = await Sharing.isAvailableAsync();
        if (ok) await Sharing.shareAsync(fileUri);
      } else {
        const ok = await Sharing.isAvailableAsync();
        if (ok) await Sharing.shareAsync(attachment.uri);
      }
    } catch (e) {
      console.log('SHARE ERROR:', e);
    }
  };

  const handleDownload = async () => {
    try {
      if (isWeb) {
        if (typeof document !== 'undefined' && attachment.uri) {
          const a = document.createElement('a');
          a.href = attachment.uri; a.download = attachment.name; a.target = '_blank';
          document.body.appendChild(a); a.click(); a.remove();
        }
        return;
      }
      if (attachment.uri.startsWith('data:')) {
        const ext = attachment.mimeType?.includes('pdf') ? '.pdf' : '.jpg';
        const fileUri = `${FileSystem.cacheDirectory}${attachment.name}${ext}`;
        await FileSystem.writeAsStringAsync(fileUri, attachment.uri.split(',')[1], {
          encoding: FileSystem.EncodingType.Base64,
        });
        await Sharing.shareAsync(fileUri);
      } else {
        await Sharing.shareAsync(attachment.uri);
      }
    } catch (e) {
      console.log('DOWNLOAD ERROR:', e);
    }
  };

  const renderNonImage = () => (
    <View style={styles.nonImageContainer}>
      <Ionicons
        name={attachment.type === 'pdf' ? 'document-text-outline' : 'document-outline'}
        size={80}
        color="#fff"
        style={{ marginBottom: 20 }}
      />
      <Text style={styles.nonImageTitle}>{attachment.name}</Text>
      {attachment.size && (
        <Text style={styles.nonImageSubtitle}>
          {attachment.size < 1024 * 1024
            ? `${(attachment.size / 1024).toFixed(1)} KB`
            : `${(attachment.size / (1024 * 1024)).toFixed(1)} MB`}
        </Text>
      )}
      <View style={{ marginTop: 30, gap: 12 }}>
        <TouchableOpacity style={styles.downloadBtn} onPress={handleDownload}>
          <Ionicons name="download-outline" size={20} color="#fff" />
          <Text style={styles.downloadBtnText}>فتح الملف خارجياً</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.shareBtn} onPress={handleShareExternal}>
          <Ionicons name="share-outline" size={20} color="#fff" />
          <Text style={styles.shareBtnText}>مشاركة</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      <StatusBar barStyle="light-content" />

      {/* BACKDROP */}
      <Animated.View style={[styles.backdrop, { opacity }]} />

      {/* SHEET */}
      <Animated.View style={[styles.sheet, { transform: [{ translateY: slideY }] }]}>
        <SafeAreaView style={{ flex: 1 }}>

          {/* HEADER */}
          <View style={styles.header}>
            <TouchableOpacity onPress={close}>
              <Ionicons name="close" size={24} color="#fff" />
            </TouchableOpacity>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={{ color: '#fff', fontSize: 16 }} numberOfLines={1}>
                {attachment.name}
              </Text>
            </View>
            <TouchableOpacity onPress={handleShareExternal}>
              <Ionicons name="share-outline" size={24} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* CONTENT */}
          <View style={{ flex: 1 }}>
            {loadingFile && (
              <View style={styles.loader}>
                <ActivityIndicator color="#fff" />
                <Text style={{ color: '#fff', marginTop: 10 }}>جاري تحميل الملف...</Text>
              </View>
            )}
            {/* IMAGE — display inline like property photos */}
            {isImage && !error && !!attachment.uri && (
              <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
                <Image
                  source={{ uri: attachment.uri }}
                  style={{ width: '100%', height: 400 }}
                  resizeMode="contain"
                  onLoadStart={() => setImageLoading(true)}
                  onLoadEnd={() => setImageLoading(false)}
                  onError={() => {
                    setError(true);
                    setImageLoading(false);
                  }}
                />
                <TouchableOpacity style={styles.downloadBtn} onPress={handleDownload}>
                  <Ionicons name="download-outline" size={20} color="#fff" />
                  <Text style={styles.downloadBtnText}>تحميل الصورة</Text>
                </TouchableOpacity>
              </ScrollView>
            )}

            {/* PDF على الويب: نرسم الصفحات بنفسنا (عارض المتصفح يطلع أبيض في الآيفون) */}
            {isWeb && isPdf && !error && !!attachment.uri && !loadingFile && (
              <PdfPages uri={attachment.uri} onError={() => setError(true)} />
            )}

            {/* نص — معاينة داخلية على الويب عبر iframe */}
            {canInlineFrame && !isPdf && !error && !!attachment.uri && (
              <View style={{ flex: 1, backgroundColor: '#fff' }}>
                {React.createElement('iframe', {
                  src: attachment.uri,
                  title: attachment.name,
                  style: { width: '100%', height: '100%', border: 'none' },
                })}
              </View>
            )}

            {/* غير قابل للمعاينة داخلياً (Word/Excel/مجهول، أو PDF على الجوال) → تنزيل */}
            {!isImage && !canInlineFrame && !error && renderNonImage()}

            {/* LOADER */}
            {imageLoading && !error && (
              <View style={styles.loader}>
                <ActivityIndicator color="#fff" />
              </View>
            )}

            {/* ERROR — fallback to download */}
            {error && (
              <View style={styles.error}>
                <Ionicons name="alert-circle-outline" size={60} color="#fff" />
                <Text style={{ color: '#fff', marginTop: 10 }}>
                  تعذر عرض الملف
                </Text>
                <TouchableOpacity style={styles.downloadBtn} onPress={handleDownload}>
                  <Ionicons name="download-outline" size={20} color="#fff" />
                  <Text style={styles.downloadBtnText}>فتح خارجياً</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>

        </SafeAreaView>
      </Animated.View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0,0,0,0.85)',
  },
  sheet: {
    flex: 1,
    backgroundColor: '#111',
  },
  header: {
    flexDirection: 'row',
    padding: 15,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#222',
  },
  loader: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  error: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 16,
  },
  nonImageContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 40,
  },
  nonImageTitle: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '600',
    textAlign: 'center',
    marginBottom: 8,
  },
  nonImageSubtitle: {
    color: '#aaa',
    fontSize: 14,
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#0F2A47',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 12,
  },
  downloadBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255,255,255,0.15)',
    paddingVertical: 14,
    paddingHorizontal: 28,
    borderRadius: 12,
  },
  shareBtnText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: '600',
  },
});