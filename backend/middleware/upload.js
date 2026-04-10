const multer = require("multer");

const MAX_MB = parseInt(process.env.MAX_FILE_SIZE_MB) || 500;

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  // Block dangerous executables
  const blocked = [".exe", ".bat", ".sh", ".cmd", ".msi", ".dmg", ".apk"];
  const ext = "." + file.originalname.split(".").pop().toLowerCase();
  if (blocked.includes(ext)) {
    return cb(new Error(`File type ${ext} is not allowed.`), false);
  }
  cb(null, true);
};

const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: MAX_MB * 1024 * 1024 },
});

module.exports = upload;
