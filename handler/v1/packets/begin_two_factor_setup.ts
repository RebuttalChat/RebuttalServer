import { build_otpauth_uri, generate_totp_secret } from '../../../totp.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_begin_two_factor_setup: v1_packet_handler<'begin_two_factor_setup'> = async (server, socket, _packet) => {
    const user = await server.storage.getAccountByID(socket.id);
    if (!user) {
        return;
    }
    if (typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Two-factor authentication is already enabled',
        });
        return;
    }
    const secret = generate_totp_secret();
    socket.pending_2fa_secret = secret;
    const otpauth_uri = build_otpauth_uri(
        secret,
        user.email,
        server.config.servername ?? 'Rebuttal',
    );
    server.sendTo(socket, {
        type: 'two_factor_setup_challenge',
        secret,
        otpauth_uri,
    });
};
