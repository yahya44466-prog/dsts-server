const test = require('node:test');
const assert = require('node:assert');
const { calculateGPA } = require('../src/services/gpa.service');

test('calculateGPA should correctly compute CGPA and earned credits', () => {
  const subjects = [
    { subject: { creditHours: 3 }, grade: 'A', status: 'COMPLETED' },
    { subject: { creditHours: 4 }, grade: 'B+', status: 'COMPLETED' },
    { subject: { creditHours: 3 }, grade: 'F', status: 'COMPLETED' },
    { subject: { creditHours: 3 }, grade: 'WD', status: 'COMPLETED' }
  ];

  const result = calculateGPA(subjects);
  assert.strictEqual(result.earnedCredits, 7);
  assert.strictEqual(result.cgpa, 2.53);
});

test('calculateGPA should return 0.00 if no completed subjects', () => {
  const result = calculateGPA([]);
  assert.strictEqual(result.earnedCredits, 0);
  assert.strictEqual(result.cgpa, 0.00);
});
