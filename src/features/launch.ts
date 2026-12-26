import { router, useSegments, type Href } from 'expo-router';
import { useEffect } from 'react';

// §7.1 launch rule 4: a session left in progress reopens once per launch (FR-9.10). Module state,
// so it resets only when the app process starts again.
let reopened = false;

/** True the first time it's called in this launch, false after. */
export function takeLaunchReopen(): boolean {
  if (reopened) return false;
  reopened = true;
  return true;
}

// Where onboarding's last step leads (§7.15 step 5). The guard in the root layout flips on its own
// live read, which can remove the onboarding screen before that screen could navigate, so the
// choice is kept here and the root layout opens it.
let afterOnboarding: Href | null = null;

/** Remembers the screen to open once onboarding is done; null forgets it. */
export function openAfterOnboarding(href: Href | null): void {
  afterOnboarding = href;
}

// Outside the hook: React Compiler may move a read of module state past its reset.
function takeAfterOnboarding(): Href | null {
  const href = afterOnboarding;
  afterOnboarding = null;
  return href;
}

/**
 * Opens the remembered screen once the tabs are showing. The router drops a navigation made
 * between the guard flipping and the tabs becoming the current route, so it waits for the route.
 */
export function useOpenAfterOnboarding(): void {
  const onTabs = useSegments()[0] === '(tabs)';
  useEffect(() => {
    const href = onTabs ? takeAfterOnboarding() : null;
    if (href !== null) router.navigate(href);
  }, [onTabs]);
}
