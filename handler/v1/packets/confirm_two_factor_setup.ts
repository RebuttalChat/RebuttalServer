import { verify_totp_code } from '../../../totp.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_confirm_two_factor_setup: v1_packet_handler<'confirm_two_factor_setup'> = async (server, socket, packet) => {
    const pending_secret = socket.pending_2fa_secret;
    if (!pending_secret) {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'No pending two-factor setup',
        });
        return;
    }
    if (!verify_totp_code(pending_secret, packet.code)) {
        server.sendTo(socket, {
            type: 'two_factor_status',
            enabled: false,
        });
        return;
    }
    const user = await server.storage.getAccountByID(socket.id);
    if (!user) {
        return;
    }
    user.two_factor_secret = pending_secret;
    socket.pending_2fa_secret = null;
    await server.storage.updateAccount(user);

    if (socket.conn_id && socket.device) {
        const now = Date.now();
        const existing = await server.storage.getDeviceTrust(socket.conn_id);
        await server.storage.updateDeviceTrust({
            conn_uuid: socket.conn_id,
            user_id: socket.id,
            device: socket.device,
            trusted_at: existing ? existing.trusted_at : now,
            last_seen: now,
            last_full_2fa_at: now,
        });
    }
    server.sendToID(socket.id, {
        type: 'two_factor_status',
        enabled: true,
    });
    await server.sendUpdateDevices(socket.id);
};
