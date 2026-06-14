const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');

// Helper to generate a token
const signToken = (id) => {
  return jwt.sign(
    { id },
    process.env.JWT_SECRET || 'dsts_development_jwt_secret_key_12345',
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  );
};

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

// @route   POST /api/auth/register
// @desc    Register a new student and initialize their academic plan
// @access  Public
router.post('/register', async (req, res, next) => {
  try {
    const { name, email, password, studentNumber: customStudentNumber } = req.body;

    // 1. Basic validation
    if (!name || !email || !password) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide name, email, and password.'
      });
    }

    // 2. Check if email is already registered
    const existingUser = await prisma.user.findUnique({
      where: { email }
    });

    if (existingUser) {
      return res.status(400).json({
        status: 'fail',
        message: 'Email is already in use.'
      });
    }

    // 3. Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // 4. Run database transactions to initialize student data
    const result = await prisma.$transaction(async (tx) => {
      // Create User
      const user = await tx.user.create({
        data: {
          name,
          email,
          password: hashedPassword,
          role: 'STUDENT'
        }
      });

      // Generate or validate student number
      let studentNumber = customStudentNumber;
      if (!studentNumber) {
        studentNumber = await generateStudentNumber();
      } else {
        const existingStudentNumber = await tx.student.findUnique({
          where: { studentNumber }
        });
        if (existingStudentNumber) {
          throw new Error('Student number is already in use.');
        }
      }

      // Create Student profile linked to default program ID 1
      const student = await tx.student.create({
        data: {
          userId: user.id,
          studentNumber,
          currentSemester: 1,
          status: 'ACTIVE',
          programId: 1 // default Bachelor of Information Technology
        }
      });

      // Fetch all subjects linked to Program ID 1
      const programSubjects = await tx.programSubject.findMany({
        where: { programId: 1 },
        include: { subject: true }
      });

      // Seed all subjects in StudentSubject table as PLANNED
      const studentSubjectData = programSubjects.map((ps) => ({
        studentId: student.id,
        subjectId: ps.subjectId,
        status: 'PLANNED',
        grade: null
      }));

      await tx.studentSubject.createMany({
        data: studentSubjectData
      });

      // Seed StudyPlan
      const studyPlan = await tx.studyPlan.create({
        data: {
          studentId: student.id,
          name: 'My Academic Study Plan',
          isActive: true
        }
      });

      // Seed StudyPlanSubject timeline mapped to default recommended semesters
      const studyPlanSubjectData = programSubjects.map((ps) => ({
        studyPlanId: studyPlan.id,
        subjectId: ps.subjectId,
        semesterNumber: ps.recommendedSemester
      }));

      await tx.studyPlanSubject.createMany({
        data: studyPlanSubjectData
      });

      return { user, student };
    });

    // 5. Generate token and return response
    const token = signToken(result.user.id);

    return res.status(201).json({
      status: 'success',
      data: {
        token,
        user: {
          id: result.user.id,
          name: result.user.name,
          email: result.user.email,
          role: result.user.role,
          studentId: result.student.id
        }
      }
    });

  } catch (error) {
    if (error.message === 'Student number is already in use.') {
      return res.status(400).json({
        status: 'fail',
        message: error.message
      });
    }
    next(error);
  }
});

// @route   POST /api/auth/login
// @desc    Log in a user and return token
// @access  Public
router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;

    // 1. Basic validation
    if (!email || !password) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide email and password.'
      });
    }

    // 2. Find user in database
    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        student: true,
        advisor: true
      }
    });

    // 3. Verify password
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        status: 'fail',
        message: 'Incorrect email or password.'
      });
    }

    // 4. Generate token and send response
    const token = signToken(user.id);

    return res.status(200).json({
      status: 'success',
      data: {
        token,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          studentId: user.student?.id || null,
          advisorId: user.advisor?.id || null
        }
      }
    });

  } catch (error) {
    next(error);
  }
});

// @route   GET /api/auth/me
// @desc    Get currently logged in user profile (verifies JWT session)
// @access  Private
router.get('/me', authMiddleware, (req, res) => {
  return res.status(200).json({
    status: 'success',
    data: {
      user: req.user
    }
  });
});

module.exports = router;
