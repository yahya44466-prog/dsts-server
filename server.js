require('dotenv').config();

// Self-healing canvas alias for Windows node-canvas gyp build bypass
const fs = require('fs');
const path = require('path');
function ensureCanvasAlias() {
  const targetDir = path.join(__dirname, 'node_modules/canvas');
  const indexFile = path.join(targetDir, 'index.js');
  const pkgFile = path.join(targetDir, 'package.json');
  if (!fs.existsSync(targetDir) || !fs.existsSync(indexFile)) {
    try {
      fs.mkdirSync(targetDir, { recursive: true });
      fs.writeFileSync(pkgFile, JSON.stringify({ name: 'canvas', version: '2.11.2', main: 'index.js' }, null, 2));
      fs.writeFileSync(indexFile, `
const napiCanvas = require('@napi-rs/canvas');
const { createCanvas, loadImage, Image, Canvas, Path2D, ImageData, DOMMatrix, DOMRect, DOMPoint } = napiCanvas;
const exportsObj = { createCanvas, loadImage, Image, Canvas, Path2D, ImageData, DOMMatrix, DOMRect, DOMPoint };
module.exports = exportsObj;
module.exports.default = exportsObj;
module.exports.createCanvas = createCanvas;
module.exports.loadImage = loadImage;
module.exports.Image = Image;
module.exports.Canvas = Canvas;
module.exports.Path2D = Path2D;
module.exports.ImageData = ImageData;
module.exports.DOMMatrix = DOMMatrix;
module.exports.DOMRect = DOMRect;
module.exports.DOMPoint = DOMPoint;
      `);
      console.log('[Alias] canvas -> @napi-rs/canvas alias successfully verified/restored.');
    } catch (err) {
      console.error('[Alias] Failed to restore canvas alias:', err.message);
    }
  }
}
ensureCanvasAlias();

const app = require('./src/app');

const PORT = process.env.PORT || 5000;

const server = app.listen(PORT, () => {
  console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

// Handle unhandled promise rejections
process.on('unhandledRejection', (err) => {
  console.error('UNHANDLED REJECTION! 💥 Shutting down...');
  console.error(err.name, err.message);
  server.close(() => {
    process.exit(1);
  });
});

// Handle uncaught exceptions
process.on('uncaughtException', (err) => {
  console.error('UNCAUGHT EXCEPTION! 💥 Shutting down...');
  console.error(err.name, err.message);
  process.exit(1);
});
