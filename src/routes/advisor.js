const express = require('express');
const router = express.Router();
const prisma = require('../config/db');

// @route   GET /api/advisors/:advisorId/dashboard
// @desc    Get advisor dashboard — their assigned students with academic summaries
// @access  Private (Advisor)
router.get('/:advisorId/dashboard', async (req, res, next) => {
  try {
    const advisorId = parseInt(req.params.advisorId);

    // 1. Fetch advisor profile
    const advisor = await prisma.advisor.findUnique({
      where: { id: advisorId },
      include: {
        user: { select: { name: true, email: true } }
      }
    });

    if (!advisor) {
      return res.status(404).json({ status: 'fail', message: 'Advisor not found' });
    }

    // 2. Fetch assigned students via AdvisorStudent junction
    const advisorStudents = await prisma.advisorStudent.findMany({
      where: { advisorId },
      include: {
        student: {
          include: {
            user: { select: { name: true, email: true } },
            program: true,
            subjects: {
              include: { subject: true }
            },
            studyPlans: {
              where: { isActive: true }
            }
          }
        }
      }
    });

    const gradePointsScale = {
      'A': 4.00, 'A-': 3.67, 'B+': 3.33, 'B': 3.00, 'B-': 2.67,
      'C+': 2.33, 'C': 2.00, 'D': 1.00, 'F': 0.00
    };

    // 3. Compile academic summary for each student
    const students = advisorStudents.map(({ student }) => {
      let earnedCredits = 0;
      let totalGradeWeightedPoints = 0;
      let totalCompletedCreditsForGpa = 0;

      student.subjects.forEach(record => {
        if (record.status === 'COMPLETED') {
          earnedCredits += record.subject.creditHours;
          const gradePoint = gradePointsScale[record.grade];
          if (gradePoint !== undefined) {
            totalGradeWeightedPoints += gradePoint * record.subject.creditHours;
            totalCompletedCreditsForGpa += record.subject.creditHours;
          }
        }
      });

      const totalCredits = student.program?.totalCredits || 120;
      const progressPercent = Math.round((earnedCredits / totalCredits) * 100);
      const cgpa = totalCompletedCreditsForGpa > 0
      ? parseFloat((totalGradeWeightedPoints / totalCompletedCreditsForGpa).toFixed(2))
      : 0.00;

      // Graduation eligibility
      const totalSubjects = student.subjects.length;
      const completedSubjects = student.subjects.filter(s => s.status === 'COMPLETED').length;
      const isEligibleToGraduate = earnedCredits >= totalCredits && cgpa >= 2.00 && completedSubjects >= totalSubjects;

      const activePlan = student.studyPlans?.[0] || null;
      const studyPlanStatus = activePlan ? activePlan.status : 'PENDING';

      return {
        id: student.id,
        studentNumber: student.studentNumber,
        name: student.user.name,
        email: student.user.email,
        programName: student.program?.name || 'N/A',
        programCode: student.program?.code || 'N/A',
        currentSemester: student.currentSemester,
        status: student.status,
        totalCredits,
        earnedCredits,
        progressPercent,
        cgpa,
        completedSubjects,
        totalSubjects,
        isEligibleToGraduate,
        studyPlanStatus
      };
    });

    // 4. Compute aggregate cohort stats
    const totalAssigned = students.length;
    const averageCgpa = totalAssigned > 0
      ? parseFloat((students.reduce((acc, s) => acc + s.cgpa, 0) / totalAssigned).toFixed(2))
      : 0.00;
    const averageProgress = totalAssigned > 0
      ? Math.round(students.reduce((acc, s) => acc + s.progressPercent, 0) / totalAssigned)
      : 0;
    const atRiskStudents = students.filter(s => s.cgpa < 2.00 && s.cgpa > 0).length;
    const eligibleToGraduate = students.filter(s => s.isEligibleToGraduate).length;

    return res.status(200).json({
      status: 'success',
      data: {
        advisor: {
          id: advisor.id,
          name: advisor.user.name,
          email: advisor.user.email,
          department: advisor.department
        },
        stats: {
          totalAssigned,
          averageCgpa,
          averageProgress,
          atRiskStudents,
          eligibleToGraduate
        },
        students
      }
    });

  } catch (error) {
    next(error);
  }
});

module.exports = router;
