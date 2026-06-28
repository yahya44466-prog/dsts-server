const fs = require('fs');
const path = require('path');

const logDir = path.join(__dirname, '../../logs');
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}

const logFile = path.join(logDir, 'activity.log');

const log = (action, details, userId = 'SYSTEM') => {
  const timestamp = new Date().toISOString();
  const logMessage = `[${timestamp}] [USER:${userId}] [ACTION:${action}] - ${details}\n`;
  
  // Console logging
  console.log(logMessage.trim());
  
  // File logging
  fs.appendFile(logFile, logMessage, (err) => {
    if (err) {
      console.error('Failed to write to activity log:', err);
    }
  });
};

module.exports = { log };
