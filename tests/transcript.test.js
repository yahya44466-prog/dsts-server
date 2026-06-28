const test = require('node:test');
const assert = require('node:assert');

// Register mock for db config
const prismaMock = {
  subject: {
    findMany: async () => [
      { id: 1, code: 'CS101', name: 'Introduction to CS', creditHours: 3 },
      { id: 2, code: 'MA102', name: 'Calculus I', creditHours: 4 },
      { id: 3, code: 'PH103', name: 'Physics', creditHours: 3 }
    ]
  },
  studentSubject: {
    findFirst: async () => null,
    create: async (data) => data,
    update: async (data) => data
  },
  $transaction: async (fn) => await fn(prismaMock)
};

require.cache[require.resolve('../src/config/db')] = {
  exports: prismaMock
};

const { parseAndSyncTranscript } = require('../src/services/transcriptParser.service');

test('parseAndSyncTranscript extracts student metadata and courses from text', async () => {
  const text = `
    UNIVERSITY OF CYBERJAYA
    STUDENT NAME: JOHN DOE
    MATRIC NO: BIT-2606-8532
    PROGRAMME: BACHELOR OF INFORMATION TECHNOLOGY
    FACULTY: FACULTY OF COMPUTING
    CGPA: 3.85

    SUBJECT RECORD:
    CS101 Introduction to CS  3  A  4.00  COMPLETED
    MA102 Calculus I          4  A- 3.67  COMPLETED
    PH103 Physics             3  F  0.00  FAILED
  `;

  const result = await parseAndSyncTranscript(1, text);

  assert.strictEqual(result.studentName, 'JOHN DOE');
  assert.strictEqual(result.studentNumber, 'BIT-2606-8532');
  assert.strictEqual(result.cgpa, 3.85);
  assert.strictEqual(result.subjects.length, 3);
  assert.strictEqual(result.subjects[0].code, 'CS101');
  assert.strictEqual(result.subjects[1].grade, 'A-');
});
