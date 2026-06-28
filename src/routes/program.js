const express = require('express');
const router = express.Router();
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

// @route   GET /api/programs
// @desc    Get all programs
// @access  Public
router.get('/', async (req, res, next) => {
  try {
    const programs = await prisma.program.findMany({
      orderBy: { name: 'asc' }
    });
    return res.status(200).json({
      status: 'success',
      data: programs
    });
  } catch (error) {
    next(error);
  }
});

// @route   GET /api/programs/:id/subjects
// @desc    Get subjects linked to a program
// @access  Public
router.get('/:id/subjects', async (req, res, next) => {
  try {
    const programId = parseInt(req.params.id);

    const programSubjects = await prisma.programSubject.findMany({
      where: { programId },
      include: {
        subject: {
          include: {
            prerequisites: {
              include: {
                prerequisiteSubject: true
              }
            }
          }
        }
      },
      orderBy: {
        recommendedSemester: 'asc'
      }
    });

    return res.status(200).json({
      status: 'success',
      data: programSubjects
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/programs/:id/subjects
// @desc    Link a subject to a program and propagate to students
// @access  Private (Admin & Advisor)
router.post('/:id/subjects', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const programId = parseInt(req.params.id);
    const { subjectId, recommendedSemester, isElective } = req.body;

    const subId = parseInt(subjectId);
    const recSem = parseInt(recommendedSemester);

    if (isNaN(subId) || isNaN(recSem)) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide valid subjectId and recommendedSemester.'
      });
    }

    // Check if program exists
    const program = await prisma.program.findUnique({
      where: { id: programId }
    });

    if (!program) {
      return res.status(404).json({
        status: 'fail',
        message: 'Program not found.'
      });
    }

    // Check if subject exists
    const subject = await prisma.subject.findUnique({
      where: { id: subId }
    });

    if (!subject) {
      return res.status(404).json({
        status: 'fail',
        message: 'Subject not found.'
      });
    }

    // Check if already linked
    const existingLink = await prisma.programSubject.findUnique({
      where: {
        programId_subjectId: {
          programId,
          subjectId: subId
        }
      }
    });

    if (existingLink) {
      return res.status(400).json({
        status: 'fail',
        message: 'This subject is already linked to the program.'
      });
    }

    // Link subject to program
    const newLink = await prisma.programSubject.create({
      data: {
        programId,
        subjectId: subId,
        recommendedSemester: recSem,
        isElective: isElective || false
      },
      include: {
        subject: true
      }
    });

    // Propagate to all students enrolled in this program
    const students = await prisma.student.findMany({
      where: { programId }
    });

    for (const student of students) {
      // 1. Add to StudentSubject as PLANNED if not exists
      const hasSubject = await prisma.studentSubject.findFirst({
        where: { studentId: student.id, subjectId: subId }
      });

      if (!hasSubject) {
        await prisma.studentSubject.create({
          data: {
            studentId: student.id,
            subjectId: subId,
            status: 'PLANNED'
          }
        });
      }

      // 2. Add to active StudyPlan if exists
      const activePlan = await prisma.studyPlan.findFirst({
        where: { studentId: student.id, isActive: true }
      });

      if (activePlan) {
        const hasPlanSubject = await prisma.studyPlanSubject.findFirst({
          where: { studyPlanId: activePlan.id, subjectId: subId }
        });

        if (!hasPlanSubject) {
          await prisma.studyPlanSubject.create({
            data: {
              studyPlanId: activePlan.id,
              subjectId: subId,
              semesterNumber: recSem
            }
          });
        }
      }
    }

    return res.status(201).json({
      status: 'success',
      data: newLink
    });
  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/programs/:id/subjects/:subjectId
// @desc    Update program subject details (recSem, isElective)
// @access  Private (Admin & Advisor)
router.patch('/:id/subjects/:subjectId', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const programId = parseInt(req.params.id);
    const subjectId = parseInt(req.params.subjectId);
    const { recommendedSemester, isElective } = req.body;

    const link = await prisma.programSubject.findUnique({
      where: {
        programId_subjectId: {
          programId,
          subjectId
        }
      }
    });

    if (!link) {
      return res.status(404).json({
        status: 'fail',
        message: 'Subject is not linked to this program.'
      });
    }

    const updatedLink = await prisma.programSubject.update({
      where: {
        programId_subjectId: {
          programId,
          subjectId
        }
      },
      data: {
        recommendedSemester: recommendedSemester !== undefined ? parseInt(recommendedSemester) : undefined,
        isElective: isElective !== undefined ? isElective : undefined
      },
      include: {
        subject: true
      }
    });

    return res.status(200).json({
      status: 'success',
      data: updatedLink
    });
  } catch (error) {
    next(error);
  }
});

// @route   DELETE /api/programs/:id/subjects/:subjectId
// @desc    Unlink a subject from a program and cleanup student plans
// @access  Private (Admin & Advisor)
router.delete('/:id/subjects/:subjectId', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const programId = parseInt(req.params.id);
    const subjectId = parseInt(req.params.subjectId);

    const link = await prisma.programSubject.findUnique({
      where: {
        programId_subjectId: {
          programId,
          subjectId
        }
      }
    });

    if (!link) {
      return res.status(404).json({
        status: 'fail',
        message: 'Subject is not linked to this program.'
      });
    }

    // Unlink subject from program
    await prisma.programSubject.delete({
      where: {
        programId_subjectId: {
          programId,
          subjectId
        }
      }
    });

    // Cleanup for students who haven't completed or are currently taking this course
    const students = await prisma.student.findMany({
      where: { programId }
    });

    for (const student of students) {
      // Find active plan
      const activePlan = await prisma.studyPlan.findFirst({
        where: { studentId: student.id, isActive: true }
      });

      if (activePlan) {
        // Remove from study plan
        await prisma.studyPlanSubject.deleteMany({
          where: {
            studyPlanId: activePlan.id,
            subjectId
          }
        });
      }

      // Remove from StudentSubject only if it is PLANNED (meaning not started yet)
      await prisma.studentSubject.deleteMany({
        where: {
          studentId: student.id,
          subjectId,
          status: 'PLANNED'
        }
      });
    }

    return res.status(200).json({
      status: 'success',
      message: 'Subject successfully unlinked from program and removed from pending student plans.'
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
