const progressMap = new Map();

/**
 * Updates the transcript upload/processing progress in memory.
 * @param {number} studentId - Target student ID
 * @param {string} stage - Current processing stage string
 * @param {number} [progress=0] - Numerical progress percentage
 * @param {string} [status='RUNNING'] - 'RUNNING' | 'SUCCESS' | 'ERROR'
 * @param {string} [error=null] - Optional error description
 */
function setProgress(studentId, stage, progress = 0, status = 'RUNNING', error = null) {
  progressMap.set(Number(studentId), {
    stage,
    progress,
    status,
    error,
    updatedAt: new Date()
  });
}

/**
 * Retrieves the current upload progress state.
 * @param {number} studentId - Target student ID
 * @returns {Object} Progress details
 */
function getProgress(studentId) {
  return progressMap.get(Number(studentId)) || { stage: 'PENDING', progress: 0, status: 'PENDING', error: null };
}

/**
 * Clears the upload progress tracking from memory.
 * @param {number} studentId - Target student ID
 */
function removeProgress(studentId) {
  progressMap.delete(Number(studentId));
}

module.exports = {
  setProgress,
  getProgress,
  removeProgress
};
