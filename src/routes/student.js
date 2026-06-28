const express = require('express');
const router = express.Router();
const multer = require('multer');
const authMiddleware = require('../middleware/auth');
const studentController = require('../controllers/student.controller');

const upload = multer({ storage: multer.memoryStorage() });

// Bind routes to controller with appropriate auth guards
router.get('/', authMiddleware, studentController.getAllStudents);
router.patch('/:id', authMiddleware, studentController.editStudentAdmin);
router.get('/:id/dashboard', authMiddleware, studentController.getStudentDashboard);
router.patch('/:studentId/subjects/:subjectId', authMiddleware, studentController.updateSubjectProgress);
router.get('/:id/recommendations', authMiddleware, studentController.getStudentRecommendations);

router.post('/:studentId/transcripts/upload', authMiddleware, upload.single('file'), studentController.uploadTranscript);
router.get('/:studentId/transcripts/upload-progress', authMiddleware, studentController.getUploadProgress);
router.get('/:studentId/transcripts', authMiddleware, studentController.getTranscriptUploads);
router.get('/admin/transcripts/pending', authMiddleware, studentController.getPendingTranscripts);
router.post('/admin/transcripts/:uploadId/approve', authMiddleware, studentController.approveTranscript);
router.post('/admin/transcripts/:uploadId/reject', authMiddleware, studentController.rejectTranscript);
router.get('/:studentId/transcripts/:uploadId/download', authMiddleware, studentController.downloadTranscript);
router.delete('/:studentId/transcripts/:uploadId', authMiddleware, studentController.deleteTranscript);
router.get('/:studentId/transcript/export', authMiddleware, studentController.exportTranscriptPdf);
router.patch('/:id/profile', authMiddleware, studentController.updateStudentProfile);
router.get('/admin/stats', authMiddleware, studentController.getAdminStats);

module.exports = router;
