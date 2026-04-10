const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");

const userSchema = new mongoose.Schema(
  {
    name:  { type: String, required: true, trim: true, maxlength: 60 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, minlength: 6, select: false },
    avatar: { type: String, default: null },
    role:  { type: String, enum: ["user", "admin"], default: "user" },

    // Google OAuth
    googleId:     { type: String, default: null },
    isGoogleUser: { type: Boolean, default: false },

    // Storage (bytes)
    storageLimit: { type: Number, default: 5 * 1024 * 1024 * 1024 }, // 5 GB
    storageUsed:  { type: Number, default: 0 },

    isActive:  { type: Boolean, default: true },
    lastLogin: { type: Date, default: null },

    // Email OTP verification (only for email/password signups)
    isEmailVerified: { type: Boolean, default: true },  // true = legacy / google users pass through
    otp:        { type: String, select: false },
    otpExpiry:  { type: Date,   select: false },
  },
  { timestamps: true }
);

userSchema.pre("save", async function (next) {
  if (!this.isModified("password") || !this.password) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.comparePassword = async function (candidate) {
  if (!this.password) return false;
  return bcrypt.compare(candidate, this.password);
};

userSchema.methods.hasStorageFor = function (bytes) {
  return this.storageUsed + bytes <= this.storageLimit;
};

userSchema.methods.storagePct = function () {
  return Math.min(100, Math.round((this.storageUsed / this.storageLimit) * 100));
};

module.exports = mongoose.model("User", userSchema);
