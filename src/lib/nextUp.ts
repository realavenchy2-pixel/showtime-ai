import { useMemo } from 'react';
import { create } from 'zustand';

import { nextUp, type NextUp } from '@/engine/hook';
import { useApp } from '@/engine/store';

// The next part of the song somebody's working through. It's the whole screen when they open the app, until it's
// shot. "Not now" puts it away for this visit, and it's back on the next one.

const useLater = create<{ key?: string }>(() => ({}));
const keyOf = (up: NextUp) => `${up.last.id}:${Math.round(up.start)}`;

export function useNextUp(): NextUp | undefined {
  const projects = useApp((s) => s.projects);
  const order = useApp((s) => s.order);
  const later = useLater((s) => s.key);
  const up = useMemo(() => nextUp(order.map((id) => projects[id]).filter(Boolean)), [order, projects]);
  return up && keyOf(up) !== later ? up : undefined;
}

export const notNow = (up: NextUp): void => useLater.setState({ key: keyOf(up) });
