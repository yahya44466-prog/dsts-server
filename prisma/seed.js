const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

async function main() {
  console.log('Starting database seeding...');

  // 1. Clean up existing data to avoid duplicates
  await prisma.studentSubject.deleteMany({});
  await prisma.advisorStudent.deleteMany({});
  await prisma.studyPlanSubject.deleteMany({});
  await prisma.studyPlan.deleteMany({});
  await prisma.programSubject.deleteMany({});
  await prisma.subjectPrerequisite.deleteMany({});
  await prisma.student.deleteMany({});
  await prisma.advisor.deleteMany({});
  await prisma.user.deleteMany({});
  await prisma.program.deleteMany({});
  await prisma.subject.deleteMany({});
  await prisma.semester.deleteMany({});

  console.log('Cleaned up old records.');

  // 2. Create Program with hardcoded ID
  const program = await prisma.program.create({
    data: {
      id: 1,
      code: 'BIT',
      name: 'Bachelor of Information Technology',
      totalCredits: 120
    }
  });
  console.log('Created Program:', program.code, 'with ID:', program.id);

  // 3. Create Semesters
  const activeSemester = await prisma.semester.create({
    data: {
      name: 'Semester 1, 2026',
      year: 2026,
      status: 'ACTIVE'
    }
  });

  // 4. Define Curriculum Subjects (39 subjects partitioned into 9 semesters)
  const subjectsData = [
    // Year 1, Sem 1 (recommendedSemester: 1)
    { code: 'BIT2113', name: 'Principles of Information Technology', creditHours: 3, recSem: 1 },
    { code: 'BIT2133', name: 'Programming Concept & Design', creditHours: 3, recSem: 1 },
    { code: 'BIT2123', name: 'Discrete Mathematics', creditHours: 3, recSem: 1 },
    { code: 'BIT2313', name: 'Human Computer Interaction', creditHours: 3, recSem: 1 },
    { code: 'MPU31102', name: 'Philosophy and Current Issues', creditHours: 2, recSem: 1 },
    
    // Year 1, Sem 2 (recommendedSemester: 2)
    { code: 'BIT2213', name: 'Operating System', creditHours: 3, recSem: 2 },
    { code: 'BIT2143', name: 'Computer Architecture', creditHours: 3, recSem: 2 },
    { code: 'BIT2153', name: 'Database Systems', creditHours: 3, recSem: 2 },
    { code: 'FOBT3043', name: 'Principles of Marketing', creditHours: 3, recSem: 2 },
    { code: 'FOBT3063', name: 'Talent Management', creditHours: 3, recSem: 2 },

    // Year 1, Sem 3 (recommendedSemester: 3)
    { code: 'LGSE3052', name: 'English for Occupational Purposes', creditHours: 2, recSem: 3 },
    { code: 'BIT2333', name: 'Information System Security', creditHours: 3, recSem: 3 },
    { code: 'MPU3312', name: 'Culture and Diversity', creditHours: 2, recSem: 3 },

    // Year 2, Sem 1 (recommendedSemester: 4)
    { code: 'BIT3113', name: 'Object Oriented Programming', creditHours: 3, recSem: 4 },
    { code: 'BIT3123', name: 'Principles of Networking', creditHours: 3, recSem: 4 },
    { code: 'BIT3133', name: 'Web Page Design', creditHours: 3, recSem: 4 },
    { code: 'BIT3354', name: 'Platform Technologies', creditHours: 4, recSem: 4 },
    { code: 'LGSE3042', name: 'Public Speaking and Presentation', creditHours: 2, recSem: 4 },
    
    // Year 2, Sem 2 (recommendedSemester: 5)
    { code: 'BIT3143', name: 'System Administration & Maintenance', creditHours: 3, recSem: 5 },
    { code: 'BIT3153', name: 'Data Communication', creditHours: 3, recSem: 5 },
    { code: 'BIT3213', name: 'Professional & Technopreneurship Development', creditHours: 3, recSem: 5 },
    { code: 'BIT3223', name: 'Knowledge Management & Engineering', creditHours: 3, recSem: 5 },
    { code: 'BIT3343', name: 'Data Mining & Knowledge Discovery', creditHours: 3, recSem: 5 },

    // Year 2, Sem 3 (recommendedSemester: 6)
    { code: 'BIT3323', name: 'IT Social and Professional Law', creditHours: 3, recSem: 6 },
    { code: 'MPU3142', name: 'Bahasa Melayu Komunikasi 2', creditHours: 2, recSem: 6 },
    { code: 'MPU3432', name: 'Environmental Volunteerism', creditHours: 2, recSem: 6 },

    // Year 3, Sem 1 (recommendedSemester: 7)
    { code: 'BIT3313', name: 'Concurrent & Real Time System', creditHours: 3, recSem: 7 },
    { code: 'BIT3343a', name: 'IT Service Management', creditHours: 3, recSem: 7 },
    { code: 'BIT4113', name: 'Web Application Development', creditHours: 3, recSem: 7 },
    { code: 'BIT4123', name: 'System Development Tools & Techniques', creditHours: 3, recSem: 7 },
    { code: 'BIT4193', name: 'Business Intelligence System', creditHours: 3, recSem: 7 },
    
    // Year 3, Sem 2 (recommendedSemester: 8)
    { code: 'BIT4163', name: 'Cyber Law', creditHours: 3, recSem: 8 },
    { code: 'LGSE3063', name: 'Academic Writing', creditHours: 3, recSem: 8 },
    { code: 'BIT3333', name: 'Research Methods', creditHours: 3, recSem: 8 },
    { code: 'BIT4133', name: 'Integrative Programming & Technologies', creditHours: 3, recSem: 8 },
    { code: 'BIT4153', name: 'Business Process Integration', creditHours: 3, recSem: 8 },

    // Year 3, Sem 3 (recommendedSemester: 9)
    { code: 'BIT4213', name: 'Networking Monitoring & Security', creditHours: 3, recSem: 9 },
    { code: 'BIT4223', name: 'Information Technology Collaborative Project', creditHours: 6, recSem: 9 },
    { code: 'BIT4313', name: 'Industrial Training', creditHours: 8, recSem: 9 }
  ];

  // Insert subjects and link to Program
  const subjectMap = {};
  for (const s of subjectsData) {
    const createdSubject = await prisma.subject.create({
      data: {
        code: s.code,
        name: s.name,
        creditHours: s.creditHours,
        description: `${s.name} core subject description.`
      }
    });

    await prisma.programSubject.create({
      data: {
        programId: program.id,
        subjectId: createdSubject.id,
        recommendedSemester: s.recSem,
        isElective: false
      }
    });

    subjectMap[s.code] = {
      id: createdSubject.id,
      recSem: s.recSem
    };
  }
  console.log(`Seeded ${Object.keys(subjectMap).length} subjects.`);

  // 5. Seed Prerequisites Relationships
  const addPrereq = async (subjectCode, prereqCode) => {
    const sub = subjectMap[subjectCode];
    const prereq = subjectMap[prereqCode];
    if (sub && prereq) {
      await prisma.subjectPrerequisite.create({
        data: {
          subjectId: sub.id,
          prerequisiteSubjectId: prereq.id
        }
      });
    }
  };

  await addPrereq('BIT3113', 'BIT2133'); // OOP requires Programming Concept
  await addPrereq('BIT4113', 'BIT3113'); // Web App Dev requires OOP
  await addPrereq('BIT2333', 'BIT2113'); // Info Sys Security requires Principles of IT
  await addPrereq('BIT4213', 'BIT3123'); // Net Monitoring requires Principles of Networking
  console.log('Seeded Prerequisite relationships.');

  // 6. Create Mock Users (Student & Admin) with hardcoded IDs
  const hashedPassword = await bcrypt.hash('password123', 10);
  const user = await prisma.user.create({
    data: {
      id: 1,
      name: 'Babatat Yahya',
      email: 'yahya@example.com',
      password: hashedPassword,
      role: 'STUDENT'
    }
  });

  const adminUser = await prisma.user.create({
    data: {
      id: 2,
      name: 'System Administrator',
      email: 'admin@example.com',
      password: hashedPassword,
      role: 'ADMIN'
    }
  });

  // Create Advisor user and profile
  const advisorUser = await prisma.user.create({
    data: {
      id: 3,
      name: 'Dr. Sarah Advisor',
      email: 'advisor@example.com',
      password: hashedPassword,
      role: 'ADVISOR'
    }
  });

  const advisor = await prisma.advisor.create({
    data: {
      userId: advisorUser.id,
      department: 'Information Technology'
    }
  });

  const student = await prisma.student.create({
    data: {
      id: 1,
      userId: user.id,
      studentNumber: 'BIT-2307-8191',
      currentSemester: 4,
      status: 'ACTIVE',
      programId: program.id
    }
  });

  // Assign the student to the advisor
  await prisma.advisorStudent.create({
    data: {
      advisorId: advisor.id,
      studentId: student.id
    }
  });

  console.log('Created Mock Student:', student.studentNumber, 'with ID:', student.id);
  console.log('Created Mock Admin:', adminUser.email, 'with ID:', adminUser.id);
  console.log('Created Mock Advisor:', advisorUser.email, 'with ID:', advisorUser.id);

  // 7. Seed Student Subject History (Completed Year 1: Sem 1-3, Enrolled Year 2 Sem 1: Sem 4)
  const grades = ['A', 'A-', 'B+', 'B', 'A'];
  let gradeIdx = 0;

  for (const code of Object.keys(subjectMap)) {
    const subjectInfo = subjectMap[code];
    let status = 'PLANNED';
    let grade = null;
    let semesterId = null;

    if (subjectInfo.recSem <= 3) {
      status = 'COMPLETED';
      grade = grades[gradeIdx % grades.length];
      gradeIdx++;
    } else if (subjectInfo.recSem === 4) {
      status = 'CURRENT';
      semesterId = activeSemester.id;
    }

    await prisma.studentSubject.create({
      data: {
        studentId: student.id,
        subjectId: subjectInfo.id,
        grade,
        status,
        semesterId
      }
    });
  }
  console.log('Seeded Student Subjects.');

  // 8. Create Mock Active Study Plan for the student
  const studyPlan = await prisma.studyPlan.create({
    data: {
      id: 1,
      studentId: student.id,
      name: 'My Academic Study Plan',
      isActive: true
    }
  });

  for (const code of Object.keys(subjectMap)) {
    const subjectInfo = subjectMap[code];
    await prisma.studyPlanSubject.create({
      data: {
        studyPlanId: studyPlan.id,
        subjectId: subjectInfo.id,
        semesterNumber: subjectInfo.recSem
      }
    });
  }

  console.log('Seeded Active Study Plan with default mapped semesters.');
  console.log('Seeding completed successfully!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
