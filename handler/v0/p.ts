import { protocolv1 } from '../v1/p.ts';
import event from '../../events.ts';
import { type rebuttalSocket, type rebuttal } from '../../types.ts';
import { type v0_cts_packet } from '../../protocol/iface/v0/client_to_server.iface.ts';
import { v4 as uuidv4 } from 'uuid';
import { checker } from '../../protocol/checker.ts';
import { type v0_shared_device } from '../../protocol/iface/v0/shared.iface.ts';
import { type AccountStorage } from '../../storage/types.ts';
import { verify_totp_code } from '../../totp.ts';


const default_2fa_trust_ttl_ms = 30 * 24 * 60 * 60 * 1000; // 30 days

function devices_match(a: v0_shared_device, b: v0_shared_device): boolean {
    return a.os === b.os && a.client === b.client && a.type === b.type;
}

function is_2fa_enabled(secret: string | undefined): secret is string {
    return (typeof secret === "string" && secret.length > 10);
}

/* Successful login steps */
async function complete_v0_login(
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

    // Disconnect an exiting connection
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


export const protocolv0 = {
    handle: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        data: unknown,
    ) {
        checker.v0_cts_packet.check(data);
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const packet = data as v0_cts_packet;
        switch (packet.type) {
            case 'signup':
                {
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
                    console.log('Checking invite');
                    let group: string | null = null;
                    if (packet.sign_up === 'sign_up') {
                        if (server.config.infinitesignup) {
                            group = server.config.infinitesignup;
                        }
                    } else {
                        group = await server.storage.expendSignUp(
                            packet.sign_up,
                        );
                    }
                    if (!group) {
                        console.log('Invite invalid');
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
                    console.log('Created user');
                    const user_uuid = uuidv4();
                    await server.storage.createAccount({
                        id: user_uuid,
                        name: packet.user_name,
                        password_hash: '',
                        email: packet.email,
                        group,
                    }, packet.password);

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

                }
                return;

            case 'login': {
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
                return;
            }

            case 'login_two_factor': {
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
                return;
            }
        }

    },
};
export default protocolv0;
