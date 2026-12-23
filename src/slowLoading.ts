/** How long a load may take before it is shown, and how long it is then shown at least (ms). */
export const SLOW_AFTER = 350;
export const SHOWN_FOR = 450;

/**
 * A loading notice that never blinks: call the returned function with whether something is loading, as often as that may
 * have changed. `draw` puts the notice up only once the load is slow, and takes it away only when it has had time to be seen.
 * Returns whether the notice is up, in which case `draw(false)` is still to come.
 */
export function slowLoading(draw: (shown: boolean) => void): (loading: boolean) => boolean {
  let was = false;
  let shown = false;
  let since = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return (loading) => {
    if (loading === was) return shown;
    was = loading;
    clearTimeout(timer);
    if (loading !== shown)
      timer = setTimeout(() => {
        shown = loading;
        since = performance.now();
        draw(shown);
      }, loading ? SLOW_AFTER : Math.max(0, since + SHOWN_FOR - performance.now()));
    return shown;
  };
}
