/**
 * Haptic feedback utility for iOS PWA.
 *
 * Uses navigator.vibrate() where available. On iOS Safari/PWA this maps
 * to the Taptic Engine for a subtle physical tap. Falls back to a no-op
 * on devices that don't support it.
 */

function canVibrate(): boolean {
  return typeof navigator !== "undefined" && "vibrate" in navigator;
}

/** Light tap — task complete, button press */
export function hapticLight() {
  if (canVibrate()) navigator.vibrate(10);
}

/** Medium tap — swipe threshold reached, action confirmed */
export function hapticMedium() {
  if (canVibrate()) navigator.vibrate(20);
}

/** Success pattern — task completed, undo applied */
export function hapticSuccess() {
  if (canVibrate()) navigator.vibrate([15, 50, 15]);
}

/** Warning tap — destructive action, long press */
export function hapticWarning() {
  if (canVibrate()) navigator.vibrate(30);
}
