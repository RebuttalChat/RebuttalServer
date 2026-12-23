import { type V0PacketHandler } from '../types.ts';
import {
    complete_v0_login,
    default_2fa_trust_ttl_ms,
    devices_match,
    is_2fa_enabled,
} from '../helpers.ts';

export const handle_login: V0PacketHandler<'login'> = async (
    server,
    socket,
    packet,
) => {
    if (!server.protocols.includes(packet.protocol)) {
        socket.close(3001, 'Invalid protocol selected');
        return;
    }

    const user = await server.storage.getAccountByLogin(
        packet.email,
        packet.password,
    );
    if (!user) {
        socket.close(3002, 'Invalid credentials');
        return;
    }

    const existing_trust = await server.storage.getDeviceTrust(packet.conn_id);
    if (
        existing_trust !== null &&
        (existing_trust.user_id !== user.id || !devices_match(existing_trust.device, packet.device))
    ) {
        server.sendTo(socket, {
            type: 'login_challenge',
            reason: 'retry_new_conn_id',
            message: 'Connection UUID collision or device mismatch',
        });
        return;
    }

    const needs_2fa =
        is_2fa_enabled(user.two_factor_secret) &&
        (existing_trust === null || Date.now() - existing_trust.last_full_2fa_at > default_2fa_trust_ttl_ms);

    if (needs_2fa) {
        socket.pending_2fa_login = {
            user_id: user.id,
            protocol: packet.protocol,
            conn_id: packet.conn_id,
            device: packet.device,
        };
        server.sendTo(socket, {
            type: 'login_challenge',
            reason: 'two_factor_required',
        });
        return;
    }

    await complete_v0_login(
        server,
        socket,
        user,
        packet.protocol,
        packet.conn_id,
        packet.device,
        false,
    );
};
