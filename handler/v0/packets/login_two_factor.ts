import { verify_totp_code } from '../../../totp.ts';
import { type V0PacketHandler } from '../types.ts';
import { complete_v0_login, is_2fa_enabled } from '../helpers.ts';

export const handle_login_two_factor: V0PacketHandler<'login_two_factor'> = async (
    server,
    socket,
    packet,
) => {
    const pending = socket.pending_2fa_login;
    if (!pending) {
        socket.close(3002, 'Invalid credentials');
        return;
    }

    const user = await server.storage.getAccountByID(pending.user_id);
    if (!user || !is_2fa_enabled(user.two_factor_secret)) {
        socket.pending_2fa_login = null;
        socket.close(3002, 'Invalid credentials');
        return;
    }

    if (!verify_totp_code(user.two_factor_secret, packet.code)) {
        socket.pending_2fa_login = null;
        socket.close(3002, 'Invalid credentials');
        return;
    }

    await complete_v0_login(
        server,
        socket,
        user,
        pending.protocol,
        pending.conn_id,
        pending.device,
        true,
    );
};
