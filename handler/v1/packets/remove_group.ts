import { type v1_packet_handler } from '../types.ts';

export const handle_remove_group: v1_packet_handler<'remove_group'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'setGroupPerm')) {
        if (packet.group_name) {
            await server.storage.removeGroup(packet.group_name);
            server.sendTo(socket, {
                type: 'update_groups',
                groups: await server.getGroups(),
            });
        } else {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Not enough info',
            });
        }
    } else {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "setGroupPerm"',
        });
    }
};

