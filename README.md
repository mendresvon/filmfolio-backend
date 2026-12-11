# FilmFolio Backend

Express and MongoDB API for [FilmFolio](https://github.com/mendresvon/FilmFolio): accounts, watchlists, and TMDB movie search behind a Redis cache. The parent repo has the full project overview, architecture and engineering notes. The client is in [filmfolio-frontend](https://github.com/mendresvon/filmfolio-frontend).

## What it does

- Registers and logs in users. Passwords are hashed with bcryptjs (10 salt rounds), and login returns a JWT that expires after 5 hours.
- Stores each user's watchlists in MongoDB, with the movies embedded in the watchlist document.
- Proxies TMDB movie search so the TMDB key stays on the server. Results are cached in Redis for one hour. If Redis is unreachable, search goes straight to TMDB.
- Rate-limits login and registration (10 attempts per IP every 15 minutes) and search (60 requests per user per minute). Counters live in Redis, with an in-memory fallback per instance.

## API

Every route except register, login, `/api/keep-alive` and `/` needs `Authorization: Bearer <token>`.

| Method | Path | Notes |
|---|---|---|
| POST | `/api/auth/register` | Email and password. Password must be 6 characters to 72 UTF-8 bytes. |
| POST | `/api/auth/login` | Returns `{ token }`. |
| GET | `/api/movies/search?query=&page=` | `query` is 1 to 100 code points, `page` is 1 to 500. Page count is in the `X-Total-Pages` header. Returns `502` if TMDB fails and `504` after a 7 second TMDB timeout. |
| GET | `/api/watchlists` | The user's watchlists, oldest first. |
| POST | `/api/watchlists` | Create with `name` and optional `description`. |
| GET | `/api/watchlists/:id` | One watchlist. |
| PUT | `/api/watchlists/:id` | Rename or edit the description. |
| DELETE | `/api/watchlists/:id` | Delete a watchlist. |
| POST | `/api/watchlists/:id/movies` | Add `{ movieId, movieTitle, posterPath }`. One atomic update rejects duplicates and caps a list at 500 movies. |
| DELETE | `/api/watchlists/:watchlistId/movies/:movieId` | Remove a movie with `$pull`. |
| GET | `/api/keep-alive` | Public. Returns 200 only when the MongoDB connection is ready. CI and the deploy job use it as the health check. |

## Project layout

```
index.js          Express app, MongoDB connection, health route
routes/           auth, movies (search + cache), watchlists
middleware/       JWT auth, login and search rate limits
models/           User and Watchlist Mongoose schemas
validators/       movie ID and watchlist input checks
utils/            Redis client, search limits, watchlist update queries
tests/            route tests (node:test)
```

Unit tests sit next to the code as `*.test.js` files in `middleware/`, `utils/` and `validators/`. `npm test` runs all of them.

## Running locally

Requires Node.js 24 (`nvm install` reads `.nvmrc`), MongoDB, and a TMDB API key. Redis is optional.

```bash
npm ci
```

Create `.env`:

```env
PORT=3001
MONGO_URI=mongodb://localhost:27017/filmfolio
JWT_SECRET=change-me
TMDB_API_KEY=your_tmdb_key
REDIS_URL=redis://localhost:6379
```

`TRUST_PROXY_HOPS` (default 1) sets how many proxy hops Express trusts when it reads the client IP for rate limits.

```bash
npm run dev    # node --watch
npm start
npm test       # node --test
```

With Docker:

```bash
docker build -t filmfolio-backend .
docker run -p 3001:8080 --env-file .env -e PORT=8080 filmfolio-backend
```

## Deployment

`.github/workflows/deploy.yml` runs on pull requests and on pushes to `main`:

1. `npm test`, then build the image and check that it boots against a `mongo:8` container.
2. On `main` only: build with Cloud Build, tag the image with the commit SHA, and deploy a Cloud Run revision in `asia-east1` with no traffic.
3. Call `/api/keep-alive` on the new revision, and move 100% of traffic only if it passes.

To run it in a fork, set these under `Settings > Secrets and variables > Actions`:

- `GCP_PROJECT_ID` (variable or secret): the Google Cloud project. The image path and deploy depend on it.
- `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT` (variables): when both are set, the job signs in with Workload Identity Federation.
- `GCP_SA_KEY` (secret): the older service-account key, used only when the two variables are missing. After a federated deploy succeeds, revoke the key and delete the secret.
- `MONGO_URI`, `JWT_SECRET`, `TMDB_API_KEY` (secrets, required) and `REDIS_URL` (secret): runtime configuration passed to Cloud Run.
