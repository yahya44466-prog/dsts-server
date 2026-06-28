const prisma = require('../config/db');
const { GRADE_POINTS } = require('./gpa.service');

/**
 * Internal helper: Parses raw transcript text into a structured JSON object.
 * Does NOT perform any database writes. Safe to call in background workers.
 * @param {string} text - Raw extracted text content
 * @returns {Object} Structured metadata object with subjects array
 */
function _parseText(text) {
  if (!text || !text.trim()) {
    throw new Error('No text content extracted from this transcript.');
  }

  // Extract student name, ID, programme, CGPA, credits, date
  const nameMatch = text.match(/(?:STUDENT\s+)?NAME\s*[:\t\s]*([^\t\n\r]+)/i);
  const studentIdMatch = text.match(/(?:STUDENT\s+ID|MATRIC\s*(?:NO|NUMBER|ID)?)\s*[:\t\s]*([^\t\n\r\s]+)/i);
  const programMatch = text.match(/(?:PROGRAM(?:ME)?|COURSE)\s*[:\t\s]*([\s\S]+?)(?=IC\/PASSPORT|INTAKE|SESSION|FACULTY|$)/i);
  const cgpaMatch = text.match(/CGPA\s*[:\t\s]*([\d.]+)/i);

  // Find all credit values to get the cumulative credits
  const cumulativeBlockMatch =
    text.match(/CUMULATIVE[\s\S]+?TOTAL\s*CREDIT\s*(?:HOUR)?\s*\t*([\d.]+)/i) ||
    text.match(/(?:CREDITS|CREDIT\s+HOURS)\s*[:\t\s]*([\d.]+)/i);
  const creditsEarned = cumulativeBlockMatch ? parseFloat(cumulativeBlockMatch[1]) : 0.00;

  const dateMatch =
    text.match(/on\s+([\d]+\s+[A-Za-z]+\s+[\d]{4})/i) ||
    text.match(/DATE\s*GENERATED\s*[:\t\s]*([^\n\r]+)/i);

  const extracted = {
    studentName: nameMatch ? nameMatch[1].trim() : 'Not Found',
    studentNumber: studentIdMatch ? studentIdMatch[1].trim() : 'Not Found',
    programName: programMatch
      ? programMatch[1].replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim()
      : 'Not Found',
    cgpa: cgpaMatch ? parseFloat(cgpaMatch[1]) : 0.00,
    creditsEarned,
    generatedDate: dateMatch
      ? dateMatch[1].trim()
      : new Date().toLocaleDateString('en-MY', { day: '2-digit', month: 'long', year: 'numeric' }),
    subjects: []
  };

  // Find all subjects using subject code pattern (supporting 2-5 letters, 3-5 digits)
  const subjectRegex = /\b([A-Z]{2,5}\d{3,5}[A-Z]?)\b([\s\S]+?)(?=\b[A-Z]{2,5}\d{3,5}[A-Z]?\b|\bCURRENT\b|\bCUMULATIVE\b|\bSESSION:\b|$)/gi;

  let match;
  while ((match = subjectRegex.exec(text)) !== null) {
    const code = match[1].toUpperCase();
    let details = match[2].replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();

    // Regex for: Name Credits Grade [Points] [Status]
    const detailsRegex = /^([\s\S]+?)\s+(\d)\s+([A-FTW][A-Z+-]?)(?:\s+([\d.]+))?(?:\s+(COMPLETED|PASSED|FAILED|CURRENT|IN[-\s]?PROGRESS|PLANNED|WITHDRAWN|REGISTERED|WD))?$/i;

    const detMatch = details.match(detailsRegex);
    if (detMatch) {
      const grade = detMatch[3].toUpperCase();
      const statusRaw = detMatch[5] ? detMatch[5].toUpperCase() : 'COMPLETED';

      let status = 'COMPLETED';
      if (statusRaw === 'CURRENT' || statusRaw === 'IN_PROGRESS' || statusRaw === 'REGISTERED') {
        status = 'CURRENT';
      } else if (statusRaw === 'FAILED' || grade === 'F') {
        status = 'FAILED';
      } else if (statusRaw === 'PLANNED') {
        status = 'PLANNED';
      } else if (statusRaw === 'WITHDRAWN' || statusRaw === 'WD' || grade === 'WD') {
        status = 'WITHDRAWN';
      }

      extracted.subjects.push({
        code,
        name: detMatch[1].trim(),
        creditHours: parseInt(detMatch[2]),
        grade,
        points: detMatch[4] ? parseFloat(detMatch[4]) : (GRADE_POINTS[grade] || 0),
        status
      });
    }
  }

  // Error Handling & Detailed Debugging
  if (extracted.subjects.length === 0) {
    const pagesCount = (text.match(/-- \d+ of \d+ --/gi) || []).length || 1;
    const charactersCount = text.length;
    throw new Error(
      'PDF loaded successfully\n' +
      'Pages detected: ' + pagesCount + '\n' +
      'Characters extracted: ' + charactersCount + '\n' +
      'Subjects matched: 0\n' +
      'Missing parser pattern'
    );
  }

  return extracted;
}

/**
 * PARSE ONLY — Extracts structured data from transcript text.
 * Does NOT perform any database writes. Use this during upload background processing.
 * The extracted JSON should be stored in Transcript.extractedData for review.
 * @param {number} studentId - Target student ID (unused here, kept for API consistency)
 * @param {string} text - Raw extracted text content
 * @returns {Promise<Object>} Structured metadata object with subjects array
 */
async function extractOnly(studentId, text) {
  return _parseText(text);
}

/**
 * PARSE + SYNC — Extracts structured data AND writes it to the StudentSubject DB table.
 * Use this ONLY when an admin/advisor approves a transcript upload.
 * @param {number} studentId - Target student ID
 * @param {string} text - Raw extracted text content
 * @returns {Promise<Object>} Extracted metadata object
 */
async function parseAndSyncTranscript(studentId, text) {
  const extracted = _parseText(text);

  // Database Sync
  const catalogSubjects = await prisma.subject.findMany();
  const subjectMap = {};
  catalogSubjects.forEach(s => {
    subjectMap[s.code.toUpperCase()] = s.id;
  });

  await prisma.$transaction(async (tx) => {
    for (const sub of extracted.subjects) {
      // Find or create subject catalog record
      let subjectId = subjectMap[sub.code.toUpperCase()];

      if (!subjectId) {
        const newSub = await tx.subject.create({
          data: {
            code: sub.code,
            name: sub.name,
            creditHours: sub.creditHours
          }
        });
        subjectId = newSub.id;
      }

      // Upsert StudentSubject relation record
      const existing = await tx.studentSubject.findFirst({
        where: { studentId, subjectId }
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
            subjectId,
            status: sub.status,
            grade: sub.status === 'COMPLETED' ? sub.grade : null
          }
        });
      }
    }
  });

  return extracted;
}

module.exports = {
  extractOnly,
  parseAndSyncTranscript
};
