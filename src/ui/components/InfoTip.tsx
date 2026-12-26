// InfoTip (DESIGN §6.5, FR-6.1): the ⓘ beside a term. It opens a TermSheet with the term's
// plain-language explanation from content/explanations.json, and returns screen-reader focus to
// the ⓘ when the sheet closes (§7.17).
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';

import { explanation, type TermKey } from '../explanations';
import { useColors } from '../theme';
import { spacing, touch } from '../tokens';
import { useTypography } from '../typography';
import { Button } from './Button';
import { Icon } from './Icon';
import { Sheet } from './Sheet';

export function InfoTip({ term }: { term: TermKey }) {
  const c = useColors();
  const [open, setOpen] = useState(false);
  const tip = useRef<View>(null);
  const wasOpen = useRef(false);
  const { title } = explanation(term);

  useEffect(() => {
    if (wasOpen.current && !open && tip.current) {
      AccessibilityInfo.sendAccessibilityEvent(tip.current, 'focus');
    }
    wasOpen.current = open;
  }, [open]);

  return (
    <>
      <Pressable
        ref={tip}
        accessibilityRole="button"
        accessibilityLabel={`What is ${title}?`}
        onPress={() => setOpen(true)}
        style={styles.tip}
      >
        <Icon name="info" color={c.plateBlue} size={20} />
      </Pressable>
      <TermSheet term={term} visible={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * A bottom sheet with one explanation. It traps screen-reader focus while open (§7.17), and
 * appears without sliding when the OS asks to reduce motion (§6.4).
 */
export function TermSheet({
  term,
  visible,
  onClose,
}: {
  term: TermKey;
  visible: boolean;
  onClose: () => void;
}) {
  const c = useColors();
  const type = useTypography();
  const { title, body } = explanation(term);
  if (!visible) return null;
  return (
    <Sheet onClose={onClose} testID="term-sheet">
      <Text accessibilityRole="header" style={[type.title, { color: c.ink }]}>
        {title}
      </Text>
      <Text style={[type.body, { color: c.ink }]}>{body}</Text>
      <Button label="Close" variant="secondary" onPress={onClose} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  tip: {
    minWidth: touch.min,
    minHeight: touch.min,
    // The icon sits on its line of text; the target reaches past it.
    marginVertical: -spacing.cardGap,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
