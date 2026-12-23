import { type v1_packet_handler } from '../types.ts';

export const handle_update_user: v1_packet_handler<'update_user'> = async (server, socket, packet) => {
    if (
        (await server.storage.getAccountPermission(socket.id, 'renameUser')) ||
        socket.id === packet.user_id
    ) {
        if (
            packet.user_id &&
            packet.user_name &&
            packet.user_name.match(/^[a-zA-Z0-9-_ ]+$/)
        ) {
            const target_user = await server.storage.getAccountByID(packet.user_id);
            if (target_user) {
                target_user.name = packet.user_name;
                await server.storage.updateAccount(target_user);
                await server.sendUpdateUsers();
            }
        } else {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Not enough info',
            });
        }
    } else {
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "renameUser"',
        });
    }
};

