import { useCallback, useState } from 'react';

import { BudgetPanel } from '../src/components/BudgetPanel';
import { Screen, Toast } from '../src/components/ui';

/** Its own page too (old links and the reservation row in the plan open it); the plan shows the same content in its Budget & bookings tab. */
export default function BudgetScreen() {
  const [toast, setToast] = useState<string>();
  const dismissToast = useCallback(() => setToast(undefined), []);
  return (
    <Screen overlay={<Toast message={toast} onDismiss={dismissToast} />}>
      <BudgetPanel onToast={setToast} />
    </Screen>
  );
}
