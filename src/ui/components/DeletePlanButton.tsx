// Delete plan (DESIGN §7.9, D-48): any plan can be deleted after a confirm. Its history and PRs
// are kept. Plan Detail offers it for every plan, and the builder for a draft, which My plans
// opens straight into the builder.
import { router } from 'expo-router';
import { useState } from 'react';
import { Text } from 'react-native';

import { useDeletePlan } from '@/features/builderActions';
import { Button } from '@/ui/components/Button';
import { ConfirmSheet } from '@/ui/components/ConfirmSheet';
import { useColors } from '@/ui/theme';
import { useTypography } from '@/ui/typography';

export function DeletePlanButton({ planId, name }: { planId: string; name: string }) {
  const c = useColors();
  const type = useTypography();
  const { remove, busy } = useDeletePlan();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && (
        <Text accessibilityRole="alert" style={[type.body, { color: c.plateRedText }]}>
          {error}
        </Text>
      )}
      <Button
        label="Delete plan"
        variant="destructiveGhost"
        disabled={busy}
        onPress={() => setConfirming(true)}
      />
      <ConfirmSheet
        visible={confirming}
        title={`Delete ${name}?`}
        message="Your history and PRs are kept."
        confirmLabel="Delete plan"
        destructive
        onConfirm={() => {
          setConfirming(false);
          void remove(planId).then((o) => {
            if (o.ok) router.replace('/plans');
            else setError(o.message);
          });
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
