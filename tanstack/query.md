# TanStack Query Cheat Sheet

[TanStack Query](https://tanstack.com/query/latest) (React Query) is a client-side async state library: caching, deduping, background refetch, mutations, and invalidation. This sheet is React-focused (`@tanstack/react-query`) and targets **v5**, the current major. Pair with router loaders / Server Components when data should load on the server — see [data-fetching-react.md](../react/data-fetching-react.md) and [start.md](start.md).

## Installation

```bash
npm install @tanstack/react-query
# optional Devtools
npm install @tanstack/react-query-devtools
```

## Mental model

1. **Query key** — Stable array identity for a piece of server state (`['todos']`, `['todo', id]`).
2. **Query function** — Async function that fetches (and throws on failure).
3. **Cache** — Owned by `QueryClient`; components subscribe via hooks.
4. **Stale vs fresh** — After `staleTime`, data may refetch in the background while still showing the cached value.

## Provider setup

```tsx
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,      // 1 min — avoid refetch storms (default 0)
      retry: 1,               // default 3
    },
  },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Routes />
      <ReactQueryDevtools initialIsOpen={false} />
    </QueryClientProvider>
  )
}
```

## Query keys

Keys must be arrays of JSON-serializable values. They are hashed deterministically, so object key order does not matter but array order does. Put every variable the fetch depends on into the key.

```tsx
['todos']
['todos', { status: 'done' }]
['todo', todoId]
['users', userId, 'posts']
```

Factories keep keys consistent between fetch, invalidate, and prefetch:

```tsx
export const todoKeys = {
  all: ['todos'] as const,
  lists: () => [...todoKeys.all, 'list'] as const,
  list: (filters: TodoFilters) => [...todoKeys.lists(), filters] as const,
  details: () => [...todoKeys.all, 'detail'] as const,
  detail: (id: string) => [...todoKeys.details(), id] as const,
}
```

## `useQuery`

```tsx
import { useQuery } from '@tanstack/react-query'

function Todo({ id }: { id: string }) {
  const { data, isPending, isError, error, isFetching, refetch } = useQuery({
    queryKey: todoKeys.detail(id),
    queryFn: () => fetchTodo(id),
    enabled: Boolean(id),          // skip until ready
    staleTime: 30_000,
  })

  if (isPending) return <Spinner />
  if (isError) return <p>{error.message}</p>
  return (
    <article>
      <h1>{data.title}</h1>
      {isFetching ? <span>Updating…</span> : null}
      <button type="button" onClick={() => refetch()}>Refresh</button>
    </article>
  )
}
```

### Status flags (v5)

| Flag | Meaning |
| ---- | ------- |
| `isPending` | No data yet (`status === 'pending'`) — also true while the query is disabled via `enabled: false` |
| `isError` | The query is in the error state (`status === 'error'`) |
| `isSuccess` | Has data (`status === 'success'`) |
| `isFetching` | A request is in flight (including background refetches) |
| `isLoading` | `isFetching && isPending` — the first fetch is in flight; use this for spinners on queries that can be disabled |
| `isStale` | Data is older than `staleTime` (or was invalidated) |

v4 → v5 renames: `status: 'loading'` → `'pending'`, `isLoading` → `isPending`, `isInitialLoading` → `isLoading`, `cacheTime` → `gcTime`, `keepPreviousData` → `placeholderData: keepPreviousData`, `useErrorBoundary` → `throwOnError`. Hooks take a single options object, and `onSuccess` / `onError` / `onSettled` were removed from `useQuery` (they still exist on `useMutation`).

## `useMutation`

```tsx
import { useMutation, useQueryClient } from '@tanstack/react-query'

function AddTodo() {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: (title: string) => createTodo(title),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: todoKeys.lists() })
    },
  })

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const fd = new FormData(e.currentTarget)
        mutation.mutate(String(fd.get('title') ?? ''))
      }}
    >
      <input name="title" required />
      <button disabled={mutation.isPending}>Add</button>
      {mutation.isError ? <p>{mutation.error.message}</p> : null}
    </form>
  )
}
```

### Optimistic update (single item)

```tsx
useMutation({
  mutationFn: updateTodo,
  // `next` is the full updated todo passed to mutate()
  onMutate: async (next: Todo) => {
    await queryClient.cancelQueries({ queryKey: todoKeys.detail(next.id) })
    const previous = queryClient.getQueryData<Todo>(todoKeys.detail(next.id))
    queryClient.setQueryData<Todo>(todoKeys.detail(next.id), next)
    return { previous }
  },
  onError: (_err, next, ctx) => {
    if (ctx?.previous) queryClient.setQueryData(todoKeys.detail(next.id), ctx.previous)
  },
  onSettled: (_data, _err, next) => {
    queryClient.invalidateQueries({ queryKey: todoKeys.detail(next.id) })
  },
})
```

## Invalidation & cache writes

```tsx
// Mark matching queries stale and refetch active ones
queryClient.invalidateQueries({ queryKey: todoKeys.all })

// Exact key only
queryClient.invalidateQueries({ queryKey: todoKeys.detail(id), exact: true })

// Sync write (value or immutable updater; returning undefined bails out)
queryClient.setQueryData(todoKeys.detail(id), updatedTodo)
queryClient.setQueryData<Todo>(todoKeys.detail(id), (old) => (old ? { ...old, done: true } : old))

// Read
queryClient.getQueryData(todoKeys.detail(id))

// Remove from cache
queryClient.removeQueries({ queryKey: todoKeys.detail(id) })
```

## Prefetch & initial data

```tsx
// On hover / route intent (never throws; resolves to void)
await queryClient.prefetchQuery({
  queryKey: todoKeys.detail(id),
  queryFn: () => fetchTodo(id),
})

// Seed from SSR / loader
useQuery({
  queryKey: todoKeys.detail(id),
  queryFn: () => fetchTodo(id),
  initialData: loaderTodo,
  initialDataUpdatedAt: loaderFetchedAt,
})
```

With TanStack Router / Start, prefetch in a `loader` via `queryClient.ensureQueryData` (returns cached data, fetching only if the cache is empty) so the page hydrates warm. See [start.md](start.md).

## Dependent queries

```tsx
const user = useQuery({ queryKey: ['user', userId], queryFn: () => fetchUser(userId) })
const posts = useQuery({
  queryKey: ['posts', user.data?.id],
  queryFn: () => fetchPosts(user.data!.id),
  enabled: Boolean(user.data?.id),
})
```

## Parallel queries

```tsx
import { useQueries } from '@tanstack/react-query'

const results = useQueries({
  queries: ids.map((id) => ({
    queryKey: todoKeys.detail(id),
    queryFn: () => fetchTodo(id),
  })),
})
```

## Infinite queries

```tsx
import { useInfiniteQuery } from '@tanstack/react-query'

const {
  data,
  fetchNextPage,
  hasNextPage,
  isFetchingNextPage,
} = useInfiniteQuery({
  queryKey: ['projects'],
  queryFn: ({ pageParam }) => fetchProjects(pageParam),
  initialPageParam: 0,                                   // required in v5
  getNextPageParam: (last) => last.nextCursor ?? null,   // null/undefined = no more pages
})

const projects = data?.pages.flatMap((p) => p.items) ?? []
```

## Suspense

```tsx
import { useSuspenseQuery } from '@tanstack/react-query'

function TodoView({ id }: { id: string }) {
  const { data } = useSuspenseQuery({
    queryKey: todoKeys.detail(id),
    queryFn: () => fetchTodo(id),
  })
  return <h1>{data.title}</h1>
}

// Parent:
// <Suspense fallback={<Spinner />}>
//   <TodoView id={id} />
// </Suspense>
```

`data` is always defined with `useSuspenseQuery`; errors go to the nearest error boundary. It does not accept `enabled` (or `placeholderData`) — render the component conditionally instead.

## Useful defaults cheat sheet

| Option | Typical starting point |
| ------ | ---------------------- |
| `staleTime` | `60_000` for semi-static UI data; `0` (default) for always-fresh; `Infinity` to never refetch automatically |
| `gcTime` | How long unused cache entries live — default 5 min (formerly `cacheTime`) |
| `retry` | Queries default to `3` (with exponential backoff), mutations to `0`; `1`–`2` or `false` is common for queries |
| `refetchOnWindowFocus` | `true` (default) for dashboards; `false` for forms-heavy apps |
| `enabled` | Gate on auth, ids, search length |

## Error handling patterns

- Throw inside `queryFn` / `mutationFn` so Query sets error state.
- `fetch` does not reject on HTTP errors — check `res.ok` and throw yourself.
- `useSuspenseQuery` always throws errors to the nearest error boundary; for `useQuery` / `useMutation` opt in with `throwOnError: true` (or a predicate).
- Global handlers go on the caches — they always run, once per query / mutation. An `onError` in `defaultOptions.mutations` is only a default: any mutation that defines its own `onError` replaces it.

```tsx
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (err, query) => toast.error(`Load failed: ${err.message}`),
  }),
  mutationCache: new MutationCache({
    onError: (err) => toast.error(err.message),
  }),
})
```

## When not to use Query

- Fully server-rendered data with no client refetch needs → Server Components / loaders only.
- Pure client UI state (modals, toggles) → `useState` / URL state.
- One-off fire-and-forget with no cache → plain `fetch` in an event handler (or a mutation without cache keys).

## See also

- [TanStack Query — Docs](https://tanstack.com/query/latest/docs/framework/react/overview)
- [data-fetching-react.md](../react/data-fetching-react.md) — where Query fits vs `useEffect` / RSC / loaders
- [start.md](start.md) — Router loaders + server functions
- [table.md](table.md) — TanStack Table
