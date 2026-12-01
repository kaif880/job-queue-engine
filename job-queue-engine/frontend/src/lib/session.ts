// The JWT lives in localStorage for simplicity. Trade-off: readable by any XSS;
// an httpOnly cookie is the hardened alternative (see INTERVIEW_GUIDE.md).
const TOKEN_KEY = 'token';
const EMAIL_KEY = 'email';

export const session = {
  getToken: () => (typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY)),
  getEmail: () => (typeof window === 'undefined' ? null : localStorage.getItem(EMAIL_KEY)),
  set(token: string, email: string) {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(EMAIL_KEY, email);
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EMAIL_KEY);
  },
};
