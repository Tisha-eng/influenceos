// Express error responses must never forward arbitrary exception text, stack,
// body-parser payloads, SQL error details, or request identifiers supplied by clients.
module.exports = function requestErrors(err, req, res, next) {
  if (res.headersSent) return next(new Error('Request failed after response started.'));
  const supplied = err?.status || err?.statusCode;
  const status = Number.isInteger(supplied) && supplied >= 400 && supplied <= 599 ? supplied : 500;
  const messages = {
    400: 'Invalid request.',
    401: 'Authentication required.',
    403: 'Access denied.',
    404: 'Not found.',
    409: 'Request conflict. Refresh and try again.',
    413: 'Request is too large.',
    415: 'Unsupported content type.',
    422: 'Unable to process request.',
    429: 'Too many requests. Please try again later.',
  };
  if (status >= 500) console.error('Request failed with server error', status);
  res.status(status).json({error: status >= 500 ? 'Internal server error' : messages[status] || 'Request failed.'});
};
