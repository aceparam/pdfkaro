// One rule for an uncontrolled text field whose value is held outside it, shared by `NewPasswordField` and
// `FormFieldList` (moved from NewPasswordField, add-form-fields). A plain function, no hooks.

import type { Ref, RefCallback } from 'react';

/**
 * A callback ref that writes `held` into the field's `value` property when it differs from what the field shows,
 * so a value forgotten from outside (a password, an answer after "Start again") empties it, and hands the field on to
 * `also`. The field is uncontrolled: React writes a controlled input's `value` into the HTML `value` attribute, where
 * a password or an answer would sit in the markup. A new callback each render, so React calls it again after every
 * render with the held value of that render.
 */
export function heldValue(held: string, also?: Ref<HTMLInputElement>): RefCallback<HTMLInputElement> {
  return (node) => {
    if (node !== null && node.value !== held) node.value = held;
    if (typeof also === 'function') also(node);
    else if (also) also.current = node;
  };
}
