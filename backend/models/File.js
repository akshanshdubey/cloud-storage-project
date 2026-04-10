const mongoose = require("mongoose");

const fileSchema = new mongoose.Schema(
  {
    // ── Identity ──────────────────────────────────
    originalName: {
      type: String,
      required: true,
      trim: true,
    },
    displayName: {
      type: String,         // user can rename without touching S3
      trim: true,
    },
    mimeType: {
      type: String,
      default: "application/octet-stream",
    },
    extension: {
      type: String,
      default: "",
    },
    fileSize: {
      type: Number,
      default: 0,
    },

    // ── Storage ───────────────────────────────────
    s3Key: {
      type: String,
      required: true,
    },
    fileUrl: {
      type: String,
      required: true,
    },

    // ── Ownership & Location ──────────────────────
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    folder: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Folder",
      default: null,          // null = root
    },

    // ── Sharing ───────────────────────────────────
    sharedWith: [
      {
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
        permission: { type: String, enum: ["view", "download"], default: "view" },
        sharedAt: { type: Date, default: Date.now },
      },
    ],
    shareToken: {
      type: String,
      default: null,
      index: true,
    },
    shareTokenExpiry: {
      type: Date,
      default: null,
    },
    isPublic: {
      type: Boolean,
      default: false,
    },

    // ── Organisation ─────────────────────────────
    isStarred: {
      type: Boolean,
      default: false,
    },
    tags: {
      type: [String],
      default: [],
    },

    // ── Trash ─────────────────────────────────────
    isTrashed: {
      type: Boolean,
      default: false,
    },
    trashedAt: {
      type: Date,
      default: null,
    },

    // ── Analytics ─────────────────────────────────
    downloadCount: {
      type: Number,
      default: 0,
    },
    lastAccessedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

// Full-text search index
fileSchema.index({ displayName: "text", originalName: "text", tags: "text" });
fileSchema.index({ owner: 1, folder: 1, isTrashed: 1 });
fileSchema.index({ shareToken: 1 });

// Virtual: effective display name
fileSchema.virtual("name").get(function () {
  return this.displayName || this.originalName;
});

module.exports = mongoose.model("File", fileSchema);
