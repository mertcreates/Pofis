import {
  isAnnualLeaveSourceId,
  type AnnualLeaveData,
  type AnnualLeaveSourceId,
} from "@/domain/rules/annual-leave";
import {
  AnnualLeaveError,
  type AnnualLeaveProvider,
  type AnnualLeaveProviderDeps,
} from "./contract";
import { AaPortalProvider } from "./aa-portal";
import { KkysProvider } from "./kkys";
import { combineAbortSignals } from "./shared";
import type { AnnualLeaveSourceStore } from "./source-store";

export type RequestedAnnualLeaveSource = "auto" | AnnualLeaveSourceId;

export function createAnnualLeaveProvider(
  source: AnnualLeaveSourceId,
  deps?: AnnualLeaveProviderDeps,
): AnnualLeaveProvider {
  return source === "aa-portal" ? new AaPortalProvider(deps) : new KkysProvider(deps);
}

async function attemptSourceConnect({
  source,
  username,
  password,
  createProvider,
  signal,
  sessionSignal,
}: {
  source: AnnualLeaveSourceId;
  username: string;
  password: string;
  createProvider: (source: AnnualLeaveSourceId) => AnnualLeaveProvider;
  signal?: AbortSignal;
  sessionSignal?: AbortSignal;
}): Promise<{ source: AnnualLeaveSourceId; client: AnnualLeaveProvider; controller: AbortController; data: AnnualLeaveData }> {
  const controller = new AbortController();
  const client = createProvider(source);
  client.signal = combineAbortSignals(controller.signal, sessionSignal);
  try {
    await client.login(username, password, { signal });
    const data = await client.fetchAnnualLeave({ signal, bypassCache: true, clone: false });
    return { source, client, controller, data };
  } catch (error) {
    controller.abort();
    throw error;
  }
}

/**
 * Resolves the target annual-leave source for `accountKey`, authenticates, fetches initial data,
 * and persists the detected source binding once resolved.
 */
export async function resolveAndConnectAnnualLeave({
  accountKey,
  username,
  password,
  requestedSource = "auto",
  sourceStore,
  createProvider = createAnnualLeaveProvider,
  signal,
  sessionSignal,
}: {
  accountKey: string;
  username: string;
  password: string;
  requestedSource?: RequestedAnnualLeaveSource;
  sourceStore: AnnualLeaveSourceStore;
  createProvider?: (source: AnnualLeaveSourceId) => AnnualLeaveProvider;
  signal?: AbortSignal;
  sessionSignal?: AbortSignal;
}): Promise<{ source: AnnualLeaveSourceId; client: AnnualLeaveProvider; controller: AbortController; data: AnnualLeaveData }> {
  if (requestedSource !== "auto") {
    const result = await attemptSourceConnect({
      source: requestedSource,
      username,
      password,
      createProvider,
      signal,
      sessionSignal,
    });
    await sourceStore.set(accountKey, result.source);
    return result;
  }

  const savedSource = await sourceStore.get(accountKey);
  if (savedSource) {
    try {
      return await attemptSourceConnect({
        source: savedSource,
        username,
        password,
        createProvider,
        signal,
        sessionSignal,
      });
    } catch (error) {
      if (
        error instanceof AnnualLeaveError &&
        error.code === "LEAVE_WRONG_SOURCE" &&
        isAnnualLeaveSourceId(error.details?.suggestedSource) &&
        error.details.suggestedSource !== savedSource
      ) {
        const result = await attemptSourceConnect({
          source: error.details.suggestedSource,
          username,
          password,
          createProvider,
          signal,
          sessionSignal,
        });
        await sourceStore.set(accountKey, result.source);
        return result;
      }
      throw error;
    }
  }

  // First-time detection probes KKYS first; AA Portal is touched only when KKYS rejects the user.
  try {
    const result = await attemptSourceConnect({
      source: "kkys",
      username,
      password,
      createProvider,
      signal,
      sessionSignal,
    });
    await sourceStore.set(accountKey, "kkys");
    return result;
  } catch (kkysError) {
    if (
      !(
        kkysError instanceof AnnualLeaveError &&
        (kkysError.code === "LEAVE_AUTH_FAILED" || kkysError.code === "LEAVE_WRONG_SOURCE")
      )
    ) {
      throw kkysError;
    }

    try {
      const result = await attemptSourceConnect({
        source: "aa-portal",
        username,
        password,
        createProvider,
        signal,
        sessionSignal,
      });
      await sourceStore.set(accountKey, "aa-portal");
      return result;
    } catch (aaError) {
      if (aaError instanceof AnnualLeaveError && aaError.code === "LEAVE_WRONG_SOURCE") {
        throw kkysError;
      }
      throw aaError;
    }
  }
}
