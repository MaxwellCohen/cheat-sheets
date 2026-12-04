# Cheat sheets

Personal quick-reference sheets for day-to-day tooling. Open a file in your editor or Markdown preview; diagrams in `vim/` use local SVGs.

## Searchable viewer

Browse and search every sheet in one local page (no npm install):

```bash
npm run build    # generates viewer/
npm start        # http://127.0.0.1:4173/
```

Or open [`viewer/index.html`](viewer/index.html) after building. Press `/` to focus search.

## Index

### React

| Sheet | What it’s for |
| ----- | ------------- |
| [hooks.md](react/hooks.md) | Built-in hooks + common custom hooks |
| [react-concepts.md](react/react-concepts.md) | Concept map (state, Suspense, async) |
| [async-react.md](react/async-react.md) | Transitions, optimistic UI, `use`, actions |
| [data-fetching-react.md](react/data-fetching-react.md) | Fetching patterns and router loaders |
| [react-component-types.md](react/react-component-types.md) | Component type patterns |
| [react-glossary.md](react/react-glossary.md) | React term definitions |
| [compiler.md](react/compiler.md) | React Compiler |
| [recharts.md](react/recharts.md) | Recharts + shadcn charts |
| [highcharts.md](react/highcharts.md) | Highcharts |
| [xstate.md](react/xstate.md) | XState actors and React bindings |

### TanStack

| Sheet | What it’s for |
| ----- | ------------- |
| [start.md](tanstack/start.md) | TanStack Start + Router |
| [query.md](tanstack/query.md) | TanStack Query (React Query) |
| [table.md](tanstack/table.md) | TanStack Table |

### Docker

| Sheet | What it’s for |
| ----- | ------------- |
| [docker-commands.md](docker/docker-commands.md) | Everyday `docker` CLI |
| [docker-compose.md](docker/docker-compose.md) | Compose files and workflows |

### Editor / Git

| Sheet | What it’s for |
| ----- | ------------- |
| [vim-motions.md](vim/vim-motions.md) | Motions, operators, text objects (+ SVG diagrams) |
| [my-neovim.md](vim/my-neovim.md) | LazyVim / Neovim keymaps |
| [git.md](git/git.md) | Settings, daily tips, rebase, worktrees, PRs |

### Web platform

| Sheet | What it’s for |
| ----- | ------------- |
| [display.md](css/display.md) | CSS `display` values and property behavior |
| [images.md](HTML/images.md) | `<img>`, `<picture>`, `srcset`, responsive images |

## Verify

```bash
npm test         # link check + rebuild viewer + viewer unit tests
npm run lint     # relative Markdown/image link check
npm run build    # regenerate viewer/
```
