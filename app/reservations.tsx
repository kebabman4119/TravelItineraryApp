import { useCallback, useState } from 'react';

import { ReservationsPanel } from '../src/components/ReservationsPanel';
import { Screen, Toast } from '../src/components/ui';

/** Its own page too (old links and the reservation row in the plan open it); the plan shows the same content in its Budget & bookings tab. */
export default function ReservationsScreen() {
  const [toast, setToast] = useState<string>();
  const dismissToast = useCallback(() => setToast(undefined), []);
  return (
    <Screen overlay={<Toast message={toast} onDismiss={dismissToast} />}>
      <ReservationsPanel onToast={setToast} />
    </Screen>
  );
}
