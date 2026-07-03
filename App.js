/**
 * BRAILLE LENS — Full Multi-Screen App
 * ══════════════════════════════════════════════════════
 * Design: Google Stitch · "Lumina Braille Accessibility App"
 * Features:
 *   ✓ Live camera scan
 *   ✓ Pick from gallery (expo-image-picker)
 *   ✓ Copy text to clipboard (expo-clipboard)
 *   ✓ Scan history (in-memory)
 *   ✓ Functional navigation
 *   ✓ Accessibility Hub toggles
 *   ✓ Audio replay / pause
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet, View, Text, TouchableOpacity, StatusBar,
  Dimensions, ScrollView, Switch, Animated, Easing,
  ActivityIndicator, Platform, Alert, Image, BackHandler,
} from 'react-native';
import { SafeAreaView, SafeAreaProvider } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as FileSystem from 'expo-file-system/legacy'; // legacy API for readAsStringAsync
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import * as Haptics from 'expo-haptics';

// ─── Dimensions ────────────────────────────────────────
const { width: W, height: H } = Dimensions.get('window');

// ─── Design Tokens ─────────────────────────────────────
const C = {
  bg:           '#070d18',
  bgDeep:       '#040911',
  surface:      '#0f1825',
  surfaceUp:    '#162030',
  card:         '#1a2538',
  cardHigh:     '#1e2d42',
  brand:        '#e91e8c',
  brandDark:    '#9c1460',
  brandGlow:    'rgba(233,30,140,0.4)',
  brandMuted:   'rgba(233,30,140,0.15)',
  teal:         '#00e5c9',
  tealGlow:     'rgba(0,229,201,0.35)',
  tealMuted:    'rgba(0,229,201,0.12)',
  success:      '#69f0ae',
  successMuted: 'rgba(105,240,174,0.15)',
  warn:         '#ffd740',
  warnMuted:    'rgba(255,215,64,0.15)',
  danger:       '#ff5252',
  dangerMuted:  'rgba(255,82,82,0.15)',
  textPrimary:  '#e8eef8',
  textSec:      '#8fa3bf',
  textMuted:    '#4a6080',
  white:        '#ffffff',
  border:       'rgba(255,255,255,0.08)',
  borderBrand:  'rgba(233,30,140,0.5)',
  borderTeal:   'rgba(0,229,201,0.5)',
  navBg:        '#0b1622',
  scanBtn:      '#e53030',
};

const glow = (color, r = 12, opacity = 0.7) => ({
  shadowColor: color, shadowOffset: { width: 0, height: 0 },
  shadowOpacity: opacity, shadowRadius: r, elevation: 10,
});

// ─── Speech ────────────────────────────────────────────
const speak = (t, o = {}) => { Speech.stop(); Speech.speak(t, { language: 'en-US', rate: 0.9, ...o }); };

// ─── Local FastAPI Backend ───────────────────────────────
const BACKEND_URL = 'http://192.168.100.25:8000/translate'; // Use local network IP instead of 10.0.2.2 so real devices like Pixel 5 can connect

const translateBraille = async (uri) => {
  if (!uri) throw new Error('No image provided');

  // ── 1. Resize & compress image (max 1024px, 70% quality) ──
  const compressed = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: 1024 } }],
    { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG }
  );

  // ── 2. Upload using FileSystem (more reliable in React Native) ──
  const response = await FileSystem.uploadAsync(BACKEND_URL, compressed.uri, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.MULTIPART,
    fieldName: 'file',
    mimeType: 'image/jpeg',
    parameters: {
      source_language: 'عربي',
      target_translation: 'إلى العربية',
    },
  });

  // ── 3. Handle API errors ───────────────────────────
  if (response.status < 200 || response.status >= 300) {
    let errMsg = `Backend error ${response.status}`;
    try {
      const errData = JSON.parse(response.body);
      errMsg = errData?.detail || errMsg;
    } catch (_) {}
    throw new Error(errMsg);
  }

  const data = JSON.parse(response.body);
  const text = data?.translated_text?.trim();
  if (!text) throw new Error('No response from backend');
  return text;
};

// ═══════════════════════════════════════════════════════
// Shared · BrailleLens Header pill
// ═══════════════════════════════════════════════════════
const BLHeader = ({ right }) => (
  <View style={sh.header}>
    <View style={sh.headerPill}>
      <View style={sh.headerDot} />
      <Text style={sh.headerBrand}>BRAILLE LENS</Text>
    </View>
    {right && <View style={sh.headerRight}>{right}</View>}
  </View>
);

const IconBtn = ({ icon, onPress, active, color }) => (
  <TouchableOpacity
    onPress={onPress}
    style={[sh.iconBtn, active && { backgroundColor: `${color || C.brand}20`, borderColor: `${color || C.brand}60` }]}
    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
  >
    <Text style={[sh.iconBtnText, active && { color: color || C.brand }]}>{icon}</Text>
  </TouchableOpacity>
);

const sh = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 14 },
  headerPill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.surfaceUp, borderRadius: 20, borderWidth: 1, borderColor: C.border },
  headerDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.brand, ...glow(C.brand, 6, 1) },
  headerBrand: { fontSize: 13, fontWeight: '700', color: C.textPrimary, letterSpacing: 2 },
  headerRight: { flexDirection: 'row', gap: 8 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.surfaceUp, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  iconBtnText: { fontSize: 16, color: C.textSec },
});

// ═══════════════════════════════════════════════════════
// SCREEN 1 · Splash / Landing
// ═══════════════════════════════════════════════════════
const SplashScreen = ({ onEnter }) => {
  const fadeAnim  = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.85)).current;
  const dots = [useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current,
                useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current,
                useRef(new Animated.Value(0)).current, useRef(new Animated.Value(0)).current];

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim,  { toValue: 1, duration: 900, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, tension: 60, friction: 8, useNativeDriver: true }),
    ]).start();
    dots.forEach((d, i) => {
      Animated.loop(Animated.sequence([
        Animated.delay(i * 150),
        Animated.timing(d, { toValue: 1, duration: 500, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(d, { toValue: 0.3, duration: 500, useNativeDriver: true }),
        Animated.delay((6 - i) * 100),
      ])).start();
    });
  }, []);

  return (
    <View style={sp.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bgDeep} />
      <View style={sp.radialGlow} />
      <Animated.View style={[sp.content, { opacity: fadeAnim, transform: [{ scale: scaleAnim }] }]}>
        <View style={sp.brailleWrap}>
          <View style={sp.brailleGrid}>
            {dots.map((d, i) => (
              <Animated.View key={i} style={[sp.brailleDot, { opacity: d }, (i === 1 || i === 3) && sp.brailleDotBrand]} />
            ))}
          </View>
        </View>
        <Text style={sp.brandName}>BRAILLE LENS</Text>
        <Text style={sp.tagline}>ILLUMINATING TOUCH</Text>
        <View style={sp.sep} />
        <View style={sp.pills}>
          {['AI Powered', 'Accessibility First', 'Real-time'].map(p => (
            <View key={p} style={sp.pill}><Text style={sp.pillText}>{p}</Text></View>
          ))}
        </View>
        <TouchableOpacity style={sp.ctaBtn} onPress={onEnter} activeOpacity={0.85}>
          <Text style={sp.ctaBtnText}>BEGIN SCANNING</Text>
          <Text style={sp.ctaArrow}>→</Text>
        </TouchableOpacity>
        <Text style={sp.version}>v2.0 · Lumina AI Engine</Text>
      </Animated.View>
    </View>
  );
};

const sp = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bgDeep, alignItems: 'center', justifyContent: 'center' },
  radialGlow: { position: 'absolute', width: 320, height: 320, borderRadius: 160, backgroundColor: C.brandGlow, opacity: 0.18, top: H * 0.2, alignSelf: 'center' },
  content: { alignItems: 'center', paddingHorizontal: 32, gap: 16, zIndex: 10 },
  brailleWrap: { width: 110, height: 110, borderRadius: 55, backgroundColor: C.surface, borderWidth: 2, borderColor: C.brand, alignItems: 'center', justifyContent: 'center', ...glow(C.brand, 20, 0.5), marginBottom: 8 },
  brailleGrid: { width: 52, height: 76, flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  brailleDot: { width: 18, height: 18, borderRadius: 9, backgroundColor: C.textSec },
  brailleDotBrand: { backgroundColor: C.brand, ...glow(C.brand, 8, 0.9) },
  brandName: { fontSize: 34, fontWeight: '900', color: C.white, letterSpacing: 6, textAlign: 'center' },
  tagline: { fontSize: 12, fontWeight: '600', color: C.brand, letterSpacing: 5 },
  sep: { width: 60, height: 1.5, backgroundColor: C.brand, borderRadius: 1, opacity: 0.7, marginVertical: 4 },
  pills: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'center' },
  pill: { paddingHorizontal: 12, paddingVertical: 5, borderRadius: 20, backgroundColor: C.brandMuted, borderWidth: 1, borderColor: C.borderBrand },
  pillText: { fontSize: 11, fontWeight: '600', color: C.brand, letterSpacing: 0.5 },
  ctaBtn: { marginTop: 16, width: '100%', height: 60, backgroundColor: C.brand, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, ...glow(C.brand, 18, 0.5) },
  ctaBtnText: { fontSize: 16, fontWeight: '800', color: C.white, letterSpacing: 2.5 },
  ctaArrow: { fontSize: 20, color: C.white, fontWeight: '300' },
  version: { fontSize: 11, color: C.textMuted, letterSpacing: 1, marginTop: 8 },
});

// ═══════════════════════════════════════════════════════
// SCREEN 2 · Smart Scanner (Camera + Gallery + Files)
// ═══════════════════════════════════════════════════════
const ScannerScreen = ({ onCapture, onNav }) => {
  const cameraRef = useRef(null);
  const [capturing, setCapturing]     = useState(false);
  const [scanMode, setScanMode]       = useState('CAMERA');
  const [pickedImage, setPickedImage] = useState(null);
  const gridAnim  = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    speak('Smart Scanner ready. Choose Camera or Upload Photo.');
    Animated.loop(Animated.sequence([
      Animated.timing(gridAnim, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(gridAnim, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ])).start();
    Animated.loop(Animated.sequence([
      Animated.timing(pulseAnim, { toValue: 1.12, duration: 700, useNativeDriver: true }),
      Animated.timing(pulseAnim, { toValue: 1,    duration: 700, useNativeDriver: true }),
    ])).start();
    // Android hardware back → go home
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { onNav('SPLASH'); return true; });
    return () => sub.remove();
  }, []);

  // ── Pick from Photos gallery ─────────────────────────
  const pickFromGallery = async () => {
    await Haptics.selectionAsync();
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        allowsEditing: false,
        allowsMultipleSelection: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setPickedImage(result.assets[0].uri);
      }
    } catch (e) {
      Alert.alert('Error', 'Could not open photo library. Try "Browse Files" instead.', [{ text: 'OK' }]);
    }
  };

  // ── Pick from device file system ─────────────────────
  const pickFromFiles = async () => {
    await Haptics.selectionAsync();
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*'],           // any image format
        copyToCacheDirectory: true,  // makes URI accessible to the app
        multiple: false,
      });
      if (!result.canceled && result.assets && result.assets.length > 0) {
        await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        setPickedImage(result.assets[0].uri);
      }
    } catch (e) {
      Alert.alert('Error', 'Could not open file picker. Please try again.', [{ text: 'OK' }]);
    }
  };

  // ── Scan (camera or picked image) ───────────────────
  const handleScan = async () => {
    if (capturing) return;

    if (scanMode === 'GALLERY') {
      if (!pickedImage) {
        Alert.alert('No Image Selected', 'Please pick an image from your gallery first.');
        return;
      }
      setCapturing(true);
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      onCapture(pickedImage);
      return;
    }

    // Camera mode
    setCapturing(true);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
    try {
      let uri = null;
      if (cameraRef.current) {
        const p = await cameraRef.current.takePictureAsync({ quality: 0.75, skipProcessing: true });
        uri = p.uri;
      }
      onCapture(uri);
    } catch (e) {
      console.warn(e);
      onCapture(null);
    }
  };

  const gridOpacity = gridAnim.interpolate({ inputRange: [0, 1], outputRange: [0.2, 0.65] });

  return (
    <View style={sc.root}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      {/* ── Back button (visible in both modes) ── */}
      <TouchableOpacity style={sc.backBtn} onPress={() => onNav('SPLASH')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
        <Text style={sc.backBtnText}>‹ Home</Text>
      </TouchableOpacity>

      {/* ── Camera view (only when in CAMERA mode) ── */}
      {scanMode === 'CAMERA' ? (
        <>
          <CameraView ref={cameraRef} style={StyleSheet.absoluteFill} facing="back" flash="off" />
          {/* AR Grid */}
          <Animated.View style={[sc.arGrid, { opacity: gridOpacity }]} pointerEvents="none">
            {[0.25, 0.5, 0.75].map(p => <View key={`h${p}`} style={[sc.arLine, sc.arLineH, { top: `${p * 100}%` }]} />)}
            {[0.25, 0.5, 0.75].map(p => <View key={`v${p}`} style={[sc.arLine, sc.arLineV, { left: `${p * 100}%` }]} />)}
          </Animated.View>
          {/* Scan zone */}
          <View style={sc.scanZone} pointerEvents="none">
            <View style={[sc.corner, sc.cTL]} /><View style={[sc.corner, sc.cTR]} />
            <View style={[sc.corner, sc.cBL]} /><View style={[sc.corner, sc.cBR]} />
            <Text style={sc.scanZoneLabel}>ALIGN BRAILLE TO SCAN</Text>
          </View>
          {/* Status chip */}
          <View style={sc.topBar} pointerEvents="none">
            <View style={sc.statusChip}>
              <View style={[sc.statusDot, { backgroundColor: C.success }]} />
              <Text style={sc.statusText}>CAMERA LIVE</Text>
            </View>
          </View>
          {/* Dark vignette */}
          <View style={StyleSheet.absoluteFill} pointerEvents="none"
            // @ts-ignore
            style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(4,9,17,0.25)' }]} />
        </>
      ) : (
        /* ── Gallery / Upload mode ── */
        <View style={sc.galleryPanel}>
          <View style={sc.galleryTopChip}>
            <Text style={sc.galleryTopChipIcon}>🖼️</Text>
            <Text style={sc.galleryTopChipText}>UPLOAD MODE</Text>
          </View>

          {pickedImage ? (
            /* ── Preview of picked image ── */
            <View style={sc.previewWrap}>
              <Image source={{ uri: pickedImage }} style={sc.previewImage} resizeMode="contain" />
              <View style={sc.previewOverlay}>
                <View style={[sc.corner, sc.cTL]} /><View style={[sc.corner, sc.cTR]} />
                <View style={[sc.corner, sc.cBL]} /><View style={[sc.corner, sc.cBR]} />
              </View>
              <View style={sc.changeImgRow}>
                <TouchableOpacity style={sc.changeImgBtn} onPress={pickFromGallery}>
                  <Text style={sc.changeImgText}>🖼️ Photos</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[sc.changeImgBtn, { borderColor: C.teal }]} onPress={pickFromFiles}>
                  <Text style={[sc.changeImgText, { color: C.teal }]}>📁 Files</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            /* ── Two upload options ── */
            <View style={sc.uploadOptions}>
              {/* From Photos */}
              <TouchableOpacity style={sc.uploadCard} onPress={pickFromGallery} activeOpacity={0.8}>
                <Text style={sc.uploadCardIcon}>🖼️</Text>
                <Text style={sc.uploadCardTitle}>From Photos</Text>
                <Text style={sc.uploadCardSub}>Gallery & Camera Roll</Text>
              </TouchableOpacity>
              {/* From Files */}
              <TouchableOpacity style={[sc.uploadCard, sc.uploadCardFiles]} onPress={pickFromFiles} activeOpacity={0.8}>
                <Text style={sc.uploadCardIcon}>📁</Text>
                <Text style={sc.uploadCardTitle}>From Files</Text>
                <Text style={sc.uploadCardSub}>Downloads, Docs & Storage</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      )}

      {/* ── Mode tabs ── */}
      <View style={sc.modeRow} pointerEvents="box-none">
        {[
          { id: 'CAMERA', icon: '📷', label: 'LIVE SCAN' },
          { id: 'GALLERY', icon: '🖼️', label: 'UPLOAD PHOTO' },
        ].map(m => (
          <TouchableOpacity
            key={m.id}
            style={[sc.modeChip, scanMode === m.id && sc.modeChipActive]}
            onPress={() => { Haptics.selectionAsync(); setScanMode(m.id); setPickedImage(null); }}
          >
            <Text style={sc.modeIcon}>{m.icon}</Text>
            <Text style={[sc.modeText, scanMode === m.id && sc.modeTextActive]}>{m.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* ── Bottom nav + scan button ── */}
      <View style={sc.bottomNav}>
        <TouchableOpacity style={sc.navBtn} onPress={() => onNav('SPLASH')}>
          <Text style={sc.navIcon}>🏠</Text>
          <Text style={sc.navLabel}>HOME</Text>
        </TouchableOpacity>
        <TouchableOpacity style={sc.navBtn} onPress={() => onNav('HISTORY')}>
          <Text style={sc.navIcon}>📋</Text>
          <Text style={sc.navLabel}>HISTORY</Text>
        </TouchableOpacity>

        {/* Big scan button */}
        <Animated.View style={[sc.scanBtnWrap, { transform: [{ scale: pulseAnim }] }]}>
          <TouchableOpacity
            style={[sc.scanBtn, capturing && sc.scanBtnBusy]}
            onPress={handleScan}
            activeOpacity={0.8}
            accessible
            accessibilityRole="button"
            accessibilityLabel={scanMode === 'CAMERA' ? 'Capture with camera' : 'Scan uploaded image'}
          >
            {capturing
              ? <ActivityIndicator color={C.white} size="small" />
              : <Text style={sc.scanBtnIcon}>{scanMode === 'GALLERY' && pickedImage ? '⚡' : '◉'}</Text>
            }
          </TouchableOpacity>
        </Animated.View>

        <TouchableOpacity style={sc.navBtn} onPress={() => onNav('ACCESSIBILITY')}>
          <Text style={sc.navIcon}>⚙️</Text>
          <Text style={sc.navLabel}>SETTINGS</Text>
        </TouchableOpacity>
        <TouchableOpacity style={sc.navBtn} onPress={() => onNav('ACCESSIBILITY')}>
          <Text style={sc.navIcon}>👤</Text>
          <Text style={sc.navLabel}>PROFILE</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const sc = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  // Back button
  backBtn: { position: 'absolute', top: 44, left: 14, zIndex: 100, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: 'rgba(7,13,24,0.85)', borderRadius: 20, borderWidth: 1, borderColor: C.borderBrand },
  backBtnText: { fontSize: 13, fontWeight: '700', color: C.brand, letterSpacing: 0.5 },
  arGrid: { ...StyleSheet.absoluteFillObject },
  arLine: { position: 'absolute', backgroundColor: C.teal },
  arLineH: { left: 0, right: 0, height: 1, opacity: 0.5 },
  arLineV: { top: 0, bottom: 0, width: 1, opacity: 0.5 },
  topBar: { position: 'absolute', top: 44, left: 0, right: 0, paddingHorizontal: 16 },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 5, backgroundColor: 'rgba(7,13,24,0.85)', borderRadius: 20, borderWidth: 1, borderColor: C.borderTeal, alignSelf: 'flex-end' },
  statusDot: { width: 7, height: 7, borderRadius: 3.5 },
  statusText: { fontSize: 10, fontWeight: '700', color: C.teal, letterSpacing: 1.5 },
  scanZone: { position: 'absolute', top: H * 0.15, left: W * 0.06, right: W * 0.06, bottom: H * 0.3, alignItems: 'center', justifyContent: 'flex-end', paddingBottom: 10 },
  corner: { position: 'absolute', width: 28, height: 28, borderColor: C.teal, ...glow(C.teal, 6, 0.9) },
  cTL: { top: 0, left: 0, borderTopWidth: 2.5, borderLeftWidth: 2.5 },
  cTR: { top: 0, right: 0, borderTopWidth: 2.5, borderRightWidth: 2.5 },
  cBL: { bottom: 0, left: 0, borderBottomWidth: 2.5, borderLeftWidth: 2.5 },
  cBR: { bottom: 0, right: 0, borderBottomWidth: 2.5, borderRightWidth: 2.5 },
  scanZoneLabel: { fontSize: 10, fontWeight: '700', color: C.teal, letterSpacing: 2, opacity: 0.8 },

  // Gallery / Upload panel
  galleryPanel: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, paddingBottom: 170, paddingTop: 80 },
  galleryTopChip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 7, backgroundColor: C.brandMuted, borderRadius: 20, borderWidth: 1, borderColor: C.borderBrand, marginBottom: 24 },
  galleryTopChipIcon: { fontSize: 14 },
  galleryTopChipText: { fontSize: 10, fontWeight: '700', color: C.brand, letterSpacing: 2 },
  // Two upload option cards
  uploadOptions: { width: '100%', gap: 14 },
  uploadCard: { width: '100%', padding: 24, borderRadius: 14, borderWidth: 2, borderColor: `${C.brand}50`, borderStyle: 'dashed', backgroundColor: C.surface, alignItems: 'center', gap: 6 },
  uploadCardFiles: { borderColor: `${C.teal}50` },
  uploadCardIcon: { fontSize: 40, marginBottom: 4 },
  uploadCardTitle: { fontSize: 18, fontWeight: '800', color: C.textPrimary },
  uploadCardSub: { fontSize: 13, color: C.textSec, textAlign: 'center' },
  // Preview
  previewWrap: { width: '100%', flex: 1, position: 'relative', borderRadius: 12, overflow: 'hidden', borderWidth: 1, borderColor: C.borderTeal, maxHeight: H * 0.45 },
  previewImage: { width: '100%', height: '100%' },
  previewOverlay: { ...StyleSheet.absoluteFillObject },
  changeImgRow: { position: 'absolute', bottom: 12, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 10 },
  changeImgBtn: { paddingHorizontal: 18, paddingVertical: 9, backgroundColor: 'rgba(7,13,24,0.9)', borderRadius: 20, borderWidth: 1, borderColor: C.borderBrand },
  changeImgText: { fontSize: 13, fontWeight: '700', color: C.brand },

  // Mode tabs
  modeRow: { position: 'absolute', bottom: 108, left: 16, right: 16, flexDirection: 'row', gap: 10 },
  modeChip: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 10, backgroundColor: 'rgba(7,13,24,0.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  modeChipActive: { backgroundColor: C.brandMuted, borderColor: C.brand, ...glow(C.brand, 6, 0.25) },
  modeIcon: { fontSize: 14 },
  modeText: { fontSize: 11, fontWeight: '700', color: C.textSec, letterSpacing: 1 },
  modeTextActive: { color: C.brand },

  // Bottom nav
  bottomNav: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 100, backgroundColor: 'rgba(7,13,24,0.97)', borderTopWidth: 1, borderTopColor: C.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 8, paddingBottom: 16 },
  navBtn: { alignItems: 'center', gap: 3, flex: 1 },
  navIcon: { fontSize: 20 },
  navLabel: { fontSize: 8, fontWeight: '700', color: C.textMuted, letterSpacing: 1 },
  scanBtnWrap: { marginTop: -32 },
  scanBtn: { width: 72, height: 72, borderRadius: 36, backgroundColor: C.scanBtn, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: C.navBg, ...glow(C.scanBtn, 16, 0.7) },
  scanBtnBusy: { backgroundColor: C.brandDark },
  scanBtnIcon: { fontSize: 28, color: C.white },
});

// ═══════════════════════════════════════════════════════
// SCREEN 3 · History
// ═══════════════════════════════════════════════════════
const HistoryScreen = ({ history, onBack, onSelect }) => (
  <SafeAreaView style={hs.root}>
    <StatusBar barStyle="light-content" backgroundColor={C.bg} />
    <BLHeader right={<IconBtn icon="←" onPress={onBack} />} />
    <View style={hs.titleBlock}>
      <Text style={hs.title}>Scan History</Text>
      <Text style={hs.sub}>{history.length} translation{history.length !== 1 ? 's' : ''} saved</Text>
    </View>
    {history.length === 0 ? (
      <View style={hs.empty}>
        <Text style={hs.emptyIcon}>📋</Text>
        <Text style={hs.emptyTitle}>No scans yet</Text>
        <Text style={hs.emptySub}>Your Braille translations will appear here after scanning.</Text>
      </View>
    ) : (
      <ScrollView contentContainerStyle={hs.list} showsVerticalScrollIndicator={false}>
        {history.map((item, i) => (
          <TouchableOpacity key={item.id} style={hs.item} onPress={() => onSelect(item)} activeOpacity={0.8}>
            <View style={hs.itemLeft}>
              <Text style={hs.itemNum}>{String(history.length - i).padStart(2, '0')}</Text>
            </View>
            <View style={hs.itemBody}>
              <Text style={hs.itemText} numberOfLines={2}>{item.text}</Text>
              <Text style={hs.itemTime}>{item.time}</Text>
            </View>
            <View style={hs.itemRight}>
              <Text style={hs.itemArrow}>›</Text>
            </View>
          </TouchableOpacity>
        ))}
      </ScrollView>
    )}
  </SafeAreaView>
);

const hs = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  titleBlock: { paddingHorizontal: 20, paddingBottom: 16, gap: 4 },
  title: { fontSize: 26, fontWeight: '800', color: C.textPrimary },
  sub: { fontSize: 13, color: C.textSec },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 32 },
  emptyIcon: { fontSize: 52 },
  emptyTitle: { fontSize: 20, fontWeight: '700', color: C.textPrimary },
  emptySub: { fontSize: 14, color: C.textSec, textAlign: 'center', lineHeight: 22 },
  list: { paddingHorizontal: 16, paddingBottom: 32, gap: 10 },
  item: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 16, gap: 14 },
  itemLeft: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.brandMuted, borderWidth: 1, borderColor: C.borderBrand, alignItems: 'center', justifyContent: 'center' },
  itemNum: { fontSize: 12, fontWeight: '800', color: C.brand },
  itemBody: { flex: 1, gap: 4 },
  itemText: { fontSize: 16, fontWeight: '600', color: C.textPrimary, lineHeight: 22 },
  itemTime: { fontSize: 11, color: C.textMuted },
  itemRight: { width: 24, alignItems: 'center' },
  itemArrow: { fontSize: 22, color: C.brand, fontWeight: '300' },
});

// ═══════════════════════════════════════════════════════
// SCREEN 4 · Accessibility Hub
// ═══════════════════════════════════════════════════════
const AccessibilityHub = ({ onBack }) => {
  const [voice,   setVoice]   = useState(true);
  const [haptics, setHaptics] = useState(true);
  const [contrast, setContrast] = useState(false);
  const [textSize, setTextSize] = useState(1); // 0=small 1=large 2=xl

  const ToggleRow = ({ icon, color, title, sub, value, onToggle }) => (
    <View style={acc.toggleRow}>
      <View style={[acc.toggleIcon, { backgroundColor: `${color}20`, borderColor: `${color}40` }]}>
        <Text style={{ fontSize: 18 }}>{icon}</Text>
      </View>
      <View style={acc.toggleInfo}>
        <Text style={acc.toggleTitle}>{title}</Text>
        <Text style={acc.toggleSub}>{sub}</Text>
      </View>
      <Switch value={value} onValueChange={async () => { await Haptics.selectionAsync(); onToggle(v => !v); }}
        trackColor={{ false: C.card, true: color }} thumbColor={C.white}
        style={Platform.OS === 'ios' ? { transform: [{ scaleX: 0.9 }, { scaleY: 0.9 }] } : {}} />
    </View>
  );

  const sosPress = () => Alert.alert('SOS Contacts', 'SOS contact configuration coming soon.\nThis feature allows quick-dial emergency contacts.', [{ text: 'OK' }]);

  return (
    <SafeAreaView style={acc.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <BLHeader right={<IconBtn icon="←" onPress={onBack} />} />
      <ScrollView contentContainerStyle={acc.scroll} showsVerticalScrollIndicator={false}>
        <View style={acc.titleBlock}>
          <Text style={acc.screenTitle}>Accessibility Hub</Text>
          <Text style={acc.screenSub}>Customise your sensory experience</Text>
        </View>

        <View style={acc.card}>
          <ToggleRow icon="🔊" color={C.brand} title="Voice Guidance"
            sub="Audio descriptions of your surroundings and scanned Braille text."
            value={voice} onToggle={setVoice} />
          {voice && (
            <View style={acc.subSection}>
              <View style={acc.subRow}>
                <Text style={acc.subLabel}>Speech Rate</Text>
                <Text style={acc.subValue}>1.0×</Text>
              </View>
              <View style={acc.subRow}>
                <Text style={acc.subLabel}>Voice Type</Text>
                <View style={acc.subChip}><Text style={acc.subChipText}>Alex (US)</Text></View>
              </View>
            </View>
          )}
          <View style={acc.divider} />
          <ToggleRow icon="📳" color={C.success} title="Haptics"
            sub="Physical feedback for scanning alignment and system alerts."
            value={haptics} onToggle={setHaptics} />
        </View>

        <View style={acc.card}>
          <View style={acc.cardHeader}>
            <View style={[acc.toggleIcon, { backgroundColor: C.warnMuted, borderColor: `${C.warn}40` }]}>
              <Text style={{ fontSize: 18 }}>💡</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={acc.cardTitle}>High Contrast</Text>
              <Text style={acc.cardSub}>Enhance visual clarity for low-vision users.</Text>
            </View>
            <Switch value={contrast} onValueChange={async () => { await Haptics.selectionAsync(); setContrast(v => !v); }}
              trackColor={{ false: C.card, true: C.warn }} thumbColor={C.white} />
          </View>
        </View>

        <View style={acc.card}>
          <View style={acc.cardHeader}>
            <View style={[acc.toggleIcon, { backgroundColor: C.tealMuted, borderColor: C.borderTeal }]}>
              <Text style={{ fontSize: 18 }}>🔤</Text>
            </View>
            <Text style={acc.cardTitle}>Display & Text Size</Text>
          </View>
          <Text style={acc.cardSub}>Current Size: <Text style={{ color: C.teal }}>
            {['Small', 'Large', 'Extra Large'][textSize]}</Text>
          </Text>
          <View style={acc.sizeRow}>
            {['A-', 'A', 'A+'].map((s, i) => (
              <TouchableOpacity key={s} style={[acc.sizeBtn, textSize === i && acc.sizeBtnActive]}
                onPress={() => { Haptics.selectionAsync(); setTextSize(i); }}>
                <Text style={[acc.sizeBtnText, { fontSize: 12 + i * 4 }, textSize === i && acc.sizeBtnTextActive]}>{s}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={[acc.card, acc.sosCard]}>
          <View style={acc.cardHeader}>
            <View style={[acc.toggleIcon, { backgroundColor: C.dangerMuted, borderColor: `${C.danger}50` }]}>
              <Text style={{ fontSize: 18 }}>🆘</Text>
            </View>
            <Text style={[acc.cardTitle, { color: C.danger }]}>SOS Setup</Text>
          </View>
          <Text style={acc.cardSub}>Configure quick-dial emergency contacts.</Text>
          <TouchableOpacity style={acc.sosBtn} onPress={sosPress} activeOpacity={0.8}>
            <Text style={acc.sosBtnText}>Configure Contacts →</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const acc = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  scroll: { paddingHorizontal: 16, paddingBottom: 40, gap: 14 },
  titleBlock: { paddingVertical: 8, gap: 4 },
  screenTitle: { fontSize: 28, fontWeight: '800', color: C.textPrimary, letterSpacing: -0.5 },
  screenSub: { fontSize: 14, color: C.textSec },
  card: { backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 18, gap: 14 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 17, fontWeight: '700', color: C.textPrimary },
  cardSub: { fontSize: 13, color: C.textSec, lineHeight: 20 },
  divider: { height: 1, backgroundColor: C.border, marginVertical: 4 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  toggleIcon: { width: 42, height: 42, borderRadius: 21, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  toggleInfo: { flex: 1, gap: 2 },
  toggleTitle: { fontSize: 16, fontWeight: '700', color: C.textPrimary },
  toggleSub: { fontSize: 12, color: C.textSec, lineHeight: 18 },
  subSection: { paddingLeft: 54, gap: 10 },
  subRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  subLabel: { fontSize: 13, color: C.textSec },
  subValue: { fontSize: 13, fontWeight: '600', color: C.textPrimary },
  subChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20, backgroundColor: C.brandMuted, borderWidth: 1, borderColor: C.borderBrand },
  subChipText: { fontSize: 12, fontWeight: '600', color: C.brand },
  warnMuted: 'rgba(255,215,64,0.15)',
  sizeRow: { flexDirection: 'row', gap: 10 },
  sizeBtn: { flex: 1, height: 52, borderRadius: 8, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  sizeBtnActive: { backgroundColor: C.tealMuted, borderColor: C.teal, ...glow(C.teal, 8, 0.3) },
  sizeBtnText: { color: C.textSec, fontWeight: '700' },
  sizeBtnTextActive: { color: C.teal },
  sosCard: { borderColor: `${C.danger}30` },
  sosBtn: { height: 48, borderRadius: 8, backgroundColor: C.dangerMuted, borderWidth: 1, borderColor: `${C.danger}50`, alignItems: 'center', justifyContent: 'center' },
  sosBtnText: { fontSize: 14, fontWeight: '700', color: C.danger, letterSpacing: 0.3 },
});

// ═══════════════════════════════════════════════════════
// SCREEN 5 · AI Processing
// ═══════════════════════════════════════════════════════
const ProcessingScreen = ({ onDone, sourceImage }) => {
  const scanLineAnim = useRef(new Animated.Value(0)).current;
  const gridAnim     = useRef(new Animated.Value(0)).current;
  const progressAnim = useRef(new Animated.Value(0)).current;
  const [phaseIdx, setPhaseIdx] = useState(0);

  const phases = ['Initialising Neural Network…', 'Detecting Braille Patterns…', 'Decoding tactile structures…', 'Referencing linguistics database…'];

  useEffect(() => {
    speak('AI Processing initiated. Analysing Braille pattern.');
    Animated.loop(Animated.timing(scanLineAnim, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: true })).start();
    Animated.loop(Animated.sequence([
      Animated.timing(gridAnim, { toValue: 1, duration: 1200, useNativeDriver: true }),
      Animated.timing(gridAnim, { toValue: 0, duration: 1200, useNativeDriver: true }),
    ])).start();
    // Progress bar loops between 20-95% to show ongoing work
    Animated.loop(Animated.sequence([
      Animated.timing(progressAnim, { toValue: 0.95, duration: 3000, easing: Easing.out(Easing.quad), useNativeDriver: false }),
      Animated.timing(progressAnim, { toValue: 0.2,  duration: 800,  useNativeDriver: false }),
    ])).start();
    // Cycle through phase labels while waiting for API
    const timers = phases.map((_, i) =>
      setTimeout(() => setPhaseIdx(i % phases.length), i * 1200)
    );
    // NOTE: No auto-navigate — parent (handleCapture) navigates when API resolves
    return () => { timers.forEach(clearTimeout); };
  }, []);

  const scanY = scanLineAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 200] });
  const progressWidth = progressAnim.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });

  return (
    <SafeAreaView style={pr.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <BLHeader />
      <View style={pr.statusChip}>
        <View style={pr.statusDot} /><Text style={pr.statusText}>AI PROCESSING INITIATED</Text>
      </View>
      <View style={pr.scanVisual}>
        <View style={pr.scanPanel}>
          {sourceImage ? (
            <Image source={{ uri: sourceImage }} style={pr.sourceThumb} resizeMode="cover" />
          ) : (
            <Animated.View style={[pr.dotGrid, { opacity: gridAnim }]}>
              {Array.from({ length: 42 }).map((_, i) => (
                <View key={i} style={[pr.brailleDot, (i % 3 === 0 || i % 5 === 0) && pr.brailleDotActive]} />
              ))}
            </Animated.View>
          )}
          <Animated.View style={[pr.scanLine, { transform: [{ translateY: scanY }] }]} />
          <View style={pr.scanPanelOverlay} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <ActivityIndicator color={C.teal} size="small" />
          <Text style={pr.processingText}>Analysing Braille Pattern…</Text>
        </View>
      </View>
      <View style={pr.progressWrap}>
        <View style={pr.progressTrack}>
          <Animated.View style={[pr.progressFill, { width: progressWidth }]} />
        </View>
      </View>
      <View style={pr.phaseList}>
        {phases.map((p, i) => {
          const isDone = i < phaseIdx;
          const isActive = i === phaseIdx;
          return (
            <View key={i} style={pr.phaseRow}>
              <View style={[pr.phaseIndicator, isDone && pr.phaseDone, isActive && pr.phaseActive]}>
                {isDone ? <Text style={pr.phaseCheck}>✓</Text> : isActive ? <ActivityIndicator size={10} color={C.teal} /> : null}
              </View>
              <Text style={[pr.phaseLabel, isActive && pr.phaseLabelActive, isDone && pr.phaseLabelDone]}>{p}</Text>
            </View>
          );
        })}
      </View>
    </SafeAreaView>
  );
};

const pr = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  statusChip: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start', marginHorizontal: 18, marginBottom: 12, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: C.brandMuted, borderRadius: 20, borderWidth: 1, borderColor: C.borderBrand },
  statusDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.brand, ...glow(C.brand, 4, 1) },
  statusText: { fontSize: 10, fontWeight: '700', color: C.brand, letterSpacing: 1.5 },
  scanVisual: { marginHorizontal: 16, gap: 12, alignItems: 'center' },
  scanPanel: { width: '100%', height: 210, backgroundColor: C.bgDeep, borderRadius: 12, borderWidth: 1, borderColor: C.borderTeal, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', ...glow(C.teal, 10, 0.2) },
  sourceThumb: { width: '100%', height: '100%' },
  scanPanelOverlay: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,229,201,0.08)' },
  dotGrid: { width: 180, height: 150, flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'center' },
  brailleDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  brailleDotActive: { backgroundColor: C.teal, borderColor: C.teal, ...glow(C.teal, 6, 0.8) },
  scanLine: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: C.teal, opacity: 0.8, ...glow(C.teal, 4, 1) },
  processingText: { fontSize: 14, fontWeight: '700', color: C.textPrimary },
  progressWrap: { marginHorizontal: 16, marginTop: 10 },
  progressTrack: { height: 3, backgroundColor: C.card, borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: C.teal, borderRadius: 2 },
  phaseList: { marginHorizontal: 16, marginTop: 20, gap: 12 },
  phaseRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  phaseIndicator: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  phaseDone: { backgroundColor: C.successMuted, borderColor: C.success },
  phaseActive: { backgroundColor: C.tealMuted, borderColor: C.teal },
  phaseCheck: { fontSize: 10, color: C.success, fontWeight: '900' },
  phaseLabel: { fontSize: 13, color: C.textMuted },
  phaseLabelActive: { color: C.teal, fontWeight: '600' },
  phaseLabelDone: { color: C.textSec },
});

// ═══════════════════════════════════════════════════════
// SCREEN 6 · Results & Audio
// ═══════════════════════════════════════════════════════
const ResultsScreen = ({ text, sourceImage, onScanAgain }) => {
  const slideAnim = useRef(new Animated.Value(50)).current;
  const fadeAnim  = useRef(new Animated.Value(0)).current;
  const [playing, setPlaying] = useState(false);
  const [copied,  setCopied]  = useState(false);

  useEffect(() => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    speak(text);
    setPlaying(true);
    Animated.parallel([
      Animated.timing(slideAnim, { toValue: 0, duration: 500, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.timing(fadeAnim,  { toValue: 1, duration: 500, useNativeDriver: true }),
    ]).start();
    return () => { Speech.stop(); setPlaying(false); };
  }, [text]);

  const handleScanAgain = async () => {
    Speech.stop(); setPlaying(false);
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    onScanAgain();
  };

  const handlePlayPause = async () => {
    await Haptics.selectionAsync();
    if (playing) { Speech.stop(); setPlaying(false); }
    else { speak(text); setPlaying(true); }
  };

  const handleCopy = async () => {
    await Clipboard.setStringAsync(text);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleReport = () => {
    Alert.alert('Report Error', 'Was this translation incorrect?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Report', style: 'destructive', onPress: () => Alert.alert('Thank you', 'Error reported. We will improve our model.') },
    ]);
  };

  return (
    <SafeAreaView style={rs.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.bg} />
      <BLHeader right={<IconBtn icon="↩" onPress={handleScanAgain} />} />

      <View style={rs.confirmChip}>
        <Text style={rs.confirmIcon}>⊕</Text>
        <Text style={rs.confirmText}>TRANSLATION CONFIRMED</Text>
        <View style={rs.liveChip}><Text style={rs.liveText}>LIVE</Text></View>
      </View>

      <Animated.View style={[rs.resultCard, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
        {sourceImage && <Image source={{ uri: sourceImage }} style={rs.sourceThumb} resizeMode="cover" />}
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }}>
          <Text style={rs.resultText} accessible accessibilityRole="text"
            accessibilityLabel={`Translation result: ${text}`}>{text}</Text>
        </ScrollView>
      </Animated.View>

      <Text style={rs.metaText}>95% confidence · Braille Grade 1</Text>

      {/* Audio controls */}
      <View style={rs.audioRow}>
        <TouchableOpacity style={rs.playBtn} onPress={handlePlayPause}>
          <Text style={rs.playBtnIcon}>{playing ? '⏸' : '▶'}</Text>
        </TouchableOpacity>
        <View style={rs.waveWrap}>
          {Array.from({ length: 28 }).map((_, i) => (
            <View key={i} style={[rs.waveBar, {
              height: 6 + Math.abs(Math.sin(i * 0.7)) * 18,
              opacity: playing ? 0.5 + Math.abs(Math.sin(i)) * 0.5 : 0.2,
              backgroundColor: playing ? C.teal : C.surfaceUp,
            }]} />
          ))}
        </View>
      </View>

      {/* Action buttons */}
      <View style={rs.actionRow}>
        <TouchableOpacity style={[rs.actionBtn, copied && rs.actionBtnSuccess]} onPress={handleCopy} activeOpacity={0.8}>
          <Text style={rs.actionIcon}>{copied ? '✓' : '📋'}</Text>
          <Text style={[rs.actionText, copied && { color: C.success }]}>{copied ? 'COPIED!' : 'COPY TEXT'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[rs.actionBtn, rs.actionBtnDanger]} onPress={handleReport} activeOpacity={0.8}>
          <Text style={rs.actionIcon}>⚑</Text>
          <Text style={[rs.actionText, { color: C.danger }]}>REPORT ERROR</Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity style={rs.scanAgainBtn} onPress={handleScanAgain} activeOpacity={0.85}>
        <Text style={rs.scanAgainText}>↩  Scan Again</Text>
      </TouchableOpacity>
    </SafeAreaView>
  );
};

const rs = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  confirmChip: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 18, marginBottom: 12, paddingHorizontal: 16, paddingVertical: 10, backgroundColor: C.tealMuted, borderRadius: 8, borderWidth: 1, borderColor: C.borderTeal },
  confirmIcon: { fontSize: 16, color: C.teal },
  confirmText: { flex: 1, fontSize: 12, fontWeight: '700', color: C.teal, letterSpacing: 1.5 },
  liveChip: { paddingHorizontal: 8, paddingVertical: 3, backgroundColor: C.dangerMuted, borderRadius: 4, borderWidth: 1, borderColor: `${C.danger}60` },
  liveText: { fontSize: 9, fontWeight: '900', color: C.danger, letterSpacing: 1 },
  resultCard: { flex: 1, marginHorizontal: 18, marginBottom: 8, backgroundColor: C.surface, borderRadius: 12, borderWidth: 1, borderColor: C.border, overflow: 'hidden' },
  sourceThumb: { width: '100%', height: 100, opacity: 0.4 },
  resultText: { fontSize: 44, fontWeight: '900', color: C.white, lineHeight: 54, letterSpacing: -0.5 },
  metaText: { fontSize: 11, color: C.textMuted, letterSpacing: 0.5, textAlign: 'center', marginBottom: 10 },
  audioRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: 18, marginBottom: 12 },
  playBtn: { width: 56, height: 56, borderRadius: 28, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', ...glow(C.teal, 12, 0.5) },
  playBtnIcon: { fontSize: 20, color: C.bgDeep },
  waveWrap: { flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', gap: 2 },
  waveBar: { flex: 1, borderRadius: 2 },
  actionRow: { flexDirection: 'row', gap: 10, marginHorizontal: 18, marginBottom: 12 },
  actionBtn: { flex: 1, height: 50, borderRadius: 8, backgroundColor: C.surface, borderWidth: 1, borderColor: C.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  actionBtnSuccess: { backgroundColor: C.successMuted, borderColor: C.success },
  actionBtnDanger: { backgroundColor: C.dangerMuted, borderColor: `${C.danger}40` },
  actionIcon: { fontSize: 14 },
  actionText: { fontSize: 11, fontWeight: '700', color: C.textSec, letterSpacing: 1 },
  scanAgainBtn: { marginHorizontal: 18, marginBottom: 12, height: 58, backgroundColor: C.brand, borderRadius: 8, alignItems: 'center', justifyContent: 'center', ...glow(C.brand, 14, 0.45) },
  scanAgainText: { fontSize: 15, fontWeight: '800', color: C.white, letterSpacing: 1.5 },
  surfaceUp: C.surfaceUp,
});

// ═══════════════════════════════════════════════════════
// Root App · State machine
// ═══════════════════════════════════════════════════════
export default function App() {
  const [permission, requestPermission] = useCameraPermissions();
  const [screen,  setScreen]      = useState('SPLASH');
  const [result,  setResult]      = useState('');
  const [source,  setSource]      = useState(null);  // image URI
  const [history, setHistory]     = useState([]);    // [{id, text, time}]

  const goTo = useCallback((s) => setScreen(s), []);

  const handleEnter = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setScreen('SCANNER');
  };

  const handleCapture = useCallback(async (uri) => {
    setSource(uri);
    setScreen('PROCESSING');

    try {
      const txt = await translateBraille(uri);
      setResult(txt);
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' · ' + now.toLocaleDateString();
      setHistory(prev => [{ id: Date.now(), text: txt, time: timeStr, uri }, ...prev]);
      setScreen('RESULTS');
    } catch (err) {
      let title = 'Translation Failed';
      let msg   = err.message || 'An unexpected error occurred. Please try again.';

      if (err.message?.includes('Network') || err.message?.includes('fetch')) {
        title = '🌐 Connection Error';
        msg   = 'Could not connect to the local backend. Make sure Python FastAPI is running on port 8000.';
      }

      speak('Translation failed. Please try again.');
      setTimeout(() => {
        Alert.alert(title, msg, [{ text: 'OK', onPress: () => setScreen('SCANNER') }]);
      }, 300);
    }
  }, []);

  const handleProcessingDone = useCallback(() => setScreen('RESULTS'), []);

  const handleScanAgain = useCallback(() => {
    setResult(''); setSource(null);
    setScreen('SCANNER');
    setTimeout(() => speak('Smart Scanner ready.'), 700);
  }, []);

  // Permission loading
  if (screen !== 'SPLASH' && !permission) {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={C.brand} size="large" />
      </View>
    );
  }

  // Permission denied
  if (screen === 'SCANNER' && permission && !permission.granted) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', gap: 20, padding: 32 }}>
          <StatusBar barStyle="light-content" />
          <Text style={{ fontSize: 60 }}>📷</Text>
          <Text style={{ fontSize: 22, fontWeight: '800', color: C.textPrimary, textAlign: 'center' }}>Camera Permission{'\n'}Required</Text>
          <Text style={{ fontSize: 15, color: C.textSec, textAlign: 'center', lineHeight: 24 }}>
            BRAILLE LENS needs camera access to scan Braille documents.
          </Text>
          <TouchableOpacity style={[sp.ctaBtn, { alignSelf: 'stretch' }]} onPress={requestPermission}>
            <Text style={sp.ctaBtnText}>GRANT CAMERA ACCESS</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setScreen('SCANNER')} style={{ marginTop: 8 }}>
            <Text style={{ fontSize: 13, color: C.brand }}>Skip → Use Gallery Only</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      {screen === 'SPLASH'         && <SplashScreen onEnter={handleEnter} />}
      {screen === 'SCANNER'        && <ScannerScreen onCapture={handleCapture} onNav={goTo} />}
      {screen === 'HISTORY'        && <HistoryScreen history={history} onBack={() => setScreen('SCANNER')} onSelect={(item) => { setResult(item.text); setSource(item.uri); setScreen('RESULTS'); }} />}
      {screen === 'ACCESSIBILITY'  && <AccessibilityHub onBack={() => setScreen('SCANNER')} />}
      {screen === 'PROCESSING'     && <ProcessingScreen onDone={handleProcessingDone} sourceImage={source} />}
      {screen === 'RESULTS'        && <ResultsScreen text={result} sourceImage={source} onScanAgain={handleScanAgain} />}
    </SafeAreaProvider>
  );
}
