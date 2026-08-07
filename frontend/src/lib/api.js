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
  delete: (id) => api.delete(`/influencers/${id}`),
  domains: () => api.get('/influencers/meta/domains'),
  refreshStats: (id) => api.post(`/influencers/${id}/refresh-stats`),
};
export const campaigns = {
  list: (params) => api.get('/campaigns', { params }),
  get: (id) => api.get(`/campaigns/${id}`),
  create: (data) => api.post('/campaigns', data),
  update: (id, data) => api.put(`/campaigns/${id}`, data),
  delete: (id) => api.delete(`/campaigns/${id}`),
  addInfluencer: (id, data) => api.post(`/campaigns/${id}/influencers`, data),
  updateInfluencer: (id, ciId, data) => api.put(`/campaigns/${id}/influencers/${ciId}`, data),
  addPaymentTerm: (id, data) => api.post(`/campaigns/${id}/payment-terms`, data),
  updatePaymentTerm: (id, termId, data) => api.put(`/campaigns/${id}/payment-terms/${termId}`, data),
  deletePaymentTerm: (id, termId) => api.delete(`/campaigns/${id}/payment-terms/${termId}`),
  uploadTermInvoice: (id, termId, file) => { const fd = new FormData(); fd.append('invoice', file); return api.post(`/campaigns/${id}/payment-terms/${termId}/invoice`, fd); },
  termInvoiceUrl: (id, termId) => `${process.env.REACT_APP_API_URL || '/api'}/campaigns/${id}/payment-terms/${termId}/invoice`,
  addDeliverable: (id, ciId, data) => api.post(`/campaigns/${id}/influencers/${ciId}/deliverables`, data),
  updateDeliverable: (id, deliverableId, data) => api.put(`/campaigns/${id}/deliverables/${deliverableId}`, data),
  deleteDeliverable: (id, deliverableId) => api.delete(`/campaigns/${id}/deliverables/${deliverableId}`),
  reportPreview: (id) => api.get(`/campaigns/${id}/report/preview`),
  generateReport: (id) => api.post(`/campaigns/${id}/reports`),
  reportHistory: (id) => api.get(`/campaigns/${id}/reports`),
  reportPdfUrl: (id, reportId) => `${process.env.REACT_APP_API_URL || '/api'}/campaigns/${id}/reports/${reportId}/pdf`,
  reportDocxUrl: (id, reportId) => `${process.env.REACT_APP_API_URL || '/api'}/campaigns/${id}/reports/${reportId}/docx`,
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
  invoiceUrl: (id) => `${process.env.REACT_APP_API_URL || '/api'}/payments/${id}/invoice`,
};
export const dashboard = { get: () => api.get('/dashboard') };
export const importApi = {
  preview: (file) => { const fd = new FormData(); fd.append('file', file); return api.post('/import/preview', fd); },
  importInfluencers: (file) => { const fd = new FormData(); fd.append('file', file); return api.post('/import/influencers', fd); },
};

export default api;
