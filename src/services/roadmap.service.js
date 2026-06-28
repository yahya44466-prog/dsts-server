const prisma = require('../config/db');

/**
 * Automatically evaluates prerequisites and generates/saves a study plan for future semesters.
 * @param {number} studentId - Student identifier
 * @returns {Promise<Object>} Created study plan record
 */
async function generateStudyPlan(studentId) {
  return await prisma.$transaction(async (tx) => {
    const student = await tx.student.findUnique({
      where: { id: studentId },
      include: { program: true }
    });

    if (!student) throw new Error('Student not found');

    const programSubjects = await tx.programSubject.findMany({
      where: { programId: student.programId },
      include: { subject: true }
    });

    const studentSubjects = await tx.studentSubject.findMany({
      where: { studentId },
      include: { subject: true, semester: true }
    });

    const completedSubjectIds = new Set(
      studentSubjects.filter(s => s.status === 'COMPLETED').map(s => s.subjectId)
    );
    const inProgressOrCompletedIds = new Set(
      studentSubjects.filter(s => ['COMPLETED', 'CURRENT'].includes(s.status)).map(s => s.subjectId)
    );

    const prerequisites = await tx.subjectPrerequisite.findMany();
    const prereqMap = {};
    prerequisites.forEach(p => {
      if (!prereqMap[p.subjectId]) prereqMap[p.subjectId] = [];
      prereqMap[p.subjectId].push(p.prerequisiteSubjectId);
    });

    const eligibleSubjects = [];
    for (const ps of programSubjects) {
      const subjectId = ps.subjectId;
      if (inProgressOrCompletedIds.has(subjectId)) continue;

      const reqs = prereqMap[subjectId] || [];
      const allMet = reqs.every(prereqId => completedSubjectIds.has(prereqId));
      if (allMet) {
        eligibleSubjects.push(ps);
      }
    }

    const nextSemester = student.currentSemester ? student.currentSemester + 1 : 1;

    await tx.studyPlan.updateMany({
      where: { studentId: student.id, isActive: true },
      data: { isActive: false }
    });

    const newPlan = await tx.studyPlan.create({
      data: {
        studentId: student.id,
        name: `Automated Study Plan (Sem ${nextSemester})`,
        isActive: true,
        status: 'PENDING'
      }
    });

    const studyPlanSubjectsToInsert = [];

    studentSubjects.forEach(s => {
      const progSub = programSubjects.find(ps => ps.subjectId === s.subjectId);
      const semNum = progSub ? progSub.recommendedSemester : 1;
      studyPlanSubjectsToInsert.push({
        studyPlanId: newPlan.id,
        subjectId: s.subjectId,
        semesterNumber: semNum
      });
    });

    let selectedCredits = 0;
    eligibleSubjects.forEach(ps => {
      if (selectedCredits + ps.subject.creditHours <= 18) {
        const alreadyAdded = studyPlanSubjectsToInsert.some(item => item.subjectId === ps.subjectId);
        if (!alreadyAdded) {
          studyPlanSubjectsToInsert.push({
            studyPlanId: newPlan.id,
            subjectId: ps.subjectId,
            semesterNumber: nextSemester
          });
          selectedCredits += ps.subject.creditHours;
        }
      }
    });

    const addedSubjectIds = new Set(studyPlanSubjectsToInsert.map(item => item.subjectId));
    programSubjects.forEach(ps => {
      if (!addedSubjectIds.has(ps.subjectId)) {
        studyPlanSubjectsToInsert.push({
          studyPlanId: newPlan.id,
          subjectId: ps.subjectId,
          semesterNumber: Math.max(nextSemester + 1, ps.recommendedSemester)
        });
      }
    });

    if (studyPlanSubjectsToInsert.length > 0) {
      await tx.studyPlanSubject.createMany({
        data: studyPlanSubjectsToInsert
      });
    }

    return newPlan;
  });
}

module.exports = {
  generateStudyPlan
};
