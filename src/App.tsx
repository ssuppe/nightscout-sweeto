import { useState } from 'react';
import { ConnectionPage } from './components/ConnectionPage';
import { DashboardShell } from './components/DashboardShell';
import { NightscoutClient, GlucoseUnit, TokenType } from './utils/nightscout';

const URL_KEY = 'ns_sweeto_url';
const TOKEN_KEY = 'ns_sweeto_token';
const UNITS_KEY = 'ns_sweeto_units';
const TOKEN_TYPE_KEY = 'ns_sweeto_token_type';

function safeSessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSessionSet(key: string, value: string): void {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function safeSessionRemove(key: string): void {
  try {
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

function App() {
  const [storedUrl, setStoredUrl] = useState(() => safeSessionGet(URL_KEY) || '');
  const [storedToken, setStoredToken] = useState(() => safeSessionGet(TOKEN_KEY) || '');
  const [storedUnits, setStoredUnits] = useState<GlucoseUnit>(() => {
    const val = safeSessionGet(UNITS_KEY);
    return val === GlucoseUnit.MGDL ? GlucoseUnit.MGDL : GlucoseUnit.MMOL;
  });
  const [storedTokenType, setStoredTokenType] = useState<TokenType>(() => {
    const val = safeSessionGet(TOKEN_TYPE_KEY);
    return Object.values(TokenType).includes(val as TokenType)
      ? (val as TokenType)
      : TokenType.AUTO;
  });

  const [client, setClient] = useState<NightscoutClient | null>(() => {
    const url = safeSessionGet(URL_KEY);
    const token = safeSessionGet(TOKEN_KEY) ?? '';
    const tokenTypeVal = safeSessionGet(TOKEN_TYPE_KEY);
    const tokenType = Object.values(TokenType).includes(tokenTypeVal as TokenType)
      ? (tokenTypeVal as TokenType)
      : TokenType.AUTO;
    // Allow public Nightscout instances where token is empty string ""
    if (url) {
      try {
        return new NightscoutClient(url, token, tokenType);
      } catch {
        return null;
      }
    }
    return null;
  });

  const handleConnect = (
    newClient: NightscoutClient,
    url: string,
    token: string,
    units: GlucoseUnit,
    tokenType: TokenType,
  ) => {
    safeSessionSet(URL_KEY, url);
    safeSessionSet(TOKEN_KEY, token);
    safeSessionSet(UNITS_KEY, units);
    safeSessionSet(TOKEN_TYPE_KEY, tokenType);

    setStoredUrl(url);
    setStoredToken(token);
    setStoredUnits(units);
    setStoredTokenType(tokenType);
    setClient(newClient);
  };

  const handleDisconnect = () => {
    safeSessionRemove(URL_KEY);
    safeSessionRemove(TOKEN_KEY);
    safeSessionRemove(UNITS_KEY);
    safeSessionRemove(TOKEN_TYPE_KEY);
    setStoredUrl('');
    setStoredToken('');
    setStoredUnits(GlucoseUnit.MMOL);
    setStoredTokenType(TokenType.AUTO);
    setClient(null);
  };

  const handleUnitsChange = (units: GlucoseUnit) => {
    safeSessionSet(UNITS_KEY, units);
    setStoredUnits(units);
  };

  if (!client) {
    return (
      <ConnectionPage
        onConnect={handleConnect}
        initialUrl={storedUrl}
        initialToken={storedToken}
        initialUnits={storedUnits}
        initialTokenType={storedTokenType}
      />
    );
  }

  return (
    <DashboardShell
      client={client}
      initialUnits={storedUnits}
      onUnitsChange={handleUnitsChange}
      onDisconnect={handleDisconnect}
    />
  );
}

export default App;
