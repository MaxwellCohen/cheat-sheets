# React Hooks

Hooks let you reuse stateful logic in function components without classes. They run inside function components (or other hooks) and give you state, effects, refs, and more. This cheat sheet is a quick reference for built-in hooks and custom hooks. For a high-level map of how hooks fit with Suspense, context, and async patterns, see [React Concepts](react-concepts.md).

## Rules of Hooks

- **Top level only** — Don’t call hooks inside loops, conditions, or nested functions. Call them at the top level of your component or custom hook.
- **Only in React functions** — Call hooks only from React function components or from custom hooks (functions whose name starts with `use`).
- React relies on the **same order** of hook calls on every render to associate state with each hook; breaking that order can cause bugs.

## Built-in Hooks

```mermaid
flowchart TB
    subgraph State["State"]
        useState
        useReducer
    end
    subgraph Context["Context"]
        useContext
    end
    subgraph Refs["Refs"]
        useRef
        useImperativeHandle
    end
    subgraph Effects["Effects"]
        useEffect
        useLayoutEffect
        useInsertionEffect
        useEffectEvent
    end
    subgraph Memo["Memoization"]
        useMemo
        useCallback
    end
    subgraph Async["Transitions / async"]
        useTransition
        useDeferredValue
        useOptimistic
        useActionState
    end
    subgraph Data["Data & identity"]
        use
        useId
    end
    subgraph External["External store"]
        useSyncExternalStore
    end
    subgraph Debug["Debug"]
        useDebugValue
    end
```



### State


| Hook         | Signature                                | Purpose                                                                              |
| ------------ | ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `useState`   | `useState(initialState)`                 | Holds a reactive value and setter; re-renders when the value changes.                |
| `useReducer` | `useReducer(reducer, initialArg, init?)` | State via a reducer `(state, action) => newState`; good for complex or nested state. |


```tsx
const [count, setCount] = useState(0);
const [state, dispatch] = useReducer(reducer, { count: 0 });
```

### Context


| Hook         | Signature                 | Purpose                                                             |
| ------------ | ------------------------- | ------------------------------------------------------------------- |
| `useContext` | `useContext(SomeContext)` | Reads the current value from the nearest provider for that context. |


### Refs


| Hook                  | Signature                                       | Purpose                                                                                                             |
| --------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `useRef`              | `useRef(initialValue)`                          | Mutable ref that persists across renders; use for DOM nodes or any mutable value that shouldn’t trigger re-renders. |
| `useImperativeHandle` | `useImperativeHandle(ref, createHandle, deps?)` | Customizes what the parent sees when it uses `ref` on a component (e.g. expose a subset of methods).                |


```tsx
const inputRef = useRef<HTMLInputElement>(null);
```

**useImperativeHandle** — expose a custom handle to the parent. In React 19+, take `ref` as a normal prop (no `forwardRef`). On React 18, wrap with `forwardRef` instead.

```tsx
function Input({ ref, ...props }: ComponentProps<'input'> & { ref?: Ref<InputHandle> }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({
    focus: () => inputRef.current?.focus(),
    scrollIntoView: () => inputRef.current?.scrollIntoView(),
  }), []);
  return <input ref={inputRef} {...props} />;
}

type InputHandle = { focus: () => void; scrollIntoView: () => void };

// Parent can call ref.current.focus() or ref.current.scrollIntoView()
```

### Effects


| Hook | Signature | When it runs | Purpose |
| --- | --- | --- | --- |
| `useInsertionEffect` | `useInsertionEffect(setup, deps?)` | **Before** DOM mutations (before layout effects). Cleanup in reverse order. | For CSS-in-JS libraries that inject styles so they exist before layout runs. |
| `useLayoutEffect` | `useLayoutEffect(setup, deps?)` | After DOM updates, **before** browser paint (synchronous). Cleanup before next layout effect or unmount. | Use for measurements or DOM mutations that must be visible immediately. |
| `useEffect` | `useEffect(setup, deps?)` | After commit and **after** browser paint (async). Cleanup before next effect or unmount. | Runs side effects (e.g. fetch, subscriptions). |
| `useEffectEvent` | `useEffectEvent(handler)` | Does not run on a schedule — returns a **stable function** you call from inside an effect (or from event handlers). | Wraps *event-like logic*: code that runs in response to a trigger (e.g. user action, message) rather than because a dependency changed. Keeping it in `useEffectEvent` avoids adding it to the effect dependency array, so the effect does not re-run when that logic changes. Use the returned function inside `useEffect`. |


```tsx
useEffect(() => {
  const sub = subscribe(id);
  return () => sub.unsubscribe();
}, [id]);
```

### Memoization


| Hook          | Signature                | Purpose                                                                       |
| ------------- | ------------------------ | ----------------------------------------------------------------------------- |
| `useMemo`     | `useMemo(compute, deps)` | Memoizes the result of `compute`; recomputes only when `deps` change.         |
| `useCallback` | `useCallback(fn, deps)`  | Returns a stable function reference; equivalent to `useMemo(() => fn, deps)`. |


```tsx
const value = useMemo(() => expensive(a, b), [a, b]);
const onClick = useCallback(() => doSomething(id), [id]);
```

> **Note:** The **React Compiler** can auto-memoize components and values, so in Compiler-enabled projects you may need `useMemo` / `useCallback` less often. Either way, **unstable references break memoization** — if dependencies (or props you pass to memoized children) are new object/array/function references every render, React will recompute or re-render anyway. Keep references stable (e.g. with `useMemo`/`useCallback` for values/functions created inside the component, or define constants outside the component).

### Identity / SSR


| Hook    | Signature | Purpose                                                                                                         |
| ------- | --------- | --------------------------------------------------------------------------------------------------------------- |
| `useId` | `useId()` | Generates a stable unique ID that matches between server and client (e.g. for `aria-describedby`, form labels). |


### External store


| Hook                   | Signature                                                          | Purpose                                                                                 |
| ---------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `useSyncExternalStore` | `useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot?)` | Subscribes to an external store in a way that’s safe with concurrent rendering and SSR. |


### Transitions / async


| Hook               | Signature                              | Purpose                                                                                                           |
| ------------------ | -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `useTransition`    | `useTransition()`                      | Returns `[isPending, startTransition]`; wrap non-urgent state updates in `startTransition` to keep UI responsive. |
| `useDeferredValue` | `useDeferredValue(value)`              | Returns a deferred copy of `value` that can lag behind during heavy updates.                                      |
| `useOptimistic`    | `useOptimistic(state, updateFn?)`      | Lets you show optimistic UI that reverts if the async action fails. |
| `useActionState`   | `useActionState(action, initialState)` | Wraps an async action (e.g. form action) and provides pending state and the last result. Can be used as an async reducer: the action receives `(prevState, formData)` and returns the next state (or a promise of it). |

> **Note:** `useOptimistic` and `useActionState` are designed to be driven by a **transition** or an **action**. For `useOptimistic`, trigger the async work inside `startTransition` (or via a form/Server Action) so React can tie the optimistic update to that transition and revert it if the request fails. For `useActionState`, pass a function that is used as a form action or called inside `startTransition`; the hook’s pending state and result are tied to that action. Using them with arbitrary async code outside of a transition or action can lead to incorrect pending/optimistic behavior.

See [Async React](async-react.md) for patterns with `useTransition`, `useOptimistic`, and form actions.

### Data


| Hook  | Signature                        | Purpose                                                                    |
| ----- | -------------------------------- | -------------------------------------------------------------------------- |
| `use` | `use(promise)` or `use(context)` | Reads a promise (with Suspense) or a context; can be called conditionally. **Note:** When used with a promise, the promise must be stable or cached between renders (e.g. via a cache wrapper) or React may re-suspend repeatedly. |

**Promises and Suspense:** When you call `use(promise)` and the promise is still pending, React **throws that promise**. The nearest `<Suspense>` boundary catches it, shows its `fallback`, and re-renders the component once the promise resolves (or rejects; use an error boundary for rejections). When the promise has already resolved, `use` returns the value and does not throw. This “throw to suspend” pattern is how Suspense integrates with async data.

### Debug


| Hook            | Signature                       | Purpose                                                                                       |
| --------------- | ------------------------------- | --------------------------------------------------------------------------------------------- |
| `useDebugValue` | `useDebugValue(value, format?)` | Displays a label for custom hooks in React DevTools; optional formatter for expensive values. |


---

## Custom Hooks

A **custom hook** is a function whose name starts with `use` and that calls other hooks. It reuses stateful logic across components. The same Rules of Hooks apply: only call hooks at the top level inside the custom hook.

**Return patterns:** Return whatever fits the use case — e.g. `[state, setState]`, `{ value, setValue, ... }`, or a single value.

**When to create one (rules of thumb):**
- You're **repeating** the same hook(s) or state/effect logic in more than one component.
- A component is **too busy** — pull a coherent slice of state + effects into a hook and give it a clear name.
- The logic is a **distinct concern** (e.g. "sync with localStorage", "debounce this value", "subscribe to X") that you want to reuse or test in isolation.
- You want to **hide implementation details** (e.g. refs, subscriptions) behind a simple API.

### Common examples

**useLocalStorage** — Sync state with localStorage (SSR-safe read; skips write when `window` is missing):

```tsx
function useLocalStorage<T>(key: string, initial: T): [T, (v: T) => void] {
  const [state, setState] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return initial;
      return JSON.parse(raw) as T;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    if (typeof window === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(state));
  }, [key, state]);
  return [state, setState];
}
```

**useDebounce** — Debounced value for search/input:

```tsx
function useDebounce<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}
```

**useInput** — Single controlled input (value + onChange + reset):

```tsx
function useInput(initialValue = '') {
  const [value, setValue] = useState(initialValue);
  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setValue(e.target.value);
  }, []);
  const reset = useCallback(() => setValue(initialValue), [initialValue]);
  return { value, onChange: handleChange, setValue, reset };
}

// Usage:
// const { value, onChange, reset } = useInput('');
// <input value={value} onChange={onChange} />
```

**useInputs** — Multiple form fields by `name`:

```tsx
function useInputs<T extends Record<string, string>>(initialState: T) {
  const [values, setValues] = useState<T>(initialState);
  const handleChange = useCallback((e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setValues(prev => ({ ...prev, [name]: value }));
  }, []);
  const reset = useCallback(() => setValues(initialState), [initialState]);
  return { values, handleChange, setValues, reset };
}

// Usage:
// const { values, handleChange, reset } = useInputs({ email: '', password: '' });
// <input name="email" value={values.email} onChange={handleChange} />
```

**usePrevious** — Previous render value:

```tsx
function usePrevious<T>(value: T): T | undefined {
  const ref = useRef<T | undefined>(undefined);
  useEffect(() => {
    ref.current = value;
  });
  return ref.current;
}
```

**useOnClickOutside** — Outside click/tap detection (mouse + touch):

```tsx
function useOnClickOutside(ref: RefObject<HTMLElement | null>, handler: () => void) {
  useEffect(() => {
    const listener = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (ref.current && target && !ref.current.contains(target)) handler();
    };
    document.addEventListener('mousedown', listener);
    document.addEventListener('touchstart', listener);
    return () => {
      document.removeEventListener('mousedown', listener);
      document.removeEventListener('touchstart', listener);
    };
  }, [ref, handler]);
}
```

For async data and Suspense, see [Async React](async-react.md).

### Best practices

- **Single responsibility** — One clear purpose per hook.
- **Name with `use`** — So React (and lint rules) treat it as a hook.
- **Document deps and re-runs** — Make it clear when the hook re-runs or re-subscribes (dependency array, cleanup).

---

## See also

- [React Concepts](react-concepts.md) — Concept map and how hooks fit with context, Suspense, and components.
- [Async React](async-react.md) — useTransition, useOptimistic, use, and Suspense patterns.

