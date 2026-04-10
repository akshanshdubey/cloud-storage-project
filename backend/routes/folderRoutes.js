const express = require("express");
const router = express.Router();
const { protect } = require("../middleware/auth");
const Folder = require("../models/Folder");
const File = require("../models/File");

// All folder routes require auth
router.use(protect);

// ── GET /api/folders  – list folders in a parent ──
router.get("/", async (req, res, next) => {
  try {
    const parent = req.query.parent || null;
    const folders = await Folder.find({
      owner: req.user._id,
      parent: parent,
      isTrashed: false,
    }).sort({ name: 1 });
    res.json({ success: true, folders });
  } catch (err) { next(err); }
});

// ── POST /api/folders  – create folder ────────────
router.post("/", async (req, res, next) => {
  try {
    const { name, parent, color } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: "Folder name is required." });
    }

    // Build path string
    let path = "/";
    if (parent) {
      const parentFolder = await Folder.findOne({ _id: parent, owner: req.user._id });
      if (!parentFolder) return res.status(404).json({ success: false, message: "Parent folder not found." });
      path = parentFolder.path + parentFolder.name + "/";
    }

    const folder = await Folder.create({
      name: name.trim(),
      owner: req.user._id,
      parent: parent || null,
      path,
      color: color || "#5F6DF0",
    });
    res.status(201).json({ success: true, folder });
  } catch (err) { next(err); }
});

// ── PATCH /api/folders/:id  – rename or recolor ───
router.patch("/:id", async (req, res, next) => {
  try {
    const folder = await Folder.findOne({ _id: req.params.id, owner: req.user._id });
    if (!folder) return res.status(404).json({ success: false, message: "Folder not found." });

    if (req.body.name) folder.name = req.body.name.trim();
    if (req.body.color) folder.color = req.body.color;
    if (typeof req.body.isStarred === "boolean") folder.isStarred = req.body.isStarred;

    await folder.save();
    res.json({ success: true, folder });
  } catch (err) { next(err); }
});

// ── DELETE /api/folders/:id  – move to trash ──────
router.delete("/:id", async (req, res, next) => {
  try {
    const folder = await Folder.findOne({ _id: req.params.id, owner: req.user._id });
    if (!folder) return res.status(404).json({ success: false, message: "Folder not found." });

    folder.isTrashed = true;
    folder.trashedAt = new Date();
    await folder.save();

    res.json({ success: true, message: "Folder moved to trash." });
  } catch (err) { next(err); }
});

module.exports = router;
