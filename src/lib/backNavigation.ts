import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

export interface BackLayerEntry {
  id: number;
  priority: number;
  onBackRef: React.MutableRefObject<() => void>;
}

export interface BackNavigationContextValue {
  register: (
    priority: number,
    onBackRef: React.MutableRefObject<() => void>
  ) => () => void;
}

export const BackNavigationContext =
  createContext<BackNavigationContextValue | null>(null);

export function dispatchTopBackLayer(layers: BackLayerEntry[]): boolean {
  if (layers.length === 0) return false;
  let best = layers[0];
  for (let i = 1; i < layers.length; i++) {
    const candidate = layers[i];
    if (
      candidate.priority > best.priority ||
      (candidate.priority === best.priority && candidate.id > best.id)
    ) {
      best = candidate;
    }
  }
  best.onBackRef.current();
  return true;
}

export const BackNavigationProvider: React.FC<{
  children: React.ReactNode;
  layersRef?: React.MutableRefObject<BackLayerEntry[]>;
}> = ({ children, layersRef }) => {
  const internalLayersRef = useRef<BackLayerEntry[]>([]);
  const activeLayersRef = layersRef ?? internalLayersRef;
  const nextIdRef = useRef(1);

  const register = useCallback(
    (priority: number, onBackRef: React.MutableRefObject<() => void>) => {
      const id = nextIdRef.current++;
      activeLayersRef.current.push({ id, priority, onBackRef });
      return () => {
        activeLayersRef.current = activeLayersRef.current.filter(
          (entry) => entry.id !== id
        );
      };
    },
    [activeLayersRef]
  );

  const value = useMemo<BackNavigationContextValue>(
    () => ({ register }),
    [register]
  );

  return React.createElement(
    BackNavigationContext.Provider,
    { value },
    children
  );
};

export function useBackHandler(
  isOpen: boolean,
  onBack: () => void,
  priority = 0
): void {
  const ctx = useContext(BackNavigationContext);
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!isOpen || !ctx) return;
    return ctx.register(priority, onBackRef);
  }, [ctx, isOpen, priority]);
}
