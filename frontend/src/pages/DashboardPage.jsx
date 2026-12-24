import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { dashboard } from '../lib/api';
import { dashboardGreeting } from '../lib/dashboardGreeting.mjs';
import { Card, StatCard, Badge, statusColor, fmtINR, fmtNum } from '../components/ui';
import { useNavigate } from 'react-router-dom';
import { formatDistanceToNow } from 'date-fns';

export default function DashboardPage() {
  const { data, isLoading } = useQuery({ queryKey: ['dashboard'], queryFn: dashboard.get });
  const navigate = useNavigate();
  const [greeting, setGreeting] = useState(dashboardGreeting);
  useEffect(() => {
    const updateGreeting = () => setGreeting(dashboardGreeting());
    const timer = window.setInterval(updateGreeting, 30_000);
    document.addEventListener('visibilitychange', updateGreeting);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', updateGreeting);
    };
  }, []);

  if (isLoading) return <div style={{ color: '#888', padding: 40 }}>Loading dashboard…</div>;
  if (!data) return null;

  const progress = (c) => {
    const total = Number(c.influencer_count) || 0;
    const done = Number(c.published_count) || 0;
    return total > 0 ? Math.min(100, Math.max(0, Math.round((done / total) * 100))) : 0;
  };

  const activeCampaigns = (data.active_campaigns || []).filter(c => c.status === 'active');

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 600, marginBottom: 6, color: '#1a1a1a' }}>Dashboard</h1>
      <div style={{ fontSize: 13, color: '#888', marginBottom: 24 }}>{greeting} — here's what's happening.</div>

      {/* Stat row */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, marginBottom: 24 }}>
        <StatCard label="Total Influencers" value={fmtNum(data.influencers?.total)} sub={`${data.influencers?.unique_people} unique people`} color="#4f46e5" onClick={() => navigate('/influencers')} />
        <StatCard label="Active Campaigns" value={data.campaigns?.active} sub={`${data.campaigns?.planning} in planning`} color="#0891b2" onClick={() => navigate('/campaigns?status=active')} />
        <StatCard label="Pending Payments" value={fmtINR(data.payments?.pending)} sub={`${data.overdue_payments} overdue`} color={parseInt(data.overdue_payments) > 0 ? '#dc2626' : '#16a34a'} onClick={() => navigate('/payments')} />
        <StatCard label="Total Paid" value={fmtINR(data.payments?.paid)} sub="all time" color="#16a34a" onClick={() => navigate('/payments')} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
        {/* Active campaigns */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            Active Campaigns
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button onClick={() => navigate('/campaigns?status=planning')} style={{ fontSize: 11, color: '#687992', background: 'none', border: 'none', cursor: 'pointer' }}>View planning</button>
              <button onClick={() => navigate('/campaigns?status=active')} style={{ fontSize: 11, color: '#4f46e5', background: 'none', border: 'none', cursor: 'pointer' }}>View all active →</button>
            </div>
          </div>
          {!activeCampaigns.length && <div style={{ fontSize: 13, color: '#aaa' }}>No active campaigns.</div>}
          {activeCampaigns.map(c => (
            <div key={c.id} onClick={() => navigate(`/campaigns/${c.id}`)} style={{ padding: '10px 0', borderBottom: '1px solid #f3f3f1', cursor: 'pointer' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 6 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{c.name}</div>
                  <div style={{ fontSize: 11, color: '#888' }}>{c.client_name || 'No client'} · {c.influencer_count} influencer assignments</div>
                </div>
                <Badge label={c.status} color={statusColor(c.status)} />
              </div>
              <div style={{ background: '#f3f3f1', borderRadius: 4, height: 5, overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${progress(c)}%`, background: '#4f46e5', borderRadius: 4, transition: 'width 0.3s' }} />
              </div>
              <div style={{ fontSize: 11, color: '#888', marginTop: 3 }}>{c.influencer_count > 0 ? `${c.published_count}/${c.influencer_count} assignments marked live or paid` : 'No influencer assignments'} · {c.end_date ? new Date(c.end_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'No deadline'}</div>
            </div>
          ))}
        </Card>

        {/* Recent activity */}
        <Card>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>Recent Activity</div>
          {!data.recent_activity?.length && <div style={{ fontSize: 13, color: '#aaa' }}>No activity yet.</div>}
          {data.recent_activity?.map(a => (
            <div key={a.id} style={{ padding: '8px 0', borderBottom: '1px solid #f3f3f1', fontSize: 12 }}>
              <span style={{ fontWeight: 500 }}>{a.user_name || 'System'}</span>
              {' '}<span style={{ color: '#888' }}>{a.action}</span>{' '}
              <span style={{ color: '#888' }}>{a.entity_type}</span>
              <div style={{ fontSize: 11, color: '#bbb', marginTop: 1 }}>{formatDistanceToNow(new Date(a.created_at), { addSuffix: true })}</div>
            </div>
          ))}
        </Card>
      </div>
    </div>
  );
}
