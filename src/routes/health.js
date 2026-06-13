const express = require('express');
const router = express.Router();
const prisma = require('../config/db');

// @route   GET /api/health
// @desc    Check health status of Server and Database
// @access  Public
router.get('/', async (req, res) => {
  const healthStatus = {
    status: 'success',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    services: {
      server: 'UP',
      database: 'DOWN'
    }
  };

  try {
    // Run a query on the database to check if connection is active
    await prisma.$queryRaw`SELECT 1`;
    healthStatus.services.database = 'UP';
    
    return res.status(200).json(healthStatus);
  } catch (error) {
    healthStatus.status = 'error';
    healthStatus.services.database = 'DOWN';
    healthStatus.error = error.message;
    
    return res.status(500).json(healthStatus);
  }
});

module.exports = router;
