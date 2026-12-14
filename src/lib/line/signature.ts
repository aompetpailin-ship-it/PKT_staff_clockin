import crypto from 'crypto';

/**
 * Verifies the LINE Messaging API webhook signature (X-Line-Signature header)
 * using HMAC-SHA256 with constant-time comparison to prevent timing attacks.
 */
export function verifyLineSignature(
  rawBody: string | Buffer,
  signature: string | null | undefined,
  channelSecret: string
): boolean {
  if (!signature || !channelSecret) {
    return false;
  }

  const trimmedSig = signature.trim();
  if (!trimmedSig) {
    return false;
  }

  const expectedDigest = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBody)
    .digest('base64');

  const expectedBuf = Buffer.from(expectedDigest, 'utf8');
  const providedBuf = Buffer.from(trimmedSig, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(expectedBuf, providedBuf);
}
