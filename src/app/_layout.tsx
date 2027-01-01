import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { HowToOverlay, hasSeenHowTo } from '@/components/HowToOverlay';
import { Colors } from '@/constants/colors';
import { clearTemporaryFiles } from '@/services/cacheCleanup';
import { startQueue } from '@/services/exportQueue';

export default function RootLayout() {
  // Read once, not per render: the check is synchronous and cannot change while open.
  const [showHowTo, setShowHowTo] = useState(() => !hasSeenHowTo());

  // Resume on-device exports that were interrupted.
  //
  // The store restores a job that was mid-export as 'queued', on the reasoning that
  // nothing is running any more — but nothing then started the runner, so those jobs
  // sat in the list marked "queued" for good. Since the app being killed mid-export is
  // the normal case on aggressive vendor ROMs, that is the state a user was most
  // likely to come back to: a queue that displays correctly and never moves.
  //
  // Kicked from here rather than the Jobs tab so it resumes on launch instead of
  // whenever that tab is next opened, and while the app is foregrounded, which is what
  // Android requires to start the export service.
  useEffect(() => {
    clearTemporaryFiles();
    startQueue();
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="light" />
      {showHowTo && <HowToOverlay onDone={() => setShowHowTo(false)} />}
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.chrome },
          headerTintColor: Colors.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: Colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="format" options={{ title: 'Format' }} />
        <Stack.Screen name="split" options={{ title: 'Split' }} />
        <Stack.Screen name="segments" options={{ title: 'Segments' }} />
        <Stack.Screen name="preview" options={{ title: 'Preview' }} />
        <Stack.Screen name="profile" options={{ title: 'About' }} />
      </Stack>
    </GestureHandlerRootView>
  );
}
