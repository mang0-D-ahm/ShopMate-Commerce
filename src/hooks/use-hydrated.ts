"use client";

import * as React from "react";

const noopSubscribe = () => () => {};
const getClientHydrated = () => true;
const getServerHydrated = () => false;

/**
 * Returns false during SSR and the consuming component's initial hydration pass
 * (including inside nested <Suspense> boundaries), then true after hydration.
 */
export function useIsHydrated(): boolean {
  return React.useSyncExternalStore(
    noopSubscribe,
    getClientHydrated,
    getServerHydrated
  );
}
