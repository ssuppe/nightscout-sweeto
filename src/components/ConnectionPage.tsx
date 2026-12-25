import React, { useState } from 'react';
import { AlertCircle, Eye, EyeOff, Lock, Wifi } from 'lucide-react';
import { NightscoutClient, GlucoseUnit, TokenType } from '../utils/nightscout';

interface ConnectionPageProps {
  onConnect: (
    client: NightscoutClient,
    url: string,
    token: string,
    units: GlucoseUnit,
    tokenType: TokenType,
  ) => void;
  initialUrl?: string;
  initialToken?: string;
  initialUnits?: GlucoseUnit;
  initialTokenType?: TokenType;
}

export const ConnectionPage: React.FC<ConnectionPageProps> = ({
  onConnect,
  initialUrl = '',
  initialToken = '',
  initialUnits = GlucoseUnit.MMOL,
  initialTokenType = TokenType.AUTO,
}) => {
  const [url, setUrl] = useState(initialUrl);
  const [token, setToken] = useState(initialToken);
  const [units, setUnits] = useState<GlucoseUnit>(initialUnits);
  const [tokenType, setTokenType] = useState<TokenType>(initialTokenType);

  const [loginMode, setLoginMode] = useState<'manual' | 'code'>('manual');
  const [accessCode, setAccessCode] = useState('');
  const [showToken, setShowToken] = useState(false);
  const [showAccessCode, setShowAccessCode] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);

  const validate = (): boolean => {
    setError(null);
    setUrlError(null);
    setCodeError(null);

    if (loginMode === 'code') {
      if (!accessCode.trim()) {
        setCodeError('Access Code is required');
        return false;
      }
      return true;
    }

    const cleanUrl = url.trim();
    if (!cleanUrl) {
      setUrlError('Nightscout URL is required');
      return false;
    }
    try {
      const parsed = new URL(cleanUrl);
      if (!['http:', 'https:'].includes(parsed.protocol)) {
        setUrlError('Please enter a valid URL starting with http:// or https://');
        return false;
      }
    } catch {
      setUrlError('Please enter a valid URL (e.g., https://my-nightscout.example.com)');
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    setError(null);

    let cleanUrl = '';
    let cleanToken = '';

    if (loginMode === 'code') {
      const base = import.meta.env.BASE_URL || '/';
      if (base.startsWith('http://') || base.startsWith('https://')) {
        cleanUrl = `${base.replace(/\/+$/, '')}/api/nurse`;
      } else if (base.startsWith('/')) {
        const cleanBase = base.endsWith('/') ? base : `${base}/`;
        cleanUrl = `${window.location.origin}${cleanBase}api/nurse`;
      } else {
        cleanUrl = new URL('api/nurse', window.location.href).toString();
      }
      cleanToken = accessCode.trim();
    } else {
      cleanUrl = url.trim();
      cleanToken = token.trim();
    }

    try {
      const client = new NightscoutClient(cleanUrl, cleanToken, tokenType);
      await client.fetchProfile();
      onConnect(client, cleanUrl, cleanToken, units, tokenType);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (loginMode === 'code' && /auth|401|unauth/i.test(msg)) {
        setError('Invalid access code. Please check with the patient and try again.');
      } else {
        setError(msg || 'Failed to connect to Nightscout');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F6FA] flex flex-col">
      {/* Sweeto Brand Banner */}
      <header className="h-[72px] bg-[#3C90F1] flex items-center px-6 sm:px-10 shadow-xs">
        <div className="max-w-6xl w-full mx-auto flex items-center justify-between">
          <span className="sweeto-wordmark text-white text-3xl select-none">sweeto</span>
          <span className="text-white/90 text-xs font-medium tracking-wide uppercase">
            Nightscout Clinical Viewer
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md bg-white rounded-md border border-[#E2E6EC] shadow-sm overflow-hidden">
          <div className="p-8">
            <div className="text-center mb-6">
              <h1 className="text-xl font-bold text-[#161C22]">Sign in to Nightscout</h1>
              <p className="mt-1.5 text-sm text-[#64707D]">
                Familiar clinical diabetes reports powered directly by your Nightscout server.
              </p>
            </div>

            {/* Login Mode Tabs */}
            <div
              role="tablist"
              className="grid grid-cols-2 border-b border-[#E2E6EC] mb-6"
            >
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'manual'}
                onClick={() => {
                  setLoginMode('manual');
                  setError(null);
                  setUrlError(null);
                  setCodeError(null);
                }}
                className={`pb-3 text-sm font-bold transition-colors cursor-pointer border-b-[3px] -mb-px ${
                  loginMode === 'manual'
                    ? 'border-[#3C90F1] text-[#3C90F1]'
                    : 'border-transparent text-[#64707D] hover:text-[#161C22]'
                }`}
              >
                Nightscout Login
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={loginMode === 'code'}
                onClick={() => {
                  setLoginMode('code');
                  setError(null);
                  setUrlError(null);
                  setCodeError(null);
                }}
                className={`pb-3 text-sm font-bold transition-colors cursor-pointer border-b-[3px] -mb-px ${
                  loginMode === 'code'
                    ? 'border-[#3C90F1] text-[#3C90F1]'
                    : 'border-transparent text-[#64707D] hover:text-[#161C22]'
                }`}
              >
                Nurse Access Code
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {loginMode === 'manual' ? (
                <>
                  <div>
                    <label
                      htmlFor="ns-url"
                      className="block text-xs font-bold text-[#161C22] uppercase tracking-wider mb-1.5"
                    >
                      Nightscout URL
                    </label>
                    <input
                      id="ns-url"
                      type="text"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder="https://your-site.nightscout.org"
                      className="w-full rounded border border-[#BFC6D1] px-3 py-2 text-sm text-[#161C22] focus:border-[#3C90F1] focus:outline-none"
                    />
                    {urlError && (
                      <p className="mt-1 text-xs text-[#D44042]">{urlError}</p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="ns-token"
                      className="block text-xs font-bold text-[#161C22] uppercase tracking-wider mb-1.5"
                    >
                      Access Token / API Secret
                    </label>
                    <div className="relative">
                      <input
                        id="ns-token"
                        type={showToken ? 'text' : 'password'}
                        value={token}
                        onChange={(e) => setToken(e.target.value)}
                        placeholder="read-token-1234 or API secret"
                        className="w-full rounded border border-[#BFC6D1] px-3 py-2 pr-10 text-sm text-[#161C22] focus:border-[#3C90F1] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowToken(!showToken)}
                        aria-label={showToken ? 'Hide token' : 'Show token'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64707D] hover:text-[#161C22] cursor-pointer"
                      >
                        {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="ns-token-type"
                      className="block text-xs font-bold text-[#161C22] uppercase tracking-wider mb-1.5"
                    >
                      Token Type
                    </label>
                    <select
                      id="ns-token-type"
                      value={tokenType}
                      onChange={(e) => setTokenType(e.target.value as TokenType)}
                      className="w-full rounded border border-[#BFC6D1] bg-white px-3 py-2 text-sm text-[#161C22] focus:border-[#3C90F1] focus:outline-none"
                    >
                      <option value={TokenType.AUTO}>Auto-detect</option>
                      <option value={TokenType.ACCESS_TOKEN}>Readable Access Token (token=)</option>
                      <option value={TokenType.API_SECRET}>API Secret (api_secret=)</option>
                      <option value={TokenType.JWT}>JWT (Bearer)</option>
                    </select>
                  </div>
                </>
              ) : (
                <div>
                  <label
                    htmlFor="nurse-code"
                    className="block text-xs font-bold text-[#161C22] uppercase tracking-wider mb-1.5"
                  >
                    Clinic / Nurse Access Code
                  </label>
                  <div className="relative">
                    <input
                      id="nurse-code"
                      type={showAccessCode ? 'text' : 'password'}
                      value={accessCode}
                      onChange={(e) => setAccessCode(e.target.value)}
                      placeholder="Enter patient passcode"
                      className="w-full rounded border border-[#BFC6D1] px-3 py-2 pr-10 text-sm text-[#161C22] focus:border-[#3C90F1] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setShowAccessCode(!showAccessCode)}
                      aria-label={showAccessCode ? 'Hide access code' : 'Show access code'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64707D] hover:text-[#161C22] cursor-pointer"
                    >
                      {showAccessCode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {codeError && <p className="mt-1 text-xs text-[#D44042]">{codeError}</p>}
                  <p className="mt-2 text-xs text-[#64707D] flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-[#3C90F1]" />
                    Connects through this server&apos;s Nurse Mode proxy without exposing Nightscout credentials.
                  </p>
                </div>
              )}

              {/* Units Toggle */}
              <div>
                <span className="block text-xs font-bold text-[#161C22] uppercase tracking-wider mb-1.5">
                  Glucose Units
                </span>
                <div className="inline-flex rounded border border-[#BFC6D1] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setUnits(GlucoseUnit.MMOL)}
                    className={`px-4 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                      units === GlucoseUnit.MMOL
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#64707D] hover:text-[#161C22]'
                    }`}
                  >
                    mmol/L
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnits(GlucoseUnit.MGDL)}
                    className={`px-4 py-1.5 text-xs font-bold cursor-pointer border-l border-[#BFC6D1] transition-colors ${
                      units === GlucoseUnit.MGDL
                        ? 'bg-[#3C90F1] text-white'
                        : 'bg-white text-[#64707D] hover:text-[#161C22]'
                    }`}
                  >
                    mg/dL
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded border border-[#F0716F]/40 bg-[#FFF5F5] p-3 text-xs text-[#8F0F1C] flex items-start gap-2"
                >
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-[#D44042]" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded bg-[#3C90F1] hover:bg-[#2B7AD8] disabled:opacity-60 text-white font-bold py-2.5 text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <Wifi className="h-4 w-4" />
                {loading ? 'Connecting…' : 'Connect to Nightscout'}
              </button>
            </form>

            <p className="mt-6 text-center text-xs text-[#64707D]">
              Session-only: credentials stay in browser memory and are never sent to third-party servers.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};
