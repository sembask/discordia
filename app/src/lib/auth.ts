// Store de autenticação do Discordia (e-mail/senha, Google OAuth, recuperação de senha).

import { apiFetch, apiOrigin, clearQueryParams, getToken, readQueryParam, setToken } from './api';
import { isWeb, settings } from './settings';
import { createStore } from './store';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  name: string;
  avatar: string | null;
  banner: string | null;
  bannerColor: string;
  bio: string;
  hasPassword: boolean;
  hasGoogle: boolean;
  emailVerified: boolean;
  createdAt: number;
}

export interface AuthConfig {
  google: boolean;
  mail: boolean;
}

export interface AuthState {
  ready: boolean;
  user: AuthUser | null;
  token: string | null;
  config: AuthConfig;
  /** Token de recuperação de senha vindo do link do e-mail (?reset=...). */
  resetToken: string | null;
  /** Banner informativo (ex.: e-mail verificado ou erro no Google). */
  notice: { kind: 'ok' | 'error'; text: string } | null;
  /** Código de convite de servidor pendente (?convite=...). */
  pendingInvite: string | null;
  /** Login com Google em andamento no app desktop. */
  googlePolling: boolean;
}

function randomPollId(): string {
  const arr = new Uint8Array(24);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

class AuthController {
  readonly store = createStore<AuthState>({
    ready: false,
    user: null,
    token: getToken(),
    config: { google: false, mail: false },
    resetToken: null,
    notice: null,
    pendingInvite: null,
    googlePolling: false,
  });

  private pollTimer: number | null = null;
  private initialized = false;

  private syncSettings(user: AuthUser) {
    settings.set({ name: user.name, avatar: user.avatar });
  }

  async init() {
    if (this.initialized) return;
    this.initialized = true;

    const urlToken = readQueryParam('auth_token');
    const urlError = readQueryParam('auth_error');
    const resetToken = readQueryParam('reset');
    const verifyToken = readQueryParam('verify');
    const inviteCode = readQueryParam('convite');

    if (urlToken) {
      setToken(urlToken);
      this.store.set({ token: urlToken });
    }
    if (resetToken) this.store.set({ resetToken });
    if (inviteCode) this.store.set({ pendingInvite: inviteCode.trim().toLowerCase() });
    if (urlError) this.store.set({ notice: { kind: 'error', text: urlError } });

    clearQueryParams('auth_token', 'auth_error', 'reset', 'verify', 'convite');

    // Carrega configuração pública do servidor (se Google e e-mail estão ativos).
    const configPromise = apiFetch<AuthConfig>('/api/auth/config', { token: null })
      .then((config) => this.store.set({ config }))
      .catch(() => {});

    // Se veio link de verificação de e-mail, confirma agora.
    if (verifyToken) {
      try {
        await apiFetch('/api/auth/verify-email', { method: 'POST', token: null, body: { token: verifyToken } });
        this.store.set({ notice: { kind: 'ok', text: 'E-mail confirmado com sucesso!' } });
      } catch (err) {
        this.store.set({ notice: { kind: 'error', text: (err as Error).message } });
      }
    }

    const token = getToken();
    if (token) {
      try {
        const res = await apiFetch<{ user: AuthUser }>('/api/auth/me', { token });
        this.syncSettings(res.user);
        this.store.set({ user: res.user, token, ready: true });
      } catch {
        setToken(null);
        this.store.set({ user: null, token: null, ready: true });
      }
    } else {
      this.store.set({ ready: true });
    }

    await configPromise;
  }

  async refreshConfig() {
    try {
      const config = await apiFetch<AuthConfig>('/api/auth/config', { token: null });
      this.store.set({ config });
    } catch {
      // ignora
    }
  }

  clearNotice() {
    this.store.set({ notice: null });
  }

  clearResetToken() {
    this.store.set({ resetToken: null });
  }

  clearPendingInvite() {
    this.store.set({ pendingInvite: null });
  }

  async register(input: { email: string; username: string; name: string; password: string }) {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      token: null,
      body: input,
    });
    setToken(res.token);
    this.syncSettings(res.user);
    this.store.set({ user: res.user, token: res.token, notice: null });
    return res.user;
  }

  async login(login: string, password: string) {
    const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      token: null,
      body: { login, password },
    });
    setToken(res.token);
    this.syncSettings(res.user);
    this.store.set({ user: res.user, token: res.token, notice: null });
    return res.user;
  }

  async logout() {
    const token = getToken();
    if (token) {
      void apiFetch('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    setToken(null);
    this.stopGooglePoll();
    this.store.set({ user: null, token: null });
  }

  async forgotPassword(email: string) {
    return apiFetch<{ ok: boolean; mailConfigured: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      token: null,
      body: { email },
    });
  }

  async resetPassword(token: string, password: string) {
    const res = await apiFetch<{ ok: boolean; token: string; user: AuthUser }>('/api/auth/reset-password', {
      method: 'POST',
      token: null,
      body: { token, password },
    });
    setToken(res.token);
    this.syncSettings(res.user);
    this.store.set({
      user: res.user,
      token: res.token,
      resetToken: null,
      notice: { kind: 'ok', text: 'Senha redefinida! Você já está logado.' },
    });
    return res.user;
  }

  async resendVerification() {
    return apiFetch<{ ok: boolean; alreadyVerified?: boolean; mailConfigured?: boolean }>('/api/auth/resend-verification', {
      method: 'POST',
    });
  }

  async updateProfile(patch: Partial<Pick<AuthUser, 'name' | 'username' | 'avatar' | 'banner' | 'bannerColor' | 'bio'>>) {
    const res = await apiFetch<{ user: AuthUser }>('/api/auth/me', {
      method: 'PATCH',
      body: patch,
    });
    this.syncSettings(res.user);
    this.store.set({ user: res.user });
    return res.user;
  }

  async changePassword(currentPassword: string, newPassword: string) {
    const res = await apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
    this.store.set({ user: res.user });
    return res.user;
  }

  startGoogleLogin() {
    const origin = apiOrigin();
    if (isWeb) {
      location.href = `${origin}/api/auth/google/start`;
      return;
    }
    // App desktop Electron: abre no navegador padrão e faz polling do token.
    this.stopGooglePoll();
    const pollId = randomPollId();
    const url = `${origin}/api/auth/google/start?poll=${encodeURIComponent(pollId)}`;
    window.open(url, '_blank', 'noopener');
    this.store.set({ googlePolling: true, notice: null });
    let tries = 0;
    this.pollTimer = window.setInterval(async () => {
      tries += 1;
      if (tries > 120) {
        this.stopGooglePoll();
        this.store.set({ notice: { kind: 'error', text: 'Tempo limite do login com Google esgotado.' } });
        return;
      }
      try {
        const res = await apiFetch<{ ready: boolean; token?: string; user?: AuthUser }>(
          `/api/auth/google/poll?id=${encodeURIComponent(pollId)}`,
          { token: null },
        );
        if (res.ready && res.token && res.user) {
          this.stopGooglePoll();
          setToken(res.token);
          this.syncSettings(res.user);
          this.store.set({ user: res.user, token: res.token, notice: null });
        }
      } catch {
        // continua tentando
      }
    }, 1500);
  }

  stopGooglePoll() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.store.get().googlePolling) this.store.set({ googlePolling: false });
  }
}

export const auth = new AuthController();
