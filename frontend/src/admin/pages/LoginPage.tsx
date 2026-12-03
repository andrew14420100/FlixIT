// @ts-nocheck
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import Alert from '@mui/material/Alert';
import CircularProgress from '@mui/material/CircularProgress';
import InputAdornment from '@mui/material/InputAdornment';
import IconButton from '@mui/material/IconButton';
import EmailIcon from '@mui/icons-material/Email';
import LockIcon from '@mui/icons-material/Lock';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import { DgGlassIcon, WordmarkText } from 'src/components/Logo';
import 'src/pages/auth-page.css';

const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { login, isAuthenticated } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [askOtp, setAskOtp] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isAuthenticated) {
      navigate('/', { replace: true });
    }
  }, [isAuthenticated, navigate]);

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await login(email, password, otp);
      navigate('/', { replace: true });
    } catch (err) {
      if (err?.code === 'otp_required') {
        // Password corretta: manca il codice della verifica in due passaggi.
        setAskOtp(true);
        setError('');
        return;
      }
      setError(err instanceof Error ? err.message : 'Credenziali non valide');
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="ap" data-testid="admin-login-page">
      <div className="ap__wall" aria-hidden="true">
        <div className="ap__wall-shade" />
        <div className="ap__glow" />
      </div>
      <header className="ap__top">
        <a href="/" className="ap__back" aria-label="Torna al sito">
          <ArrowBackRoundedIcon sx={{ fontSize: 20 }} />
          <span>Torna al sito</span>
        </a>
        <span className="ap__brand">
          <DgGlassIcon size={38} />
          <WordmarkText size={20} />
        </span>
      </header>
      <div className="ap__layout ap__layout--single">
        <section className="ap__card" aria-labelledby="admin-login-title">
          <span className="ap__badge">Admin</span>
          <h2 id="admin-login-title" className="ap__title">Pannello di gestione</h2>
          <p className="ap__sub">Accesso riservato all'amministratore.</p>
          {error ? (
            <div className="ap__alert is-error" role="alert" data-testid="login-error">
              <ErrorOutlineRoundedIcon />
              <span>{error}</span>
            </div>
          ) : null}
          <form className="ap__form" onSubmit={handleSubmit}>
            <label className="ap__field">
              <span>Email</span>
              <input type="email" value={email} required autoComplete="email" autoFocus inputMode="email" onChange={(e) => setEmail(e.target.value)} placeholder="admin@esempio.it" data-testid="login-email-input" />
            </label>
            <label className="ap__field">
              <span>Password</span>
              <div className="ap__password">
                <input type={showPassword ? 'text' : 'password'} value={password} required autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} placeholder="La tua password" data-testid="login-password-input" />
                <button type="button" onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Nascondi password' : 'Mostra password'} data-testid="toggle-password-visibility">
                  {showPassword ? <VisibilityOffIcon /> : <VisibilityIcon />}
                </button>
              </div>
            </label>
            {askOtp ? (
              <label className="ap__field">
                <span>Codice di verifica</span>
                <input type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus value={otp} required onChange={(e) => setOtp(e.target.value.trim())}
                  placeholder="6 cifre dall'app, oppure un codice di recupero" data-testid="login-otp-input" />
              </label>
            ) : null}
            <button type="submit" className="ap__submit" disabled={loading || !email || !password || (askOtp && !otp)} data-testid="login-submit-btn">
              {loading ? <CircularProgress size={20} sx={{ color: '#09090c' }} /> : 'Entra'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
};

export default LoginPage;
