# TanStack Query Cheat Sheet

[TanStack Query](https://tanstack.com/query/latest) (React Query) is a client-side async state library: caching, deduping, background refetch, mutations, and invalidation. This sheet is React-focused (`@tanstack/react-query`). Pair with router loaders / Server Components when data should load on the server — see [data-fetching-react.md](../react/data-fetching-react.md) and [start.md](start.md).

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
      staleTime: 60_000,      // 1 min — avoid refetch storms
      retry: 1,
      refetchOnWindowFocus: true,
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

Keys must be serializable arrays. Put every variable the fetch depends on into the key.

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
| `isPending` | No cached data yet |
| `isError` | Last fetch failed |
| `isSuccess` | Has data |
| `isFetching` | A request is in flight (including background) |
| `isLoading` | `isPending && isFetching` |
| `isStale` | Data is considered stale |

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

### Optimistic update (list item)

```tsx
useMutation({
  mutationFn: updateTodo,
  onMutate: async (next) => {
    await queryClient.cancelQueries({ queryKey: todoKeys.detail(next.id) })
    const previous = queryClient.getQueryData(todoKeys.detail(next.id))
    queryClient.setQueryData(todoKeys.detail(next.id), next)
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

// Sync write
queryClient.setQueryData(todoKeys.detail(id), updatedTodo)

// Read
queryClient.getQueryData(todoKeys.detail(id))

// Remove from cache
queryClient.removeQueries({ queryKey: todoKeys.detail(id) })
```

## Prefetch & initial data

```tsx
// On hover / route intent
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

With TanStack Router / Start, prefetch in a `loader` via `queryClient.ensureQueryData` so the page hydrates warm. See [start.md](start.md).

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
  initialPageParam: 0,
  getNextPageParam: (last) => last.nextCursor ?? undefined,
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

## Useful defaults cheat sheet

| Option | Typical starting point |
| ------ | ---------------------- |
| `staleTime` | `60_000` for semi-static UI data; `0` (default) for always-fresh |
| `gcTime` | How long inactive cache entries live (formerly `cacheTime`) |
| `retry` | `1` or `2` for GETs; `false` for mutations you control |
| `refetchOnWindowFocus` | `true` for dashboards; `false` for forms-heavy apps |
| `enabled` | Gate on auth, ids, search length |

## Error handling patterns

- Throw inside `queryFn` / `mutationFn` so Query sets error state.
- Use `throwOnError` or an error boundary with Suspense queries for route-level failures.
- Global handler:

```tsx
const queryClient = new QueryClient({
  defaultOptions: {
    mutations: {
      onError: (err) => toast.error(err.message),
    },
  },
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
