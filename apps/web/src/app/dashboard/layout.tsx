'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

const navLinks = [
  { href: '/dashboard', label: 'Overview', icon: '◫' },
  { href: '/dashboard/profile', label: 'My profile', icon: '◉' },
  { href: '/dashboard/resume', label: 'My resume', icon: '✎' },
  { href: '/dashboard/jobs', label: 'Job matches', icon: '⌕' },
  { href: '/dashboard/applications', label: 'Applications', icon: '▤' },
  { href: '/dashboard/preferences', label: 'Preferences', icon: '⚙' },
];

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [admin, setAdmin] = useState(false);
  useEffect(() => { fetch('/api/me').then(r => r.json()).then(me => setAdmin(me.admin === true)).catch(() => undefined); }, []);
  const links = admin ? [...navLinks, { href: '/dashboard/admin', label: 'Accounts', icon: '◈' }] : navLinks;
  async function handleSignOut() {
    await createClient().auth.signOut();
    router.push('/login');
    router.refresh();
  }
  return <div className="workspace">
    <aside className="workspace-sidebar">
      <Link href="/dashboard" className="workspace-brand"><span className="brand-mark">✳</span><span>career<span>autopilot</span></span></Link>
      <div className="sidebar-label">YOUR WORKSPACE</div>
      <nav className="workspace-nav" aria-label="Main navigation">{links.map(link => <Link key={link.href} href={link.href} className={pathname === link.href ? 'active' : ''}><span className="nav-icon">{link.icon}</span>{link.label}{pathname === link.href && <span className="nav-active-dot" />}</Link>)}</nav>
      <div className="sidebar-bottom"><div className="sidebar-note"><span>✳</span><strong>One step at a time.</strong><p>Good things happen when you keep moving.</p></div><button onClick={handleSignOut}><span>↪</span> Sign out</button></div>
    </aside>
    <div className="workspace-main"><header className="workspace-header"><span>YOUR CAREER, IN MOTION <b>✳</b></span><span className="header-badge"><i /> YOUR WORKSPACE</span></header><main className="workspace-content">{children}</main></div>
  </div>;
}
