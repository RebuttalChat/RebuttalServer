import {
    generate_totp_secret,
    generate_totp_code,
    verify_totp_code,
    build_otpauth_uri,
} from '../totp.ts';

const rfc_secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('totp utilities', () => {
    it('generates a valid base32 secret of expected length', () => {
        expect.assertions(2);
        const secret = generate_totp_secret(20);
        expect(secret).toHaveLength(32);
        expect(secret).toMatch(/^[A-Z2-7]+$/);
    });

    it('generates accurate codes matching RFC 6238 SHA-1 vectors', () => {
        expect.assertions(4);
        // RFC 6238 Table 1 (6-digit truncation of official 8-digit vectors)
        expect(generate_totp_code(rfc_secret, 59 * 1000)).toBe('287082');
        expect(generate_totp_code(rfc_secret, 1111111109 * 1000)).toBe('081804');
        expect(generate_totp_code(rfc_secret, 1234567890 * 1000)).toBe('005924');
        expect(generate_totp_code(rfc_secret, 2000000000 * 1000)).toBe('279037');
    });

    it('verifies a valid code within the allowed time window', () => {
        expect.assertions(3);
        const base_time = 1234567890 * 1000;
        const code = generate_totp_code(rfc_secret, base_time);

        expect(verify_totp_code(rfc_secret, code, 1, base_time)).toBe(true);
        expect(verify_totp_code(rfc_secret, code, 1, base_time + 30_000)).toBe(true);
        expect(verify_totp_code(rfc_secret, code, 1, base_time - 30_000)).toBe(true);
    });

    it('rejects codes outside the allowed time window', () => {
        expect.assertions(2);
        const base_time = 1234567890 * 1000;
        const code = generate_totp_code(rfc_secret, base_time);

        expect(verify_totp_code(rfc_secret, code, 1, base_time + 60_000)).toBe(false);
        expect(verify_totp_code(rfc_secret, code, 0, base_time + 30_000)).toBe(false);
    });

    it('rejects malformed or non-numeric codes', () => {
        expect.assertions(3);
        const base_time = 1234567890 * 1000;

        expect(verify_totp_code(rfc_secret, '12345', 1, base_time)).toBe(false);
        expect(verify_totp_code(rfc_secret, '1234567', 1, base_time)).toBe(false);
        expect(verify_totp_code(rfc_secret, 'abcdef', 1, base_time)).toBe(false);
    });

    it('throws on invalid base32 characters during code generation', () => {
        expect.assertions(1);
        expect(() => generate_totp_code('INVALID!SECRET01', 1234567890 * 1000)).toThrow(
            'Invalid Base32 character'
        );
    });

    it('builds a properly encoded otpauth uri and strips colons from issuer', () => {
        expect.assertions(2);
        const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
        const uri = build_otpauth_uri(secret, 'alice@test');
        expect(uri).toBe(
            'otpauth://totp/Rebuttal%3Aalice%40test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Rebuttal'
        );

        const dirty_uri = build_otpauth_uri(secret, 'alice@test', 'Rebuttal:Admin');
        expect(dirty_uri).toBe(
            'otpauth://totp/RebuttalAdmin%3Aalice%40test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=RebuttalAdmin'
        );
    });

});
