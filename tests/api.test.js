const test = require('node:test');
const assert = require('node:assert');

test('API Integration - getActiveStudyPlan controller returns active plan', async () => {
  const req = {
    params: { studentId: '1' },
    user: { role: 'STUDENT', studentId: 1 }
  };
  let statusVal = null;
  let jsonVal = null;
  const res = {
    status: (code) => {
      statusVal = code;
      return res;
    },
    json: (data) => {
      jsonVal = data;
      return res;
    }
  };
  
  const studyPlanController = require('../src/controllers/studyPlan.controller');
  
  await studyPlanController.getActiveStudyPlan(req, res, (err) => {
    assert.fail(err);
  });
  
  assert.strictEqual(statusVal, 200);
  assert.strictEqual(jsonVal.status, 'success');
});
