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

// Route Middlewares
app.use('/api/health', healthRouter);
app.use('/api/auth', authRouter);
app.use('/api/students', studentRouter);
app.use('/api/students', studyPlanRouter);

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
