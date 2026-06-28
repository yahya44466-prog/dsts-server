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
      program: true
    }
  });

  if (!student) throw new Error('Student not found.');

  const studentSubjects = await prisma.studentSubject.findMany({
    where: { studentId },
    include: { subject: true, semester: true }
  });

  // Calculate CGPA dynamically
  const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
  const { earnedCredits, cgpa } = calculateGPA(completed);

  // Group by semester label
  const semesterGroups = {};
  studentSubjects.forEach(s => {
    const semName = s.semester ? s.semester.name : 'Unassigned / Electives';
    if (!semesterGroups[semName]) semesterGroups[semName] = [];
    semesterGroups[semName].push(s);
  });

  const generatedDate = new Date().toLocaleDateString('en-MY', { day: '2-digit', month: 'long', year: 'numeric' });

  // ── PDFKit Document ──────────────────────────────────────────────────────
  const doc = new PDFDocument({ margin: 55, size: 'A4' });
  const buffers = [];
  doc.on('data', chunk => buffers.push(chunk));
  doc.on('end', () => {
    const pdfData = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="official_transcript_${student.studentNumber}.pdf"`);
    res.send(pdfData);
  });

  const pageW    = doc.page.width;
  const pageH    = doc.page.height;
  const margin   = 55;
  const contentW = pageW - margin * 2;

  // Header Band
  doc.rect(0, 0, pageW, 110).fill('#3730A3');

  // Logo
  const logoPath = path.join(__dirname, '../../../dsts-client/public/uni-logo-white.png');
  const logoPathAlt = path.join(__dirname, '../../../dsts-client/public/uni-logo.png');
  try {
    if (fs.existsSync(logoPath)) {
      doc.image(logoPath, margin, 20, { height: 46, fit: [140, 60] });
    } else if (fs.existsSync(logoPathAlt)) {
      doc.image(logoPathAlt, margin, 20, { height: 46, fit: [140, 60] });
    }
  } catch (_) {}

  // University name & title
  doc.fillColor('#FFFFFF')
     .font('Helvetica-Bold')
     .fontSize(14)
     .text('UNIVERSITY OF CYBERJAYA', margin + 175, 28);
  doc.font('Helvetica')
     .fontSize(9.5)
     .fillColor('#C7D2FE')
     .text(`${student.faculty || 'Faculty of Business & Technology'} | Office of the Registrar`, margin + 175, 46);
  doc.font('Helvetica-Bold')
     .fontSize(11)
     .fillColor('#FFFFFF')
     .text('OFFICIAL ACADEMIC TRANSCRIPT', margin + 175, 68);
  doc.font('Helvetica')
     .fontSize(8)
     .fillColor('#C7D2FE')
     .text('Statement of Academic Record', margin + 175, 83);

  doc.y = 125;

  // Student Info Box
  doc.rect(margin, doc.y, contentW, 80).fillColor('#F8FAFC').fill();
  doc.rect(margin, doc.y, contentW, 80).lineWidth(0.5).strokeColor('#E2E8F0').stroke();

  const boxY = doc.y + 10;
  const col1x = margin + 12;
  const col2x = margin + contentW / 2 + 10;

  const infoLabel = (x, y, label, value) => {
    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#64748B').text(label, x, y);
    doc.font('Helvetica').fontSize(9.5).fillColor('#0F172A').text(value || '—', x, y + 11);
  };

  infoLabel(col1x, boxY,      'STUDENT NAME',   student.user.name.toUpperCase());
  infoLabel(col1x, boxY + 34, 'PROGRAMME',       student.program?.name?.toUpperCase() || '—');
  infoLabel(col2x, boxY,      'STUDENT MATRIC ID', student.studentNumber);
  infoLabel(col2x, boxY + 34, 'INTAKE / COHORT', student.intake || '—');

  doc.y = 125 + 80 + 14;

  // Summary Row
  const chipW = (contentW - 16) / 3;
  const drawSummaryChip = (x, label, value) => {
    doc.rect(x, doc.y, chipW, 46).fillColor('#F1F5F9').fill();
    doc.font('Helvetica-Bold').fontSize(7).fillColor('#64748B').text(label, x + 10, doc.y + 10);
    doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#3730A3').text(value, x + 10, doc.y + 22);
  };

  drawSummaryChip(margin,                 'CREDITS EARNED',  `${earnedCredits} cr`);
  drawSummaryChip(margin + chipW + 8,     'CUMULATIVE CGPA', `${cgpa.toFixed(2)} / 4.00`);
  drawSummaryChip(margin + chipW * 2 + 16, 'DATE GENERATED',  generatedDate);

  doc.y += 46 + 25;

  // Semester Sections
  Object.keys(semesterGroups).forEach(semName => {
    const subjects = semesterGroups[semName];
    if (subjects.length === 0) return;

    doc.font('Helvetica-Bold').fontSize(10.5).fillColor('#1E293B').text(semName.toUpperCase(), margin, doc.y);
    doc.y += 12;

    // Table Header
    doc.rect(margin, doc.y, contentW, 20).fillColor('#F8FAFC').fill();
    doc.rect(margin, doc.y, contentW, 20).lineWidth(0.5).strokeColor('#E2E8F0').stroke();

    doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#475569');
    doc.text('CODE',         margin + 10,   doc.y + 6);
    doc.text('SUBJECT NAME', margin + 100,  doc.y + 6);
    doc.text('CR HRS',       margin + 310,  doc.y + 6);
    doc.text('GRADE',        margin + 360,  doc.y + 6);
    doc.text('GR.POINT',     doc.page.width - margin - 100, doc.y + 6, { width: 50, align: 'right' });
    doc.text('STATUS',       doc.page.width - margin - 50,  doc.y + 6, { width: 40, align: 'right' });

    doc.y += 20;

    // Table Rows
    subjects.forEach((s, rowIdx) => {
      if (doc.y > pageH - 95) {
        doc.addPage();
        doc.y = 50; // top padding
      }

      if (rowIdx % 2 === 1) {
        doc.rect(margin, doc.y, contentW, 20).fillColor('#F8FAFC').fill();
      }

      doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#312E81').text(s.subject.code, margin + 10, doc.y + 6);
      doc.font('Helvetica').fontSize(8.5).fillColor('#334155').text(s.subject.name, margin + 100, doc.y + 6, { width: 200, height: 11, ellipsis: true });
      doc.font('Helvetica').fontSize(8.5).fillColor('#334155').text(s.subject.creditHours.toString(), margin + 310, doc.y + 6);

      const pass = s.status === 'COMPLETED';
      doc.font('Helvetica-Bold')
         .fontSize(8.5)
         .fillColor(s.status === 'FAILED' ? '#EF4444' : (pass ? '#10B981' : '#F59E0B'))
         .text(s.grade || '-', margin + 360, doc.y + 6);

      const gp = s.grade ? GRADE_POINTS[s.grade] : null;
      doc.font('Helvetica')
         .fontSize(8.5)
         .fillColor('#334155')
         .text(gp !== null && gp !== undefined ? gp.toFixed(2) : '—', doc.page.width - margin - 100, doc.y + 6, { width: 50, align: 'right' });

      doc.font('Helvetica-Bold')
         .fontSize(8)
         .fillColor(s.status === 'COMPLETED' ? '#059669' : (s.status === 'FAILED' ? '#DC2626' : '#D97706'))
         .text(s.status, doc.page.width - margin - 50, doc.y + 6, { width: 40, align: 'right' });

      doc.y += 20;
    });

    // Calculate Semester GPA
    const semCompleted = subjects.filter(s => s.status === 'COMPLETED');
    const { cgpa: semGpa } = calculateGPA(semCompleted);
    
    doc.y += 5;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor('#334155');
    doc.text(`Semester GPA: ${semGpa.toFixed(2)}`, doc.page.width - margin - 150, doc.y, { width: 140, align: 'right' });
    doc.y += 18;
  });

  // Cumulative Summary Box
  if (doc.y > pageH - 120) {
    doc.addPage();
    doc.y = 50;
  }

  doc.y += 15;
  doc.rect(margin, doc.y, contentW, 46).lineWidth(0.5).strokeColor('#3730A3').stroke();
  doc.rect(margin, doc.y, contentW, 46).fillColor('#EEF2FF').fill();

  doc.font('Helvetica-Bold').fontSize(8).fillColor('#3730A3').text('CUMULATIVE ACADEMIC SUMMARY', margin + 12, doc.y + 8);
  doc.font('Helvetica').fontSize(8.5).fillColor('#1E1B4B').text(
    `Total Credits Earned: ${earnedCredits}    |    Cumulative GPA (CGPA): ${cgpa.toFixed(2)} / 4.00    |    Academic Standing: ${getAcademicStanding(cgpa)}`,
    margin + 12,
    doc.y + 22
  );

  // Legal Footer
  doc.y = pageH - 60;
  doc.moveTo(margin, doc.y).lineTo(pageW - margin, doc.y).lineWidth(0.5).strokeColor('#E2E8F0').stroke();
  doc.font('Helvetica').fontSize(7.5).fillColor('#94A3B8').text(
    `This transcript was generated electronically by the DSTS Academic Portal on ${generatedDate}. For official verification, contact the Registrar's Office at University of Cyberjaya.`,
    margin,
    doc.y + 10,
    { align: 'center', width: contentW }
  );

  doc.end();
}

module.exports = {
  generateOfficialTranscriptPdf
};
