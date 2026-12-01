const express = require("express");
const router = express.Router();
const { validationResult } = require("express-validator");
const auth = require("../middleware/auth");
const Watchlist = require("../models/Watchlist");
const { parseMovieId } = require("../validators/movieValidators");
const {
  MAX_MOVIES_PER_WATCHLIST,
  buildAddMovieFilter,
} = require("../utils/watchlistQueries");
const {
  createWatchlistNameValidator,
  updateWatchlistNameValidator,
  watchlistDescriptionValidator,
} = require("../validators/watchlistValidators");

// create watchlist
router.post(
  "/",
  [
    auth,
    createWatchlistNameValidator,
    watchlistDescriptionValidator,
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const newWatchlist = new Watchlist({
        name: req.body.name,
        description: req.body.description || "",
        user: req.user.id,
        movies: [],
      });
      const watchlist = await newWatchlist.save();
      res.json(watchlist);
    } catch (err) {
      console.error(err.message);
      res.status(500).send("Server Error");
    }
  }
);

// fetch all watchlists
router.get("/", auth, async (req, res) => {
  try {
    const watchlists = await Watchlist.find({ user: req.user.id }).sort({ createdAt: 1 });
    res.json(watchlists);
  } catch (err) {
    console.error(err.message);
    res.status(500).send("Server Error");
  }
});

// fetch single watchlist
router.get("/:id", auth, async (req, res) => {
  try {
    // find watchlist
    const watchlist = await Watchlist.findById(req.params.id);

    // check existence
    if (!watchlist) {
      return res.status(404).json({ msg: "Watchlist not found" });
    }

    // check ownership
    if (watchlist.user.toString() !== req.user.id) {
      return res.status(401).json({ msg: "User not authorized" });
    }

    res.json(watchlist);
  } catch (err) {
    console.error(err.message);
    // return 404 on invalid id
    if (err.kind === "ObjectId") {
      return res.status(404).json({ msg: "Watchlist not found" });
    }
    res.status(500).send("Server Error");
  }
});

// Add movie only when the ID is unique and the list is below its limit.
router.post("/:id/movies", auth, async (req, res) => {
  const { movieTitle, posterPath } = req.body || {};
  const movieId = parseMovieId(req.body?.movieId);

  if (movieId === null) {
    return res.status(400).json({ msg: "movieId must be a positive safe integer" });
  }

  if (typeof movieTitle !== "string" || movieTitle.trim().length === 0) {
    return res.status(400).json({ msg: "movieTitle must be a nonempty string" });
  }
  if (movieTitle.length > 500) {
    return res.status(400).json({ msg: "movieTitle must be 500 characters or fewer" });
  }
  if (posterPath != null && (typeof posterPath !== "string" || posterPath.length > 500)) {
    return res.status(400).json({ msg: "posterPath must be a string of 500 characters or fewer" });
  }

  try {
    // first check if watchlist exists, is owned by user, and has room
    const existing = await Watchlist.findOne({
      _id: req.params.id,
      user: req.user.id,
    });

    if (!existing) {
      return res.status(404).json({ msg: "Watchlist not found" });
    }

    if (existing.movies.length >= MAX_MOVIES_PER_WATCHLIST) {
      return res.status(400).json({ msg: `Watchlist is full (max ${MAX_MOVIES_PER_WATCHLIST} movies)` });
    }

    // Keep both uniqueness and capacity checks in the update filter so concurrent adds
    // cannot bypass either constraint.
    const watchlist = await Watchlist.findOneAndUpdate(
      buildAddMovieFilter({
        watchlistId: req.params.id,
        userId: req.user.id,
        movieId,
      }),
      {
        $push: {
          movies: { movieId, movieTitle, posterPath, createdAt: new Date() },
        },
      },
      { returnDocument: "after" }
    );

    if (!watchlist) {
      const current = await Watchlist.findOne({
        _id: req.params.id,
        user: req.user.id,
      }).select({ movies: 1 });

      if (!current) {
        return res.status(404).json({ msg: "Watchlist not found" });
      }

      if (current.movies.some((movie) => Number(movie.movieId) === Number(movieId))) {
        return res.status(400).json({ msg: "Movie already in list" });
      }

      if (current.movies.length >= MAX_MOVIES_PER_WATCHLIST) {
        return res.status(400).json({ msg: `Watchlist is full (max ${MAX_MOVIES_PER_WATCHLIST} movies)` });
      }

      return res.status(409).json({ msg: "Watchlist changed. Please try again." });
    }

    res.json(watchlist.movies);
  } catch (err) {
    console.error(err.message);
    if (err.kind === "ObjectId") {
      return res.status(404).json({ msg: "Watchlist not found" });
    }
    res.status(500).send("Server Error");
  }
});

// update watchlist
router.put(
  "/:id",
  [
    auth,
    updateWatchlistNameValidator,
    watchlistDescriptionValidator,
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { name, description } = req.body || {};

    // build update object
    const watchlistFields = {};
    if (name) watchlistFields.name = name;
    if (description !== undefined) watchlistFields.description = description;

    try {
      let watchlist = await Watchlist.findById(req.params.id);

      if (!watchlist) return res.status(404).json({ msg: "Watchlist not found" });

      // verify ownership
      if (watchlist.user.toString() !== req.user.id) {
        return res.status(401).json({ msg: "Not authorized" });
      }

      watchlist = await Watchlist.findByIdAndUpdate(
        req.params.id,
        { $set: watchlistFields },
        { returnDocument: "after" }
      );

      if (!watchlist) return res.status(404).json({ msg: "Watchlist not found" });

      res.json(watchlist);
    } catch (err) {
      console.error(err.message);
      if (err.kind === "ObjectId") {
        return res.status(404).json({ msg: "Watchlist not found" });
      }
      res.status(500).send("Server Error");
    }
  }
);

// delete watchlist
router.delete("/:id", auth, async (req, res) => {
  try {
    const watchlist = await Watchlist.findById(req.params.id);
    if (!watchlist) return res.status(404).json({ msg: "Not found" });
    if (watchlist.user.toString() !== req.user.id)
      return res.status(401).json({ msg: "Not authorized" });

    await watchlist.deleteOne();
    res.json({ msg: "Watchlist removed" });
  } catch (err) {
    console.error(err.message);
    if (err.kind === "ObjectId") {
      return res.status(404).json({ msg: "Watchlist not found" });
    }
    res.status(500).send("Server Error");
  }
});

// remove movie from watchlist - uses atomic $pull for efficiency
router.delete("/:watchlistId/movies/:movieId", auth, async (req, res) => {
  const movieId = parseMovieId(req.params.movieId);
  if (movieId === null) {
    return res.status(400).json({ msg: "movieId must be a positive safe integer" });
  }

  try {
    const result = await Watchlist.updateOne(
      { _id: req.params.watchlistId, user: req.user.id },
      { $pull: { movies: { movieId } } }
    );

    if (result.matchedCount === 0) {
      return res.status(404).json({ msg: "Watchlist not found" });
    }

    res.json({ msg: "Movie removed" });
  } catch (err) {
    console.error(err.message);
    if (err.kind === "ObjectId") {
      return res.status(404).json({ msg: "Watchlist not found" });
    }
    res.status(500).send("Server Error");
  }
});

module.exports = router;
