const express = require('express');
const router = express.Router();
const prisma = require('../config/db');

// Helper function to validate prerequisites in a study plan
async function validatePrerequisites(studentId, studyPlanId) {
  // 1. Fetch all study plan subjects
  const planSubjects = await prisma.studyPlanSubject.findMany({
    where: { studyPlanId },
    include: { subject: true }
  });

  // 2. Fetch student's actual progress
  const studentSubjects = await prisma.studentSubject.findMany({
    where: { studentId }
  });

  // Map of completed subject IDs
  const completedSubjectIds = new Set(
    studentSubjects
      .filter(s => s.status === 'COMPLETED')
      .map(s => s.subjectId)
  );

  // Map of planned semester numbers for lookup
  const semesterMap = {};
  planSubjects.forEach(ps => {
    semesterMap[ps.subjectId] = ps.semesterNumber;
  });

  // 3. Fetch all prerequisite relations
  const prerequisites = await prisma.subjectPrerequisite.findMany({
    include: {
      subject: true,
      prerequisiteSubject: true
    }
  });

  const warnings = [];

  // 4. Validate each subject's placement
  for (const ps of planSubjects) {
    const subjectId = ps.subjectId;
    const currentSem = ps.semesterNumber;

    // Find all prerequisites for this subject
    const subjectPrereqs = prerequisites.filter(p => p.subjectId === subjectId);

    for (const req of subjectPrereqs) {
      const prereqId = req.prerequisiteSubjectId;
      const prereqCode = req.prerequisiteSubject.code;
      const prereqName = req.prerequisiteSubject.name;

      // If the prerequisite is already completed, it's valid
      if (completedSubjectIds.has(prereqId)) {
        continue;
      }

      // Find where the prerequisite is placed in the study plan
      const prereqSem = semesterMap[prereqId];

      if (!prereqSem) {
        // Prerequisite is not planned and not completed
        warnings.push({
          subjectId,
          subjectCode: ps.subject.code,
          subjectName: ps.subject.name,
          message: `${prereqCode} (${prereqName}) is required before taking ${ps.subject.code} (${ps.subject.name}), but it is not planned or completed.`
        });
      } else if (prereqSem >= currentSem) {
        // Prerequisite is planned for the same or later semester
        warnings.push({
          subjectId,
          subjectCode: ps.subject.code,
          subjectName: ps.subject.name,
          message: `${prereqCode} (${prereqName}) is planned for Semester ${prereqSem}, which must be strictly earlier than ${ps.subject.code} (${ps.subject.name}) in Semester ${currentSem}.`
        });
      }
    }
  }

  return warnings;
}

// @route   GET /api/students/:studentId/study-plans/active
// @desc    Get active study plan, grouped by semester, with prerequisite validation warnings
// @access  Public
router.get('/:studentId/study-plans/active', async (req, res, next) => {
  try {
    const studentId = parseInt(req.params.studentId);

    // Fetch student profile
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: { select: { name: true } },
        program: true
      }
    });

    if (!student) {
      return res.status(404).json({ status: 'fail', message: 'Student not found' });
    }

    // Fetch active study plan
    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId: student.id, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    // Fetch all subjects in the plan
    const planSubjects = await prisma.studyPlanSubject.findMany({
      where: { studyPlanId: studyPlan.id },
      include: { subject: true },
      orderBy: { semesterNumber: 'asc' }
    });

    // Fetch actual subject statuses to display (completed/current)
    const studentSubjects = await prisma.studentSubject.findMany({
      where: { studentId: student.id }
    });

    const progressMap = {};
    studentSubjects.forEach(s => {
      progressMap[s.subjectId] = {
        status: s.status,
        grade: s.grade
      };
    });

    // Validate prerequisites
    const warnings = await validatePrerequisites(student.id, studyPlan.id);

    // Group subjects by Semester 1 to 9
    const semesters = {};
    for (let i = 1; i <= 9; i++) {
      semesters[i] = [];
    }

    planSubjects.forEach(ps => {
      const progress = progressMap[ps.subjectId] || { status: 'PLANNED', grade: null };
      
      semesters[ps.semesterNumber].push({
        id: ps.subject.id,
        code: ps.subject.code,
        name: ps.subject.name,
        creditHours: ps.subject.creditHours,
        status: progress.status,
        grade: progress.grade
      });
    });

    return res.status(200).json({
      status: 'success',
      data: {
        studentName: student.user.name,
        programCode: student.program.code,
        programName: student.program.name,
        studyPlanId: studyPlan.id,
        studyPlanName: studyPlan.name,
        semesters,
        warnings
      }
    });

  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/students/:studentId/study-plans/active/subjects/:subjectId
// @desc    Update a subject's planned semester in the active study plan
// @access  Public
router.patch('/:studentId/study-plans/active/subjects/:subjectId', async (req, res, next) => {
  try {
    const studentId = parseInt(req.params.studentId);
    const subjectId = parseInt(req.params.subjectId);
    const { semesterNumber } = req.body;

    const targetSem = parseInt(semesterNumber);
    if (isNaN(targetSem) || targetSem < 1 || targetSem > 9) {
      return res.status(400).json({ status: 'fail', message: 'Semester number must be between 1 and 9' });
    }

    // Find active study plan
    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    // Find study plan subject record
    let planSubject = await prisma.studyPlanSubject.findFirst({
      where: { studyPlanId: studyPlan.id, subjectId }
    });

    if (!planSubject) {
      return res.status(404).json({ status: 'fail', message: 'Subject not found in study plan' });
    }

    // Update semester number
    await prisma.studyPlanSubject.update({
      where: { id: planSubject.id },
      data: { semesterNumber: targetSem }
    });

    // Run validation and return updated warning list
    const warnings = await validatePrerequisites(studentId, studyPlan.id);

    return res.status(200).json({
      status: 'success',
      message: 'Study plan updated successfully',
      data: {
        warnings
      }
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
