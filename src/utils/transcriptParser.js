/**
 * transcriptParser.js
 * Parses an uploaded transcript PDF buffer using pdf-parse.
 * Uses flexible whitespace-tolerant regex patterns.
 */
const pdf = require('pdf-parse');

const GRADE_POINTS = {
  'A': 4.00, 'A-': 3.67, 'B+': 3.33, 'B': 3.00, 'B-': 2.67,
  'C+': 2.33, 'C': 2.00, 'C-': 1.67, 'D+': 1.33, 'D': 1.00,
  'D-': 0.67, 'F': 0.00, 'TL': 0.00, 'WD': 0.00
};

async function parseTranscriptPdf(pdfBuffer) {
  // 1. Validate buffer is a real PDF (%PDF magic bytes)
  if (!pdfBuffer || pdfBuffer.length < 5) {
    throw new Error('Please upload a valid PDF transcript.');
  }
  const magic = pdfBuffer.slice(0, 5).toString('ascii');
  if (!magic.startsWith('%PDF')) {
    throw new Error('Please upload a valid PDF transcript.');
  }

  let data;
  try {
    // 2. CORRECT usage: pdf-parse exports a single async function
    data = await pdf(pdfBuffer);
  } catch (err) {
    console.error('[TranscriptParser] pdf-parse failed:', err.message);
    throw new Error('We could not read this transcript. Please upload a text-based PDF (not a scanned image).');
  }

  const text = data.text || '';

  if (!text.trim()) {
    throw new Error(
      'This PDF appears to be image-based (scanned). ' +
      'Please upload a text-based PDF transcript.'
    );
  }

  // 3. Extract student metadata — flexible separators (colon, pipe, tab, space)
  const sep = '[:\\|\\s]+';

  const nameMatch      = text.match(new RegExp(`(?:NAME|STUDENT\\s*NAME)${sep}([^\\n\\r]{2,60})`, 'i'));
  const studentIdMatch = text.match(new RegExp(`(?:STUDENT\\s*ID|MATRIC\\s*(?:NO|NUMBER|ID)|ID\\s*NO)${sep}([^\\n\\r\\s]{4,20})`, 'i'));
  const programMatch   = text.match(new RegExp(`(?:PROGRAM(?:ME)?|PROGRAMME|COURSE)${sep}([^\\n\\r]{3,80})`, 'i'));
  const facultyMatch   = text.match(new RegExp(`(?:FACULTY|SCHOOL|DEPARTMENT|DEPT)${sep}([^\\n\\r]{3,80})`, 'i'));
  const intakeMatch    = text.match(new RegExp(`(?:INTAKE|COHORT|SESSION|BATCH)${sep}([^\\n\\r]{3,40})`, 'i'));

  // GPA/CGPA — look for numbers like 3.50 near the labels
  const cgpaMatch = text.match(/CGPA\s*[:\|]?\s*([\d]+\.[\d]{1,2})/i);
  const gpaMatch  = text.match(/(?:^|\s|,)GPA\s*[:\|]?\s*([\d]+\.[\d]{1,2})/im);

  const extracted = {
    studentName:   nameMatch      ? nameMatch[1].trim()      : '',
    studentNumber: studentIdMatch ? studentIdMatch[1].trim() : '',
    programName:   programMatch   ? programMatch[1].trim()   : '',
    faculty:       facultyMatch   ? facultyMatch[1].trim()   : '',
    intake:        intakeMatch    ? intakeMatch[1].trim()    : '',
    gpa:           gpaMatch       ? parseFloat(gpaMatch[1])  : 0.00,
    cgpa:          cgpaMatch      ? parseFloat(cgpaMatch[1]) : 0.00,
    subjects:      []
  };

  // 4. Subject extraction — handle both tab-separated and space-separated formats
  // Strategy: look for lines starting with a subject code pattern
  const lines = text.split(/\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Pattern: CODE  Subject Name  Credits  Grade  GradePoint  Status
    // Handles both tab and multi-space separators
    const subjectMatch = trimmed.match(
      /^([A-Z]{2,5}\d{3,5}[A-Z]?)\s{1,10}(.+?)\s{1,10}(\d)\s{1,10}([A-FT][A-Z+-]?)\s{1,10}([\d.]+)\s{0,10}(COMPLETED|PASSED|FAILED|CURRENT|IN[-\s]?PROGRESS|PLANNED|WITHDRAWN|REGISTERED|WD)?/i
    );

    if (subjectMatch) {
      const grade  = subjectMatch[4].trim().toUpperCase();
      const status = subjectMatch[6]
        ? subjectMatch[6].trim().toUpperCase().replace(/[-\s]/g, '_')
        : 'COMPLETED';

      extracted.subjects.push({
        code:        subjectMatch[1].trim().toUpperCase(),
        name:        subjectMatch[2].trim().replace(/\s{2,}/g, ' '),
        creditHours: parseInt(subjectMatch[3]),
        grade:       grade,
        points:      GRADE_POINTS[grade] !== undefined
                       ? GRADE_POINTS[grade]
                       : parseFloat(subjectMatch[5]) || 0,
        status:      status
      });
      continue;
    }

    // Fallback: simpler pattern — code + at least one other field
    const simpleMatch = trimmed.match(
      /^([A-Z]{2,5}\d{3,5}[A-Z]?)\s+(.+?)\s+(\d)\s+([A-FT][A-Z+-]?)/i
    );

    if (simpleMatch) {
      const grade = simpleMatch[4].trim().toUpperCase();
      extracted.subjects.push({
        code:        simpleMatch[1].trim().toUpperCase(),
        name:        simpleMatch[2].trim().replace(/\s{2,}/g, ' '),
        creditHours: parseInt(simpleMatch[3]),
        grade:       grade,
        points:      GRADE_POINTS[grade] !== undefined ? GRADE_POINTS[grade] : 0,
        status:      'COMPLETED'
      });
    }
  }

  // 5. Partial success: if we got at least a student name or ID, return what we have
  if (!extracted.studentName && !extracted.studentNumber && extracted.subjects.length === 0) {
    throw new Error(
      'We could not extract any data from this transcript. ' +
      'Please ensure it is a text-based PDF (not a scanned image or photo).'
    );
  }

  return extracted;
}

module.exports = { parseTranscriptPdf };
