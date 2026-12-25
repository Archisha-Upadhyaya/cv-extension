'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/utils/supabase/client';

export default function ResetPasswordPage() {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage('');
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.updateUser({ password });
      if (error) setMessage(error.message);
      else {
        await supabase.auth.signOut();
        router.push('/login?message=Password%20updated.%20Please%20sign%20in.');
      }
    } catch {
      setMessage('Could not update your password. Please request a new reset link.');
    }
    setLoading(false);
  }

  return <main className="login-shell" style={{ display: 'flex', justifyContent: 'center' }}>
    <section className="login-panel" style={{ width: '100%', maxWidth: 620 }}>
      <div className="panel-top">YOUR CAREER, IN MOTION <span>✳</span></div>
      <div className="login-content">
        <div className="form-icon">↗</div>
        <div className="form-kicker">CAREER AUTOPILOT</div>
        <h2>Set a new password.</h2>
        <p className="form-intro">Choose a new password for your account.</p>
        <form className="login-form" onSubmit={handleSubmit}>
          <div className="field"><label htmlFor="password">New password</label><input id="password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required /></div>
          <button className="primary-button" type="submit" disabled={loading}>{loading ? 'Please wait…' : 'Update password'} <span>→</span></button>
          {message && <p className="form-message" role="status">{message}</p>}
        </form>
      </div>
      <div className="panel-footer">A LITTLE HELP FOR YOUR BIG NEXT MOVE.</div>
    </section>
  </main>;
}
