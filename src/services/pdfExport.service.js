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
 * Generates a clean, professional, university-style academic transcript PDF.
 * Writes output directly to response stream.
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
    include: { subject: true, semester: true }
  });

  // Extract advisor name
  const advisorName = student.advisors?.[0]?.advisor?.user?.name || 'NOT ASSIGNED';

  // Calculate CGPA dynamically
  const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
  const current = studentSubjects.filter(s => s.status === 'CURRENT');
  const planned = studentSubjects.filter(s => s.status === 'PLANNED');

  const { earnedCredits, cgpa } = calculateGPA(completed);
  const totalCredits = student.program?.totalCredits || 120;
  const remainingCredits = Math.max(0, totalCredits - earnedCredits);
  const progress = Math.min(100, Math.round((earnedCredits / totalCredits) * 100));

  const generatedDate = new Date().toLocaleDateString('en-MY', { day: '2-digit', month: 'long', year: 'numeric' });

  // ── PDFKit Document ──────────────────────────────────────────────────────
  const doc = new PDFDocument({
    margins: { top: 40, bottom: 15, left: 40, right: 40 },
    size: 'A4',
    bufferPages: true
  });
  const buffers = [];
  doc.on('data', chunk => buffers.push(chunk));
  doc.on('end', () => {
    const pdfData = Buffer.concat(buffers);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="official_transcript_${student.studentNumber}.pdf"`);
    res.send(pdfData);
  });

  const pageW = doc.page.width;
  const pageH = doc.page.height;
  const margin = 40;
  const contentW = pageW - margin * 2;

  // Drawing function to repeat headers & footer on all pages
  const drawPageDecorations = (pageNum, totalPages) => {
    doc.fillColor('#1E3A8A');
    // Divider line below header
    doc.lineWidth(1).strokeColor('#CBD5E1').moveTo(margin, 95).lineTo(pageW - margin, 95).stroke();

    // Header layout
    if (pageNum === 1) {
      // University Logo (left)
      const logoPath = path.join(__dirname, '../../../dsts-client/public/uni-logo.png');
      const logoPathAlt = path.join(__dirname, '../../../dsts-client/public/uni-logo-white.png');
      try {
        if (fs.existsSync(logoPath)) {
          doc.image(logoPath, margin, 25, { fit: [120, 50] });
        } else if (fs.existsSync(logoPathAlt)) {
          doc.image(logoPathAlt, margin, 25, { fit: [120, 50] });
        } else {
          // Fallback box if no logo found
          doc.rect(margin, 25, 120, 50).fillColor('#F1F5F9').fill();
          doc.fillColor('#475569').font('Helvetica-Bold').fontSize(10).text('UNIVERSITY LOGO', margin + 10, 45);
        }
      } catch (_) {}

      // Header Typography
      doc.fillColor('#1E3A8A')
         .font('Helvetica-Bold')
         .fontSize(15)
         .text('UNIVERSITY OF CYBERJAYA', margin + 140, 28);
      doc.font('Helvetica')
         .fontSize(9)
         .fillColor('#475569')
         .text('Faculty of Computing & IT | Office of the Registrar', margin + 140, 46);
      doc.font('Helvetica-Bold')
         .fontSize(11)
         .fillColor('#0F172A')
         .text('OFFICIAL ACADEMIC TRANSCRIPT', margin + 140, 64);
      doc.font('Helvetica')
         .fontSize(8)
         .fillColor('#64748B')
         .text('Statement of Academic Record', margin + 140, 78);
    } else {
      // Page 2+ Compact Header
      doc.fillColor('#1E3A8A')
         .font('Helvetica-Bold')
         .fontSize(10)
         .text('UNIVERSITY OF CYBERJAYA', margin, 35);
      doc.font('Helvetica-Bold')
         .fontSize(9)
         .fillColor('#0F172A')
         .text('OFFICIAL ACADEMIC TRANSCRIPT', margin, 50);
      doc.font('Helvetica')
         .fontSize(8)
         .fillColor('#64748B')
         .text('Faculty of Computing & IT | Statement of Academic Record', margin, 65);
    }

    // Footer text
    const footerY = pageH - 30;
    doc.lineWidth(0.5).strokeColor('#CBD5E1').moveTo(margin, footerY - 5).lineTo(pageW - margin, footerY - 5).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor('#64748B');
    doc.text('University of Cyberjaya', margin, footerY, { align: 'left' });
    doc.text('Confidential Academic Record', margin, footerY, { align: 'center', width: contentW });
    doc.text(`Generated on: 29 June 2026 | Page ${pageNum} of ${totalPages}`, margin, footerY, { align: 'right', width: contentW });
  };

  doc.y = 110;

  // --- Student Information (Two-Column Table Style) ---
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1E3A8A').text('STUDENT INFORMATION', margin, doc.y);
  doc.y += 6;
  const infoTableY = doc.y;
  doc.rect(margin, infoTableY, contentW, 72).fillColor('#F8FAFC').fill();
  doc.rect(margin, infoTableY, contentW, 72).lineWidth(0.5).strokeColor('#E2E8F0').stroke();

  const drawInfoRow = (y, leftLabel, leftVal, rightLabel, rightVal) => {
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#475569').text(leftLabel, margin + 10, y);
    doc.font('Helvetica').fontSize(8.5).fillColor('#0F172A').text(leftVal, margin + 90, y);
    
    doc.font('Helvetica-Bold').fontSize(8).fillColor('#475569').text(rightLabel, margin + 270, y);
    doc.font('Helvetica').fontSize(8.5).fillColor('#0F172A').text(rightVal, margin + 370, y);
  };

  drawInfoRow(infoTableY + 8,  'Student Name:', student.user.name.toUpperCase(), 'Student ID:', student.studentNumber);
  drawInfoRow(infoTableY + 24, 'Programme:', student.program?.name || '—', 'Intake:', student.intake || '—');
  drawInfoRow(infoTableY + 40, 'Advisor:', advisorName.toUpperCase(), 'Academic Standing:', getAcademicStanding(cgpa));
  drawInfoRow(infoTableY + 56, 'Credits Earned:', `${earnedCredits} Credits`, 'Current CGPA:', `${cgpa.toFixed(2)} / 4.00`);

  doc.y = infoTableY + 72 + 15;

  // --- Academic Summary (Compact summary table) ---
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1E3A8A').text('ACADEMIC SUMMARY', margin, doc.y);
  doc.y += 6;
  const summaryY = doc.y;
  doc.rect(margin, summaryY, contentW, 36).fillColor('#F1F5F9').fill();
  doc.rect(margin, summaryY, contentW, 36).lineWidth(0.5).strokeColor('#CBD5E1').stroke();

  const colW = contentW / 6;
  const drawSummaryCell = (idx, label, value) => {
    const x = margin + idx * colW;
    doc.font('Helvetica-Bold').fontSize(6.5).fillColor('#64748B').text(label, x + 5, summaryY + 8, { width: colW - 10, align: 'center' });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1E3A8A').text(value, x + 5, summaryY + 18, { width: colW - 10, align: 'center' });
  };

  drawSummaryCell(0, 'TOTAL CREDITS REQ', `${totalCredits}`);
  drawSummaryCell(1, 'CREDITS COMPLETED', `${earnedCredits}`);
  drawSummaryCell(2, 'REMAINING CREDITS', `${remainingCredits}`);
  drawSummaryCell(3, 'CURRENT CGPA', `${cgpa.toFixed(2)}`);
  drawSummaryCell(4, 'GRADUATION PROGRESS', `${progress}%`);
  drawSummaryCell(5, 'CURRENT SEMESTER', `Sem ${student.currentSemester || 1}`);

  doc.y = summaryY + 36 + 20;

  // Helper to draw clean table with dynamic pagination
  const drawSubjectTable = (title, headers, widths, data, type) => {
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#1E3A8A').text(title, margin, doc.y);
    doc.y += 6;

    // Header row
    const headerY = doc.y;
    doc.rect(margin, headerY, contentW, 18).fillColor('#E2E8F0').fill();
    doc.rect(margin, headerY, contentW, 18).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
    
    let currentX = margin;
    headers.forEach((h, i) => {
      doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155').text(h, currentX + 6, headerY + 5, { width: widths[i] - 12 });
      currentX += widths[i];
    });
    doc.y += 18;

    // Data rows
    data.forEach((row, rowIdx) => {
      // Check page overflow
      if (doc.y > pageH - 70) {
        doc.addPage();
        doc.y = 110; // Top content Y after compact header
        
        // Repeat table header on new page
        const newHeaderY = doc.y;
        doc.rect(margin, newHeaderY, contentW, 18).fillColor('#E2E8F0').fill();
        doc.rect(margin, newHeaderY, contentW, 18).lineWidth(0.5).strokeColor('#CBD5E1').stroke();
        
        let repeatX = margin;
        headers.forEach((h, i) => {
          doc.font('Helvetica-Bold').fontSize(8).fillColor('#334155').text(h, repeatX + 6, newHeaderY + 5, { width: widths[i] - 12 });
          repeatX += widths[i];
        });
        doc.y += 18;
      }

      const rowY = doc.y;
      // Alternate row backgrounds
      if (rowIdx % 2 === 1) {
        doc.rect(margin, rowY, contentW, 18).fillColor('#F8FAFC').fill();
      }
      doc.rect(margin, rowY, contentW, 18).lineWidth(0.3).strokeColor('#E2E8F0').stroke();

      let cellX = margin;
      const cells = [];
      if (type === 'COMPLETED') {
        cells.push(row.subject.code);
        cells.push(row.subject.name);
        cells.push(row.subject.creditHours.toString());
        cells.push(row.grade || '-');
        const gp = row.grade ? GRADE_POINTS[row.grade] : null;
        cells.push(gp !== null && gp !== undefined ? gp.toFixed(2) : '-');
        cells.push(row.status);
      } else if (type === 'CURRENT') {
        cells.push(row.subject.code);
        cells.push(row.subject.name);
        cells.push(row.subject.creditHours.toString());
        cells.push(row.status);
      } else if (type === 'PLANNED') {
        cells.push(row.subject.code);
        cells.push(row.subject.name);
        cells.push(row.subject.creditHours.toString());
        cells.push(`Semester ${row.recommendedSemester || row.semester?.name || 'Planned'}`);
      }

      cells.forEach((val, i) => {
        doc.font('Helvetica').fontSize(8).fillColor('#0F172A').text(val, cellX + 6, rowY + 5, { width: widths[i] - 12, height: 10, ellipsis: true });
        cellX += widths[i];
      });

      doc.y += 18;
    });
  };

  // 1. Completed Subjects Section
  drawSubjectTable(
    'COMPLETED SUBJECTS',
    ['CODE', 'SUBJECT NAME', 'CREDITS', 'GRADE', 'GRADE POINT', 'STATUS'],
    [70, 185, 50, 60, 80, 70],
    completed,
    'COMPLETED'
  );

  // Draw GPA Summary box immediately below completed subjects table
  if (doc.y > pageH - 95) {
    doc.addPage();
    doc.y = 110;
  }
  doc.y += 5;
  doc.rect(margin + contentW - 200, doc.y, 200, 48).fillColor('#EEF2FF').fill();
  doc.rect(margin + contentW - 200, doc.y, 200, 48).lineWidth(0.5).strokeColor('#C7D2FE').stroke();
  doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#4338CA').text('SEMESTER GPA & SUMMARY', margin + contentW - 190, doc.y + 6);
  doc.font('Helvetica').fontSize(8).fillColor('#1E1B4B').text(`Semester GPA: ${cgpa.toFixed(2)}\nCurrent CGPA: ${cgpa.toFixed(2)}\nTotal Completed Credits: ${earnedCredits} cr`, margin + contentW - 190, doc.y + 16);
  doc.y += 48 + 20;

  // 2. Current Subjects Section
  if (current.length > 0) {
    if (doc.y > pageH - 95) {
      doc.addPage();
      doc.y = 110;
    }
    drawSubjectTable(
      'CURRENT SUBJECTS (IN PROGRESS)',
      ['CODE', 'SUBJECT NAME', 'CREDITS', 'STATUS'],
      [70, 265, 80, 100],
      current,
      'CURRENT'
    );
    doc.y += 20;
  }

  // 3. Planned Subjects Section
  if (planned.length > 0) {
    if (doc.y > pageH - 95) {
      doc.addPage();
      doc.y = 110;
    }
    drawSubjectTable(
      'PLANNED ROADMAP SUBJECTS',
      ['CODE', 'SUBJECT NAME', 'CREDITS', 'RECOMMENDED SEMESTER'],
      [70, 265, 80, 100],
      planned,
      'PLANNED'
    );
  }

  // Write headers & page numbers on all buffered pages
  const totalPages = doc.bufferedPageRange().count;
  for (let i = 0; i < totalPages; i++) {
    doc.switchToPage(i);
    drawPageDecorations(i + 1, totalPages);
  }

  doc.end();
}

module.exports = {
  generateOfficialTranscriptPdf
};
