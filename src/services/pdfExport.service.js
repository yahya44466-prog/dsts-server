const prisma = require('../config/db');
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');
const { calculateGPA, GRADE_POINTS } = require('./gpa.service');

function getAcademicStanding(cgpa) {
  if (cgpa >= 3.50) return 'FIRST CLASS';
  if (cgpa >= 3.00) return 'GOOD STANDING';
  if (cgpa >= 2.00) return 'SATISFACTORY';
  return 'PROBATION';
}

/**
 * Helper to draw page header & footer on all pages in a second pass.
 */
const drawHeaderAndFooter = (doc, student, generatedDate) => {
  const range = doc.bufferedPageRange();
  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 40;
  const contentW = pageW - margin * 2;

  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(i);

    // ── HEADER ──
    // Logo (left)
    const logoPath = path.join(__dirname, '../../../dsts-client/public/uni-logo.png');
    const logoPathAlt = path.join(__dirname, '../../../dsts-client/public/uni-logo-white.png');
    try {
      if (fs.existsSync(logoPath)) {
        doc.image(logoPath, margin, 20, { height: 40 });
      } else if (fs.existsSync(logoPathAlt)) {
        doc.image(logoPathAlt, margin, 20, { height: 40 });
      }
    } catch (_) {}

    // University name & title
    doc.fillColor('#1E3A8A') // Dark Blue primary
       .font('Helvetica-Bold')
       .fontSize(13)
       .text('UNIVERSITY OF CYBERJAYA', margin + 145, 22);

    doc.font('Helvetica')
       .fontSize(8.5)
       .fillColor('#4B5563') // Dark Gray secondary
       .text(`${student.faculty || 'Faculty of Business & Technology'} | Office of the Registrar`, margin + 145, 37);

    doc.font('Helvetica-Bold')
       .fontSize(10.5)
       .fillColor('#1E3A8A')
       .text('OFFICIAL ACADEMIC TRANSCRIPT', margin + 145, 50);

    doc.font('Helvetica')
       .fontSize(7.5)
       .fillColor('#6B7280')
       .text('Statement of Academic Record', margin + 145, 63);

    // Clean divider
    doc.moveTo(margin, 76)
       .lineTo(pageW - margin, 76)
       .lineWidth(1)
       .strokeColor('#E5E7EB')
       .stroke();

    // ── FOOTER ──
    doc.moveTo(margin, pageH - 50)
       .lineTo(pageW - margin, pageH - 50)
       .lineWidth(0.5)
       .strokeColor('#E5E7EB')
       .stroke();

    doc.font('Helvetica').fontSize(7.5).fillColor('#9CA3AF');
    
    // Left footer
    doc.text('University of Cyberjaya | Dynamic Subject Tracking System (DSTS)', margin, pageH - 42);
    
    // Center footer
    doc.text(`Page ${i + 1} of ${range.count}`, margin, pageH - 42, { align: 'center', width: contentW });
    
    // Right footer
    doc.text(`Generated on: ${generatedDate} | Confidential Academic Record`, margin, pageH - 42, { align: 'right', width: contentW });
  }
};

/**
 * Reusable table builder supporting page breaks, header repetition, and text wrapping.
 */
const drawSectionTable = (doc, title, headers, colWidths, rows, isCompletedSection = false, summaryData = null) => {
  const pageH = doc.page.height;
  const margin = 40;
  const contentW = doc.page.width - margin * 2;

  // Add Section Title
  if (doc.y > pageH - 80) {
    doc.addPage();
    doc.y = 90;
  }

  doc.y += 15;
  doc.font('Helvetica-Bold').fontSize(10).fillColor('#1E3A8A').text(title.toUpperCase(), margin, doc.y);
  doc.y += 14;

  const drawHeader = () => {
    doc.rect(margin, doc.y, contentW, 20).fillColor('#F3F4F6').fill();
    doc.rect(margin, doc.y, contentW, 20).lineWidth(0.5).strokeColor('#D1D5DB').stroke();

    let currentX = margin;
    headers.forEach((h, idx) => {
      const align = h.align || 'left';
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#374151');
      doc.text(
        h.name,
        currentX + 8,
        doc.y + 6,
        { width: colWidths[idx] - 16, align: align }
      );
      currentX += colWidths[idx];
    });
    doc.y += 20;
  };

  drawHeader();

  // Rows
  rows.forEach((row, rowIdx) => {
    // Measure string height for subject name (column 1)
    const nameWidth = colWidths[1] - 16;
    const nameText = row.name || '';
    const textHeight = doc.heightOfString(nameText, { width: nameWidth, size: 8 });
    const rowH = Math.max(20, textHeight + 10);

    if (doc.y > pageH - 70 - rowH) {
      doc.addPage();
      doc.y = 90;
      drawHeader();
    }

    // Alternating background
    if (rowIdx % 2 === 1) {
      doc.rect(margin, doc.y, contentW, rowH).fillColor('#F9FAFB').fill();
    }
    doc.rect(margin, doc.y, contentW, rowH).lineWidth(0.5).strokeColor('#E5E7EB').stroke();

    let currentX = margin;
    headers.forEach((h, idx) => {
      const align = h.align || 'left';
      const isBold = h.isBold || false;
      const key = h.key;
      let text = row[key] !== undefined && row[key] !== null ? String(row[key]) : '-';

      doc.font(isBold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).fillColor('#1F2937');
      doc.text(
        text,
        currentX + 8,
        doc.y + (rowH - 8) / 2, // vertical alignment
        { width: colWidths[idx] - 16, align: align }
      );
      currentX += colWidths[idx];
    });

    doc.y += rowH;
  });

  // GPA Summary for Completed Section
  if (isCompletedSection && summaryData) {
    const summaryH = 22;
    if (doc.y > pageH - 70 - summaryH) {
      doc.addPage();
      doc.y = 90;
    }
    doc.y += 5;
    doc.rect(margin, doc.y, contentW, summaryH).lineWidth(0.5).strokeColor('#1E3A8A').stroke();
    doc.rect(margin, doc.y, contentW, summaryH).fillColor('#EFF6FF').fill();

    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#1E3A8A');
    doc.text(
      `Credits Completed: ${summaryData.earnedCredits}   |   Current CGPA: ${summaryData.cgpa.toFixed(2)} / 4.00   |   Standing: ${getAcademicStanding(summaryData.cgpa)}`,
      margin + 12,
      doc.y + 7
    );
    doc.y += summaryH + 10;
  }
};

/**
 * Generates an official academic transcript PDF using PDFKit.
 * Writes output to response stream.
 * @param {number} studentId - Student identifier
 * @param {Object} res - Express response stream
 */
async function generateOfficialTranscriptPdf(studentId, res) {
  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: {
      user: { select: { name: true, email: true } },
      program: true,
      advisors: {
        include: {
          advisor: {
            include: {
              user: { select: { name: true } }
            }
          }
        }
      }
    }
  });

  if (!student) throw new Error('Student not found.');

  const studentSubjects = await prisma.studentSubject.findMany({
    where: { studentId },
    include: { subject: true }
  });

  // Fetch program subjects for recommended semesters
  const programSubjects = await prisma.programSubject.findMany({
    where: { programId: student.programId }
  });
  const recommendedSemMap = {};
  programSubjects.forEach(ps => {
    recommendedSemMap[ps.subjectId] = ps.recommendedSemester;
  });

  const advisorName = student.advisors?.[0]?.advisor?.user?.name || 'NOT ASSIGNED';
  const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
  const { earnedCredits, cgpa } = calculateGPA(completed);
  const generatedDate = new Date().toLocaleDateString('en-MY', { day: '2-digit', month: 'long', year: 'numeric' });

  // ── PDFKit Document Initialization ──
  const doc = new PDFDocument({ margin: 40, size: 'A4', bufferPages: true });
  const buffers = [];
  doc.on('data', chunk => buffers.push(chunk));
  doc.on('end', () => {
    const pdfData = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="official_transcript_${student.studentNumber}.pdf"`);
    res.send(pdfData);
  });

  const pageW = doc.page.width;
  const margin = 40;
  const contentW = pageW - margin * 2;

  // Start Content below Header on First Page
  doc.y = 90;

  // ── 1. STUDENT INFORMATION (Two-Column Table) ──
  const infoBoxH = 75;
  doc.rect(margin, doc.y, contentW, infoBoxH).lineWidth(0.5).strokeColor('#D1D5DB').stroke();
  doc.rect(margin, doc.y, contentW, infoBoxH).fillColor('#F9FAFB').fill();

  const boxY = doc.y + 8;
  const col1x = margin + 12;
  const col2x = margin + contentW / 2 + 10;

  const renderInfoLine = (x, y, label, value) => {
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#6B7280').text(label, x, y);
    doc.font('Helvetica').fontSize(9).fillColor('#1F2937').text(value || '—', x, y + 10, { width: contentW / 2 - 20, height: 11, ellipsis: true });
  };

  renderInfoLine(col1x, boxY,      'STUDENT NAME',   student.user.name.toUpperCase());
  renderInfoLine(col1x, boxY + 23, 'PROGRAMME',       student.program?.name?.toUpperCase() || '—');
  renderInfoLine(col1x, boxY + 46, 'ADVISOR',         advisorName.toUpperCase());

  renderInfoLine(col2x, boxY,      'STUDENT MATRIC ID', student.studentNumber);
  renderInfoLine(col2x, boxY + 23, 'INTAKE / COHORT', student.intake || '—');
  renderInfoLine(col2x, boxY + 46, 'ACADEMIC STANDING', getAcademicStanding(cgpa));

  doc.y += infoBoxH + 15;

  // ── 2. ACADEMIC SUMMARY ──
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#1E3A8A').text('CUMULATIVE ACADEMIC SUMMARY', margin, doc.y);
  doc.y += 12;

  const summaryCols = [
    { label: 'REQUIRED CREDITS', value: `${student.program?.totalCredits || 120}` },
    { label: 'CREDITS EARNED', value: `${earnedCredits}` },
    { label: 'REMAINING CREDITS', value: `${Math.max(0, (student.program?.totalCredits || 120) - earnedCredits)}` },
    { label: 'CUMULATIVE CGPA', value: `${cgpa.toFixed(2)} / 4.00` },
    { label: 'PROGRESS', value: `${Math.round((earnedCredits / (student.program?.totalCredits || 120)) * 100)}%` },
    { label: 'CURRENT SEMESTER', value: `Semester ${student.currentSemester || 1}` }
  ];

  const colW = contentW / 6;

  // Header row
  doc.rect(margin, doc.y, contentW, 16).fillColor('#F3F4F6').fill();
  doc.rect(margin, doc.y, contentW, 16).lineWidth(0.5).strokeColor('#D1D5DB').stroke();
  summaryCols.forEach((col, idx) => {
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#4B5563')
       .text(col.label, margin + idx * colW, doc.y + 5, { width: colW, align: 'center' });
  });
  doc.y += 16;

  // Value row
  doc.rect(margin, doc.y, contentW, 20).fillColor('#FFFFFF').fill();
  doc.rect(margin, doc.y, contentW, 20).lineWidth(0.5).strokeColor('#D1D5DB').stroke();
  summaryCols.forEach((col, idx) => {
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#1F2937')
       .text(col.value, margin + idx * colW, doc.y + 6, { width: colW, align: 'center' });
  });
  doc.y += 20;

  // ── 3. SUBJECT TABLES ──

  // completed
  const completedRows = studentSubjects
    .filter(s => s.status === 'COMPLETED')
    .map(s => ({
      code: s.subject.code,
      name: s.subject.name,
      creditHours: s.subject.creditHours,
      grade: s.grade || '-',
      gradePoint: s.grade && GRADE_POINTS[s.grade] !== undefined ? GRADE_POINTS[s.grade].toFixed(2) : '0.00',
      status: s.status
    }));

  await drawSectionTable(
    doc,
    '1. Completed Subjects',
    [
      { name: 'CODE', key: 'code', isBold: true },
      { name: 'SUBJECT NAME', key: 'name' },
      { name: 'CREDITS', key: 'creditHours', align: 'center' },
      { name: 'GRADE', key: 'grade', align: 'center' },
      { name: 'GRADE POINT', key: 'gradePoint', align: 'center' },
      { name: 'STATUS', key: 'status', align: 'right' }
    ],
    [75, 230, 50, 50, 50, 60],
    completedRows,
    true,
    { earnedCredits, cgpa }
  );

  // current
  const currentRows = studentSubjects
    .filter(s => s.status === 'CURRENT')
    .map(s => ({
      code: s.subject.code,
      name: s.subject.name,
      creditHours: s.subject.creditHours,
      status: s.status
    }));

  await drawSectionTable(
    doc,
    '2. Current Subjects (In Progress)',
    [
      { name: 'CODE', key: 'code', isBold: true },
      { name: 'SUBJECT NAME', key: 'name' },
      { name: 'CREDITS', key: 'creditHours', align: 'center' },
      { name: 'STATUS', key: 'status', align: 'right' }
    ],
    [85, 280, 70, 80],
    currentRows,
    false
  );

  // planned
  const plannedRows = studentSubjects
    .filter(s => s.status === 'PLANNED')
    .map(s => ({
      code: s.subject.code,
      name: s.subject.name,
      creditHours: s.subject.creditHours,
      recommendedSemester: recommendedSemMap[s.subjectId] ? `Semester ${recommendedSemMap[s.subjectId]}` : 'Unassigned'
    }));

  await drawSectionTable(
    doc,
    '3. Planned Subjects',
    [
      { name: 'CODE', key: 'code', isBold: true },
      { name: 'SUBJECT NAME', key: 'name' },
      { name: 'CREDITS', key: 'creditHours', align: 'center' },
      { name: 'RECOMMENDED TIMELINE', key: 'recommendedSemester', align: 'right' }
    ],
    [85, 250, 80, 100],
    plannedRows,
    false
  );

  // Draw Header and Footer in second pass
  drawHeaderAndFooter(doc, student, generatedDate);

  doc.end();
}

module.exports = {
  generateOfficialTranscriptPdf
};
