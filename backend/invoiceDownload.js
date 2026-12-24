// Serve private invoice bytes with a safe standards-compliant filename.
function invoiceFilename(value) {
  const filename = String(value || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return filename && filename !== '.' && filename !== '..' ? filename : 'invoice.pdf';
}

function sendInvoice(res, bytes, filename) {
  // Express attachment uses the content-disposition encoder (including UTF-8
  // filenames), rather than interpolating untrusted stored names into headers.
  res.attachment(invoiceFilename(filename));
  res.type('application/pdf');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.send(bytes);
}

module.exports = { invoiceFilename, sendInvoice };
