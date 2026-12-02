const { body } = require("express-validator");

function validateWatchlistName() {
  return body("name", "Name is required")
    .custom((value) => typeof value === "string")
    .bail()
    .trim()
    .notEmpty()
    .bail()
    .isLength({ max: 100 })
    .withMessage("Name must be 100 characters or fewer");
}

const createWatchlistNameValidator = validateWatchlistName();
const updateWatchlistNameValidator = validateWatchlistName().optional();
const watchlistDescriptionValidator = body("description", "Description must be a string")
  .optional({ values: "null" })
  .custom((value) => typeof value === "string")
  .bail()
  .isLength({ max: 500 })
  .withMessage("Description must be 500 characters or fewer");

module.exports = {
  createWatchlistNameValidator,
  updateWatchlistNameValidator,
  watchlistDescriptionValidator,
};
