'use client';

import * as React from 'react';
import { api } from '@/lib/api';
import type { AuthMe } from '@/lib/types';

interface AuthContextValue {
  me: AuthMe | null;
  loading: boolean;
  refresh: () => Promise<AuthMe | null>;
  clear: () => void;
}

const AuthContext = React.createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [me, setMe] = React.useState<AuthMe | null>(null);
  const [loading, setLoading] = React.useState(true);

  const refresh = React.useCallback(async () => {
    try {
      const data = await api<AuthMe>('/api/auth/me');
      setMe(data);
      return data;
    } catch {
      setMe(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void refresh();
    const expired = () => setMe(null);
    window.addEventListener('pm-auth-expired', expired);
    return () => window.removeEventListener('pm-auth-expired', expired);
  }, [refresh]);

  const value = React.useMemo(
    () => ({ me, loading, refresh, clear: () => setMe(null) }),
    [me, loading, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = React.useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}
