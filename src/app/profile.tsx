/** About: the app is free, unlimited and works entirely on this phone. */
import { Linking, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { Card } from '@/components/Card';
import { ScreenContainer } from '@/components/ScreenContainer';
import { Colors, Spacing } from '@/constants/colors';
import { PROJECT_URL } from '@/constants/contact';

export default function ProfileScreen() {
  return (
    <ScreenContainer>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Card title="Free and unlimited">
          <Text style={styles.detail}>
            Split as many videos as you like. No account or internet needed, and nothing leaves your
            phone.
          </Text>
        </Card>

        <Card title="Contact">
          <Pressable onPress={() => Linking.openURL(PROJECT_URL)} hitSlop={6}>
            <Text style={styles.link}>GitHub</Text>
          </Pressable>
        </Card>
      </ScrollView>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  content: { gap: Spacing.sm, paddingBottom: Spacing.md },
  detail: { color: Colors.textSecondary, fontSize: 13 },
  link: { color: Colors.accent, fontSize: 14, fontWeight: '600' },
});
