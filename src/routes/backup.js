const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const prisma = require('../config/db');
const authMiddleware = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const { log } = require('../utils/logger');

const backupsDir = path.join(__dirname, '../../backups');
if (!fs.existsSync(backupsDir)) {
  fs.mkdirSync(backupsDir, { recursive: true });
}

// Helper to execute daily automatic backups
const runAutoBackup = async () => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `autobackup_${timestamp}.json`;
    const filepath = path.join(backupsDir, filename);

    const data = await getDatabaseBackupData();
    fs.writeFileSync(filepath, JSON.stringify(data, null, 2));
    
    // Maintain a maximum of 10 backups, deleting older ones
    const files = fs.readdirSync(backupsDir)
      .map(file => ({ name: file, time: fs.statSync(path.join(backupsDir, file)).mtime.getTime() }))
      .sort((a, b) => b.time - a.time);

    if (files.length > 10) {
      for (let i = 10; i < files.length; i++) {
        fs.unlinkSync(path.join(backupsDir, files[i].name));
      }
    }
    
    log('AUTO_BACKUP_CREATED', `Auto backup created: ${filename}`);
  } catch (error) {
    console.error('Failed to create automatic backup:', error);
  }
};

// Set interval for daily auto backup (24 hours)
setInterval(runAutoBackup, 24 * 60 * 60 * 1000);

const getDatabaseBackupData = async () => {
  return {
    user: await prisma.user.findMany(),
    student: await prisma.student.findMany(),
    advisor: await prisma.advisor.findMany(),
    program: await prisma.program.findMany(),
    semester: await prisma.semester.findMany(),
    subject: await prisma.subject.findMany(),
    programSubject: await prisma.programSubject.findMany(),
    subjectPrerequisite: await prisma.subjectPrerequisite.findMany(),
    studentSubject: await prisma.studentSubject.findMany(),
    studyPlan: await prisma.studyPlan.findMany(),
    studyPlanSubject: await prisma.studyPlanSubject.findMany(),
    advisorStudent: await prisma.advisorStudent.findMany(),
    notification: await prisma.notification.findMany(),
    transcript: await prisma.transcript.findMany(),
    transcriptHistory: await prisma.transcriptHistory.findMany()
  };
};

// @route   POST /api/admin/backups
// @desc    Create a database backup manually
// @access  Private (Admin)
router.post('/', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `backup_${timestamp}.json`;
    const filepath = path.join(backupsDir, filename);

    const data = await getDatabaseBackupData();
    fs.writeFileSync(filepath, JSON.stringify(data, null, 2));

    log('BACKUP_CREATED', `Database backup created manually: ${filename}`, req.user.id);

    return res.status(201).json({
      status: 'success',
      message: 'Backup created successfully.',
      data: { filename }
    });
  } catch (error) {
    next(error);
  }
});

// @route   GET /api/admin/backups
// @desc    Get all database backups list
// @access  Private (Admin)
router.get('/', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    if (!fs.existsSync(backupsDir)) {
      return res.status(200).json({ status: 'success', data: [] });
    }

    const files = fs.readdirSync(backupsDir)
      .filter(file => file.endsWith('.json'))
      .map(file => {
        const stats = fs.statSync(path.join(backupsDir, file));
        return {
          filename: file,
          sizeBytes: stats.size,
          createdAt: stats.mtime
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);

    return res.status(200).json({
      status: 'success',
      data: files
    });
  } catch (error) {
    next(error);
  }
});

// @route   POST /api/admin/backups/:filename/restore
// @desc    Restore database from backup file
// @access  Private (Admin)
router.post('/:filename/restore', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const { filename } = req.params;
    const filepath = path.join(backupsDir, filename);

    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ status: 'fail', message: 'Backup file not found.' });
    }

    const fileContent = fs.readFileSync(filepath, 'utf8');
    let data;
    try {
      data = JSON.parse(fileContent);
    } catch (e) {
      return res.status(400).json({ status: 'fail', message: 'Invalid backup file structure (malformed JSON).' });
    }

    // Validate that the JSON has keys for critical tables
    const requiredKeys = ['user', 'student', 'advisor', 'program', 'semester', 'subject', 'studentSubject', 'studyPlan', 'studyPlanSubject'];
    for (const key of requiredKeys) {
      if (!data[key] || !Array.isArray(data[key])) {
        return res.status(400).json({ status: 'fail', message: `Invalid backup structure: missing or invalid table data for '${key}'.` });
      }
    }

    // Database restore operations run in dependency-aware order inside a transaction
    await prisma.$transaction(async (tx) => {
      // 1. Wipe existing tables in safe order
      await tx.passwordResetToken.deleteMany({});
      await tx.notification.deleteMany({});
      await tx.advisorStudent.deleteMany({});
      await tx.studyPlanSubject.deleteMany({});
      await tx.studyPlan.deleteMany({});
      await tx.studentSubject.deleteMany({});
      await tx.subjectPrerequisite.deleteMany({});
      await tx.programSubject.deleteMany({});
      // Transcript tables must be cleared before student (FK constraint)
      await tx.transcriptHistory.deleteMany({});
      await tx.transcript.deleteMany({});
      await tx.student.deleteMany({});
      await tx.advisor.deleteMany({});
      await tx.user.deleteMany({});
      await tx.program.deleteMany({});
      await tx.subject.deleteMany({});
      await tx.semester.deleteMany({});

      // 2. Insert records sequentially
      // Users
      for (const row of data.user) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.user.create({ data: row });
      }
      // Programs
      for (const row of data.program) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.program.create({ data: row });
      }
      // Semesters
      for (const row of data.semester) {
        row.startDate = row.startDate ? new Date(row.startDate) : null;
        row.endDate = row.endDate ? new Date(row.endDate) : null;
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.semester.create({ data: row });
      }
      // Subjects
      for (const row of data.subject) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.subject.create({ data: row });
      }
      // Advisors
      for (const row of data.advisor) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.advisor.create({ data: row });
      }
      // Students
      for (const row of data.student) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.student.create({ data: row });
      }
      // ProgramSubjects
      if (data.programSubject) {
        for (const row of data.programSubject) {
          await tx.programSubject.create({ data: row });
        }
      }
      // SubjectPrerequisites
      if (data.subjectPrerequisite) {
        for (const row of data.subjectPrerequisite) {
          await tx.subjectPrerequisite.create({ data: row });
        }
      }
      // StudentSubjects
      for (const row of data.studentSubject) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.studentSubject.create({ data: row });
      }
      // StudyPlans
      for (const row of data.studyPlan) {
        row.createdAt = new Date(row.createdAt);
        row.updatedAt = new Date(row.updatedAt);
        await tx.studyPlan.create({ data: row });
      }
      // StudyPlanSubjects
      for (const row of data.studyPlanSubject) {
        await tx.studyPlanSubject.create({ data: row });
      }
      // AdvisorStudents
      if (data.advisorStudent) {
        for (const row of data.advisorStudent) {
          await tx.advisorStudent.create({ data: row });
        }
      }
      // Notifications
      if (data.notification) {
        for (const row of data.notification) {
          row.createdAt = new Date(row.createdAt);
          row.updatedAt = new Date(row.updatedAt);
          await tx.notification.create({ data: row });
        }
      }
      // Transcripts (must come after student)
      if (data.transcript) {
        for (const row of data.transcript) {
          row.uploadDate = row.uploadDate ? new Date(row.uploadDate) : new Date();
          await tx.transcript.create({ data: row });
        }
      }
      // TranscriptHistory (must come after transcript)
      if (data.transcriptHistory) {
        for (const row of data.transcriptHistory) {
          row.createdAt = row.createdAt ? new Date(row.createdAt) : new Date();
          await tx.transcriptHistory.create({ data: row });
        }
      }
    });

    log('DATABASE_RESTORED', `Database successfully restored from: ${filename}`, req.user.id);

    return res.status(200).json({
      status: 'success',
      message: 'Database restored successfully.'
    });
  } catch (error) {
    next(error);
  }
});

// @route   DELETE /api/admin/backups/:filename
// @desc    Delete a database backup file
// @access  Private (Admin)
router.delete('/:filename', authMiddleware, requireRole(['ADMIN']), async (req, res, next) => {
  try {
    const { filename } = req.params;
    const filepath = path.join(backupsDir, filename);

    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ status: 'fail', message: 'Backup file not found.' });
    }

    fs.unlinkSync(filepath);
    log('BACKUP_DELETED', `Backup deleted: ${filename}`, req.user.id);

    return res.status(200).json({
      status: 'success',
      message: 'Backup deleted successfully.'
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
