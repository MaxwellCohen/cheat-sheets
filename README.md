# Cheat sheets

Personal quick-reference sheets for day-to-day tooling. Open a file in your editor or Markdown preview; diagrams in `vim/` use local SVGs.

## Searchable viewer

Browse and search every sheet in one local page (Node 20+, no `npm install`):

```bash
npm start            # builds viewer/ and serves http://127.0.0.1:4173/
npm start -- 8080    # same, on another port
npm run build        # build only, then open viewer/index.html directly
```

Press `/` to focus search, `Enter` to open the best match (matches are highlighted), `Esc` to clear. `viewer/` is generated from the Markdown on every build and is not committed. The viewer renders a Markdown subset: Mermaid diagrams show as source, and raw HTML is shown as text.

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
npm test         # link check + build viewer + renderer/search/server tests
npm run lint     # relative Markdown/image link check only
```
