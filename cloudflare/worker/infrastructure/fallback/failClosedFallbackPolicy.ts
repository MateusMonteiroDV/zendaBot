import type { FallbackPolicy } from "../../application/ports.ts";

/**
 * Fail-closed fallback policy: never guesses or executes mutations via regex
 * when the AI model fails or returns an invalid payload.
 */
export const failClosedFallbackPolicy: FallbackPolicy = {
  decide() {
    return null;
  },
};
