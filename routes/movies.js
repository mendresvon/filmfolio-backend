const express = require("express");
const router = express.Router();
const axios = require("axios");
const auth = require("../middleware/auth"); // Keep auth for security
const createMovieSearchRateLimit = require("../middleware/movieSearchRateLimit");
const redisConnection = require("../utils/redisClient");
const { parseMovieId } = require("../validators/movieValidators");
const {
  MAX_SEARCH_QUERY_CODE_POINTS,
  isSearchQueryTooLong,
} = require("../utils/movieSearch");

const movieSearchRateLimit = createMovieSearchRateLimit(redisConnection);
const MAX_SEARCH_PAGE = 500;
const TMDB_TIMEOUT_MS = 7000;

function validateSearchQuery(req, res, next) {
  const query = req.query.query;

  if (typeof query !== "string" || query.trim().length === 0) {
    return res.status(400).json({ msg: "Search query is required" });
  }

  if (isSearchQueryTooLong(query)) {
    return res.status(400).json({
      msg: `Search query must be ${MAX_SEARCH_QUERY_CODE_POINTS} Unicode code points or fewer`,
    });
  }

  const page = req.query.page === undefined ? 1 : parseMovieId(req.query.page);
  if (page === null || page > MAX_SEARCH_PAGE) {
    return res.status(400).json({ msg: `Page must be an integer from 1 to ${MAX_SEARCH_PAGE}` });
  }

  res.locals.movieSearch = { query: query.trim(), page };

  return next();
}

// @route   GET /api/movies/search
// @desc    Search movies from TMDB with Redis caching
// @access  Private
router.get("/search", auth, validateSearchQuery, movieSearchRateLimit, async (req, res) => {
  const { query, page } = res.locals.movieSearch;

  const cacheKey = `movies:search:v2:${page}:${query.toLowerCase()}`;

  // Try the cache first, but only if Redis is available
  let cachedData = null;
  if (redisConnection.isAvailable) {
    try {
      cachedData = await redisConnection.client.get(cacheKey);
    } catch (redisError) {
      // Redis went down mid-request - that's fine, we'll just fetch from the API
      console.warn(`Redis unavailable, skipping cache: ${redisError.message}`);
    }
  }

  if (cachedData) {
    try {
      const cached = JSON.parse(cachedData);
      if (!Array.isArray(cached?.movies) || !Number.isInteger(cached.totalPages) ||
          cached.totalPages < 0 || cached.totalPages > MAX_SEARCH_PAGE) {
        throw new TypeError("Invalid cached movie search data");
      }
      return res.set("X-Total-Pages", String(cached.totalPages)).json(cached.movies);
    } catch {
      // Treat corrupt cache data as a miss so one bad entry cannot break search.
      console.warn("Invalid cached movie search data");
      try {
        await redisConnection.client.del(cacheKey);
      } catch (redisError) {
        console.warn(`Failed to remove invalid cache entry: ${redisError.message}`);
      }
    }
  }

  const signal = AbortSignal.timeout(TMDB_TIMEOUT_MS);
  try {
    const { data } = await axios.get("https://api.themoviedb.org/3/search/movie", {
      params: { api_key: process.env.TMDB_API_KEY, query, page },
      signal,
    });
    const movies = data.results.map((movie) => ({
      id: movie.id,
      title: movie.title,
      posterPath: movie.poster_path ?? null,
      releaseDate: movie.release_date,
    }));
    const totalPages = Number.isInteger(data.total_pages)
      ? Math.min(Math.max(data.total_pages, 0), MAX_SEARCH_PAGE)
      : page;

    // Try to cache the results, but only if Redis is available
    if (redisConnection.isAvailable) {
      try {
        await redisConnection.client.set(cacheKey, JSON.stringify({ movies, totalPages }), "EX", 3600);
      } catch (redisError) {
        console.warn(`Failed to cache results: ${redisError.message}`);
      }
    }

    res.set("X-Total-Pages", String(totalPages)).json(movies);
  } catch (error) {
    if (signal.aborted) {
      return res.status(504).json({ msg: "Movie search timed out. Please try again." });
    }
    console.error("TMDB API Error:", error.message);
    res.status(502).json({ msg: "Movie search is unavailable. Please try again." });
  }
});

module.exports = router;
