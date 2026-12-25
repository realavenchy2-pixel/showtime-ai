import { useState } from 'react';

import { askToNotify, canAskToNotify } from '@/lib/chime';

import { Button } from './Button';
import { Bell } from './icons';
import { showToast } from './Toast';

/** While something renders: get told outside the app too. Gone once they've answered, and where it can't work. */
export function DingMe() {
  const [asked, setAsked] = useState(() => !canAskToNotify());
  if (asked) return null;
  return (
    <Button
      label="Ding me outside the app too"
      icon={Bell}
      variant="quiet"
      onPress={() =>
        void askToNotify().then((yes) => {
          setAsked(true);
          showToast(yes ? "Bet. You'll hear from me wherever you are." : 'No problem. The ding plays right here.');
        })
      }
    />
  );
}
