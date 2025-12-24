import { Tabs } from 'expo-router';
import React from 'react';
import { LogBox } from 'react-native';

LogBox.ignoreLogs(['expo-notifications: Android Push notifications']);

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // THIS IS THE FIX: It hides the entire bottom bar (Home/Explore)
        tabBarStyle: { display: 'none' }, 
      }}>
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          // No icons needed as the bar is hidden
        }}
      />
      <Tabs.Screen
        name="explore"
        options={{
          // Hides the "Explore" route from the navigation bar entirely
          href: null, 
        }}
      />
    </Tabs>
  );
}