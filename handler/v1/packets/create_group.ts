import { type v1_packet_handler } from '../types.ts';

export const handle_create_group: v1_packet_handler<'create_group'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'setGroupPerm')) {
        if (packet.group_name) {
            await server.storage.createGroup(packet.group_name);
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

