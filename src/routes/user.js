const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');

// Helper to generate unique student number
const generateStudentNumber = async () => {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  
  let isUnique = false;
  let studentNumber = '';
  
  while (!isUnique) {
    const randomPart = Math.floor(1000 + Math.random() * 9000).toString();
    studentNumber = `BIT-${year}${month}-${randomPart}`;
    
    const existing = await prisma.student.findUnique({
      where: { studentNumber }
    });
    if (!existing) {
      isUnique = true;
    }
  }
  return studentNumber;
};

// @route   GET /api/users
// @desc    Get all users list with role details
// @access  Private (Admin)
router.get('/', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const users = await prisma.user.findMany({
      include: {
        student: {
          include: {
            program: true,
            subjects: {
              include: { subject: true }
            }
          }
        },
        advisor: true
      },
      orderBy: {
        name: 'asc'
      }
    });

    const gradePointsScale = {
      'A': 4.00, 'A-': 3.67, 'B+': 3.33, 'B': 3.00, 'B-': 2.67,
      'C+': 2.33, 'C': 2.00, 'D': 1.00, 'F': 0.00
    };

    // Enrich users list with cgpa and progress for students
    const usersData = users.map(user => {
      let studentDetails = null;

      if (user.role === 'STUDENT' && user.student) {
        let earnedCredits = 0;
        let totalGradeWeightedPoints = 0;
        let totalCompletedCreditsForGpa = 0;

        user.student.subjects.forEach(record => {
          if (record.status === 'COMPLETED') {
            earnedCredits += record.subject.creditHours;
            const gradePoint = gradePointsScale[record.grade];
            if (gradePoint !== undefined) {
              totalGradeWeightedPoints += (gradePoint * record.subject.creditHours);
              totalCompletedCreditsForGpa += record.subject.creditHours;
            }
          }
        });

        const totalCredits = user.student.program?.totalCredits || 120;
        const progressPercent = Math.round((earnedCredits / totalCredits) * 100);
        const cgpa = totalCompletedCreditsForGpa > 0
          ? parseFloat((totalGradeWeightedPoints / totalCompletedCreditsForGpa).toFixed(2))
          : 0.00;

        studentDetails = {
          id: user.student.id,
          studentNumber: user.student.studentNumber,
          currentSemester: user.student.currentSemester,
          status: user.student.status,
          programId: user.student.programId,
          programCode: user.student.program?.code || 'N/A',
          programName: user.student.program?.name || 'N/A',
          totalCredits,
          earnedCredits,
          progressPercent,
          cgpa
        };
      }

      return {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt,
        student: studentDetails,
        advisor: user.role === 'ADVISOR' && user.advisor ? {
          id: user.advisor.id,
          department: user.advisor.department
        } : null
      };
    });

    return res.status(200).json({
      status: 'success',
      data: usersData
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/users
// @desc    Create a user (Student, Advisor, or Admin)
// @access  Private (Admin)
router.post('/', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const { 
      name, email, password, role, 
      studentNumber, programId, department,
      registrationOverride
    } = req.body;

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide name, email, password, and role.'
      });
    }

    // Check if email already in use
    const existing = await prisma.user.findUnique({
      where: { email }
    });

    if (existing) {
      return res.status(400).json({
        status: 'fail',
        message: 'Email address is already in use.'
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    // Create user and profile in transaction
    const result = await prisma.$transaction(async (tx) => {
      // 1. Create User
      const user = await tx.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role
        }
      });

      // 2. Role-specific profiles
      if (role === 'STUDENT') {
        const progId = parseInt(programId) || 1;
        
        let stNumber = studentNumber;
        if (!stNumber || !stNumber.trim()) {
          stNumber = await generateStudentNumber();
        } else {
          const dupMatric = await tx.student.findUnique({
            where: { studentNumber: stNumber.trim() }
          });
          if (dupMatric) {
            throw new Error('Matric number is already in use.');
          }
        }

        const student = await tx.student.create({
          data: {
            userId: user.id,
            studentNumber: stNumber.trim(),
            currentSemester: 1,
            status: 'ACTIVE',
            programId: progId,
            registrationOverride: registrationOverride || false
          }
        });

        // Automatically assign the student to the first advisor in the database (if one exists)
        const firstAdvisor = await tx.advisor.findFirst();
        if (firstAdvisor) {
          await tx.advisorStudent.create({
            data: {
              advisorId: firstAdvisor.id,
              studentId: student.id
            }
          });
        }

        // Seed initial StudentSubject and StudyPlan
        const programSubjects = await tx.programSubject.findMany({
          where: { programId: progId }
        });

        const studentSubjectData = programSubjects.map(ps => ({
          studentId: student.id,
          subjectId: ps.subjectId,
          status: 'PLANNED',
          grade: null
        }));

        await tx.studentSubject.createMany({
          data: studentSubjectData
        });

        const studyPlan = await tx.studyPlan.create({
          data: {
            studentId: student.id,
            name: 'My Academic Study Plan',
            isActive: true
          }
        });

        const studyPlanSubjectData = programSubjects.map(ps => ({
          studyPlanId: studyPlan.id,
          subjectId: ps.subjectId,
          semesterNumber: ps.recommendedSemester
        }));

        await tx.studyPlanSubject.createMany({
          data: studyPlanSubjectData
        });

        return { user, profileId: student.id };
      } else if (role === 'ADVISOR') {
        const advisor = await tx.advisor.create({
          data: {
            userId: user.id,
            department: department || 'Information Technology'
          }
        });
        return { user, profileId: advisor.id };
      }

      return { user, profileId: null };
    });

    return res.status(201).json({
      status: 'success',
      message: 'User created successfully.',
      data: result
    });

  } catch (error) {
    if (error.message === 'Matric number is already in use.') {
      return res.status(400).json({
        status: 'fail',
        message: error.message
      });
    }
    next(error);
  }
});

// @route   PATCH /api/users/:id
// @desc    Update user and role profile details
// @access  Private (Admin)
router.patch('/:id', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id);
    const { 
      name, email, password, role, 
      studentNumber, currentSemester, status, programId, department,
      registrationOverride
    } = req.body;

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { student: true, advisor: true }
    });

    if (!user) {
      return res.status(404).json({
        status: 'fail',
        message: 'User not found.'
      });
    }

    // Email check
    if (email && email.trim() !== user.email) {
      const dupEmail = await prisma.user.findFirst({
        where: {
          email: email.trim(),
          NOT: { id: userId }
        }
      });
      if (dupEmail) {
        return res.status(400).json({
          status: 'fail',
          message: 'Email address is already in use.'
        });
      }
    }

    const userUpdateData = {};
    if (name) userUpdateData.name = name.trim();
    if (email) userUpdateData.email = email.trim();
    if (password && password.trim()) {
      userUpdateData.password = await bcrypt.hash(password.trim(), 10);
    }
    if (role && role !== user.role) {
      userUpdateData.role = role;
    }

    await prisma.$transaction(async (tx) => {
      // 1. Update User basic info
      await tx.user.update({
        where: { id: userId },
        data: userUpdateData
      });

      const currentRole = role || user.role;

      // 2. Profile changes
      if (currentRole === 'STUDENT') {
        // Ensure student profile exists, else create it
        let student = await tx.student.findUnique({ where: { userId } });
        const progId = parseInt(programId) || 1;
        const sem = parseInt(currentSemester) || 1;

        if (student) {
          const studentUpdateData = {
            currentSemester: sem,
            status: status || student.status,
            programId: progId,
            registrationOverride: registrationOverride !== undefined ? registrationOverride : undefined
          };

          if (studentNumber && studentNumber.trim() !== student.studentNumber) {
            const dupMatric = await tx.student.findFirst({
              where: {
                studentNumber: studentNumber.trim(),
                NOT: { id: student.id }
              }
            });
            if (dupMatric) {
              throw new Error('Matric number is already in use.');
            }
            studentUpdateData.studentNumber = studentNumber.trim();
          }

          // If program changed, we may need to sync curriculum subjects
          if (progId !== student.programId) {
            // Delete old PLANNED subjects
            await tx.studentSubject.deleteMany({
              where: { studentId: student.id, status: 'PLANNED' }
            });
            // Delete old StudyPlan subjects
            const activePlan = await tx.studyPlan.findFirst({
              where: { studentId: student.id, isActive: true }
            });
            if (activePlan) {
              await tx.studyPlanSubject.deleteMany({
                where: { studyPlanId: activePlan.id }
              });
            }

            // Load and seed new program subjects
            const programSubjects = await tx.programSubject.findMany({
              where: { programId: progId }
            });

            for (const ps of programSubjects) {
              // Add student subject if not already present
              const hasSub = await tx.studentSubject.findFirst({
                where: { studentId: student.id, subjectId: ps.subjectId }
              });
              if (!hasSub) {
                await tx.studentSubject.create({
                  data: {
                    studentId: student.id,
                    subjectId: ps.subjectId,
                    status: 'PLANNED'
                  }
                });
              }

              // Add study plan subject
              if (activePlan) {
                await tx.studyPlanSubject.create({
                  data: {
                    studyPlanId: activePlan.id,
                    subjectId: ps.subjectId,
                    semesterNumber: ps.recommendedSemester
                  }
                });
              }
            }
          }

          await tx.student.update({
            where: { id: student.id },
            data: studentUpdateData
          });
        } else {
          // Student profile did not exist, create it (convert from another role)
          let stNumber = studentNumber;
          if (!stNumber || !stNumber.trim()) {
            stNumber = await generateStudentNumber();
          }

          const newStudent = await tx.student.create({
            data: {
              userId,
              studentNumber: stNumber.trim(),
              currentSemester: sem,
              status: status || 'ACTIVE',
              programId: progId,
              registrationOverride: registrationOverride || false
            }
          });

          // Seed subjects
          const programSubjects = await tx.programSubject.findMany({
            where: { programId: progId }
          });

          await tx.studentSubject.createMany({
            data: programSubjects.map(ps => ({
              studentId: newStudent.id,
              subjectId: ps.subjectId,
              status: 'PLANNED'
            }))
          });

          const studyPlan = await tx.studyPlan.create({
            data: {
              studentId: newStudent.id,
              name: 'My Academic Study Plan',
              isActive: true
            }
          });

          await tx.studyPlanSubject.createMany({
            data: programSubjects.map(ps => ({
              studyPlanId: studyPlan.id,
              subjectId: ps.subjectId,
              semesterNumber: ps.recommendedSemester
            }))
          });
        }

        // Clean up Advisor profile if they used to be one
        await tx.advisorStudent.deleteMany({
          where: { advisor: { userId } }
        });
        await tx.advisor.deleteMany({ where: { userId } });

      } else if (currentRole === 'ADVISOR') {
        let advisor = await tx.advisor.findUnique({ where: { userId } });
        if (advisor) {
          await tx.advisor.update({
            where: { id: advisor.id },
            data: { department: department || advisor.department }
          });
        } else {
          await tx.advisor.create({
            data: {
              userId,
              department: department || 'Information Technology'
            }
          });
        }

        // Clean up Student profile if they used to be one
        const student = await tx.student.findUnique({ where: { userId } });
        if (student) {
          await tx.advisorStudent.deleteMany({ where: { studentId: student.id } });
          await tx.studentSubject.deleteMany({ where: { studentId: student.id } });
          await tx.studyPlanSubject.deleteMany({
            where: { studyPlan: { studentId: student.id } }
          });
          await tx.studyPlan.deleteMany({ where: { studentId: student.id } });
          await tx.student.delete({ where: { id: student.id } });
        }
      } else {
        // If changed to ADMIN, cleanup both STUDENT and ADVISOR profiles if they exist
        const student = await tx.student.findUnique({ where: { userId } });
        if (student) {
          await tx.advisorStudent.deleteMany({ where: { studentId: student.id } });
          await tx.studentSubject.deleteMany({ where: { studentId: student.id } });
          await tx.studyPlanSubject.deleteMany({
            where: { studyPlan: { studentId: student.id } }
          });
          await tx.studyPlan.deleteMany({ where: { studentId: student.id } });
          await tx.student.delete({ where: { id: student.id } });
        }

        await tx.advisorStudent.deleteMany({
          where: { advisor: { userId } }
        });
        await tx.advisor.deleteMany({ where: { userId } });
      }
    });

    return res.status(200).json({
      status: 'success',
      message: 'User profile updated successfully.'
    });

  } catch (error) {
    if (error.message === 'Matric number is already in use.') {
      return res.status(400).json({
        status: 'fail',
        message: error.message
      });
    }
    next(error);
  }
});

// @route   DELETE /api/users/:id
// @desc    Delete user and cascade delete profiles/junctions
// @access  Private (Admin)
router.delete('/:id', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const userId = parseInt(req.params.id);

    // Prevent self-deletion
    if (req.user && req.user.id === userId) {
      return res.status(400).json({
        status: 'fail',
        message: 'Security warning: You cannot delete your own active administrator account!'
      });
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: { student: true, advisor: true }
    });

    if (!user) {
      return res.status(404).json({
        status: 'fail',
        message: 'User not found.'
      });
    }

    await prisma.$transaction(async (tx) => {
      // 1. If user is student, clean student-dependent records
      if (user.student) {
        const studentId = user.student.id;
        
        await tx.advisorStudent.deleteMany({ where: { studentId } });
        await tx.studentSubject.deleteMany({ where: { studentId } });
        await tx.studyPlanSubject.deleteMany({
          where: { studyPlan: { studentId } }
        });
        await tx.studyPlan.deleteMany({ where: { studentId } });
        await tx.student.delete({ where: { id: studentId } });
      }

      // 2. If user is advisor, clean advisor assignments
      if (user.advisor) {
        const advisorId = user.advisor.id;
        await tx.advisorStudent.deleteMany({ where: { advisorId } });
        await tx.advisor.delete({ where: { id: advisorId } });
      }

      // 3. Delete base User record
      await tx.user.delete({ where: { id: userId } });
    });

    return res.status(200).json({
      status: 'success',
      message: 'User deleted successfully.'
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
