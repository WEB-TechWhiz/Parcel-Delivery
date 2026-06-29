import { jwtVerify, SignJWT } from 'jose';
import type { AppConfig } from '../config/env.js';

export interface TokenClaims {
  userId: string;
  tokenVersion: number;
}

export class TokenService {
  private readonly secret: Uint8Array;

  constructor(private readonly config: AppConfig) {
    this.secret = new TextEncoder().encode(config.JWT_SECRET);
  }

  async issue(claims: TokenClaims): Promise<string> {
    return new SignJWT({ ver: claims.tokenVersion })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(claims.userId)
      .setIssuer(this.config.JWT_ISSUER)
      .setAudience(this.config.JWT_AUDIENCE)
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(this.secret);
  }

  async verify(token: string): Promise<TokenClaims> {
    const { payload } = await jwtVerify(token, this.secret, {
      issuer: this.config.JWT_ISSUER,
      audience: this.config.JWT_AUDIENCE,
      algorithms: ['HS256']
    });
    if (!payload.sub || !Number.isInteger(payload.ver)) throw new Error('Invalid token claims');
    return { userId: payload.sub, tokenVersion: Number(payload.ver) };
  }
}
