const express = require('express');
const router = express.Router();
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const studyPlanController = require('../controllers/studyPlan.controller');

// Bind routes to controller
router.get('/:studentId/study-plans/active', authMiddleware, studyPlanController.getActiveStudyPlan);
router.patch('/:studentId/study-plans/active/subjects/:subjectId', authMiddleware, studyPlanController.moveSubject);
router.patch('/:studentId/study-plans/active/status', authMiddleware, requireRole(['ADVISOR', 'ADMIN']), studyPlanController.updatePlanStatus);
router.post('/:studentId/study-plans/active/subjects', authMiddleware, studyPlanController.addSubject);
router.delete('/:studentId/study-plans/active/subjects/:subjectId', authMiddleware, studyPlanController.deleteSubject);
router.post('/:studentId/study-plans/generate', authMiddleware, studyPlanController.generatePlan);

module.exports = router;
