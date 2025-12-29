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

const getDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
  const R = 6371e3; 
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI/180) * Math.cos(lat2 * Math.PI/180) * Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
};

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

TaskManager.defineTask(GEOFENCE_TASK_NAME, async ({ data: { eventType }, error }: any) => {
  if (error) return;
  const status = await AsyncStorage.getItem('@attendance_status');
  if (status !== 'checked_in') return; 

  if (eventType === Location.GeofencingEventType.Exit) {
    await sendBoundaryNotification("Hardware Detect: You left the office premises.");
  }
});

export default function HomeScreen() {
  const [showModal, setShowModal] = useState(false);
  const webViewRef = useRef(null);

  useEffect(() => {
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
    await Notifications.requestPermissionsAsync();
    await Location.requestForegroundPermissionsAsync();
    const { status: bgStatus } = await Location.requestBackgroundPermissionsAsync();

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('hrms-alerts', {
        name: 'HRMS Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
      });
    }

    if (bgStatus === 'granted') {
      const status = await AsyncStorage.getItem('@attendance_status');
      if (status === 'checked_in') startGeofencing();
      scheduleDailyCheckIn();
      setInterval(checkManualDistance, 60000); 
      setTimeout(checkManualDistance, 4000); 
    } else {
      Alert.alert("Permission", "Please set Location to 'Allow all the time' in Settings.");
    }
  };

  const checkManualDistance = async () => {
    const status = await AsyncStorage.getItem('@attendance_status');
    if (status !== 'checked_in') return; 

    try {
      const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const dist = getDistance(loc.coords.latitude, loc.coords.longitude, OFFICE_COORDS.lat, OFFICE_COORDS.lon);
      if (dist > RADIUS_METERS) {
        await sendBoundaryNotification(`Manual Detect: You are outside the zone.`);
      }
    } catch (e) {
      console.log("GPS signal lost.");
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

  // --- ✅ ADDED: SMART REMINDER LOGIC (SUNDAY & HOLIDAY) ---
  const scheduleDailyCheckIn = async () => {
    const status = await AsyncStorage.getItem('@attendance_status');
    const holidaysRaw = await AsyncStorage.getItem('@holiday_list');
    const now = new Date();

    // 1. SUNDAY CHECK (0 = Sunday)
    if (now.getDay() === 0) {
      console.log("Reminder Omitted: It is Sunday.");
      await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }

    // 2. CHECKED-IN CHECK
    if (status === 'checked_in') {
      console.log("Reminder Omitted: User already checked in.");
      await Notifications.cancelAllScheduledNotificationsAsync();
      return;
    }

    // 3. HOLIDAY/LEAVE CHECK (Using data exposed by HolidayCard)
    if (holidaysRaw) {
      const holidays = JSON.parse(holidaysRaw);
      const todayStr = now.toISOString().split('T')[0]; // Format: YYYY-MM-DD
      const isHoliday = holidays.some((h: any) => h.date.startsWith(todayStr));

      if (isHoliday) {
        console.log("Reminder Omitted: Today is a Holiday/Leave day.");
        await Notifications.cancelAllScheduledNotificationsAsync();
        return;
      }
    }

    // 4. SCHEDULE IF WORK DAY
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.scheduleNotificationAsync({
      identifier: 'daily remainder', 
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

  // --- ✅ UPDATED: BRIDGE SYNC TO HANDLE HOLIDAY LIST ---
  const handleMesaage = async (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      console.log("Bridge Received JSON:", data);

      // CATCH EXPOSED HOLIDAY DATA
      if (data.type === 'HOLIDAY_LIST') {
        console.log("APK stored holiday list from Web");
        await AsyncStorage.setItem('@holiday_list', JSON.stringify(data.holidays));
        scheduleDailyCheckIn(); // Re-calculate
        return;
      }

      // HANDLE BUTTON SUCCESS
      if (data === "check-in-success") {
        await AsyncStorage.setItem('@attendance_status', 'checked_in');
        await Notifications.cancelAllScheduledNotificationsAsync();
        startGeofencing();
        Alert.alert("Check-In", "Success! Tracking is now ACTIVE.");
      } 

      if (data === "check-out-success") {
        await AsyncStorage.setItem('@attendance_status', 'checked_out');
        const isRegistered = await TaskManager.isTaskRegisteredAsync(GEOFENCE_TASK_NAME);
        if (isRegistered) await Location.stopGeofencingAsync(GEOFENCE_TASK_NAME);
        scheduleDailyCheckIn();
        Alert.alert("Check-Out", "Success! Tracking is now PAUSED.");
      }
    } catch (e) {
      // Handle non-JSON string messages if they exist
      const message = event.nativeEvent.data;
      if (message === "check-in-success") {
          await AsyncStorage.setItem('@attendance_status', 'checked_in');
          startGeofencing();
          await Notifications.cancelAllScheduledNotificationsAsync();
      } else if (message === "check-out-success") {
          await AsyncStorage.setItem('@attendance_status', 'checked_out');
          await Location.stopGeofencingAsync(GEOFENCE_TASK_NAME);
          scheduleDailyCheckIn();
      }
    }
  };

  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: '#fff' }}>
        <WebView 
          ref={webViewRef}
          source={{ uri: 'https://cqfc5jhc-5173.inc1.devtunnels.ms' }} 
          onMessage={handleMesaage}
          javaScriptEnabled={true}
          domStorageEnabled={true}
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