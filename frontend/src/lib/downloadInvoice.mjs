export function invoiceFilename(value) {
  const filename = String(value || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return filename && filename !== '.' && filename !== '..' ? filename : 'invoice.pdf';
}

export function saveInvoice(blob, filename) {
  if (!(blob instanceof Blob) || !blob.size || blob.type.split(';')[0].toLowerCase() !== 'application/pdf') {
    throw Error('Invalid invoice download.');
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  try {
    link.href = url;
    link.download = invoiceFilename(filename);
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    // Some browsers start the download asynchronously. Revoke after completion
    // has had time to start rather than invalidating the blob immediately.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
