import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Modal, Text, TouchableOpacity, Platform, Alert } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

// --- CONFIGURATION ---
const GEOFENCE_TASK_NAME = 'hrms-production-geofence';
const IGNORE_TIMESTAMP_KEY = '@ignore_until';
const OFFICE_COORDS = { lat: 18.58300295858, lon: 73.72606481487686 }; 
const RADIUS_METERS = 100;

// Haversine Distance Calculation
const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371e3; 
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) * Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
};

// Helper: Unified Notification Dispatcher
const sendBoundaryNotification = async (message: string) => {
  const ignoreUntil = await AsyncStorage.getItem(IGNORE_TIMESTAMP_KEY);
  const now = Date.now();
  
  if (!ignoreUntil || now > parseInt(ignoreUntil)) {
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Boundary Alert 📍",
        body: message,
        sound: true,
        priority: Notifications.AndroidNotificationPriority.MAX,
      },
      trigger: null,
    });
  }
};

// --- LOGIC 1: BACKGROUND GEOFENCE (Native Hardware Backup) ---
TaskManager.defineTask(GEOFENCE_TASK_NAME, async ({ data: { eventType }, error }: any) => {
  if (error) return;
  if (eventType === Location.GeofencingEventType.Exit) {
    await sendBoundaryNotification("Hardware Detect: You left the office premises.");
  }
});

export default function HomeScreen() {
  const [showModal, setShowModal] = useState(false);
  const webViewRef = useRef(null);

  useEffect(() => {
    // ✅ FIX: TypeScript NotificationBehavior Error resolved
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true, 
        shouldShowList: true,   
      }),
    });

    setupApp();

    const sub = Notifications.addNotificationResponseReceivedListener(() => {
      setShowModal(true);
    });
    return () => sub.remove();
  }, []);

  const setupApp = async () => {
    // 1. Permissions
    await Notifications.requestPermissionsAsync();
    await Location.requestForegroundPermissionsAsync();
    const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();

    // 2. Android Channel Registration
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('hrms-alerts', {
        name: 'HRMS Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
      });
    }

    if (bgStatus === 'granted') {
      startGeofencing();
      scheduleDailyCheckIn();
      
      // ✅ LOGIC 2: MANUAL MONITOR (Runs every 60 seconds)
      // This ensures the notification fires even if the Geofence "sleeps"
      setInterval(checkManualDistance, 60000); 
      
      // Initial check on startup (Wait 4 seconds for GPS warm-up)
      setTimeout(checkManualDistance, 4000); 
    } else {
      Alert.alert("Permission", "Please set Location to 'Allow all the time' in Settings.");
    }
  };

  const checkManualDistance = async () => {
    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const dist = getDistance(loc.coords.latitude, loc.coords.longitude, OFFICE_COORDS.lat, OFFICE_COORDS.lon);
      
      console.log(`Current distance check: ${dist.toFixed(2)}m`);

      if (dist > RADIUS_METERS) {
        await sendBoundaryNotification(`Manual Detect: You are ${dist.toFixed(0)}m outside the zone.`);
      }
    } catch (e) {
      console.log("GPS busy or signal lost.");
    }
  };

  const startGeofencing = async () => {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(GEOFENCE_TASK_NAME);
    if (isRegistered) await Location.stopGeofencingAsync(GEOFENCE_TASK_NAME);

    await Location.startGeofencingAsync(GEOFENCE_TASK_NAME, [{
      identifier: 'OFFICE_ZONE',
      latitude: OFFICE_COORDS.lat,
      longitude: OFFICE_COORDS.lon,
      radius: RADIUS_METERS,
      notifyOnExit: true,
    }]);
  };

  const scheduleDailyCheckIn = async () => {
    // Clean old triggers
    await Notifications.cancelAllScheduledNotificationsAsync();

    // ✅ LOGIC 3: 10:30 AM Daily Native Reminder
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Check-In Reminder ⏰",
        body: "It's 10:30 AM! Please check-in to HRMS Smart-Remind.",
        sound: true,
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DAILY,
        hour: 10,
        minute: 30,
      } as any,
    });
  };

  const handleIgnore = async () => {
    const oneHourLater = Date.now() + 3600000; 
    await AsyncStorage.setItem(IGNORE_TIMESTAMP_KEY, oneHourLater.toString());
    setShowModal(false);
    Alert.alert("Paused", "Notifications stopped for 1 hour.");
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
        <WebView 
          ref={webViewRef}
          source={{ uri: 'https://hrms.stackmentalist.com' }} 
          style={{ flex: 1 }} 
        />

        <Modal visible={showModal} transparent animationType="slide">
          <View style={styles.overlay}>
            <View style={styles.modal}>
              <Text style={styles.title}>Boundary Alert</Text>
              <Text style={styles.bodyText}>You are outside the office zone. Pause alerts for 1 hour?</Text>
              <View style={styles.row}>
                <TouchableOpacity onPress={() => setShowModal(false)} style={styles.btnSec}>
                  <Text style={styles.btnTextSec}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleIgnore} style={styles.btnPrim}>
                  <Text style={styles.btnTextPrim}>Ignore 1 Hr</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  modal: { width: '85%', backgroundColor: '#fff', padding: 25, borderRadius: 15, elevation: 5 },
  title: { fontSize: 20, fontWeight: 'bold', marginBottom: 12, color: '#1A237E' },
  bodyText: { fontSize: 15, color: '#444', lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 25 },
  btnSec: { marginRight: 20, padding: 10 },
  btnTextSec: { color: '#666', fontWeight: '600' },
  btnPrim: { backgroundColor: '#1A237E', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8 },
  btnTextPrim: { color: '#fff', fontWeight: 'bold' }
});