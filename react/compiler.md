# React Compiler Optimizations Cheat Sheet

A practical reference for what the React Compiler optimizes in your code, with before/after examples. Sourced from the [React Compiler](https://github.com/facebook/react/tree/main/compiler) pass docs and test fixtures.

---

## Quick Reference

| Category | What the compiler does |
|---|---|
| [Core memoization](#core-automatic-memoization) | Caches JSX, objects, arrays, callbacks, and computed values across renders |
| [Dependency inference](#dependency-optimizations) | Tracks precise deps (`props.a.b`), control-flow reactivity, stable values |
| [Scope pruning](#scope-pruning) | Skips memo when values don't escape, are primitives, or always invalidate |
| [Manual memo replacement](#replacing-manual-usememo--usecallback) | Replaces or improves `useMemo` / `useCallback` with compiler memo |
| [Compile-time opts](#compile-time-code-optimizations) | Folds constants, removes dead code, inlines IIFEs |
| [Optional flags](#optional--feature-flagged-optimizations) | JSX outlining, function outlining, SSR mode, infer mode |
| [Limits](#what-the-compiler-does-not-optimize) | Loops, fresh allocations, rule violations, class components |
| [Bailouts](#when-the-compiler-bails-out) | When compilation is skipped and why, with examples |

---

## How It Works

The React Compiler analyzes your components and hooks, groups render logic into **reactive scopes** (independently memoizable units), and emits automatic memoization using `useMemoCache`.

**Compiled output pattern:**

```javascript
import { c as _c } from "react/compiler-runtime";

function Component(props) {
  const $ = _c(N);  // N memo cache slots

  let result;
  if ($[0] !== props.value) {   // dependency check
    result = expensiveWork(props.value);
    $[0] = props.value;         // store dep
    $[1] = result;              // store cached value
  } else {
    result = $[1];              // reuse cached value
  }
  return result;
}
```

**Design goal:** bound re-rendering for predictable performance — not perfect zero-waste computation. The compiler trades a small amount of tracking overhead for skipping work when inputs haven't changed.

**You no longer need:** `React.memo()`, `useMemo()`, or `useCallback()` for typical product code.

---

## Core Automatic Memoization

The compiler automatically memoizes values that would otherwise be recreated every render.

| What gets memoized | When it re-runs |
|---|---|
| JSX trees | When captured props/state change |
| Object/array literals `{...}`, `[...]` | Per dependency set |
| Computed expressions | When reactive inputs change |
| Event handler callbacks | When captured values change |
| Recursive call results | When arguments change |
| Per-branch values | Separate cache slots per if/else branch |

### Computed values and recursive calls

```javascript
// Before
export default function foo(x, y) {
  if (x) {
    return foo(false, y);
  }
  return [y * 10];
}

// After — recursive call and array creation are memoized
import { c as _c } from "react/compiler-runtime";
export default function foo(x, y) {
  const $ = _c(4);
  if (x) {
    let t0;
    if ($[0] !== y) {
      t0 = foo(false, y);
      $[0] = y;
      $[1] = t0;
    } else {
      t0 = $[1];
    }
    return t0;
  }

  const t0 = y * 10;
  let t1;
  if ($[2] !== t0) {
    t1 = [t0];
    $[2] = t0;
    $[3] = t1;
  } else {
    t1 = $[3];
  }
  return t1;
}
```

*Fixture: `simple`*

### JSX subtree memoization

```javascript
// Before — two buttons, both depend on count
function Component() {
  const [count, setCount] = useState(0);
  return (
    <div>
      <button onClick={() => setCount(count - 1)}>Decrement</button>
      <button onClick={() => setCount(count + 1)}>Increment</button>
    </div>
  );
}

// After — single memo block; JSX only re-created when count changes
function Component() {
  const $ = _c(2);
  const [count, setCount] = useState(0);
  let t0;
  if ($[0] !== count) {
    t0 = (
      <div>
        <button onClick={() => setCount(count - 1)}>Decrement</button>
        <button onClick={() => setCount(count + 1)}>Increment</button>
      </div>
    );
    $[0] = count;
    $[1] = t0;
  } else {
    t0 = $[1];
  }
  return t0;
}
```

*Fixture: `merge-consecutive-scopes-deps-subset-of-decls`*

### Per-branch object literal caching

```javascript
// Before — different object literals in each branch
function foo(a, b, c, d) {
  let x = {};
  if (someVal) {
    x = { b };
  } else {
    x = { c };
  }
  return x;
}

// After — separate cache slots per branch ($[0]/[1] for if, $[2]/[3] for else)
function foo(a, b, c, d) {
  const $ = _c(4);
  let x;
  if (someVal) {
    let t0;
    if ($[0] !== b) {
      t0 = { b };
      $[0] = b;
      $[1] = t0;
    } else {
      t0 = $[1];
    }
    x = t0;
  } else {
    let t0;
    if ($[2] !== c) {
      t0 = { c };
      $[2] = c;
      $[3] = t0;
    } else {
      t0 = $[3];
    }
    x = t0;
  }
  return x;
}
```

*Fixture: `obj-literal-cached-in-if-else`*

### Zero-dependency memo (sentinel)

When a value has no reactive dependencies, the compiler uses a sentinel instead of comparing deps:

```javascript
// Before
function Component(props) {
  return <div />;
}

// After — JSX created once, never invalidated
function Component(props) {
  const $ = _c(1);
  let t0;
  if ($[0] === Symbol.for("react.memo_cache_sentinel")) {
    t0 = <div />;
    $[0] = t0;
  } else {
    t0 = $[0];
  }
  return t0;
}
```

*Fixture: `infer-functions-component-with-jsx`*

---

## Dependency Optimizations

The compiler infers the minimal set of values that can invalidate a memo block, reducing false cache misses.

| Optimization | Effect |
|---|---|
| **Precise dependency inference** | Tracks `props.a.b`, not the whole `props` object |
| **Control-flow reactivity** | Values assigned in `if (props.cond)` are reactive to `props.cond` |
| **Prune non-reactive deps** | Stable values (`useRef`, module constants) excluded from deps |
| **Hoist shared deps** | Same sub-expression in multiple scopes → one dep check |
| **Props method normalization** | `props.onClick()` rewritten to `const fn = props.onClick; fn()` for better tracking |

### Control-flow reactivity

A value assigned in a branch depends on the branch condition, even if the assigned literal is non-reactive:

```javascript
// Before — x is 1 or 2, but WHICH value depends on props.cond
function Component(props) {
  let x;
  if (props.cond) {
    x = 1;
  } else {
    x = 2;
  }
  return [x];
}

// After — memoized on x (which changes when props.cond changes)
function Component(props) {
  const $ = _c(2);
  let x;
  if (props.cond) { x = 1; } else { x = 2; }
  let t0;
  if ($[0] !== x) {
    t0 = [x];
    $[0] = x;
    $[1] = t0;
  } else {
    t0 = $[1];
  }
  return t0;
}
```

*Fixture: `reactive-control-dependency-if`*

### Hoisted shared dependencies

When multiple scopes read the same reactive sub-expression, the compiler hoists it into a shared dependency:

```javascript
// Before — item.value read in scopes for a, b, and c
function Test({ item, index }) {
  const a = [];
  if (index) {
    a.push({ value: item.value, index });
  }
  const b = [item.value];
  const c = [item.value.inner];
  return <Stringify value={[a, b, c]} />;
}

// After — item.value evaluated once, shared across scopes
function Test(t0) {
  const $ = _c(11);
  const { item, index } = t0;
  let a;
  if ($[0] !== index || $[1] !== item.value) {
    a = [];
    if (index) { a.push({ value: item.value, index }); }
    $[0] = index;
    $[1] = item.value;
    $[2] = a;
  } else {
    a = $[2];
  }
  // ... b and c scopes also depend on item.value
}
```

*Fixture: `repeated-dependencies-more-precise`*

### More specific dependencies beat broader ones

```javascript
// Before — depends on whole x, but only reads x.y.z
useCallback(() => [x.y.z], [x]);

// After — depends only on x.y.z (fewer false invalidations)
if ($[0] !== x.y.z) {
  t0 = () => [x.y.z];
  $[0] = x.y.z;
  $[1] = t0;
} else {
  t0 = $[1];
}
```

*Fixture: `preserve-memo-validation/useCallback-infer-more-specific`*

---

## Scope Pruning

The compiler also optimizes by **not** memoizing when memoization would add overhead without benefit.

| When memo is skipped | Why |
|---|---|
| **Non-escaping values** | Value never returned or passed to a hook |
| **Primitive intermediates** | Primitive temps inlined without their own cache slot |
| **Always-invalidating values** | Fresh `{}`, `[]`, or JSX every render invalidates downstream |
| **Inside loops** | No per-iteration memo (memo wraps the loop instead) |
| **Scopes with hooks / `use()`** | Hooks must run unconditionally |
| **No reactive values** | Pure functions with nothing to cache get no `_c` import |
| **Merged scopes** | Consecutive scopes with identical deps combined into one block |

### Non-escaping primitive inlined

```javascript
// Before — a is primitive, only used inside non-escaping object c
function Component(props) {
  const a = props.a + props.b;
  const b = [];
  const c = {};
  c.a = a;
  b.push(props.c);
  return b;
}

// After — a computed inline (no memo slot); only b array is memoized
function Component(props) {
  const $ = _c(3);
  const a = props.a + props.b;  // no cache check
  let b;
  if ($[0] !== a || $[1] !== props.c) {
    b = [];
    const c = {};
    c.a = a;
    b.push(props.c);
    $[0] = a;
    $[1] = props.c;
    $[2] = b;
  } else {
    b = $[2];
  }
  return b;
}
```

*Fixture: `escape-analysis-non-escaping-interleaved-primitive-dependency`*

### Fresh JSX invalidates downstream scopes

When a value is always re-created (new JSX every render), downstream memo blocks depending on it are pruned or restructured:

```javascript
// Before — x is fresh JSX each render; y wraps x
function Component(props) {
  const x = <div>{props.value}</div>;
  useHook();  // hook prevents grouping x with earlier code
  const y = <div>{x}</div>;
  return <div>{y}</div>;
}

// After — x is memoized on props.value; y re-created when x changes
function Component(props) {
  const $ = _c(4);
  let t0;
  if ($[0] !== props.value) {
    t0 = <div>{props.value}</div>;
    $[0] = props.value;
    $[1] = t0;
  } else {
    t0 = $[1];
  }
  const x = t0;
  useHook();
  let t1;
  if ($[2] !== x) {
    const y = <div>{x}</div>;
    t1 = <div>{y}</div>;
    $[2] = x;
    $[3] = t1;
  } else {
    t1 = $[3];
  }
  return t1;
}
```

*Fixture: `prune-scopes-whose-deps-invalidate-jsx`*

### No memo needed

```javascript
// Before — pure computation, no reactive values
function useMyHook({ a, b }) {
  return a + b;
}

// After — no _c import, no memo slots
function useMyHook(t0) {
  const { a, b } = t0;
  return a + b;
}
```

*Fixture: `no-cache-slots-no-import`*

### Loops

Memoization inside loops is not supported. The compiler memoizes around the loop instead, or skips memo for per-iteration values. This is a deliberate tradeoff — per-iteration memo would require unbounded cache slots.

### Hooks must run unconditionally

Any reactive scope containing a hook call (`useState`, `useEffect`, `use()`, etc.) cannot be wrapped in a conditional memo block. The compiler flattens these scopes so hooks always execute in the same order.

---

## Replacing Manual `useMemo` / `useCallback`

The compiler can replace or improve manual memoization.

| Optimization | What happens |
|---|---|
| **Infer fewer deps** | Removes unnecessary deps from manual memo |
| **Infer more specific deps** | Narrows `[x]` to track only `x.y.z` |
| **Drop manual memo** | Strips `useMemo`/`useCallback` entirely (opt-in flag) |
| **Preserve guarantees** | Keeps manual memo semantics when validation is enabled |

### Infer fewer dependencies

```javascript
// Before — b is in the dep array but never used
import { useMemo } from 'react';
function useFoo(a, b) {
  return useMemo(() => [a], [a, b]);
}

// After — only depends on a
import { c as _c } from "react/compiler-runtime";
function useFoo(a, b) {
  const $ = _c(2);
  let t0;
  if ($[0] !== a) {
    t0 = [a];
    $[0] = a;
    $[1] = t0;
  } else {
    t0 = $[1];
  }
  return t0;
}
```

*Fixture: `preserve-memo-validation/useMemo-infer-fewer-deps`*

### Infer more specific dependencies

```javascript
// Before
useCallback(() => [x.y.z], [x]);

// After — tracks x.y.z, not the whole x object
if ($[0] !== x.y.z) {
  t0 = () => [x.y.z];
  $[0] = x.y.z;
  $[1] = t0;
} else {
  t0 = $[1];
}
```

*Fixture: `preserve-memo-validation/useCallback-infer-more-specific`*

### Drop manual memoization (opt-in)

With `enableDropManualMemoization`, the compiler removes `useMemo`/`useCallback` imports and replaces them with its own memo cache. This is the end state the compiler is designed for — you write plain code, the compiler handles memoization.

*Fixture: `drop-manual-memoization-react-module`*

---

## Compile-Time Code Optimizations

These optimizations happen during compilation and affect generated code size. They are less visible in day-to-day development but keep compiled output compact.

| Optimization | What it does |
|---|---|
| **Constant propagation** | Folds compile-time evaluable expressions |
| **Dead code elimination** | Removes instructions whose values are never used |
| **IIFE inlining** | Inlines immediately-invoked functions for finer-grained memo |
| **Phi elimination** | Simplifies SSA join points in the internal representation |

### Constant folding

```javascript
// Before — 20 lines of arithmetic
function foo() {
  const a = 1;
  const b = 2;
  const c = 3;
  const d = a + b;
  const e = d * c;
  const f = e / d;
  const g = f - e;
  if (g) { console.log('foo'); }
  const h = g;
  const i = h;
  const j = i;
  return j;
}

// After — fully folded at compile time
function foo() {
  console.log("foo");
  return -6;
}
```

*Fixture: `constant-propagation`*

---

## Optional / Feature-Flagged Optimizations

These require explicit configuration or pragma comments.

| Flag / mode | What it does |
|---|---|
| `enableJsxOutlining` | Extracts repeated JSX into outlined sub-components |
| `enableFunctionOutlining` | Hoists pure, capture-free functions to module scope |
| `enableDropManualMemoization` | Replaces all manual memo with compiler memo |
| `outputMode: "ssr"` | Strips hooks, effects, and event handlers for SSR |
| `compilationMode: "infer"` | Auto-compiles functions that return JSX or call hooks |

### JSX outlining

```javascript
// @enableJsxOutlining
// Before — JSX inside map callback
function Component({ arr }) {
  const x = useX();
  return (
    <>
      {arr.map((i, id) => (
        <Bar key={id} x={x}>
          <Baz i={i} />
        </Bar>
      ))}
    </>
  );
}

// After — JSX extracted into outlined _temp component at module scope
// map callback is memoized; outlined component can be reused
```

*Fixture: `jsx-outlining-simple`*

### SSR mode

```javascript
// @outputMode:"ssr"
// Before — full client component
function Component() {
  const [state, setState] = useState(0);
  const ref = useRef(null);
  const onChange = e => { setState(e.target.value); };
  useEffect(() => { log(ref.current.value); });
  return <input value={state} onChange={onChange} ref={ref} />;
}

// After — static render only
function Component() {
  const state = 0;
  return <input value={state} />;
}
```

*Fixture: `ssr/optimize-ssr`*

### Infer compilation mode

With `compilationMode: "infer"`, the compiler automatically compiles functions that return JSX or call hooks, even without explicit `"use memo"` directives. Arrow functions with implicit returns are included.

*Fixture: `infer-functions-component-with-jsx`*

---

## What the Compiler Does NOT Optimize

Understanding these limits helps you write code the compiler can optimize effectively.

| Limit | Detail |
|---|---|
| **Code inside loops** | Not memoized per-iteration; memo wraps the loop or is skipped |
| **Fresh allocations** | `[]`, `{}`, and JSX literals always invalidate downstream caches |
| **Rule violations** | Conditional hooks, impure renders → compiler bails out or reports errors |
| **Class components** | Not supported |
| **Perfect optimality** | Explicit non-goal; trades tracking overhead for bounded performance |
| **Legacy patterns** | `eval()`, nested classes with closure capture, unsafe JS features |
| **Opt-out** | `"use no memo"` directive skips compilation for that function |

### Fresh allocations always invalidate

```javascript
// This pattern creates a new object every render — downstream memo is pruned
const o = {};
o.value = props.value;
```

The compiler recognizes that object/array/JSX literals produce new references each render and avoids wasting cache slots on values that can never hit.

### Opt out of compilation

See [Voluntary opt-out](#voluntary-opt-out) in the bailouts section.

---

## When the Compiler Bails Out

When the compiler cannot safely optimize a function, it **skips compilation** and leaves your source code unchanged. You may see a diagnostic in the build output or ESLint. Understanding why helps you fix the underlying issue.

**Two outcomes:**

| Outcome | What happens |
|---|---|
| **Silent skip** | No error; function compiles as-is (e.g. `"use no memo"`, file already compiled) |
| **Error + skip** | Diagnostic reported; function left unoptimized |

### Quick reference

| Category | Why it bails out |
|---|---|
| [Voluntary opt-out](#voluntary-opt-out) | `"use no memo"` directive |
| [File-level skips](#file-level-skips) | Already compiled, wrong file, no React code |
| [Rule suppressions](#rule-suppressions) | ESLint or Flow suppression of React rules |
| [Rules of Hooks](#rules-of-hooks-violations) | Conditional or aliased hook calls |
| [Manual memo conflicts](#manual-memo-preservation-failures) | `useMemo`/`useCallback` semantics can't be preserved |
| [Invalid manual memo](#invalid-manual-memo) | Non-literal dependency arrays |
| [Render purity](#render-purity-violations) | `setState`, ref access, prop mutation during render |
| [Incompatible libraries](#incompatible-libraries) | Known APIs that break memoization |
| [Unsupported JavaScript](#unsupported-javascript) | `eval()`, try/catch with JSX |
| [Unsupported patterns](#unsupported-patterns-todo) | Features not yet modeled by the compiler |

---

### Voluntary opt-out

**Why:** You explicitly asked the compiler not to optimize this function.

```javascript
function Component(props) {
  'use no memo';
  let x = [props.foo];
  return <div x={x}>"foo"</div>;
}

// Output: unchanged — no _c import, no memo cache
```

*Fixture: `use-no-memo-simple`*

Module-level opt-out is also supported:

```javascript
'use no memo';  // skips entire file

function Component() { ... }
```

---

### File-level skips

**Why:** The Babel plugin decides the file doesn't need compilation.

| Condition | Result |
|---|---|
| File already has `import { c } from "react/compiler-runtime"` | Skip — already compiled |
| `sources` config set and file not in list | Skip silently |
| `compilationMode: "infer"` and no JSX/hooks in file | Skip — no React-like functions |
| `compilationMode: "annotation"` and no `"use memo"` directive | Skip — not opted in |

---

### Rule suppressions

**Why:** Suppressing React ESLint or Flow rules signals the code may violate React's rules. The compiler cannot safely optimize it.

```javascript
/* eslint-disable react-hooks/rules-of-hooks */
function lowercasecomponent() {
  const x = [];
  return <div>{x}</div>;
}
/* eslint-enable react-hooks/rules-of-hooks */
```

```
Error: React Compiler has skipped optimizing this component because
one or more React ESLint rules were disabled

Found suppression `eslint-disable react-hooks/rules-of-hooks`.
```

*Fixture: `error.sketchy-code-rules-of-hooks`*

Flow suppressions work the same way:

```javascript
function Foo(props) {
  // $FlowFixMe[react-rule-hook]
  useX();
  return null;
}
```

*Fixture: `error.bailout-on-flow-suppression`*

**Fix:** Remove the suppression and fix the underlying rule violation.

---

### Rules of Hooks violations

**Why:** Hooks must be called unconditionally and in the same order every render. The compiler cannot make hook calls conditional in its output.

```javascript
// Conditional hook call
function Component(props) {
  let s;
  if (props.cond) {
    [s] = useState();  // ERROR: hook inside if
  }
  return s;
}
```

```
Error: Hooks must always be called in a consistent order, and may not
be called conditionally.
```

Works with aliased imports too:

```javascript
import { useState as state } from 'react';

function Component(props) {
  if (props.cond) {
    [s] = state();  // still detected
  }
}
```

*Fixture: `error.invalid-conditional-call-aliased-react-hook`*

**Fix:** Move hooks to the top level; use conditions inside the hook or in returned JSX.

---

### Manual memo preservation failures

**Why:** When `useMemo` or `useCallback` is present, the compiler validates that its output preserves the same memoization guarantees. If it can't, it skips the entire function.

Common sub-reasons:

| Sub-reason | Example |
|---|---|
| **Deps don't match** | Source says `[propA.a]` but compiler infers `propA` |
| **Dep may be mutated** | `useCallback(fn, [x])` where `x` is reassigned later |
| **Value not memoized in output** | Source has `useMemo` but compiler can't replicate it |

**Mismatched dependencies:**

```javascript
function Component({ propA, propB }) {
  return useMemo(() => {
    if (propA.a) {
      return { value: propB.x.y };
    }
  }, [propA.a, propB.x.y]);
}
```

```
Compilation Skipped: Existing memoization could not be preserved

The inferred dependency was `propA`, but the source dependencies were
[propA.a, propB.x.y]. Inferred less specific property than source.
```

*Fixture: `preserve-memo-validation/error.useMemo-infer-less-specific-conditional-value-block`*

**Mutated dependency:**

```javascript
function Foo(props) {
  let x = [];
  x.push(props);

  const cb = useCallback(() => [x], [x]);  // x reassigned below
  x = makeArray();

  return cb;
}
```

```
Compilation Skipped: Existing memoization could not be preserved

This dependency may be mutated later, which could cause the value
to change unexpectedly.
```

*Fixture: `error.invalid-useCallback-captures-reassigned-context`*

**Fix:** Remove `useMemo`/`useCallback` and let the compiler handle memoization. If the compiler still errors, the underlying code likely breaks React's rules.

---

### Invalid manual memo

**Why:** The compiler needs a static dependency array to analyze `useMemo`/`useCallback`.

```javascript
function App({ text, hasDeps }) {
  const resolvedText = useMemo(
    () => text.toUpperCase(),
    hasDeps ? null : [text],  // ERROR: not a literal array
  );
  return resolvedText;
}
```

```
Error: Expected the dependency list for useMemo to be an array literal
```

*Fixture: `error.useMemo-non-literal-depslist`*

**Fix:** Use a literal array `[text]`, or remove `useMemo` entirely.

---

### Render purity violations

**Why:** React components must be pure during render. Impure patterns can't be safely memoized.

#### setState during render

```javascript
function Component(props) {
  const [x, setX] = useState(0);
  setX(1);  // ERROR: setState in render
  return x;
}
```

```
Error: Cannot call setState during render

Calling setState during render may trigger an infinite loop.
```

*Fixture: `error.invalid-unconditional-set-state-in-render`*

#### Ref access during render

```javascript
function Component(props) {
  const ref = useRef(null);
  ref.current = props.value;  // ERROR: write ref in render
  return ref.current;         // ERROR: read ref in render
}
```

```
Error: Cannot access refs during render

Refs should only be accessed outside of render, such as in
event handlers or effects.
```

*Fixture: `error.invalid-set-and-read-ref-during-render`*

#### Mutating props

```javascript
function Component(props) {
  const f = () => {
    props.value = true;  // ERROR: props are read-only
  };
  f();
}
```

```
Error: This value cannot be modified

Modifying component props or hook arguments is not allowed.
```

*Fixture: `error.invalid-prop-mutation-indirect`*

**Fix:** Derive values during render, use effects for side effects, keep refs for imperative handles.

---

### Incompatible libraries

**Why:** Some APIs return values that change identity every render but must not be memoized (would cause stale UI).

```javascript
import { knownIncompatible } from 'some-library';

function Component() {
  const data = knownIncompatible();  // skipped
  return <div>{data}</div>;
}
```

```
Compilation Skipped: Use of incompatible library

This API returns functions which cannot be memoized without leading
to stale UI. React Compiler will skip memoizing this component/hook.
```

*Fixture: `error.invalid-known-incompatible-function`*

**Fix:** Don't pass values from incompatible APIs into memoized children, or wrap at a boundary the compiler skips.

---

### Unsupported JavaScript

**Why:** The compiler cannot analyze code with dynamic evaluation or unmodeled control flow.

#### eval()

```javascript
function Component(props) {
  eval('props.x = true');  // ERROR
  return <div />;
}
```

```
Compilation Skipped: The 'eval' function is not supported
```

*Fixture: `error.invalid-eval-unsupported`*

#### try/catch with JSX

```javascript
function Component(props) {
  let el;
  try {
    el = <div />;  // JSX inside try — not yet supported
  } finally {
    console.log(el);
  }
  return el;
}
```

```
Todo: (BuildHIR::lowerStatement) Handle TryStatement without a catch clause
```

*Fixture: `error.todo-invalid-jsx-in-try-with-finally`*

**Fix:** Use error boundaries instead of try/catch around JSX. Restructure to keep JSX outside try blocks.

---

### Unsupported patterns (Todo)

**Why:** The compiler encounters a pattern it doesn't yet support. These are graceful bailouts — your code still works, just without optimization.

Examples include:
- Certain try/catch/finally shapes with JSX
- Complex destructuring edge cases
- Some dynamic component construction patterns

```
Todo: <description of unsupported pattern>
```

**Fix:** Check the diagnostic message, simplify the pattern, or add `"use no memo"` temporarily.

---

### What to do when you hit a bailout

1. **Read the diagnostic** — it usually points to the exact line and reason.
2. **Fix the Rules of React violation** — most bailouts are caused by impure render, conditional hooks, or prop mutation.
3. **Remove manual `useMemo`/`useCallback`** — let the compiler optimize; preservation failures often go away.
4. **Remove ESLint/Flow suppressions** — fix the underlying issue instead of hiding it.
5. **Inspect compiled output** — use the playground or `yarn snap compile` to verify the fix.

---

## How to Inspect Compiled Output

### React Compiler Playground

Use the [React Compiler Playground](https://playground.react.dev/) to paste code and see compiled output in the browser without a local setup.

---

## Fixture Source Index

All examples in this cheat sheet are drawn from the compiler test fixtures. Full input/output pairs live at:

`compiler/packages/babel-plugin-react-compiler/src/__tests__/fixtures/compiler/`

| Topic | Fixture path |
|---|---|
| Basic memoization | `simple` |
| JSX memoization | `merge-consecutive-scopes-deps-subset-of-decls` |
| Per-branch caching | `obj-literal-cached-in-if-else` |
| Control-flow reactivity | `reactive-control-dependency-if` |
| Shared dep hoisting | `repeated-dependencies-more-precise` |
| Non-escaping primitives | `escape-analysis-non-escaping-interleaved-primitive-dependency` |
| JSX invalidation | `prune-scopes-whose-deps-invalidate-jsx` |
| No memo needed | `no-cache-slots-no-import` |
| Fewer deps | `preserve-memo-validation/useMemo-infer-fewer-deps` |
| More specific deps | `preserve-memo-validation/useCallback-infer-more-specific` |
| Constant folding | `constant-propagation` |
| JSX outlining | `jsx-outlining-simple` |
| SSR mode | `ssr/optimize-ssr` |
| Infer mode | `infer-functions-component-with-jsx` |
| Opt-out | `use-no-memo-simple` |
| ESLint suppression bailout | `error.sketchy-code-rules-of-hooks` |
| Conditional hooks | `error.invalid-conditional-call-aliased-react-hook` |
| Manual memo preservation | `error.invalid-useCallback-captures-reassigned-context` |
| Non-literal useMemo deps | `error.useMemo-non-literal-depslist` |
| setState in render | `error.invalid-unconditional-set-state-in-render` |
| Ref access in render | `error.invalid-set-and-read-ref-during-render` |
| Prop mutation | `error.invalid-prop-mutation-indirect` |
| Incompatible library | `error.invalid-known-incompatible-function` |
| eval() unsupported | `error.invalid-eval-unsupported` |
| try/catch + JSX | `error.todo-invalid-jsx-in-try-with-finally` |

Pass-level documentation (compiler internals):

`compiler/packages/babel-plugin-react-compiler/docs/passes/`

Design goals and architecture:

`compiler/docs/DESIGN_GOALS.md`
