import { showToast } from '@/components/Toast';
import { useApp } from '@/engine/store';
import { pay, useAccount } from '@/live/account';
import { lostByLeaving, useUnsaved } from '@/media/unsaved';

import { amountToPay, openPaywall, type WayBack } from './paying';

/**
 * Straight to checkout for exactly what's due, with no page of prices in between: they pressed a button with the
 * number on it. Where paying is pretend or closed, or something would be lost by leaving, it's the pay page, which
 * says so.
 */
export async function payNow(way: WayBack): Promise<void> {
  const account = useAccount.getState();
  const { balance, preview } = useApp.getState();
  const direct = !preview && !account.demo && account.status === 'in' && !!account.options?.payments && !lostByLeaving(useUnsaved.getState().items).length;
  if (!direct || !way.due) return openPaywall(way);
  try {
    await pay({ item: 'add', amount: amountToPay(way.due, balance) }, way);
    // The page is on its way out: nothing here should light up again before it's gone.
    await new Promise((r) => setTimeout(r, 4000));
  } catch (err) {
    showToast(err instanceof Error && err.message ? err.message : "Checkout didn't open. Try again.");
  }
}
