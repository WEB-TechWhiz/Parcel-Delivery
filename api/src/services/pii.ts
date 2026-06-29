import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';

const VERSION = 'v1';

export class PiiCrypto {
  constructor(private readonly encryptionKey: Buffer, private readonly indexKey: string) {
    if (encryptionKey.length !== 32) throw new Error('PII encryption key must be 32 bytes');
  }

  encrypt(value: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encryptionKey, iv);
    const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
    return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), ciphertext.toString('base64url')].join(':');
  }

  decrypt(value: string): string {
    const [version, iv, tag, ciphertext] = value.split(':');
    if (version !== VERSION || !iv || !tag || ciphertext === undefined) throw new Error('Unsupported PII ciphertext');
    const decipher = createDecipheriv('aes-256-gcm', this.encryptionKey, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  }

  blindIndex(value: string): string {
    return createHmac('sha256', this.indexKey).update(value.trim().toLowerCase()).digest('hex');
  }
}

export function maskName(value: string): string {
  return value.length <= 1 ? '*' : `${value[0]}***`;
}

export function maskPhone(value: string): string {
  return value.length <= 4 ? '****' : `${'*'.repeat(value.length - 4)}${value.slice(-4)}`;
}

export function maskPostal(value: string): string {
  return value.length <= 2 ? '**' : `${value.slice(0, 2)}${'*'.repeat(value.length - 2)}`;
}
