const express = require("express");
const router = express.Router();
const path = require("path");
const crypto = require("crypto");
const mime = require("mime-types");
const s3 = require("../config/s3");
const File = require("../models/File");
const User = require("../models/User");
const { protect } = require("../middleware/auth");
const upload = require("../middleware/upload");

// ── Helpers ───────────────────────────────────────
const getS3Key = (userId, originalName) => {
  const ext = path.extname(originalName);
  const uid = crypto.randomBytes(12).toString("hex");
  return `uploads/${userId}/${uid}${ext}`;
};

const getSignedUrl = (key, disposition = "attachment", filename = "") =>
  s3.getSignedUrl("getObject", {
    Bucket: process.env.AWS_BUCKET_NAME,
    Key: key,
    Expires: 3600,
    ResponseContentDisposition: `${disposition}; filename="${encodeURIComponent(filename)}"`,
  });

// ─────────────────────────────────────────────────
// PROTECTED ROUTES  (require JWT)
// ─────────────────────────────────────────────────
router.use(protect);

// ── POST /api/files/upload ────────────────────────
router.post("/upload", upload.array("files", 20), async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const folder = req.body.folder || null;
    const uploadedFiles = [];

    for (const file of req.files) {
      // Check storage quota
      if (!user.hasStorageFor(file.size)) {
        return res.status(413).json({
          success: false,
          message: "Storage quota exceeded. Please free up some space.",
        });
      }

      const s3Key = getS3Key(user._id, file.originalname);

      const s3Params = {
        Bucket: process.env.AWS_BUCKET_NAME,
        Key: s3Key,
        Body: file.buffer,
        ContentType: file.mimetype,
      };

      const s3Data = await s3.upload(s3Params).promise();

      const ext = path.extname(file.originalname).replace(".", "").toLowerCase();

      const newFile = await File.create({
        originalName: file.originalname,
        displayName: file.originalname,
        mimeType: file.mimetype,
        extension: ext,
        fileSize: file.size,
        s3Key,
        fileUrl: s3Data.Location,
        owner: user._id,
        folder: folder || null,
      });

      user.storageUsed += file.size;
      uploadedFiles.push(newFile);
    }

    await user.save({ validateBeforeSave: false });

    res.status(201).json({ success: true, files: uploadedFiles });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files  – list files ──────────────────
router.get("/", async (req, res, next) => {
  try {
    const { folder = null, sort = "createdAt", order = "desc", search, starred, trashed } = req.query;
    const userId = req.user._id;

    const query = { owner: userId };

    // Trash view
    if (trashed === "true") {
      query.isTrashed = true;
    } else {
      query.isTrashed = false;
      query.folder = folder || null;
    }

    if (starred === "true") query.isStarred = true;

    if (search) {
      query.$text = { $search: search };
      // fallback to regex if text index not yet built
      delete query.$text;
      query.$or = [
        { displayName: { $regex: search, $options: "i" } },
        { originalName: { $regex: search, $options: "i" } },
        { tags: { $regex: search, $options: "i" } },
      ];
    }

    const sortObj = {};
    sortObj[sort] = order === "asc" ? 1 : -1;

    const files = await File.find(query).sort(sortObj).lean();

    res.json({ success: true, files });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/shared-with-me ─────────────────
router.get("/shared-with-me", async (req, res, next) => {
  try {
    const files = await File.find({
      "sharedWith.user": req.user._id,
      isTrashed: false,
    })
      .populate("owner", "name email")
      .lean();
    res.json({ success: true, files });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/recent ─────────────────────────
router.get("/recent", async (req, res, next) => {
  try {
    const files = await File.find({ owner: req.user._id, isTrashed: false })
      .sort({ lastAccessedAt: -1 })
      .limit(20)
      .lean();
    res.json({ success: true, files });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/storage-stats ──────────────────
router.get("/storage-stats", async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    const fileCount = await File.countDocuments({ owner: req.user._id, isTrashed: false });

    // Break down by mime category
    const breakdown = await File.aggregate([
      { $match: { owner: req.user._id, isTrashed: false } },
      {
        $group: {
          _id: {
            $switch: {
              branches: [
                { case: { $regexMatch: { input: "$mimeType", regex: /^image\// } }, then: "Images" },
                { case: { $regexMatch: { input: "$mimeType", regex: /^video\// } }, then: "Videos" },
                { case: { $regexMatch: { input: "$mimeType", regex: /^audio\// } }, then: "Audio" },
                { case: { $regexMatch: { input: "$mimeType", regex: /pdf/ } }, then: "PDFs" },
                { case: { $regexMatch: { input: "$mimeType", regex: /zip|rar|7z|tar|gz/ } }, then: "Archives" },
              ],
              default: "Other",
            },
          },
          size: { $sum: "$fileSize" },
          count: { $sum: 1 },
        },
      },
    ]);

    res.json({
      success: true,
      stats: {
        storageUsed: user.storageUsed,
        storageLimit: user.storageLimit,
        storagePct: user.storagePct(),
        fileCount,
        breakdown,
      },
    });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /api/files/:id/rename ───────────────────
router.patch("/:id/rename", async (req, res, next) => {
  try {
    const { name } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: "Name cannot be empty." });
    }

    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.displayName = name.trim();
    await file.save();
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /api/files/:id/move ─────────────────────
router.patch("/:id/move", async (req, res, next) => {
  try {
    const { folder } = req.body; // null = root
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.folder = folder || null;
    await file.save();
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /api/files/:id/star ─────────────────────
router.patch("/:id/star", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.isStarred = !file.isStarred;
    await file.save();
    res.json({ success: true, isStarred: file.isStarred });
  } catch (err) {
    next(err);
  }
});

// ── PATCH /api/files/:id/tags ─────────────────────
router.patch("/:id/tags", async (req, res, next) => {
  try {
    const { tags } = req.body; // array of strings
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.tags = Array.isArray(tags) ? tags.slice(0, 10) : [];
    await file.save();
    res.json({ success: true, file });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/files/:id/share-user ───────────────
router.post("/:id/share-user", async (req, res, next) => {
  try {
    const { email, permission = "view" } = req.body;
    if (!email) return res.status(400).json({ success: false, message: "Email is required." });

    const targetUser = await User.findOne({ email: email.toLowerCase() });
    if (!targetUser) return res.status(404).json({ success: false, message: "No user with that email." });

    if (targetUser._id.equals(req.user._id)) {
      return res.status(400).json({ success: false, message: "You cannot share a file with yourself." });
    }

    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    // Remove existing share for this user, then add fresh
    file.sharedWith = file.sharedWith.filter((s) => !s.user.equals(targetUser._id));
    file.sharedWith.push({ user: targetUser._id, permission });
    await file.save();

    res.json({ success: true, message: `File shared with ${email}.` });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /api/files/:id/share-user/:userId ─────
router.delete("/:id/share-user/:uid", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.sharedWith = file.sharedWith.filter((s) => s.user.toString() !== req.params.uid);
    await file.save();
    res.json({ success: true, message: "Access revoked." });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/files/:id/share-link ───────────────
router.post("/:id/share-link", async (req, res, next) => {
  try {
    const { expiryHours } = req.body; // optional
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    const token = crypto.randomBytes(20).toString("hex");
    file.shareToken = token;
    file.isPublic = true;
    if (expiryHours) {
      file.shareTokenExpiry = new Date(Date.now() + expiryHours * 3600 * 1000);
    } else {
      file.shareTokenExpiry = null;
    }
    await file.save();

    const link = `${req.protocol}://${req.get("host")}/api/files/public/${token}`;
    res.json({ success: true, link, token });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /api/files/:id/share-link ─────────────
router.delete("/:id/share-link", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.shareToken = null;
    file.isPublic = false;
    file.shareTokenExpiry = null;
    await file.save();
    res.json({ success: true, message: "Share link revoked." });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/:id/download ───────────────────
router.get("/:id/download", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.downloadCount += 1;
    file.lastAccessedAt = new Date();
    await file.save();

    const url = getSignedUrl(file.s3Key, "attachment", file.displayName || file.originalName);
    res.json({ success: true, url });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/:id/preview ────────────────────
router.get("/:id/preview", async (req, res, next) => {
  try {
    const file = await File.findOne({
      _id: req.params.id,
      $or: [
        { owner: req.user._id },
        { "sharedWith.user": req.user._id },
      ],
    });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    file.lastAccessedAt = new Date();
    await file.save();

    const url = getSignedUrl(file.s3Key, "inline", file.displayName || file.originalName);
    res.json({ success: true, url, file });
  } catch (err) {
    next(err);
  }
});

// ── DELETE /api/files/:id  – move to trash ────────
router.delete("/:id", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id });
    if (!file) return res.status(404).json({ success: false, message: "File not found." });

    if (file.isTrashed) {
      // Permanent delete
      await s3.deleteObject({ Bucket: process.env.AWS_BUCKET_NAME, Key: file.s3Key }).promise();
      await User.findByIdAndUpdate(req.user._id, { $inc: { storageUsed: -file.fileSize } });
      await File.findByIdAndDelete(file._id);
      return res.json({ success: true, message: "File permanently deleted." });
    }

    file.isTrashed = true;
    file.trashedAt = new Date();
    await file.save();
    res.json({ success: true, message: "File moved to trash." });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/files/:id/restore ───────────────────
router.post("/:id/restore", async (req, res, next) => {
  try {
    const file = await File.findOne({ _id: req.params.id, owner: req.user._id, isTrashed: true });
    if (!file) return res.status(404).json({ success: false, message: "File not found in trash." });

    file.isTrashed = false;
    file.trashedAt = null;
    file.folder = null; // restore to root (original folder may be trashed)
    await file.save();
    res.json({ success: true, message: "File restored.", file });
  } catch (err) {
    next(err);
  }
});

// ─────────────────────────────────────────────────
// PUBLIC ROUTE  (no auth – share link access)
// ─────────────────────────────────────────────────

// ── GET /api/files/public/:token ─────────────────
router.get("/public/:token", async (req, res, next) => {
  try {
    const file = await File.findOne({ shareToken: req.params.token, isPublic: true });
    if (!file) return res.status(404).json({ success: false, message: "Invalid or expired link." });

    if (file.shareTokenExpiry && new Date() > file.shareTokenExpiry) {
      return res.status(410).json({ success: false, message: "This share link has expired." });
    }

    file.downloadCount += 1;
    await file.save();

    const url = getSignedUrl(file.s3Key, "attachment", file.displayName || file.originalName);
    res.redirect(url);
  } catch (err) {
    next(err);
  }
});

// ── GET /api/files/public/:token/info ────────────
router.get("/public/:token/info", async (req, res, next) => {
  try {
    const file = await File.findOne({ shareToken: req.params.token, isPublic: true }).populate("owner", "name");
    if (!file) return res.status(404).json({ success: false, message: "Invalid link." });

    if (file.shareTokenExpiry && new Date() > file.shareTokenExpiry) {
      return res.status(410).json({ success: false, message: "Link expired." });
    }

    res.json({
      success: true,
      file: {
        name: file.displayName || file.originalName,
        size: file.fileSize,
        mimeType: file.mimeType,
        owner: file.owner,
        downloadCount: file.downloadCount,
        expiry: file.shareTokenExpiry,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
