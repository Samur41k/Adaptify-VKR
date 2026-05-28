const path = require('path');
const fs = require('fs');
const multer = require('multer');

const root = path.join(__dirname, '../../uploads');
const avatarDir = path.join(root, 'avatars');
const submissionDir = path.join(root, 'submissions');
for (const dir of [avatarDir, submissionDir]) fs.mkdirSync(dir, { recursive: true });

function safeName(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  return `${Date.now()}-${Math.round(Math.random() * 1e9)}${ext}`;
}

const avatarStorage = multer.diskStorage({
  destination: avatarDir,
  filename: (req, file, cb) => cb(null, safeName(file))
});

const submissionStorage = multer.diskStorage({
  destination: submissionDir,
  filename: (req, file, cb) => cb(null, safeName(file))
});

function avatarFilter(req, file, cb) {
  if (['image/jpeg', 'image/png'].includes(file.mimetype)) return cb(null, true);
  cb(new Error('Можно загрузить только JPG или PNG аватар.'));
}

function submissionFilter(req, file, cb) {
  const allowed = [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/jpeg',
    'image/png',
    'text/plain',
    'application/zip'
  ];
  if (allowed.includes(file.mimetype)) return cb(null, true);
  cb(new Error('Файл такого типа нельзя загрузить. Разрешены PDF, DOCX, XLSX, JPG, PNG, TXT, ZIP.'));
}

const uploadAvatar = multer({ storage: avatarStorage, fileFilter: avatarFilter, limits: { fileSize: 2 * 1024 * 1024 } });
const uploadSubmission = multer({ storage: submissionStorage, fileFilter: submissionFilter, limits: { fileSize: 10 * 1024 * 1024 } });

module.exports = { uploadAvatar, uploadSubmission };
