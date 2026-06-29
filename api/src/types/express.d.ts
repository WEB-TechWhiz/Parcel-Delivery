import type { AuthUser } from '../middleware/auth.js';

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      requestId: string;
    }
  }
}

export {};
