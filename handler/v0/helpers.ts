import { protocolv1 } from '../v1/p.ts';
import event from '../../events.ts';
import { type rebuttalSocket, type rebuttal } from '../../types.ts';
import { type v0_shared_device } from '../../protocol/iface/v0/shared.iface.ts';
import { type AccountStorage } from '../../storage/types.ts';

export const default_2fa_trust_ttl_ms = 30 * 24 * 60 * 60 * 1000; // 30 days

export function devices_match(a: v0_shared_device, b: v0_shared_device): boolean {
    return a.os === b.os && a.client === b.client && a.type === b.type;
}

export function is_2fa_enabled(secret: string | undefined): secret is string {
    return typeof secret === 'string' && secret.length > 10;
}

/* Successful login steps */
export async function complete_v0_login(
    server: rebuttal,
    socket: rebuttalSocket,
    user: AccountStorage,
    protocol: string,
    conn_id: string,
    device: v0_shared_device,
    mark_2fa_verified: boolean,
) {
    const allow = await event.trigger('userauth', {
        user_uuid: user.id,
        user_name: user.name,
    });
    if (allow.cancelled) {
        socket.close(3002, 'Rejected by plugin');
        return;
    }

    // Disconnect an existing connection
    for (const existing of [...server.connections]) {
        if (existing !== socket && existing.conn_id === conn_id) {
            existing.close(3003, 'Logged in elsewhere');
        }
    }

    const now = Date.now();
    const existing_trust = await server.storage.getDeviceTrust(conn_id);
    await server.storage.updateDeviceTrust({
        conn_uuid: conn_id,
        user_id: user.id,
        device,
        trusted_at: existing_trust ? existing_trust.trusted_at : now,
        last_seen: now,
        last_full_2fa_at: mark_2fa_verified
            ? now
            : (existing_trust ? existing_trust.last_full_2fa_at : 0),
    });

    socket.protocol_version = protocol;
    socket.name = user.name;
    socket.id = user.id;
    socket.conn_id = conn_id;
    socket.device = device;
    socket.pending_2fa_login = null;

    server.connections.push(socket);
    await protocolv1.switch_protocol(server, socket, user);
}
