import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
} from 'react';

export const MAX_NAV_STACK_DEPTH = 25;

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

/**
 * Dispatches the highest-priority active back layer (breaking ties by most
 * recently registered entry — strict LIFO recency).
 */
export function dispatchTopBackLayer(layers: BackLayerEntry[]): boolean {
  if (!Array.isArray(layers) || layers.length === 0) return false;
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
  try {
    best?.onBackRef?.current?.();
  } catch {
    // Prevent a single faulty child back handler from crashing navigation
  }
  return true;
}

/**
 * Pure LIFO helper: pushes an item to the top of a navigation stack while
 * deduplicating any earlier occurrence to prevent A -> B -> A -> B cycles.
 */
export function pushUniqueNavStep<T>(
  stack: readonly T[],
  item: T,
  maxDepth = MAX_NAV_STACK_DEPTH
): T[] {
  const filtered = stack.filter((entry) => entry !== item);
  const next = [...filtered, item];
  if (next.length > maxDepth) {
    return next.slice(next.length - maxDepth);
  }
  return next;
}

/**
 * Pure LIFO helper: pops the topmost item without mutating the source array.
 */
export function popNavStep<T>(stack: readonly T[]): {
  popped: T | undefined;
  next: T[];
} {
  if (stack.length === 0) {
    return { popped: undefined, next: [] };
  }
  return {
    popped: stack[stack.length - 1],
    next: stack.slice(0, stack.length - 1),
  };
}

/**
 * Pure LIFO helper: removes an item from the stack (e.g. if dismissed early).
 */
export function removeNavStep<T>(stack: readonly T[], item: T): T[] {
  if (!stack.includes(item)) return [...stack];
  return stack.filter((entry) => entry !== item);
}

/**
 * Pure LIFO helper for cross-modal jumps (`from` -> `target`).
 * Removes `target` if it already exists in the return history (so looping back
 * to an ancestor unwinds cleanly instead of creating an infinite cycle) and
 * pushes `from` onto the top of the return stack.
 */
export function pushReturnStep<T>(
  stack: readonly T[],
  from: T,
  target: T,
  maxDepth = MAX_NAV_STACK_DEPTH
): T[] {
  if (from === target) return [...stack];
  const withoutTarget = stack.filter((entry) => entry !== target);
  return pushUniqueNavStep(withoutTarget, from, maxDepth);
}

export type ReaderDrawerBackAction =
  | 'close_modal'
  | 'close_drawer'
  | 'open_list'
  | 'pop_history';

export interface ReaderDrawerBackState {
  drawerOpen: boolean;
  canStepBackToList: boolean;
  closeOnDrawerBack: boolean;
  historyLength: number;
}

/**
 * Deterministic, loop-free back-step state machine for drawer + detail reader
 * modals (Al-Quran, Al-Hadith, Qasas-ul-Ambiya):
 * - Detail entered from List drawer -> 1st Back reopens List (`open_list`)
 * - List reached via Back from Detail -> 2nd Back closes reader (`close_modal`)
 * - List opened manually without selecting -> Back dismisses drawer (`close_drawer`)
 * - Detail changed via search/prev/next -> Back restores prior item (`pop_history`)
 */
export function resolveReaderDrawerBackAction(
  state: ReaderDrawerBackState
): ReaderDrawerBackAction {
  if (state.drawerOpen) {
    return state.closeOnDrawerBack ? 'close_modal' : 'close_drawer';
  }
  if (state.canStepBackToList) {
    return 'open_list';
  }
  if (state.historyLength > 0) {
    return 'pop_history';
  }
  return 'close_modal';
}

export const BackNavigationProvider: React.FC<{
  children: React.ReactNode;
  layersRef?: React.MutableRefObject<BackLayerEntry[]>;
  onDepthChange?: (depth: number, delta: 1 | -1) => void;
}> = ({ children, layersRef, onDepthChange }) => {
  const internalLayersRef = useRef<BackLayerEntry[]>([]);
  const activeLayersRef = layersRef ?? internalLayersRef;
  const nextIdRef = useRef(1);
  const onDepthChangeRef = useRef(onDepthChange);
  onDepthChangeRef.current = onDepthChange;

  const register = useCallback(
    (priority: number, onBackRef: React.MutableRefObject<() => void>) => {
      const id = nextIdRef.current++;
      activeLayersRef.current.push({ id, priority, onBackRef });
      try {
        onDepthChangeRef.current?.(activeLayersRef.current.length, 1);
      } catch {
        // Ignore history sync errors inside restricted WebViews
      }
      return () => {
        try {
          const prevLen = activeLayersRef.current.length;
          activeLayersRef.current = activeLayersRef.current.filter(
            (entry) => entry.id !== id
          );
          if (activeLayersRef.current.length !== prevLen) {
            onDepthChangeRef.current?.(activeLayersRef.current.length, -1);
          }
        } catch {
          // Ignore cleanup errors during unmount
        }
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
