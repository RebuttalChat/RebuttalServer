import { delete_user_account } from '../helpers.ts';
import { type v1_packet_handler } from '../types.ts';

export const handle_remove_user: v1_packet_handler<'remove_user'> = async (server, socket, packet) => {
    if (await server.storage.getAccountPermission(socket.id, 'removeUser')) {
        const delete_user = packet.user_id;
        if (delete_user) {
            await delete_user_account(server, delete_user, Boolean(packet.with_vengeance));
        } else {
            server.sendTo(socket, {
                type: 'warning',
                reason: 'Not enough info',
            });
        }
    } else {
        console.log('Failed to delete');
        server.sendTo(socket, {
            type: 'warning',
            reason: 'Permission denied "removeUser"',
        });
    }
};

