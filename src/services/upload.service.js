const prisma = require('../config/db');
const fs = require('fs');
const path = require('path');

const uploadDir = path.join(__dirname, '../../uploads/transcripts');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

/**
 * Validates, stores the transcript PDF file, and registers it in the DB.
 * Backup is created in history if a previous APPROVED transcript is replaced.
 * @param {number} studentId - Target student ID
 * @param {Object} file - Multer file object
 * @param {string} uploadedBy - 'STUDENT' or 'ADMIN'
 * @returns {Object} { uploadRecord, filePath }
 */
async function handleUpload(studentId, file, uploadedBy) {
  if (!file) {
    throw new Error('No file uploaded.');
  }

  // Strict PDF validation
  if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
    throw new Error('Only PDF files are accepted. Please upload a valid PDF transcript.');
  }

  if (file.size > 5 * 1024 * 1024) {
    throw new Error('File size exceeds 5MB limit. Please compress the PDF and try again.');
  }

  // Save physical file
  const safeOriginalName = file.originalname.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9._-]/g, '');
  const fileName = `${Date.now()}_${safeOriginalName}`;
  const filePath = path.join(uploadDir, fileName);
  fs.writeFileSync(filePath, file.buffer);

  // Archive previous APPROVED transcript
  const previousApproved = await prisma.transcript.findFirst({
    where: { studentId, status: 'APPROVED' },
    orderBy: { uploadDate: 'desc' }
  });

  if (previousApproved && previousApproved.extractedData) {
    await prisma.transcriptHistory.create({
      data: {
        transcriptId: previousApproved.id,
        previousVersion: previousApproved.extractedData
      }
    });
  }

  // Create processing record
  const uploadRecord = await prisma.transcript.create({
    data: {
      studentId,
      pdfFilePath: fileName,
      fileName: file.originalname,
      uploadedBy,
      status: 'PROCESSING'
    }
  });

  return { uploadRecord, filePath };
}

module.exports = {
  handleUpload,
  uploadDir
};
