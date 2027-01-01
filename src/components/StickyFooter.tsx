import type { PropsWithChildren } from 'react';
import { StyleSheet, View } from 'react-native';

import { Colors, Spacing } from '@/constants/colors';

/** Pinned bottom action bar, separated from scrolling content by a hairline rule. */
export function StickyFooter({ children }: PropsWithChildren) {
  return <View style={styles.footer}>{children}</View>;
}

const styles = StyleSheet.create({
  footer: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    backgroundColor: Colors.background,
    paddingTop: Spacing.md,
    gap: Spacing.sm,
  },
});
