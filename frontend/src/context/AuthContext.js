import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authService } from '../services/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    try {
      const savedToken = localStorage.getItem('zendabot_token');
      const savedUser = localStorage.getItem('zendabot_user');

      if (savedToken && savedUser) {
        const parsedUser = JSON.parse(savedUser);
        if (parsedUser?.id) {
          setToken(savedToken);
          setUser(parsedUser);
        } else {
          localStorage.removeItem('zendabot_token');
          localStorage.removeItem('zendabot_user');
        }
      }
    } catch (err) {
      console.error('Failed to restore auth session:', err);
      localStorage.removeItem('zendabot_token');
      localStorage.removeItem('zendabot_user');
    } finally {
      setLoading(false);
    }
  }, []);

  const persistSession = useCallback((nextToken, nextUser) => {
    setToken(nextToken);
    setUser(nextUser);
    localStorage.setItem('zendabot_token', nextToken);
    localStorage.setItem('zendabot_user', JSON.stringify(nextUser));
  }, []);

  const login = async (email, password) => {
    const data = await authService.login(email, password);
    persistSession(data.token, data.user);
    return data;
  };

  const register = async (formData) => {
    const data = await authService.register(formData);
    persistSession(data.token, data.user);
    return data;
  };

  const demoLogin = async () => {
    const data = await authService.demo();
    persistSession(data.token, data.user);
    return data;
  };

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
    localStorage.removeItem('zendabot_token');
    localStorage.removeItem('zendabot_user');
  }, []);

  const loginWithToken = useCallback(async (oauthToken) => {
    const trimmed = typeof oauthToken === 'string' ? oauthToken.trim() : '';
    if (!trimmed) {
      logout();
      throw new Error('Invalid authentication token.');
    }
    try {
      const data = await authService.me(trimmed);
      if (!data?.user?.id) {
        throw new Error('Invalid user profile.');
      }
      persistSession(trimmed, data.user);
      return data;
    } catch (err) {
      logout();
      throw err;
    }
  }, [logout, persistSession]);

  const tenantId = user?.id || null;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        tenantId,
        isAuthenticated: Boolean(token && user?.id),
        loading,
        login,
        register,
        demoLogin,
        loginWithToken,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
