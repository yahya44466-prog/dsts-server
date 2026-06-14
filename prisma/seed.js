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

  // 2. Create Program
  const program = await prisma.program.create({
    data: {
      code: 'BIT',
      name: 'Bachelor of Information Technology',
      totalCredits: 108
    }
  });
  console.log('Created Program:', program.code);

  // 3. Create Semesters
  const activeSemester = await prisma.semester.create({
    data: {
      name: 'Semester 1, 2026',
      year: 2026,
      status: 'ACTIVE'
    }
  });

  // 4. Define Curriculum Subjects (35 subjects)
  const subjectsData = [
    // Year 1, Sem 1 (recommendedSemester: 1)
    { code: 'BIT111', name: 'Principles of Information Technology', creditHours: 3, recSem: 1 },
    { code: 'BIT112', name: 'Human Computer Interaction', creditHours: 3, recSem: 1 },
    { code: 'BIT113', name: 'Discrete Mathematics', creditHours: 3, recSem: 1 },
    { code: 'BIT114', name: 'Programme Concepts and Design', creditHours: 3, recSem: 1 },
    { code: 'BIT115', name: 'Principles of Marketing', creditHours: 3, recSem: 1 },
    // Year 1, Sem 2 (recommendedSemester: 2)
    { code: 'BIT121', name: 'Information Systems Security', creditHours: 3, recSem: 2 },
    { code: 'BIT122', name: 'Database Systems', creditHours: 3, recSem: 2 },
    { code: 'BIT123', name: 'Talent Management', creditHours: 3, recSem: 2 },
    { code: 'BIT124', name: 'Operating System', creditHours: 3, recSem: 2 },
    { code: 'BIT125', name: 'Computer Architecture', creditHours: 3, recSem: 2 },

    // Year 2, Sem 1 (recommendedSemester: 3)
    { code: 'BIT211', name: 'Platform Technologies', creditHours: 3, recSem: 3 },
    { code: 'BIT212', name: 'Data Communication', creditHours: 3, recSem: 3 },
    { code: 'BIT213', name: 'Object-oriented Programming', creditHours: 3, recSem: 3 },
    { code: 'BIT214', name: 'Principles of Networking', creditHours: 3, recSem: 3 },
    { code: 'BIT215', name: 'Web Page Design', creditHours: 3, recSem: 3 },
    { code: 'BIT216', name: 'Research Methods', creditHours: 3, recSem: 3 },
    // Year 2, Sem 2 (recommendedSemester: 4)
    { code: 'BIT221', name: 'Knowledge Management & Engineering', creditHours: 3, recSem: 4 },
    { code: 'BIT222', name: 'Concurrent & Real Time System', creditHours: 3, recSem: 4 },
    { code: 'BIT223', name: 'IT Social and Professional Law', creditHours: 3, recSem: 4 },
    { code: 'BIT224', name: 'System Administration & Maintenance', creditHours: 3, recSem: 4 },
    { code: 'BIT225', name: 'IT Service Management', creditHours: 3, recSem: 4 },
    { code: 'BIT226', name: 'Professional & Technoprenuership Development', creditHours: 3, recSem: 4 },
    { code: 'BIT227', name: 'Data Mining & Knowledge Discovery', creditHours: 3, recSem: 4 },

    // Year 3, Sem 1 (recommendedSemester: 5)
    { code: 'BIT311', name: 'Web Application Development', creditHours: 3, recSem: 5 },
    { code: 'BIT312', name: 'Application and VB for E-Business', creditHours: 3, recSem: 5 },
    { code: 'BIT313', name: 'System Development Tools & Techniques', creditHours: 3, recSem: 5 },
    { code: 'BIT314', name: 'Networking Monitoring & Security', creditHours: 3, recSem: 5 },
    { code: 'BIT315', name: 'Integrative Programming & Technologies', creditHours: 3, recSem: 5 },
    { code: 'BIT316', name: 'Cyber Law', creditHours: 3, recSem: 5 },
    // Year 3, Sem 2 (recommendedSemester: 6)
    { code: 'BIT321', name: 'IT Collaborative Project', creditHours: 3, recSem: 6 },
    { code: 'BIT322', name: 'Management & Finance', creditHours: 3, recSem: 6 },
    { code: 'BIT323', name: 'Business Intelligence Systems', creditHours: 3, recSem: 6 },
    { code: 'BIT324', name: 'Business Process Integration', creditHours: 3, recSem: 6 },
    { code: 'BIT325', name: 'Internship', creditHours: 6, recSem: 6 },
    { code: 'BIT326', name: 'Technology & Business Interactions', creditHours: 3, recSem: 6 }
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

  // 5. Create Mock User & Student
  const hashedPassword = await bcrypt.hash('password123', 10);
  const user = await prisma.user.create({
    data: {
      name: 'Babatat Yahya',
      email: 'yahya@example.com',
      password: hashedPassword,
      role: 'STUDENT'
    }
  });

  const student = await prisma.student.create({
    data: {
      userId: user.id,
      studentNumber: 'BIT-2307-8191',
      currentSemester: 3,
      status: 'ACTIVE',
      programId: program.id
    }
  });
  console.log('Created Mock Student:', student.studentNumber);

  // 6. Seed Student Subject History
  // Let's assume the student has:
  // - Completed all Year 1 subjects (recommendedSemester 1 and 2)
  // - Currently enrolled in Year 2 Sem 1 subjects (recommendedSemester 3)
  // - Planned all other subjects (recommendedSemester 4, 5, 6)
  
  const grades = ['A', 'A-', 'B+', 'B', 'A'];
  let gradeIdx = 0;

  for (const code of Object.keys(subjectMap)) {
    const subjectInfo = subjectMap[code];
    let status = 'PLANNED';
    let grade = null;
    let semesterId = null;

    if (subjectInfo.recSem <= 2) {
      status = 'COMPLETED';
      grade = grades[gradeIdx % grades.length];
      gradeIdx++;
    } else if (subjectInfo.recSem === 3) {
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

  console.log('Successfully seeded Student Subjects.');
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
