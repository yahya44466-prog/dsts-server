const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const crypto = require('crypto');
const { log } = require('../utils/logger');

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

// @route   POST /api/auth/forgot-password
// @desc    Generate password reset token
// @access  Public
router.post('/forgot-password', async (req, res, next) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ status: 'fail', message: 'Please provide email.' });
    }
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user) {
      return res.status(200).json({
        status: 'success',
        message: 'If a user with this email exists, a password reset link has been generated.'
      });
    }

    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 3600000); // 1 hour

    await prisma.passwordResetToken.create({
      data: {
        email,
        token,
        expiresAt
      }
    });

    const resetLink = `http://localhost:5173/reset-password?token=${token}`;
    log('PASSWORD_RESET_REQUESTED', `Password reset token generated for ${email}`, user.id);

    return res.status(200).json({
      status: 'success',
      message: 'Password reset link generated successfully.',
      data: {
        resetLink
      }
    });
  } catch (err) {
    next(err);
  }
});

// @route   POST /api/auth/reset-password
// @desc    Reset user password using token
// @access  Public
router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) {
      return res.status(400).json({ status: 'fail', message: 'Please provide token and password.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ status: 'fail', message: 'Password must be at least 6 characters long.' });
    }

    const resetToken = await prisma.passwordResetToken.findUnique({
      where: { token }
    });

    if (!resetToken || resetToken.used || resetToken.expiresAt < new Date()) {
      return res.status(400).json({ status: 'fail', message: 'Token is invalid or has expired.' });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    await prisma.$transaction([
      prisma.user.update({
        where: { email: resetToken.email },
        data: { password: hashedPassword }
      }),
      prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { used: true }
      })
    ]);

    const user = await prisma.user.findUnique({ where: { email: resetToken.email } });
    log('PASSWORD_RESET_SUCCESSFUL', `Password reset successfully for ${resetToken.email}`, user?.id || 'SYSTEM');

    return res.status(200).json({
      status: 'success',
      message: 'Password reset successfully.'
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
