import { useCallback, useEffect, useState } from 'react';
import type { BlueprintList } from '../generator/types';
import { errorMessage, fetchBlueprints } from './blueprintApi';

interface UseBlueprints {
  list: BlueprintList | null;
  error: string | null;
  refresh: () => void;
}

/** Blueprint files on disk, reloaded whenever one of them changes. */
export function useBlueprints(session: string | null): UseBlueprints {
  const [list, setList] = useState<BlueprintList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: version triggers a reload
  useEffect(() => {
    const controller = new AbortController();
    fetchBlueprints(session, controller.signal)
      .then(result => {
        setList(result);
        setError(null);
      })
      .catch((e: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(e));
      });
    return () => controller.abort();
  }, [session, version]);

  useEffect(() => {
    import.meta.hot?.on('sl-blueprints:changed', refresh);
    return () => import.meta.hot?.off('sl-blueprints:changed', refresh);
  }, [refresh]);

  return { list, error, refresh };
}
