const prisma = require('../config/db');

const GRADE_POINTS = {
  'A': 4.00, 'A-': 3.67, 'B+': 3.33, 'B': 3.00, 'B-': 2.67,
  'C+': 2.33, 'C': 2.00, 'C-': 1.67, 'D+': 1.33, 'D': 1.00,
  'D-': 0.67, 'F': 0.00, 'TL': 0.00, 'WD': 0.00
};

/**
 * Calculates earned credits and CGPA for a list of student subjects.
 * Filters internally for status === 'COMPLETED' to ensure robust calculations.
 * @param {Array} studentSubjects - List of student subject records
 * @returns {Object} { earnedCredits, cgpa }
 */
function calculateGPA(studentSubjects = []) {
  const completed = studentSubjects.filter(s => s.status === 'COMPLETED');
  
  let earnedCredits = 0;
  let totalPoints = 0;
  let gpaCredits = 0;

  completed.forEach(s => {
    const credits = s.subject?.creditHours || s.creditHours || 0;
    const grade = s.grade ? s.grade.toUpperCase() : null;

    if (grade) {
      const gp = GRADE_POINTS[grade];
      if (gp !== undefined) {
        // Earned credits only include passing grades (GPA > 0)
        if (gp > 0) {
          earnedCredits += credits;
        }

        // Divisor for GPA calculation excludes WD and TL
        if (grade !== 'WD' && grade !== 'TL') {
          totalPoints += gp * credits;
          gpaCredits += credits;
        }
      }
    }
  });

  const cgpa = gpaCredits > 0 ? parseFloat((totalPoints / gpaCredits).toFixed(2)) : 0.00;
  return { earnedCredits, cgpa };
}

module.exports = {
  calculateGPA,
  GRADE_POINTS
};
