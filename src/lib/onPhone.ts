/** How much wider than the picture a screen can be before black bars are the better deal. */
const SLIVER = 1.1;

/**
 * How big an upright picture is on a phone: all of it, or edge to edge with a sliver off the top and the bottom, when the
 * screen's only a hair wider than it is. That's every iPhone with its browser's bars up. `top`: where it starts, so what's
 * lost comes off both ends.
 */
export function onPhone(screen: { width: number; height: number }, aspect: number): { width: number; height: number; top: number } {
  const whole = Math.min(screen.width, screen.height * aspect);
  const width = screen.width <= whole * SLIVER ? screen.width : whole;
  const height = width / aspect;
  return { width: Math.round(width), height: Math.round(height), top: Math.round(Math.min(0, (screen.height - height) / 2)) };
}
