import { type v1_packet_handler } from '../types.ts';

export const handle_set_user_group: v1_packet_handler<'set_user_group'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'setUserGroup')) {
        if (packet.user_id && packet.group_name) {
            await server.storage.setAccountGroup(packet.user_id, packet.group_name);
            const perms = await server.storage.getGroupPermissionList(packet.group_name);
            server.sendToID(packet.user_id, {
                type: 'update_perms',
                perms,
            });
            await server.sendUpdateUsers();
        } else {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Not enough info',
            });
        }
    } else {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "setUserGroup"',
        });
    }
};

