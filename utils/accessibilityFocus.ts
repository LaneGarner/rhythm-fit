import type { RefObject } from 'react';
import { AccessibilityInfo, findNodeHandle } from 'react-native';

// Long enough for a sliding modal to finish closing; otherwise VoiceOver
// moves focus to the first element on screen after we set it.
const MODAL_CLOSE_DELAY_MS = 350;

/**
 * Moves screen reader focus back to the control that opened a modal, once
 * the modal has closed. Does nothing if the control is gone.
 */
export function returnAccessibilityFocus(
  ref?: RefObject<unknown>,
  delayMs = MODAL_CLOSE_DELAY_MS
) {
  if (!ref) return;
  setTimeout(() => {
    const node = ref.current;
    if (!node) return;
    let tag: number | null = null;
    try {
      tag = findNodeHandle(node as Parameters<typeof findNodeHandle>[0]);
    } catch {
      // The control unmounted while the modal was closing.
      return;
    }
    if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
  }, delayMs);
}
