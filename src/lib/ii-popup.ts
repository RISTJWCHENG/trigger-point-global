export const II_POPUP_BLOCKED =
  "The Internet Identity window was blocked. Allow pop-ups for this site, then try again.";

export type PopupWatch = {
  open: typeof window.open;
  blocked: () => boolean;
  opened: () => boolean;
};

/** Records whether `window.open` returned a window or `null` (blocked). */
export function watchWindowOpen(original: typeof window.open): PopupWatch {
  let result: Window | null | undefined;
  const open = ((...args: Parameters<typeof window.open>) => {
    const popup = original(...args);
    result = popup;
    return popup;
  }) as typeof window.open;
  return {
    open,
    blocked: () => result === null,
    opened: () => Boolean(result),
  };
}
