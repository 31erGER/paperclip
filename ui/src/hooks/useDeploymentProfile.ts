import { useContext } from "react";
import { QueryClient, QueryClientContext, useQuery } from "@tanstack/react-query";
import {
  hidesCostMetrics,
  isLocalDeploymentProfile,
  parseDeploymentProfile,
  type DeploymentProfile,
} from "@paperclipai/shared";
import { healthApi } from "@/api/health";
import { queryKeys } from "@/lib/queryKeys";

// Fallback client so components using useDeploymentProfile can render cleanly
// in unit tests that omit QueryClientProvider (enabled is always false).
const fallbackQueryClient = new QueryClient();

/**
 * Deployment profile of this instance (fork 31erGER, local harness), read from
 * the app-wide health query cache. CloudAccessGate owns the fetch; this
 * observer never issues its own request.
 *
 * - `isLocal`: agents run only as host processes; hide Runner/sandbox choices.
 * - `showCostMetrics`: false under `local_only`; hide prices and spend.
 */
export function useDeploymentProfile(): {
  profile: DeploymentProfile;
  isLocal: boolean;
  showCostMetrics: boolean;
  loaded: boolean;
} {
  const queryClient = useContext(QueryClientContext);
  const healthQuery = useQuery(
    {
      queryKey: queryKeys.health,
      queryFn: () => healthApi.get(),
      enabled: false,
    },
    queryClient ?? fallbackQueryClient,
  );
  const profile = parseDeploymentProfile(healthQuery.data?.deploymentProfile);
  return {
    profile,
    isLocal: isLocalDeploymentProfile(profile),
    showCostMetrics: !hidesCostMetrics(profile),
    loaded: healthQuery.data !== undefined,
  };
}

/** Shorthand for components that only render cost and price values. */
export function useShowCostMetrics(): boolean {
  return useDeploymentProfile().showCostMetrics;
}
