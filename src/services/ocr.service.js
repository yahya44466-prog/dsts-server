const { pdfToImg } = require('pdftoimg-js');
const tesseract = require('tesseract.js');

/**
 * Renders PDF pages to images and runs Tesseract OCR to extract text.
 * @param {Buffer} pdfBuffer - PDF file buffer
 * @param {Function} [onProgress] - Optional progress callback function(progressValue 0.0 - 1.0)
 * @returns {Promise<string>} Merged text extracted via OCR
 */
async function performOcr(pdfBuffer, onProgress) {
  const prevTlsValue = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

  let worker = null;
  try {
    console.log('[ocr.service] Rendering PDF pages to canvas...');
    const images = await pdfToImg(pdfBuffer, { pages: 'all' });
    const pages = Array.isArray(images) ? images : [images];

    if (pages.length === 0) {
      throw new Error('PDF conversion returned 0 pages.');
    }

    console.log(`[ocr.service] Starting Tesseract worker for ${pages.length} pages...`);
    worker = await tesseract.createWorker('eng', 1, {
      logger: m => {
        if (m.status === 'recognizing text' && onProgress) {
          onProgress(m.progress);
        }
      }
    });

    let mergedText = '';
    for (let i = 0; i < pages.length; i++) {
      console.log(`[ocr.service] OCR Processing page ${i + 1}/${pages.length}...`);
      
      const imgStr = pages[i];
      const base64Data = imgStr.replace(/^data:image\/\w+;base64,/, "");
      const imgBuffer = Buffer.from(base64Data, 'base64');

      const result = await worker.recognize(imgBuffer);
      mergedText += '\n' + result.data.text;
    }

    return mergedText;
  } finally {
    if (worker) {
      try {
        await worker.terminate();
      } catch (err) {
        console.error('[ocr.service] Worker termination failed:', err.message);
      }
    }
    if (prevTlsValue !== undefined) {
      process.env.NODE_TLS_REJECT_UNAUTHORIZED = prevTlsValue;
    } else {
      delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    }
  }
}

module.exports = {
  performOcr
};
