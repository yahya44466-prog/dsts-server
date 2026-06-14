const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const prisma = require('../config/db');

// @route   GET /api/students
// @desc    Get all students list with academic summary
// @access  Public (for admin panel)
router.get('/', async (req, res, next) => {
  try {
    const students = await prisma.student.findMany({
      include: {
        user: {
          select: { name: true, email: true }
        },
        program: true,
        subjects: {
          include: {
            subject: true
          }
        }
      }
    });

    const gradePointsScale = {
      'A': 4.00, 'A-': 3.67, 'B+': 3.33, 'B': 3.00, 'B-': 2.67,
      'C+': 2.33, 'C': 2.00, 'D': 1.00, 'F': 0.00
    };

    const studentData = students.map(student => {
      let earnedCredits = 0;
      let totalGradeWeightedPoints = 0;
      let totalCompletedCreditsForGpa = 0;

      student.subjects.forEach(record => {
        if (record.status === 'COMPLETED') {
          earnedCredits += record.subject.creditHours;
          const gradePoint = gradePointsScale[record.grade];
          if (gradePoint !== undefined) {
            totalGradeWeightedPoints += (gradePoint * record.subject.creditHours);
            totalCompletedCreditsForGpa += record.subject.creditHours;
          }
        }
      });

      const totalCredits = student.program?.totalCredits || 120;
      const progressPercent = Math.round((earnedCredits / totalCredits) * 100);

      const cgpa = totalCompletedCreditsForGpa > 0
        ? parseFloat((totalGradeWeightedPoints / totalCompletedCreditsForGpa).toFixed(2))
        : 0.00;

      return {
        id: student.id,
        studentNumber: student.studentNumber,
        currentSemester: student.currentSemester,
        status: student.status,
        name: student.user.name,
        email: student.user.email,
        programName: student.program?.name || 'N/A',
        programCode: student.program?.code || 'N/A',
        totalCredits,
        earnedCredits,
        progressPercent,
        cgpa
      };
    });

    return res.status(200).json({
      status: 'success',
      data: studentData
    });
  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/students/:id
// @desc    Update student status, semester, name, email, matric number, or password
// @access  Public (Checks auth role/student ownership in client/logic)
router.patch('/:id', async (req, res, next) => {
  try {
    const studentId = parseInt(req.params.id);
    const { status, currentSemester, name, email, studentNumber, password } = req.body;

    const updateData = {};
    const userUpdateData = {};
    
    // Validate and prepare Student fields
    if (status) {
      const validStatuses = ['ACTIVE', 'GRADUATED', 'INACTIVE'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({
          status: 'fail',
          message: 'Invalid student status value'
        });
      }
      updateData.status = status;
    }

    if (currentSemester !== undefined) {
      const sem = parseInt(currentSemester);
      if (isNaN(sem) || sem < 1 || sem > 9) {
        return res.status(400).json({
          status: 'fail',
          message: 'Invalid semester number (must be 1-9)'
        });
      }
      updateData.currentSemester = sem;
    }

    if (studentNumber && studentNumber.trim()) {
      // Check if studentNumber unique (excluding current student)
      const existingMatric = await prisma.student.findFirst({
        where: {
          studentNumber: studentNumber.trim(),
          NOT: { id: studentId }
        }
      });
      if (existingMatric) {
        return res.status(400).json({
          status: 'fail',
          message: 'Matric number is already in use by another student.'
        });
      }
      updateData.studentNumber = studentNumber.trim();
    }

    // Validate and prepare User fields
    if (name && name.trim()) {
      userUpdateData.name = name.trim();
    }

    if (email && email.trim()) {
      // Check email uniqueness (excluding current student's user)
      const studentObj = await prisma.student.findUnique({
        where: { id: studentId }
      });
      const existingEmail = await prisma.user.findFirst({
        where: {
          email: email.trim(),
          NOT: { id: studentObj.userId }
        }
      });
      if (existingEmail) {
        return res.status(400).json({
          status: 'fail',
          message: 'Email address is already in use by another user.'
        });
      }
      userUpdateData.email = email.trim();
    }

    if (password && password.trim()) {
      if (password.length < 6) {
        return res.status(400).json({
          status: 'fail',
          message: 'Password must be at least 6 characters long.'
        });
      }
      userUpdateData.password = await bcrypt.hash(password, 10);
    }

    // Connect nested User update in Prisma
    if (Object.keys(userUpdateData).length > 0) {
      updateData.user = {
        update: userUpdateData
      };
    }

    const updatedStudent = await prisma.student.update({
      where: { id: studentId },
      data: updateData,
      include: {
        user: {
          select: { name: true, email: true }
        }
      }
    });

    return res.status(200).json({
      status: 'success',
      data: updatedStudent
    });

  } catch (error) {
    next(error);
  }
});

// @route   GET /api/students/:id/dashboard
// @desc    Get student dashboard progress metrics and curriculum subjects
// @access  Public (for bootstrap/mock stage)
router.get('/:id/dashboard', async (req, res, next) => {
  try {
    const studentId = parseInt(req.params.id);

    // 1. Fetch Student with user profile and program
    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: {
          select: { name: true, email: true, role: true }
        },
        program: true
      }
    });

    if (!student) {
      return res.status(404).json({
        status: 'fail',
        message: 'Student not found'
      });
    }

    // 2. Fetch all subjects linked to student's program
    const programSubjects = await prisma.programSubject.findMany({
      where: { programId: student.programId },
      include: {
        subject: true
      },
      orderBy: {
        recommendedSemester: 'asc'
      }
    });

    // 3. Fetch all of this student's records
    const studentSubjects = await prisma.studentSubject.findMany({
      where: { studentId: student.id }
    });

    // Create a map for quick lookup: subjectId -> student progress details
    const progressMap = {};
    studentSubjects.forEach((record) => {
      progressMap[record.subjectId] = {
        status: record.status,
        grade: record.grade,
        updatedAt: record.updatedAt
      };
    });

    // 4. Assemble subjects list with status mapping
    const gradePointsScale = {
      'A': 4.00,
      'A-': 3.67,
      'B+': 3.33,
      'B': 3.00,
      'B-': 2.67,
      'C+': 2.33,
      'C': 2.00,
      'D': 1.00,
      'F': 0.00
    };

    let earnedCredits = 0;
    let totalGradeWeightedPoints = 0;
    let totalCompletedCreditsForGpa = 0;

    const subjects = programSubjects.map((ps) => {
      const prog = progressMap[ps.subject.id] || { status: 'PLANNED', grade: null };
      
      // Calculate earned credits if completed
      if (prog.status === 'COMPLETED') {
        earnedCredits += ps.subject.creditHours;
        const gradePoint = gradePointsScale[prog.grade];
        if (gradePoint !== undefined) {
          totalGradeWeightedPoints += (gradePoint * ps.subject.creditHours);
          totalCompletedCreditsForGpa += ps.subject.creditHours;
        }
      }

      return {
        id: ps.subject.id,
        code: ps.subject.code,
        name: ps.subject.name,
        creditHours: ps.subject.creditHours,
        recommendedSemester: ps.recommendedSemester,
        isElective: ps.isElective,
        status: prog.status,
        grade: prog.grade
      };
    });

    const cgpa = totalCompletedCreditsForGpa > 0 
      ? parseFloat((totalGradeWeightedPoints / totalCompletedCreditsForGpa).toFixed(2))
      : 0.00;

    // 5. Structure subjects by Year
    // Sem 1-3 -> Year 1
    // Sem 4-6 -> Year 2
    // Sem 7-9 -> Year 3
    const years = {
      1: {
        semesters: { 1: [], 2: [], 3: [] }
      },
      2: {
        semesters: { 1: [], 2: [], 3: [] }
      },
      3: {
        semesters: { 1: [], 2: [], 3: [] }
      }
    };

    subjects.forEach((s) => {
      let year = 1;
      let semInYear = 1;

      if (s.recommendedSemester >= 1 && s.recommendedSemester <= 3) {
        year = 1;
        semInYear = s.recommendedSemester;
      } else if (s.recommendedSemester >= 4 && s.recommendedSemester <= 6) {
        year = 2;
        semInYear = s.recommendedSemester - 3;
      } else if (s.recommendedSemester >= 7 && s.recommendedSemester <= 9) {
        year = 3;
        semInYear = s.recommendedSemester - 6;
      }

      if (years[year] && years[year].semesters[semInYear]) {
        years[year].semesters[semInYear].push(s);
      }
    });

    return res.status(200).json({
      status: 'success',
      data: {
        student: {
          id: student.id,
          studentNumber: student.studentNumber,
          currentSemester: student.currentSemester,
          status: student.status,
          name: student.user.name,
          email: student.user.email
        },
        program: {
          id: student.program.id,
          code: student.program.code,
          name: student.program.name,
          totalCredits: student.program.totalCredits,
          earnedCredits,
          cgpa
        },
        curriculum: years
      }
    });

  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/students/:studentId/subjects/:subjectId
// @desc    Update or create a student's subject status and grade
// @access  Public (Admin simulated)
router.patch('/:studentId/subjects/:subjectId', async (req, res, next) => {
  try {
    const studentId = parseInt(req.params.studentId);
    const subjectId = parseInt(req.params.subjectId);
    const { status, grade } = req.body;

    const validStatuses = ['PLANNED', 'CURRENT', 'COMPLETED', 'FAILED', 'WITHDRAWN'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({
        status: 'fail',
        message: 'Invalid status value'
      });
    }

    // Find if a studentSubject record already exists
    let studentSubject = await prisma.studentSubject.findFirst({
      where: {
        studentId,
        subjectId
      }
    });

    if (studentSubject) {
      // Update existing record
      studentSubject = await prisma.studentSubject.update({
        where: { id: studentSubject.id },
        data: {
          status,
          grade: status === 'COMPLETED' ? grade : null
        }
      });
    } else {
      // Create new record
      studentSubject = await prisma.studentSubject.create({
        data: {
          studentId,
          subjectId,
          status,
          grade: status === 'COMPLETED' ? grade : null
        }
      });
    }

    return res.status(200).json({
      status: 'success',
      data: studentSubject
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
