const express = require('express');
const router = express.Router();
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

// Helper to check for circular prerequisites
async function checkCircularPrerequisite(subjectId, prereqId) {
  if (subjectId === prereqId) return true;

  const visited = new Set();
  const queue = [prereqId];

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (currentId === subjectId) return true;

    if (visited.has(currentId)) continue;
    visited.add(currentId);

    const prereqs = await prisma.subjectPrerequisite.findMany({
      where: { subjectId: currentId }
    });

    for (const p of prereqs) {
      queue.push(p.prerequisiteSubjectId);
    }
  }
  return false;
}

// @route   GET /api/subjects
// @desc    Get all subjects with their prerequisites and programs
// @access  Public
router.get('/', async (req, res, next) => {
  try {
    const subjects = await prisma.subject.findMany({
      include: {
        prerequisites: {
          include: {
            prerequisiteSubject: true
          }
        },
        programs: {
          include: {
            program: true
          }
        }
      },
      orderBy: {
        code: 'asc'
      }
    });

    return res.status(200).json({
      status: 'success',
      data: subjects
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/subjects
// @desc    Create a new subject
// @access  Private (Admin & Advisor)
router.post('/', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const { code, name, creditHours, description, isActive } = req.body;

    if (!code || !name || creditHours === undefined) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide code, name, and creditHours.'
      });
    }

    // Check if code already exists
    const existingSubject = await prisma.subject.findUnique({
      where: { code }
    });

    if (existingSubject) {
      return res.status(400).json({
        status: 'fail',
        message: `Subject with code ${code} already exists.`
      });
    }

    const newSubject = await prisma.subject.create({
      data: {
        code,
        name,
        creditHours: parseInt(creditHours),
        description,
        isActive: isActive !== undefined ? isActive : true
      }
    });

    try {
      const recipients = await prisma.user.findMany({
        where: { role: { in: ['STUDENT', 'ADVISOR'] } },
        select: { id: true }
      });

      if (recipients.length > 0) {
        const notificationsData = recipients.map(u => ({
          userId: u.id,
          title: 'New Subject Added',
          message: `New Subject: ${code} - ${name} (${creditHours} Credits) has been added to the catalog.`,
          type: 'SUBJECT_ADDED',
          isRead: false
        }));

        await prisma.notification.createMany({
          data: notificationsData
        });
      }
    } catch (notifError) {
      console.error('Failed to send notifications for new subject:', notifError);
    }

    return res.status(201).json({
      status: 'success',
      data: newSubject
    });
  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/subjects/:id
// @desc    Update a subject
// @access  Private (Admin & Advisor)
router.patch('/:id', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const subjectId = parseInt(req.params.id);
    const { code, name, creditHours, description, isActive } = req.body;

    // Check if subject exists
    const subject = await prisma.subject.findUnique({
      where: { id: subjectId }
    });

    if (!subject) {
      return res.status(404).json({
        status: 'fail',
        message: 'Subject not found.'
      });
    }

    if (code && code !== subject.code) {
      const existingCode = await prisma.subject.findUnique({
        where: { code }
      });
      if (existingCode) {
        return res.status(400).json({
          status: 'fail',
          message: `Subject with code ${code} already exists.`
        });
      }
    }

    const updatedSubject = await prisma.subject.update({
      where: { id: subjectId },
      data: {
        code: code || undefined,
        name: name || undefined,
        creditHours: creditHours !== undefined ? parseInt(creditHours) : undefined,
        description: description !== undefined ? description : undefined,
        isActive: isActive !== undefined ? isActive : undefined
      }
    });

    return res.status(200).json({
      status: 'success',
      data: updatedSubject
    });
  } catch (error) {
    next(error);
  }
});

// @route   DELETE /api/subjects/:id
// @desc    Delete a subject and its associations
// @access  Private (Admin & Advisor)
router.delete('/:id', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const subjectId = parseInt(req.params.id);

    const subject = await prisma.subject.findUnique({
      where: { id: subjectId }
    });

    if (!subject) {
      return res.status(404).json({
        status: 'fail',
        message: 'Subject not found.'
      });
    }

    // Transaction to cleanup prerequisites, program subjects, student subjects, and study plan subjects
    await prisma.$transaction([
      prisma.subjectPrerequisite.deleteMany({
        where: {
          OR: [
            { subjectId },
            { prerequisiteSubjectId: subjectId }
          ]
        }
      }),
      prisma.programSubject.deleteMany({
        where: { subjectId }
      }),
      prisma.studyPlanSubject.deleteMany({
        where: { subjectId }
      }),
      prisma.studentSubject.deleteMany({
        where: { subjectId }
      }),
      prisma.subject.delete({
        where: { id: subjectId }
      })
    ]);

    return res.status(200).json({
      status: 'success',
      message: 'Subject deleted successfully.'
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/subjects/:id/prerequisites
// @desc    Add a prerequisite to a subject
// @access  Private (Admin & Advisor)
router.post('/:id/prerequisites', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const subjectId = parseInt(req.params.id);
    const { prerequisiteSubjectId } = req.body;

    const prereqId = parseInt(prerequisiteSubjectId);

    if (isNaN(prereqId)) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide a valid prerequisiteSubjectId.'
      });
    }

    if (subjectId === prereqId) {
      return res.status(400).json({
        status: 'fail',
        message: 'A subject cannot be a prerequisite of itself.'
      });
    }

    // Check if prerequisite subject exists
    const prereqExists = await prisma.subject.findUnique({
      where: { id: prereqId }
    });

    if (!prereqExists) {
      return res.status(404).json({
        status: 'fail',
        message: 'Prerequisite subject not found.'
      });
    }

    // Check circular dependencies
    const isCircular = await checkCircularPrerequisite(subjectId, prereqId);
    if (isCircular) {
      return res.status(400).json({
        status: 'fail',
        message: 'Circular prerequisite detected! Adding this prerequisite would create a loop.'
      });
    }

    // Check if relation already exists
    const existingRel = await prisma.subjectPrerequisite.findUnique({
      where: {
        subjectId_prerequisiteSubjectId: {
          subjectId,
          prerequisiteSubjectId: prereqId
        }
      }
    });

    if (existingRel) {
      return res.status(400).json({
        status: 'fail',
        message: 'This prerequisite relationship already exists.'
      });
    }

    const newPrereq = await prisma.subjectPrerequisite.create({
      data: {
        subjectId,
        prerequisiteSubjectId: prereqId
      },
      include: {
        prerequisiteSubject: true
      }
    });

    return res.status(201).json({
      status: 'success',
      data: newPrereq
    });
  } catch (error) {
    next(error);
  }
});

// @route   DELETE /api/subjects/:id/prerequisites/:prereqId
// @desc    Remove a prerequisite from a subject
// @access  Private (Admin & Advisor)
router.delete('/:id/prerequisites/:prereqId', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const subjectId = parseInt(req.params.id);
    const prereqId = parseInt(req.params.prereqId);

    const rel = await prisma.subjectPrerequisite.findUnique({
      where: {
        subjectId_prerequisiteSubjectId: {
          subjectId,
          prerequisiteSubjectId: prereqId
        }
      }
    });

    if (!rel) {
      return res.status(404).json({
        status: 'fail',
        message: 'Prerequisite relationship not found.'
      });
    }

    await prisma.subjectPrerequisite.delete({
      where: {
        subjectId_prerequisiteSubjectId: {
          subjectId,
          prerequisiteSubjectId: prereqId
        }
      }
    });

    return res.status(200).json({
      status: 'success',
      message: 'Prerequisite removed successfully.'
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
