import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
export default function LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();
  const handleSubmit = async e => {
    e.preventDefault();
    setLoading(true);
    try { await login(email, password); navigate('/dashboard'); }
    catch (err) { toast.error(err || 'Login failed'); }
    finally { setLoading(false); }
  };
  return <main className="login-page">
    <section className="login-intro"><div className="login-brand"><span className="brand-mark">IO</span><div><strong>InfluenceOS</strong><span>Brand Bike Ga</span></div></div><div className="login-message"><div className="login-kicker">INFLUENCER OPERATIONS</div><h1>One workspace for your influencer business.</h1><p>Keep your influencers, campaigns, clients and payments organised in one place.</p><div className="login-tags"><span>Influencers</span><span>Campaigns</span><span>Clients</span><span>Payments</span></div></div><div className="login-footer">InfluenceOS · Brand Bike Ga</div></section>
    <section className="login-side"><div className="login-box"><span className="login-eyebrow">WELCOME BACK</span><h2>Sign in to InfluenceOS</h2><p>Enter your account details to continue.</p><form className="login-form" onSubmit={handleSubmit}><label>Email<input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="username" placeholder="you@brandbikega.com" /></label><label>Password<input type="password" value={password} onChange={e => setPassword(e.target.value)} required autoComplete="current-password" placeholder="Enter your password" /></label><button className="ui-btn ui-btn-primary ui-btn-lg" type="submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}</button></form><div className="login-help">First time? Ask your admin to create your account.</div></div></section>
  </main>;
}
