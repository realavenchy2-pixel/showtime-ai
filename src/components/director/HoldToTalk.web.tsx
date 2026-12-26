import { useEffect, type CSSProperties } from 'react';

import { Mic } from '@/components/icons';
import { haptic } from '@/lib/haptics';
import { holdToTalk, useCall } from '@/live/call';
import { color, radius, space } from '@/theme/tokens';

import { T } from '../T';

/**
 * With the mic off, this is how they talk: it's on for as long as they hold this. Built on the pointer
 * itself, so a thumb that drifts off the button doesn't cut them off, and a phone doesn't take the hold
 * for picking up text. `small` sits under the floating face.
 */
export function HoldToTalk({ small }: { small?: boolean }) {
  const holding = useCall((s) => s.holding);
  // Gone from the screen in the middle of a hold: let go.
  useEffect(() => () => holdToTalk(false), []);
  return (
    <button
      type="button"
      aria-pressed={holding}
      aria-label="Hold to talk"
      style={{ ...box, ...(small ? tight : {}), background: holding ? color.chalk : small ? color.rig : color.scrim, borderColor: holding ? color.chalk : color.hairlineStrong }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        haptic.select();
        holdToTalk(true);
      }}
      onPointerUp={() => holdToTalk(false)}
      onPointerCancel={() => holdToTalk(false)}
      onLostPointerCapture={() => holdToTalk(false)}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key !== ' ' && e.key !== 'Enter') return;
        e.preventDefault();
        if (!e.repeat) holdToTalk(true);
      }}
      onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && holdToTalk(false)}
      onBlur={() => holdToTalk(false)}>
      <Mic size={small ? 16 : 20} color={holding ? color.stage : color.chalk} strokeWidth={2.2} />
      <T v={small ? 'caption' : 'callout'} c={holding ? 'stage' : 'chalk'}>
        {small ? (holding ? 'Go' : 'Hold') : holding ? 'Listening' : 'Hold to talk'}
      </T>
    </button>
  );
}

const tight: CSSProperties = { minHeight: 44, padding: 0, gap: 4 };

const box: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  gap: space.s,
  width: '100%',
  minHeight: 56,
  margin: 0,
  padding: `0 ${space.l}px`,
  borderRadius: radius.pill,
  borderWidth: 1,
  borderStyle: 'solid',
  cursor: 'pointer',
  touchAction: 'none',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
  WebkitTapHighlightColor: 'transparent',
};
