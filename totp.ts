import crypto from 'crypto';

const base32_alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generate_totp_secret(bytes = 20): string {
    const buf = crypto.randomBytes(bytes);
    let bits = 0;
    let value = 0;
    let output = '';

    for (const byte of buf) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            output += base32_alphabet[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) {
        output += base32_alphabet[(value << (5 - bits)) & 31];
    }
    return output;
}

function base32_decode(secret: string): Buffer {
    const clean = secret.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
    let bits = 0;
    let value = 0;
    const out: number[] = [];

    for (const char of clean) {
        const idx = base32_alphabet.indexOf(char);
        if (idx === -1) {
            throw new Error(`Invalid Base32 character: ${char}`);
        }
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

export function generate_totp_code(secret: string, timestamp_ms = Date.now(), step_seconds = 30): string {
    const key = base32_decode(secret);
    const counter = Math.floor(timestamp_ms / 1000 / step_seconds);
    const counter_buf = Buffer.alloc(8);
    counter_buf.writeBigUInt64BE(BigInt(counter));

    const hmac = crypto.createHmac('sha1', key).update(counter_buf).digest();
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
        ((hmac[offset] & 0x7f) << 24) |
        ((hmac[offset + 1] & 0xff) << 16) |
        ((hmac[offset + 2] & 0xff) << 8) |
        (hmac[offset + 3] & 0xff);

    return (binary % 1_000_000).toString().padStart(6, '0');
}

export function verify_totp_code(
    secret: string,
    code: string,
    window = 1,
    timestamp_ms = Date.now(),
    step_seconds = 30
): boolean {
    const clean_code = code.trim();
    if (!/^\d{6}$/.test(clean_code)) {
        return false;
    }

    const code_buf = Buffer.from(clean_code, 'utf8');
    let is_valid = false;

    for (let offset = -window; offset <= window; offset++) {
        const expected = generate_totp_code(secret, timestamp_ms + offset * step_seconds * 1000, step_seconds);
        const expected_buf = Buffer.from(expected, 'utf8');
        if (crypto.timingSafeEqual(code_buf, expected_buf)) {
            is_valid = true;
        }
    }
    return is_valid;
}

export function build_otpauth_uri(secret: string, account_email: string, issuer = 'Rebuttal'): string {
    const safe_issuer = issuer.replace(/:/g, '');
    const label = encodeURIComponent(`${safe_issuer}:${account_email}`);
    const enc_issuer = encodeURIComponent(safe_issuer);
    return `otpauth://totp/${label}?secret=${secret}&issuer=${enc_issuer}`;
}
