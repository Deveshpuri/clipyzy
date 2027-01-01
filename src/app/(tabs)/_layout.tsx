import { Link, Tabs } from 'expo-router';
import { Pressable, StyleSheet, Text, type ColorValue } from 'react-native';

import { Colors, Spacing } from '@/constants/colors';
import { useQueueStore } from '@/store/useQueueStore';

/** Text glyphs: without an icon the tab bar draws its "missing icon" placeholder. */
function tabIcon(glyph: string) {
  return function TabIcon({ color }: { color: ColorValue }) {
    return <Text style={[styles.icon, { color }]}>{glyph}</Text>;
  };
}

export default function TabsLayout() {
  const activeJobs = useQueueStore(
    (s) => s.jobs.filter((job) => job.status === 'running' || job.status === 'queued').length
  );

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: Colors.chrome },
        headerTintColor: Colors.text,
        headerShadowVisible: false,
        tabBarStyle: { backgroundColor: Colors.chrome, borderTopColor: Colors.border },
        tabBarActiveTintColor: Colors.accent,
        tabBarInactiveTintColor: Colors.textSecondary,
        // Otherwise the bar rides up on the keyboard and takes the space the field needs.
        tabBarHideOnKeyboard: true,
        headerRight: () => (
          <Link href="/profile" asChild>
            <Pressable style={styles.headerLink} accessibilityRole="button">
              <Text style={styles.headerLinkText}>About</Text>
            </Pressable>
          </Link>
        ),
      }}
    >
      <Tabs.Screen name="dashboard" options={{ title: 'Home', tabBarIcon: tabIcon('⌂') }} />
      <Tabs.Screen name="index" options={{ title: 'Import', tabBarIcon: tabIcon('＋') }} />
      <Tabs.Screen
        name="jobs"
        options={{
          title: 'Splits',
          tabBarIcon: tabIcon('≡'),
          // Surfaces in-flight work while the user is on another tab.
          tabBarBadge: activeJobs > 0 ? activeJobs : undefined,
          tabBarBadgeStyle: { backgroundColor: Colors.accent, color: Colors.accentText, fontSize: 10 },
        }}
      />
      <Tabs.Screen name="library" options={{ title: 'Library', tabBarIcon: tabIcon('▦') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  icon: { fontSize: 20, lineHeight: 24 },
  headerLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.md },
  headerLinkText: { color: Colors.accent, fontWeight: '600', fontSize: 14 },
});
