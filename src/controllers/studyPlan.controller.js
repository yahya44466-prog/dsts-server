const prisma = require('../config/db');
const roadmapService = require('../services/roadmap.service');

// Helper function to validate prerequisites in a study plan
async function validatePrerequisites(studentId, studyPlanId) {
  const planSubjects = await prisma.studyPlanSubject.findMany({
    where: { studyPlanId },
    include: { subject: true }
  });

  const studentSubjects = await prisma.studentSubject.findMany({
    where: { studentId }
  });

  const completedSubjectIds = new Set(
    studentSubjects
      .filter(s => s.status === 'COMPLETED')
      .map(s => s.subjectId)
  );

  const semesterMap = {};
  planSubjects.forEach(ps => {
    semesterMap[ps.subjectId] = ps.semesterNumber;
  });

  const prerequisites = await prisma.subjectPrerequisite.findMany({
    include: {
      subject: true,
      prerequisiteSubject: true
    }
  });

  const warnings = [];

  for (const ps of planSubjects) {
    const subjectId = ps.subjectId;
    const currentSem = ps.semesterNumber;
    const subjectPrereqs = prerequisites.filter(p => p.subjectId === subjectId);

    for (const req of subjectPrereqs) {
      const prereqId = req.prerequisiteSubjectId;
      const prereqCode = req.prerequisiteSubject.code;
      const prereqName = req.prerequisiteSubject.name;

      if (completedSubjectIds.has(prereqId)) {
        continue;
      }

      const prereqSem = semesterMap[prereqId];

      if (!prereqSem) {
        warnings.push({
          subjectId,
          subjectCode: ps.subject.code,
          subjectName: ps.subject.name,
          message: `${prereqCode} (${prereqName}) is required before taking ${ps.subject.code} (${ps.subject.name}), but it is not planned or completed.`
        });
      } else if (prereqSem >= currentSem) {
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

// Helper to check if registration period is open
async function checkRegistrationOpen(studentId) {
  const student = await prisma.student.findUnique({
    where: { id: studentId }
  });
  if (student && student.registrationOverride) {
    return true;
  }

  const activeSemester = await prisma.semester.findFirst({
    where: { status: 'ACTIVE' }
  });

  if (!activeSemester || !activeSemester.startDate) {
    return true;
  }

  const twoWeeksMs = 14 * 24 * 60 * 60 * 1000;
  const deadline = new Date(new Date(activeSemester.startDate).getTime() + twoWeeksMs);
  const now = new Date();

  return now <= deadline;
}

// Helper to check if a subject belongs to a locked semester
async function checkSubjectLocked(studentId, subjectId) {
  const record = await prisma.studentSubject.findFirst({
    where: { studentId, subjectId },
    include: { semester: true }
  });
  return !!(record && record.semester && record.semester.isLocked);
}

// Get active study plan
async function getActiveStudyPlan(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);

    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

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

    const isRegistrationOpen = await checkRegistrationOpen(studentId);

    let studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId: student.id, isActive: true }
    });

    if (!studyPlan) {
      studyPlan = await prisma.$transaction(async (tx) => {
        const programSubjects = await tx.programSubject.findMany({
          where: { programId: student.programId }
        });

        const existingStudentSubjects = await tx.studentSubject.findMany({
          where: { studentId: student.id }
        });
        const existingSubjectIds = new Set(existingStudentSubjects.map(s => s.subjectId));

        const newStudentSubjects = programSubjects
          .filter(ps => !existingSubjectIds.has(ps.subjectId))
          .map(ps => ({
            studentId: student.id,
            subjectId: ps.subjectId,
            status: 'PLANNED',
            grade: null
          }));

        if (newStudentSubjects.length > 0) {
          await tx.studentSubject.createMany({
            data: newStudentSubjects
          });
        }

        const newPlan = await tx.studyPlan.create({
          data: {
            studentId: student.id,
            name: 'My Academic Study Plan',
            isActive: true,
            status: 'PENDING'
          }
        });

        const studyPlanSubjectData = programSubjects.map(ps => ({
          studyPlanId: newPlan.id,
          subjectId: ps.subjectId,
          semesterNumber: ps.recommendedSemester
        }));

        await tx.studyPlanSubject.createMany({
          data: studyPlanSubjectData
        });

        return newPlan;
      });
    }

    const planSubjects = await prisma.studyPlanSubject.findMany({
      where: { studyPlanId: studyPlan.id },
      include: { subject: true },
      orderBy: { semesterNumber: 'asc' }
    });

    const studentSubjects = await prisma.studentSubject.findMany({
      where: { studentId: student.id },
      include: { semester: true }
    });

    const progressMap = {};
    studentSubjects.forEach(s => {
      progressMap[s.subjectId] = {
        status: s.status,
        grade: s.grade,
        isLocked: s.semester?.isLocked || false
      };
    });

    const warnings = await validatePrerequisites(student.id, studyPlan.id);

    const semesters = {};
    for (let i = 1; i <= 9; i++) {
      semesters[i] = [];
    }

    planSubjects.forEach(ps => {
      const progress = progressMap[ps.subjectId] || { status: 'PLANNED', grade: null, isLocked: false };
      
      semesters[ps.semesterNumber].push({
        id: ps.subject.id,
        code: ps.subject.code,
        name: ps.subject.name,
        creditHours: ps.subject.creditHours,
        status: progress.status,
        grade: progress.grade,
        isLocked: progress.isLocked || false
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
        status: studyPlan.status,
        advisorFeedback: studyPlan.advisorFeedback,
        semesters,
        warnings,
        isRegistrationOpen
      }
    });
  } catch (error) {
    next(error);
  }
}

// Move a subject to a different semester in the active study plan
async function moveSubject(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const subjectId = parseInt(req.params.subjectId);
    const { semesterNumber } = req.body;

    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const sem = parseInt(semesterNumber);
    if (isNaN(sem) || sem < 1 || sem > 9) {
      return res.status(400).json({ status: 'fail', message: 'Invalid semester number (must be 1-9)' });
    }

    if (req.user.role === 'STUDENT') {
      const isRegistrationOpen = await checkRegistrationOpen(studentId);
      if (!isRegistrationOpen) {
        return res.status(400).json({
          status: 'fail',
          message: 'Subject registration period is closed. Updates are locked.'
        });
      }

      const isLocked = await checkSubjectLocked(studentId, subjectId);
      if (isLocked) {
        return res.status(400).json({
          status: 'fail',
          message: 'This subject is locked in a completed/historical semester and cannot be modified.'
        });
      }
    }

    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    const record = await prisma.studyPlanSubject.findFirst({
      where: { studyPlanId: studyPlan.id, subjectId }
    });

    if (!record) {
      return res.status(404).json({ status: 'fail', message: 'Subject not found in study plan' });
    }

    await prisma.studyPlanSubject.update({
      where: { id: record.id },
      data: { semesterNumber: sem }
    });

    const warnings = await validatePrerequisites(studentId, studyPlan.id);

    return res.status(200).json({
      status: 'success',
      message: 'Subject semester updated successfully',
      data: { warnings }
    });
  } catch (error) {
    next(error);
  }
}

// Update study plan status (Advisor approval)
async function updatePlanStatus(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const { status, advisorFeedback } = req.body;

    const validStatuses = ['PENDING', 'APPROVED', 'REJECTED'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ status: 'fail', message: 'Invalid status value' });
    }

    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    const data = { status };
    if (advisorFeedback !== undefined) {
      data.advisorFeedback = advisorFeedback;
    }

    const updated = await prisma.studyPlan.update({
      where: { id: studyPlan.id },
      data
    });

    return res.status(200).json({
      status: 'success',
      message: 'Study plan status updated successfully',
      data: updated
    });
  } catch (error) {
    next(error);
  }
}

// Add a subject to active study plan
async function addSubject(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const { subjectId, semesterNumber } = req.body;

    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const sem = parseInt(semesterNumber);
    if (isNaN(sem) || sem < 1 || sem > 9) {
      return res.status(400).json({ status: 'fail', message: 'Invalid semester number (must be 1-9)' });
    }

    if (req.user.role === 'STUDENT') {
      const isRegistrationOpen = await checkRegistrationOpen(studentId);
      if (!isRegistrationOpen) {
        return res.status(400).json({
          status: 'fail',
          message: 'Subject registration period is closed. Updates are locked.'
        });
      }
    }

    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    const existing = await prisma.studyPlanSubject.findFirst({
      where: { studyPlanId: studyPlan.id, subjectId }
    });

    if (existing) {
      return res.status(400).json({ status: 'fail', message: 'Subject is already in the study plan' });
    }

    const newRecord = await prisma.studyPlanSubject.create({
      data: {
        studyPlanId: studyPlan.id,
        subjectId,
        semesterNumber: sem
      }
    });

    const warnings = await validatePrerequisites(studentId, studyPlan.id);

    return res.status(200).json({
      status: 'success',
      message: 'Subject added to study plan successfully',
      data: { ...newRecord, warnings }
    });
  } catch (error) {
    next(error);
  }
}

// Delete a subject from active study plan
async function deleteSubject(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const subjectId = parseInt(req.params.subjectId);

    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    if (req.user.role === 'STUDENT') {
      const isRegistrationOpen = await checkRegistrationOpen(studentId);
      if (!isRegistrationOpen) {
        return res.status(400).json({
          status: 'fail',
          message: 'Subject registration period is closed. Updates are locked.'
        });
      }

      const isLocked = await checkSubjectLocked(studentId, subjectId);
      if (isLocked) {
        return res.status(400).json({
          status: 'fail',
          message: 'This subject is locked in a completed/historical semester and cannot be removed.'
        });
      }
    }

    const studyPlan = await prisma.studyPlan.findFirst({
      where: { studentId, isActive: true }
    });

    if (!studyPlan) {
      return res.status(404).json({ status: 'fail', message: 'Active study plan not found' });
    }

    const record = await prisma.studyPlanSubject.findFirst({
      where: { studyPlanId: studyPlan.id, subjectId }
    });

    if (!record) {
      return res.status(404).json({ status: 'fail', message: 'Subject not found in study plan' });
    }

    await prisma.studyPlanSubject.delete({
      where: { id: record.id }
    });

    const warnings = await validatePrerequisites(studentId, studyPlan.id);

    return res.status(200).json({
      status: 'success',
      message: 'Subject removed from study plan successfully',
      data: { warnings }
    });
  } catch (error) {
    next(error);
  }
}

// Generate fresh study plan recommendation
async function generatePlan(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);

    // BOLA: Students may only generate their own study plan
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const plan = await roadmapService.generateStudyPlan(studentId);
    return res.status(200).json({
      status: 'success',
      message: 'Study plan generated successfully',
      data: plan
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getActiveStudyPlan,
  moveSubject,
  updatePlanStatus,
  addSubject,
  deleteSubject,
  generatePlan
};
