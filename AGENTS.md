# AGENTS.md

Selfboxd is a self-hosted, privacy-first tracker for films and series. This repository
holds the whole self-hosted application and its Docker image.

## Non-negotiable rules

- Everything is written in English: code, comments, commit messages, documentation.
- No emojis anywhere.
- TypeScript is strict. Never use `any`.
- Comments are short and say what the commented element is. Never write a comment about a
  feature, a plan, a TODO, a history note or anything similar.
- No secrets and no information about any deployment environment in this repository.
- No telemetry. The instance never sends statistics anywhere.
- No social features: no friends, no followers, no activity feed.
- The only logos are the Selfboxd logo and the TMDB attribution logo in `src/lib/assets`. Never
  use a Letterboxd logo, icon or button.
- Every change ships with tests. End-to-end tests are the most important part of the project.

## Stack

- SvelteKit with Svelte 5 runes, front end and back end in one project, `adapter-node`.
- SQLite through `better-sqlite3` and Drizzle ORM.
- Paraglide for translations.
- Vitest for unit tests, Playwright for end-to-end tests.
- Prettier and ESLint.
- Docker image published to GHCR.

## Layout

| Path                      | Content                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `src/routes`              | Pages and endpoints                                        |
| `src/routes/api/v1`       | JSON API, also consumed by the mobile application          |
| `src/lib/components`      | Svelte components                                          |
| `src/lib/styles`          | Global styles; `theme.css` holds every design token        |
| `src/lib/server`          | Server-only code                                           |
| `src/lib/server/auth`     | Accounts, passwords, sessions, sign-in throttling          |
| `src/lib/server/api`      | Helpers shared by the JSON endpoints                       |
| `src/lib/server/mcp`      | MCP server for AI assistants: keys, tools and protocol     |
| `src/routes/mcp`          | Endpoint of the MCP server                                 |
| `src/lib/catalog`         | Types of films and other works, shared by server and pages |
| `src/lib/server/library`  | Works, diary, watchlist, lists and the profile             |
| `src/lib/server/tmdb`     | TMDB client, local cache and conversion to catalog types   |
| `src/lib/server/mdblist`  | MDBList client and public lists, cached locally            |
| `src/lib/server/journal`  | Reader of the Journal RSS feed and its local cache         |
| `src/lib/server/media`    | Image processing and storage                               |
| `src/lib/server/settings` | Settings shared by every account of the instance           |
| `src/lib/i18n`            | Helpers that turn codes and dates into translated text     |
| `src/lib/server/db`       | Database connection, schema and migration runner           |
| `src/lib/server/security` | Security helpers                                           |
| `src/env.ts`              | Declaration of every environment variable                  |
| `messages`                | Translations, one JSON file per locale                     |
| `drizzle`                 | Generated SQL migrations                                   |
| `e2e`                     | Playwright tests                                           |

Keep this structure clean: one responsibility per file, no catch-all file, no needless
fragmentation.

## Commands

| Command               | Purpose                                    |
| --------------------- | ------------------------------------------ |
| `npm run dev`         | Start the development server               |
| `npm run lint`        | Prettier and ESLint                        |
| `npm run check`       | Type check                                 |
| `npm run test:unit`   | Vitest                                     |
| `npm run test:e2e`    | Build the application and run Playwright   |
| `npm run format`      | Format every file                          |
| `npm run db:generate` | Generate a migration after a schema change |

Run lint, check and both test suites before every commit. All of them must pass.

## Conventions

### Imports

Import from `src/lib` through the `#lib/*` alias with the `.js` extension, for example
`#lib/server/db/index.js`. Use relative imports inside one directory.

### Styles

Never hard-code a colour, a font, a size or a spacing in a component. Use the custom properties
of `src/lib/styles/theme.css`, and add a token there when one is missing.

Inline `style` attributes are blocked by the Content-Security-Policy. Use classes.

### Translations

Every string shown to the user comes from `messages`. Add each key to all locale files.
English is the base locale.

### Database

Change `src/lib/server/db/schema.ts`, then run `npm run db:generate` and commit the generated
migration. Never edit a migration that has been released. Migrations are applied when the
server starts.

Everything an instance stores lives in the single directory given by `DATA_DIR`.

### API

Endpoints live under `/api/v1` and return JSON. Validate every input on the server.

- Errors are `{ "error": "<code>" }` with a matching HTTP status; build them with
  `src/lib/server/api/responses.ts`.
- Clients authenticate with `Authorization: Bearer <token>`; browsers use the session cookie.
- Requests with a body must be sent as `application/json`.
- Access rules for every path are decided in `src/lib/server/auth/access.ts`. A new public
  path must be added there.

### MCP server

`POST /mcp` is a Model Context Protocol server (Streamable HTTP, stateless, JSON answers) that
lets an AI assistant read and change one account.

- It only accepts an assistant key (`sbxd_mcp_...`) created in Settings, Assistant. A key is read
  only or read and change; only its SHA-256 hash is stored. A session token is refused on `/mcp`
  and an assistant key is refused everywhere else.
- Tools are written for weak models: flat schemas, argument names that say their unit
  (`rating_out_of_10`), lenient reading of values (`arguments.ts`), and every error as
  `Error: ...` followed by `How to fix: ...`. Keep it that way.
- A new tool goes in `tools.ts`, or `list-tools.ts` for lists and favourites, with its `writes`
  flag; a read-only key never sees a tool that changes data. Shared argument schemas and paging
  live in `schema.ts`.
- Every tool that reads the library on the public server of the `web` repository exists here
  too, with the same name and arguments; `search_titles` here searches all of TMDB. Filters and sorts shared by several tools live in `query.ts`, which the `web`
  repository mirrors for its public MCP server: keep tool and argument names identical there.

### Security

- Keep the Content-Security-Policy in `vite.config.ts` strict. Widen it only for a documented
  need, with the narrowest source possible.
- Every response carries the headers of `src/lib/server/security/headers.ts`.
- Each external API key belongs to the user and is stored on the instance. Only the TMDB key
  is required; a feature whose optional key is missing is hidden.
- Respect external API rate limits: cache responses locally, and on a 429 wait for the
  indicated delay before a single retry.
- Security behaviour is covered by tests in `e2e/security.e2e.ts`.

### Public profile images

- Profile picture: the only custom image sent to the platform. The instance resizes it to a
  square of at most 400 x 400 px, compresses it, strips all metadata (EXIF, GPS), then sends
  it encoded inside the signed profile update.
- Banner: an official film banner chosen by the user. It is referenced, never uploaded.
- Posters: the public profile shows the poster selected by the user when it is an official
  one (TMDB or MoviePosterDB). It is served from the official source with the API keys of the
  platform.
- Custom posters imported by the user never leave the instance. For those works the public
  profile shows the default official poster.
- No other image is sent to the platform or stored by it.

### Library

- A work is watched or logged. A logged work is always watched and never on the watchlist.
- Ratings are stored as whole numbers from 1 to 10, whatever scale the account displays.
- Every query on diary entries, watchlist items and work states is filtered by the account.
- Text typed by an account, such as reviews, notes and tags, is rendered as text.
- Dialogs are opened through bound properties, not through methods of component instances.
- Pictograms come from the Feather set through `Icon.svelte`; the three toggles of the film
  action card have their own drawings. Titles use the bundled Source Serif 4 font. Licences are
  listed in `THIRD-PARTY-NOTICES.md`.
- Class names in components must not reuse the global classes of `forms.css`.
- The links of the header lead to the catalogue. Pages about the account itself are reached
  from the profile and its tabs.
- A profile banner is the official backdrop of a film, stored as its TMDB path. No banner
  picture is ever uploaded.
- Linked posters offer quick actions on hover through `PosterActions.svelte`, which reads and
  changes the state of a film with `/api/v1/films/[id]/state`. The log and lists dialogs it
  opens are mounted once by the application layout.
- The log dialog always posts to the actions of the film page, whichever page opened it, and
  reports errors itself.
- Every page showing one list, personal, public or chart, renders `ListView.svelte`: the
  backdrop of its first work as banner, who made it, the bar of options (decade, genre, order,
  watched films, grid or rows), the panel of actions (clone, add all to the watchlist) and the
  watched progress. Options live in the query string (`src/lib/catalog/list-view.ts`). A refined
  public list or chart works on its first `listActionMax` films instead of one page.
- Menus opening on hover are a single block holding the trigger and its entries, like the
  account menu of the header. The trigger never moves when the menu opens. Filter menus use
  `FilterMenus.svelte`; the page draws each link with `resolve`.
- The interface has no native `select`: use `Select.svelte`, a listbox that sends its value with a
  hidden input.
- The main search covers films, series and people together by default (`searchWorks`), and shows
  the directors or creators and the other titles of each work.
- Every name of a person, studio or network on a film or series page links to its page:
  `/person/[id]`, `/studio/[id]` and `/network/[id]`. A person page has one tab per role
  (`personRoles` of `src/lib/catalog/person.ts`, mapped from TMDB jobs by `jobRoles`) and opens on
  the role of the person's department. Studio and network pages reuse `CatalogueBrowse` with a
  `BrowseScope` that narrows the TMDB discover request.
- Paged results (browse, studios, networks, public lists, charts, search) scroll infinitely: the
  page load still takes `page`, and `InfinitePages` of `infinite.svelte.ts` loads the next page
  through `preloadData` and appends it, with `LoadMore.svelte` at the end of the items.
- The diary filters and sorts with `diary-view.ts`, from the menus of its header.
- An account can choose the poster and the backdrop of any work among those TMDB offers, from
  the menu of a poster or the actions of a work page (`ImageDialog`, `work-images.ts`). The root
  layout loads the choices (`app:images`), and `FilmPoster` and work pages show them. The profile
  banner is chosen from the backdrop dialog of a film; Settings, Profile only removes it.
- An account chooses its country and its streaming services in Settings, Streaming. The country
  is that of `requestRegion()` for releases and where to watch. The Service menu of browse,
  person, list and diary pages lists only the services of the account; browse pages narrow
  through TMDB discover, the others through the cached details of each work (`streamingOn`).
- The catalogue has no search of its own. Everything is found from the search of the header.
- Works are films or series (`WorkKind`). Links to a work go through `workRoute(kind)` of
  `src/lib/paths.ts`, given to `resolve`. A series summary uses `title` for its name, so posters
  and lists treat both kinds alike.
- A series is logged by season: a diary entry holds an optional season, and logging may set the
  status of the series (watching, finished or abandoned). There is no tracking by episode.
- The form actions of the pages of a film and a series come from `work-actions.ts`, and their
  state API from `src/lib/server/api/work-state.ts`.

### Public profiles and shared lists

- A public profile is off until the account turns it on in Settings, Public profile. Turning it
  on creates an Ed25519 key pair for the account (`src/lib/server/public/keys.ts`); the 32-byte
  seed stays in the database, and its recovery key (`SBXD1-` and the seed) moves the profile to
  another instance.
- The instance only pushes to the platform (`PLATFORM_URL`), with requests signed as described in
  the `AGENTS.md` of the `web` repository (`src/lib/server/public/platform.ts`). The platform never
  calls the instance.
- `buildSnapshot` sends what the profile shows, with the posters the account chose when they are
  official ones, and the public facts of each work (genres, directors, cast, countries, runtime)
  so that the platform can filter them. Nothing about the machine or the instance.
- Every request of a signed-in account that is not a read marks its profile as changed
  (`hooks.server.ts`); `sync.ts` sends it after a short pause and retries with growing delays
  while the platform cannot be reached. Pending changes are sent again when the server starts.
- Every list page can be shared: only TMDB identifiers, the name, the description and the notes
  leave the instance, and the platform answers with a stable address and a token kept in
  `shared_lists` to update or stop the share.
- e2e tests run against the fake platform of `e2e/support/platform/server.ts`, which checks
  signatures like the real one and shows what it received under `/__profiles` and `/__shares`.

### External APIs

- Every call to TMDB goes through `src/lib/server/tmdb/service.ts`, which caches responses and
  validates their shape. Never call an external API from a page or a component.
- Text coming from an external API is rendered as text. Never use `{@html}` on it.
- Public lists come from MDBList through `src/lib/server/mdblist/service.ts`, with the optional
  key stored in the instance settings. Without the key the catalogue explains what is missing
  and list pages answer 404. Posters of listed films are loaded from TMDB.
- The official selection of the lists catalogue is made of the TMDB charts declared in
  `src/lib/catalog/charts.ts`.
- The Journal page reads the RSS feed set by `JOURNAL_FEED_URL` through
  `src/lib/server/journal/service.ts`. Only article links and pictures from the expected hosts
  are kept, and teasers are reduced to text runs.
- The optional Letterboxd community block of film pages is off by default and turned on per
  account in Preferences, with a warning about rate limiting. `src/lib/server/letterboxd` reads
  the public pages of `LETTERBOXD_URL` (selectors ported from letterboxdpy), sends only the TMDB
  identifier, caches each film for 12 hours, and stops every request for 30 minutes after a 429
  or 403. Film pages load it after the page, through `/api/v1/films/[id]/letterboxd`.
- End-to-end tests never reach a real external API: they run against the fake TMDB server of
  `e2e/support/tmdb`, which also serves a fake MDBList and the feed of `e2e/support/journal`, and against the fake
  Letterboxd of `e2e/support/letterboxd`. Tests that show
  article pictures stub them with `stubJournalImages`.

### Tests

- Unit tests sit next to the code as `*.spec.ts`.
- End-to-end tests are `e2e/*.e2e.ts` and cover endpoints, features, the front end and
  security.
- Test names describe behaviour.

## Releases

Pushing a `vX.Y.Z` tag publishes the Docker image to GHCR and creates the GitHub release.
