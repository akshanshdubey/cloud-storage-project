const express = require("express");
const router = express.Router();
const jwt = require("jsonwebtoken");
const https = require("https");
const crypto = require("crypto");
const { body, validationResult } = require("express-validator");
const User = require("../models/User");
const { protect } = require("../middleware/auth");
const { sendOtpEmail } = require("../utils/emailService");

const signToken = (id) =>
  jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || "7d" });

const sendToken = (user, statusCode, res) => {
  const token = signToken(user._id);
  user.password = undefined;
  res.status(statusCode).json({ success: true, token, user });
};

function generateOtp() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// ── Google token verifier (UNTOUCHED) ──────
function verifyGoogleToken(idToken) {
  return new Promise((resolve, reject) => {
    https.get(`https://oauth2.googleapis.com/tokeninfo?id_token=${idToken}`, (resp) => {
      let raw = "";
      resp.on("data", (c) => { raw += c; });
      resp.on("end", () => {
        try {
          const p = JSON.parse(raw);
          if (p.error) return reject(new Error(p.error_description || "Invalid token"));
          const cid = process.env.GOOGLE_CLIENT_ID;
          if (cid && p.aud !== cid) return reject(new Error("Token audience mismatch"));
          resolve(p);
        } catch (e) { reject(e); }
      });
    }).on("error", reject);
  });
}

// POST /api/auth/register — Step 1: send OTP
router.post("/register",
  [body("name").trim().notEmpty().withMessage("Name is required"),
   body("email").isEmail().withMessage("Valid email required"),
   body("password").isLength({ min: 6 }).withMessage("Password must be at least 6 characters")],
  async (req, res, next) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) return res.status(400).json({ success: false, message: errors.array()[0].msg });

      const { name, email, password } = req.body;
      const existing = await User.findOne({ email }).select("+otp +otpExpiry");

      if (existing) {
        if (existing.isEmailVerified) {
          return res.status(400).json({ success: false, message: "Email already registered." });
        }
        // Unverified account — refresh OTP
        const otp = generateOtp();
        existing.otp = otp;
        existing.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
        existing.name = name;
        existing.password = password;
        await existing.save();
        try { await sendOtpEmail(email, name, otp); } catch (mailErr) {
          console.error("OTP email error:", mailErr.message);
          return res.status(500).json({ success: false, message: "Could not send verification email. Check SMTP settings." });
        }
        return res.status(200).json({ success: true, pendingVerification: true, email, message: "New verification code sent." });
      }

      const otp = generateOtp();
      const user = await User.create({
        name, email, password,
        isEmailVerified: false,
        otp,
        otpExpiry: new Date(Date.now() + 10 * 60 * 1000),
      });

      try { await sendOtpEmail(email, name, otp); } catch (mailErr) {
        await User.deleteOne({ _id: user._id });
        console.error("OTP email error:", mailErr.message);
        return res.status(500).json({ success: false, message: "Could not send verification email. Check SMTP settings." });
      }

      res.status(201).json({ success: true, pendingVerification: true, email, message: "Verification code sent to your email." });
    } catch (err) { next(err); }
  }
);

// POST /api/auth/verify-otp — Step 2: activate account
router.post("/verify-otp",
  [body("email").isEmail(), body("otp").isLength({ min: 6, max: 6 }).isNumeric()],
  async (req, res, next) => {
    try {
      const { email, otp } = req.body;
      const user = await User.findOne({ email }).select("+otp +otpExpiry +password");
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });
      if (user.isEmailVerified) return res.status(400).json({ success: false, message: "Email already verified. Please sign in." });
      if (!user.otp || !user.otpExpiry) return res.status(400).json({ success: false, message: "No pending verification. Please register again." });
      if (new Date() > user.otpExpiry) return res.status(400).json({ success: false, message: "Code expired. Please request a new one." });
      if (user.otp !== otp.toString()) return res.status(400).json({ success: false, message: "Incorrect code. Please try again." });

      user.isEmailVerified = true;
      user.otp = undefined;
      user.otpExpiry = undefined;
      user.lastLogin = new Date();
      await user.save({ validateBeforeSave: false });
      sendToken(user, 200, res);
    } catch (err) { next(err); }
  }
);

// POST /api/auth/resend-otp
router.post("/resend-otp",
  [body("email").isEmail()],
  async (req, res, next) => {
    try {
      const { email } = req.body;
      const user = await User.findOne({ email }).select("+otp +otpExpiry");
      if (!user) return res.status(404).json({ success: false, message: "Account not found." });
      if (user.isEmailVerified) return res.status(400).json({ success: false, message: "Already verified." });
      const otp = generateOtp();
      user.otp = otp;
      user.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
      await user.save({ validateBeforeSave: false });
      try { await sendOtpEmail(email, user.name, otp); } catch (mailErr) {
        console.error("OTP resend error:", mailErr.message);
        return res.status(500).json({ success: false, message: "Failed to send email. Try again later." });
      }
      res.json({ success: true, message: "New verification code sent." });
    } catch (err) { next(err); }
  }
);

// POST /api/auth/login
router.post("/login",
  [body("email").isEmail(), body("password").notEmpty()],
  async (req, res, next) => {
    try {
      const { email, password } = req.body;
      const user = await User.findOne({ email }).select("+password");
      if (!user || !(await user.comparePassword(password)))
        return res.status(401).json({ success: false, message: "Invalid email or password." });
      if (!user.isActive) return res.status(403).json({ success: false, message: "Account deactivated." });
      if (!user.isEmailVerified && !user.isGoogleUser) {
        return res.status(403).json({ success: false, message: "Email not verified.", pendingVerification: true, email: user.email });
      }
      user.lastLogin = new Date();
      await user.save({ validateBeforeSave: false });
      sendToken(user, 200, res);
    } catch (err) { next(err); }
  }
);

// POST /api/auth/google — COMPLETELY UNTOUCHED
router.post("/google", async (req, res, next) => {
  try {
    const { idToken } = req.body;
    if (!idToken) return res.status(400).json({ success: false, message: "Google ID token is required." });
    let payload;
    try { payload = await verifyGoogleToken(idToken); }
    catch (e) { return res.status(401).json({ success: false, message: "Invalid Google token: " + e.message }); }
    const { email, name, picture, sub: googleId } = payload;
    if (!email) return res.status(400).json({ success: false, message: "Could not get email from Google." });
    let user = await User.findOne({ email });
    if (user) {
      if (!user.googleId) { user.googleId = googleId; if (picture && !user.avatar) user.avatar = picture; await user.save({ validateBeforeSave: false }); }
    } else {
      user = await User.create({ name: name || email.split("@")[0], email, googleId, avatar: picture || null, password: crypto.randomBytes(32).toString("hex"), isGoogleUser: true, isEmailVerified: true });
    }
    if (!user.isActive) return res.status(403).json({ success: false, message: "Account deactivated." });
    user.lastLogin = new Date();
    await user.save({ validateBeforeSave: false });
    sendToken(user, 200, res);
  } catch (err) { next(err); }
});

// GET /api/auth/me
router.get("/me", protect, async (req, res) => {
  const user = await User.findById(req.user._id);
  res.json({ success: true, user: { ...user.toObject(), storagePct: user.storagePct() } });
});

// PATCH /api/auth/update-profile
router.patch("/update-profile", protect, async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name?.trim()) return res.status(400).json({ success: false, message: "Name cannot be empty." });
    const user = await User.findByIdAndUpdate(req.user._id, { name: name.trim() }, { new: true });
    res.json({ success: true, user });
  } catch (err) { next(err); }
});

// PATCH /api/auth/change-password
router.patch("/change-password", protect,
  [body("currentPassword").notEmpty(), body("newPassword").isLength({ min: 6 })],
  async (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body;
      const user = await User.findById(req.user._id).select("+password");
      if (!(await user.comparePassword(currentPassword)))
        return res.status(401).json({ success: false, message: "Current password is incorrect." });
      user.password = newPassword;
      await user.save();
      sendToken(user, 200, res);
    } catch (err) { next(err); }
  }
);

module.exports = router;
