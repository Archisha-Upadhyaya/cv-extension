"use client";

import { use, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

export default function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ message: string }>;
}) {
  const resolvedParams = use(searchParams);
  const router = useRouter();
  const supabase = createClient();
  
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [isSignup, setIsSignup] = useState(false);
  const [message, setMessage] = useState(resolvedParams?.message || '');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();

      if (!res.ok) {
        setMessage(data.error || 'Login failed');
      } else {
        // Hydrate the client-side Supabase instance with the API's session
        if (data.session) {
          await supabase.auth.setSession(data.session);
        }
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      setMessage('Network error during login');
    }
    setLoading(false);
  };

  const handleSignup = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage('');
    
    try {
      const res = await fetch('/api/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();

      if (!res.ok) {
        setMessage(data.error || 'Signup failed');
      } else if (!data.session) {
        setIsSignup(false);
        setMessage('If this is a new account, check your email for a confirmation link. The owner then has to approve your account before you can sign in. If you already have an account, sign in or use Forgot password.');
      } else {
        // Hydrate the client-side session immediately after signup
        if (data.session) {
          await supabase.auth.setSession(data.session);
        }
        router.push('/dashboard');
        router.refresh();
      }
    } catch {
      setMessage('Network error during signup');
    }
    setLoading(false);
  };

  const handlePasswordReset = async () => {
    if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
      setMessage('Enter your email address above first.');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/auth/callback?next=/reset-password`,
      });
      setMessage(error ? error.message : 'If an account exists for this email, a password reset link has been sent. Check your spam folder too.');
    } catch {
      setMessage('Could not request a reset link. Please try again.');
    }
    setLoading(false);
  };

  return (
    <main className="login-shell">
      <section className="login-story" aria-label="About Career Autopilot">
        <div className="story-grid" />
        <div className="brand"><span className="brand-mark">✳</span><span>career<span className="brand-light">autopilot</span></span></div>
        <div className="story-content">
          <div className="eyebrow"><span /> YOUR NEXT CHAPTER STARTS HERE</div>
          <h1>Make your next<br /><em>move matter.</em></h1>
          <p className="story-description">Less time searching. More time becoming. Your career journey, with a little more momentum.</p>
          <div className="journey-card">
            <div className="journey-icon">↗</div>
            <div><strong>Built for your next step</strong><p>Keep your profile and job search in one place.</p></div>
            <span className="journey-arrow">→</span>
          </div>
        </div>
        <div className="story-footer"><span>MADE FOR YOUR AMBITION</span><span>✳ &nbsp; CAREER AUTOPILOT</span></div>
      </section>
      <section className="login-panel">
        <div className="panel-top">YOUR CAREER, IN MOTION <span>✳</span></div>
        <div className="login-content">
          <div className="form-icon">↗</div>
          <div className="form-kicker">WELCOME TO CAREER AUTOPILOT</div>
          <h2>{isSignup ? 'Get started.' : 'Welcome back.'}</h2>
          <p className="form-intro">{isSignup ? 'Create an account to start your next chapter.' : 'Sign in to pick up where you left off.'}</p>
          <form className="login-form" onSubmit={isSignup ? handleSignup : handleLogin}>
            <div className="field"><label htmlFor="email">Email address</label><input id="email" name="email" placeholder="you@example.com" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
            <div className="field"><label htmlFor="password">Password</label><input id="password" name="password" placeholder="Enter your password" type="password" autoComplete={isSignup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
            {!isSignup && <div className="signup-prompt" style={{ textAlign: 'right', margin: '-8px 0 16px' }}><button type="button" onClick={handlePasswordReset} disabled={loading}>Forgot password?</button></div>}
            <button type="submit" disabled={loading} className="primary-button">{loading ? 'Please wait…' : isSignup ? 'Create account' : 'Sign in'} <span>→</span></button>
            <div className="signup-prompt">{isSignup ? 'Already have an account? ' : 'New here? '}<button type="button" onClick={() => { setIsSignup(!isSignup); setMessage(''); }} disabled={loading}>{isSignup ? 'Sign in' : 'Create an account'} <span>↗</span></button></div>
            {message && <p className="form-message" role="status">{message}</p>}
          </form>
        </div>
        <div className="panel-footer">A LITTLE HELP FOR YOUR BIG NEXT MOVE. <span>© CAREER AUTOPILOT</span></div>
      </section>
    </main>
  );
}
