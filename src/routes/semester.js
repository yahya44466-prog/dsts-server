const express = require('express');
const router = express.Router();
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { log } = require('../utils/logger');

// @route   GET /api/semesters
// @desc    Get all semesters
// @access  Public
router.get('/', async (req, res, next) => {
  try {
    const semesters = await prisma.semester.findMany({
      orderBy: [
        { year: 'desc' },
        { name: 'asc' }
      ]
    });
    return res.status(200).json({
      status: 'success',
      data: semesters
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/semesters
// @desc    Create a new semester
// @access  Private (Admin, Advisor)
router.post('/', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const { name, year, status, startDate, endDate } = req.body;

    if (!name || !year || !status) {
      return res.status(400).json({
        status: 'fail',
        message: 'Please provide name, year, and status.'
      });
    }

    const newSemester = await prisma.semester.create({
      data: {
        name,
        year: parseInt(year),
        status,
        startDate: startDate ? new Date(startDate) : null,
        endDate: endDate ? new Date(endDate) : null
      }
    });

    log('SEMESTER_CREATED', `Semester created: ${name} (${year})`, req.user.id);

    return res.status(201).json({
      status: 'success',
      data: newSemester
    });
  } catch (error) {
    next(error);
  }
});

// @route   PATCH /api/semesters/:id
// @desc    Update a semester (including locking and status)
// @access  Private (Admin, Advisor)
router.patch('/:id', authMiddleware, requireRole(['ADMIN', 'ADVISOR']), async (req, res, next) => {
  try {
    const semesterId = parseInt(req.params.id);
    const { name, year, status, startDate, endDate, isLocked } = req.body;

    const semester = await prisma.semester.findUnique({
      where: { id: semesterId }
    });

    if (!semester) {
      return res.status(404).json({
        status: 'fail',
        message: 'Semester not found.'
      });
    }

    // If status is updated to ACTIVE, make sure other semesters are set to COMPLETED or UPCOMING
    if (status === 'ACTIVE' && semester.status !== 'ACTIVE') {
      await prisma.semester.updateMany({
        where: { status: 'ACTIVE' },
        data: { status: 'COMPLETED' }
      });
    }

    const updatedSemester = await prisma.semester.update({
      where: { id: semesterId },
      data: {
        name: name || undefined,
        year: year !== undefined ? parseInt(year) : undefined,
        status: status || undefined,
        startDate: startDate !== undefined ? (startDate ? new Date(startDate) : null) : undefined,
        endDate: endDate !== undefined ? (endDate ? new Date(endDate) : null) : undefined,
        isLocked: isLocked !== undefined ? isLocked : undefined
      }
    });

    log(
      'SEMESTER_UPDATED',
      `Semester ID ${semesterId} updated (Locked: ${updatedSemester.isLocked}, Status: ${updatedSemester.status})`,
      req.user.id
    );

    return res.status(200).json({
      status: 'success',
      data: updatedSemester
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
