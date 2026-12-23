import { verify_totp_code } from '../../../totp.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_change_password: v1_packet_handler<'change_password'> = async (server, socket, packet) => {
    if (!packet.new_password) {
        return;
    }
    const user = await server.storage.getAccountByID(socket.id);
    if (!user) {
        return;
    }
    const authed = await server.storage.getAccountByLogin(user.email, packet.old_password);
    if (!authed) {
        return;
    }
    const has_2fa =
        typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10;
    if (has_2fa && (!packet.code || !verify_totp_code(user.two_factor_secret!, packet.code))) {
        return;
    }
    await server.storage.setAccountPassword(socket.id, packet.new_password);
};
