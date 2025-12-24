import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SchedulableTriggerInputTypes } from 'expo-notifications';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Modal, Text, TouchableOpacity, Platform, Alert } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

// --- PRODUCTION CONFIGURATION ---
const GEOFENCE_TASK_NAME = 'hrms-production-geofence';
const IGNORE_TIMESTAMP_KEY = '@ignore_until';
// Actual Office Coordinates
const OFFICE_COORDS = { lat: 18.58300295858, lon: 73.72606481487686 }; 
const RADIUS_METERS = 100;

// --- BACKGROUND TASK ENGINE ---
TaskManager.defineTask(GEOFENCE_TASK_NAME, async ({ data: { eventType }, error }: any) => {
  if (error) return;

  // Triggers ONLY when user exits the 100m zone
  if (eventType === Location.GeofencingEventType.Exit) {
    const now = Date.now();
    const ignoreUntil = await AsyncStorage.getItem(IGNORE_TIMESTAMP_KEY);
    
    // Check if the 1-hour "Ignore" window is active
    if (!ignoreUntil || now > parseInt(ignoreUntil)) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: "Boundary Alert 📍",
          body: "You are outside the 100m office zone. Please remember to check-out.",
          sound: true,
          priority: Notifications.AndroidNotificationPriority.MAX,
        },
        trigger: null, // Send immediately upon exit
      });
    }
  }
});

export default function HomeScreen() {
  const [showModal, setShowModal] = useState(false);
  const webViewRef = useRef(null);

  useEffect(() => {
    setupApp();
    
    // Listener for when user taps the notification
    const subscription = Notifications.addNotificationResponseReceivedListener(() => {
      setShowModal(true);
    });
    return () => subscription.remove();
  }, []);

  const setupApp = async () => {
    // 1. Request Permissions
    await Notifications.requestPermissionsAsync();
    await Location.requestForegroundPermissionsAsync();
    const { status } = await Location.requestBackgroundPermissionsAsync();

    if (status === 'granted') {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'default',
          importance: Notifications.AndroidImportance.MAX,
        });
      }
      
      // 2. Start Production Engines
      startGeofencing();
      scheduleDailyCheckIn();
    } else {
      Alert.alert("Permission Required", "This app requires 'Allow all the time' location access to function properly.");
    }
  };

  const startGeofencing = async () => {
    const isRegistered = await TaskManager.isTaskRegisteredAsync(GEOFENCE_TASK_NAME);
    if (isRegistered) await Location.stopGeofencingAsync(GEOFENCE_TASK_NAME);

    // Watch the real office boundary
    await Location.startGeofencingAsync(GEOFENCE_TASK_NAME, [{
      identifier: 'OFFICE_ZONE',
      latitude: OFFICE_COORDS.lat,
      longitude: OFFICE_COORDS.lon,
      radius: RADIUS_METERS,
      notifyOnExit: true,
    }]);
  };

  const scheduleDailyCheckIn = async () => {
    // Clear old test reminders
    await Notifications.cancelAllScheduledNotificationsAsync();

    // Schedule for exactly 10:30 AM Daily
    await Notifications.scheduleNotificationAsync({
      content: {
        title: "Check-In Reminder ⏰",
        body: "It's 10:30 AM! Have you checked in to HRMS yet?",
        sound: true,
        priority: Notifications.AndroidNotificationPriority.HIGH,
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DAILY, //
        hour: 10,
        minute: 30,
      } as any,
    });
  };

  const handleIgnore = async () => {
    // Production Ignore Duration: 1 Hour
    const oneHourLater = Date.now() + 3600000; 
    await AsyncStorage.setItem(IGNORE_TIMESTAMP_KEY, oneHourLater.toString());
    setShowModal(false);
    
    // Stop currently active notifications
    await Notifications.cancelAllScheduledNotificationsAsync();
    Alert.alert("Alerts Paused", "You will not receive boundary alerts for the next 1 hour.");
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
              <Text style={styles.title}>Location Alert</Text>
              <Text>You are outside the office zone. Pause alerts for 1 hour?</Text>
              <View style={styles.row}>
                <TouchableOpacity onPress={() => setShowModal(false)} style={styles.btnSec}>
                  <Text>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={handleIgnore} style={styles.btnPrim}>
                  <Text style={{color: '#fff', fontWeight: 'bold'}}>Ignore 1 Hr</Text>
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
  modal: { width: '85%', backgroundColor: '#fff', padding: 25, borderRadius: 15 },
  title: { fontSize: 20, fontWeight: 'bold', marginBottom: 12, color: '#1A237E' },
  row: { flexDirection: 'row', justifyContent: 'flex-end', marginTop: 25 },
  btnSec: { marginRight: 20, padding: 10 },
  btnPrim: { backgroundColor: '#1A237E', paddingVertical: 10, paddingHorizontal: 20, borderRadius: 8 }
});