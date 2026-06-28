const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const app = express();

// Set security HTTP headers
app.use(helmet());

// Development logging
if (process.env.NODE_ENV === 'development') {
  app.use(morgan('dev'));
} else {
  app.use(morgan('combined'));
}

// Enable CORS
app.use(cors());

// Parse JSON request bodies
app.use(express.json());

// Import Routes
const healthRouter = require('./routes/health');
const studentRouter = require('./routes/student');
const studyPlanRouter = require('./routes/studyPlan');
const authRouter = require('./routes/auth');
const advisorRouter = require('./routes/advisor');
const subjectRouter = require('./routes/subject');
const programRouter = require('./routes/program');
const userRouter = require('./routes/user');
const notificationRouter = require('./routes/notification');
const backupRouter = require('./routes/backup');
const semesterRouter = require('./routes/semester');

// Route Middlewares
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/students', studentRouter);
app.use('/api/students', studyPlanRouter);
app.use('/api/advisors', advisorRouter);
app.use('/api/subjects', subjectRouter);
app.use('/api/programs', programRouter);
app.use('/api/users', userRouter);
app.use('/api/notifications', notificationRouter);
app.use('/api/admin/backups', backupRouter);
app.use('/api/semesters', semesterRouter);

// 404 Route handler
app.use((req, res, next) => {
  res.status(404).json({
    status: 'fail',
    message: `Can't find ${req.originalUrl} on this server!`
  });
});

// Global Error Handler
app.use((err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    status: err.status || 'error',
    message: err.message || 'Something went wrong on the server',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

module.exports = app;
