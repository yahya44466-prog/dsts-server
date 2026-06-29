const prisma = require('../config/db');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcryptjs');
const { log } = require('../utils/logger');

// Services
const gpaService = require('../services/gpa.service');
const uploadService = require('../services/upload.service');
const pdfParserService = require('../services/pdfParser.service');
const ocrService = require('../services/ocr.service');
const transcriptParserService = require('../services/transcriptParser.service');
const roadmapService = require('../services/roadmap.service');
const progressService = require('../services/progress.service');
const pdfExportService = require('../services/pdfExport.service');

// Get all students
async function getAllStudents(req, res, next) {
  try {
    const students = await prisma.student.findMany({
      include: {
        user: { select: { name: true, email: true } },
        program: { select: { name: true, code: true } }
      }
    });

    const detailedStudents = await Promise.all(
      students.map(async (student) => {
        const studentSubjects = await prisma.studentSubject.findMany({
          where: { studentId: student.id },
          include: { subject: true }
        });
        const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
        const { earnedCredits, cgpa } = gpaService.calculateGPA(completed);

        return {
          id: student.id,
          name: student.user.name,
          email: student.user.email,
          studentNumber: student.studentNumber,
          program: student.program ? `${student.program.code} - ${student.program.name}` : 'N/A',
          currentSemester: student.currentSemester || 1,
          status: student.status,
          earnedCredits,
          cgpa
        };
      })
    );

    return res.status(200).json({ status: 'success', data: detailedStudents });
  } catch (error) {
    next(error);
  }
}

// Get student dashboard data
async function getStudentDashboard(req, res, next) {
  try {
    const studentId = parseInt(req.params.id);

    // Ownership check: Student can only view their own dashboard
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: { select: { name: true, email: true } },
        program: true
      }
    });

    if (!student) {
      return res.status(404).json({ status: 'fail', message: 'Student profile not found.' });
    }

    const programSubjects = await prisma.programSubject.findMany({
      where: { programId: student.programId },
      include: { subject: true },
      orderBy: { recommendedSemester: 'asc' }
    });

    const studentSubjects = await prisma.studentSubject.findMany({
      where: { studentId: student.id },
      include: { subject: true }
    });

    const progressMap = {};
    studentSubjects.forEach((record) => {
      progressMap[record.subjectId] = {
        status: record.status,
        grade: record.grade,
        updatedAt: record.updatedAt
      };
    });

    const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
    const { earnedCredits, cgpa } = gpaService.calculateGPA(completed);

    const subjects = programSubjects.map((ps) => {
      const prog = progressMap[ps.subject.id] || { status: 'PLANNED', grade: null };
      return {
        id: ps.subject.id,
        code: ps.subject.code,
        name: ps.subject.name,
        creditHours: ps.subject.creditHours,
        recommendedSemester: ps.recommendedSemester,
        isElective: ps.isElective,
        status: prog.status,
        grade: prog.grade,
        updatedAt: prog.updatedAt || null
      };
    });

    const curriculum = {};
    for (let year = 1; year <= 3; year++) {
      curriculum[year] = {
        semesters: {
          [(year - 1) * 3 + 1]: [],
          [(year - 1) * 3 + 2]: [],
          [(year - 1) * 3 + 3]: []
        }
      };
    }

    subjects.forEach((sub) => {
      const sem = sub.recommendedSemester;
      const year = Math.ceil(sem / 3);
      if (curriculum[year] && curriculum[year].semesters[sem]) {
        curriculum[year].semesters[sem].push(sub);
      }
    });

    // Check registration override status
    const activeSemester = await prisma.semester.findFirst({
      where: { status: 'ACTIVE' }
    });

    let isRegistrationOpen = true;
    if (activeSemester && activeSemester.startDate && !student.registrationOverride) {
      const twoWeeksMs = 14 * 24 * 60 * 60 * 1000;
      const deadline = new Date(new Date(activeSemester.startDate).getTime() + twoWeeksMs);
      const now = new Date();
      isRegistrationOpen = now <= deadline;
    }

    return res.status(200).json({
      status: 'success',
      data: {
        student: {
          id: student.id,
          name: student.user.name,
          email: student.user.email,
          studentNumber: student.studentNumber,
          currentSemester: student.currentSemester,
          status: student.status,
          registrationOverride: student.registrationOverride,
          phone: student.phone || '',
          intake: student.intake || '',
          faculty: student.faculty || 'Faculty of Business & Technology'
        },
        program: {
          id: student.program.id,
          code: student.program.code,
          name: student.program.name,
          totalCredits: student.program.totalCredits,
          earnedCredits,
          cgpa
        },
        curriculum,
        isRegistrationOpen
      }
    });
  } catch (error) {
    next(error);
  }
}

// Edit student details (Admin only)
async function editStudentAdmin(req, res, next) {
  try {
    const studentId = parseInt(req.params.id);
    const { status, currentSemester, name, email, studentNumber, password } = req.body;

    const updateData = {};
    const userUpdateData = {};
    
    if (status) {
      const validStatuses = ['ACTIVE', 'GRADUATED', 'INACTIVE'];
      if (!validStatuses.includes(status)) {
        return res.status(400).json({ status: 'fail', message: 'Invalid student status value' });
      }
      updateData.status = status;
    }

    if (currentSemester !== undefined) {
      const sem = parseInt(currentSemester);
      if (isNaN(sem) || sem < 1 || sem > 9) {
        return res.status(400).json({ status: 'fail', message: 'Invalid semester number (must be 1-9)' });
      }
      updateData.currentSemester = sem;
    }

    if (studentNumber && studentNumber.trim()) {
      const existingMatric = await prisma.student.findFirst({
        where: {
          studentNumber: studentNumber.trim(),
          NOT: { id: studentId }
        }
      });
      if (existingMatric) {
        return res.status(400).json({ status: 'fail', message: 'Matric number is already in use.' });
      }
      updateData.studentNumber = studentNumber.trim();
    }

    if (name && name.trim()) userUpdateData.name = name.trim();
    if (email && email.trim()) {
      const existingUser = await prisma.user.findFirst({
        where: {
          email: email.trim(),
          NOT: { student: { id: studentId } }
        }
      });
      if (existingUser) {
        return res.status(400).json({ status: 'fail', message: 'Email address is already in use.' });
      }
      userUpdateData.email = email.trim();
    }

    if (password && password.trim()) {
      if (password.trim().length < 6) {
        return res.status(400).json({ status: 'fail', message: 'Password must be at least 6 characters long.' });
      }
      const salt = await bcrypt.genSalt(10);
      userUpdateData.password = await bcrypt.hash(password.trim(), salt);
    }

    const updated = await prisma.student.update({
      where: { id: studentId },
      data: {
        ...updateData,
        user: { update: userUpdateData }
      },
      include: { user: true, program: true }
    });

    log('STUDENT_UPDATED', `Admin updated student profile ID ${studentId}`, req.user?.id || 'SYSTEM');

    return res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    next(error);
  }
}

// Update subject progress
async function updateSubjectProgress(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const subjectId = parseInt(req.params.subjectId);
    const { status, grade } = req.body;

    const student = await prisma.student.findUnique({ where: { id: studentId } });
    if (!student) {
      return res.status(404).json({ status: 'fail', message: 'Student not found' });
    }

    // Enforce registration closing restriction for STUDENTS
    if (req.user.role === 'STUDENT') {
      let isRegistrationOpen = true;
      if (!student.registrationOverride) {
        const activeSemester = await prisma.semester.findFirst({ where: { status: 'ACTIVE' } });
        if (activeSemester && activeSemester.startDate) {
          const twoWeeksMs = 14 * 24 * 60 * 60 * 1000;
          const deadline = new Date(new Date(activeSemester.startDate).getTime() + twoWeeksMs);
          const now = new Date();
          isRegistrationOpen = now <= deadline;
        }
      }

      if (!isRegistrationOpen) {
        return res.status(400).json({
          status: 'fail',
          message: 'Subject registration has closed. Please contact the administrator for further assistance.'
        });
      }
    }

    const validStatuses = ['PLANNED', 'CURRENT', 'COMPLETED', 'FAILED', 'WITHDRAWN'];
    if (!validStatuses.includes(status)) {
      return res.status(400).json({ status: 'fail', message: 'Invalid status value' });
    }

    let studentSubject = await prisma.studentSubject.findFirst({
      where: { studentId, subjectId }
    });

    if (studentSubject) {
      studentSubject = await prisma.studentSubject.update({
        where: { id: studentSubject.id },
        data: {
          status,
          grade: status === 'COMPLETED' ? grade : null
        }
      });
    } else {
      studentSubject = await prisma.studentSubject.create({
        data: {
          studentId,
          subjectId,
          status,
          grade: status === 'COMPLETED' ? grade : null
        }
      });
    }

    // Regenerate study plan when courses change
    await roadmapService.generateStudyPlan(studentId);

    return res.status(200).json({ status: 'success', data: studentSubject });
  } catch (error) {
    next(error);
  }
}

// Get recommended next subjects
async function getStudentRecommendations(req, res, next) {
  try {
    const studentId = parseInt(req.params.id);

    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: { program: true }
    });

    if (!student) {
      return res.status(404).json({ status: 'fail', message: 'Student not found' });
    }

    const programSubjects = await prisma.programSubject.findMany({
      where: { programId: student.programId },
      include: { subject: true },
      orderBy: { recommendedSemester: 'asc' }
    });

    const studentSubjects = await prisma.studentSubject.findMany({
      where: { studentId }
    });

    const completedIds = new Set(
      studentSubjects.filter(s => s.status === 'COMPLETED').map(s => s.subjectId)
    );
    const notPlannedIds = new Set(
      studentSubjects.filter(s => ['COMPLETED', 'CURRENT'].includes(s.status)).map(s => s.subjectId)
    );

    const allPrereqs = await prisma.subjectPrerequisite.findMany();
    const prereqMap = {};
    allPrereqs.forEach(p => {
      if (!prereqMap[p.subjectId]) prereqMap[p.subjectId] = [];
      prereqMap[p.subjectId].push(p.prerequisiteSubjectId);
    });

    const recommended = [];
    for (const ps of programSubjects) {
      const subjectId = ps.subject.id;
      if (notPlannedIds.has(subjectId)) continue;

      const prereqs = prereqMap[subjectId] || [];
      const allPrereqsMet = prereqs.every(prereqId => completedIds.has(prereqId));

      if (allPrereqsMet) {
        recommended.push({
          id: ps.subject.id,
          code: ps.subject.code,
          name: ps.subject.name,
          creditHours: ps.subject.creditHours,
          recommendedSemester: ps.recommendedSemester,
          isElective: ps.isElective,
          prerequisitesMet: prereqs.length > 0,
          prerequisiteCount: prereqs.length
        });
      }
    }

    return res.status(200).json({
      status: 'success',
      data: {
        studentId,
        totalRecommended: recommended.length,
        recommended
      }
    });
  } catch (error) {
    next(error);
  }
}

// Upload transcript (with OCR pipeline and progress tracking)
async function uploadTranscript(req, res, next) {
  const studentId = parseInt(req.params.studentId);

  // BOLA: Students may only upload to their own record
  if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
    return res.status(403).json({ status: 'fail', message: 'Access denied.' });
  }

  const uploadedBy = req.user.role === 'STUDENT' ? 'STUDENT' : 'ADMIN';

  try {
    progressService.setProgress(studentId, 'UPLOADING', 15);
    const { uploadRecord, filePath } = await uploadService.handleUpload(studentId, req.file, uploadedBy);

    processTranscriptInBackground(studentId, uploadRecord.id, req.file.buffer, filePath, uploadedBy).catch(err => {
      console.error('[Transcript Background Process] Fatal Error:', err.message);
    });

    return res.status(200).json({
      status: 'success',
      message: 'Transcript upload started. Processing in background.',
      data: { uploadId: uploadRecord.id }
    });
  } catch (err) {
    progressService.setProgress(studentId, 'FAILED', 100, 'ERROR', err.message);
    return res.status(400).json({ status: 'fail', message: err.message });
  }
}

// Asynchronous background processing worker
// NOTE: This worker intentionally does NOT write to StudentSubject.
// It only extracts text, parses it into a JSON structure, and stores
// the result in Transcript.extractedData for admin/advisor review.
// DB sync (StudentSubject) only happens when an admin/advisor clicks Approve.
async function processTranscriptInBackground(studentId, uploadId, pdfBuffer, filePath, uploadedBy) {
  try {
    progressService.setProgress(studentId, 'EXTRACTING', 30);
    let text = await pdfParserService.extractText(pdfBuffer);

    if (!text) {
      progressService.setProgress(studentId, 'RUNNING_OCR', 45);
      text = await ocrService.performOcr(pdfBuffer, (p) => {
        const mappedProgress = Math.min(Math.floor(45 + p * 30), 75);
        progressService.setProgress(studentId, 'RUNNING_OCR', mappedProgress);
      });
    }

    progressService.setProgress(studentId, 'MATCHING', 80);
    // Parse-only: does NOT modify StudentSubject. Returns structured JSON.
    const extractedData = await transcriptParserService.extractOnly(studentId, text);

    progressService.setProgress(studentId, 'CALCULATING', 90);

    await prisma.transcript.update({
      where: { id: uploadId },
      data: {
        status: 'PENDING_APPROVAL',
        extractedData: JSON.stringify(extractedData)
      }
    });

    // Notify student that their transcript is pending approval
    try {
      const studentRecord = await prisma.student.findUnique({
        where: { id: studentId },
        select: { userId: true }
      });
      if (studentRecord) {
        await prisma.notification.create({
          data: {
            userId: studentRecord.userId,
            title: 'Transcript Pending Approval',
            message: 'Your uploaded transcript has been successfully parsed and is currently pending approval by your advisor or administrator.',
            type: 'TRANSCRIPT_UPLOADED',
            isRead: false
          }
        });
      }
    } catch (notifErr) {
      console.error('Failed to create upload notification:', notifErr.message);
    }

    progressService.setProgress(studentId, 'COMPLETED', 100, 'SUCCESS');
    log('TRANSCRIPT_UPLOADED', `Transcript ID ${uploadId} processed successfully for student ${studentId}`, studentId);
  } catch (err) {
    console.error(`[Background OCR Processing] Failed for Student ${studentId}:`, err.message);
    progressService.setProgress(studentId, 'FAILED', 100, 'ERROR', err.message);
    
    await prisma.transcript.update({
      where: { id: uploadId },
      data: {
        status: 'FAILED',
        errorMessage: err.message
      }
    });
  }
}

// Retrieve transcript upload progress
async function getUploadProgress(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);

    // BOLA: Students may only poll their own upload progress
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const progress = progressService.getProgress(studentId);
    return res.status(200).json({ status: 'success', data: progress });
  } catch (error) {
    next(error);
  }
}

// Get student transcript upload history list
async function getTranscriptUploads(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);

    // BOLA: Students may only view their own transcript history
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const uploads = await prisma.transcript.findMany({
      where: { studentId },
      orderBy: { uploadDate: 'desc' }
    });

    return res.status(200).json({
      status: 'success',
      data: uploads.map(u => ({
        id: u.id,
        fileName: u.fileName,
        uploadDate: u.uploadDate,
        status: u.status,
        uploadedBy: u.uploadedBy,
        errorMessage: u.errorMessage
      }))
    });
  } catch (error) {
    next(error);
  }
}

// Get pending transcripts
async function getPendingTranscripts(req, res, next) {
  try {
    if (req.user.role !== 'ADMIN' && req.user.role !== 'ADVISOR') {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const pending = await prisma.transcript.findMany({
      where: { status: 'PENDING_APPROVAL' },
      include: {
        student: {
          include: {
            user: { select: { name: true, email: true } },
            program: true
          }
        }
      },
      orderBy: { uploadDate: 'desc' }
    });

    return res.status(200).json({
      status: 'success',
      data: pending.map(p => ({
        ...p,
        extractedData: p.extractedData ? JSON.parse(p.extractedData) : null
      }))
    });
  } catch (error) {
    next(error);
  }
}

// Approve transcript upload record
async function approveTranscript(req, res, next) {
  try {
    const uploadId = parseInt(req.params.uploadId);
    const { mergeAction = 'merge', subjects = [] } = req.body;

    const uploadRecord = await prisma.transcript.findUnique({
      where: { id: uploadId }
    });

    if (!uploadRecord) {
      return res.status(404).json({ status: 'fail', message: 'Upload record not found.' });
    }

    const studentId = uploadRecord.studentId;

    await prisma.$transaction(async (tx) => {
      if (mergeAction === 'replace') {
        await tx.studentSubject.deleteMany({ where: { studentId } });
      }

      for (const sub of subjects) {
        const subject = await tx.subject.findUnique({ where: { code: sub.code } });
        if (!subject) continue;

        const existing = await tx.studentSubject.findFirst({
          where: { studentId, subjectId: subject.id }
        });

        if (existing) {
          await tx.studentSubject.update({
            where: { id: existing.id },
            data: {
              status: sub.status,
              grade: sub.status === 'COMPLETED' ? sub.grade : null
            }
          });
        } else {
          await tx.studentSubject.create({
            data: {
              studentId,
              subjectId: subject.id,
              status: sub.status,
              grade: sub.status === 'COMPLETED' ? sub.grade : null
            }
          });
        }
      }

      if (uploadRecord.extractedData) {
        await tx.transcriptHistory.create({
          data: {
            transcriptId: uploadRecord.id,
            previousVersion: uploadRecord.extractedData
          }
        });
      }

      await tx.transcript.update({
        where: { id: uploadId },
        data: { status: 'APPROVED' }
      });
    });

    await roadmapService.generateStudyPlan(studentId);

    // Notify student that their transcript has been approved
    try {
      const studentRecord = await prisma.student.findUnique({
        where: { id: studentId },
        select: { userId: true }
      });
      if (studentRecord) {
        await prisma.notification.create({
          data: {
            userId: studentRecord.userId,
            title: 'Transcript Approved',
            message: 'Your transcript upload has been approved, and your academic progress records have been updated successfully.',
            type: 'TRANSCRIPT_APPROVED',
            isRead: false
          }
        });
      }
    } catch (notifErr) {
      console.error('Failed to create approval notification:', notifErr.message);
    }

    log('TRANSCRIPT_APPROVED', `Transcript ID ${uploadId} approved for student ${studentId}`, req.user.id);

    return res.status(200).json({
      status: 'success',
      message: 'Transcript data successfully approved and imported into student records.'
    });
  } catch (error) {
    next(error);
  }
}

// Reject transcript upload record
async function rejectTranscript(req, res, next) {
  try {
    const uploadId = parseInt(req.params.uploadId);
    const uploadRecord = await prisma.transcript.findUnique({ where: { id: uploadId } });

    if (!uploadRecord) {
      return res.status(404).json({ status: 'fail', message: 'Upload record not found.' });
    }

    await prisma.transcript.update({
      where: { id: uploadId },
      data: { status: 'REJECTED' }
    });

    // Notify student that their transcript has been rejected
    try {
      const studentRecord = await prisma.student.findUnique({
        where: { id: uploadRecord.studentId },
        select: { userId: true }
      });
      if (studentRecord) {
        await prisma.notification.create({
          data: {
            userId: studentRecord.userId,
            title: 'Transcript Rejected',
            message: 'Your transcript upload was rejected. Please review the file and contact your advisor if you have questions.',
            type: 'TRANSCRIPT_REJECTED',
            isRead: false
          }
        });
      }
    } catch (notifErr) {
      console.error('Failed to create rejection notification:', notifErr.message);
    }

    log('TRANSCRIPT_REJECTED', `Transcript ID ${uploadId} rejected`, req.user.id);

    return res.status(200).json({ status: 'success', message: 'Transcript upload successfully rejected.' });
  } catch (error) {
    next(error);
  }
}

// Download PDF file
async function downloadTranscript(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const uploadId = parseInt(req.params.uploadId);

    // BOLA: Students may only download their own transcripts
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const uploadRecord = await prisma.transcript.findUnique({ where: { id: uploadId } });
    if (!uploadRecord || uploadRecord.studentId !== studentId) {
      return res.status(404).json({ status: 'fail', message: 'Upload record not found.' });
    }

    const filePath = path.join(uploadService.uploadDir, uploadRecord.pdfFilePath);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ status: 'fail', message: 'Physical file not found.' });
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${uploadRecord.fileName}"`);
    return res.sendFile(filePath);
  } catch (error) {
    next(error);
  }
}

// Delete transcript record and physical file
async function deleteTranscript(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);
    const uploadId = parseInt(req.params.uploadId);

    // BOLA: Students may only delete their own transcripts
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const uploadRecord = await prisma.transcript.findUnique({ where: { id: uploadId } });
    if (!uploadRecord || uploadRecord.studentId !== studentId) {
      return res.status(404).json({ status: 'fail', message: 'Upload record not found.' });
    }

    const filePath = path.join(uploadService.uploadDir, uploadRecord.pdfFilePath);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }

    await prisma.transcript.delete({ where: { id: uploadId } });
    log('TRANSCRIPT_DELETED', `Transcript ID ${uploadId} deleted for student ${studentId}`, req.user.id);

    return res.status(200).json({ status: 'success', message: 'Transcript upload deleted successfully.' });
  } catch (error) {
    next(error);
  }
}

// Export official transcript PDF
async function exportTranscriptPdf(req, res, next) {
  try {
    const studentId = parseInt(req.params.studentId);

    // BOLA: Students may only export their own transcript
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    await pdfExportService.generateOfficialTranscriptPdf(studentId, res);
  } catch (error) {
    next(error);
  }
}

// Update profile fields
async function updateStudentProfile(req, res, next) {
  try {
    const studentId = parseInt(req.params.id);
    if (req.user.role === 'STUDENT' && req.user.studentId !== studentId) {
      return res.status(403).json({ status: 'fail', message: 'Access denied.' });
    }

    const { phone, faculty, intake } = req.body;
    const data = {};
    if (phone !== undefined) data.phone = phone;
    if (faculty !== undefined) data.faculty = faculty;
    if (intake !== undefined) data.intake = intake;

    const updated = await prisma.student.update({
      where: { id: studentId },
      data,
      include: { user: { select: { name: true, email: true } }, program: true }
    });

    return res.status(200).json({ status: 'success', data: updated });
  } catch (error) {
    next(error);
  }
}

// Get admin stats
async function getAdminStats(req, res, next) {
  try {
    const totalStudents = await prisma.student.count();
    const totalTranscripts = await prisma.transcript.count();
    const analyzedTranscripts = await prisma.transcript.count({
      where: { status: { in: ['APPROVED', 'REJECTED'] } }
    });
    const pendingTranscripts = await prisma.transcript.count({
      where: { status: 'PENDING_APPROVAL' }
    });
    const failedTranscripts = await prisma.transcript.count({
      where: { status: 'FAILED' }
    });
    const processingTranscripts = await prisma.transcript.count({
      where: { status: 'PROCESSING' }
    });
    const totalSubjects = await prisma.subject.count();
    const totalPrograms = await prisma.program.count();
    const totalAdvisors = await prisma.advisor.count();

    return res.status(200).json({
      status: 'success',
      data: {
        totalStudents,
        totalTranscripts,
        analyzedTranscripts,
        pendingTranscripts,
        failedTranscripts,
        processingTranscripts,
        systemStats: {
          totalSubjects,
          totalPrograms,
          totalAdvisors
        }
      }
    });
  } catch (error) {
    next(error);
  }
}

module.exports = {
  getAllStudents,
  getStudentDashboard,
  editStudentAdmin,
  updateSubjectProgress,
  getStudentRecommendations,
  uploadTranscript,
  getUploadProgress,
  getTranscriptUploads,
  getPendingTranscripts,
  approveTranscript,
  rejectTranscript,
  downloadTranscript,
  deleteTranscript,
  exportTranscriptPdf,
  updateStudentProfile,
  getAdminStats
};
