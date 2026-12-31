import axios from 'axios';

const api = axios.create({ baseURL: process.env.REACT_APP_API_URL || '/api' });

api.interceptors.request.use(config => {
  const token = localStorage.getItem('token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  res => res.data,
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('token');
      window.location.href = '/login';
    }
    return Promise.reject(err.response?.data?.error || 'Something went wrong');
  }
);

export const auth = {
  login: (data) => api.post('/auth/login', data),
  register: (data) => api.post('/auth/register', data),
  me: () => api.get('/auth/me'),
};
export const influencers = {
  list: (params) => api.get('/influencers', { params }),
  get: (id) => api.get(`/influencers/${id}`),
  create: (data) => api.post('/influencers', data),
  update: (id, data) => api.put(`/influencers/${id}`, data),
  deletionPreview: (id) => api.get(`/influencers/${id}/deletion-preview`),
  delete: (id, confirmName, expectedToken, confirmRelatedHistory) => api.delete(`/influencers/${id}`, { data: {confirmName,expectedToken,confirmRelatedHistory} }),
  domains: () => api.get('/influencers/meta/domains'),
  refreshStats: (id, instagram_confirmation) => api.post(`/influencers/${id}/refresh-stats`, instagram_confirmation ? {instagram_confirmation} : {}),
};
export const campaigns = {
  list: (params) => api.get('/campaigns', { params }),
  get: (id) => api.get(`/campaigns/${id}`),
  create: (data) => api.post('/campaigns', data),
  update: (id, data) => api.put(`/campaigns/${id}`, data),
  setStatus: (id, status, expectedStatus) => api.patch(`/campaigns/${id}/status`, { status, expectedStatus }),
  deletionPreview: (id) => api.get(`/campaigns/${id}/deletion-preview`),
  delete: (id, confirmName, expectedImpact) => api.delete(`/campaigns/${id}`, { data: { confirmName, expectedImpact } }),
  addInfluencer: (id, data) => api.post(`/campaigns/${id}/influencers`, data),
  updateInfluencer: (id, ciId, data) => api.put(`/campaigns/${id}/influencers/${ciId}`, data),
  bulkImport: (id, action, file, plan, selected) => {
    const fd = new FormData();
    fd.append('file', file);
    if (plan) fd.append('plan', plan);
    if (selected) fd.append('selected', JSON.stringify(selected));
    return api.post(`/campaigns/${id}/influencers/bulk/${action}`, fd);
  },
  deleteBrief: (id, { kind, item, expected }) => api.delete(`/campaigns/${id}/briefs/${kind}/${item}`, { data: { expected } }),
  addBriefText: (id, text) => api.post(`/campaigns/${id}/brief-text`, { text }),
  uploadBriefs: (id, files) => {
    const data = new FormData();
    files.forEach(file => data.append('brief', file));
    return api.post(`/campaigns/${id}/briefs`, data);
  },
  downloadBrief: (id, fileId) => api.get(`/campaigns/${id}/${fileId ? 'briefs/' + fileId : 'brief'}`, { responseType: 'blob' }),
  addPaymentTerm: (id, data) => api.post(`/campaigns/${id}/payment-terms`, data),
  updatePaymentTerm: (id, termId, data) => api.put(`/campaigns/${id}/payment-terms/${termId}`, data),
  deletePaymentTerm: (id, termId) => api.delete(`/campaigns/${id}/payment-terms/${termId}`),
  uploadTermInvoice: (id, termId, file) => { const fd = new FormData(); fd.append('invoice', file); return api.post(`/campaigns/${id}/payment-terms/${termId}/invoice`, fd); },
  downloadTermInvoice: (id, termId) => api.get(`/campaigns/${id}/payment-terms/${termId}/invoice`, { responseType: 'blob' }),
};
export const clients = {
  list: () => api.get('/clients'),
  get: (id) => api.get(`/clients/${id}`),
  create: (data) => api.post('/clients', data),
  update: (id, data) => api.put(`/clients/${id}`, data),
  delete: (id) => api.delete(`/clients/${id}`),
};
export const payments = {
  list: (params) => api.get('/payments', { params }),
  update: (id, data) => api.put(`/payments/${id}`, data),
  uploadInvoice: (id, file) => { const fd = new FormData(); fd.append('invoice', file); return api.post(`/payments/${id}/invoice`, fd); },
  downloadInvoice: (id) => api.get(`/payments/${id}/invoice`, { responseType: 'blob' }),
};
export const dashboard = { get: () => api.get('/dashboard') };
export const importApi = {
  preview: (file, mapping = {}) => { const fd = new FormData(); fd.append('file', file); fd.append('mapping', JSON.stringify(mapping)); return api.post('/import/preview', fd); },
  importInfluencers: (file, mapping = {}, previewToken, zeroDecisions = {}) => { const fd = new FormData(); fd.append('file', file); fd.append('mapping', JSON.stringify(mapping)); if (previewToken) fd.append('preview_token', previewToken); fd.append('zero_decisions', JSON.stringify(zeroDecisions)); return api.post('/import/influencers', fd); },
};

export default api;
