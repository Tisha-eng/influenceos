import { useEffect, useRef, useState } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { LayoutDashboard, Users, Rocket, Building2, CreditCard, Upload, LogOut, Menu, X } from 'lucide-react';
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
  const { pathname } = useLocation();
  const [menuOpen, setMenuOpen] = useState(false);

  const sidebar = useRef(null);
  const toggle = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const drawer = sidebar.current;
    const items = () => Array.from(drawer.querySelectorAll('button:not([disabled]), a[href]'));
    items()[0]?.focus();
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); setMenuOpen(false); }
      if (e.key === 'Tab') {
        const links = items();
        if (e.shiftKey && document.activeElement === links[0]) { e.preventDefault(); links[links.length - 1]?.focus(); }
        else if (!e.shiftKey && document.activeElement === links[links.length - 1]) { e.preventDefault(); links[0]?.focus(); }
      }
    };
    const wide = window.matchMedia('(min-width: 701px)');
    const onWide = e => { if (e.matches) setMenuOpen(false); };
    document.addEventListener('keydown', onKey);
    wide.addEventListener('change', onWide);
    return () => {
      document.removeEventListener('keydown', onKey);
      wide.removeEventListener('change', onWide);
      if (!wide.matches) toggle.current?.focus();
    };
  }, [menuOpen]);
  const current = NAV.find(item => pathname === item.to || pathname.startsWith(item.to + '/'))?.label || 'Workspace';
  const handleLogout = () => { logout(); navigate('/login'); };
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to content</a>
      {menuOpen && <button className="sidebar-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}
      <aside ref={sidebar} className={'sidebar' + (menuOpen ? ' sidebar-open' : '')} id="primary-navigation">
        <div className="brand"><span className="brand-mark">BB</span><div><strong>BrandBikega</strong><span>Influencer operations</span></div><button className="nav-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)}><X size={18} /></button></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list" aria-label="Primary navigation">
          {NAV.map(({ to, icon: Icon, label }) => <NavLink key={to} to={to} onClick={() => setMenuOpen(false)} className={({ isActive }) => 'nav-link' + (isActive ? ' nav-link-active' : '')}><Icon size={18} aria-hidden="true" /><span>{label}</span></NavLink>)}
        </nav>
        <div className="sidebar-account"><div className="avatar">{(user?.name || 'U').charAt(0).toUpperCase()}</div><div className="account-copy"><strong>{user?.name}</strong><span>{user?.email}</span></div><button className="sign-out" onClick={handleLogout} aria-label="Sign out" title="Sign out"><LogOut size={17} /></button></div>
      </aside>
      <div className="workspace">
        <header className="topbar"><button ref={toggle} className="nav-toggle" aria-label="Open navigation" aria-controls="primary-navigation" aria-expanded={menuOpen} onClick={() => setMenuOpen(true)}><Menu size={20} /></button><div className="breadcrumb"><span>Workspace</span><span aria-hidden="true">/</span><strong>{current}</strong></div><span className="topbar-name">{user?.name}</span></header>
        <main id="main-content" className="main-content"><Outlet /></main>
      </div>
    </div>
  );
}
