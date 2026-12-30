/** Keep one same-page entry available for Back while the game has a screen to close. */
export function watchBack(target: Window, stepBack: () => void): (atStart: boolean) => void {
  const { history } = target;
  let atStart = true;
  let hasEntry = history.state?.neonBack === true;

  target.addEventListener('popstate', (event) => {
    if (event.state?.neonBack === true) {
      hasEntry = true;
      return;
    }
    if (!hasEntry) return;

    if (atStart) {
      hasEntry = false;
      history.back();
      return;
    }

    stepBack();
    if (atStart) {
      hasEntry = false;
    } else {
      // Restore the same entry after pausing. Chromium can skip a new entry
      // pushed after Back without a fresh tap or key press.
      history.forward();
    }
  });

  return (start) => {
    atStart = start;
    if (atStart || hasEntry) return;
    history.pushState({ neonBack: true }, '');
    hasEntry = true;
  };
}
