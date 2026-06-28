const pdf = require('pdf-parse');

/**
 * Extracts raw text from a PDF buffer using the custom PDFParse class.
 * Returns null if the PDF contains little/no text.
 * @param {Buffer} pdfBuffer - PDF file buffer
 * @returns {Promise<string|null>} Extracted text or null if empty
 */
async function extractText(pdfBuffer) {
  if (!pdfBuffer || pdfBuffer.length < 5) {
    throw new Error('Please upload a valid PDF transcript.');
  }

  const magic = pdfBuffer.slice(0, 5).toString('ascii');
  if (!magic.startsWith('%PDF')) {
    throw new Error('Please upload a valid PDF transcript.');
  }

  try {
    const parser = new pdf.PDFParse({ data: pdfBuffer });
    await parser.load();
    const resultObj = await parser.getText();
    const text = resultObj.text || '';
    
    if (text.trim().length < 100) {
      console.log('[pdfParser.service] Extracted text length is too small (< 100 chars).');
      return null;
    }
    return text;
  } catch (err) {
    console.warn('[pdfParser.service] Text extraction failed.', err.message);
    return null;
  }
}

module.exports = {
  extractText
};
