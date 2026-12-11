const express = require("express");
const router = express.Router();
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const User = require("../models/User");
const createLoginRateLimit = require("../middleware/loginRateLimit");
const redisConnection = require("../utils/redisClient");

const loginRateLimit = createLoginRateLimit(redisConnection);
const registrationRateLimit = createLoginRateLimit(redisConnection, {
  maxAttempts: 10,
  action: "register",
  message: "Too many registration attempts. Please try again later.",
});

// register user
router.post(
  "/register",
  registrationRateLimit,
  [
    body("email", "Please include a valid email")
      .custom((value) => typeof value === "string")
      .bail()
      .isEmail(),
    body("password", "Password must be at least 6 characters")
      .hide()
      .custom((value) => typeof value === "string")
      .bail()
      .isLength({ min: 6 })
      .bail()
      .custom((value) => !bcrypt.truncates(value))
      .withMessage("Password must be 72 UTF-8 bytes or fewer"),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    try {
      // check if user exists
      let user = await User.findOne({ email });
      if (user) {
        return res.status(400).json({ msg: "User already exists" });
      }

      // hash password
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(password, salt);

      // create user
      user = new User({
        email,
        password: hashedPassword,
      });
      await user.save();

      res.status(201).json({ msg: "User registered successfully", userId: user.id });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(400).json({ msg: "User already exists" });
      }
      console.error(err.message);
      res.status(500).send("Server Error");
    }
  }
);

// login user
router.post(
  "/login",
  loginRateLimit,
  [
    body("email", "Please include a valid email")
      .custom((value) => typeof value === "string")
      .bail()
      .isEmail(),
    body("password", "Password is required")
      .hide()
      .custom((value) => typeof value === "string")
      .bail()
      .notEmpty(),
  ],
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    const { email, password } = req.body;

    try {
      // find user
      const user = await User.findOne({ email });
      if (!user) {
        return res.status(400).json({ msg: "Invalid credentials" });
      }

      // compare password
      const isMatch = await bcrypt.compare(password, user.password);
      if (!isMatch) {
        return res.status(400).json({ msg: "Invalid credentials" });
      }

      // sign token
      const payload = { user: { id: user.id } };
      // Sign synchronously so every signing error reaches the catch below;
      // a throw inside the callback form could escape it.
      const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: "5h" });
      res.json({ token });
    } catch (err) {
      console.error(err.message);
      res.status(500).send("Server Error");
    }
  }
);

module.exports = router;
