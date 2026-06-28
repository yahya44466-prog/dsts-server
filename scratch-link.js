const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const advisor = await prisma.advisor.findFirst({
    include: { user: true }
  });
  if (!advisor) {
    console.log('No advisor found in database!');
    return;
  }
  console.log(`Found Advisor: ${advisor.user.name} (ID: ${advisor.id})`);

  const students = await prisma.student.findMany({
    include: { user: true }
  });
  console.log(`Found ${students.length} students in database.`);

  for (const student of students) {
    const existing = await prisma.advisorStudent.findUnique({
      where: {
        advisorId_studentId: {
          advisorId: advisor.id,
          studentId: student.id
        }
      }
    });

    if (!existing) {
      await prisma.advisorStudent.create({
        data: {
          advisorId: advisor.id,
          studentId: student.id
        }
      });
      console.log(`Assigned student ${student.user.name} (Matric: ${student.studentNumber}) to advisor.`);
    } else {
      console.log(`Student ${student.user.name} already assigned to advisor.`);
    }
  }
}

main()
  .catch(e => console.error(e))
  .finally(() => prisma.$disconnect());
