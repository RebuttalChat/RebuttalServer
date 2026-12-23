import { verify_totp_code } from '../../../totp.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_disable_two_factor: v1_packet_handler<'disable_two_factor'> = async (server, socket, packet) => {
    const user = await server.storage.getAccountByID(socket.id);
    if (!user || !user.two_factor_secret) {
        server.sendTo(socket, {
            type: 'two_factor_status',
            enabled: false,
        });
        return;
    }
    const authed = await server.storage.getAccountByLogin(user.email, packet.password);
    if (!authed || !verify_totp_code(user.two_factor_secret, packet.code)) {
        server.sendTo(socket, {
            type: 'two_factor_status',
            enabled: true,
        });
        return;
    }
    user.two_factor_secret = undefined;
    await server.storage.updateAccount(user);
    server.sendToID(socket.id, {
        type: 'two_factor_status',
        enabled: false,
    });
};
