import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LayoutDashboard, Users, Rocket, Building2, CreditCard, Upload, LogOut, ChevronRight } from 'lucide-react';

const NAV = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/influencers', icon: Users, label: 'Influencers' },
  { to: '/campaigns', icon: Rocket, label: 'Campaigns' },
  { to: '/clients', icon: Building2, label: 'Clients' },
  { to: '/payments', icon: CreditCard, label: 'Payments' },
  { to: '/import', icon: Upload, label: 'Import Data' },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const handleLogout = () => { logout(); navigate('/login'); };

  return (
    <div style={{ display: 'flex', height: '100vh', fontFamily: 'Inter, system-ui, sans-serif', background: '#f8f8f7' }}>
      {/* Sidebar */}
      <aside style={{ width: 220, background: '#fff', borderRight: '1px solid #e8e8e6', display: 'flex', flexDirection: 'column', flexShrink: 0 }}>
        <div style={{ padding: '20px 16px 16px', borderBottom: '1px solid #e8e8e6' }}>
          <div style={{ fontSize: 15, fontWeight: 600, color: '#1a1a1a', display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ width: 28, height: 28, background: '#4f46e5', borderRadius: 6, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: '#fff', fontSize: 13, fontWeight: 700 }}>IO</span>
            InfluenceOS
          </div>
          <div style={{ fontSize: 11, color: '#888', marginTop: 4 }}>Brand Bike Ga</div>
        </div>
        <nav style={{ padding: '8px 8px', flex: 1 }}>
          {NAV.map(({ to, icon: Icon, label }) => (
            <NavLink key={to} to={to} style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', gap: 9, padding: '8px 10px', borderRadius: 7,
              fontSize: 13, fontWeight: isActive ? 500 : 400, textDecoration: 'none', marginBottom: 2,
              color: isActive ? '#4f46e5' : '#555', background: isActive ? '#eef2ff' : 'transparent',
              transition: 'all 0.1s'
            })}>
              <Icon size={16} /> {label}
            </NavLink>
          ))}
        </nav>
        <div style={{ padding: '12px 12px', borderTop: '1px solid #e8e8e6' }}>
          <div style={{ fontSize: 12, color: '#666', marginBottom: 8 }}>
            <span style={{ fontWeight: 500, color: '#1a1a1a' }}>{user?.name}</span><br />
            {user?.email}
          </div>
          <button onClick={handleLogout} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#888', background: 'none', border: 'none', cursor: 'pointer', padding: '4px 0' }}>
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <main style={{ flex: 1, overflow: 'auto', padding: '28px 32px' }}>
        <Outlet />
      </main>
    </div>
  );
}
