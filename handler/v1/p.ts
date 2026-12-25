import { v4 as uuidv4 } from 'uuid';
import {
    type rebuttal,
    type rebuttalSocket,
} from '../../types.ts';
import { type AccountStorage } from '../../storage/types.ts';
import { type v1_cts_packet } from '../../protocol/iface/v1/client_to_server.iface.ts';
import { checker } from '../../protocol/checker.ts';
import {
    type authenticated_socket,
    type v1_handler_map,
    type v1_packet_for,
} from './types.ts';
import { handle_invite } from './packets/invite.ts';
import { handle_get_messages } from './packets/get_messages.ts';
import { handle_message } from './packets/message.ts';
import { handle_message_react } from './packets/message_react.ts';
import { handle_seen } from './packets/seen.ts';
import { handle_join_room } from './packets/join_room.ts';
import { handle_leave_room } from './packets/leave_room.ts';
import { handle_peer_video } from './packets/peer_video.ts';
import { handle_peer_device_state } from './packets/peer_device_state.ts';
import { handle_create_room } from './packets/create_room.ts';
import { handle_update_room } from './packets/update_room.ts';
import { handle_update_user } from './packets/update_user.ts';
import { handle_remove_room } from './packets/remove_room.ts';
import { handle_remove_user } from './packets/remove_user.ts';
import { handle_update_message } from './packets/update_message.ts';
import { handle_remove_message } from './packets/remove_message.ts';
import { handle_create_group } from './packets/create_group.ts';
import { handle_update_group } from './packets/update_group.ts';
import { handle_remove_group } from './packets/remove_group.ts';
import { handle_set_user_group } from './packets/set_user_group.ts';
import { handle_server_mute } from './packets/server_mute.ts';
import { handle_context_option } from './packets/context_option.ts';
import { handle_window_input } from './packets/window_input.ts';
import { handle_revoke_device } from './packets/revoke_device.ts';
import { handle_begin_two_factor_setup } from './packets/begin_two_factor_setup.ts';
import { handle_confirm_two_factor_setup } from './packets/confirm_two_factor_setup.ts';
import { handle_disable_two_factor } from './packets/disable_two_factor.ts';
import { handle_list_uploads } from './packets/list_uploads.ts';
import { handle_delete_upload } from './packets/delete_upload.ts';
import { handle_set_avatar } from './packets/set_avatar.ts';
import { handle_set_server_image } from './packets/set_server_image.ts';
import { handle_set_server_name } from './packets/set_server_name.ts';
import { handle_set_server_motd } from './packets/set_server_motd.ts';
import { handle_set_gravatar_fallback } from './packets/set_gravatar_fallback.ts';
import { handle_set_infinite_signup } from './packets/set_infinite_signup.ts';
import { handle_set_external_address } from './packets/set_external_address.ts';
import { handle_set_plugin_enabled } from './packets/set_plugin_enabled.ts';
import { handle_set_storage } from './packets/set_storage.ts';
import { handle_change_password } from './packets/change_password.ts';
import { handle_delete_account } from './packets/delete_account.ts';
import { handle_create_private_room } from './packets/create_private_room.ts';
import { handle_invite_private_room } from './packets/invite_private_room.ts';
import { handle_leave_private_room } from './packets/leave_private_room.ts';
import { handle_public_seen } from './packets/public_seen.ts';

const packet_handlers: v1_handler_map = {

    invite: handle_invite,
    get_messages: handle_get_messages,
    message: handle_message,
    message_react: handle_message_react,
    seen: handle_seen,
    join_room: handle_join_room,
    leave_room: handle_leave_room,
    peer_video: handle_peer_video,
    peer_device_state: handle_peer_device_state,
    create_room: handle_create_room,
    update_room: handle_update_room,
    update_user: handle_update_user,
    remove_room: handle_remove_room,
    remove_user: handle_remove_user,
    update_message: handle_update_message,
    remove_message: handle_remove_message,
    create_group: handle_create_group,
    update_group: handle_update_group,
    remove_group: handle_remove_group,
    set_user_group: handle_set_user_group,
    server_mute: handle_server_mute,
    context_option: handle_context_option,
    window_input: handle_window_input,
    revoke_device: handle_revoke_device,
    begin_two_factor_setup: handle_begin_two_factor_setup,
    confirm_two_factor_setup: handle_confirm_two_factor_setup,
    disable_two_factor: handle_disable_two_factor,
    list_uploads: handle_list_uploads,
    delete_upload: handle_delete_upload,
    set_avatar: handle_set_avatar,
    set_server_image: handle_set_server_image,
    set_server_name: handle_set_server_name,
    set_server_motd: handle_set_server_motd,
    set_gravatar_fallback: handle_set_gravatar_fallback,
    set_infinite_signup: handle_set_infinite_signup,
    set_external_address: handle_set_external_address,
    set_plugin_enabled: handle_set_plugin_enabled,
    set_storage: handle_set_storage,
    change_password: handle_change_password,
    delete_account: handle_delete_account,
    create_private_room: handle_create_private_room,
    invite_private_room: handle_invite_private_room,
    leave_private_room: handle_leave_private_room,
    public_seen: handle_public_seen,
};

const redacted_keys = new Set([
    'password',
    'old_password',
    'new_password',
    'two_factor_code',
    'raw_file',
]);

function redact_packet(packet: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(packet)) {
        out[key] = redacted_keys.has(key) ? '[REDACTED]' : val;
    }
    return out;
}


function assert_v1_packet(data: unknown): asserts data is v1_cts_packet {
    if (data !== null && typeof data === 'object' && 'type' in data && typeof data.type === 'string') {
        const checker_key = `v1_cts_${data.type}`;
        if (!(checker_key in checker)) {
            throw new Error(`Unknown v1 packet type: "${data.type}"`);
        }
        // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
        const specific = (checker as Record<string, { check: (v: unknown) => void }>)[checker_key];
        specific.check(data);
    }
    checker.v1_cts_packet.check(data);
}

async function dispatch_packet<K extends v1_cts_packet['type']>(
    server: rebuttal,
    socket: authenticated_socket,
    packet: v1_packet_for<K>,
): Promise<void> {
    const handler = packet_handlers[packet.type];
    await handler(server, socket, packet);
}

export const protocolv1 = {
    switch_protocol: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        user: AccountStorage,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_id === null) {
            throw new Error('logged in user without a conn id');
        }
        socket.peer_id = uuidv4();

        socket.suppress = server.isUserSuppressed(socket.id);
        server.sendTo(socket, {
            type: 'login',
            user_id: socket.id,
            success: true,
            conn_id: socket.conn_id,
            peer_id: socket.peer_id,
        });
        const perms = await server.storage.getGroupPermissionList(user.group);
        server.sendTo(socket, {
            type: 'update_perms',
            perms,
        });
        server.sendTo(socket, {
            type: 'update_groups',
            groups: await server.getGroups(),
        });
        server.sendTo(socket, {
            type: 'welcome',
            context_menus: server.contextmenu,
        });
        server.sendTo(socket, {
            type: 'two_factor_status',
            enabled: typeof user.two_factor_secret === 'string' && user.two_factor_secret.length > 10,
        });
        await server.sendUpdateDevices(socket.id);
        await server.sendServerConfig(socket);
        await server.sendUpdateRooms();
        await server.sendUpdateUsers();

        await server.sendPrivateRoomOverview(socket);

        const all_rooms = await server.storage.getAllRooms();
        const visible_room_ids = new Set(
            all_rooms
                .filter((r) => r.owner === undefined || (r.members ?? []).includes(socket.id!))
                .map((r) => r.id),
        );
        const all_accounts = await server.storage.getAllAccounts();
        const public_seen_users = new Set(
            all_accounts
                .filter((acc) => acc.id === socket.id || (acc.public_seen ?? true))
                .map((acc) => acc.id),
        );

        const seen_markers = await server.storage.getAllSeenMarkers();
        for (const marker of seen_markers) {
            if (!visible_room_ids.has(marker.room_id)) {
                continue;
            }
            if (!public_seen_users.has(marker.user_id)) {
                continue;
            }
            server.sendTo(socket, {
                type: 'update_seen',
                user_id: marker.user_id,
                ref: {
                    room_id: marker.room_id,
                    idx: marker.idx,
                },
            });
        }

    },
    handle: async function (
        server: rebuttal,
        socket: rebuttalSocket,
        data: unknown,
    ) {
        if (socket.id === null) {
            throw new Error('logged in user without an id');
        }
        if (socket.conn_id == null) {
            throw new Error('logged in user without a conn_id');
        }
        if (socket.peer_id == null) {
            throw new Error('logged in user without a peer_id');
        }
        if (server.verbose) {
            // eslint-disable-next-line @typescript-eslint/consistent-type-assertions
            console.log(redact_packet(data as Record<string, unknown>));
        }
        assert_v1_packet(data);
        const authed_socket: authenticated_socket = Object.assign(socket, {
            id: socket.id,
            conn_id: socket.conn_id,
            peer_id: socket.peer_id,
        });
        await dispatch_packet(server, authed_socket, data);
    },
};

export default protocolv1;
