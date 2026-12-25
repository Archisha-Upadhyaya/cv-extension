'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { createClient } from '@/utils/supabase/client';

type Overview = { profile: boolean; preferences: boolean; telegram: boolean; email: string; jobs: number; applications: number };

export default function DashboardPage() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    async function load() {
      const db = createClient();
      const { data: { user }, error: authError } = await db.auth.getUser();
      if (authError || !user) { setError('Could not load your workspace. Please sign in again.'); return; }
      const [profile, preferences, jobs, applications] = await Promise.all([
        db.from('profiles').select('id').eq('user_id', user.id).maybeSingle(),
        db.from('user_preferences').select('search_keywords,target_locations,telegram_chat_id').eq('user_id', user.id).maybeSingle(),
        db.from('job_matches').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
        db.from('applications').select('id', { count: 'exact', head: true }).eq('user_id', user.id).neq('status', 'draft'),
      ]);
      if (profile.error || preferences.error || jobs.error || applications.error) { setError('Some workspace details could not be loaded. Refresh to try again.'); return; }
      setOverview({ profile: !!profile.data, preferences: Array.isArray(preferences.data?.search_keywords), telegram: !!preferences.data?.telegram_chat_id, email: user.email || '', jobs: jobs.count ?? 0, applications: applications.count ?? 0 });
    }
    void load();
  }, []);
  const steps = [
    { number: '01', icon: '↗', title: 'Add your resume', description: 'Build your profile so your experience is ready when opportunity comes along.', action: overview?.profile ? 'View profile' : 'Add resume', href: '/dashboard/profile', done: overview?.profile },
    { number: '02', icon: '◎', title: 'Set your preferences', description: 'Tell us what you’re looking for, from roles and locations to work style.', action: 'Set preferences', href: '/dashboard/preferences', done: overview?.preferences },
    { number: '03', icon: '✳', title: 'Find your matches', description: 'Explore opportunities and keep track of the ones worth a closer look.', action: 'Explore jobs', href: '/dashboard/jobs', done: false },
  ];
  return <div className="overview-page">
    <div className="overview-heading"><div><div className="section-kicker"><span /> YOUR CAREER WORKSPACE</div><h1>Let’s make your next move.</h1><p>Everything you need for a more intentional job search, all in one place.</p></div><div className="heading-stamp">✳<span>MADE FOR<br />YOUR AMBITION</span></div></div>
    {error && <p className="overview-error" role="alert">{error}</p>}
    <div className="overview-grid"><div className="overview-primary">
      <section className="getting-started"><div className="card-heading"><div><div className="card-kicker">A GOOD PLACE TO START</div><h2>Make it yours.</h2><p>A few small steps to get your workspace ready.</p></div><span className="card-spark">✳</span></div>
        <div className="setup-list">{steps.map(step => <div className="setup-row" key={step.number}><div className="setup-icon">{step.icon}</div><div className="setup-copy"><div className="setup-title">{step.title} {step.done && <span className="done-label">DONE</span>}</div><p>{step.description}</p></div><Link href={step.href}>{step.action} <span>↗</span></Link></div>)}</div>
      </section>
      <section className="activity-card"><div><div className="card-kicker">YOUR PROGRESS</div><h2>Your search, at a glance.</h2><p>As you explore and apply, you’ll see your activity here.</p></div><div className="stat-grid"><Link href="/dashboard/jobs"><span>JOB MATCHES</span><strong>{overview ? overview.jobs : '—'}</strong><small>Explore opportunities ↗</small></Link><Link href="/dashboard/applications"><span>APPLICATIONS</span><strong>{overview ? overview.applications : '—'}</strong><small>View your applications ↗</small></Link></div></section>
    </div><aside className="overview-aside"><div className="focus-card"><div className="focus-top">A LITTLE MOMENTUM <span>✳</span></div><div className="focus-art"><span>↗</span></div><h2>Good things<br /><em>start here.</em></h2><p>Your next opportunity begins with a little preparation. Start with your profile and take it from there.</p><Link href="/dashboard/profile">Build your profile <span>→</span></Link></div><div className="telegram-card"><div className="telegram-icon">↗</div><div><h3>Take it with you</h3><p>{overview?.telegram ? 'Your daily digest goes to Telegram.' : overview?.email ? `Your daily digest goes to ${overview.email}.` : 'Your matches and reminders, once a day.'}</p><Link href="/dashboard/preferences">Manage your digest ↗</Link></div></div></aside></div>
    <div className="overview-footer"><span>CAREER AUTOPILOT</span><span>YOUR NEXT CHAPTER IS IN MOTION &nbsp; ✳</span></div>
  </div>;
}
