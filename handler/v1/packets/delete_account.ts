import { verify_totp_code } from '../../../totp.ts';
import { delete_user_account } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_delete_account: v1_packet_handler<'delete_account'> = async (server, socket, packet) => {
    const user = await server.storage.getAccountByID(socket.id);
    if (!user) {
        return;
    }
    const authed = await server.storage.getAccountByLogin(user.email, packet.password);
    if (!authed) {
        return;
    }
    const has_2fa =
        typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10;
    if (has_2fa && (!packet.code || !verify_totp_code(user.two_factor_secret!, packet.code))) {
        return;
    }
    await delete_user_account(server, socket.id, true);
};
