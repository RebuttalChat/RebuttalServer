import { v4 as uuidv4 } from 'uuid';
import event from '../../../events.ts';
import { type V0PacketHandler } from '../types.ts';

export const handle_signup: V0PacketHandler<'signup'> = async (
    server,
    socket,
    packet,
) => {
    /* Ensure we don't already have a user using this UUID */
    const existing_trust = await server.storage.getDeviceTrust(packet.conn_id);
    if (existing_trust !== null) {
        server.sendTo(socket, {
            type: 'login_challenge',
            reason: 'retry_new_conn_id',
            message: 'Connection UUID is already in use',
        });
        return;
    }

    let group: string | null = null;
    if (packet.sign_up === 'sign_up') {
        if (server.config.infinitesignup) {
            group = server.config.infinitesignup;
        }
    } else {
        group = await server.storage.expendSignUp(packet.sign_up);
    }

    if (!group) {
        socket.close(3002, 'Signup code expired or invalid');
        return;
    }

    const event_return = await event.trigger('usercreate', {
        userName: packet.user_name,
        cancelled: false,
    });

    // In this case we don't use FINAL event as it won't have email/password
    // If we put email/password in the event it'll be plaintext for every plugin
    // I simply don't feel that is right
    if (event_return.cancelled) {
        socket.close(3002, 'Rejected by plugin');
        return;
    }

    const user_uuid = uuidv4();
    await server.storage.createAccount(
        {
            id: user_uuid,
            name: packet.user_name,
            password_hash: '',
            email: packet.email,
            group,
        },
        packet.password,
    );

    const now = Date.now();
    await server.storage.updateDeviceTrust({
        conn_uuid: packet.conn_id,
        user_id: user_uuid,
        device: packet.device,
        trusted_at: now,
        last_seen: now,
        last_full_2fa_at: 0,
    });

    server.sendTo(socket, { type: 'refresh_now' });
};
