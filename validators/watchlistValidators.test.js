const test = require("node:test");
const assert = require("node:assert/strict");
const { validationResult } = require("express-validator");
const {
  createWatchlistNameValidator,
  updateWatchlistNameValidator,
  watchlistDescriptionValidator,
} = require("./watchlistValidators");

const validate = async (validator, name) => {
  const req = { body: { name } };
  await validator.run(req);
  return { req, errors: validationResult(req).array() };
};

test("create name validator trims whitespace before requiring a value", async () => {
  const { req, errors } = await validate(createWatchlistNameValidator, "   ");
  assert.equal(req.body.name, "");
  assert.equal(errors.length, 1);
  assert.equal(errors[0].msg, "Name is required");
});

test("create name validator stores the trimmed value", async () => {
  const { req, errors } = await validate(createWatchlistNameValidator, "  Favorites  ");
  assert.equal(req.body.name, "Favorites");
  assert.equal(errors.length, 0);
});

test("update name validator rejects whitespace-only replacements", async () => {
  const { errors } = await validate(updateWatchlistNameValidator, "   ");
  assert.equal(errors.length, 1);
  assert.equal(errors[0].msg, "Name is required");
});

test("requires names in the request body and rejects non-string names", async () => {
  const req = { body: {}, query: { name: "Favorites" } };
  await createWatchlistNameValidator.run(req);
  assert.equal(validationResult(req).array()[0].path, "name");
  const { errors } = await validate(updateWatchlistNameValidator, ["Favorites"]);
  assert.equal(errors[0].path, "name");
});

test("rejects non-string or overlong descriptions while allowing an empty description", async () => {
  for (const description of [{ text: "Short" }, "a".repeat(501)]) {
    const req = { body: { description } };
    await watchlistDescriptionValidator.run(req);
    assert.equal(validationResult(req).array()[0].path, "description");
  }
  const req = { body: { description: "" } };
  await watchlistDescriptionValidator.run(req);
  assert.ok(validationResult(req).isEmpty());
});
